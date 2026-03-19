-- Add is_system_row column to distinguish system-generated opening stock rows
-- from real user inventory entries.
--
-- Previously the code used created_by = 1 (SYSTEM_USER_ID) as a sentinel, but
-- user IDs start at 1 (auto-increment), so the seeded super-admin also gets
-- id = 1. This caused every query filtering `created_by != 1` to silently
-- exclude all super-admin inventory entries from reports and aggregations.
--
-- The fix: mark system rows with is_system_row = true. Queries now filter on
-- this flag instead of inferring "system" from the user id.

ALTER TABLE "daily_inventory" ADD COLUMN "is_system_row" BOOLEAN NOT NULL DEFAULT false;

-- Back-fill: any row with created_by = 1 where ALL stock fields are zero is a
-- system-generated opening-stock row (real users never save all-zero stock).
UPDATE "daily_inventory"
SET    "is_system_row" = true
WHERE  "created_by" = 1
  AND  "stock_5am"    = 0
  AND  "stock_12pm"   = 0
  AND  "stock_3pm"    = 0
  AND  "route_return" = 0
  AND  "night_stock"  = 0;

-- Drop the old unique constraint and replace it with one that includes is_system_row.
-- This allows a real super-admin entry (is_system_row=false, created_by=1) and a
-- system row (is_system_row=true, created_by=1) to coexist on the same date.
ALTER TABLE "daily_inventory"
    DROP CONSTRAINT IF EXISTS "daily_inventory_product_id_date_created_by_key";

ALTER TABLE "daily_inventory"
    ADD CONSTRAINT "daily_inventory_product_id_date_created_by_is_system_row_key"
    UNIQUE ("product_id", "date", "created_by", "is_system_row");

-- Replace the (date, created_by) index with (date, is_system_row) since that is
-- what the updated queries filter on.
DROP INDEX IF EXISTS "daily_inventory_date_created_by_idx";

CREATE INDEX "daily_inventory_date_is_system_row_idx"
    ON "daily_inventory" ("date", "is_system_row");
