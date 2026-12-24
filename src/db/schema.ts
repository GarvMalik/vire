/** Every table of architecture.md section 3. The search tables and all triggers live in a custom migration. */
import { sql, type SQL } from 'drizzle-orm'
import { check, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core'

const oneOf = (column: AnySQLiteColumn, values: readonly string[]): SQL =>
  sql`${column} IN (${sql.raw(values.map((v) => `'${v}'`).join(', '))})`
const json = (column: AnySQLiteColumn): SQL => sql`json_valid(${column})`
const studyDay = (column: AnySQLiteColumn): SQL => sql`${column} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`

export const TRACKS = ['fi', 'en'] as const
export const ORIGINS = ['supplied', 'user'] as const
export const NOTE_KINDS = ['word', 'phrase', 'sentence', 'concept'] as const
export const COLLECTION_KINDS = ['chapter', 'deck'] as const
export const MODES = ['flip', 'typed', 'register', 'listen', 'decide', 'upgrade'] as const
export const PRACTICE_MODES = ['scheduled', 'cram'] as const
export const REVIEW_STATUSES = ['needs-review', 'reviewed'] as const

export const collections = sqliteTable(
  'collections',
  {
    id: text('id').primaryKey(),
    kind: text('kind', { enum: COLLECTION_KINDS }).notNull(),
    track: text('track', { enum: TRACKS }).notNull(),
    domain: text('domain'),
    title: text('title').notNull(),
    cefr: text('cefr'),
    position: integer('position').notNull().default(0),
    body: text('body'),
    origin: text('origin', { enum: ORIGINS }).notNull(),
    contentKey: text('content_key'),
    editedAt: integer('edited_at'),
    /** Hash of the supplied version this row holds. */
    contentHash: text('content_hash'),
    /** New cards come only from started collections (REQ-024). */
    startedAt: integer('started_at'),
  },
  (t) => [
    uniqueIndex('collections_content_key').on(t.contentKey),
    check('collections_kind', oneOf(t.kind, COLLECTION_KINDS)),
    check('collections_track', oneOf(t.track, TRACKS)),
    check('collections_origin', oneOf(t.origin, ORIGINS)),
  ],
)

export const notes = sqliteTable(
  'notes',
  {
    id: text('id').primaryKey(),
    track: text('track', { enum: TRACKS }).notNull(),
    kind: text('kind', { enum: NOTE_KINDS }).notNull(),
    lemma: text('lemma').notNull(),
    pos: text('pos'),
    cefr: text('cefr'),
    data: text('data').notNull(),
    origin: text('origin', { enum: ORIGINS }).notNull(),
    source: text('source').notNull(),
    licence: text('licence').notNull(),
    reviewStatus: text('review_status', { enum: REVIEW_STATUSES }).notNull(),
    doubtNote: text('doubt_note'),
    contentKey: text('content_key'),
    contentHash: text('content_hash'),
    editedAt: integer('edited_at'),
    deletedAt: integer('deleted_at'),
    authorDoubt: text('author_doubt'),
    /** JSON: a newer supplied version of an item the user has edited. Parsed on every read; no CHECK, which would need a table rebuild. */
    pendingUpdate: text('pending_update'),
    /** Epoch milliseconds when this note was first introduced via Learn-Before-Test or reviewed (R8.2b.1). */
    introducedAt: integer('introduced_at'),
  },
  (t) => [
    uniqueIndex('notes_content_key').on(t.contentKey),
    check('notes_track', oneOf(t.track, TRACKS)),
    check('notes_kind', oneOf(t.kind, NOTE_KINDS)),
    check('notes_origin', oneOf(t.origin, ORIGINS)),
    check('notes_review_status', oneOf(t.reviewStatus, REVIEW_STATUSES)),
    check('notes_data_json', json(t.data)),
  ],
)

export const collectionNotes = sqliteTable(
  'collection_notes',
  {
    collectionId: text('collection_id').notNull().references(() => collections.id),
    noteId: text('note_id').notNull().references(() => notes.id),
    position: integer('position').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.collectionId, t.noteId] }), index('collection_notes_note').on(t.noteId)],
)

