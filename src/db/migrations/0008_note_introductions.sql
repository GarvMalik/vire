-- Phase 8.2b (R8.2b.1): additive forward-only migration for Learn-Before-Test note introductions.
-- Never rebuilds notes, sessions, or review_logs; all existing triggers stay intact.

ALTER TABLE `notes` ADD COLUMN `introduced_at` integer;
--> statement-breakpoint
UPDATE `notes`
SET `introduced_at` = COALESCE(
  (
    SELECT MIN(rl.`reviewed_at`)
    FROM `review_logs` rl
    JOIN `cards` c ON c.`id` = rl.`card_id`
    WHERE c.`note_id` = `notes`.`id` AND rl.`rolled_back_at` IS NULL
  ),
  (
    SELECT MIN(c.`last_review_at`)
    FROM `cards` c
    WHERE c.`note_id` = `notes`.`id` AND c.`reps` > 0
  ),
  CAST(unixepoch() * 1000 AS integer)
)
WHERE EXISTS (
  SELECT 1 FROM `cards` c WHERE c.`note_id` = `notes`.`id` AND c.`reps` > 0
);
