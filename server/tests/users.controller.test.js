/**
 * Tests for users.controller.js — getAllUsers, updateUser, deleteUser.
 *
 * Prisma is mocked so tests run without a database.
 */

process.env.JWT_SECRET = 'test-secret-for-unit-tests';

jest.mock('../lib/prisma', () => ({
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

const prisma = require('../lib/prisma');
const { getAllUsers, updateUser, deleteUser, resetPassword } = require('../controllers/users.controller');

const makeReq = (overrides = {}) => ({
    params: {},
    body: {},
    query: {},
    user: { id: 1, role: 'admin', is_super_admin: false },
    ...overrides
});

const makeRes = () => ({
    status: jest.fn().mockReturnThis(),
    send: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis()
});

beforeEach(() => {
    jest.clearAllMocks();
});

// ─── getAllUsers ───────────────────────────────────────────────────────────────

describe('getAllUsers', () => {
    test('hides super admin accounts from non-super-admin callers', async () => {
        const users = [{ id: 2, username: 'bob', is_super_admin: false }];
        prisma.user.findMany.mockResolvedValue(users);

        const req = makeReq({ user: { id: 1, role: 'admin', is_super_admin: false } });
        const res = makeRes();
        await getAllUsers(req, res, jest.fn());

        expect(prisma.user.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ is_super_admin: false })
            })
        );
        expect(res.status).toHaveBeenCalledWith(200);
    });

    test('super admin can see all users (no is_super_admin filter)', async () => {
        prisma.user.findMany.mockResolvedValue([]);

        const req = makeReq({ user: { id: 1, role: 'admin', is_super_admin: true } });
        const res = makeRes();
        await getAllUsers(req, res, jest.fn());

        const call = prisma.user.findMany.mock.calls[0][0];
        // Filter should NOT restrict is_super_admin for super admins
        expect(call.where.is_super_admin).toBeUndefined();
    });

    test('always excludes the calling user from the list', async () => {
        prisma.user.findMany.mockResolvedValue([]);

        const req = makeReq({ user: { id: 5, role: 'admin', is_super_admin: false } });
        const res = makeRes();
        await getAllUsers(req, res, jest.fn());

        expect(prisma.user.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ NOT: { id: 5 } })
            })
        );
    });
});

// ─── updateUser ───────────────────────────────────────────────────────────────

