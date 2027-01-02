const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { schemas, validate, parseDateParam } = require('../utils/validate');
const { loadStockSheet, saveStockSheet } = require('../services/stockEntryService');
const { aggregateDay, summariseShifts, aggregateRange } = require('../services/stockViewService');
const { propagateOpeningStockFromLastShift } = require('../services/openingStockService');

const optionalUserId = (userId) => (userId ? parseInt(userId, 10) : null);

// GET /api/inventory/daily/:date — the signed-in user's sheet for their shift
const getDailyInventory = asyncHandler(async (req, res) => {
    const { date } = req.params;
    const targetDate = parseDateParam(date);
    res.status(200).json(await loadStockSheet({ userId: req.user.id, date, targetDate }));
});

// POST /api/inventory/daily — save (finalize=false) or finalize (finalize=true) that sheet
const upsertInventory = asyncHandler(async (req, res) => {
    const data = validate(schemas.upsertInventory, req, res);
    if (!data) return;

    const { date, items, finalize = false } = data;
    res.status(200).json(await saveStockSheet({ user: req.user, ip: req.ip, date, items, finalize }));
});

// GET /api/inventory/daily/:date/aggregate — per-shift breakdown for admin
const getAggregatedInventory = asyncHandler(async (req, res) => {
    const { date } = req.params;
    const targetDate = parseDateParam(date);
    res.status(200).json(await aggregateDay({ date, targetDate, filterUserId: optionalUserId(req.query.userId) }));
});

// GET /api/inventory/daily/:date/shifts-summary — per-shift totals for admin
const getShiftsSummary = asyncHandler(async (req, res) => {
    const { date } = req.params;
    const targetDate = parseDateParam(date);
    res.status(200).json(await summariseShifts({ date, targetDate }));
});

// GET /api/inventory/range/aggregate?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD[&userId=N]
const getRangeAggregatedInventory = asyncHandler(async (req, res) => {
    const { startDate, endDate, userId } = req.query;
    if (!startDate || !endDate) throw new AppError('startDate and endDate are required', 400);

    const start = parseDateParam(startDate, 'startDate');
    const end   = parseDateParam(endDate, 'endDate');
    if (start > end) throw new AppError('startDate must be before or equal to endDate', 400);

    res.status(200).json({ products: await aggregateRange({ start, end, endDate, filterUserId: optionalUserId(userId) }) });
});

module.exports = {
    getDailyInventory,
    upsertInventory,
    getAggregatedInventory,
    getShiftsSummary,
    getRangeAggregatedInventory,
    propagateOpeningStockFromLastShift
};
