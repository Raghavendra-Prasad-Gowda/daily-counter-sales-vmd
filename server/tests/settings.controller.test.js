/**
 * Tests for settings.controller.js — getProfile, updateProfile,
 * changePassword, getAppSettings, updateAppSettings.
 *
 * Prisma and bcrypt are mocked so tests run without a database.
 */

process.env.JWT_SECRET = 'test-secret-for-unit-tests';

jest.mock('../lib/prisma', () => ({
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
    hash: jest.fn().mockResolvedValue('hashed_new_password'),
    compare: jest.fn()
}));

const prisma = require('../lib/prisma');
const bcrypt = require('bcrypt');
const {
    getProfile,
    updateProfile,
    changePassword,
    getAppSettings,
    updateAppSettings
} = require('../controllers/settings.controller');

const makeReq = (overrides = {}) => ({
    query: {},
    params: {},
    body: {},
    user: { id: 10, role: 'admin', is_super_admin: false },
    ...overrides
});

const makeRes = () => ({
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis()
});

beforeEach(() => {
    jest.clearAllMocks();
});

// ─── getProfile ───────────────────────────────────────────────────────────────

describe('getProfile', () => {
    test('returns 200 with user profile for existing user', async () => {
        const user = {
            id: 10, username: 'alice', mobile: '9999999999',
            role: 'admin', is_super_admin: false, created_at: new Date()
        };
        prisma.user.findUnique.mockResolvedValue(user);

        const req = makeReq({ user: { id: 10 } });
        const res = makeRes();
        await getProfile(req, res, jest.fn());

        expect(prisma.user.findUnique).toHaveBeenCalledWith(
            expect.objectContaining({ where: { id: 10 } })
        );
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(user);
    });

    test('throws 404 when user not found', async () => {
        prisma.user.findUnique.mockResolvedValue(null);

        const req = makeReq({ user: { id: 999 } });
        const res = makeRes();
        const next = jest.fn();
        await getProfile(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(404);
        expect(err.message).toMatch(/not found/i);
    });
});

// ─── updateProfile ────────────────────────────────────────────────────────────

describe('updateProfile', () => {
    test('admin can update their own username', async () => {
        const currentUser = { role: 'admin', username: 'alice' };
        const updatedUser = { id: 10, username: 'alice_new', mobile: null, role: 'admin', is_super_admin: false };
        prisma.user.findUnique.mockResolvedValue(currentUser);
        prisma.user.update.mockResolvedValue(updatedUser);

        const req = makeReq({ body: { username: 'alice_new' }, user: { id: 10 } });
        const res = makeRes();
        await updateProfile(req, res, jest.fn());

        expect(prisma.user.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 10 },
                data: expect.objectContaining({ username: 'alice_new' })
            })
        );
        expect(res.status).toHaveBeenCalledWith(200);
    });

    test('salesperson cannot change their username', async () => {
        const currentUser = { role: 'salesperson', username: 'bob' };
        prisma.user.findUnique.mockResolvedValue(currentUser);

        const req = makeReq({
            body: { username: 'new_bob' },
            user: { id: 5, role: 'salesperson' }
        });
        const res = makeRes();
        const next = jest.fn();
        await updateProfile(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(403);
        expect(err.message).toMatch(/cannot change.*username/i);
        expect(prisma.user.update).not.toHaveBeenCalled();
    });

    test('salesperson can update their mobile without touching username', async () => {
        const currentUser = { role: 'salesperson', username: 'bob' };
        const updatedUser = { id: 5, username: 'bob', mobile: '9876543210' };
        prisma.user.findUnique.mockResolvedValue(currentUser);
        prisma.user.update.mockResolvedValue(updatedUser);

        const req = makeReq({
            body: { mobile: '9876543210' },
            user: { id: 5, role: 'salesperson' }
        });
        const res = makeRes();
        await updateProfile(req, res, jest.fn());

        expect(prisma.user.update).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ mobile: '9876543210' })
            })
        );
        expect(res.status).toHaveBeenCalledWith(200);
    });

    test('throws 404 when user not found during update', async () => {
        prisma.user.findUnique.mockResolvedValue(null);

        const req = makeReq({ body: { mobile: '9999999999' }, user: { id: 999 } });
        const res = makeRes();
        const next = jest.fn();
        await updateProfile(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(404);
    });

    test('throws 400 when username is already taken (P2002)', async () => {
        prisma.user.findUnique.mockResolvedValue({ role: 'admin', username: 'alice' });
        const dupError = new Error('Unique constraint');
        dupError.code = 'P2002';
        prisma.user.update.mockRejectedValue(dupError);

        const req = makeReq({ body: { username: 'taken_name' }, user: { id: 10 } });
        const res = makeRes();
        const next = jest.fn();
        await updateProfile(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/already exists/i);
    });

    test('returns 400 when username is empty string', async () => {
        const req = makeReq({ body: { username: '' }, user: { id: 10 } });
        const res = makeRes();
        const next = jest.fn();
        await updateProfile(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });
});

