/**
 * The study operations behind `StudyApi` (src/lib/shared/study-api.ts). Each takes the database, the
 * input and the current time, and returns expected failures as values. Server functions wrap these.
 */
import type { LibSQLDatabase } from 'drizzle-orm/libsql'
import type { z } from 'zod'
import { resolveAnswerPronunciation, resolveNotePronunciation, resolvePromptPronunciation } from '../lib/finnish/pronunciation'
import { drillCountFor, drillFor, type DrillCard } from '../lib/srs/contrast'
import { availableAt, isDue, studyDayStart } from '../lib/srs/due'
import type { Scheduler } from '../lib/srs/scheduler'
import { BACKLOG_DAYS, buildCramQueue, buildQueue, buildScopedQueue, gradedNotes, isBuried, isSnoozed, MIN_USUAL_LOAD, nextWaveTeach, type Queue, type QueueCard, type WaveCardMeta } from '../lib/srs/queue'
import { estimateMinutes, progress, type SessionPool } from '../lib/srs/session'
import { SETTLED_S90_DAYS, SETTLED_SUCCESS_DAYS, stageOf, takesTypedAnswer } from '../lib/srs/stage'
import { CardAnswer, CardPrompt, splitForms, STUDY_MODES, type Track } from '../lib/shared/card'
import { ChapterBody } from '../lib/shared/content'
import { CauseInput, RetryInput, type CauseResult, type RetryResult, type RuleHelp } from '../lib/shared/remediation'
import type { Practice } from '../lib/shared/practice'
import { addStudyDays, DAY_MS, studyDayEnd, studyDayOf, type StudyDay } from '../lib/shared/day'
import { fail, ok, type Result } from '../lib/shared/result'
import { LEARN_AHEAD_MS, Settings } from '../lib/shared/scheduling'
import {
  AudioDrillInput,
  BuryInput,
  CardInput,
  ContrastInput,
  EditCardInput,
  GradeInput,
  LogAudioDrillInput,
  MarkIntroducedInput,
  ScopedStudyInput,
  SessionInput,
  SwapInput,
  UndoInput,
  type AnswerCheck,
  type AudioDrillItem,
  type AudioDrillView,
  type BuryResult,
  type ContrastOffer,
  type SessionView,
  type StudyCard,
  type TeachCard,
  type TodayView,
} from '../lib/shared/study'
import { readJson } from './json.server'
import type { Db } from './open.server'
import * as repo from './repo.server'
import { badInput, guard as guardFor, schedulerFor } from './service.server'

/** A session with a grade in the last hour is still running when the study day turns over. */
const IDLE_MS = 3_600_000
const USUAL_LOAD_DAYS = 14

const toQueueCard = (c: repo.LightCard, scheduler: Scheduler, now: number, dueOnlyEnd?: number): QueueCard => {
  const stage =
    c.state === 0
      ? 'new'
      : c.successDays >= SETTLED_SUCCESS_DAYS && scheduler.s90AtLeast(c, SETTLED_S90_DAYS)
        ? 'settled'
        : 'acquisition'
  const needRecall = dueOnlyEnd === undefined || (c.state === 2 ? c.dueAt < dueOnlyEnd : c.state !== 0 && c.dueAt <= now)
  return {
    id: c.id,
    noteId: c.noteId,
    track: c.track,
    stage,
    state: c.state,
    dueAt: c.dueAt,
    retrievability: needRecall ? scheduler.retrievability(c, now) : 0,
    collectionId: c.collectionId,
    collectionPosition: c.collectionPosition,
    notePosition: c.notePosition,
    cefr: c.collectionCefr,
    tier: c.tier,
    buriedUntilDay: c.buriedUntilDay,
    reps: c.state === 0 ? 0 : 1,
    introducedAt: c.introducedAt,
  }
}

type DayCache = {
  epochId: number
  graded: { cardId: string; noteId: string }[]
  aside: Set<string>
  openSessions: Map<string | null, repo.SessionRow>
}

async function queueFor(conn: repo.Conn, cards: readonly QueueCard[], day: StudyDay, settings: Settings, now: number, cache?: DayCache): Promise<Queue> {
  const epochId = cache?.epochId ?? (await repo.activeEpochId(conn))
  const aside = cache?.aside ?? (await repo.setAsideOn(conn, day))
  const gradedToday = cache?.graded ?? (await repo.gradedOn(conn, day, epochId))
  const since = studyDayOf(now - USUAL_LOAD_DAYS * DAY_MS)
  return buildQueue({
    cards: aside.size === 0 ? cards : cards.filter((c) => !aside.has(c.id)),
    gradedToday,
    newIntroducedToday: await repo.newIntroducedOn(conn, day, epochId),
    newPerDay: settings.newPerDay,
    usualDailyLoad: await repo.usualDailyLoad(conn, since, day, epochId),
    now,
    studyDay: day,
    languageMicroBlockSize: settings.languageMicroBlockSize,
    a1NewBlockSize: settings.a1NewBlockSize,
    mixNewPacks: settings.mixNewPacks,
    introduceBeforeTest: settings.introduceBeforeTest,
  })
}

type Pooled = Pick<repo.SessionRow, 'studyDay' | 'queue' | 'pinnedCardId'> & {
  id?: string
  confusionSetId?: string | null
  collectionId?: string | null
  practiceMode?: 'scheduled' | 'cram'
}

/**
 * What the session still holds: its queue, the learning steps coming due, and an undone card. A drill
 * or scoped session brings back only the cards last graded in it.
 */
async function poolFor(conn: repo.Conn, session: Pooled, now: number, cache?: DayCache): Promise<SessionPool> {
  const graded = cache?.graded ?? (await repo.gradedOn(conn, session.studyDay))
  const today = new Set(graded.map((g) => g.cardId))
  const notes = gradedNotes(graded)
  const aside = cache?.aside ?? (await repo.setAsideOn(conn, session.studyDay))
  const drill = Boolean(session.confusionSetId)
  const scoped = Boolean(session.collectionId)
  // A card graded today comes back through its learning steps, not through the queue.
  const queue = (await repo.liveQueue(conn, session.queue, now, session.studyDay, drill)).filter(
    (c) => !today.has(c.id) && !notes.has(c.noteId) && !aside.has(c.id),
  )
  const queued = new Set(queue.map((c) => c.id))
  let learning = (await repo.learningCards(conn, now + LEARN_AHEAD_MS, session.studyDay)).filter(
    (c) => !queued.has(c.id) && !isBuried(c, notes) && !aside.has(c.id),
  )
  if (drill || scoped) {
    const own = []
    for (const c of learning) if ((await repo.newestCardSession(conn, c.id)) === session.id) own.push(c)
    learning = own
  }
  let pinned: SessionPool['pinned'] = null
  if (session.pinnedCardId) {
    const card = await repo.getCard(conn, session.pinnedCardId)
    const snoozed = card ? isSnoozed(card, session.studyDay) : false
    if (card && card.deletedAt === null && card.suspendedAt === null && card.noteDeletedAt === null && !snoozed && !isBuried(card, notes) && !aside.has(card.id))
      pinned = { id: card.id, noteId: card.noteId }
  }
  return { queue, learning, pinned }
}

