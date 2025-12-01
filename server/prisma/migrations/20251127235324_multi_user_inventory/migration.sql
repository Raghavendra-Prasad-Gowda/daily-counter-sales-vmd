/*
  Warnings:

  - A unique constraint covering the columns `[product_id,date,created_by]` on the table `daily_inventory` will be added. If there are existing duplicate values, this will fail.
  - Made the column `created_by` on table `daily_inventory` required. This step will fail if there are existing NULL values in that column.

*/
-- DropForeignKey
ALTER TABLE "daily_inventory" DROP CONSTRAINT "daily_inventory_created_by_fkey";

-- DropIndex
DROP INDEX "daily_inventory_product_id_date_key";

-- AlterTable
ALTER TABLE "daily_inventory" ALTER COLUMN "created_by" SET NOT NULL,
ALTER COLUMN "created_by" SET DEFAULT 1;

-- CreateIndex
CREATE UNIQUE INDEX "daily_inventory_product_id_date_created_by_key" ON "daily_inventory"("product_id", "date", "created_by");

-- AddForeignKey
ALTER TABLE "daily_inventory" ADD CONSTRAINT "daily_inventory_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
