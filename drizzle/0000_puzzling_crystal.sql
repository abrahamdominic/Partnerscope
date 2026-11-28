CREATE TABLE `alerts` (
	`id` text PRIMARY KEY NOT NULL,
	`protocol_slug` text,
	`kind` text NOT NULL,
	`severity` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`source_url` text,
	`read_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`protocol_slug`) REFERENCES `protocols`(`slug`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `alerts_dedupe_idx` ON `alerts` (`dedupe_key`);--> statement-breakpoint
CREATE TABLE `cache_entries` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `cache_expires_idx` ON `cache_entries` (`expires_at`);--> statement-breakpoint
CREATE TABLE `chains` (
	`key` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`chain_id` integer,
	`rpc_env` text,
	`explorer_api_base` text,
	`is_testnet` integer DEFAULT false NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `metric_observations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`protocol_slug` text NOT NULL,
	`kind` text NOT NULL,
	`value` real,
	`value_text` text,
	`unit` text,
	`chain` text DEFAULT 'all' NOT NULL,
	`chain_id` integer,
	`block_number` integer,
	`window` text,
	`source` text NOT NULL,
	`source_url` text,
	`observed_at` integer NOT NULL,
	FOREIGN KEY (`protocol_slug`) REFERENCES `protocols`(`slug`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `metrics_slug_kind_idx` ON `metric_observations` (`protocol_slug`,`kind`);--> statement-breakpoint
CREATE INDEX `metrics_kind_idx` ON `metric_observations` (`kind`);--> statement-breakpoint
CREATE TABLE `notes` (
	`id` text PRIMARY KEY NOT NULL,
	`protocol_slug` text,
	`kind` text NOT NULL,
	`title` text,
	`body` text NOT NULL,
	`source_url` text,
	`source` text DEFAULT 'manual' NOT NULL,
	`observed_at` integer NOT NULL,
	FOREIGN KEY (`protocol_slug`) REFERENCES `protocols`(`slug`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `notes_slug_kind_idx` ON `notes` (`protocol_slug`,`kind`);--> statement-breakpoint
CREATE TABLE `onchain_checkpoints` (
	`chain` text NOT NULL,
	`address` text NOT NULL,
	`kind` text NOT NULL,
	`last_block` integer NOT NULL,
	`last_timestamp` integer,
	`cursor` text,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`chain`, `address`, `kind`)
);
--> statement-breakpoint
CREATE TABLE `onchain_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`protocol_slug` text,
	`chain` text NOT NULL,
	`address` text NOT NULL,
	`kind` text NOT NULL,
	`from_block` integer,
	`to_block` integer,
	`payload` text NOT NULL,
	`source` text NOT NULL,
	`source_url` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`protocol_slug`) REFERENCES `protocols`(`slug`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `onchain_reports_target_idx` ON `onchain_reports` (`chain`,`address`,`kind`);--> statement-breakpoint
CREATE TABLE `pipeline_leads` (
	`id` text PRIMARY KEY NOT NULL,
	`protocol_slug` text,
	`status` text NOT NULL,
	`next_step` text,
	`owner` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`protocol_slug`) REFERENCES `protocols`(`slug`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pipeline_protocol_idx` ON `pipeline_leads` (`protocol_slug`);--> statement-breakpoint
CREATE TABLE `protocols` (
	`slug` text PRIMARY KEY NOT NULL,
	`defillama_id` text,
	`name` text NOT NULL,
	`display_name` text,
	`symbol` text,
	`category` text,
	`protocol_type` text,
	`description` text,
	`url` text,
	`logo` text,
	`twitter` text,
	`github` text,
	`chains` text,
	`audits` text,
	`audit_links` text,
	`tvl` real,
	`change_1d` real,
	`change_7d` real,
	`source` text NOT NULL,
	`source_url` text,
	`observed_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `protocols_category_idx` ON `protocols` (`category`);--> statement-breakpoint
CREATE INDEX `protocols_tvl_idx` ON `protocols` (`tvl`);--> statement-breakpoint
CREATE INDEX `protocols_name_idx` ON `protocols` (`name`);--> statement-breakpoint
CREATE TABLE `score_snapshots` (
	`protocol_slug` text NOT NULL,
	`profile_id` text NOT NULL,
	`score` real NOT NULL,
	`breakdown` text NOT NULL,
	`confidence` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`protocol_slug`, `profile_id`),
	FOREIGN KEY (`protocol_slug`) REFERENCES `protocols`(`slug`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `sync_state` (
	`key` text PRIMARY KEY NOT NULL,
	`adapter` text NOT NULL,
	`status` text NOT NULL,
	`last_attempt_at` integer,
	`last_success_at` integer,
	`last_error` text,
	`item_count` integer,
	`metadata` text
);
--> statement-breakpoint
CREATE TABLE `tvl_history` (
	`protocol_slug` text NOT NULL,
	`chain` text NOT NULL,
	`date` integer NOT NULL,
	`tvl` real,
	`source` text NOT NULL,
	`source_url` text,
	`observed_at` integer NOT NULL,
	PRIMARY KEY(`protocol_slug`, `chain`, `date`),
	FOREIGN KEY (`protocol_slug`) REFERENCES `protocols`(`slug`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `tvl_history_slug_date_idx` ON `tvl_history` (`protocol_slug`,`date`);