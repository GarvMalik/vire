-- Guards for the review history (architecture.md section 3).
CREATE TRIGGER `review_logs_no_delete` BEFORE DELETE ON `review_logs`
BEGIN
  SELECT RAISE(ABORT, 'review_logs is append-only');
END;
--> statement-breakpoint
CREATE TRIGGER `review_logs_no_update` BEFORE UPDATE ON `review_logs`
WHEN
  OLD.`rowid` IS NOT NEW.`rowid` OR
  OLD.`id` IS NOT NEW.`id` OR
  OLD.`card_id` IS NOT NEW.`card_id` OR
  OLD.`session_id` IS NOT NEW.`session_id` OR
  OLD.`attempt_id` IS NOT NEW.`attempt_id` OR
  OLD.`rating` IS NOT NEW.`rating` OR
  OLD.`slip` IS NOT NEW.`slip` OR
  OLD.`state` IS NOT NEW.`state` OR
  OLD.`schedule_status` IS NOT NEW.`schedule_status` OR
  OLD.`stability` IS NOT NEW.`stability` OR
  OLD.`stability_fast` IS NOT NEW.`stability_fast` OR
  OLD.`difficulty` IS NOT NEW.`difficulty` OR
  OLD.`due_at` IS NOT NEW.`due_at` OR
  OLD.`last_review_at` IS NOT NEW.`last_review_at` OR
  OLD.`reps` IS NOT NEW.`reps` OR
  OLD.`lapses` IS NOT NEW.`lapses` OR
  OLD.`scheduled_days` IS NOT NEW.`scheduled_days` OR
  OLD.`learning_step` IS NOT NEW.`learning_step` OR
  OLD.`misses` IS NOT NEW.`misses` OR
  OLD.`leech_at` IS NOT NEW.`leech_at` OR
  OLD.`reviewed_at` IS NOT NEW.`reviewed_at` OR
  OLD.`study_day` IS NOT NEW.`study_day` OR
  OLD.`duration_ms` IS NOT NEW.`duration_ms` OR
  OLD.`answer_text` IS NOT NEW.`answer_text` OR
  OLD.`weights_id` IS NOT NEW.`weights_id` OR
  OLD.`settings` IS NOT NEW.`settings`
BEGIN
  SELECT RAISE(ABORT, 'review_logs is append-only');
END;
--> statement-breakpoint
-- Without this, INSERT OR REPLACE gets past the two triggers above. NEW.rowid is -1 unless it is given.
CREATE TRIGGER `review_logs_no_reinsert` BEFORE INSERT ON `review_logs`
WHEN EXISTS (SELECT 1 FROM `review_logs` WHERE `id` = NEW.`id` OR `attempt_id` = NEW.`attempt_id` OR rowid = NEW.rowid)
BEGIN
  SELECT RAISE(ABORT, 'review_logs is append-only');
END;
--> statement-breakpoint
CREATE VIRTUAL TABLE `search_words` USING fts5(note_id UNINDEXED, lemma, body, tokenize = 'unicode61 remove_diacritics 0', prefix = '2 3');
--> statement-breakpoint
CREATE VIRTUAL TABLE `search_parts` USING fts5(note_id UNINDEXED, lemma, body, tokenize = 'trigram');
--> statement-breakpoint
CREATE TRIGGER `notes_search_insert` AFTER INSERT ON `notes`
BEGIN
  INSERT INTO `search_words` (note_id, lemma, body)
  SELECT NEW.`id`, NEW.`lemma`, coalesce(json_extract(NEW.`data`, '$.text'), '') || ' ' || coalesce(json_extract(NEW.`data`, '$.gloss'), '')
  WHERE NEW.`deleted_at` IS NULL;
  INSERT INTO `search_parts` (note_id, lemma, body)
  SELECT NEW.`id`, NEW.`lemma`, coalesce(json_extract(NEW.`data`, '$.text'), '') || ' ' || coalesce(json_extract(NEW.`data`, '$.gloss'), '')
  WHERE NEW.`deleted_at` IS NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `notes_search_update` AFTER UPDATE OF `id`, `lemma`, `data`, `deleted_at` ON `notes`
BEGIN
  DELETE FROM `search_words` WHERE note_id = OLD.`id`;
  DELETE FROM `search_parts` WHERE note_id = OLD.`id`;
  INSERT INTO `search_words` (note_id, lemma, body)
  SELECT NEW.`id`, NEW.`lemma`, coalesce(json_extract(NEW.`data`, '$.text'), '') || ' ' || coalesce(json_extract(NEW.`data`, '$.gloss'), '')
  WHERE NEW.`deleted_at` IS NULL;
  INSERT INTO `search_parts` (note_id, lemma, body)
  SELECT NEW.`id`, NEW.`lemma`, coalesce(json_extract(NEW.`data`, '$.text'), '') || ' ' || coalesce(json_extract(NEW.`data`, '$.gloss'), '')
  WHERE NEW.`deleted_at` IS NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `notes_search_delete` AFTER DELETE ON `notes`
BEGIN
  DELETE FROM `search_words` WHERE note_id = OLD.`id`;
  DELETE FROM `search_parts` WHERE note_id = OLD.`id`;
END;
