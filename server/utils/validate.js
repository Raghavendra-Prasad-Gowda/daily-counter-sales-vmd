const { z } = require('zod');
const { MIN_PASSWORD_LENGTH, PAYMENT_MODES, BULK_ENTRY_MAX_ROWS } = require('./constants');
const AppError = require('./AppError');

const dateString = z.string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format')
    .refine((v) => isRealCalendarDate(v), 'Date must be a valid calendar date');

// Rupee amount: positive, max 2 decimal places, fits Decimal(12,2)
const moneyAmount = z.number({ invalid_type_error: 'Amount must be a number' })
    .positive('Amount must be greater than 0')
    .max(9999999999.99, 'Amount is too large')
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Amount cannot have more than 2 decimal places');

// Optional list of product ids a ledger entry was for; duplicates are collapsed.
const productIds = z.array(z.number().int().positive('Product ID must be a positive integer'))
    .max(50, 'Too many products selected')
    .transform((ids) => [...new Set(ids)]);

// Products with an optional quantity in the product's own unit (packets, litres, ...), up to 3 decimals.
const productQuantity = z.number({ error: 'Quantity must be a number' })
    .positive('Quantity must be greater than 0')
    .max(999999.999, 'Quantity is too large')
    .refine((q) => Math.abs(q * 1000 - Math.round(q * 1000)) < 1e-6, 'Quantity can have at most 3 decimal places');
const productItems = z.array(z.object({
    product_id: z.number().int().positive('Product ID must be a positive integer'),
    quantity: productQuantity.nullable().optional(),
})).max(50, 'Too many products selected')
    .refine((items) => new Set(items.map(i => i.product_id)).size === items.length, 'A product can only be added once');

const customerMobile = z.string({ error: 'Mobile number is required' }) // zod 4: one message for missing / null / non-string
    .trim()
    .min(1, 'Mobile number is required')
    .max(20, 'Mobile number cannot exceed 20 characters')
    .refine((v) => /^\+?[0-9 -]+$/.test(v) && /^\d{10,15}$/.test(v.replace(/[^0-9]/g, '')), 'Enter a valid mobile number (10–15 digits)');

// A stock quantity on the daily sheet: a number or a numeric string, or blank (blank counts as 0). Negatives are
// allowed (a correction can take a quantity below zero; the sums just carry the sign).
// Anything else (text, NaN, too large for the Decimal(10,2) columns) is refused instead of being stored as 0.
const MAX_STOCK_QUANTITY = 9999999;
const stockQuantity = z.union([z.number(), z.string(), z.literal('')]).optional().superRefine((value, ctx) => {
    if (value === undefined || value === '') return;
    const text = typeof value === 'string' ? value.trim() : null;
    if (text === '') return;
    const n = text === null ? value : (/^-?\d*\.?\d+$/.test(text) ? Number(text) : NaN);
    if (!Number.isFinite(n) || Math.abs(n) > MAX_STOCK_QUANTITY) {
        ctx.addIssue({ code: 'custom', message: `Stock quantities must be numbers between -${MAX_STOCK_QUANTITY} and ${MAX_STOCK_QUANTITY}` });
    }
});

// The price columns are Decimal(10, 2)
const MAX_PRICE = 99999999.99;

