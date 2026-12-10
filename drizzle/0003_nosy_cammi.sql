CREATE TABLE `recorded_snapshots` (
	`dataset` text PRIMARY KEY NOT NULL,
	`source_updated_ms` integer NOT NULL,
	`received_at` text NOT NULL,
	`content_hash` text NOT NULL,
	`payload_json` text NOT NULL
);
