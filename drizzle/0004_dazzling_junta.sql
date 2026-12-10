CREATE TABLE `recorded_sync_log` (
	`batch_id` text PRIMARY KEY NOT NULL,
	`received_at` text NOT NULL,
	`status` text NOT NULL,
	`content_hash` text,
	`counts_json` text,
	`error_code` text
);