export const cards = sqliteTable(
  'cards',
  {
    id: text('id').primaryKey(),
    noteId: text('note_id').notNull().references(() => notes.id),
    mode: text('mode', { enum: MODES }).notNull(),
    prompt: text('prompt').notNull(),
    answer: text('answer').notNull(),
    suspendedAt: integer('suspended_at'),
    leechAt: integer('leech_at'),
    misses: integer('misses').notNull().default(0),
    reformulatedAt: integer('reformulated_at'),
    version: integer('version').notNull().default(0),
    deletedAt: integer('deleted_at'),
    // Scheduler state: one column for each field ts-fsrs keeps.
    state: integer('state').notNull().default(0),
    scheduleStatus: text('schedule_status').notNull().default('new'),
    stability: real('stability').notNull().default(0),
    stabilityFast: real('stability_fast').notNull().default(0),
    difficulty: real('difficulty').notNull().default(0),
    dueAt: integer('due_at').notNull(),
    lastReviewAt: integer('last_review_at'),
    reps: integer('reps').notNull().default(0),
    lapses: integer('lapses').notNull().default(0),
    scheduledDays: real('scheduled_days').notNull().default(0),
    learningStep: integer('learning_step').notNull().default(0),
    // Worked out from review_logs after every write, so that the queue needs no aggregate.
    successDays: integer('success_days').notNull().default(0),
    firstRating: integer('first_rating'),
    /** Place among the note's cards, as supplied. */
    place: integer('place').notNull().default(0),
    /** Set when a content update no longer supplies the card, so that it can come back with its schedule. */
    withdrawnAt: integer('withdrawn_at'),
    /** Study day (YYYY-MM-DD) when a buried/snoozed card returns to scheduled review (R8.2.4). */
    buriedUntilDay: text('buried_until_day'),
  },
  (t) => [
    index('cards_note').on(t.noteId),
    index('cards_state_due').on(t.state, t.dueAt),
    check('cards_mode', oneOf(t.mode, MODES)),
    check('cards_state', sql`${t.state} IN (0, 1, 2, 3)`),
    check('cards_counts', sql`${t.misses} >= 0 AND ${t.version} >= 0 AND ${t.reps} >= 0 AND ${t.lapses} >= 0 AND ${t.successDays} >= 0`),
    check('cards_prompt_json', json(t.prompt)),
    check('cards_answer_json', json(t.answer)),
  ],
)

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    kind: text('kind', { enum: ['study'] }).notNull(),
    studyDay: text('study_day').notNull(),
    queue: text('queue').notNull(),
    position: integer('position').notNull().default(0),
    startedAt: integer('started_at').notNull(),
    lastActiveAt: integer('last_active_at').notNull(),
    endedAt: integer('ended_at'),
    /** The card an undo brought back. It is shown until the next grade. */
    pinnedCardId: text('pinned_card_id'),
    /** Set for a contrast drill. A column and not a `kind`, whose CHECK would need the table rebuilt. */
    confusionSetId: text('confusion_set_id').references((): AnySQLiteColumn => confusionSets.id),
    /** Set for a single-chapter or single-pack scoped session (R8.2.1). */
    collectionId: text('collection_id').references(() => collections.id),
    /** 'scheduled' updates FSRS & review_logs; 'cram' writes strictly to practice_logs (R8.2.1). */
    practiceMode: text('practice_mode', { enum: PRACTICE_MODES }).notNull().default('scheduled'),
    /** Optional 1-based chapter section index for rule-targeted cram drills. */
    sectionIndex: integer('section_index'),
    /** Optional per-session new-card cap for Lane A scheduled topic study. */
    maxNew: integer('max_new'),
  },
  (t) => [
    index('sessions_open').on(t.endedAt, t.studyDay),
    check('sessions_kind', sql`${t.kind} IN ('study')`),
    check('sessions_practice_mode', oneOf(t.practiceMode, PRACTICE_MODES)),
    check('sessions_day', studyDay(t.studyDay)),
    check('sessions_queue_json', json(t.queue)),
  ],
)

