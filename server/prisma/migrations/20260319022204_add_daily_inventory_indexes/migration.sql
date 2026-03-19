-- CreateIndex
CREATE INDEX "daily_inventory_date_created_by_idx" ON "daily_inventory"("date", "created_by");

-- CreateIndex
CREATE INDEX "daily_inventory_product_id_date_idx" ON "daily_inventory"("product_id", "date");
