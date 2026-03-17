/**
 * asyncHandler — eliminates the try/catch boilerplate inside every controller.
 *
 * The problem it solves:
 *   Without it, every async controller must wrap its logic in try/catch and
 *   manually send a 500 response. That is 20+ copies of the same pattern:
 *
 *     } catch (error) {
 *       logger.error('Error in X:', error);
 *       res.status(500).json({ message: 'Internal server error' });
 *     }
 *
 * How it works:
 *   It wraps your async function in a new function that calls next(error)
 *   whenever the promise rejects. Express then forwards the error to the
 *   global error handler registered at the bottom of index.js.
 *
 * Usage:
 *   const asyncHandler = require('../middleware/asyncHandler');
 *
 *   // Instead of:                          // Write:
 *   const myHandler = async (req, res) => { const myHandler = asyncHandler(async (req, res) => {
 *     try {                                   // ... business logic, no try/catch needed
 *       // ...                               // For expected errors, throw new AppError(msg, code)
 *     } catch (e) {                        });
 *       res.status(500).json({...});
 *     }
 *   };
 */
const asyncHandler = (fn) => (req, res, next) =>
    Promise.resolve(fn(req, res, next)).catch(next);

module.exports = asyncHandler;