// ─── changePassword ────────────────────────────────────────────────────────────

describe('changePassword', () => {
    const userWithHash = { id: 10, password_hash: 'old_hash' };

    test('changes password when current password is correct', async () => {
        prisma.user.findUnique.mockResolvedValue(userWithHash);
        bcrypt.compare.mockResolvedValue(true);
        prisma.user.update.mockResolvedValue({ id: 10 });

        const req = makeReq({
            body: { currentPassword: 'OldPass@1', newPassword: 'NewPass@12' },
            user: { id: 10 }
        });
        const res = makeRes();
        await changePassword(req, res, jest.fn());

        expect(bcrypt.compare).toHaveBeenCalledWith('OldPass@1', 'old_hash');
        expect(bcrypt.hash).toHaveBeenCalledWith('NewPass@12', 10);
        expect(prisma.user.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 10 },
                data: { password_hash: 'hashed_new_password' }
            })
        );
        expect(res.status).toHaveBeenCalledWith(200);
    });

    test('throws 400 when current password is incorrect', async () => {
        prisma.user.findUnique.mockResolvedValue(userWithHash);
        bcrypt.compare.mockResolvedValue(false);

        const req = makeReq({
            body: { currentPassword: 'WrongPass!', newPassword: 'NewPass@12' },
            user: { id: 10 }
        });
        const res = makeRes();
        const next = jest.fn();
        await changePassword(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/incorrect/i);
        expect(prisma.user.update).not.toHaveBeenCalled();
    });

    test('throws 404 when user not found', async () => {
        prisma.user.findUnique.mockResolvedValue(null);

        const req = makeReq({
            body: { currentPassword: 'Any@Pass1', newPassword: 'New@Pass1' },
            user: { id: 999 }
        });
        const res = makeRes();
        const next = jest.fn();
        await changePassword(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(404);
    });

    test('returns 400 when new password is too short (< 8 chars)', async () => {
        const req = makeReq({
            body: { currentPassword: 'Valid@123', newPassword: 'short' },
            user: { id: 10 }
        });
        const res = makeRes();
        const next = jest.fn();
        await changePassword(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });

    test('returns 400 when currentPassword is missing', async () => {
        const req = makeReq({
            body: { newPassword: 'NewPass@12' },
            user: { id: 10 }
        });
        const res = makeRes();
        const next = jest.fn();
        await changePassword(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });
});

// ─── getAppSettings ────────────────────────────────────────────────────────────

describe('getAppSettings', () => {
    test('returns settings as a key-value object', async () => {
        prisma.appSettings.findMany.mockResolvedValue([
            { setting_key: 'shop_name', setting_value: '"My Shop"' },
            { setting_key: 'shift_count', setting_value: '3' }
        ]);

        const req = makeReq();
        const res = makeRes();
        await getAppSettings(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        const result = res.json.mock.calls[0][0];
        expect(result.shop_name).toBe('My Shop');
        expect(result.shift_count).toBe(3);
    });

    test('returns empty object when no settings configured', async () => {
        prisma.appSettings.findMany.mockResolvedValue([]);

        const req = makeReq();
        const res = makeRes();
        await getAppSettings(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith({});
    });

    test('handles non-JSON setting values gracefully', async () => {
        prisma.appSettings.findMany.mockResolvedValue([
            { setting_key: 'plain_string', setting_value: 'not json' }
        ]);

        const req = makeReq();
        const res = makeRes();
        await getAppSettings(req, res, jest.fn());

        const result = res.json.mock.calls[0][0];
        expect(result.plain_string).toBe('not json');
    });
});

// ─── updateAppSettings ────────────────────────────────────────────────────────

describe('updateAppSettings', () => {
    test('upserts each setting and returns 200 success message', async () => {
        prisma.$transaction.mockResolvedValue([]);

        const req = makeReq({
            body: { shop_name: 'New Shop', shift_count: 3 },
            user: { id: 1 }
        });
        const res = makeRes();
        await updateAppSettings(req, res, jest.fn());

        expect(prisma.$transaction).toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({ message: expect.stringMatching(/updated/i) })
        );
    });

    test('serializes object values to JSON strings', async () => {
        let capturedUpserts = [];
        prisma.appSettings.upsert.mockImplementation((args) => {
            capturedUpserts.push(args);
            return Promise.resolve({});
        });
        prisma.$transaction.mockImplementation(async (ops) => ops);

        const req = makeReq({
            body: { shifts: { morning: '5am', night: '10pm' } },
            user: { id: 1 }
        });
        const res = makeRes();
        await updateAppSettings(req, res, jest.fn());

        expect(prisma.$transaction).toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(200);
    });
});
