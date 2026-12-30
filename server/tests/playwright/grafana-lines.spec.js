'use strict';

/**
 * utils/auditLine.js and services/dailyTotals.js — the log lines the Grafana dashboard reads. Neither is observable
 * through the API.
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');

const { test, ctx } = setupSuite();

const logger = () => require('../../config/logger');
const audit = () => require('../../utils/auditLine');
const totals = () => require('../../services/dailyTotals');

let lines;
let originalInfo;
let originalWarn;
test.beforeEach(() => {
  lines = [];
  originalInfo = logger().info;
  originalWarn = logger().warn;
  logger().info = (message, meta) => lines.push({ message, meta });
  logger().warn = (message) => lines.push({ message });
  logger().shipsToLoki = true;
  ctx.mockPrisma.$transaction.mockImplementation((fn) => fn(ctx.mockPrisma));
});
test.afterEach(() => {
  logger().info = originalInfo;
  logger().warn = originalWarn;
  logger().shipsToLoki = false;
});

const entry = {
  userId: 2,
  action: 'LEDGER_ENTRY_UPDATED',
  tableName: 'customer_ledger_entries',
  recordId: 9,
  oldValues: { customer_id: 4, type: 'PAYMENT', amount: 500, entry_date: '2020-01-02' },
  newValues: { customer_id: 4, type: 'PAYMENT', amount: 300, entry_date: '2020-01-02' },
};

const mockNames = () => {
  ctx.mockPrisma.user.findUnique.mockResolvedValue({ username: 'ravi', role: 'salesperson' });
  ctx.mockPrisma.customer.findUnique.mockResolvedValue({ name: 'Hotel Sagar' });
};

test.describe('audit line', () => {
  test('says who changed what, for which day, from and to', async () => {
    mockNames();
    const line = await audit().describe(entry);
    expect(line).toMatchObject({
      action: 'LEDGER_ENTRY_UPDATED', user: 'ravi', role: 'salesperson', customer: 'Hotel Sagar',
      entryType: 'PAYMENT', oldAmount: 500, newAmount: 300, businessDate: '2020-01-02', pastDay: true, changed: 'amount',
    });
  });

  test('keeps the ids when a name cannot be looked up, and never copies a mobile number', async () => {
    ctx.mockPrisma.customer.findUnique.mockRejectedValue(new Error('down'));
    const line = await audit().describe({
      userId: 2, action: 'CUSTOMER_UPDATED', tableName: 'customers', recordId: 4,
      oldValues: { mobile: '9000000001' }, newValues: { mobile: '9000000002' },
    });
    expect(line.customerId).toBe(4);
    expect(line.customer).toBeUndefined();
    expect(JSON.stringify(line)).not.toContain('900000000');
  });

  test('names the system for the automatic lock', async () => {
    const line = await audit().describe({ userId: 1, action: 'AUTO_LOCKED', tableName: 'inventory_locks', newValues: { date: '2020-01-02' } });
    expect(line.user).toBe('system');
  });

  test('is written after the transaction commits', async () => {
    mockNames();
    await audit().auditedTransaction(async () => {
      audit().auditLine(entry, { inTransaction: true });
      expect(lines).toHaveLength(0);
    });
    await expect.poll(() => lines.filter((l) => l.message === 'audit').length).toBe(1);
  });

  test('is dropped when the transaction rolls back', async () => {
    mockNames();
    await expect(audit().auditedTransaction(async () => {
      audit().auditLine(entry, { inTransaction: true });
      throw new Error('rollback');
    })).rejects.toThrow('rollback');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(lines).toHaveLength(0);
  });
});

test.describe('daily totals', () => {
  const DATE = '2020-01-01';
  const arrange = ({ lastShiftLocked }) => {
    const db = ctx.mockPrisma;
    db.shift.findMany.mockResolvedValue([{ id: 1, name: 'Morning' }, { id: 3, name: 'Evening', is_last_shift: true }]);
    db.shiftLock.findMany.mockResolvedValue(lastShiftLocked ? [{ shift_id: 3, is_locked: true }] : []);
    db.inventoryLock.findUnique.mockResolvedValue(null);
    db.shift.findFirst.mockResolvedValue(null);
    db.user.findMany.mockResolvedValue([{ id: 2, username: 'ravi', role: 'salesperson', is_active: true }]);
    db.dailyInventory.findMany.mockResolvedValue([{
      product_id: 1, created_by: 2, date: new Date(DATE), stock_5am: 10, night_stock: 4,
      product: { id: 1, name: 'Milk', category: { name: 'Milk' } },
    }]);
    db.rateSheet.findMany.mockResolvedValue([{ product_id: 1, selling_price: 50, purchase_price: 40, effective_date: new Date(DATE) }]);
    db.customerLedgerEntry.findMany.mockResolvedValue([]);
    db.customerLedgerEntry.groupBy.mockResolvedValue([]);
  };

  test('reports sales only once the last shift has submitted', async () => {
    arrange({ lastShiftLocked: false });
    const [open] = await totals().computeDailyTotals(DATE);
    expect(open).toMatchObject({ kind: 'day', salesFinal: 0, salesValue: 0, submitted: 0, notSubmitted: 2 });

    arrange({ lastShiftLocked: true });
    const rows = await totals().computeDailyTotals(DATE);
    expect(rows[0]).toMatchObject({ salesFinal: 1, salesValue: 300, profit: 60, submitted: 1 });
    expect(rows).toContainEqual(expect.objectContaining({ kind: 'category', category: 'Milk', salesValue: 300 }));
    expect(rows).toContainEqual(expect.objectContaining({ kind: 'person', person: 'ravi', stockEntered: 1 }));
  });

  test('logs every row, and warns instead of throwing when the database fails', async () => {
    arrange({ lastShiftLocked: false });
    await totals().logDailyTotals();
    expect(lines.some((l) => l.message === 'dailyTotals' && l.meta.kind === 'shift')).toBe(true);

    ctx.mockPrisma.shift.findMany.mockRejectedValue(new Error('down'));
    await totals().logDailyTotals();
    expect(lines.at(-1).message).toBe('Daily totals failed: down');
  });
});
