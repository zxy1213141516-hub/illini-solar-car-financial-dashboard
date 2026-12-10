CREATE TABLE `sponsorship_snapshots` (
	`dataset` text PRIMARY KEY NOT NULL,
	`source_updated_ms` integer NOT NULL,
	`source_updated_at` text NOT NULL,
	`received_at` text NOT NULL,
	`content_hash` text NOT NULL,
	`payload_json` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sponsorship_sync_receipts` (
	`request_id` text PRIMARY KEY NOT NULL,
	`signature` text NOT NULL,
	`received_ms` integer NOT NULL,
	`accepted` integer NOT NULL
);
