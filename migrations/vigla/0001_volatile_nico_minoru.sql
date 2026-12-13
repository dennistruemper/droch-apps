CREATE TABLE `server_log` (
	`key` integer PRIMARY KEY NOT NULL,
	`log_id` text NOT NULL
);
--> statement-breakpoint
-- A random identity for this log, created once. A reset or restored file has
-- another one, which tells devices to push all their events again.
INSERT INTO `server_log` (`key`, `log_id`) VALUES (1, lower(hex(randomblob(16))));
