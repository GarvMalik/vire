ALTER TABLE `cards` ADD `place` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `cards` ADD `withdrawn_at` integer;--> statement-breakpoint
ALTER TABLE `collections` ADD `content_hash` text;--> statement-breakpoint
ALTER TABLE `collections` ADD `started_at` integer;--> statement-breakpoint
ALTER TABLE `notes` ADD `author_doubt` text;--> statement-breakpoint
ALTER TABLE `notes` ADD `pending_update` text;--> statement-breakpoint
-- Everything that exists before this migration is a starter collection or the user's own, and both count as started (REQ-024).
UPDATE `collections` SET `started_at` = CAST(unixepoch('subsec') * 1000 AS integer);
