const { z } = require('zod');
const { MIN_PASSWORD_LENGTH } = require('./constants');
const AppError = require('./AppError');

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format');

const schemas = {
    login: z.object({
        username: z.string().min(1, 'Username is required'),
        password: z.string().min(1, 'Password is required'),
    }),

    register: z.object({
        username: z.string().min(1, 'Username is required'),
        password: z.string().min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`),
        mobile: z.string().optional(),
        role: z.enum(['admin', 'salesperson']).optional(),
        shift_id: z.number().int().positive().nullable().optional(),
    }),

    createProduct: z.object({
        name: z.string().min(1, 'Product name is required'),
        category_id: z.number().int().positive().nullable().optional(),
        type: z.string().optional(),
        unit: z.string().min(1, 'Unit is required'),
    }),

    updateProduct: z.object({
        name: z.string().min(1).optional(),
        category_id: z.number().int().positive().nullable().optional(),
        type: z.string().optional(),
        unit: z.string().min(1).optional(),
        is_active: z.boolean().optional(),
    }),

    createCategory: z.object({
        name: z.string().min(1, 'Category name is required'),
        description: z.string().max(500, 'Description cannot exceed 500 characters').optional(),
    }),

    updateCategory: z.object({
        name: z.string().min(1, 'Category name cannot be empty').optional(),
        description: z.string().max(500, 'Description cannot exceed 500 characters').optional(),
        is_active: z.boolean().optional(),
    }),

    createRate: z.object({
        product_id: z.number().int().positive('Product ID must be a positive integer'),
        purchase_price: z.number().nonnegative('Purchase price cannot be negative'),
        selling_price: z.number().nonnegative('Selling price cannot be negative'),
        effective_date: z.string().min(1, 'Effective date is required'),
    }),

    updateRate: z.object({
        purchase_price: z.number().nonnegative().optional(),
        selling_price: z.number().nonnegative().optional(),
        effective_date: z.string().optional(),
        is_current: z.boolean().optional(),
    }),

    upsertInventory: z.object({
        date: dateString,
        items: z.array(z.object({
            // product_id may arrive as a number or numeric string from the client
            product_id: z.union([
                z.number().int().positive(),
                z.string().regex(/^\d+$/, 'product_id must be numeric')
            ]),
            stock_5am: z.union([z.number().min(0), z.string(), z.literal('')]).optional(),
            stock_12pm: z.union([z.number().min(0), z.string(), z.literal('')]).optional(),
            stock_3pm: z.union([z.number().min(0), z.string(), z.literal('')]).optional(),
            route_return: z.union([z.number().min(0), z.string(), z.literal('')]).optional(),
            night_stock: z.union([z.number().min(0), z.string(), z.literal('')]).optional(),
        })).min(1, 'At least one item is required'),
    }),

    resetPassword: z.object({
        password: z.string().min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`),
    }),

    changePassword: z.object({
        currentPassword: z.string().min(1, 'Current password is required'),
        newPassword: z.string().min(MIN_PASSWORD_LENGTH, `New password must be at least ${MIN_PASSWORD_LENGTH} characters`),
    }),

    updateUser: z.object({
        username: z.string().min(1, 'Username cannot be empty').optional(),
        mobile: z.string().optional(),
        role: z.enum(['admin', 'salesperson']).optional(),
        shift_id: z.number().int().positive().nullable().optional(),
        is_active: z.boolean().optional(),
    }),

    updateProfile: z.object({
        username: z.string().min(1, 'Username cannot be empty').optional(),
        mobile: z.string().optional(),
    }),

    updateAppSettings: z.record(z.string(), z.unknown()),

    reorderProducts: z.object({
        productOrders: z.array(z.object({
            id: z.number().int().positive('Product ID must be a positive integer'),
            display_order: z.number().int().nonnegative('Display order must be a non-negative integer'),
        })).min(1, 'At least one item is required'),
    }),

    reorderCategories: z.object({
        categoryOrders: z.array(z.object({
            id: z.number().int().positive('Category ID must be a positive integer'),
            display_order: z.number().int().nonnegative('Display order must be a non-negative integer'),
        })).min(1, 'At least one item is required'),
    }),
};

/**
 * Validates req.body against the given schema.
 * Returns parsed (coerced) data on success.
 * Sends a 400 response and returns null on failure — caller must return immediately.
 */
const validate = (schema, req, res) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
        res.status(400).json({ message: result.error.issues[0].message });
        return null;
    }
    return result.data;
};

/**
 * parseId — safely parses an integer route parameter.
 *
 * Express route params are always strings. Passing a non-numeric param
 * (e.g. GET /api/products/abc) to parseInt() returns NaN, which Prisma
 * then coerces to 0 or throws an unhelpful internal error. This helper
 * validates and converts in one step, throwing a 400 before the DB is hit.
 *
 * Usage:
 *   const id = parseId(req.params.id);           // param name defaults to 'ID'
 *   const id = parseId(req.params.id, 'Product ID');
 */
const parseId = (value, name = 'ID') => {
    const n = parseInt(value, 10);
    if (!Number.isInteger(n) || n < 1) {
        throw new AppError(`Invalid ${name}: must be a positive integer`, 400);
    }
    return n;
};

module.exports = { schemas, validate, parseId };
