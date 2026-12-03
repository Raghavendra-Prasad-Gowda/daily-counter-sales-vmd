-- AlterTable
ALTER TABLE "customers" ADD COLUMN "display_order" INTEGER NOT NULL DEFAULT 0;

-- Backfill: keep today's alphabetical order as the starting order (unique, 1..n)
UPDATE "customers" AS c
SET "display_order" = r.rn
FROM (
    SELECT "id", ROW_NUMBER() OVER (ORDER BY "name" ASC, "id" ASC) AS rn
    FROM "customers"
) AS r
WHERE r."id" = c."id";

-- CreateIndex
CREATE INDEX "customers_display_order_idx" ON "customers"("display_order");
