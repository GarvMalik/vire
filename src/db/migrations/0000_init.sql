CREATE TABLE `audio_assets` (
	`hash` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`voice` text NOT NULL,
	`rate` real NOT NULL,
	`bytes` integer NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "audio_assets_hash" CHECK(length("audio_assets"."hash") = 64)
);
--> statement-breakpoint
CREATE TABLE `captures` (
	`id` text PRIMARY KEY NOT NULL,
	`raw` text NOT NULL,
	`link` text,
	`kind` text,
	`status` text NOT NULL,
	`draft` text,
	`created_at` integer NOT NULL,
	CONSTRAINT "captures_status" CHECK("captures"."status" IN ('pending', 'ready', 'failed', 'accepted', 'discarded')),
	CONSTRAINT "captures_draft_json" CHECK("captures"."draft" IS NULL OR json_valid("captures"."draft"))
);
--> statement-breakpoint
CREATE TABLE `cards` (
	`id` text PRIMARY KEY NOT NULL,
	`note_id` text NOT NULL,
	`mode` text NOT NULL,
	`prompt` text NOT NULL,
	`answer` text NOT NULL,
	`suspended_at` integer,
	`leech_at` integer,
	`misses` integer DEFAULT 0 NOT NULL,
	`reformulated_at` integer,
	`version` integer DEFAULT 0 NOT NULL,
	`deleted_at` integer,
	`state` integer DEFAULT 0 NOT NULL,
	`schedule_status` text DEFAULT 'new' NOT NULL,
	`stability` real DEFAULT 0 NOT NULL,
	`stability_fast` real DEFAULT 0 NOT NULL,
	`difficulty` real DEFAULT 0 NOT NULL,
	`due_at` integer NOT NULL,
	`last_review_at` integer,
	`reps` integer DEFAULT 0 NOT NULL,
	`lapses` integer DEFAULT 0 NOT NULL,
	`scheduled_days` real DEFAULT 0 NOT NULL,
	`learning_step` integer DEFAULT 0 NOT NULL,
	`success_days` integer DEFAULT 0 NOT NULL,
	`first_rating` integer,
	FOREIGN KEY (`note_id`) REFERENCES `notes`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "cards_mode" CHECK("cards"."mode" IN ('flip', 'typed', 'register', 'listen', 'decide', 'upgrade')),
	CONSTRAINT "cards_state" CHECK("cards"."state" IN (0, 1, 2, 3)),
	CONSTRAINT "cards_counts" CHECK("cards"."misses" >= 0 AND "cards"."version" >= 0 AND "cards"."reps" >= 0 AND "cards"."lapses" >= 0 AND "cards"."success_days" >= 0),
	CONSTRAINT "cards_prompt_json" CHECK(json_valid("cards"."prompt")),
	CONSTRAINT "cards_answer_json" CHECK(json_valid("cards"."answer"))
);
--> statement-breakpoint
CREATE INDEX `cards_note` ON `cards` (`note_id`);--> statement-breakpoint
CREATE INDEX `cards_state_due` ON `cards` (`state`,`due_at`);--> statement-breakpoint
CREATE TABLE `collection_notes` (
	`collection_id` text NOT NULL,
	`note_id` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`collection_id`, `note_id`),
	FOREIGN KEY (`collection_id`) REFERENCES `collections`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`note_id`) REFERENCES `notes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `collection_notes_note` ON `collection_notes` (`note_id`);--> statement-breakpoint
CREATE TABLE `collections` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`track` text NOT NULL,
	`domain` text,
	`title` text NOT NULL,
	`cefr` text,
	`position` integer DEFAULT 0 NOT NULL,
	`body` text,
	`origin` text NOT NULL,
	`content_key` text,
	`edited_at` integer,
	CONSTRAINT "collections_kind" CHECK("collections"."kind" IN ('chapter', 'deck')),
	CONSTRAINT "collections_track" CHECK("collections"."track" IN ('fi', 'en')),
	CONSTRAINT "collections_origin" CHECK("collections"."origin" IN ('supplied', 'user'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `collections_content_key` ON `collections` (`content_key`);--> statement-breakpoint
CREATE TABLE `confusion_members` (
	`set_id` text NOT NULL,
	`collection_id` text,
	`note_id` text,
	FOREIGN KEY (`set_id`) REFERENCES `confusion_sets`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`collection_id`) REFERENCES `collections`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`note_id`) REFERENCES `notes`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "confusion_members_one" CHECK(("confusion_members"."collection_id" IS NULL) <> ("confusion_members"."note_id" IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `confusion_members_collection` ON `confusion_members` (`set_id`,`collection_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `confusion_members_note` ON `confusion_members` (`set_id`,`note_id`);--> statement-breakpoint