/** In a drill, `setId` hides the chapter until reveal. */
async function studyCard(conn: repo.Conn, scheduler: Scheduler, cardId: string, now: number, setId: string | null = null): Promise<StudyCard> {
  const content = await repo.cardContent(conn, cardId)
  if (!content) throw new Error('Card disappeared while it was being loaded.')
  const { row, noteData } = content
  const card = repo.toCard(row)
  const next = scheduler.preview(card, now)
  const chapter = setId === null ? null : ((await repo.setNotes(conn, { setId, noteId: row.noteId }))[0]?.chapter ?? content.collection)
  const hasDialogue = Boolean(noteData.detail.dialogue && noteData.detail.dialogue.length > 0)
  const pronBase = {
    track: content.track,
    kind: content.noteKind,
    lemma: content.lemma,
    spoken: noteData.detail.spoken,
    pronunciation: noteData.detail.pronunciation ?? null,
    hasDialogue,
  }
  const promptPronunciation = resolvePromptPronunciation({
    ...pronBase,
    mode: row.mode,
    promptText: content.prompt.text,
    promptLang: content.prompt.lang,
  })
  const answerPronunciation = {
    standard: resolveAnswerPronunciation({
      ...pronBase,
      answerDisplay: content.answer.display,
      answerLang: content.answer.lang,
      register: 'standard',
    }),
    spoken: resolveAnswerPronunciation({
      ...pronBase,
      answerDisplay: content.answer.display,
      answerLang: content.answer.lang,
      register: 'spoken',
    }),
  }
  return {
    id: row.id,
    noteId: row.noteId,
    version: row.version,
    mode: row.mode,
    track: content.track,
    collection: setId === null ? content.collection : null,
    collectionAfterReveal: chapter,
    stage: stageOf({ state: row.state, s90: scheduler.s90(card), successDays: row.successDays, firstRating: row.firstRating }),
    prompt: content.prompt,
    promptPronunciation,
    answer: content.answer,
    answerPronunciation,
    picture: content.picture,
    region: content.region,
    intervals: { 1: next[1].dueAt - now, 2: next[2].dueAt - now, 3: next[3].dueAt - now, 4: next[4].dueAt - now },
  }
}

async function teachCard(conn: repo.Conn, cardId: string, waveIndex: number, waveTotal: number): Promise<TeachCard | null> {
  const content = await repo.cardContent(conn, cardId)
  if (!content) return null
  const { row, noteData } = content
  const hasDialogue = Boolean(noteData.detail.dialogue && noteData.detail.dialogue.length > 0)
  const pronBase = {
    track: content.track,
    kind: content.noteKind,
    lemma: content.lemma,
    spoken: noteData.detail.spoken,
    pronunciation: noteData.detail.pronunciation ?? null,
    hasDialogue,
  }
  return {
    cardId: row.id,
    noteId: row.noteId,
    track: content.track,
    kind: content.noteKind,
    lemma: content.lemma,
    gloss: noteData.gloss,
    spoken: noteData.detail.spoken,
    pronunciation: {
      standard: resolveNotePronunciation({ ...pronBase, register: 'standard' }),
      spoken: resolveNotePronunciation({ ...pronBase, register: 'spoken' }),
    },
    nuance: noteData.detail.nuance,
    examples: noteData.detail.examples.slice(0, 2),
    picture: content.picture,
    region: content.region,
    collection: content.collection,
    waveIndex,
    waveTotal,
  }
}

async function view(conn: LibSQLDatabase, session: repo.SessionRow, now: number): Promise<SessionView> {
  const { scheduler, settings } = await schedulerFor(conn)
  const col = session.collectionId === null ? undefined : await repo.getCollectionSummary(conn, session.collectionId)
  const scopedCollection = col ? { id: col.id, title: col.title, kind: col.kind, track: col.track } : null

  if (session.practiceMode === 'cram') {
    const slice = session.queue.slice(session.position)
    const live = await repo.cramQueueCards(conn, slice)
    let pinned: { id: string } | null = null
    if (session.pinnedCardId) {
      const card = await repo.getCard(conn, session.pinnedCardId)
      if (card && card.deletedAt === null && card.suspendedAt === null && card.noteDeletedAt === null) pinned = { id: card.id }
    }
    const ordered = pinned && live[0]?.id !== pinned.id ? [pinned, ...live] : live
    const currentRef = ordered[0] ?? null
    const upcomingRef = ordered[1] ?? null
    return {
      sessionId: session.id,
      studyDay: session.studyDay,
      practiceMode: 'cram',
      scopedCollection,
      sectionIndex: session.sectionIndex,
      contrast: null,
      teach: null,
      current: currentRef && (await studyCard(conn, scheduler, currentRef.id, now, null)),
      upcoming: upcomingRef && (await studyCard(conn, scheduler, upcomingRef.id, now, null)),
      done: await repo.practiceCountInSession(conn, session.id),
      remaining: ordered.length,
      returning: 0,
      lastAttemptId: (await repo.latestPracticeLog(conn, session.id))?.attemptId ?? null,
      nextDueAt: null,
    }
  }

  const pool = await poolFor(conn, session, now)
  const { current, upcoming, remaining, returning } = progress(pool, now)
  const done = await repo.reviewsInSession(conn, session.id)
  const setId = session.confusionSetId
  const set = setId === null ? undefined : (await repo.confusionSets(conn)).find((s) => s.id === setId)
  let nextDueAt: number | null = null
  if (!current && setId === null && session.collectionId === null) {
    const aside = await repo.setAsideOn(conn, session.studyDay)
    nextDueAt = (await repo.learningCards(conn, undefined, session.studyDay)).find((c) => !aside.has(c.id))?.dueAt ?? null
  }
  let teach: TeachCard | null = null
  if (settings.introduceBeforeTest && setId === null && !pool.pinned && pool.queue.length > 0) {
    const waveData = await repo.sessionWaveMeta(conn, session.id, session.queue)
    const meta = new Map<string, WaveCardMeta>()
    for (const r of waveData.rows) {
      meta.set(r.id, { ...r, firstReviewedInSession: waveData.firstReviewedInSession.has(r.id) })
    }
    const step = nextWaveTeach({
      sessionQueue: session.queue,
      liveIds: new Set(pool.queue.map((c) => c.id)),
      meta,
      sessionStartedAt: session.startedAt,
    })
    if (step) teach = await teachCard(conn, step.cardId, step.waveIndex, step.waveTotal)
  }
  return {
    sessionId: session.id,
    studyDay: session.studyDay,
    practiceMode: 'scheduled',
    scopedCollection,
    sectionIndex: session.sectionIndex,
    contrast: set ? { setId: set.id, title: set.title } : null,
    teach,
    current: current && (await studyCard(conn, scheduler, current.id, now, setId)),
    upcoming: upcoming && (await studyCard(conn, scheduler, upcoming.id, now, setId)),
    done,
    remaining,
    returning,
    lastAttemptId: (await repo.latestSessionLog(conn, session.id))?.attemptId ?? null,
    nextDueAt,
  }
}

type Drill = { setId: string; title: string; chapterIds: string[]; track: Track; ids: string[] | null }

/** Every confusion set, with the drill it would give now. `cards` are the light cards of the whole database. */
async function drills(conn: repo.Conn, cards: readonly QueueCard[], day: StudyDay, now: number, cache?: DayCache): Promise<Drill[]> {
  const members = await repo.setNotes(conn)
  if (members.length === 0) return []
  const graded = new Set((cache?.graded ?? (await repo.gradedOn(conn, day))).map((g) => g.noteId))
  const aside = cache?.aside ?? (await repo.setAsideOn(conn, day))
  const started = await repo.drilledSets(conn)
  const byNote = new Map<string, QueueCard[]>()
  for (const card of cards) {
    const list = byNote.get(card.noteId)
    if (list) list.push(card)
    else byNote.set(card.noteId, [card])
  }
  const bySet = new Map<string, repo.SetNote[]>()
  for (const member of members) {
    const list = bySet.get(member.setId)
    if (list) list.push(member)
    else bySet.set(member.setId, [member])
  }
  const dayEnd = studyDayEnd(day)
  return (await repo.confusionSets(conn)).map((set) => {
    const chapterIds = new Set<string>()
    const drillCards: DrillCard[] = []
    let track: Track = 'fi'
    for (const member of bySet.get(set.id) ?? []) {
      chapterIds.add(member.chapterId)
      for (const card of byNote.get(member.noteId) ?? []) {
        if (aside.has(card.id)) continue
        track = card.track
        drillCards.push({
          id: card.id,
          noteId: card.noteId,
          chapterId: member.chapterId,
          stage: card.stage,
          due: card.state === 2 ? card.dueAt < dayEnd : card.state !== 0 && card.dueAt <= now,
          retrievability: card.retrievability,
        })
      }
    }
    const ids = drillFor({ cards: drillCards, gradedNotes: graded, started: started.has(set.id) })
    return { setId: set.id, title: set.title, chapterIds: [...chapterIds], track, ids }
  })
}

