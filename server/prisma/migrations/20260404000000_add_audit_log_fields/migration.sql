-- AlterTable: add ip_address and outcome columns to audit_log
ALTER TABLE "audit_log" ADD COLUMN "ip_address" TEXT;
ALTER TABLE "audit_log" ADD COLUMN "outcome" TEXT NOT NULL DEFAULT 'SUCCESS';

-- CreateIndex: for record history queries (table_name + record_id + timestamp)
CREATE INDEX "audit_log_table_name_record_id_timestamp_idx" ON "audit_log"("table_name", "record_id", "timestamp");

-- CreateIndex: for filtering by action type within a time range
CREATE INDEX "audit_log_timestamp_action_idx" ON "audit_log"("timestamp", "action");
