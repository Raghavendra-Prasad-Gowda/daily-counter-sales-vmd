/**
 * API tests for /api/users routes.
 * All endpoints require admin role.
 */

process.env.JWT_SECRET = 'test-secret-for-api-tests';

jest.mock('../../lib/prisma', () => ({
    user: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        delete: jest.fn()
    }
}));

jest.mock('bcrypt', () => ({
    hash: jest.fn().mockResolvedValue('hashed_password')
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

// ─── GET /api/users ───────────────────────────────────────────────────────────

describe('GET /api/users', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).get('/api/users');
        expect(res.status).toBe(403);
    });

    test('returns 403 when salesperson tries to access users', async () => {
        const res = await request(app)
            .get('/api/users')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(403);
        expect(res.body.message).toMatch(/require admin/i);
    });

    test('returns 200 with users list when admin requests', async () => {
        const users = [{ id: 2, username: 'bob', role: 'salesperson' }];
        prisma.user.findMany.mockResolvedValue(users);

        const res = await request(app)
            .get('/api/users')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
        expect(res.body).toEqual(users);
    });
});

// ─── PUT /api/users/:id ───────────────────────────────────────────────────────

describe('PUT /api/users/:id', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app)
            .put('/api/users/2')
            .send({ is_active: false });
        expect(res.status).toBe(403);
    });

    test('returns 403 when salesperson tries to update a user', async () => {
        const res = await request(app)
            .put('/api/users/2')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`)
            .send({ is_active: false });

        expect(res.status).toBe(403);
    });

    test('returns 200 when admin updates a user', async () => {
        const updated = { id: 2, username: 'bob', is_active: false };
        prisma.user.findUnique.mockResolvedValue({ id: 2, is_super_admin: false, role: 'salesperson' });
        prisma.user.findFirst.mockResolvedValue(null);
        prisma.user.update.mockResolvedValue(updated);

        const res = await request(app)
            .put('/api/users/2')
            .set('Authorization', `Bearer ${makeAdminToken()}`)
            .send({ is_active: false });

        expect(res.status).toBe(200);
    });
});

// ─── POST /api/users/:id/reset-password ──────────────────────────────────────

describe('POST /api/users/:id/reset-password', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app)
            .post('/api/users/2/reset-password')
            .send({ new_password: 'newpass123' });
        expect(res.status).toBe(403);
    });

    test('returns 403 when salesperson tries to reset password', async () => {
        const res = await request(app)
            .post('/api/users/2/reset-password')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`)
            .send({ new_password: 'newpass123' });

        expect(res.status).toBe(403);
    });

    test('returns 200 when admin resets a user password', async () => {
        prisma.user.update.mockResolvedValue({ id: 2 });

        const res = await request(app)
            .post('/api/users/2/reset-password')
            .set('Authorization', `Bearer ${makeAdminToken()}`)
            .send({ password: 'newpass123' });

        expect(res.status).toBe(200);
    });

    test('returns 400 when password is too short', async () => {
        const res = await request(app)
            .post('/api/users/2/reset-password')
            .set('Authorization', `Bearer ${makeAdminToken()}`)
            .send({ password: '123' });

        expect(res.status).toBe(400);
    });
});

// ─── DELETE /api/users/:id ────────────────────────────────────────────────────

describe('DELETE /api/users/:id', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).delete('/api/users/2');
        expect(res.status).toBe(403);
    });

    test('returns 403 when salesperson tries to delete a user', async () => {
        const res = await request(app)
            .delete('/api/users/2')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(403);
    });

    test('returns 200 when admin deletes a user', async () => {
        prisma.user.findUnique.mockResolvedValue({
            id: 2,
            username: 'bob',
            is_super_admin: false,
            _count: { inventory_entries: 0, inventory_locks: 0, audit_logs: 0 }
        });
        prisma.user.delete.mockResolvedValue({ id: 2 });

        const res = await request(app)
            .delete('/api/users/2')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
    });
});
