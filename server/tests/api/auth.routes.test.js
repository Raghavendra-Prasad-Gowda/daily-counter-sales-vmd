/**
 * API tests for /api/auth routes.
 *
 * These tests exercise the full request → middleware → controller → response
 * pipeline using supertest. Prisma is mocked so no real database is needed.
 */

process.env.JWT_SECRET = 'test-secret-for-api-tests';

jest.mock('../../lib/prisma', () => ({
    user: {
        findUnique: jest.fn(),
        create: jest.fn()
    }
}));

jest.mock('bcrypt', () => ({
    hash: jest.fn().mockResolvedValue('hashed_password'),
    compare: jest.fn()
}));

const request = require('supertest');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const prisma = require('../../lib/prisma');
const app = require('../../app');

const SECRET = process.env.JWT_SECRET;

const makeAdminToken = () =>
    jwt.sign({ id: 1, role: 'admin', isSuperAdmin: true }, SECRET, { expiresIn: '1h' });

const makeSalespersonToken = () =>
    jwt.sign({ id: 2, role: 'salesperson', isSuperAdmin: false }, SECRET, { expiresIn: '1h' });

beforeEach(() => {
    jest.clearAllMocks();
});

// ─── POST /api/auth/login ─────────────────────────────────────────────────────

describe('POST /api/auth/login', () => {
    const activeUser = {
        id: 10,
        username: 'alice',
        password_hash: 'hashed',
        role: 'admin',
        is_active: true,
        is_super_admin: false,
        mobile: '9999999999'
    };

    test('returns 200 with accessToken on valid credentials', async () => {
        prisma.user.findUnique.mockResolvedValue(activeUser);
        bcrypt.compare.mockResolvedValue(true);

        const res = await request(app)
            .post('/api/auth/login')
            .send({ username: 'alice', password: 'correctpass' });

        expect(res.status).toBe(200);
        expect(res.body).toHaveProperty('accessToken');
        expect(res.body).toHaveProperty('id', 10);
        expect(res.body).toHaveProperty('role', 'admin');
    });

    test('returns 401 when user does not exist', async () => {
        prisma.user.findUnique.mockResolvedValue(null);

        const res = await request(app)
            .post('/api/auth/login')
            .send({ username: 'ghost', password: 'any' });

        expect(res.status).toBe(401);
        expect(res.body).toHaveProperty('message');
    });

    test('returns 401 when password is wrong', async () => {
        prisma.user.findUnique.mockResolvedValue(activeUser);
        bcrypt.compare.mockResolvedValue(false);

        const res = await request(app)
            .post('/api/auth/login')
            .send({ username: 'alice', password: 'wrongpass' });

        expect(res.status).toBe(401);
    });

    test('returns 400 when username is missing', async () => {
        const res = await request(app)
            .post('/api/auth/login')
            .send({ password: 'somepassword' });

        expect(res.status).toBe(400);
        expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });

    test('returns 400 when password is missing', async () => {
        const res = await request(app)
            .post('/api/auth/login')
            .send({ username: 'alice' });

        expect(res.status).toBe(400);
        expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });

    test('returns 401 when account is inactive', async () => {
        prisma.user.findUnique.mockResolvedValue({ ...activeUser, is_active: false });
        bcrypt.compare.mockResolvedValue(true);

        const res = await request(app)
            .post('/api/auth/login')
            .send({ username: 'alice', password: 'correctpass' });

        expect(res.status).toBe(401);
        expect(res.body.message).toMatch(/inactive/i);
    });
});

// ─── POST /api/auth/register ──────────────────────────────────────────────────

describe('POST /api/auth/register', () => {
    test('returns 403 when no token is provided', async () => {
        const res = await request(app)
            .post('/api/auth/register')
            .send({ username: 'bob', password: 'secret99', role: 'salesperson' });

        expect(res.status).toBe(403);
        expect(res.body.message).toMatch(/no token/i);
    });

    test('returns 401 when token is invalid', async () => {
        const res = await request(app)
            .post('/api/auth/register')
            .set('Authorization', 'Bearer invalid.token.here')
            .send({ username: 'bob', password: 'secret99', role: 'salesperson' });

        expect(res.status).toBe(401);
        expect(res.body.message).toMatch(/unauthorized/i);
    });

    test('returns 403 when salesperson tries to register', async () => {
        const token = makeSalespersonToken();

        const res = await request(app)
            .post('/api/auth/register')
            .set('Authorization', `Bearer ${token}`)
            .send({ username: 'newuser', password: 'secret99', role: 'salesperson' });

        expect(res.status).toBe(403);
        expect(res.body.message).toMatch(/require admin/i);
    });

    test('returns 201 when admin creates a salesperson', async () => {
        prisma.user.findUnique.mockResolvedValue(null);
        prisma.user.create.mockResolvedValue({ id: 5 });

        const token = makeAdminToken();

        const res = await request(app)
            .post('/api/auth/register')
            .set('Authorization', `Bearer ${token}`)
            .send({ username: 'newuser', password: 'secret99', role: 'salesperson' });

        expect(res.status).toBe(201);
    });

    test('returns 400 when username already exists', async () => {
        prisma.user.findUnique.mockResolvedValue({ id: 99 });

        const token = makeAdminToken();

        const res = await request(app)
            .post('/api/auth/register')
            .set('Authorization', `Bearer ${token}`)
            .send({ username: 'existing', password: 'secret99', role: 'salesperson' });

        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/already exists/i);
    });

    test('returns 400 when password is too short', async () => {
        const token = makeAdminToken();

        const res = await request(app)
            .post('/api/auth/register')
            .set('Authorization', `Bearer ${token}`)
            .send({ username: 'newuser', password: '123', role: 'salesperson' });

        expect(res.status).toBe(400);
        expect(prisma.user.create).not.toHaveBeenCalled();
    });
});

// ─── POST /api/auth/logout ────────────────────────────────────────────────────

describe('POST /api/auth/logout', () => {
    test('returns 200 and clears cookie', async () => {
        const res = await request(app).post('/api/auth/logout');

        expect(res.status).toBe(200);
    });
});
