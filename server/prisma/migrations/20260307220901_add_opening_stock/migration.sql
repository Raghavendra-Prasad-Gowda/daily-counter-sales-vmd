-- CreateIndex
CREATE INDEX "audit_log_user_id_idx" ON "audit_log"("user_id");

-- CreateIndex
CREATE INDEX "audit_log_timestamp_idx" ON "audit_log"("timestamp");

-- CreateIndex
CREATE INDEX "daily_inventory_date_idx" ON "daily_inventory"("date");

-- CreateIndex
CREATE INDEX "rate_sheet_product_id_effective_date_idx" ON "rate_sheet"("product_id", "effective_date");
