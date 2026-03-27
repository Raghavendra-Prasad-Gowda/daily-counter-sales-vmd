const jwt = require('jsonwebtoken');
const { verifyToken, isAdmin, isSuperAdmin } = require('../middleware/auth.middleware');

// Set JWT_SECRET before loading modules that might need it
process.env.JWT_SECRET = 'test-secret-for-unit-tests';

const makeRes = () => ({
    status: jest.fn().mockReturnThis(),
    send: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis()
});

describe('verifyToken', () => {
    const validPayload = { id: 42, role: 'admin', isSuperAdmin: false };

    const makeToken = (payload = validPayload, secret = process.env.JWT_SECRET) =>
        jwt.sign(payload, secret, { expiresIn: '1h' });

    test('sets req.user from a valid cookie token', (done) => {
        const token = makeToken();
        const req = { cookies: { token }, headers: {} };
        const res = makeRes();

        verifyToken(req, res, () => {
            expect(req.user).toMatchObject({ id: 42, role: 'admin', is_super_admin: false });
            done();
        });
    });

    test('sets req.user from Authorization Bearer header', (done) => {
        const token = makeToken();
        const req = { cookies: {}, headers: { authorization: `Bearer ${token}` } };
        const res = makeRes();

        verifyToken(req, res, () => {
            expect(req.user.id).toBe(42);
            done();
        });
    });

    test('sets req.user from x-access-token header', (done) => {
        const token = makeToken();
        const req = { cookies: {}, headers: { 'x-access-token': token } };
        const res = makeRes();

        verifyToken(req, res, () => {
            expect(req.user.id).toBe(42);
            done();
        });
    });

    test('returns 403 when no token is provided', () => {
        const req = { cookies: {}, headers: {} };
        const res = makeRes();
        const next = jest.fn();

        verifyToken(req, res, next);

        expect(res.status).toHaveBeenCalledWith(403);
        expect(next).not.toHaveBeenCalled();
    });

    test('returns 401 when token is signed with wrong secret', (done) => {
        const token = makeToken(validPayload, 'wrong-secret');
        const req = { cookies: { token }, headers: {} };
        const res = makeRes();
        const next = jest.fn();

        // jwt.verify invokes its callback asynchronously after signature
        // verification fails. We use done so Jest waits for the callback before
        // evaluating assertions — without done the test would end immediately and
        // the assertions would never be reached (false positive).
        verifyToken(req, res, () => {
            done.fail('next() should not be called for an invalid token');
        });

        setImmediate(() => {
            expect(res.status).toHaveBeenCalledWith(401);
            expect(next).not.toHaveBeenCalled();
            done();
        });
    });

    test('maps isSuperAdmin payload field to req.user.is_super_admin', (done) => {
        const token = makeToken({ id: 1, role: 'admin', isSuperAdmin: true });
        const req = { cookies: { token }, headers: {} };
        const res = makeRes();

        verifyToken(req, res, () => {
            expect(req.user.is_super_admin).toBe(true);
            done();
        });
    });
});

describe('isAdmin', () => {
    test('calls next() for admin users', () => {
        const req = { user: { role: 'admin' } };
        const res = makeRes();
        const next = jest.fn();

        isAdmin(req, res, next);
        expect(next).toHaveBeenCalled();
    });

    test('returns 403 for salesperson users', () => {
        const req = { user: { role: 'salesperson' } };
        const res = makeRes();
        const next = jest.fn();

        isAdmin(req, res, next);
        expect(res.status).toHaveBeenCalledWith(403);
        expect(next).not.toHaveBeenCalled();
    });
});

describe('isSuperAdmin', () => {
    test('calls next() for admin + super_admin users', () => {
        const req = { user: { role: 'admin', is_super_admin: true } };
        const res = makeRes();
        const next = jest.fn();

        isSuperAdmin(req, res, next);
        expect(next).toHaveBeenCalled();
    });

    test('returns 403 for admin without super_admin flag', () => {
        const req = { user: { role: 'admin', is_super_admin: false } };
        const res = makeRes();
        const next = jest.fn();

        isSuperAdmin(req, res, next);
        expect(res.status).toHaveBeenCalledWith(403);
        expect(next).not.toHaveBeenCalled();
    });

    test('returns 403 for salesperson', () => {
        const req = { user: { role: 'salesperson', is_super_admin: false } };
        const res = makeRes();
        const next = jest.fn();

        isSuperAdmin(req, res, next);
        expect(res.status).toHaveBeenCalledWith(403);
        expect(next).not.toHaveBeenCalled();
    });
});