describe('updateUser', () => {
    const regularUser = { id: 10, is_super_admin: false, role: 'salesperson' };

    test('updates a regular user successfully', async () => {
        prisma.user.findUnique.mockResolvedValue(regularUser);
        prisma.user.findFirst.mockResolvedValue(null); // username not taken
        prisma.user.update.mockResolvedValue({ id: 10, username: 'newname', role: 'salesperson' });

        const req = makeReq({
            params: { id: '10' },
            body: { username: 'newname', role: 'salesperson', is_active: true },
            user: { id: 1, role: 'admin', is_super_admin: false }
        });
        const res = makeRes();
        await updateUser(req, res, jest.fn());

        expect(res.status).toHaveBeenCalledWith(200);
    });

    test('throws 403 when non-super-admin tries to edit a super admin', async () => {
        prisma.user.findUnique.mockResolvedValue({ id: 1, is_super_admin: true, role: 'admin' });

        const req = makeReq({
            params: { id: '1' },
            body: { username: 'hack', role: 'salesperson', is_active: true },
            user: { id: 2, role: 'admin', is_super_admin: false }
        });
        const res = makeRes();
        const next = jest.fn();
        await updateUser(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(403);
    });

    test('throws 403 when non-super-admin tries to promote user to admin', async () => {
        prisma.user.findUnique.mockResolvedValue(regularUser);

        const req = makeReq({
            params: { id: '10' },
            body: { role: 'admin' },
            user: { id: 2, role: 'admin', is_super_admin: false }
        });
        const res = makeRes();
        const next = jest.fn();
        await updateUser(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(403);
        expect(prisma.user.update).not.toHaveBeenCalled();
    });

    test('throws 400 when new username is already taken', async () => {
        prisma.user.findUnique.mockResolvedValue(regularUser);
        prisma.user.findFirst.mockResolvedValue({ id: 99 }); // username conflict

        const req = makeReq({
            params: { id: '10' },
            body: { username: 'taken', role: 'salesperson' },
            user: { id: 1, role: 'admin', is_super_admin: true }
        });
        const res = makeRes();
        const next = jest.fn();
        await updateUser(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/already exists/i);
    });

    test('throws 400 for non-numeric user ID', async () => {
        const req = makeReq({
            params: { id: 'xyz' },
            body: { role: 'salesperson' },
            user: { id: 1, role: 'admin', is_super_admin: false }
        });
        const res = makeRes();
        const next = jest.fn();
        await updateUser(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });
});

// ─── deleteUser ───────────────────────────────────────────────────────────────

describe('deleteUser', () => {
    test('deletes a user with no related records', async () => {
        prisma.user.findUnique.mockResolvedValue({
            username: 'alice',
            is_super_admin: false,
            _count: { inventory_entries: 0, inventory_locks: 0, audit_logs: 0 }
        });
        prisma.user.delete.mockResolvedValue({ id: 5 });

        const req = makeReq({ params: { id: '5' } });
        const res = makeRes();
        await deleteUser(req, res, jest.fn());

        expect(prisma.user.delete).toHaveBeenCalledWith({ where: { id: 5 } });
        expect(res.status).toHaveBeenCalledWith(200);
    });

    test('throws 403 when trying to delete a super admin', async () => {
        prisma.user.findUnique.mockResolvedValue({
            username: 'superadmin',
            is_super_admin: true,
            _count: { inventory_entries: 0, inventory_locks: 0, audit_logs: 0 }
        });

        const req = makeReq({ params: { id: '1' } });
        const res = makeRes();
        const next = jest.fn();
        await deleteUser(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(403);
        expect(prisma.user.delete).not.toHaveBeenCalled();
    });

    test('throws 400 when user has associated inventory records', async () => {
        prisma.user.findUnique.mockResolvedValue({
            username: 'salesperson',
            is_super_admin: false,
            _count: { inventory_entries: 10, inventory_locks: 0, audit_logs: 0 }
        });

        const req = makeReq({ params: { id: '3' } });
        const res = makeRes();
        const next = jest.fn();
        await deleteUser(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(err.message).toMatch(/deactivate/i);
        expect(prisma.user.delete).not.toHaveBeenCalled();
    });

    test('throws 404 when user does not exist', async () => {
        prisma.user.findUnique.mockResolvedValue(null);

        const req = makeReq({ params: { id: '999' } });
        const res = makeRes();
        const next = jest.fn();
        await deleteUser(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(404);
    });

    test('throws 400 for non-numeric ID', async () => {
        const req = makeReq({ params: { id: 'bad' } });
        const res = makeRes();
        const next = jest.fn();
        await deleteUser(req, res, next);

        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(400);
        expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });
});

// ─── resetPassword ────────────────────────────────────────────────────────────

describe('resetPassword', () => {
    test('hashes new password and updates user', async () => {
        prisma.user.update.mockResolvedValue({ id: 5 });

        const req = makeReq({
            params: { id: '5' },
            body: { password: 'newpass123' }
        });
        const res = makeRes();
        await resetPassword(req, res, jest.fn());

        expect(prisma.user.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 5 },
                data: { password_hash: 'hashed_password' }
            })
        );
        expect(res.status).toHaveBeenCalledWith(200);
    });

    test('returns 400 when password is too short', async () => {
        const req = makeReq({
            params: { id: '5' },
            body: { password: '123' } // too short
        });
        const res = makeRes();
        const next = jest.fn();
        await resetPassword(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(prisma.user.update).not.toHaveBeenCalled();
    });
});
