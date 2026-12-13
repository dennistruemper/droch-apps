CREATE TABLE `events` (
	`server_seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`id` text NOT NULL,
	`actor_id` text NOT NULL,
	`type` text NOT NULL,
	`version` integer NOT NULL,
	`occurred_at` text NOT NULL,
	`payload` text NOT NULL,
	`digest` text NOT NULL,
	`received_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `events_id_unique` ON `events` (`id`);--> statement-breakpoint
CREATE INDEX `events_actor_seq` ON `events` (`actor_id`,`server_seq`);--> statement-breakpoint
-- Events are immutable; DELETE stays possible for erasure.
CREATE TRIGGER `events_immutable` BEFORE UPDATE ON `events`
BEGIN
  SELECT RAISE(ABORT, 'Vigla events are immutable');
END;
