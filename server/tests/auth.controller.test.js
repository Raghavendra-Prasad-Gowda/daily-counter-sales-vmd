/**
 * Tests for auth.controller.js — login, register, logout.
 *
 * All external dependencies (Prisma, bcrypt, jsonwebtoken) are mocked so
 * these tests run without a database or real crypto operations.
 */

process.env.JWT_SECRET = 'test-secret-for-unit-tests';

jest.mock('../lib/prisma', () => ({
    user: {
        findUnique: jest.fn(),
        create: jest.fn()
    }
}));

jest.mock('bcrypt', () => ({
    hash: jest.fn().mockResolvedValue('hashed_password'),
    compare: jest.fn()
}));

jest.mock('jsonwebtoken', () => ({
    sign: jest.fn().mockReturnValue('mock.jwt.token')
}));

const prisma = require('../lib/prisma');
const bcrypt = require('bcrypt');

// Helper — creates a minimal req/res/next triple
const makeCtx = (body = {}, user = { id: 1, role: 'admin', is_super_admin: true }) => {
    const req = {
        body,
        user,
        cookies: {},
        headers: {}
    };
    const res = {
        status: jest.fn().mockReturnThis(),
        send: jest.fn().mockReturnThis(),
        json: jest.fn().mockReturnThis(),  // needed by validate() which calls res.status(400).json(...)
        cookie: jest.fn().mockReturnThis(),
        clearCookie: jest.fn().mockReturnThis()
    };
    const next = jest.fn();
    return { req, res, next };
};

const { login, register, logout } = require('../controllers/auth.controller');

beforeEach(() => {
    jest.clearAllMocks();
});

// ─── login ────────────────────────────────────────────────────────────────────

describe('login', () => {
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

        const { req, res, next } = makeCtx({ username: 'alice', password: 'correctpass' });
        await login(req, res, next);

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.send).toHaveBeenCalledWith(
            expect.objectContaining({ accessToken: 'mock.jwt.token', id: 10, role: 'admin' })
        );
        expect(res.cookie).toHaveBeenCalledWith('token', 'mock.jwt.token', expect.any(Object));
        expect(next).not.toHaveBeenCalled();
    });

    test('throws 401 when user does not exist', async () => {
        prisma.user.findUnique.mockResolvedValue(null);

        const { req, res, next } = makeCtx({ username: 'ghost', password: 'any' });
        await login(req, res, next);

        // asyncHandler routes unhandled errors to next()
        expect(next).toHaveBeenCalled();
        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(401);
        expect(err.message).toMatch(/invalid/i);
    });

    test('throws 401 when account is inactive', async () => {
        prisma.user.findUnique.mockResolvedValue({ ...activeUser, is_active: false });

        const { req, res, next } = makeCtx({ username: 'alice', password: 'any' });
        await login(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(401);
        expect(err.message).toMatch(/inactive/i);
    });

    test('throws 401 when password is wrong', async () => {
        prisma.user.findUnique.mockResolvedValue(activeUser);
        bcrypt.compare.mockResolvedValue(false);

        const { req, res, next } = makeCtx({ username: 'alice', password: 'wrong' });
        await login(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(401);
        expect(err.message).toMatch(/invalid/i);
    });

    test('returns 400 when username is missing', async () => {
        const { req, res, next } = makeCtx({ password: 'somepassword' });
        await login(req, res, next);

        // validate() sends 400 directly (does not call next)
        expect(res.status).toHaveBeenCalledWith(400);
        expect(next).not.toHaveBeenCalled();
        expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });
});

// ─── register ─────────────────────────────────────────────────────────────────

describe('register', () => {
    test('creates a salesperson and returns 201', async () => {
        prisma.user.findUnique.mockResolvedValue(null); // username is free
        prisma.user.create.mockResolvedValue({ id: 5 });

        const { req, res, next } = makeCtx(
            { username: 'bob', password: 'secret99', role: 'salesperson' },
            { id: 1, role: 'admin', is_super_admin: true }
        );
        await register(req, res, next);

        expect(res.status).toHaveBeenCalledWith(201);
        expect(prisma.user.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ username: 'bob', role: 'salesperson' })
            })
        );
    });

    test('allows super admin to create an admin user', async () => {
        prisma.user.findUnique.mockResolvedValue(null);
        prisma.user.create.mockResolvedValue({ id: 6 });

        const { req, res, next } = makeCtx(
            { username: 'newadmin', password: 'secure99', role: 'admin' },
            { id: 1, role: 'admin', is_super_admin: true }
        );
        await register(req, res, next);

        expect(res.status).toHaveBeenCalledWith(201);
    });

    test('throws 403 when a non-super-admin tries to create an admin', async () => {
        const { req, res, next } = makeCtx(
            { username: 'hacker', password: 'pass1234', role: 'admin' },
            { id: 2, role: 'admin', is_super_admin: false }
        );
        await register(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(403);
        expect(prisma.user.create).not.toHaveBeenCalled();
    });

    test('throws 400 when username already exists', async () => {
        prisma.user.findUnique.mockResolvedValue({ id: 99 }); // username taken

        const { req, res, next } = makeCtx(
            { username: 'existing', password: 'pass1234', role: 'salesperson' },
            { id: 1, role: 'admin', is_super_admin: true }
        );
        await register(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/already exists/i);
        expect(prisma.user.create).not.toHaveBeenCalled();
    });

    test('returns 400 when password is too short', async () => {
        const { req, res, next } = makeCtx(
            { username: 'newuser', password: '123', role: 'salesperson' },
            { id: 1, role: 'admin', is_super_admin: true }
        );
        await register(req, res, next);

        // Zod validation fails → validate() sends 400 directly
        expect(res.status).toHaveBeenCalledWith(400);
        expect(prisma.user.create).not.toHaveBeenCalled();
    });
});

// ─── logout ───────────────────────────────────────────────────────────────────

describe('logout', () => {
    test('clears the token cookie and returns 200', () => {
        const { req, res } = makeCtx();
        logout(req, res);

        expect(res.clearCookie).toHaveBeenCalledWith('token', expect.any(Object));
        expect(res.status).toHaveBeenCalledWith(200);
    });
});
