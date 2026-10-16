-- AlterTable
ALTER TABLE "customers" ADD COLUMN "created_by" INTEGER;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill from the audit trail: the user who recorded each customer's creation (earliest entry wins)
UPDATE "customers" AS c
SET "created_by" = a."user_id"
FROM (
    SELECT DISTINCT ON ("record_id") "record_id", "user_id"
    FROM "audit_log"
    WHERE "action" = 'CUSTOMER_CREATED' AND "table_name" = 'customers' AND "record_id" IS NOT NULL
    ORDER BY "record_id", "timestamp" ASC
) AS a
WHERE a."record_id" = c."id";
