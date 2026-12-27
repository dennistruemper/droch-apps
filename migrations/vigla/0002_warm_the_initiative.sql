CREATE TABLE `weekly_mails` (
	`user_id` text NOT NULL,
	`occasion` text NOT NULL,
	`created_at` integer NOT NULL,
	`attempts` integer NOT NULL,
	`next_attempt_at` integer NOT NULL,
	`finished_at` integer,
	PRIMARY KEY(`user_id`, `occasion`)
);
--> statement-breakpoint
CREATE INDEX `events_type` ON `events` (`type`);