export const weightSets = sqliteTable(
  'weight_sets',
  {
    id: text('id').primaryKey(),
    model: text('model').notNull(),
    weights: text('weights').notNull(),
    metricsBefore: text('metrics_before'),
    metricsAfter: text('metrics_after'),
    active: integer('active', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('weight_sets_one_active').on(t.model).where(sql`active = 1`),
    check('weight_sets_weights_json', json(t.weights)),
    check('weight_sets_active', sql`${t.active} IN (0, 1)`),
  ],
)

/** Study epochs for non-destructive Memory-Only Resets (REQ-6304). */
export const studyEpochs = sqliteTable('study_epochs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  startedAt: integer('started_at').notNull(),
  endedAt: integer('ended_at'),
  reason: text('reason').notNull(),
  preResetSnapshotId: text('pre_reset_snapshot_id'),
  fsrsVersion: text('fsrs_version').notNull().default('FSRS-7'),
  fsrsWeightsJson: text('fsrs_weights_json'),
  desiredRetention: real('desired_retention').notNull(),
})

/** Append-only: triggers refuse everything but setting or clearing `rolled_back_at`. */
export const reviewLogs = sqliteTable(
  'review_logs',
  {
    id: text('id').primaryKey(),
    cardId: text('card_id').notNull().references(() => cards.id),
    sessionId: text('session_id').references(() => sessions.id),
    attemptId: text('attempt_id').notNull(),
    rating: integer('rating').notNull(),
    slip: integer('slip', { mode: 'boolean' }).notNull().default(false),
    // The complete state before the review.
    state: integer('state').notNull(),
    scheduleStatus: text('schedule_status').notNull(),
    stability: real('stability').notNull(),
    stabilityFast: real('stability_fast').notNull(),
    difficulty: real('difficulty').notNull(),
    dueAt: integer('due_at').notNull(),
    lastReviewAt: integer('last_review_at'),
    reps: integer('reps').notNull(),
    lapses: integer('lapses').notNull(),
    scheduledDays: real('scheduled_days').notNull(),
    learningStep: integer('learning_step').notNull(),
    misses: integer('misses').notNull(),
    leechAt: integer('leech_at'),
    reviewedAt: integer('reviewed_at').notNull(),
    studyDay: text('study_day').notNull(),
    durationMs: integer('duration_ms').notNull(),
    answerText: text('answer_text'),
    weightsId: text('weights_id').references(() => weightSets.id),
    settings: text('settings').notNull(),
    rolledBackAt: integer('rolled_back_at'),
    epochId: integer('epoch_id').notNull().default(1).references(() => studyEpochs.id),
  },
  (t) => [
    uniqueIndex('review_logs_attempt').on(t.attemptId),
    index('review_logs_card').on(t.cardId, t.reviewedAt),
    index('review_logs_day').on(t.studyDay, t.rolledBackAt, t.cardId),
    index('review_logs_session').on(t.sessionId, t.reviewedAt),
    index('review_logs_time').on(t.reviewedAt),
    index('review_logs_epoch').on(t.epochId, t.reviewedAt),
    check('review_logs_rating', sql`${t.rating} IN (1, 2, 3, 4)`),
    check('review_logs_slip', sql`${t.slip} IN (0, 1) AND (${t.slip} = 0 OR ${t.rating} = 2)`),
    check('review_logs_state', sql`${t.state} IN (0, 1, 2, 3)`),
    check('review_logs_duration', sql`${t.durationMs} BETWEEN 0 AND 3600000`),
    check('review_logs_day_format', studyDay(t.studyDay)),
    check('review_logs_settings_json', json(t.settings)),
  ],
)

