const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const dotenv = require('dotenv');

dotenv.config();

const logger = require('./config/logger');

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

// Rate Limiting
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 1000, // Limit each IP to 1000 requests per windowMs
    standardHeaders: true,
    legacyHeaders: false,
    message: 'Too many requests from this IP, please try again after 15 minutes'
});
app.use('/api', limiter);

// Stricter limit for auth routes
const authLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, // 1 hour
    max: 10, // Limit each IP to 10 login attempts per hour
    message: 'Too many login attempts, please try again after an hour'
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

app.get('/', (req, res) => {
    res.send('Dairy Sales Counter API is running');
});

// Global Error Handler
app.use((err, req, res, next) => {
    logger.error(err.stack);

    const isDev = process.env.NODE_ENV === 'development';

    res.status(err.status || 500).json({
        message: err.message || 'Internal Server Error',
        ...(isDev && { stack: err.stack, details: err })
    });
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
