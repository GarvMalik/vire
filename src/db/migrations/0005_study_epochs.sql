CREATE TABLE `study_epochs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`reason` text NOT NULL,
	`pre_reset_snapshot_id` text,
	`fsrs_version` text DEFAULT 'FSRS-7' NOT NULL,
	`fsrs_weights_json` text,
	`desired_retention` real NOT NULL
);
--> statement-breakpoint
INSERT INTO `study_epochs` (`id`, `started_at`, `ended_at`, `reason`, `pre_reset_snapshot_id`, `fsrs_version`, `fsrs_weights_json`, `desired_retention`)
VALUES (1, 0, NULL, 'initial', NULL, 'FSRS-7', NULL, 0.9);
--> statement-breakpoint
ALTER TABLE `review_logs` ADD COLUMN `epoch_id` integer DEFAULT 1 NOT NULL REFERENCES `study_epochs`(`id`);
--> statement-breakpoint
CREATE INDEX `review_logs_epoch` ON `review_logs` (`epoch_id`, `reviewed_at`);
--> statement-breakpoint
CREATE TRIGGER `review_logs_no_update_epoch` BEFORE UPDATE ON `review_logs`
WHEN OLD.`epoch_id` IS NOT NEW.`epoch_id`
BEGIN
  SELECT RAISE(ABORT, 'review_logs is append-only');
END;
