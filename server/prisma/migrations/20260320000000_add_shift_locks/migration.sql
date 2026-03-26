-- Add shift_id column to daily_inventory so rows know which shift they belong to.
-- Null for system rows and legacy rows without shift assignment.
ALTER TABLE "daily_inventory" ADD COLUMN "shift_id" INTEGER;

ALTER TABLE "daily_inventory"
    ADD CONSTRAINT "daily_inventory_shift_id_fkey"
    FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Create shift_locks table: one lock record per (date, shift).
-- is_locked = true after the shift's user(s) save their inventory.
-- locked_by is null for system auto-locks, set to admin id for manual unlock/re-lock.
CREATE TABLE "shift_locks" (
    "id"         SERIAL NOT NULL,
    "date"       DATE NOT NULL,
    "shift_id"   INTEGER NOT NULL,
    "is_locked"  BOOLEAN NOT NULL DEFAULT false,
    "locked_by"  INTEGER,
    "locked_at"  TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shift_locks_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "shift_locks_date_shift_id_key" ON "shift_locks"("date", "shift_id");
CREATE INDEX "shift_locks_date_idx" ON "shift_locks"("date");

ALTER TABLE "shift_locks"
    ADD CONSTRAINT "shift_locks_shift_id_fkey"
    FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "shift_locks"
    ADD CONSTRAINT "shift_locks_locked_by_fkey"
    FOREIGN KEY ("locked_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
