-- AlterTable
ALTER TABLE "shift_locks" ADD COLUMN "credit_locked" BOOLEAN NOT NULL DEFAULT false;

-- Backfill: shifts already locked stay fully locked (stock and customer credit)
UPDATE "shift_locks" SET "credit_locked" = "is_locked" WHERE "is_locked" = true;
