const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const cors = require('cors');
const cookieParser = require('cookie-parser');

if (!process.env.JWT_SECRET) {
    throw new Error('FATAL: JWT_SECRET environment variable is not set. Refusing to start.');
}

const logger = require('./config/logger');
const requestLog = require('./config/requestLog');
const { limitFromEnv } = require('./utils/rateLimitConfig');
const { appVersion } = require('./utils/version');
const prisma = require('./lib/prisma');
const AppError = require('./utils/AppError');
const { errorAlertMiddleware } = require('./utils/errorAlerts');

const app = express();
app.set('trust proxy', 1);
const csrfProtection = require('./middleware/csrf.middleware');

// Security Headers
app.use(helmet());

// Slack card for every 4xx / 5xx response; before CORS and the limiters so their refusals are included
app.use(errorAlertMiddleware);

// CORS Configuration
const corsOptions = {
    origin: function (origin, callback) {
        const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173').split(',');
        if (!origin || allowedOrigins.indexOf(origin) !== -1) {
            callback(null, true);
        } else {
            callback(new AppError('Not allowed by CORS', 403));
        }
    },
    credentials: true,
    optionsSuccessStatus: 200
};
app.use(cors(corsOptions));

// HTTP Request Logging
app.use(requestLog);

// Rate Limiting
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5000,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many requests from this IP, please try again after 15 minutes' }
});
app.use('/api', limiter);

// Stricter limit for auth routes
const authLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    // 20/hour in production. Staging may raise it with LOGIN_RATE_LIMIT so repeated automation runs are not refused.
    max: limitFromEnv('LOGIN_RATE_LIMIT', 20),
    message: { message: 'Too many login attempts, please try again after an hour' }
});
app.use('/api/auth/login', authLimiter);

app.use(cookieParser());
app.use(csrfProtection);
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
app.use('/api/mfa', require('./routes/mfa.routes'));
app.use('/api/settings', settingsRoutes);
app.use('/api/shifts', require('./routes/shifts.routes'));
app.use('/api/audit-logs', require('./routes/audit-logs.routes'));
app.use('/api/customers', require('./routes/customers.routes'));
app.use('/api/sales-credit', require('./routes/sales-credit.routes'));
app.use('/api/errors', require('./routes/client-errors.routes'));

app.get('/', (req, res) => {
    res.send('Dairy Sales Counter API is running');
});

app.get('/health', async (req, res) => {
    try {
        await prisma.$queryRaw`SELECT 1`;
        res.status(200).json({ status: 'healthy', uptime: process.uptime(), ...appVersion });
    } catch (err) {
        res.status(503).json({ status: 'unhealthy' });
    }
});

// Global Error Handler
app.use((err, req, res, _next) => {
    // The error alert card reads the real cause, which the client is not told
    res.locals.errorMessage = err.message;
    res.locals.errorStack = err.stack;

    if (err.isOperational) {
        return res.status(err.statusCode).json({ message: err.message, ...err.details });
    }

    // Client mistakes surfaced by body-parser — not server faults, so no 500
    if (err.type === 'entity.parse.failed') {
        return res.status(400).json({ message: 'Invalid JSON in request body' });
    }
    if (err.type === 'entity.too.large') {
        return res.status(413).json({ message: 'Request body is too large' });
    }

    const prismaErrors = {
        P2002: { status: 400, message: 'A record with those values already exists' },
        P2025: { status: 404, message: 'Record not found' },
        P2003: { status: 400, message: 'Cannot delete: this record has associated data' }
    };
    if (err.code && prismaErrors[err.code]) {
        const { status, message } = prismaErrors[err.code];
        return res.status(status).json({ message });
    }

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

module.exports = app;
