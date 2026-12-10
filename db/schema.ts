import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

export const expenseSnapshots = sqliteTable("expense_snapshots", {
  dataset: text("dataset").primaryKey(),
  sourceUpdatedMs: integer("source_updated_ms").notNull(),
  sourceUpdatedAt: text("source_updated_at").notNull(),
  receivedAt: text("received_at").notNull(),
  contentHash: text("content_hash").notNull(),
  payloadJson: text("payload_json").notNull(),
});

// Request receipts support retries and reject reuse of a request ID.
export const expenseSyncReceipts = sqliteTable("expense_sync_receipts", {
  requestId: text("request_id").primaryKey(),
  signature: text("signature").notNull(),
  receivedMs: integer("received_ms").notNull(),
  accepted: integer("accepted").notNull(),
});

export const budgetSnapshots = sqliteTable("budget_snapshots", {
  dataset: text("dataset").primaryKey(),
  sourceUpdatedMs: integer("source_updated_ms").notNull(),
  sourceUpdatedAt: text("source_updated_at").notNull(),
  receivedAt: text("received_at").notNull(),
  contentHash: text("content_hash").notNull(),
  payloadJson: text("payload_json").notNull(),
});
export const budgetSyncReceipts = sqliteTable("budget_sync_receipts", {
  requestId: text("request_id").primaryKey(),
  signature: text("signature").notNull(),
  receivedMs: integer("received_ms").notNull(),
  accepted: integer("accepted").notNull(),
});

export const sponsorshipSnapshots = sqliteTable("sponsorship_snapshots", {
  dataset: text("dataset").primaryKey(),
  sourceUpdatedMs: integer("source_updated_ms").notNull(),
  sourceUpdatedAt: text("source_updated_at").notNull(),
  receivedAt: text("received_at").notNull(),
  contentHash: text("content_hash").notNull(),
  payloadJson: text("payload_json").notNull(),
});
export const sponsorshipSyncReceipts = sqliteTable("sponsorship_sync_receipts", {
  requestId: text("request_id").primaryKey(),
  signature: text("signature").notNull(),
  receivedMs: integer("received_ms").notNull(),
  accepted: integer("accepted").notNull(),
});

export const recordedSnapshots = sqliteTable("recorded_snapshots", {
  dataset: text("dataset").primaryKey(),
  sourceUpdatedMs: integer("source_updated_ms").notNull(),
  receivedAt: text("received_at").notNull(),
  contentHash: text("content_hash").notNull(),
  payloadJson: text("payload_json").notNull(),
});

export const recordedSyncLog = sqliteTable("recorded_sync_log", {
  batchId: text("batch_id").primaryKey(),
  receivedAt: text("received_at").notNull(),
  status: text("status").notNull(),
  contentHash: text("content_hash"),
  countsJson: text("counts_json"),
  errorCode: text("error_code"),
});
