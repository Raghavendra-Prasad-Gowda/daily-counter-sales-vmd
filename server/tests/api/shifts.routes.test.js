/**
 * API tests for /api/shifts routes.
 */

process.env.JWT_SECRET = 'test-secret-for-api-tests';

jest.mock('../../lib/prisma', () => ({
    shift: {
        findMany: jest.fn()
    }
}));

const request = require('supertest');
const jwt = require('jsonwebtoken');
const prisma = require('../../lib/prisma');
const app = require('../../app');

const SECRET = process.env.JWT_SECRET;

const makeAdminToken = () =>
    jwt.sign({ id: 1, role: 'admin', isSuperAdmin: false }, SECRET, { expiresIn: '1h' });

const makeSalespersonToken = () =>
    jwt.sign({ id: 2, role: 'salesperson', isSuperAdmin: false }, SECRET, { expiresIn: '1h' });

beforeEach(() => {
    jest.clearAllMocks();
});

// ─── GET /api/shifts ──────────────────────────────────────────────────────────

describe('GET /api/shifts', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).get('/api/shifts');
        expect(res.status).toBe(403);
    });

    test('returns 401 when token is invalid', async () => {
        const res = await request(app)
            .get('/api/shifts')
            .set('Authorization', 'Bearer bad.token.here');
        expect(res.status).toBe(401);
    });

    test('returns 200 with shifts for authenticated admin', async () => {
        const shifts = [
            { id: 1, name: 'Morning', display_order: 1 },
            { id: 2, name: 'Evening', display_order: 2 }
        ];
        prisma.shift.findMany.mockResolvedValue(shifts);

        const res = await request(app)
            .get('/api/shifts')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
        expect(res.body).toEqual(shifts);
    });

    test('salesperson can access shifts', async () => {
        prisma.shift.findMany.mockResolvedValue([]);

        const res = await request(app)
            .get('/api/shifts')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(200);
    });

    test('token passed via cookie is accepted', async () => {
        prisma.shift.findMany.mockResolvedValue([]);
        const token = makeAdminToken();

        const res = await request(app)
            .get('/api/shifts')
            .set('Cookie', `token=${token}`);

        expect(res.status).toBe(200);
    });
});
