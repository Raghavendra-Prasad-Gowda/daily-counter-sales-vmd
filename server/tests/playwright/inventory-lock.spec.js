'use strict';

/**
 * Inventory Lock API Tests
 * Suite: Inventory Lock Routes (/api/inventory/lock)
 *
 * Covers: GET/POST/DELETE /api/inventory/lock/:date,
 *         GET /api/inventory/lock/shift-lock/:date,
 *         POST/DELETE /api/inventory/lock/shift-lock/:date/:shiftId
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');

const { test, ctx, makeAdminToken, makeSalespersonToken } = setupSuite();

const mockTx = {
  inventoryLock: { upsert: async () => ({ id: 1, is_locked: true, locked_by: null, locked_at: new Date() }) },
  dailyInventory: {
    updateMany: async () => ({ count: 0 }),
    groupBy: async () => [],
    findMany: async () => [],
    upsert: async () => ({}),
  },
  product: { findMany: async () => [] },
  shift: { findFirst: async () => null },
  user: { findMany: async () => [] },
  auditLog: { create: async () => ({}) },
};

test.beforeEach(() => {
  ctx.mockPrisma.inventoryLock.findUnique.mockResolvedValue(null);
  ctx.mockPrisma.inventoryLock.upsert.mockResolvedValue({ id: 1, is_locked: true, locked_by: null });
  ctx.mockPrisma.shiftLock.findMany.mockResolvedValue([]);
  ctx.mockPrisma.shiftLock.upsert.mockResolvedValue({ id: 1, is_locked: true });
  ctx.mockPrisma.dailyInventory.findMany.mockResolvedValue([]);
  ctx.mockPrisma.dailyInventory.groupBy.mockResolvedValue([]);
  ctx.mockPrisma.dailyInventory.updateMany.mockResolvedValue({ count: 0 });
  ctx.mockPrisma.shift.findFirst.mockResolvedValue(null);
  ctx.mockPrisma.shift.findMany.mockResolvedValue([]);
  ctx.mockPrisma.user.findMany.mockResolvedValue([]);
  ctx.mockPrisma.$transaction.mockImplementation(async (cb) => cb(mockTx));
});

// ─── GET /api/inventory/lock/:date ───────────────────────────────────────────

test.describe('GET /api/inventory/lock/:date', () => {


});

// ─── POST /api/inventory/lock/:date ──────────────────────────────────────────

test.describe('POST /api/inventory/lock/:date', () => {


});

// ─── DELETE /api/inventory/lock/:date ────────────────────────────────────────

test.describe('DELETE /api/inventory/lock/:date', () => {


});

// ─── GET /api/inventory/lock/shift-lock/:date ─────────────────────────────────

test.describe('GET /api/inventory/lock/shift-lock/:date', () => {


});

// ─── POST /api/inventory/lock/shift-lock/:date/:shiftId ──────────────────────

test.describe('POST /api/inventory/lock/shift-lock/:date/:shiftId', () => {



});

// ─── DELETE /api/inventory/lock/shift-lock/:date/:shiftId ────────────────────

test.describe('DELETE /api/inventory/lock/shift-lock/:date/:shiftId', () => {



});
