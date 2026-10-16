-- CreateTable
CREATE TABLE "customer_ledger_entry_products" (
    "id" SERIAL NOT NULL,
    "entry_id" INTEGER NOT NULL,
    "product_id" INTEGER NOT NULL,

    CONSTRAINT "customer_ledger_entry_products_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customer_ledger_entry_products_product_id_idx" ON "customer_ledger_entry_products"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_ledger_entry_products_entry_id_product_id_key" ON "customer_ledger_entry_products"("entry_id", "product_id");

-- AddForeignKey
ALTER TABLE "customer_ledger_entry_products" ADD CONSTRAINT "customer_ledger_entry_products_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "customer_ledger_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_ledger_entry_products" ADD CONSTRAINT "customer_ledger_entry_products_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Carry over the single product recorded by the previous version
INSERT INTO "customer_ledger_entry_products" ("entry_id", "product_id")
SELECT "id", "product_id" FROM "customer_ledger_entries" WHERE "product_id" IS NOT NULL;

-- DropForeignKey
ALTER TABLE "customer_ledger_entries" DROP CONSTRAINT "customer_ledger_entries_product_id_fkey";

-- AlterTable
ALTER TABLE "customer_ledger_entries" DROP COLUMN "product_id";
