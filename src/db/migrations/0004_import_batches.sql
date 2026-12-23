CREATE TABLE `import_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`note_ids` text NOT NULL,
	`card_ids` text NOT NULL,
	`collection_ids` text NOT NULL,
	`created_at` integer NOT NULL,
	`undone_at` integer,
	CONSTRAINT "import_batches_kind" CHECK("import_batches"."kind" IN ('vire', 'csv', 'anki')),
	CONSTRAINT "import_batches_notes_json" CHECK(json_valid("import_batches"."note_ids")),
	CONSTRAINT "import_batches_cards_json" CHECK(json_valid("import_batches"."card_ids")),
	CONSTRAINT "import_batches_collections_json" CHECK(json_valid("import_batches"."collection_ids"))
);
