const { schemas, validate } = require('../utils/validate');

// Helper: create fake req/res for the validate() function
const makeReqRes = (body) => {
    const req = { body };
    const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn().mockReturnThis()
    };
    return { req, res };
};

describe('schemas.login', () => {
    test('accepts valid credentials', () => {
        const result = schemas.login.safeParse({ username: 'alice', password: 'secret' });
        expect(result.success).toBe(true);
    });

    test('rejects empty username', () => {
        const result = schemas.login.safeParse({ username: '', password: 'secret' });
        expect(result.success).toBe(false);
    });

    test('rejects missing password', () => {
        const result = schemas.login.safeParse({ username: 'alice' });
        expect(result.success).toBe(false);
    });
});

describe('schemas.register', () => {
    test('accepts valid registration', () => {
        const result = schemas.register.safeParse({ username: 'bob', password: 'abc12345' });
        expect(result.success).toBe(true);
    });

    test('rejects password shorter than MIN_PASSWORD_LENGTH', () => {
        const result = schemas.register.safeParse({ username: 'bob', password: '1234567' });
        expect(result.success).toBe(false);
    });

    test('accepts optional role', () => {
        const result = schemas.register.safeParse({ username: 'bob', password: 'abc12345', role: 'admin' });
        expect(result.success).toBe(true);
    });

    test('rejects invalid role', () => {
        const result = schemas.register.safeParse({ username: 'bob', password: 'abc123', role: 'superuser' });
        expect(result.success).toBe(false);
    });
});

describe('schemas.createCategory', () => {
    test('accepts valid category', () => {
        const result = schemas.createCategory.safeParse({ name: 'Dairy', description: 'All dairy products' });
        expect(result.success).toBe(true);
    });

    test('rejects empty name', () => {
        const result = schemas.createCategory.safeParse({ name: '' });
        expect(result.success).toBe(false);
    });

    test('rejects description longer than 500 characters', () => {
        const longDesc = 'a'.repeat(501);
        const result = schemas.createCategory.safeParse({ name: 'Dairy', description: longDesc });
        expect(result.success).toBe(false);
    });

    test('accepts description exactly 500 characters', () => {
        const desc = 'a'.repeat(500);
        const result = schemas.createCategory.safeParse({ name: 'Dairy', description: desc });
        expect(result.success).toBe(true);
    });

    test('accepts category without description', () => {
        const result = schemas.createCategory.safeParse({ name: 'Dairy' });
        expect(result.success).toBe(true);
    });
});

describe('schemas.updateUser', () => {
    test('accepts valid update with all fields', () => {
        const result = schemas.updateUser.safeParse({ username: 'newname', role: 'salesperson', is_active: true });
        expect(result.success).toBe(true);
    });

    test('accepts partial update (only mobile)', () => {
        const result = schemas.updateUser.safeParse({ mobile: '9876543210' });
        expect(result.success).toBe(true);
    });

    test('rejects empty username string', () => {
        const result = schemas.updateUser.safeParse({ username: '' });
        expect(result.success).toBe(false);
    });

    test('rejects invalid role', () => {
        const result = schemas.updateUser.safeParse({ role: 'manager' });
        expect(result.success).toBe(false);
    });
});

describe('schemas.updateProfile', () => {
    test('accepts valid profile update', () => {
        const result = schemas.updateProfile.safeParse({ username: 'alice', mobile: '9999999999' });
        expect(result.success).toBe(true);
    });

    test('accepts empty body (no-op update)', () => {
        const result = schemas.updateProfile.safeParse({});
        expect(result.success).toBe(true);
    });

    test('rejects empty username string', () => {
        const result = schemas.updateProfile.safeParse({ username: '' });
        expect(result.success).toBe(false);
    });
});

describe('schemas.createRate', () => {
    test('accepts valid rate', () => {
        const result = schemas.createRate.safeParse({
            product_id: 1,
            purchase_price: 40,
            selling_price: 50,
            effective_date: '2025-01-01'
        });
        expect(result.success).toBe(true);
    });

    test('rejects negative purchase price', () => {
        const result = schemas.createRate.safeParse({
            product_id: 1,
            purchase_price: -1,
            selling_price: 50,
            effective_date: '2025-01-01'
        });
        expect(result.success).toBe(false);
    });

    test('rejects zero product_id', () => {
        const result = schemas.createRate.safeParse({
            product_id: 0,
            purchase_price: 40,
            selling_price: 50,
            effective_date: '2025-01-01'
        });
        expect(result.success).toBe(false);
    });
});

describe('schemas.upsertInventory', () => {
    test('accepts valid inventory payload', () => {
        const result = schemas.upsertInventory.safeParse({
            date: '2025-01-01',
            items: [{ product_id: 1, stock_5am: 10, night_stock: 5 }]
        });
        expect(result.success).toBe(true);
    });

    test('accepts numeric string product_id', () => {
        const result = schemas.upsertInventory.safeParse({
            date: '2025-01-01',
            items: [{ product_id: '3' }]
        });
        expect(result.success).toBe(true);
    });

    test('rejects invalid date format', () => {
        const result = schemas.upsertInventory.safeParse({
            date: '01-01-2025',
            items: [{ product_id: 1 }]
        });
        expect(result.success).toBe(false);
    });

    test('rejects empty items array', () => {
        const result = schemas.upsertInventory.safeParse({
            date: '2025-01-01',
            items: []
        });
        expect(result.success).toBe(false);
    });
});

describe('validate() helper', () => {
    test('returns parsed data on success', () => {
        const { req, res } = makeReqRes({ username: 'alice', password: 'secret' });
        const result = validate(schemas.login, req, res);
        expect(result).toEqual({ username: 'alice', password: 'secret' });
        expect(res.status).not.toHaveBeenCalled();
    });

    test('sends 400 and returns null on failure', () => {
        const { req, res } = makeReqRes({ username: '' });
        const result = validate(schemas.login, req, res);
        expect(result).toBeNull();
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.any(String) }));
    });
});
