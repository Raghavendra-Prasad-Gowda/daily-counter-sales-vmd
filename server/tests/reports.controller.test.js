/**
 * Tests for reports.controller.js — date validation and fetchReportData logic.
 *
 * Prisma and ratesHelper are mocked so tests run without a database.
 */

process.env.JWT_SECRET = 'test-secret-for-unit-tests';

jest.mock('../lib/prisma', () => ({
    dailyInventory: {
        findMany: jest.fn()
    },
    shift: {
        findFirst: jest.fn()
    },
    user: {
        findMany: jest.fn()
    }
}));

jest.mock('../utils/ratesHelper', () => ({
    getRatesMapForDate: jest.fn()
}));

const prisma = require('../lib/prisma');
const { getRatesMapForDate } = require('../utils/ratesHelper');
const { getDailyReport, getDateRangeReport, getSalespersonReport } = require('../controllers/reports.controller');

const makeReq = (overrides = {}) => ({
    params: {},
    query: {},
    user: { id: 1, role: 'admin', is_super_admin: false },
    ...overrides
});

const makeRes = () => ({
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis()
});

beforeEach(() => {
    jest.clearAllMocks();
});

// ─── getDailyReport — date format validation ───────────────────────────────────

describe('getDailyReport — date validation', () => {
    test('throws 400 for date in wrong format (DD-MM-YYYY)', async () => {
        const req = makeReq({ params: { date: '15-01-2025' } });
        const res = makeRes();
        const next = jest.fn();
        await getDailyReport(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/YYYY-MM-DD/);
    });

    test('throws 400 for completely invalid date string', async () => {
        const req = makeReq({ params: { date: 'not-a-date' } });
        const res = makeRes();
        const next = jest.fn();
        await getDailyReport(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
    });

    test('returns 200 for a valid date with no inventory data', async () => {
        prisma.dailyInventory.findMany.mockResolvedValue([]);
        getRatesMapForDate.mockResolvedValue({});

        const req = makeReq({ params: { date: '2025-01-15' } });
        const res = makeRes();
        await getDailyReport(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({ date: '2025-01-15', items: [] })
        );
    });
});

// ─── getDateRangeReport — range validation ─────────────────────────────────────

describe('getDateRangeReport — range validation', () => {
    test('throws 400 when fromDate format is invalid', async () => {
        const req = makeReq({ params: { fromDate: '01/01/2025', toDate: '2025-01-31' } });
        const res = makeRes();
        const next = jest.fn();
        await getDateRangeReport(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/fromDate/);
    });

    test('throws 400 when toDate format is invalid', async () => {
        const req = makeReq({ params: { fromDate: '2025-01-01', toDate: 'invalid' } });
        const res = makeRes();
        const next = jest.fn();
        await getDateRangeReport(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/toDate/);
    });

    test('throws 400 when fromDate is after toDate', async () => {
        const req = makeReq({ params: { fromDate: '2025-02-01', toDate: '2025-01-01' } });
        const res = makeRes();
        const next = jest.fn();
        await getDateRangeReport(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/fromDate/);
    });

    test('throws 400 when range exceeds 366 days', async () => {
        const req = makeReq({ params: { fromDate: '2022-01-01', toDate: '2023-06-01' } });
        const res = makeRes();
        const next = jest.fn();
        await getDateRangeReport(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/366/);
    });

    test('accepts exactly 366-day range', async () => {
        prisma.dailyInventory.findMany.mockResolvedValue([]);
        getRatesMapForDate.mockResolvedValue({});

        // 2024 is a leap year: 2024-01-01 to 2024-12-31 = 366 days
        const req = makeReq({ params: { fromDate: '2024-01-01', toDate: '2024-12-31' } });
        const res = makeRes();
        await getDateRangeReport(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        const json = res.json.mock.calls[0][0];
        expect(json.days).toBe(366);
    });

    test('returns correct day count in response', async () => {
        prisma.dailyInventory.findMany.mockResolvedValue([]);
        getRatesMapForDate.mockResolvedValue({});

        const req = makeReq({ params: { fromDate: '2025-01-01', toDate: '2025-01-07' } });
        const res = makeRes();
        await getDateRangeReport(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({ days: 7, fromDate: '2025-01-01', toDate: '2025-01-07' })
        );
    });
});

// ─── fetchReportData — aggregation and profit visibility ───────────────────────

describe('fetchReportData — business logic', () => {
    const inventoryRow = {
        product_id: 1,
        date: new Date('2025-01-10'),
        stock_5am: '20',
        stock_12pm: '10',
        stock_3pm: '5',
        route_return: '0',
        night_stock: '5',
        product: {
            id: 1,
            name: 'Milk',
            type: 'Full Cream',
            unit: 'Liters',
            display_order: 1,
            category: { name: 'Dairy', display_order: 1 }
        }
    };

    const openingStockRow = {
        product_id: 1,
        opening_stock: '10'
    };

    beforeEach(() => {
        // First findMany call = inventory; second = opening stock rows
        prisma.dailyInventory.findMany
            .mockResolvedValueOnce([inventoryRow])  // inventory entries
            .mockResolvedValueOnce([openingStockRow]); // opening stock

        getRatesMapForDate.mockResolvedValue({
            1: { selling_price: '50', purchase_price: '30', product_id: 1 }
        });
    });

    test('calculates sold_qty and total_sales correctly', async () => {
        const req = makeReq({ params: { date: '2025-01-10' } });
        const res = makeRes();
        await getDailyReport(req, res, jest.fn());

        const json = res.json.mock.calls[0][0];
        const item = json.items[0];

        // totalFlow = opening(10) + 5am(20) + 12pm(10) + 3pm(5) + return(0) = 45
        // soldQty = 45 - nightStock(5) = 40
        expect(item.sold_qty).toBe(40);
        expect(item.total_sales).toBe(40 * 50); // 2000
    });

    test('admin sees purchase_price and total_profit', async () => {
        const req = makeReq({
            params: { date: '2025-01-10' },
            user: { id: 1, role: 'admin', is_super_admin: false }
        });
        const res = makeRes();
        await getDailyReport(req, res, jest.fn());

        const item = res.json.mock.calls[0][0].items[0];
        expect(item.purchase_price).toBeDefined();
        expect(item.total_profit).toBeDefined();
        // profit = soldQty(40) * (selling(50) - purchase(30)) = 40 * 20 = 800
        expect(item.total_profit).toBe(800);
    });

    test('salesperson does not see purchase_price or total_profit', async () => {
        const req = makeReq({
            params: { date: '2025-01-10' },
            user: { id: 2, role: 'salesperson', is_super_admin: false }
        });
        const res = makeRes();
        await getDailyReport(req, res, jest.fn());

        const json = res.json.mock.calls[0][0];
        const item = json.items[0];
        expect(item.purchase_price).toBeUndefined();
        expect(item.total_profit).toBeUndefined();
        expect(json.totalProfit).toBeUndefined();
    });

    test('identifies the top product by total sales', async () => {
        const req = makeReq({ params: { date: '2025-01-10' } });
        const res = makeRes();
        await getDailyReport(req, res, jest.fn());

        const json = res.json.mock.calls[0][0];
        expect(json.topProduct).toBe('Milk');
    });
});

// ─── getDailyReport — admin userId filter ─────────────────────────────────────

describe('getDailyReport — admin userId filter', () => {
    const inventoryRow = {
        product_id: 1,
        date: new Date('2025-01-10'),
        stock_5am: '10', stock_12pm: '0', stock_3pm: '0',
        route_return: '0', night_stock: '2',
        created_by: 5,
        product: {
            id: 1, name: 'Milk', type: 'FC', unit: 'L', display_order: 1,
            category: { name: 'Dairy', display_order: 1 }
        }
    };

    beforeEach(() => {
        prisma.shift.findFirst.mockResolvedValue(null);
        prisma.user.findMany.mockResolvedValue([]);
        prisma.dailyInventory.findMany
            .mockResolvedValueOnce([inventoryRow])
            .mockResolvedValueOnce([{ product_id: 1, opening_stock: '5' }]);
        getRatesMapForDate.mockResolvedValue({
            1: { selling_price: '50', purchase_price: '30', product_id: 1 }
        });
    });

    test('admin with userId filter restricts data to that salesperson', async () => {
        const req = makeReq({
            params: { date: '2025-01-10' },
            query: { userId: '5' },
            user: { id: 1, role: 'admin', is_super_admin: false }
        });
        const res = makeRes();
        await getDailyReport(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        // The findMany where clause should include created_by: 5
        const findManyArg = prisma.dailyInventory.findMany.mock.calls[0][0];
        expect(findManyArg.where.created_by).toBe(5);
    });

    test('non-admin userId query param is ignored (salesperson sees own data)', async () => {
        const req = makeReq({
            params: { date: '2025-01-10' },
            query: { userId: '99' }, // should be ignored for salesperson
            user: { id: 2, role: 'salesperson', is_super_admin: false }
        });
        const res = makeRes();
        await getDailyReport(req, res, jest.fn());

        const findManyArg = prisma.dailyInventory.findMany.mock.calls[0][0];
        expect(findManyArg.where.created_by).toBe(2); // own ID, not 99
    });
});

// ─── getSalespersonReport ─────────────────────────────────────────────────────

describe('getSalespersonReport — date validation', () => {
    test('throws 400 for invalid fromDate format', async () => {
        const req = makeReq({ params: { fromDate: '01/01/2025', toDate: '2025-01-31' } });
        const res = makeRes();
        const next = jest.fn();
        await getSalespersonReport(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/fromDate/);
    });

    test('throws 400 for invalid toDate format', async () => {
        const req = makeReq({ params: { fromDate: '2025-01-01', toDate: 'bad' } });
        const res = makeRes();
        const next = jest.fn();
        await getSalespersonReport(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/toDate/);
    });

    test('throws 400 when fromDate is after toDate', async () => {
        const req = makeReq({ params: { fromDate: '2025-03-01', toDate: '2025-01-01' } });
        const res = makeRes();
        const next = jest.fn();
        await getSalespersonReport(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/fromDate/);
    });

    test('throws 400 when range exceeds 366 days', async () => {
        const req = makeReq({ params: { fromDate: '2022-01-01', toDate: '2023-06-01' } });
        const res = makeRes();
        const next = jest.fn();
        await getSalespersonReport(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/366/);
    });
});

describe('getSalespersonReport — business logic', () => {
    const inventoryItem = {
        product_id: 1,
        date: new Date('2025-01-10'),
        remaining: '8',
        total_stock: '10',
        created_by: 5,
        user: { username: 'bob', shift: { name: 'Morning' } },
        product: {
            id: 1, name: 'Milk', type: 'FC', unit: 'L',
            display_order: 1,
            category: { name: 'Dairy', display_order: 1 }
        }
    };

    beforeEach(() => {
        prisma.dailyInventory.findMany.mockResolvedValue([inventoryItem]);
        getRatesMapForDate.mockResolvedValue({
            1: { selling_price: '50', purchase_price: '30', product_id: 1 }
        });
    });

    test('returns 200 with salesperson breakdown for valid range', async () => {
        const req = makeReq({
            params: { fromDate: '2025-01-01', toDate: '2025-01-31' },
            user: { id: 1, role: 'admin', is_super_admin: false }
        });
        const res = makeRes();
        await getSalespersonReport(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        const result = res.json.mock.calls[0][0];
        expect(result).toHaveProperty('salespersons');
        expect(result).toHaveProperty('grandTotalSales');
        expect(result).toHaveProperty('grandTotalProfit');
        expect(result.days).toBe(31);
    });

    test('aggregates sold qty and calculates revenue per salesperson', async () => {
        const req = makeReq({
            params: { fromDate: '2025-01-10', toDate: '2025-01-10' },
            user: { id: 1, role: 'admin' }
        });
        const res = makeRes();
        await getSalespersonReport(req, res, jest.fn());

        const result = res.json.mock.calls[0][0];
        const bob = result.salespersons.find(s => s.username === 'bob');
        expect(bob).toBeDefined();
        // sold_qty = 8 (from remaining field), price = 50
        expect(bob.totalSales).toBe(8 * 50);
        expect(bob.totalProfit).toBe(8 * (50 - 30));
    });

    test('returns empty salespersons array when no inventory data', async () => {
        prisma.dailyInventory.findMany.mockResolvedValue([]);

        const req = makeReq({
            params: { fromDate: '2025-02-01', toDate: '2025-02-28' },
            user: { id: 1, role: 'admin' }
        });
        const res = makeRes();
        await getSalespersonReport(req, res, jest.fn());

        const result = res.json.mock.calls[0][0];
        expect(result.salespersons).toHaveLength(0);
        expect(result.grandTotalSales).toBe(0);
        expect(result.grandTotalProfit).toBe(0);
    });

    test('includes fromDate, toDate and days in response', async () => {
        prisma.dailyInventory.findMany.mockResolvedValue([]);

        const req = makeReq({
            params: { fromDate: '2025-01-01', toDate: '2025-01-07' },
            user: { id: 1, role: 'admin' }
        });
        const res = makeRes();
        await getSalespersonReport(req, res, jest.fn());

        const result = res.json.mock.calls[0][0];
        expect(result.fromDate).toBe('2025-01-01');
        expect(result.toDate).toBe('2025-01-07');
        expect(result.days).toBe(7);
    });

    test('sorts salespersons alphabetically by username', async () => {
        const items = [
            {
                ...inventoryItem,
                created_by: 10,
                user: { username: 'zack', shift: null }
            },
            {
                ...inventoryItem,
                created_by: 11,
                user: { username: 'alice', shift: null }
            }
        ];
        prisma.dailyInventory.findMany.mockResolvedValue(items);

        const req = makeReq({
            params: { fromDate: '2025-01-01', toDate: '2025-01-10' },
            user: { id: 1, role: 'admin' }
        });
        const res = makeRes();
        await getSalespersonReport(req, res, jest.fn());

        const result = res.json.mock.calls[0][0];
        expect(result.salespersons[0].username).toBe('alice');
        expect(result.salespersons[1].username).toBe('zack');
    });
});
