const asyncHandler = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');
const { isRealCalendarDate } = require('../utils/validate');
const { fetchReportData, fetchSalespersonReportData } = require('../services/salesReportService');

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MAX_REPORT_DAYS = 366;

/**
 * Validates a date parameter string.
 * Throws AppError 400 if format is not YYYY-MM-DD or date is not calendar-valid.
 */
const validateDateParam = (value, name) => {
    if (!DATE_REGEX.test(value)) {
        throw new AppError(`${name} must be in YYYY-MM-DD format`, 400);
    }
    const d = new Date(value);
    if (isNaN(d.getTime()) || !isRealCalendarDate(value)) {
        throw new AppError(`${name} is not a valid date`, 400);
    }
};

/**
 * Validates a fromDate/toDate range and returns { fromMs, toMs, days }.
 * Throws AppError 400 if dates are invalid, inverted, or exceed MAX_REPORT_DAYS.
 */
const validateDateRange = (fromDate, toDate) => {
    validateDateParam(fromDate, 'fromDate');
    validateDateParam(toDate, 'toDate');

    const fromMs = new Date(fromDate).getTime();
    const toMs = new Date(toDate).getTime();

    if (fromMs > toMs) {
        throw new AppError('fromDate must be before or equal to toDate', 400);
    }

    const days = Math.round((toMs - fromMs) / 86400000) + 1;
    if (days > MAX_REPORT_DAYS) {
        throw new AppError(`Date range cannot exceed ${MAX_REPORT_DAYS} days`, 400);
    }

    return { fromMs, toMs, days };
};

const getDailyReport = asyncHandler(async (req, res) => {
    const { date } = req.params;
    validateDateParam(date, 'date');
    const filterUserId = req.user.role === 'admin' && req.query.userId
        ? parseInt(req.query.userId, 10)
        : null;
    const data = await fetchReportData({
        fromDate: date,
        toDate: date,
        userId: req.user.id,
        userRole: req.user.role,
        isSuperAdmin: req.user.is_super_admin,
        filterUserId
    });
    res.status(200).json({ date, ...data });
});

const getDateRangeReport = asyncHandler(async (req, res) => {
    const { fromDate, toDate } = req.params;
    const { days } = validateDateRange(fromDate, toDate);

    const filterUserId = req.user.role === 'admin' && req.query.userId
        ? parseInt(req.query.userId, 10)
        : null;

    const data = await fetchReportData({
        fromDate,
        toDate,
        userId: req.user.id,
        userRole: req.user.role,
        isSuperAdmin: req.user.is_super_admin,
        filterUserId
    });

    res.status(200).json({ fromDate, toDate, days, ...data });
});

const getSalespersonReport = asyncHandler(async (req, res) => {
    const { fromDate, toDate } = req.params;
    const { days } = validateDateRange(fromDate, toDate);

    const data = await fetchSalespersonReportData({ fromDate, toDate });
    res.status(200).json({ fromDate, toDate, days, ...data });
});

module.exports = {
    fetchReportData,
    getDailyReport, getDateRangeReport, getSalespersonReport };
