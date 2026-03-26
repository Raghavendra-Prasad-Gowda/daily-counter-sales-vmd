/**
 * Tests for shift-lock.controller.js — getShiftLockStatus, lockShift, unlockShift.
 *
 * Prisma is mocked so tests run without a database.
 */

process.env.JWT_SECRET = 'test-secret-for-unit-tests';

jest.mock('../lib/prisma', () => ({
    shift: {
        findMany: jest.fn()
    },
    shiftLock: {
        findMany: jest.fn(),
        upsert: jest.fn()
    }
}));

const prisma = require('../lib/prisma');
const { getShiftLockStatus, lockShift, unlockShift } = require('../controllers/shift-lock.controller');

const makeReq = (overrides = {}) => ({
    params: {},
    body: {},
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

// ─── getShiftLockStatus ───────────────────────────────────────────────────────

describe('getShiftLockStatus', () => {
    const shifts = [
        { id: 1, name: 'Morning', login_time: '05:00', display_order: 1, is_last_shift: false },
        { id: 2, name: 'Evening', login_time: '22:00', display_order: 2, is_last_shift: true }
    ];

    test('returns all shifts with locked status merged from DB', async () => {
        prisma.shift.findMany.mockResolvedValue(shifts);
        prisma.shiftLock.findMany.mockResolvedValue([
            {
                shift_id: 1,
                is_locked: true,
                locked_at: new Date('2025-01-10T06:00:00'),
                locker: { id: 5, username: 'alice' }
            }
        ]);

        const req = makeReq({ params: { date: '2025-01-10' } });
        const res = makeRes();
        await getShiftLockStatus(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        const result = res.json.mock.calls[0][0];
        expect(result).toHaveLength(2);

        const lockedShift = result.find(s => s.shift_id === 1);
        expect(lockedShift.is_locked).toBe(true);
        expect(lockedShift.locked_by).toEqual({ id: 5, username: 'alice' });

        const unlockedShift = result.find(s => s.shift_id === 2);
        expect(unlockedShift.is_locked).toBe(false);
        expect(unlockedShift.locked_by).toBeNull();
    });

    test('returns all shifts with is_locked=false when no locks exist', async () => {
        prisma.shift.findMany.mockResolvedValue(shifts);
        prisma.shiftLock.findMany.mockResolvedValue([]);

        const req = makeReq({ params: { date: '2025-01-10' } });
        const res = makeRes();
        await getShiftLockStatus(req, res, jest.fn());

        const result = res.json.mock.calls[0][0];
        expect(result.every(s => s.is_locked === false)).toBe(true);
        expect(result.every(s => s.locked_by === null)).toBe(true);
    });

    test('returns 200 with empty array when no shifts configured', async () => {
        prisma.shift.findMany.mockResolvedValue([]);
        prisma.shiftLock.findMany.mockResolvedValue([]);

        const req = makeReq({ params: { date: '2025-01-10' } });
        const res = makeRes();
        await getShiftLockStatus(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith([]);
    });

    test('throws 400 for invalid date format', async () => {
        const req = makeReq({ params: { date: 'not-a-date' } });
        const res = makeRes();
        const next = jest.fn();
        await getShiftLockStatus(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/invalid date/i);
    });

    test('includes shift metadata in each result entry', async () => {
        prisma.shift.findMany.mockResolvedValue(shifts);
        prisma.shiftLock.findMany.mockResolvedValue([]);

        const req = makeReq({ params: { date: '2025-01-10' } });
        const res = makeRes();
        await getShiftLockStatus(req, res, jest.fn());

        const result = res.json.mock.calls[0][0];
        expect(result[0]).toMatchObject({
            shift_id: 1,
            shift_name: 'Morning',
            display_order: 1,
            is_last_shift: false
        });
    });
});

// ─── lockShift ────────────────────────────────────────────────────────────────

describe('lockShift', () => {
    test('locks a shift and returns 200 with the lock record', async () => {
        const lock = { id: 1, date: new Date('2025-01-10'), shift_id: 1, is_locked: true };
        prisma.shiftLock.upsert.mockResolvedValue(lock);

        const req = makeReq({
            params: { date: '2025-01-10', shiftId: '1' },
            user: { id: 5 }
        });
        const res = makeRes();
        await lockShift(req, res, jest.fn());

        expect(prisma.shiftLock.upsert).toHaveBeenCalledWith(
            expect.objectContaining({
                update: expect.objectContaining({ is_locked: true, locked_by: 5 }),
                create: expect.objectContaining({ is_locked: true, locked_by: 5 })
            })
        );
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(lock);
    });

    test('throws 400 for invalid date format', async () => {
        const req = makeReq({ params: { date: 'bad-date', shiftId: '1' } });
        const res = makeRes();
        const next = jest.fn();
        await lockShift(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(prisma.shiftLock.upsert).not.toHaveBeenCalled();
    });

    test('throws 400 for invalid shift ID (zero)', async () => {
        const req = makeReq({ params: { date: '2025-01-10', shiftId: '0' } });
        const res = makeRes();
        const next = jest.fn();
        await lockShift(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/invalid shift/i);
    });

    test('throws 400 for negative shift ID', async () => {
        const req = makeReq({ params: { date: '2025-01-10', shiftId: '-1' } });
        const res = makeRes();
        const next = jest.fn();
        await lockShift(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
    });

    test('throws 400 for non-numeric shift ID', async () => {
        const req = makeReq({ params: { date: '2025-01-10', shiftId: 'abc' } });
        const res = makeRes();
        const next = jest.fn();
        await lockShift(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
    });

    test('uses upsert so repeated lock calls are idempotent', async () => {
        prisma.shiftLock.upsert.mockResolvedValue({ id: 1, is_locked: true });

        const req = makeReq({ params: { date: '2025-01-10', shiftId: '2' }, user: { id: 1 } });
        const res = makeRes();
        await lockShift(req, res, jest.fn());

        expect(prisma.shiftLock.upsert).toHaveBeenCalledTimes(1);
        expect(res.status).toHaveBeenCalledWith(200);
    });
});

// ─── unlockShift ──────────────────────────────────────────────────────────────

describe('unlockShift', () => {
    test('unlocks a shift and returns 200 with lock record', async () => {
        const lock = { id: 1, date: new Date('2025-01-10'), shift_id: 1, is_locked: false };
        prisma.shiftLock.upsert.mockResolvedValue(lock);

        const req = makeReq({
            params: { date: '2025-01-10', shiftId: '1' },
            user: { id: 3 }
        });
        const res = makeRes();
        await unlockShift(req, res, jest.fn());

        expect(prisma.shiftLock.upsert).toHaveBeenCalledWith(
            expect.objectContaining({
                update: expect.objectContaining({ is_locked: false, locked_by: 3, locked_at: null }),
                create: expect.objectContaining({ is_locked: false, locked_by: 3 })
            })
        );
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(lock);
    });

    test('throws 400 for invalid date format', async () => {
        const req = makeReq({ params: { date: 'not-valid', shiftId: '1' } });
        const res = makeRes();
        const next = jest.fn();
        await unlockShift(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(prisma.shiftLock.upsert).not.toHaveBeenCalled();
    });

    test('throws 400 for invalid shift ID (zero)', async () => {
        const req = makeReq({ params: { date: '2025-01-10', shiftId: '0' } });
        const res = makeRes();
        const next = jest.fn();
        await unlockShift(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
    });

    test('throws 400 for non-numeric shift ID', async () => {
        const req = makeReq({ params: { date: '2025-01-10', shiftId: 'x' } });
        const res = makeRes();
        const next = jest.fn();
        await unlockShift(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
    });

    test('sets locked_at to null on unlock', async () => {
        prisma.shiftLock.upsert.mockResolvedValue({ is_locked: false, locked_at: null });

        const req = makeReq({ params: { date: '2025-01-10', shiftId: '1' }, user: { id: 1 } });
        const res = makeRes();
        await unlockShift(req, res, jest.fn());

        const upsertArg = prisma.shiftLock.upsert.mock.calls[0][0];
        expect(upsertArg.update.locked_at).toBeNull();
    });
});
