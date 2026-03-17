const { PrismaClient } = require('@prisma/client');

// A single PrismaClient instance shared across the entire application.
//
// Why one instance?
//   Prisma manages an internal connection pool. Each PrismaClient you create
//   opens its own pool. If you have 9 controllers each calling `new PrismaClient()`
//   you end up with 9 pools competing for database connections — wasting resources
//   and risking connection exhaustion under load.
//
//   One instance → one pool → connections are reused efficiently.
//
// In Node.js, `require()` caches module exports. The first `require('../lib/prisma')`
// runs this file and caches the result; every subsequent require returns the
// same cached object — so this singleton is guaranteed across all controllers.
const prisma = new PrismaClient();

module.exports = prisma;
