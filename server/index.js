const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const morgan = require('morgan');
const dotenv = require('dotenv');

dotenv.config();

// Fail fast: JWT_SECRET missing means every token verification will silently
// pass or fail unpredictably depending on the jwt version. Catch this early.
if (!process.env.JWT_SECRET) {
    throw new Error('FATAL: JWT_SECRET environment variable is not set. Refusing to start.');
}

const logger = require('./config/logger');
const prisma = require('./lib/prisma');

const app = express();
// Trust proxy is required when running behind a proxy like Render/Heroku/Nginx
// to correctly identify the client's IP address for rate limiting.
app.set('trust proxy', 1);

const PORT = process.env.PORT || 5001;

// Security Headers
app.use(helmet());

// CORS Configuration
const corsOptions = {
    origin: function (origin, callback) {
        const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173').split(',');
        if (!origin || allowedOrigins.indexOf(origin) !== -1) {
            callback(null, true);
        } else {
            callback(new Error('Not allowed by CORS'));
        }
    },
    credentials: true,
    optionsSuccessStatus: 200
};
app.use(cors(corsOptions));

// HTTP Request Logging
// Morgan captures method, URL, status, and response time on every request.
// It writes to logger.stream which feeds into the Winston 'http' level,
// so HTTP logs appear in the console and combined.log — not error.log.
// In production the console only shows 'info' and above, so HTTP traffic
// is not noisy there but is still captured in the log file.
app.use(morgan('combined', { stream: logger.stream }));

// Rate Limiting
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 1000, // Limit each IP to 1000 requests per windowMs
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many requests from this IP, please try again after 15 minutes' }
});
app.use('/api', limiter);

// Stricter limit for auth routes
const authLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, // 1 hour
    max: 10, // Limit each IP to 10 login attempts per hour
    message: { message: 'Too many login attempts, please try again after an hour' }
});
app.use('/api/auth/login', authLimiter);

app.use(cookieParser());
app.use(express.json());

const authRoutes = require('./routes/auth.routes');
const productRoutes = require('./routes/products.routes');
const rateRoutes = require('./routes/rates.routes');
const inventoryRoutes = require('./routes/inventory.routes');
const inventoryLockRoutes = require('./routes/inventory-lock.routes');
const reportRoutes = require('./routes/reports.routes');
const categoryRoutes = require('./routes/categories.routes');
const settingsRoutes = require('./routes/settings.routes');

app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/rates', rateRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/inventory/lock', inventoryLockRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/users', require('./routes/users.routes'));
app.use('/api/settings', settingsRoutes);
app.use('/api/shifts', require('./routes/shifts.routes'));

app.get('/', (req, res) => {
    res.send('Dairy Sales Counter API is running');
});

// Health check — used by load balancers, Render, and uptime monitors.
// Verifies the DB connection is live so shallow probes get a real signal.
app.get('/health', async (req, res) => {
    try {
        await prisma.$queryRaw`SELECT 1`;
        res.status(200).json({ status: 'healthy', uptime: process.uptime() });
    } catch {
        res.status(503).json({ status: 'unhealthy' });
    }
});

// ─── Global Error Handler ────────────────────────────────────────────────────
// This is Express's 4-argument error middleware. It is the single place
// that decides what the client sees when something goes wrong.
//
// Three layers of handling:
//
//   1. Operational errors (AppError instances)
//      Thrown intentionally by controllers for expected failures
//      (not found, bad input, permission denied).
//      The error carries the right HTTP status and a human-readable message.
//
//   2. Known Prisma error codes
//      Prisma throws its own error objects with a `code` field.
//      We map the common ones to sensible HTTP responses so controllers
//      don't have to repeat this logic.
//
//   3. Unexpected / programming errors
//      Anything else is a bug or infrastructure failure.
//      Log the full stack trace; return a generic 500 so we don't
//      accidentally leak internals to the client.
//
// asyncHandler in controllers calls next(error) for any unhandled rejection,
// which routes all errors here automatically.
app.use((err, req, res, next) => {
    // 1. Operational errors — thrown as `new AppError(message, statusCode)`
    if (err.isOperational) {
        return res.status(err.statusCode).json({ message: err.message });
    }

    // 2. Prisma known error codes
    const prismaErrors = {
        P2002: { status: 400, message: 'A record with those values already exists' },
        P2025: { status: 404, message: 'Record not found' },
        P2003: { status: 400, message: 'Cannot delete: this record has associated data' }
    };
    if (err.code && prismaErrors[err.code]) {
        const { status, message } = prismaErrors[err.code];
        return res.status(status).json({ message });
    }

    // 3. Unexpected errors — log internally, return generic response
    logger.error(`${req.method} ${req.originalUrl} - ${err.message}`, {
        userId: req.user?.id,
        stack: err.stack
    });
    const isDev = process.env.NODE_ENV === 'development';
    res.status(500).json({
        message: 'Internal Server Error',
        ...(isDev && { stack: err.stack, details: err })
    });
});

// Graceful shutdown — Render and Docker send SIGTERM before stopping a process.
// Without this, in-flight requests and Prisma connections are killed instantly.
process.on('SIGTERM', async () => {
    logger.info('SIGTERM received — closing database connections and exiting...');
    await prisma.$disconnect();
    process.exit(0);
});

app.listen(PORT, async () => {
    logger.info(`Server is running on port ${PORT}`);

    // Seed super admin on startup
    try {
        const { seedSuperAdmin } = require('./scripts/seed-super-admin');
        await seedSuperAdmin();
    } catch (error) {
        logger.warn('⚠️  Warning: Failed to seed super admin:', error.message);
        logger.info('   Server will continue running, but super admin may not be available');
    }

    // Lock any past dates that were missed by the on-demand auto-lock
    // (e.g. days when no one opened the app, or after a server restart gap)
    try {
        const { lockPreviousDates } = require('./scripts/lock-previous-dates');
        await lockPreviousDates();
    } catch (error) {
        logger.warn('⚠️  Warning: Auto-lock on startup failed:', error.message);
        logger.info('   Server will continue running. Opening stock may be missing for some dates.');
    }
});
