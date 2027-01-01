CREATE TABLE `counters` (
	`day` text NOT NULL,
	`app` text NOT NULL,
	`kind` text NOT NULL,
	`key` text NOT NULL,
	`count` integer NOT NULL,
	PRIMARY KEY(`day`, `app`, `kind`, `key`)
);
--> statement-breakpoint
CREATE TABLE `salts` (
	`day` text PRIMARY KEY NOT NULL,
	`salt` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `usage` (
	`app` text NOT NULL,
	`user_id` text NOT NULL,
	`last_day` text NOT NULL,
	PRIMARY KEY(`app`, `user_id`)
);
--> statement-breakpoint
CREATE TABLE `visitors` (
	`day` text NOT NULL,
	`app` text NOT NULL,
	`hash` text NOT NULL,
	PRIMARY KEY(`day`, `app`, `hash`)
);
