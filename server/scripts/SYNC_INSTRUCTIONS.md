# Database Sync: Production → Local

## Purpose
This script pulls your production data (categories, products, rates) to your local development database.

## How to Run

### Step 1: Set Production Database URL
Add your production database URL to `.env`:

```bash
# In server/.env
PROD_DATABASE_URL="postgresql://postgres.rfhhyvhgtxiwlbhniuks:YOUR_NEW_PASSWORD@aws-1-ap-south-1.pooler.supabase.com:5432/postgres"
```

⚠️ **IMPORTANT:** Use your NEW password after you reset it, not the old one!

### Step 2: Run the Script
```bash
cd server
node scripts/sync-prod-to-local.js
```

## What It Does

1. **Clears Local Data**
   - Deletes all rates from local DB
   - Deletes all products from local DB
   - Deletes all categories from local DB

2. **Exports from Production**
   - Fetches all categories
   - Fetches all products
   - Fetches all current rates

3. **Imports to Local**
   - Creates categories with same data
   - Creates products with relationships preserved
   - Creates rates linked to correct products

## Safety Features

✅ Only affects LOCAL database
✅ Preserves data relationships (category → product → rate)
✅ Shows detailed progress of each import
✅ ID mapping handles different IDs between databases

## Example Output
```
🚀 Starting production to local sync...

🗑️  Clearing local data...
   ✓ Cleared rate_sheet
   ✓ Cleared products
   ✓ Cleared categories

📥 Fetching production data...
   ✓ Found 8 categories
   ✓ Found 40 products
   ✓ Found 40 current rates

📤 Importing to local database...
   ✓ Categories imported
   ✓ Products imported
   ✓ Rates imported

✅ Sync completed successfully!
```

## Notes

- **Users are NOT synced** - You keep your local admin account
- **Inventory data is NOT synced** - Only master data (products/rates)
- **Run anytime** - Safe to run multiple times
- **Development only** - Never run in reverse (local → production)