/** Drills that can be started or resumed now, with the chapters each one mixes. Fast path: counts without sorting. */
async function offers(
  conn: repo.Conn,
  cards: readonly QueueCard[],
  day: StudyDay,
  now: number,
  cache?: DayCache,
): Promise<(ContrastOffer & { chapterIds: string[] })[]> {
  const memberRows = await repo.confusionMemberRows(conn)
  if (memberRows.length === 0) return []
  const sets = await repo.confusionSets(conn)
  const colRows = await repo.collectionOrder(conn)
  const colPos = new Map(colRows.map((c) => [c.id, c.position]))
  const multiRows = await repo.multiNoteCollections(conn)
  const multiByNote = new Map<string, string[]>()
  for (const r of multiRows) {
    const list = multiByNote.get(r.noteId)
    if (list) list.push(r.collectionId)
    else multiByNote.set(r.noteId, [r.collectionId])
  }
  const hasNoteMembers = memberRows.some((m) => m.noteId !== null)
  const cardsByCol = new Map<string, QueueCard[]>()
  const cardsByNote = hasNoteMembers ? new Map<string, QueueCard[]>() : null
  for (const card of cards) {
    if (cardsByNote) {
      const nList = cardsByNote.get(card.noteId)
      if (nList) nList.push(card)
      else cardsByNote.set(card.noteId, [card])
    }
    const cols = multiByNote.get(card.noteId)
    if (cols) {
      for (const colId of cols) {
        const list = cardsByCol.get(colId)
        if (list) list.push(card)
        else cardsByCol.set(colId, [card])
      }
    } else if (card.collectionId) {
      const list = cardsByCol.get(card.collectionId)
      if (list) list.push(card)
      else cardsByCol.set(card.collectionId, [card])
    }
  }
  const bySetCols = new Map<string, string[]>()
  const bySetNotes = new Map<string, string[]>()
  for (const m of memberRows) {
    if (m.collectionId !== null) {
      const list = bySetCols.get(m.setId)
      if (list) list.push(m.collectionId)
      else bySetCols.set(m.setId, [m.collectionId])
    }
    if (m.noteId !== null) {
      const list = bySetNotes.get(m.setId)
      if (list) list.push(m.noteId)
      else bySetNotes.set(m.setId, [m.noteId])
    }
  }
  const graded = new Set((cache?.graded ?? (await repo.gradedOn(conn, day))).map((g) => g.noteId))
  const aside = cache?.aside ?? (await repo.setAsideOn(conn, day))
  const started = await repo.drilledSets(conn)
  const cmpCol = (a: string, b: string) => (colPos.get(a) ?? 0) - (colPos.get(b) ?? 0) || (a < b ? -1 : a > b ? 1 : 0)

  const out: (ContrastOffer & { chapterIds: string[] })[] = []
  for (const set of sets) {
    const colIds = (bySetCols.get(set.id) ?? []).sort(cmpCol)
    const noteIds = bySetNotes.get(set.id)
    const entries: { chapterId: string; card: QueueCard }[] = []
    const chapterIds = new Set<string>()
    let track: Track = 'fi'
    for (const colId of colIds) {
      for (const card of cardsByCol.get(colId) ?? []) {
        chapterIds.add(colId)
        if (aside.has(card.id)) continue
        track = card.track
        if (card.stage === 'settled') entries.push({ chapterId: colId, card })
      }
    }
    if (noteIds && cardsByNote) {
      const noteEntries: { chapterId: string; pos: number; card: QueueCard }[] = []
      for (const noteId of noteIds) {
        const nCards = cardsByNote.get(noteId)
        if (!nCards || nCards.length === 0) continue
        const cols = multiByNote.get(noteId) ?? (nCards[0]?.collectionId ? [nCards[0].collectionId] : [])
        for (const colId of cols) {
          chapterIds.add(colId)
          for (const card of nCards) {
            if (aside.has(card.id)) continue
            track = card.track
            if (card.stage === 'settled') noteEntries.push({ chapterId: colId, pos: colPos.get(colId) ?? 0, card })
          }
        }
      }
      if (noteEntries.length > 0) {
        noteEntries.sort((a, b) => a.pos - b.pos || (a.chapterId < b.chapterId ? -1 : a.chapterId > b.chapterId ? 1 : 0))
        for (const e of noteEntries) entries.push({ chapterId: e.chapterId, card: e.card })
        entries.sort((a, b) => cmpCol(a.chapterId, b.chapterId))
      }
    }
    const open = cache ? cache.openSessions.get(set.id) : await repo.openSessionOn(conn, day, set.id)
    const left = open ? progress(await poolFor(conn, open, now, cache), now) : null
    const size =
      left?.current
        ? left.remaining
        : drillCountFor({
            cards: entries.map((e) => ({ id: e.card.id, noteId: e.card.noteId, chapterId: e.chapterId, stage: e.card.stage })),
            gradedNotes: graded,
            started: started.has(set.id),
          })
    if (size) out.push({ setId: set.id, title: set.title, track, cards: size, chapterIds: [...chapterIds] })
  }
  return out
}

/** For the statistics: which confusion sets can be practised now, and which chapters each one mixes. */
export async function availableContrasts(conn: repo.Conn, now: number): Promise<(ContrastOffer & { chapterIds: string[] })[]> {
  const { scheduler } = await schedulerFor(conn)
  const cards = (await repo.lightCards(conn)).map((c) => toQueueCard(c, scheduler, now))
  return offers(conn, cards, studyDayOf(now), now)
}

const isStale = (s: repo.SessionRow, now: number): boolean => s.studyDay !== studyDayOf(now) && now - s.lastActiveAt > IDLE_MS
const noSession = () => fail('not_found', 'That session does not exist.')
const closedSession = () => fail('session_closed', 'That session has ended. Start a new one.')
const changedCard = () => fail('stale_card', 'This card has changed since it was shown. It has been reloaded.')
const guard = <T>(work: () => Promise<Result<T>>): Promise<Result<T>> => guardFor('study service', work)

/**
 * What a review started now would hold. Today and `startSession` both go by this, so that they agree:
 * today's open session if it still has a card to show, else a new queue.
 */
