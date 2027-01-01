/**
 * Script to copy all data from Production DB to Local DB.
 * 
 * Usage:
 *   1. Update PROD_DATABASE_URL in .env with the correct password
 *   2. Make sure your local DB is running (Docker PostgreSQL)
 *   3. Run: node scripts/copy-prod-data.js
 * 
 * This script will:
 *   - Connect to both production and local databases
 *   - Clear all existing data in local DB
 *   - Copy all tables from prod to local (respecting FK order)
 *   - Reset auto-increment sequences
 */

const { PrismaClient } = require('@prisma/client');
require('dotenv').config();

// Production DB client
const prodDb = new PrismaClient({
    datasources: {
        db: { url: process.env.PROD_DATABASE_URL }
    }
});

// Local DB client (uses DATABASE_URL from .env)
const localDb = new PrismaClient();

// Tables in order: parent tables first, then children (respecting foreign keys), with their Prisma models
const TABLES = [
    ['shifts', 'shift'],
    ['users', 'user'],
    ['categories', 'category'],
    ['products', 'product'],
    ['rate_sheet', 'rateSheet'],
    ['daily_inventory', 'dailyInventory'],
    ['shift_locks', 'shiftLock'],
    ['inventory_locks', 'inventoryLock'],
    ['customers', 'customer'],
    ['customer_ledger_entries', 'customerLedgerEntry'],
    ['customer_ledger_entry_products', 'customerLedgerEntryProduct'],
    ['audit_log', 'auditLog'],
    ['app_settings', 'appSettings'],
];
const TABLES_IN_ORDER = TABLES.map(([table]) => table);

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'];

/** This script empties its target, so the target must be a database on this machine. */
function assertLocalTarget(url) {
    let host;
    try { host = new URL(url).hostname; } catch { host = ''; }
    if (!LOCAL_HOSTS.includes(host)) {
        console.error(`✗ DATABASE_URL points at "${host || 'nothing'}", not this machine. Refusing to delete its data.`);
        process.exit(1);
    }
}

// Reverse order for deletion (children first)
const TABLES_DELETE_ORDER = [...TABLES_IN_ORDER].reverse();

async function clearLocalDb() {
    console.log('\n🗑️  Clearing local database...');
    for (const table of TABLES_DELETE_ORDER) {
        try {
            const count = await localDb.$executeRawUnsafe(`DELETE FROM "${table}"`);
            console.log(`   ✓ Cleared ${table} (${count} rows deleted)`);
        } catch (err) {
            console.log(`   ⚠ Skipped ${table}: ${err.message}`);
        }
    }
}

async function copyTable(tableName, modelNameProd, modelNameLocal) {
    try {
        // Fetch all records from prod
        const records = await prodDb[modelNameProd].findMany();

        if (records.length === 0) {
            console.log(`   ○ ${tableName}: 0 records (empty)`);
            return 0;
        }

        // Insert into local DB one by one to preserve IDs
        let inserted = 0;
        for (const record of records) {
            try {
                await localDb[modelNameLocal].create({ data: record });
                inserted++;
            } catch (err) {
                // Handle duplicate or constraint errors gracefully
                console.log(`   ⚠ ${tableName} row id=${record.id}: ${err.message.split('\n').pop().trim()}`);
            }
        }

        console.log(`   ✓ ${tableName}: ${inserted}/${records.length} records copied`);
        return inserted;
    } catch (err) {
        console.log(`   ✗ ${tableName}: ERROR - ${err.message}`);
        return 0;
    }
}

async function resetSequences() {
    console.log('\n🔄 Resetting auto-increment sequences...');
    for (const table of TABLES_IN_ORDER) {
        try {
            // Get max id from each table
            const result = await localDb.$queryRawUnsafe(
                `SELECT COALESCE(MAX(id), 0) + 1 as next_val FROM "${table}"`
            );
            const nextVal = Number(result[0].next_val);

            // Reset the sequence
            await localDb.$executeRawUnsafe(
                `ALTER SEQUENCE "${table}_id_seq" RESTART WITH ${nextVal}`
            );
            console.log(`   ✓ ${table}_id_seq → ${nextVal}`);
        } catch (err) {
            console.log(`   ⚠ ${table}: ${err.message.split('\n').pop().trim()}`);
        }
    }
}

async function main() {
    assertLocalTarget(process.env.DATABASE_URL);
    console.log('═══════════════════════════════════════════');
    console.log('  📦 Copy Production Data to Local DB');
    console.log('═══════════════════════════════════════════');

    // Test connections
    console.log('\n🔌 Testing connections...');
    try {
        await prodDb.$connect();
        console.log('   ✓ Production DB connected');
    } catch (err) {
        console.error('   ✗ Failed to connect to Production DB:', err.message);
        console.error('\n   → Make sure PROD_DATABASE_URL in .env has the correct password');
        process.exit(1);
    }

    try {
        await localDb.$connect();
        console.log('   ✓ Local DB connected');
    } catch (err) {
        console.error('   ✗ Failed to connect to Local DB:', err.message);
        console.error('\n   → Make sure Docker PostgreSQL is running');
        process.exit(1);
    }

    // Step 1: Clear local DB
    await clearLocalDb();

    // Step 2: Copy data table by table
    console.log('\n📋 Copying data from Production → Local...');

    let totalRecords = 0;
    for (const [table, model] of TABLES) {
        const count = await copyTable(table, model, model);
        totalRecords += count;
    }

    // Step 3: Reset sequences
    await resetSequences();

    // Summary
    console.log('\n═══════════════════════════════════════════');
    console.log(`  ✅ Done! ${totalRecords} total records copied.`);
    console.log('═══════════════════════════════════════════\n');

    await prodDb.$disconnect();
    await localDb.$disconnect();
}

main().catch(async (err) => {
    console.error('\n❌ Fatal error:', err);
    await prodDb.$disconnect();
    await localDb.$disconnect();
    process.exit(1);
});
