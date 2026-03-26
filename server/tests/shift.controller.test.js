/**
 * Tests for shift.controller.js — getShifts.
 *
 * Prisma is mocked so tests run without a database.
 */

process.env.JWT_SECRET = 'test-secret-for-unit-tests';

jest.mock('../lib/prisma', () => ({
    shift: {
        findMany: jest.fn()
    }
}));

const prisma = require('../lib/prisma');
const { getShifts } = require('../controllers/shift.controller');

const makeRes = () => ({
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis()
});

beforeEach(() => {
    jest.clearAllMocks();
});

describe('getShifts', () => {
    test('returns all shifts ordered by display_order ascending', async () => {
        const shifts = [
            { id: 1, name: 'Morning', display_order: 1, login_time: '05:00', is_last_shift: false },
            { id: 2, name: 'Midday', display_order: 2, login_time: '12:00', is_last_shift: false },
            { id: 3, name: 'Evening', display_order: 3, login_time: '22:00', is_last_shift: true }
        ];
        prisma.shift.findMany.mockResolvedValue(shifts);

        const req = { user: { id: 1, role: 'admin' } };
        const res = makeRes();
        await getShifts(req, res, jest.fn());

        expect(prisma.shift.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ orderBy: { display_order: 'asc' } })
        );
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(shifts);
    });

    test('returns empty array when no shifts are configured', async () => {
        prisma.shift.findMany.mockResolvedValue([]);

        const req = { user: { id: 1, role: 'admin' } };
        const res = makeRes();
        await getShifts(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith([]);
    });

    test('returns single shift correctly', async () => {
        const shift = { id: 1, name: 'Morning', display_order: 1, login_time: '05:00', is_last_shift: true };
        prisma.shift.findMany.mockResolvedValue([shift]);

        const req = { user: { id: 1 } };
        const res = makeRes();
        await getShifts(req, res, jest.fn());

        const result = res.json.mock.calls[0][0];
        expect(result).toHaveLength(1);
        expect(result[0].name).toBe('Morning');
    });
});