async function reviewNow(conn: repo.Conn, cards: readonly QueueCard[], day: StudyDay, settings: Settings, now: number, cache?: DayCache) {
  const open = cache ? cache.openSessions.get(null) : await repo.openSessionOn(conn, day)
  if (open) {
    const pool = await poolFor(conn, open, now, cache)
    if (progress(pool, now).current) {
      const epochId = cache?.epochId ?? (await repo.activeEpochId(conn))
      const aside = cache?.aside ?? (await repo.setAsideOn(conn, day))
      const gradedToday = cache?.graded ?? (await repo.gradedOn(conn, day, epochId))
      const graded = gradedNotes(gradedToday)
      const done = new Set(gradedToday.map((g) => g.cardId))
      const since = studyDayOf(now - USUAL_LOAD_DAYS * DAY_MS)
      const usualDailyLoad = await repo.usualDailyLoad(conn, since, day, epochId)
      const dayStart = studyDayStart(day)
      const dayEnd = studyDayEnd(day)
      const bestDueByNote = new Map<string, QueueCard>()
      for (const c of cards) {
        if (c.state === 0 || aside.has(c.id) || isSnoozed(c, day)) continue
        const cardDue = c.state === 2 ? c.dueAt < dayEnd : c.dueAt <= now
        if (!cardDue || (c.state === 2 && done.has(c.id)) || isBuried(c, graded)) continue
        const prev = bestDueByNote.get(c.noteId)
        if (
          !prev ||
          c.retrievability < prev.retrievability ||
          (c.retrievability === prev.retrievability && (c.dueAt < prev.dueAt || (c.dueAt === prev.dueAt && c.id < prev.id)))
        ) {
          bestDueByNote.set(c.noteId, c)
        }
      }
      let overdue = 0
      for (const c of bestDueByNote.values()) if (c.dueAt < dayStart) overdue++
      const newHeldBack = overdue > BACKLOG_DAYS * Math.max(usualDailyLoad, MIN_USUAL_LOAD)
      return { queue: { ids: [], due: { fi: 0, en: 0 }, fresh: { fi: 0, en: 0 }, newHeldBack }, open, resume: open, pool }
    }
  }
  const queue = await queueFor(conn, cards, day, settings, now, cache)
  const pool = await poolFor(conn, { studyDay: day, queue: queue.ids, pinnedCardId: null }, now, cache)
  return { queue, open, resume: undefined, pool }
}

/** What is waiting today. Reads only. */
export function getToday(db: Db, _input: unknown, now: number): Promise<Result<TodayView>> {
  return guard(async () => {
    const conn = db.orm
    const day = studyDayOf(now)
    const { scheduler, settings } = await schedulerFor(conn)
    const epochId = await repo.activeEpochId(conn)
    const light = await repo.lightCards(conn)
    const graded = await repo.gradedOn(conn, day, epochId)
    const aside = await repo.setAsideOn(conn, day)
    const openSessions = await repo.openSessionsOn(conn, day)
    const cache: DayCache = { epochId, graded, aside, openSessions }
    const dayEnd = studyDayEnd(day)
    const cards = light.map((c) => toQueueCard(c, scheduler, now, dayEnd))
    const { queue, resume, pool } = await reviewNow(conn, cards, day, settings, now, cache)

    // What the review would start with: one card for each note in the session's pool.
    const byId = new Map(cards.map((c) => [c.id, c]))
    const due = { fi: 0, en: 0 }
    const fresh = { fi: 0, en: 0 }
    const counted = new Set<string>()
    for (const { id, noteId } of [...(pool.pinned ? [pool.pinned] : []), ...pool.queue, ...pool.learning]) {
      const card = byId.get(id)
      if (!card || counted.has(noteId)) continue
      counted.add(noteId)
      const count = card.state === 0 ? fresh : due
      count[card.track]++
    }

    const chapters = new Map<string, TodayView['acquiring'][number] & { position: number; active: boolean }>()
    light.forEach((c, i) => {
      const stage = cards[i]?.stage
      if (!c.collectionId) return
      let chapter = chapters.get(c.collectionId)
      if (!chapter) {
        chapter = { collectionId: c.collectionId, title: c.collectionTitle, settled: 0, total: 0, position: c.collectionPosition, active: false }
        chapters.set(c.collectionId, chapter)
      }
      chapter.total++
      if (stage === 'settled') chapter.settled++
      if (stage === 'acquisition') chapter.active = true
    })

    let nextDueAt: number | null = null
    if (counted.size === 0 && cards.length > 0) {
      const gradedMap = gradedNotes(graded)
      const tomorrow = studyDayEnd(day)
      nextDueAt = cards.reduce((soonest, c) => {
        // Anything already open to study but not queued is held until tomorrow (or its bury return day).
        const buryAt = c.buriedUntilDay && c.buriedUntilDay > day ? studyDayEnd(addStudyDays(c.buriedUntilDay, -1)) : 0
        const from = Math.max(c.state === 0 ? tomorrow : availableAt(c), buryAt)
        const at = isBuried(c, gradedMap) || aside.has(c.id) ? Math.max(from, tomorrow) : isDue(c, now, day) ? Math.max(tomorrow, buryAt) : from
        return Math.min(soonest, at)
      }, Number.MAX_SAFE_INTEGER)
    }

    return ok({
      studyDay: day,
      due,
      fresh,
      estimatedMinutes: estimateMinutes(counted.size, await repo.recentDurations(conn, epochId)),
      openSessionId: resume?.id ?? null,
      acquiring: [...chapters.values()]
        .filter((c) => c.active)
        .sort((a, b) => a.position - b.position)
        .map(({ collectionId, title, settled, total }) => ({ collectionId, title, settled, total })),
      nextDueAt,
      newHeldBack: queue.newHeldBack,
      contrast: (await offers(conn, cards, day, now, cache)).map(({ setId, title, track, cards: size }) => ({ setId, title, track, cards: size })),
      leeches: await repo.leechCount(conn),
      contentSyncWarning: db.contentSyncWarning,
    })
  })
}

/** Resumes today's open session if it has something left, else builds a new queue. */
export function startSession(db: Db, _input: unknown, now: number): Promise<Result<SessionView>> {
  return guard(async () => {
    const session = await db.write(now, async () => {
      const conn = db.orm
      const day = studyDayOf(now)
      const { scheduler, settings } = await schedulerFor(conn)
      const cards = (await repo.lightCards(conn, { now, day })).map((c) => toQueueCard(c, scheduler, now))
      const { queue, open, resume } = await reviewNow(conn, cards, day, settings, now)
      if (resume) {
        await repo.updateSession(conn, resume.id, { lastActiveAt: now })
        return resume
      }
      // A finished session stays, so that its last grade can still be undone.
      if (open && queue.ids.length === 0) return open
      return conn.transaction((tx) => repo.replaceSession(tx, day, queue.ids, now, null, now - IDLE_MS))
    })
    return ok(await view(db.orm, session, now))
  })
}

/** Resumes today's open drill of the set if it has a card left, else makes one (REQ-005). */
export function startContrast(db: Db, input: { setId: string }, now: number): Promise<Result<SessionView>> {
  return guard(async () => {
    const parsed = ContrastInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { setId } = parsed.data
    const outcome = await db.write(now, async () => {
      const conn = db.orm
      const day = studyDayOf(now)
      const open = await repo.openSessionOn(conn, day, setId)
      if (open && progress(await poolFor(conn, open, now), now).current) {
        await repo.updateSession(conn, open.id, { lastActiveAt: now })
        return ok(open)
      }
      const { scheduler } = await schedulerFor(conn)
      const cards = (await repo.lightCards(conn)).map((c) => toQueueCard(c, scheduler, now))
      const drill = (await drills(conn, cards, day, now)).find((d) => d.setId === setId)
      if (!drill) return fail('not_found', 'That contrast drill does not exist.')
      const ids = drill.ids
      // A finished drill stays, so that its last grade can still be undone.
      if (!ids) return open ? ok(open) : fail('invalid', 'There are not enough settled cards for this drill now.')
      return ok(await conn.transaction((tx) => repo.replaceSession(tx, day, ids, now, setId, now - IDLE_MS)))
    })
    return outcome.ok ? ok(await view(db.orm, outcome.data, now)) : outcome
  })
}

const DEFAULT_SCOPED_NEW: Record<Track, number> = { fi: 10, en: 5 }
const CRAM_AGAIN_OFFSET = 3

