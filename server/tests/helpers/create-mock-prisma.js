'use strict';

const { mockFn } = require('./mock-fn');

/**
 * Creates a fresh Prisma mock with all models and methods used by the app.
 * Each method is a mockFn() that can be configured per test.
 */
function createMockPrisma() {
  const mock = {
    user: {
      findUnique: mockFn(),
      findMany: mockFn(),
      findFirst: mockFn(),
      count: mockFn(),
      create: mockFn(),
      update: mockFn(),
      updateMany: mockFn(),
      delete: mockFn(),
    },
    product: {
      findMany: mockFn(),
      findFirst: mockFn(),
      findUnique: mockFn(),
      create: mockFn(),
      update: mockFn(),
      updateMany: mockFn(),
      aggregate: mockFn(),
    },
    rateSheet: {
      findMany: mockFn(),
      findUnique: mockFn(),
      create: mockFn(),
      update: mockFn(),
      updateMany: mockFn(),
    },
    dailyInventory: {
      findMany: mockFn(),
      groupBy: mockFn(),
      upsert: mockFn(),
      updateMany: mockFn(),
    },
    inventoryLock: {
      findUnique: mockFn(),
      create: mockFn(),
      delete: mockFn(),
      upsert: mockFn(),
    },
    shiftLock: {
      findMany: mockFn(),
      findUnique: mockFn(),
      create: mockFn(),
      delete: mockFn(),
      upsert: mockFn(),
    },
    category: {
      findMany: mockFn(),
      findUnique: mockFn(),
      create: mockFn(),
      update: mockFn(),
      aggregate: mockFn(),
    },
    appSettings: {
      findMany: mockFn(),
      upsert: mockFn(),
    },
    shift: {
      findMany: mockFn(),
      findFirst: mockFn(),
      findUnique: mockFn(),
    },
    customer: {
      findMany: mockFn(),
      findUnique: mockFn(),
      findFirst: mockFn(),
      count: mockFn(),
      aggregate: mockFn(),
      create: mockFn(),
      update: mockFn(),
    },
    customerLedgerEntry: {
      findMany: mockFn(),
      findUnique: mockFn(),
      findFirst: mockFn(),
      create: mockFn(),
      update: mockFn(),
      delete: mockFn(),
      groupBy: mockFn(),
    },
    auditLog: {
      create: mockFn(),
      findMany: mockFn(),
      count: mockFn(),
    },
    $transaction: mockFn(),
    $queryRaw: mockFn(),
  };

  mock.reset = () => {
    const resetAll = (obj) => {
      for (const val of Object.values(obj)) {
        if (typeof val === 'function' && val.reset) {
          val.reset();
        } else if (val && typeof val === 'object') {
          resetAll(val);
        }
      }
    };
    resetAll(mock);
  };

  return mock;
}

module.exports = { createMockPrisma };
