-- The search also looks through the nuance, the neutral word, the region, the rudeness and the currency of an item (R7.1.5).
-- Only the two search indexes are filled again. No note, card or review is touched.
DROP TRIGGER `notes_search_insert`;
--> statement-breakpoint
DROP TRIGGER `notes_search_update`;
--> statement-breakpoint
CREATE TRIGGER `notes_search_insert` AFTER INSERT ON `notes`
BEGIN
  INSERT INTO `search_words` (note_id, lemma, body)
  SELECT NEW.`id`, NEW.`lemma`, coalesce(json_extract(NEW.`data`, '$.text'), '') || ' ' || coalesce(json_extract(NEW.`data`, '$.gloss'), '') || ' ' || replace(coalesce(json_extract(NEW.`data`, '$.detail.nuance'), ''), '*', '') || ' ' || coalesce(json_extract(NEW.`data`, '$.detail.neutralEquivalent'), '') || ' ' || coalesce(json_extract(NEW.`data`, '$.detail.region'), '') || ' ' || coalesce(nullif(json_extract(NEW.`data`, '$.detail.rudeness'), 'none'), '') || ' ' || coalesce(json_extract(NEW.`data`, '$.detail.currency'), '')
  WHERE NEW.`deleted_at` IS NULL;
  INSERT INTO `search_parts` (note_id, lemma, body)
  SELECT NEW.`id`, NEW.`lemma`, coalesce(json_extract(NEW.`data`, '$.text'), '') || ' ' || coalesce(json_extract(NEW.`data`, '$.gloss'), '') || ' ' || replace(coalesce(json_extract(NEW.`data`, '$.detail.nuance'), ''), '*', '') || ' ' || coalesce(json_extract(NEW.`data`, '$.detail.neutralEquivalent'), '') || ' ' || coalesce(json_extract(NEW.`data`, '$.detail.region'), '') || ' ' || coalesce(nullif(json_extract(NEW.`data`, '$.detail.rudeness'), 'none'), '') || ' ' || coalesce(json_extract(NEW.`data`, '$.detail.currency'), '')
  WHERE NEW.`deleted_at` IS NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `notes_search_update` AFTER UPDATE OF `id`, `lemma`, `data`, `deleted_at` ON `notes`
BEGIN
  DELETE FROM `search_words` WHERE note_id = OLD.`id`;
  DELETE FROM `search_parts` WHERE note_id = OLD.`id`;
  INSERT INTO `search_words` (note_id, lemma, body)
  SELECT NEW.`id`, NEW.`lemma`, coalesce(json_extract(NEW.`data`, '$.text'), '') || ' ' || coalesce(json_extract(NEW.`data`, '$.gloss'), '') || ' ' || replace(coalesce(json_extract(NEW.`data`, '$.detail.nuance'), ''), '*', '') || ' ' || coalesce(json_extract(NEW.`data`, '$.detail.neutralEquivalent'), '') || ' ' || coalesce(json_extract(NEW.`data`, '$.detail.region'), '') || ' ' || coalesce(nullif(json_extract(NEW.`data`, '$.detail.rudeness'), 'none'), '') || ' ' || coalesce(json_extract(NEW.`data`, '$.detail.currency'), '')
  WHERE NEW.`deleted_at` IS NULL;
  INSERT INTO `search_parts` (note_id, lemma, body)
  SELECT NEW.`id`, NEW.`lemma`, coalesce(json_extract(NEW.`data`, '$.text'), '') || ' ' || coalesce(json_extract(NEW.`data`, '$.gloss'), '') || ' ' || replace(coalesce(json_extract(NEW.`data`, '$.detail.nuance'), ''), '*', '') || ' ' || coalesce(json_extract(NEW.`data`, '$.detail.neutralEquivalent'), '') || ' ' || coalesce(json_extract(NEW.`data`, '$.detail.region'), '') || ' ' || coalesce(nullif(json_extract(NEW.`data`, '$.detail.rudeness'), 'none'), '') || ' ' || coalesce(json_extract(NEW.`data`, '$.detail.currency'), '')
  WHERE NEW.`deleted_at` IS NULL;
END;
--> statement-breakpoint
DELETE FROM `search_words`;
--> statement-breakpoint
INSERT INTO `search_words` (note_id, lemma, body)
SELECT `id`, `lemma`, coalesce(json_extract(`data`, '$.text'), '') || ' ' || coalesce(json_extract(`data`, '$.gloss'), '') || ' ' || replace(coalesce(json_extract(`data`, '$.detail.nuance'), ''), '*', '') || ' ' || coalesce(json_extract(`data`, '$.detail.neutralEquivalent'), '') || ' ' || coalesce(json_extract(`data`, '$.detail.region'), '') || ' ' || coalesce(nullif(json_extract(`data`, '$.detail.rudeness'), 'none'), '') || ' ' || coalesce(json_extract(`data`, '$.detail.currency'), '')
FROM `notes` WHERE `deleted_at` IS NULL;
--> statement-breakpoint
DELETE FROM `search_parts`;
--> statement-breakpoint
INSERT INTO `search_parts` (note_id, lemma, body)
SELECT `id`, `lemma`, coalesce(json_extract(`data`, '$.text'), '') || ' ' || coalesce(json_extract(`data`, '$.gloss'), '') || ' ' || replace(coalesce(json_extract(`data`, '$.detail.nuance'), ''), '*', '') || ' ' || coalesce(json_extract(`data`, '$.detail.neutralEquivalent'), '') || ' ' || coalesce(json_extract(`data`, '$.detail.region'), '') || ' ' || coalesce(nullif(json_extract(`data`, '$.detail.rudeness'), 'none'), '') || ' ' || coalesce(json_extract(`data`, '$.detail.currency'), '')
FROM `notes` WHERE `deleted_at` IS NULL;