/**
 * Starts or resumes a single-chapter or single-pack session (R8.2.2 Lane A scheduled, R8.2.3 Lane B cram).
 * - Lane A (`scheduled`): auto-starts the collection if unstarted, builds a scoped queue with up to `maxNew`
 *   new cards (independent of Today's already-spent global new cap), and grades normally through FSRS-7.
 * - Lane B (`cram`): writes strictly to `practice_logs`, never touching FSRS state or `review_logs`.
 */
export function startScopedSession(db: Db, input: ScopedStudyInput, now: number): Promise<Result<SessionView>> {
  return guard(async () => {
    const parsed = ScopedStudyInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { collectionId, practiceMode, preset = 'all', sectionIndex = null, maxNew: requestedNew, noteId = null } = parsed.data

    const outcome = await db.write(now, async () => {
      const conn = db.orm
      const col = await repo.getCollectionSummary(conn, collectionId)
      if (!col) return fail('not_found', 'That chapter or pack does not exist.')
      const day = studyDayOf(now)
      const { scheduler, settings } = await schedulerFor(conn)

      if (practiceMode === 'scheduled') {
        const open = await repo.openScopedSessionOn(conn, day, collectionId, 'scheduled', null)
        if (open && progress(await poolFor(conn, open, now), now).current) {
          await repo.updateSession(conn, open.id, { lastActiveAt: now })
          return ok(open)
        }
        const maxNew = requestedNew ?? DEFAULT_SCOPED_NEW[col.track]
        const scoped = await repo.scopedLightCards(conn, collectionId)
        const gradedToday = await repo.gradedOn(conn, day)
        const aside = await repo.setAsideOn(conn, day)
        const queueCards = scoped.filter((c) => !aside.has(c.id)).map((c) => toQueueCard(c, scheduler, now))
        const queue = buildScopedQueue({
          cards: queueCards,
          gradedToday,
          maxNew,
          now,
          studyDay: day,
          a1NewBlockSize: settings.a1NewBlockSize,
          introduceBeforeTest: settings.introduceBeforeTest,
        })
        if (open && queue.ids.length === 0) return ok(open)
        return ok(
          await conn.transaction(async (tx) => {
            if (col.startedAt === null) await repo.markCollectionStarted(tx, collectionId, now)
            return repo.replaceSession(tx, day, queue.ids, now, null, now - IDLE_MS, {
              collectionId,
              practiceMode: 'scheduled',
              sectionIndex: null,
              maxNew,
            })
          }),
        )
      }

      // Lane B: Focused Cram / Preview Drill.
      let itemKeys: string[] | undefined
      if (sectionIndex !== null) {
        if (!col.body) return fail('not_found', 'That section does not exist.')
        const parsedBody = ChapterBody.safeParse(JSON.parse(col.body))
        const section = parsedBody.success ? parsedBody.data.sections[sectionIndex - 1] : undefined
        if (!section) return fail('not_found', 'That section does not exist.')
        itemKeys = section.items ?? []
      }
      const rawScoped = await repo.scopedLightCards(conn, collectionId, itemKeys)
      const scoped = noteId ? rawScoped.filter((c) => c.noteId === noteId) : rawScoped
      const lapsed = preset === 'recent_lapses' ? await repo.recentLapseCardIds(conn, collectionId, now - RULE_WINDOW_MS) : new Set<string>()
      const cramCards = scoped.map((c) => ({
        id: c.id,
        noteId: c.noteId,
        state: c.state,
        s90: c.state === 0 ? 0 : scheduler.s90({ ...c, scheduleStatus: '', reps: 0, lapses: 0, scheduledDays: 0, learningStep: 0 }),
        tier: c.tier,
        notePosition: c.notePosition,
        place: c.place,
        recentLapse: lapsed.has(c.id),
      }))
      const ids = buildCramQueue({ cards: cramCards, preset })
      return ok(
        await conn.transaction((tx) =>
          repo.replaceSession(tx, day, ids, now, null, now - IDLE_MS, {
            collectionId,
            practiceMode: 'cram',
            sectionIndex,
            maxNew: null,
          }),
        ),
      )
    })
    return outcome.ok ? ok(await view(db.orm, outcome.data, now)) : outcome
  })
}

/** Marks a note as introduced without touching review_logs or FSRS state (R8.2b.3). */
export function markIntroduced(db: Db, input: MarkIntroducedInput, now: number): Promise<Result<SessionView>> {
  return guard(async () => {
    const parsed = MarkIntroducedInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { sessionId, cardId, testNow } = parsed.data
    const outcome = await db.write(now, () =>
      db.orm.transaction(async (tx) => {
        const session = await repo.getSessionRow(tx, sessionId)
        if (!session) return noSession()
        if (session.endedAt !== null || isStale(session, now)) return closedSession()
        const card = await repo.getCard(tx, cardId)
        if (!card || card.deletedAt !== null || card.noteDeletedAt !== null) return fail('not_found', 'That card is no longer there.')
        await repo.markNoteIntroduced(tx, card.noteId, now)
        const change = { lastActiveAt: now, ...(testNow ? { pinnedCardId: card.id } : {}) }
        await repo.updateSession(tx, session.id, change)
        return ok({ ...session, ...change })
      }),
    )
    return outcome.ok ? ok(await view(db.orm, outcome.data, now)) : outcome
  })
}

/** Buries an active card (and optionally its note siblings) for N study days without altering FSRS or logs (R8.2.4). */
export function buryCard(db: Db, input: BuryInput, now: number): Promise<Result<BuryResult>> {
  return guard(async () => {
    const parsed = BuryInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { cardId, days, siblings } = parsed.data
    const untilDay = addStudyDays(studyDayOf(now), days)
    return db.write(now, () =>
      db.orm.transaction(async (tx) => {
        const card = await repo.getCard(tx, cardId)
        if (!card || card.deletedAt !== null || card.noteDeletedAt !== null) return fail('not_found', 'That card is no longer there.')
        const buriedCount = await repo.buryCards(tx, card, untilDay, siblings)
        return ok({ cardId, buriedUntilDay: untilDay, buriedCount })
      }),
    )
  })
}

/**
 * For a listening card that cannot be played: the best other card of its note takes its place, and
 * otherwise it leaves without a grade. Either way it waits for another study day.
 */