/** Append-only log for non-FSRS cram, weak-rule, and hands-free audio drills (R8.2.1). Never touches cards or review_logs. */
export const practiceLogs = sqliteTable(
  'practice_logs',
  {
    id: text('id').primaryKey(),
    cardId: text('card_id').notNull().references(() => cards.id),
    sessionId: text('session_id').references(() => sessions.id),
    attemptId: text('attempt_id').notNull(),
    collectionId: text('collection_id').references(() => collections.id),
    reason: text('reason').notNull(),
    rating: integer('rating').notNull(),
    reviewedAt: integer('reviewed_at').notNull(),
    studyDay: text('study_day').notNull(),
    durationMs: integer('duration_ms').notNull(),
    answerText: text('answer_text'),
    epochId: integer('epoch_id').notNull().default(1).references(() => studyEpochs.id),
    rolledBackAt: integer('rolled_back_at'),
  },
  (t) => [
    uniqueIndex('practice_logs_attempt').on(t.attemptId),
    index('practice_logs_card').on(t.cardId, t.reviewedAt),
    index('practice_logs_session').on(t.sessionId, t.reviewedAt),
    index('practice_logs_day').on(t.studyDay, t.rolledBackAt, t.cardId),
    index('practice_logs_epoch').on(t.epochId, t.reviewedAt),
    check('practice_logs_rating', sql`${t.rating} IN (1, 2, 3, 4)`),
    check('practice_logs_day_format', studyDay(t.studyDay)),
    check('practice_logs_duration', sql`${t.durationMs} BETWEEN 0 AND 3600000`),
  ],
)

export const remediations = sqliteTable(
  'remediations',
  {
    id: text('id').primaryKey(),
    reviewLogId: text('review_log_id').notNull().references(() => reviewLogs.id),
    cause: text('cause', { enum: ['slip', 'gap'] }),
    errorKind: text('error_kind'),
    retryText: text('retry_text'),
    retryOk: integer('retry_ok', { mode: 'boolean' }),
    skipped: integer('skipped', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [index('remediations_log').on(t.reviewLogId), check('remediations_cause', sql`${t.cause} IS NULL OR ${t.cause} IN ('slip', 'gap')`)],
)

export const confusionSets = sqliteTable('confusion_sets', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  contentKey: text('content_key').unique(),
})

export const confusionMembers = sqliteTable(
  'confusion_members',
  {
    setId: text('set_id').notNull().references(() => confusionSets.id),
    collectionId: text('collection_id').references(() => collections.id),
    noteId: text('note_id').references(() => notes.id),
  },
  (t) => [
    uniqueIndex('confusion_members_collection').on(t.setId, t.collectionId),
    uniqueIndex('confusion_members_note').on(t.setId, t.noteId),
    check('confusion_members_one', sql`(${t.collectionId} IS NULL) <> (${t.noteId} IS NULL)`),
  ],
)

export const captures = sqliteTable(
  'captures',
  {
    id: text('id').primaryKey(),
    raw: text('raw').notNull(),
    link: text('link'),
    kind: text('kind'),
    status: text('status', { enum: ['pending', 'ready', 'failed', 'accepted', 'discarded'] }).notNull(),
    draft: text('draft'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    check('captures_status', sql`${t.status} IN ('pending', 'ready', 'failed', 'accepted', 'discarded')`),
    check('captures_draft_json', sql`${t.draft} IS NULL OR json_valid(${t.draft})`),
  ],
)

export const audioAssets = sqliteTable(
  'audio_assets',
  {
    hash: text('hash').primaryKey(),
    provider: text('provider').notNull(),
    voice: text('voice').notNull(),
    rate: real('rate').notNull(),
    bytes: integer('bytes').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [check('audio_assets_hash', sql`length(${t.hash}) = 64`)],
)

export const settings = sqliteTable(
  'settings',
  { key: text('key').primaryKey(), value: text('value').notNull() },
  (t) => [check('settings_value_json', json(t.value))],
)

/** Local undo history for imports (B3). Not exported in JSON v1 snapshots. */
export const importBatches = sqliteTable(
  'import_batches',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    kind: text('kind', { enum: ['vire', 'csv', 'anki'] }).notNull(),
    noteIds: text('note_ids').notNull(),
    cardIds: text('card_ids').notNull(),
    collectionIds: text('collection_ids').notNull(),
    createdAt: integer('created_at').notNull(),
    undoneAt: integer('undone_at'),
  },
  (t) => [
    check('import_batches_kind', sql`${t.kind} IN ('vire', 'csv', 'anki')`),
    check('import_batches_notes_json', json(t.noteIds)),
    check('import_batches_cards_json', json(t.cardIds)),
    check('import_batches_collections_json', json(t.collectionIds)),
  ],
)
