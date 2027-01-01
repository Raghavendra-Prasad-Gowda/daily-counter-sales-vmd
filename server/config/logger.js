const winston = require('winston');
const path = require('path');
const { stripVTControlCharacters } = require('util');
const { buildLokiTransport, closeLokiTransport, REQUEST_MESSAGE, RUNTIME_MESSAGE, AUDIT_MESSAGE, DAILY_TOTALS_MESSAGE } = require('./lokiTransport');

// Define log format
const logFormat = winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.errors({ stack: true }),
    winston.format.splat(),
    winston.format.printf(({ timestamp, level, message, stack, ...meta }) => {
        // Request and runtime lines carry their facts as fields; print them too.
        const plain = stripVTControlCharacters(String(message)); // the console colours the message first
        if ([REQUEST_MESSAGE, RUNTIME_MESSAGE, AUDIT_MESSAGE, DAILY_TOTALS_MESSAGE].includes(plain)) {
            return `${timestamp} [${level.toUpperCase()}]: ${message} ${JSON.stringify(meta)}`;
        }
        if (stack) {
            return `${timestamp} [${level.toUpperCase()}]: ${message}\n${stack}`;
        }
        return `${timestamp} [${level.toUpperCase()}]: ${message}`;
    })
);

// Define log levels and colors
const customLevels = {
    levels: {
        error: 0,
        warn: 1,
        info: 2,
        http: 3,
        debug: 4
    },
    colors: {
        error: 'red',
        warn: 'yellow',
        info: 'green',
        http: 'magenta',
        debug: 'blue'
    }
};

winston.addColors(customLevels.colors);

// Create logger instance
const logger = winston.createLogger({
    levels: customLevels.levels,
    format: logFormat,
    transports: [
        // Console output (colored for development)
        new winston.transports.Console({
            format: winston.format.combine(
                winston.format.colorize({ all: true }),
                logFormat
            ),
            level: process.env.NODE_ENV === 'production' ? 'info' : 'debug'
        }),

        // Error log file
        new winston.transports.File({
            filename: path.join(__dirname, '../logs/error.log'),
            level: 'error',
            maxsize: 5242880, // 5MB
            maxFiles: 5
        }),

        // Combined log file
        new winston.transports.File({
            filename: path.join(__dirname, '../logs/combined.log'),
            maxsize: 5242880, // 5MB
            maxFiles: 5
        })
    ],
    // Don't exit on handled exceptions
    exitOnError: false
});

// Optional Grafana Loki shipping: off unless LOKI_URL, LOKI_USER and LOKI_TOKEN are all set.
const lokiTransport = buildLokiTransport();
if (lokiTransport) logger.add(lokiTransport);
logger.shipsToLoki = Boolean(lokiTransport);

/** Call only right before process.exit(): sends the lines still waiting to go to Loki. */
logger.flushBeforeExit = () => closeLokiTransport(lokiTransport);

module.exports = logger;
