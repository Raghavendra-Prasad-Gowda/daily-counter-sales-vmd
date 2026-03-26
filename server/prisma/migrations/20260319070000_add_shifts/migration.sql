-- CreateTable
CREATE TABLE "shifts" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "login_time" TEXT NOT NULL,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "is_last_shift" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "shifts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shifts_name_key" ON "shifts"("name");

-- AlterTable: add shift_id to users
ALTER TABLE "users" ADD COLUMN "shift_id" INTEGER;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Seed the three standard shifts
INSERT INTO "shifts" ("name", "login_time", "display_order", "is_last_shift") VALUES
    ('Morning', '05:00', 1, false),
    ('Midday', '12:00', 2, false),
    ('Evening', '15:00', 3, true);
