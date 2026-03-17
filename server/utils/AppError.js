/**
 * AppError — an error class for expected, operational failures.
 *
 * Two categories of errors exist in any server:
 *
 *   1. Operational errors — things that are expected to go wrong:
 *        • "User not found" (404)
 *        • "Username already exists" (400)
 *        • "You don't have permission" (403)
 *      These are normal business-logic outcomes. The client should see
 *      a meaningful message.
 *
 *   2. Programming/unexpected errors — bugs, database crashes, network
 *      failures. The client should NOT see stack traces; the server logs
 *      everything internally and returns a generic 500.
 *
 * How to use:
 *   throw new AppError('Product not found', 404);
 *
 * The global error handler in index.js checks `err.isOperational`:
 *   • true  → send err.statusCode + err.message directly to the client
 *   • false → log the error internally, send generic 500
 */
class AppError extends Error {
    constructor(message, statusCode) {
        super(message);
        this.statusCode = statusCode;
        // Flag that distinguishes operational errors (expected) from bugs (unexpected)
        this.isOperational = true;
    }
}

module.exports = AppError;