export function swapCard(db: Db, input: { sessionId: string; cardId: string }, now: number): Promise<Result<SessionView>> {
  return guard(async () => {
    const parsed = SwapInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { sessionId, cardId } = parsed.data
    const outcome = await db.write(now, () =>
      db.orm.transaction(async (tx) => {
        const session = await repo.getSessionRow(tx, sessionId)
        if (!session) return noSession()
        if (session.endedAt !== null || isStale(session, now)) return closedSession()
        // A drill just leaves the card out. It says nothing about the day's session.
        if (session.practiceMode === 'cram') {
          const queue = session.queue.filter((id, i) => i < session.position || id !== cardId)
          if (queue.length === session.queue.length && session.pinnedCardId !== cardId) return ok(session)
          const change = { queue, pinnedCardId: session.pinnedCardId === cardId ? null : session.pinnedCardId, lastActiveAt: now }
          await repo.updateSession(tx, session.id, change)
          return ok({ ...session, ...change })
        }
        const aside = await repo.setAsideOn(tx, session.studyDay)
        if (aside.has(cardId)) return ok(session)
        const card = await repo.getCard(tx, cardId)
        const pool = await poolFor(tx, session, now)
        const held = [...pool.queue, ...pool.learning, ...(pool.pinned ? [pool.pinned] : [])].some((c) => c.id === cardId)
        if (!card || !held) return fail('not_found', 'That card is not in this session.')

        const graded = gradedNotes(await repo.gradedOn(tx, session.studyDay))
        const { scheduler } = await schedulerFor(tx)
        const others = graded.has(card.noteId) ? [] : await repo.noteCards(tx, card.noteId)
        const best = others
          .filter((c) => c.id !== cardId && c.mode !== 'listen' && STUDY_MODES.includes(c.mode) && c.suspendedAt === null && !aside.has(c.id))
          .filter((c) => {
            if (session.confusionSetId !== null)
              return stageOf({ ...c, s90: scheduler.s90(repo.toCard(c)) }) === 'settled'
            // A new card only takes the place of a new one, so that the daily limit holds.
            return c.state === 0 ? card.state === 0 : isDue(c, now, session.studyDay)
          })
          .map((c) => ({ card: c, recall: scheduler.retrievability(repo.toCard(c), now) }))
          .sort((a, b) => Number(a.card.state === 0) - Number(b.card.state === 0) || a.recall - b.recall || a.card.place - b.card.place)[0]?.card

        const queue = session.queue.flatMap((id) => (id !== cardId ? [id] : best ? [best.id] : []))
        if (best && !queue.includes(best.id)) queue.unshift(best.id)
        queue.push(`${repo.SET_ASIDE}${cardId}`)
        const pinnedCardId = session.pinnedCardId === cardId ? (best?.id ?? null) : session.pinnedCardId
        const change = { queue, pinnedCardId, lastActiveAt: now }
        await repo.updateSession(tx, session.id, change)
        return ok({ ...session, ...change })
      }),
    )
    return outcome.ok ? ok(await view(db.orm, outcome.data, now)) : outcome
  })
}

/**
 * After Again: a gap in the rule is only recorded. A slip on a typed answer takes the Again back and
 * saves a Hard marked as a slip in its place, in one transaction (REQ-007). Sending it again changes nothing.
 */
export function chooseCause(db: Db, input: CauseInput, now: number): Promise<Result<CauseResult>> {
  return guard(async () => {
    const parsed = CauseInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { sessionId, attemptId, cause, replacementId } = parsed.data
    const outcome = await db.write(now, () =>
      db.orm.transaction(async (tx) => {
        const session = await repo.getSessionRow(tx, sessionId)
        if (!session) return noSession()
        const log = await repo.logByAttempt(tx, attemptId)
        if (!log || log.sessionId !== session.id) return fail('not_found', 'That grade is not part of this session.')
        if (log.rating !== 1) return fail('invalid', 'Only an Again has a cause to choose.')
        const replaced = await repo.logByAttempt(tx, replacementId)
        if (replaced) {
          if (cause !== 'slip' || !replaced.slip || replaced.cardId !== log.cardId || replaced.sessionId !== session.id) return badInput()
          return ok({ session, attemptId: replacementId, cardId: log.cardId })
        }
        const card = await repo.getCard(tx, log.cardId)
        if (!card) return fail('not_found', 'That card is no longer there.')
        const typed = log.answerText !== null && takesTypedAnswer({ mode: card.mode, options: readJson(CardPrompt, card.prompt).options })
        if (cause === 'gap' || !typed) {
          if (log.rolledBackAt !== null && !(await repo.remediationFor(tx, log.id))) return changedCard()
          await repo.saveRemediation(tx, log.id, { cause })
          return ok({ session, attemptId, cardId: log.cardId })
        }
        if (session.endedAt !== null || isStale(session, now)) return closedSession()
        if (card.deletedAt !== null || card.suspendedAt !== null || card.noteDeletedAt !== null)
          return fail('not_found', 'That card is no longer there.')
        if ((await repo.latestSessionLog(tx, session.id))?.id !== log.id || (await repo.newestCardLog(tx, log.cardId)) !== log.id)
          return changedCard()
        const { scheduler, settings, weightsId } = await schedulerFor(tx)
        await repo.undoReview(tx, scheduler, card, log, weightsId, now)
        const restored = await repo.getCard(tx, log.cardId)
        if (!restored) throw new Error('Card disappeared during a slip.')
        await repo.saveReview(tx, scheduler, {
          card: restored,
          grade: 2,
          slip: true,
          sessionId: session.id,
          attemptId: replacementId,
          studyDay: log.studyDay,
          durationMs: log.durationMs,
          answerText: log.answerText,
          weightsId,
          settings: { desiredRetention: settings.desiredRetention, maximumIntervalDays: settings.maximumIntervalDays },
          // The answer was given when the Again was saved, not when the user called it a slip.
          now: log.reviewedAt,
        })
        const hard = await repo.logByAttempt(tx, replacementId)
        if (!hard) throw new Error('The replacing grade was not saved.')
        await repo.saveRemediation(tx, hard.id, { cause })
        const change = { lastActiveAt: now, pinnedCardId: null }
        await repo.updateSession(tx, session.id, change)
        return ok({ session: { ...session, ...change }, attemptId: replacementId, cardId: log.cardId })
      }),
    )
    if (!outcome.ok) return outcome
    return ok({
      attemptId: outcome.data.attemptId,
      session: await view(db.orm, outcome.data.session, now),
      // The cause is saved by now. Help that cannot be read is left out, and never looks like a failed save.
      help: cause === 'gap' ? await ruleHelp(db.orm, outcome.data.cardId, now).catch(noHelp) : null,
    })
  })
}

/** Misses are counted this far back, a drill is offered from so many cards, and holds so many sentences. */
const RULE_WINDOW_MS = 14 * DAY_MS
const DRILL_FROM = 3
const DRILL_LENGTH = 5
/** A card that comes up within this time is left for its own review. */
const REST_MS = 7 * DAY_MS

const noHelp = (error: unknown): null => {
  console.error('rule help:', error instanceof Error ? error.name : 'unknown error')
  return null
}

/** What helps with the rule of a missed card (R7.3.4): its section, a new sentence, and sometimes a drill. Reads only. */
async function ruleHelp(conn: repo.Conn, cardId: string, now: number): Promise<RuleHelp | null> {
  const card = await repo.getCard(conn, cardId)
  const chapter = card && (await repo.chapterOfNote(conn, card.noteId))
  if (!chapter) return null
  const { sections } = readJson(ChapterBody, chapter.body)
  const at = sections.findIndex((s) => s.items?.includes(chapter.item))
  const section = sections[at]
  if (!section) return null
  const items = section.items ?? []
  const misses = await repo.ruleMisses(conn, items, now - RULE_WINDOW_MS)
  const resting = await repo.restingCards(conn, items.filter((key) => key !== chapter.item), now + REST_MS, DRILL_LENGTH)
  // The sentences kept for this come first, and what may be known from the page comes after them.
  const order = ['more', 'build', 'try']
  const written = [...(section.exercises ?? [])].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
  // Another one each time, so that a second mistake does not bring the same sentence.
  const first = written.length > 0 ? Math.max(0, misses.length - 1) % written.length : 0
  const pool: Practice[] = [...written.slice(first), ...written.slice(0, first)].map((exercise) => ({ exercise, cardId: null }))
  for (const c of resting) pool.push({ cardId: c.id, exercise: { kind: 'more', slug: c.id, prompt: readJson(CardPrompt, c.prompt), answer: readJson(CardAnswer, c.answer) } })
  const [next = null, ...rest] = pool
  const often = new Set(misses.map((m) => m.cardId)).size >= DRILL_FROM
  return { chapterId: chapter.id, section: at + 1, heading: section.heading, next, drill: often ? rest.slice(0, DRILL_LENGTH) : [] }
}

/** Checks a corrected answer. Null where there is no way to tell. */
export type RetryCheck = (answer: CardAnswer, typed: string) => AnswerCheck | null | Promise<AnswerCheck | null>

