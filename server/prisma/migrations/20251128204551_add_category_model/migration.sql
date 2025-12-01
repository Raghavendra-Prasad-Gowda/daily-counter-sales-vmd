/*
  Warnings:

  - You are about to drop the column `category` on the `products` table. All the data in the column will be lost.

*/

-- CreateTable (create categories table first)
CREATE TABLE "categories" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "categories_name_key" ON "categories"("name");

-- Migrate existing category data
INSERT INTO "categories" ("name", "description", "is_active", "created_at", "updated_at")
SELECT DISTINCT 
    category, 
    category || ' products' as description,
    true as is_active,
    CURRENT_TIMESTAMP as created_at,
    CURRENT_TIMESTAMP as updated_at
FROM "products"
WHERE category IS NOT NULL
ON CONFLICT (name) DO NOTHING;

-- AlterTable (add category_id column)
ALTER TABLE "products" ADD COLUMN "category_id" INTEGER;

-- Update products with category_id based on category name
UPDATE "products" p
SET category_id = c.id
FROM "categories" c
WHERE p.category = c.name;

-- Now drop the old category column
ALTER TABLE "products" DROP COLUMN "category";

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