const schemas = {
    login: z.object({
        username: z.string().min(1, 'Username is required'),
        password: z.string().min(1, 'Password is required'),
    }),

    register: z.object({
        username: z.string().min(1, 'Username is required').max(100, 'Username cannot exceed 100 characters'),
        password: z.string().min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`),
        mobile: z.string().max(20, 'Mobile number cannot exceed 20 characters').optional(),
        role: z.enum(['super_admin', 'admin', 'salesperson']).optional(),
        shift_id: z.number().int().positive().nullable().optional(),
    }),

    createProduct: z.object({
        name: z.string().min(1, 'Product name is required').max(255, 'Product name cannot exceed 255 characters'),
        category_id: z.number().int().positive().nullable().optional(),
        type: z.string().max(100, 'Type cannot exceed 100 characters').nullable().optional(),
        unit: z.string().min(1, 'Unit is required').max(50, 'Unit cannot exceed 50 characters'),
    }),

    updateProduct: z.object({
        name: z.string().min(1).max(255, 'Product name cannot exceed 255 characters').optional(),
        category_id: z.number().int().positive().nullable().optional(),
        type: z.string().max(100, 'Type cannot exceed 100 characters').nullable().optional(),
        unit: z.string().min(1).max(50, 'Unit cannot exceed 50 characters').optional(),
        is_active: z.boolean().optional(),
    }),

    createCategory: z.object({
        name: z.string().min(1, 'Category name is required').max(255, 'Category name cannot exceed 255 characters'),
        description: z.string().max(500, 'Description cannot exceed 500 characters').optional(),
    }),

    updateCategory: z.object({
        name: z.string().min(1, 'Category name cannot be empty').max(255, 'Category name cannot exceed 255 characters').optional(),
        description: z.string().max(500, 'Description cannot exceed 500 characters').optional(),
        is_active: z.boolean().optional(),
    }),

    createRate: z.object({
        product_id: z.number().int().positive('Product ID must be a positive integer'),
        purchase_price: z.number().nonnegative('Purchase price cannot be negative').max(MAX_PRICE, 'Purchase price is too large'),
        selling_price: z.number().nonnegative('Selling price cannot be negative').max(MAX_PRICE, 'Selling price is too large'),
        effective_date: dateString,
    }),

    updateRate: z.object({
        purchase_price: z.number().nonnegative().max(MAX_PRICE, 'Purchase price is too large').optional(),
        selling_price: z.number().nonnegative().max(MAX_PRICE, 'Selling price is too large').optional(),
        effective_date: dateString.optional(),
        is_current: z.boolean().optional(),
    }),

    upsertInventory: z.object({
        date: dateString,
        finalize: z.boolean().optional().default(false),
        items: z.array(z.object({
            // product_id may arrive as a number or numeric string from the client
            product_id: z.union([
                z.number().int().positive(),
                z.string().regex(/^\d+$/, 'product_id must be numeric')
            ]),
            // Shift-based field: the user sends stock_received for their shift
            stock_received: stockQuantity,
            // Midday shift also sends 3PM stock received (stored in stock_3pm column)
            stock_3pm_received: stockQuantity,
            route_return: stockQuantity,
            night_stock: stockQuantity,
        })).min(1, 'At least one item is required'),
    }),

    resetPassword: z.object({
        password: z.string().min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`),
    }),

    changePassword: z.object({
        currentPassword: z.string().min(1, 'Current password is required'),
        newPassword: z.string().min(MIN_PASSWORD_LENGTH, `New password must be at least ${MIN_PASSWORD_LENGTH} characters`),
    }),

    // MFA — login step 2: the short-lived mfaToken from login() plus a
    // 6-digit TOTP code or an "XXXXX-XXXXX" backup code.
    verifyMfaLogin: z.object({
        mfaToken: z.string().min(1, 'MFA session token is required'),
        code: z.string().min(6, 'Code is required').max(20, 'Code is too long'),
    }),

    // MFA — self-service enrollment confirmation (super admin's own account).
    confirmMfa: z.object({
        code: z.string().length(6, 'Code must be exactly 6 digits').regex(/^\d{6}$/, 'Code must be digits only'),
    }),

    disableMfa: z.object({
        password: z.string().min(1, 'Password is required'),
    }),

    // MFA — forced first-time enrollment at login (mfa_required policy). No
    // full session exists yet, so these carry the pending mfaToken instead.
    mfaSetupToken: z.object({
        mfaToken: z.string().min(1, 'MFA session token is required'),
    }),

    confirmRequiredMfa: z.object({
        mfaToken: z.string().min(1, 'MFA session token is required'),
        code: z.string().length(6, 'Code must be exactly 6 digits').regex(/^\d{6}$/, 'Code must be digits only'),
    }),

    // Super admin forcing/lifting an MFA requirement on another admin account.
    setMfaRequired: z.object({
        required: z.boolean(),
    }),

    updateUser: z.object({
        username: z.string().min(1, 'Username cannot be empty').max(100, 'Username cannot exceed 100 characters').optional(),
        mobile: z.string().max(20, 'Mobile number cannot exceed 20 characters').optional(),
        role: z.enum(['super_admin', 'admin', 'salesperson']).optional(),
        shift_id: z.number().int().positive().nullable().optional(),
        is_active: z.boolean().optional(),
    }),

    updateProfile: z.object({
        username: z.string().min(1, 'Username cannot be empty').max(100, 'Username cannot exceed 100 characters').optional(),
        mobile: z.string().max(20, 'Mobile number cannot exceed 20 characters').optional(),
    }),

    updateAppSettings: z.record(z.string(), z.unknown()),

    // Public crash beacon from the web app: everything is bounded, only the message is required.
    reportClientError: z.object({
        message: z.string().min(1, 'message is required').max(2000),
        stack: z.string().max(5000).optional(),
        page: z.string().max(300).optional(),
        version: z.string().max(100).optional(),
        device: z.string().max(60).optional(),
    }),

    reorderProducts: z.object({
        productOrders: z.array(z.object({
            id: z.number().int().positive('Product ID must be a positive integer'),
            display_order: z.number().int().nonnegative('Display order must be a non-negative integer'),
        })).min(1, 'At least one item is required'),
    }),

    // Mobile is mandatory: 10–15 digits, optionally with a leading + and spaces/dashes (stored as typed, trimmed).
    createCustomer: z.object({
        // Inner runs of spaces collapse to one, so "Ravi  Kumar" cannot slip past the duplicate-name check.
        name: z.string().trim().min(1, 'Customer name is required').max(255, 'Customer name cannot exceed 255 characters').transform((v) => v.replace(/\s+/g, ' ')),
        mobile: customerMobile,
    }).strict(), // an old client still sending opening_balance gets a clear 400 instead of silently losing it

    // Wipe ledger history: exactly one of one customer or all of them, with the word RESET typed.
    resetCustomerCredit: z.object({
        customer_id: z.number().int().positive().optional(),
        all: z.literal(true).optional(),
        confirm: z.literal('RESET', { errorMap: () => ({ message: 'Type RESET to confirm' }) }),
    }).strict().refine((v) => (v.customer_id === undefined) !== (v.all === undefined), { message: 'Send either customer_id or all: true' }),

    // The customers in their new top-to-bottom order (the whole list while reordering, or any subset).
    reorderCustomers: z.object({
        customerIds: z.array(z.number().int().positive('Customer ID must be a positive integer'))
            .min(1, 'At least one customer is required')
            .max(2000, 'Too many customers in one reorder')
            .refine((ids) => new Set(ids).size === ids.length, 'Customer IDs must be unique'),
    }).strict(),

    updateCustomer: z.object({
        mobile: customerMobile,
    }),

    createLedgerEntry: z.object({
        type: z.enum(['CREDIT_GIVEN', 'PAYMENT'], { errorMap: () => ({ message: 'Type must be CREDIT_GIVEN or PAYMENT' }) }),
        amount: moneyAmount,
        entry_date: dateString.optional(),
        payment_mode: z.enum(PAYMENT_MODES, { errorMap: () => ({ message: 'Payment mode must be CASH, UPI or BANK' }) }).optional(),
        note: z.string().trim().max(2000, 'Note cannot exceed 2000 characters').optional(),
        product_ids: productIds.optional(),
        products: productItems.optional(),
        // A payment larger than what is owed is only accepted when the caller confirms it: the extra is kept as an advance.
        allow_excess: z.boolean({ invalid_type_error: 'allow_excess must be true or false' }).optional(),
    }).superRefine((v, ctx) => {
        if (v.allow_excess && v.type !== 'PAYMENT') {
            ctx.addIssue({ code: 'custom', path: ['allow_excess'], message: 'Excess amount applies to payments only' });
        }
        if (v.type === 'PAYMENT' && (v.product_ids?.length || v.products?.length)) {
            ctx.addIssue({ code: 'custom', path: ['products'], message: 'Products apply to credit entries only' });
        }
        if (v.product_ids !== undefined && v.products !== undefined) {
            ctx.addIssue({ code: 'custom', path: ['products'], message: 'Send either products or product_ids, not both' });
        }
        if (v.type === 'PAYMENT' && !v.payment_mode) {
            ctx.addIssue({ code: 'custom', path: ['payment_mode'], message: 'Payment mode is required for a payment' });
        }
        if (v.type === 'CREDIT_GIVEN' && v.payment_mode) {
            ctx.addIssue({ code: 'custom', path: ['payment_mode'], message: 'Payment mode applies to payments only' });
        }
    }),

    // Salesperson entry: entry_date is optional (defaults to today; never in the future). A payment above what is owed is only accepted with
    // allow_excess: true (the extra is kept as an advance), like the admin form. .strict() turns any extra
    // field into a clear 400 instead of silently ignoring it.
    salesCreateLedgerEntry: z.object({
        type: z.enum(['CREDIT_GIVEN', 'PAYMENT'], { errorMap: () => ({ message: 'Type must be CREDIT_GIVEN or PAYMENT' }) }),
        amount: moneyAmount,
        entry_date: dateString.optional(),
        payment_mode: z.enum(PAYMENT_MODES, { errorMap: () => ({ message: 'Payment mode must be CASH, UPI or BANK' }) }).optional(),
        note: z.string().trim().max(2000, 'Note cannot exceed 2000 characters').optional(),
        products: productItems.optional(),
        allow_excess: z.boolean({ invalid_type_error: 'allow_excess must be true or false' }).optional(),
    }).strict().superRefine((v, ctx) => {
        if (v.allow_excess && v.type !== 'PAYMENT') {
            ctx.addIssue({ code: 'custom', path: ['allow_excess'], message: 'Excess amount applies to payments only' });
        }
        if (v.type === 'PAYMENT' && v.products?.length) {
            ctx.addIssue({ code: 'custom', path: ['products'], message: 'Products apply to credit entries only' });
        }
        if (v.type === 'PAYMENT' && !v.payment_mode) {
            ctx.addIssue({ code: 'custom', path: ['payment_mode'], message: 'Payment mode is required for a payment' });
        }
        if (v.type === 'CREDIT_GIVEN' && v.payment_mode) {
            ctx.addIssue({ code: 'custom', path: ['payment_mode'], message: 'Payment mode applies to payments only' });
        }
    }),

    // Bulk entry: one type and one date for up to BULK_ENTRY_MAX_ROWS customers, saved all together. Each row follows
    // the single-entry rules; .strict() refuses anything else.
    bulkLedgerEntries: z.object({
        type: z.enum(['CREDIT_GIVEN', 'PAYMENT'], { errorMap: () => ({ message: 'Type must be CREDIT_GIVEN or PAYMENT' }) }),
        entry_date: dateString.optional(),
        entries: z.array(z.object({
            customer_id: z.number().int().positive('Customer ID must be a positive integer'),
            amount: moneyAmount,
            payment_mode: z.enum(PAYMENT_MODES, { errorMap: () => ({ message: 'Payment mode must be CASH, UPI or BANK' }) }).optional(),
            note: z.string().trim().max(2000, 'Note cannot exceed 2000 characters').optional(),
            products: productItems.optional(),
            allow_excess: z.boolean({ invalid_type_error: 'allow_excess must be true or false' }).optional(),
        }).strict())
            .min(1, 'Add at least one customer')
            .max(BULK_ENTRY_MAX_ROWS, `No more than ${BULK_ENTRY_MAX_ROWS} customers can be saved at once`)
            .refine((rows) => new Set(rows.map((r) => r.customer_id)).size === rows.length, 'A customer can only appear once'),
    }).strict().superRefine((v, ctx) => {
        const issue = (message) => ctx.addIssue({ code: 'custom', path: ['entries'], message });
        if (v.type === 'PAYMENT') {
            if (v.entries.some((e) => !e.payment_mode)) issue('Payment mode is required for a payment');
            if (v.entries.some((e) => e.products?.length)) issue('Products apply to credit entries only');
        } else {
            if (v.entries.some((e) => e.payment_mode)) issue('Payment mode applies to payments only');
            if (v.entries.some((e) => e.allow_excess)) issue('Excess amount applies to payments only');
        }
    }),

    // Salesperson edit of their own entry (moving the date needs both dates open, checked in the
    // controller); any other field is a 400.
    salesUpdateLedgerEntry: z.object({
        amount: moneyAmount.optional(),
        entry_date: dateString.optional(),
        payment_mode: z.enum(PAYMENT_MODES, { errorMap: () => ({ message: 'Payment mode must be CASH, UPI or BANK' }) }).optional(),
        note: z.string().trim().max(2000, 'Note cannot exceed 2000 characters').nullable().optional(),
        products: productItems.optional(),
        allow_excess: z.boolean({ invalid_type_error: 'allow_excess must be true or false' }).optional(),
    }).strict().refine((v) => Object.keys(v).some((k) => k !== 'allow_excess'), { message: 'Nothing to update' }),

    // Edit any entry: every field optional, but at least one must be sent. Which fields make sense
    // depends on the entry's type (payment_mode → payments, product_ids → credits), checked in the controller.
    updateLedgerEntry: z.object({
        amount: moneyAmount.optional(),
        entry_date: dateString.optional(),
        payment_mode: z.enum(PAYMENT_MODES, { errorMap: () => ({ message: 'Payment mode must be CASH, UPI or BANK' }) }).optional(),
        note: z.string().trim().max(2000, 'Note cannot exceed 2000 characters').nullable().optional(),
        product_ids: productIds.optional(),
        products: productItems.optional(),
        allow_excess: z.boolean({ invalid_type_error: 'allow_excess must be true or false' }).optional(),
    }).refine((v) => Object.keys(v).some((k) => k !== 'allow_excess'), { message: 'Nothing to update' })
      .refine((v) => v.product_ids === undefined || v.products === undefined, { message: 'Send either products or product_ids, not both' }),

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
    // Digits only: parseInt would read "1abc" as 1
    const n = /^\d+$/.test(String(value)) ? Number(value) : NaN;
    if (!Number.isInteger(n) || n < 1) {
        throw new AppError(`Invalid ${name}: must be a positive integer`, 400);
    }
    return n;
};

/**
 * isRealCalendarDate — V8 happily rolls '2026-02-31' over to 3 March, so a
 * YYYY-MM-DD string must round-trip to be a real calendar day. Strings in other
 * (still parseable) formats are not subject to this check.
 */
const isRealCalendarDate = (value) => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return true;
    const d = new Date(value);
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
};

/**
 * parseDateParam — safely parses a date route/query parameter into a Date.
 *
 * `new Date('garbage')` yields an Invalid Date that Prisma rejects with an
 * unhandled error (HTTP 500). This throws AppError(400) before the DB is hit.
 *
 * Usage:
 *   const targetDate = parseDateParam(req.params.date);
 *   const start = parseDateParam(req.query.startDate, 'startDate');
 */
const parseDateParam = (value, name = 'date') => {
    const d = new Date(value);
    if (!value || isNaN(d.getTime()) || !isRealCalendarDate(value)) {
        throw new AppError(`Invalid ${name} format. Use YYYY-MM-DD`, 400);
    }
    return d;
};

module.exports = { schemas, validate, parseId, parseDateParam, isRealCalendarDate };