CREATE TABLE `confusion_sets` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`content_key` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `confusion_sets_content_key_unique` ON `confusion_sets` (`content_key`);--> statement-breakpoint
CREATE TABLE `notes` (
	`id` text PRIMARY KEY NOT NULL,
	`track` text NOT NULL,
	`kind` text NOT NULL,
	`lemma` text NOT NULL,
	`pos` text,
	`cefr` text,
	`data` text NOT NULL,
	`origin` text NOT NULL,
	`source` text NOT NULL,
	`licence` text NOT NULL,
	`review_status` text NOT NULL,
	`doubt_note` text,
	`content_key` text,
	`content_hash` text,
	`edited_at` integer,
	`deleted_at` integer,
	CONSTRAINT "notes_track" CHECK("notes"."track" IN ('fi', 'en')),
	CONSTRAINT "notes_kind" CHECK("notes"."kind" IN ('word', 'phrase', 'sentence', 'concept')),
	CONSTRAINT "notes_origin" CHECK("notes"."origin" IN ('supplied', 'user')),
	CONSTRAINT "notes_review_status" CHECK("notes"."review_status" IN ('needs-review', 'reviewed')),
	CONSTRAINT "notes_data_json" CHECK(json_valid("notes"."data"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notes_content_key` ON `notes` (`content_key`);--> statement-breakpoint
CREATE TABLE `remediations` (
	`id` text PRIMARY KEY NOT NULL,
	`review_log_id` text NOT NULL,
	`cause` text,
	`error_kind` text,
	`retry_text` text,
	`retry_ok` integer,
	`skipped` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`review_log_id`) REFERENCES `review_logs`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "remediations_cause" CHECK("remediations"."cause" IS NULL OR "remediations"."cause" IN ('slip', 'gap'))
);
--> statement-breakpoint
CREATE INDEX `remediations_log` ON `remediations` (`review_log_id`);--> statement-breakpoint
CREATE TABLE `review_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`card_id` text NOT NULL,
	`session_id` text,
	`attempt_id` text NOT NULL,
	`rating` integer NOT NULL,
	`slip` integer DEFAULT false NOT NULL,
	`state` integer NOT NULL,
	`schedule_status` text NOT NULL,
	`stability` real NOT NULL,
	`stability_fast` real NOT NULL,
	`difficulty` real NOT NULL,
	`due_at` integer NOT NULL,
	`last_review_at` integer,
	`reps` integer NOT NULL,
	`lapses` integer NOT NULL,
	`scheduled_days` real NOT NULL,
	`learning_step` integer NOT NULL,
	`misses` integer NOT NULL,
	`leech_at` integer,
	`reviewed_at` integer NOT NULL,
	`study_day` text NOT NULL,
	`duration_ms` integer NOT NULL,
	`answer_text` text,
	`weights_id` text,
	`settings` text NOT NULL,
	`rolled_back_at` integer,
	FOREIGN KEY (`card_id`) REFERENCES `cards`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`weights_id`) REFERENCES `weight_sets`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "review_logs_rating" CHECK("review_logs"."rating" IN (1, 2, 3, 4)),
	CONSTRAINT "review_logs_slip" CHECK("review_logs"."slip" IN (0, 1) AND ("review_logs"."slip" = 0 OR "review_logs"."rating" = 2)),
	CONSTRAINT "review_logs_state" CHECK("review_logs"."state" IN (0, 1, 2, 3)),
	CONSTRAINT "review_logs_duration" CHECK("review_logs"."duration_ms" BETWEEN 0 AND 3600000),
	CONSTRAINT "review_logs_day_format" CHECK("review_logs"."study_day" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "review_logs_settings_json" CHECK(json_valid("review_logs"."settings"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `review_logs_attempt` ON `review_logs` (`attempt_id`);--> statement-breakpoint
CREATE INDEX `review_logs_card` ON `review_logs` (`card_id`,`reviewed_at`);--> statement-breakpoint
CREATE INDEX `review_logs_day` ON `review_logs` (`study_day`,`rolled_back_at`,`card_id`);--> statement-breakpoint
CREATE INDEX `review_logs_session` ON `review_logs` (`session_id`,`reviewed_at`);--> statement-breakpoint
CREATE INDEX `review_logs_time` ON `review_logs` (`reviewed_at`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`study_day` text NOT NULL,
	`queue` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`started_at` integer NOT NULL,
	`last_active_at` integer NOT NULL,
	`ended_at` integer,
	`pinned_card_id` text,
	CONSTRAINT "sessions_kind" CHECK("sessions"."kind" IN ('study')),
	CONSTRAINT "sessions_day" CHECK("sessions"."study_day" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "sessions_queue_json" CHECK(json_valid("sessions"."queue"))
);
--> statement-breakpoint
CREATE INDEX `sessions_open` ON `sessions` (`ended_at`,`study_day`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	CONSTRAINT "settings_value_json" CHECK(json_valid("settings"."value"))
);
--> statement-breakpoint
CREATE TABLE `weight_sets` (
	`id` text PRIMARY KEY NOT NULL,
	`model` text NOT NULL,
	`weights` text NOT NULL,
	`metrics_before` text,
	`metrics_after` text,
	`active` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "weight_sets_weights_json" CHECK(json_valid("weight_sets"."weights")),
	CONSTRAINT "weight_sets_active" CHECK("weight_sets"."active" IN (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `weight_sets_one_active` ON `weight_sets` (`model`) WHERE active = 1;