/** Records the corrected answer or the skip, once for each attempt. Never touches the schedule (REQ-007). */
export function finishRemediation(db: Db, input: RetryInput, now: number, check: RetryCheck): Promise<Result<RetryResult>> {
  return guard(async () => {
    const parsed = RetryInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { attemptId, retryText } = parsed.data
    const log = await repo.logByAttempt(db.orm, attemptId)
    if (!log || !(log.rating === 1 || log.slip)) return fail('not_found', 'There is no miss to finish here.')
    const card = await repo.getCard(db.orm, log.cardId)
    if (!card) return fail('not_found', 'That card is no longer there.')
    const answer = readJson(CardAnswer, card.answer)
    // Cards the user grades by comparing have no right or wrong for the app to find.
    const checked = async (text: string | null) => (text === null || card.mode === 'flip' || card.mode === 'upgrade' ? null : check(answer, text))
    const verdict = await checked(retryText)
    const miss = await checked(log.answerText)
    const retryOk = verdict === null ? null : verdict.verdict === 'match'

    const first = await db.write(now, () =>
      db.orm.transaction(async (tx) => {
        const row = await repo.remediationFor(tx, log.id)
        if (row && (row.skipped || row.retryText !== null)) return ok(row)
        const current = await repo.logByAttempt(tx, attemptId)
        if (current?.rolledBackAt !== null) return changedCard()
        await repo.saveRemediation(tx, log.id, {
          errorKind: miss?.comparison?.kind ?? null,
          retryText,
          retryOk,
          skipped: retryText === null,
        })
        return ok(null)
      }),
    )
    if (!first.ok) return first
    if (first.data === null) return ok({ ok: retryOk, reason: verdict?.reason ?? null })
    return ok({ ok: first.data.retryOk, reason: (await checked(first.data.retryText))?.reason ?? null })
  })
}

export function getSession(db: Db, input: { sessionId: string }, now: number): Promise<Result<SessionView>> {
  return guard(async () => {
    const parsed = SessionInput.safeParse(input)
    if (!parsed.success) return badInput()
    const session = await repo.getSessionRow(db.orm, parsed.data.sessionId)
    if (!session) return noSession()
    if (session.endedAt !== null) return closedSession()
    if (isStale(session, now)) {
      await db.write(now, () => repo.updateSession(db.orm, session.id, { endedAt: now }))
      return closedSession()
    }
    return ok(await view(db.orm, session, now))
  })
}

/**
 * Saves one grade and its log row in one transaction. The attempt id is checked first, so sending the
 * same attempt again changes nothing and succeeds.
 */
export function gradeCard(db: Db, input: GradeInput, now: number): Promise<Result<SessionView>> {
  return guard(async () => {
    const parsed = GradeInput.safeParse(input)
    if (!parsed.success) return badInput()
    const data = parsed.data
    const outcome = await db.write(now, () =>
      db.orm.transaction(async (tx) => {
        const earlier = await repo.logByAttempt(tx, data.attemptId)
        if (earlier) {
          const session = earlier.sessionId === null ? undefined : await repo.getSessionRow(tx, earlier.sessionId)
          return session ? ok(session) : noSession()
        }
        const earlierPractice = await repo.practiceLogByAttempt(tx, data.attemptId)
        if (earlierPractice) {
          const session = earlierPractice.sessionId === null ? undefined : await repo.getSessionRow(tx, earlierPractice.sessionId)
          return session ? ok(session) : noSession()
        }
        const session = await repo.getSessionRow(tx, data.sessionId)
        if (!session) return noSession()
        if (session.endedAt !== null || isStale(session, now)) return closedSession()
        const card = await repo.getCard(tx, data.cardId)
        if (!card || card.deletedAt !== null || card.suspendedAt !== null || card.noteDeletedAt !== null)
          return fail('not_found', 'That card is no longer there.')
        if (card.version !== data.version) return changedCard()

        // Lane B (R8.2.3): Cram writes strictly to practice_logs, leaving cards FSRS columns and review_logs untouched.
        if (session.practiceMode === 'cram') {
          await repo.savePracticeLog(tx, {
            cardId: card.id,
            sessionId: session.id,
            attemptId: data.attemptId,
            collectionId: session.collectionId,
            reason: session.sectionIndex !== null ? 'rule' : 'cram',
            rating: data.grade,
            reviewedAt: now,
            studyDay: session.studyDay,
            durationMs: data.durationMs,
            answerText: data.answerText,
          })
          // Cards suspended or deleted since the drill began are passed over, so the place is counted from the card itself.
          const at = session.queue.indexOf(card.id, session.position)
          const nextPosition = at === -1 ? session.position : at + 1
          let nextQueue = session.queue
          if (data.grade === 1) {
            nextQueue = [...session.queue]
            const insertAt = Math.min(nextQueue.length, nextPosition + CRAM_AGAIN_OFFSET)
            nextQueue.splice(insertAt, 0, card.id)
          }
          const change = {
            position: nextPosition,
            lastActiveAt: now,
            pinnedCardId: null,
            ...(nextQueue === session.queue ? {} : { queue: nextQueue }),
          }
          await repo.updateSession(tx, session.id, change)
          return ok({ ...session, ...change })
        }

        // One card per note per study day (REQ-004).
        if (isBuried(card, gradedNotes(await repo.gradedOn(tx, session.studyDay)))) return changedCard()
        const { scheduler, settings, weightsId } = await schedulerFor(tx)
        await repo.saveReview(tx, scheduler, {
          card,
          grade: data.grade,
          slip: false,
          sessionId: session.id,
          attemptId: data.attemptId,
          studyDay: session.studyDay,
          durationMs: data.durationMs,
          answerText: data.answerText,
          weightsId,
          settings: { desiredRetention: settings.desiredRetention, maximumIntervalDays: settings.maximumIntervalDays },
          now,
        })
        const change = { position: session.position + 1, lastActiveAt: now, pinnedCardId: null }
        await repo.updateSession(tx, session.id, change)
        return ok({ ...session, ...change })
      }),
    )
    return outcome.ok ? ok(await view(db.orm, outcome.data, now)) : outcome
  })
}

/**
 * Takes back the session's newest grade, named by its attempt, and shows that card again (REQ-002).
 * Sending the same request again changes nothing.
 */
export function undoGrade(db: Db, input: UndoInput, now: number): Promise<Result<SessionView>> {
  return guard(async () => {
    const parsed = UndoInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { sessionId, attemptId } = parsed.data
    const outcome = await db.write(now, () =>
      db.orm.transaction(async (tx) => {
        const session = await repo.getSessionRow(tx, sessionId)
        if (!session) return noSession()

        // Lane B (R8.2.3): Cram undo marks practice_logs.rolled_back_at only and restores the ephemeral queue.
        if (session.practiceMode === 'cram') {
          const log = await repo.practiceLogByAttempt(tx, attemptId)
          if (!log || log.sessionId !== session.id) return fail('not_found', 'That grade is not part of this session.')
          if (log.rolledBackAt !== null) return ok(session)
          if (session.endedAt !== null || isStale(session, now)) return closedSession()
          if ((await repo.latestPracticeLog(tx, session.id))?.id !== log.id) return changedCard()
          await repo.undoPracticeLog(tx, log.id, now)
          let nextQueue = session.queue
          if (log.rating === 1) {
            const expectedIdx = Math.min(session.queue.length - 1, session.position + CRAM_AGAIN_OFFSET)
            const removeIdx =
              session.queue[expectedIdx] === log.cardId
                ? expectedIdx
                : session.queue.findIndex((id, idx) => idx >= session.position && id === log.cardId)
            if (removeIdx >= 0) {
              nextQueue = [...session.queue]
              nextQueue.splice(removeIdx, 1)
            }
          }
          const change = {
            position: Math.max(0, session.position - 1),
            lastActiveAt: now,
            pinnedCardId: log.cardId,
            ...(nextQueue === session.queue ? {} : { queue: nextQueue }),
          }
          await repo.updateSession(tx, session.id, change)
          return ok({ ...session, ...change })
        }

        const log = await repo.logByAttempt(tx, attemptId)
        if (!log || log.sessionId !== session.id) return fail('not_found', 'That grade is not part of this session.')
        if (log.rolledBackAt !== null) return ok(session)
        if (session.endedAt !== null || isStale(session, now)) return closedSession()
        if ((await repo.latestSessionLog(tx, session.id))?.id !== log.id) return changedCard()
        const card = await repo.getCard(tx, log.cardId)
        if (!card || (await repo.newestCardLog(tx, log.cardId)) !== log.id) return changedCard()
        const { scheduler, weightsId } = await schedulerFor(tx)
        await repo.undoReview(tx, scheduler, card, log, weightsId, now)
        const change = { position: Math.max(0, session.position - 1), lastActiveAt: now, pinnedCardId: card.id }
        await repo.updateSession(tx, session.id, change)
        return ok({ ...session, ...change })
      }),
    )
    return outcome.ok ? ok(await view(db.orm, outcome.data, now)) : outcome
  })
}

