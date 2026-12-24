-- Phase 8.2 (R8.2.1): additive scoped practice columns, card bury date, and append-only practice_logs.
-- Never rebuilds sessions or review_logs, keeping existing CHECK constraints and triggers intact.
ALTER TABLE `sessions` ADD COLUMN `collection_id` text REFERENCES `collections`(`id`);
--> statement-breakpoint
ALTER TABLE `sessions` ADD COLUMN `practice_mode` text DEFAULT 'scheduled' NOT NULL CHECK (`practice_mode` IN ('scheduled', 'cram'));
--> statement-breakpoint
ALTER TABLE `sessions` ADD COLUMN `section_index` integer;
--> statement-breakpoint
ALTER TABLE `sessions` ADD COLUMN `max_new` integer;
--> statement-breakpoint
ALTER TABLE `cards` ADD COLUMN `buried_until_day` text;
--> statement-breakpoint
CREATE TABLE `practice_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`card_id` text NOT NULL REFERENCES `cards`(`id`),
	`session_id` text REFERENCES `sessions`(`id`),
	`attempt_id` text NOT NULL,
	`collection_id` text REFERENCES `collections`(`id`),
	`reason` text NOT NULL,
	`rating` integer NOT NULL CHECK (`rating` IN (1, 2, 3, 4)),
	`reviewed_at` integer NOT NULL,
	`study_day` text NOT NULL CHECK (`study_day` GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	`duration_ms` integer NOT NULL CHECK (`duration_ms` BETWEEN 0 AND 3600000),
	`answer_text` text,
	`epoch_id` integer DEFAULT 1 NOT NULL REFERENCES `study_epochs`(`id`),
	`rolled_back_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `practice_logs_attempt` ON `practice_logs` (`attempt_id`);
--> statement-breakpoint
CREATE INDEX `practice_logs_card` ON `practice_logs` (`card_id`, `reviewed_at`);
--> statement-breakpoint
CREATE INDEX `practice_logs_session` ON `practice_logs` (`session_id`, `reviewed_at`);
--> statement-breakpoint
CREATE INDEX `practice_logs_day` ON `practice_logs` (`study_day`, `rolled_back_at`, `card_id`);
--> statement-breakpoint
CREATE INDEX `practice_logs_epoch` ON `practice_logs` (`epoch_id`, `reviewed_at`);
--> statement-breakpoint
CREATE TRIGGER `practice_logs_no_delete` BEFORE DELETE ON `practice_logs`
BEGIN
  SELECT RAISE(ABORT, 'practice_logs is append-only');
END;
--> statement-breakpoint
CREATE TRIGGER `practice_logs_no_update` BEFORE UPDATE ON `practice_logs`
WHEN
  OLD.`rowid` IS NOT NEW.`rowid` OR
  OLD.`id` IS NOT NEW.`id` OR
  OLD.`card_id` IS NOT NEW.`card_id` OR
  OLD.`session_id` IS NOT NEW.`session_id` OR
  OLD.`attempt_id` IS NOT NEW.`attempt_id` OR
  OLD.`collection_id` IS NOT NEW.`collection_id` OR
  OLD.`reason` IS NOT NEW.`reason` OR
  OLD.`rating` IS NOT NEW.`rating` OR
  OLD.`reviewed_at` IS NOT NEW.`reviewed_at` OR
  OLD.`study_day` IS NOT NEW.`study_day` OR
  OLD.`duration_ms` IS NOT NEW.`duration_ms` OR
  OLD.`answer_text` IS NOT NEW.`answer_text`
BEGIN
  SELECT RAISE(ABORT, 'practice_logs is append-only');
END;
--> statement-breakpoint
CREATE TRIGGER `practice_logs_no_update_epoch` BEFORE UPDATE ON `practice_logs`
WHEN OLD.`epoch_id` IS NOT NEW.`epoch_id`
BEGIN
  SELECT RAISE(ABORT, 'practice_logs is append-only');
END;
--> statement-breakpoint
CREATE TRIGGER `practice_logs_no_reinsert` BEFORE INSERT ON `practice_logs`
WHEN EXISTS (SELECT 1 FROM `practice_logs` WHERE `id` = NEW.`id` OR `attempt_id` = NEW.`attempt_id` OR rowid = NEW.rowid)
BEGIN
  SELECT RAISE(ABORT, 'practice_logs is append-only');
END;
