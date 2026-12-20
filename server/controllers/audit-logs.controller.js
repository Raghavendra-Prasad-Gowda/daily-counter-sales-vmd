/**
 * audit-logs.controller.js — Read-only audit log viewer for super admins.
 *
 * This controller exposes a single paginated, filterable endpoint.
 * Audit records are immutable: no UPDATE, no DELETE, no bulk operations.
 * Super-admin access is enforced at the route level via isSuperAdmin middleware.
 */

const prisma = require('../lib/prisma');
const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');

/**
 * GET /api/audit-logs
 *
 * Query params (all optional):
 *   page        {number}  Page number, 1-based. Default: 1
 *   limit       {number}  Records per page, max 100. Default: 50
 *   userId      {number}  Filter by actor user ID
 *   action      {string}  Filter by action constant (e.g. 'LOGIN')
 *   tableName   {string}  Filter by table name (e.g. 'products')
 *   startDate   {string}  ISO date string — inclusive lower bound on timestamp
 *   endDate     {string}  ISO date string — inclusive upper bound on timestamp
 */
// A plain YYYY-MM-DD (what the Audit Logs page sends) is a calendar day in India, so its bounds are IST
// midnight and 23:59:59.999 IST. Using the server's clock (UTC on Render) filed anything done between
// 00:00 and 05:30 IST under the previous day. Any other value keeps the old server-local day bounds.
const IST_DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayBound = (value, edge) => {
    if (IST_DAY.test(value)) {
        return new Date(`${value}T${edge === 'start' ? '00:00:00.000' : '23:59:59.999'}+05:30`);
    }
    const d = new Date(value);
    if (edge === 'start') d.setHours(0, 0, 0, 0);
    else d.setHours(23, 59, 59, 999);
    return d;
};

const getAuditLogs = asyncHandler(async (req, res) => {
    const {
        page = '1',
        limit = '50',
        userId,
        action,
        tableName,
        startDate,
        endDate
    } = req.query;

    const pageNum = Math.max(1, parseInt(page) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit) || 50));
    const skip = (pageNum - 1) * limitNum;

    // Build the where clause from filter params
    const where = {};

    if (userId) {
        const uid = parseInt(userId);
        if (isNaN(uid)) throw new AppError('Invalid userId filter', 400);
        where.user_id = uid;
    }

    if (action) {
        where.action = action;
    }

    if (tableName) {
        where.table_name = tableName;
    }

    if (startDate || endDate) {
        where.timestamp = {};
        if (startDate) {
            const start = dayBound(startDate, 'start');
            if (isNaN(start.getTime())) throw new AppError('Invalid startDate', 400);
            where.timestamp.gte = start;
        }
        if (endDate) {
            const end = dayBound(endDate, 'end');
            if (isNaN(end.getTime())) throw new AppError('Invalid endDate', 400);
            where.timestamp.lte = end;
        }
    }

    const [total, logs] = await Promise.all([
        prisma.auditLog.count({ where }),
        prisma.auditLog.findMany({
            where,
            orderBy: { timestamp: 'desc' },
            skip,
            take: limitNum,
            include: {
                user: {
                    select: { id: true, username: true, role: true }
                }
            }
        })
    ]);

    // Parse JSON strings back to objects for the response
    const formattedLogs = logs.map(log => ({
        ...log,
        old_values: log.old_values ? safeJsonParse(log.old_values) : null,
        new_values: log.new_values ? safeJsonParse(log.new_values) : null
    }));

    res.status(200).json({
        data: formattedLogs,
        pagination: {
            total,
            page: pageNum,
            limit: limitNum,
            totalPages: Math.ceil(total / limitNum)
        }
    });
});

/**
 * GET /api/audit-logs/filters
 *
 * Returns the distinct action types and table names present in the audit log,
 * so the frontend can populate filter dropdowns dynamically.
 */
const getFilterOptions = asyncHandler(async (req, res) => {
    const [actions, tableNames, users] = await Promise.all([
        prisma.auditLog.findMany({
            select: { action: true },
            distinct: ['action'],
            orderBy: { action: 'asc' }
        }),
        prisma.auditLog.findMany({
            select: { table_name: true },
            distinct: ['table_name'],
            orderBy: { table_name: 'asc' }
        }),
        prisma.auditLog.findMany({
            select: {
                user: { select: { id: true, username: true } }
            },
            distinct: ['user_id'],
            orderBy: { user_id: 'asc' }
        })
    ]);

    res.status(200).json({
        actions: actions.map(a => a.action),
        tableNames: tableNames.map(t => t.table_name),
        users: users.map(u => u.user).filter(Boolean)
    });
});

/** Safely parse a JSON string; returns the raw string if parsing fails. */
const safeJsonParse = (str) => {
    try {
        return JSON.parse(str);
    } catch {
        return str;
    }
};

module.exports = { getAuditLogs, getFilterOptions };