/** A card as it is now, for a panel that was left and comes back. Reads only. */
export function getCard(db: Db, input: { cardId: string }, now: number): Promise<Result<StudyCard>> {
  return guard(async () => {
    const parsed = CardInput.safeParse(input)
    if (!parsed.success) return badInput()
    const card = await repo.getCard(db.orm, parsed.data.cardId)
    if (!card || card.deletedAt !== null || card.noteDeletedAt !== null || card.suspendedAt !== null) return fail('not_found', 'That card is no longer there.')
    const { scheduler } = await schedulerFor(db.orm)
    return ok(await studyCard(db.orm, scheduler, card.id, now))
  })
}

/** Replaces a card's prompt and answer. Its schedule is not touched. */
export function editCard(db: Db, input: EditCardInput, now: number): Promise<Result<StudyCard>> {
  return guard(async () => {
    const parsed = EditCardInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { cardId, version, prompt, answer } = parsed.data
    const outcome = await db.write(now, () =>
      db.orm.transaction(async (tx) => {
        const card = await repo.getCard(tx, cardId)
        if (!card || card.deletedAt !== null || card.noteDeletedAt !== null) return fail('not_found', 'That card is no longer there.')
        if (card.version !== version) return changedCard()
        await repo.updateCardContent(tx, card, prompt, answer, now)
        return ok(null)
      }),
    )
    if (!outcome.ok) return outcome
    const { scheduler } = await schedulerFor(db.orm)
    return ok(await studyCard(db.orm, scheduler, cardId, now))
  })
}

export function endSession(db: Db, input: { sessionId: string }, now: number): Promise<Result<null>> {
  return guard(async () => {
    const parsed = SessionInput.safeParse(input)
    if (!parsed.success) return badInput()
    return db.write(now, async () => {
      const session = await repo.getSessionRow(db.orm, parsed.data.sessionId)
      if (!session) return noSession()
      if (session.endedAt === null) await repo.updateSession(db.orm, session.id, { endedAt: now })
      return ok(null)
    })
  })
}

/** Takes `input` and `now` only to have the same shape as the others. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function getSettings(db: Db, _input: unknown, _now: number): Promise<Result<Settings>> {
  return guard(async () => ok(await repo.readSettings(db.orm)))
}

export function saveSettings(db: Db, input: z.input<typeof Settings>, now: number): Promise<Result<Settings>> {
  return guard(async () => {
    const parsed = Settings.safeParse(input)
    if (!parsed.success) return badInput()
    await db.write(now, () => repo.writeSettings(db.orm, parsed.data))
    return ok(parsed.data)
  })
}

/** `*form*` marks are for the eye. */
const unmarked = (text: string) => splitForms(text).map((part) => part.text).join('').trim()

/**
 * What a card says in the audio drill, or null where it makes no sense without looking. "Which word is it?" and a
 * choice between options are such cards: their meaning is asked instead, if the note has one.
 */
function listenPair({ row, prompt, answer, noteData, noteKind, lemma, track }: repo.CardContent): Pick<AudioDrillItem, 'promptText' | 'promptLang' | 'answerText' | 'answerLang'> | null {
  const gloss = unmarked(prompt.gloss ?? noteData.gloss ?? '')
  const said = unmarked(answer.display)
  if (row.mode === 'listen' || row.mode === 'decide' || prompt.options)
    // In a chapter the note can stand for a rule, and its gloss then names the rule.
    return (noteKind === 'word' || noteKind === 'phrase') && noteData.gloss && lemma ? { promptText: unmarked(noteData.gloss), promptLang: 'en', answerText: lemma, answerLang: track } : null
  // A gap cannot be read aloud, so the meaning is.
  const gap = prompt.text.includes('___')
  const asked = gap ? gloss : unmarked(prompt.text)
  if (!asked || !said) return null
  return { promptText: asked, promptLang: gap ? 'en' : prompt.lang, answerText: said, answerLang: answer.lang }
}

/** Loads sequential speakable prompt/answer pairs for Hands-Free Audio-Only Drill (R8.4.5). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function getAudioDrill(db: Db, input: z.input<typeof AudioDrillInput>, _now: number): Promise<Result<AudioDrillView>> {
  return guard(async () => {
    const parsed = AudioDrillInput.safeParse(input)
    if (!parsed.success) return badInput()
    const col = await repo.getCollectionSummary(db.orm, parsed.data.collectionId)
    if (!col) return fail('not_found', 'That chapter or pack does not exist.')
    const cards = await repo.scopedLightCards(db.orm, col.id)
    cards.sort((a, b) => a.notePosition - b.notePosition || a.place - b.place || (a.id < b.id ? -1 : 1))
    const byNote = new Map<string, string[]>()
    for (const card of cards) byNote.set(card.noteId, [...(byNote.get(card.noteId) ?? []), card.id])
    const items: AudioDrillItem[] = []
    for (const [noteId, cardIds] of byNote) {
      for (const cardId of cardIds) {
        const content = await repo.cardContent(db.orm, cardId)
        const pair = content && listenPair(content)
        if (!content || !pair) continue
        items.push({ cardId, noteId, lemma: content.lemma || pair.answerText, ...pair, region: content.region })
        break
      }
    }
    return ok({
      collectionId: col.id,
      title: col.title,
      kind: col.kind,
      track: col.track,
      items,
    })
  })
}

/** Logs a completed hands-free audio drill listen strictly to practice_logs (zero FSRS mutation, R8.4.5). */
export function logAudioDrill(db: Db, input: z.input<typeof LogAudioDrillInput>, now: number): Promise<Result<null>> {
  return guard(async () => {
    const parsed = LogAudioDrillInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { attemptId, cardId, collectionId, durationMs } = parsed.data
    return db.write(now, async () => {
      const existing = await repo.practiceLogByAttempt(db.orm, attemptId)
      if (existing) return ok(null)
      const card = await repo.getCard(db.orm, cardId)
      if (!card || card.deletedAt !== null || card.noteDeletedAt !== null) return fail('not_found', 'That card is no longer there.')
      await repo.savePracticeLog(db.orm, {
        cardId,
        sessionId: null,
        attemptId,
        collectionId,
        reason: 'audio_drill',
        rating: 3,
        reviewedAt: now,
        studyDay: studyDayOf(now),
        durationMs,
        answerText: null,
      })
      return ok(null)
    })
  })
}
