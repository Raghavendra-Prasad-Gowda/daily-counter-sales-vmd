/**
 * API tests for /api/settings routes.
 */

process.env.JWT_SECRET = 'test-secret-for-api-tests';

jest.mock('../../lib/prisma', () => ({
    user: {
        findUnique: jest.fn(),
        update: jest.fn()
    },
    appSettings: {
        findMany: jest.fn(),
        upsert: jest.fn()
    },
    $transaction: jest.fn()
}));

jest.mock('bcrypt', () => ({
    hash: jest.fn().mockResolvedValue('hashed_password'),
    compare: jest.fn().mockResolvedValue(true)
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

// ─── GET /api/settings/profile ────────────────────────────────────────────────

describe('GET /api/settings/profile', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).get('/api/settings/profile');
        expect(res.status).toBe(403);
    });

    test('returns 200 with profile for authenticated user', async () => {
        const user = { id: 1, username: 'alice', role: 'admin' };
        prisma.user.findUnique.mockResolvedValue(user);

        const res = await request(app)
            .get('/api/settings/profile')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
        expect(res.body.username).toBe('alice');
    });

    test('salesperson can access their own profile', async () => {
        const user = { id: 2, username: 'bob', role: 'salesperson' };
        prisma.user.findUnique.mockResolvedValue(user);

        const res = await request(app)
            .get('/api/settings/profile')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(200);
    });
});

// ─── PUT /api/settings/profile ────────────────────────────────────────────────

describe('PUT /api/settings/profile', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app)
            .put('/api/settings/profile')
            .send({ mobile: '1234567890' });
        expect(res.status).toBe(403);
    });

    test('returns 200 when authenticated user updates profile', async () => {
        prisma.user.findUnique.mockResolvedValue({ id: 1, role: 'admin', username: 'alice' });
        prisma.user.update.mockResolvedValue({ id: 1, mobile: '1234567890' });

        const res = await request(app)
            .put('/api/settings/profile')
            .set('Authorization', `Bearer ${makeAdminToken()}`)
            .send({ mobile: '1234567890' });

        expect(res.status).toBe(200);
    });
});

// ─── POST /api/settings/change-password ──────────────────────────────────────

describe('POST /api/settings/change-password', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app)
            .post('/api/settings/change-password')
            .send({ current_password: 'old', new_password: 'newpass123' });
        expect(res.status).toBe(403);
    });

    test('returns 200 when authenticated user changes password', async () => {
        prisma.user.findUnique.mockResolvedValue({
            id: 1,
            username: 'alice',
            password_hash: 'hashed'
        });
        prisma.user.update.mockResolvedValue({ id: 1 });

        const res = await request(app)
            .post('/api/settings/change-password')
            .set('Authorization', `Bearer ${makeAdminToken()}`)
            .send({ currentPassword: 'oldpass', newPassword: 'newpass123' });

        expect(res.status).toBe(200);
    });

    test('returns 400 when new password is too short', async () => {
        const res = await request(app)
            .post('/api/settings/change-password')
            .set('Authorization', `Bearer ${makeAdminToken()}`)
            .send({ currentPassword: 'oldpass', newPassword: '123' });

        expect(res.status).toBe(400);
    });
});

// ─── GET /api/settings/app ────────────────────────────────────────────────────

describe('GET /api/settings/app', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app).get('/api/settings/app');
        expect(res.status).toBe(403);
    });

    test('returns 200 with app settings for authenticated user', async () => {
        prisma.appSettings.findMany.mockResolvedValue([]);

        const res = await request(app)
            .get('/api/settings/app')
            .set('Authorization', `Bearer ${makeAdminToken()}`);

        expect(res.status).toBe(200);
    });

    test('salesperson can read app settings', async () => {
        prisma.appSettings.findMany.mockResolvedValue([]);

        const res = await request(app)
            .get('/api/settings/app')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`);

        expect(res.status).toBe(200);
    });
});

// ─── PUT /api/settings/app ────────────────────────────────────────────────────

describe('PUT /api/settings/app', () => {
    test('returns 403 when no token provided', async () => {
        const res = await request(app)
            .put('/api/settings/app')
            .send({ shop_name: 'New Shop' });
        expect(res.status).toBe(403);
    });

    test('returns 403 when salesperson tries to update app settings', async () => {
        const res = await request(app)
            .put('/api/settings/app')
            .set('Authorization', `Bearer ${makeSalespersonToken()}`)
            .send({ shop_name: 'New Shop' });

        expect(res.status).toBe(403);
        expect(res.body.message).toMatch(/require admin/i);
    });

    test('returns 200 when admin updates app settings', async () => {
        prisma.appSettings.upsert.mockResolvedValue({ setting_key: 'shop_name', setting_value: 'New Shop' });
        prisma.$transaction.mockResolvedValue([]);

        const res = await request(app)
            .put('/api/settings/app')
            .set('Authorization', `Bearer ${makeAdminToken()}`)
            .send({ shop_name: 'New Shop' });

        expect(res.status).toBe(200);
    });
});
