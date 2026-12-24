import { Link } from '@tanstack/react-router'
import { X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent, type Ref, type RefObject } from 'react'
import type { Register } from '~/lib/shared/card'
import type { StudyCard } from '~/lib/shared/study'
import { Accent, Heard, Hush, PlayerProvider } from '../audio/Play'
import { useShortcuts } from '../keys/KeyboardProvider'
import { restDigits, SETTLE_MS } from '../keys/rest'
import { useOpenHelp } from '../shell/settings'
import { BUTTON, Button, ICON_AT_END } from '../ui/Button'
import { Kbd } from '../ui/Kbd'
import { Drawer } from '../remediation/Drawer'
import { Doubt } from '../words/Doubt'
import { Skeleton } from '../ui/Loading'
import { loadPicture } from '../ui/Picture'
import { Answer } from './Answer'
import { EditDialog } from './EditDialog'
import { longInterval, progressWords, whenAt } from './format'
import { GradeRow } from './GradeRow'
import { LeaveDialog } from './LeaveDialog'
import { Listen } from './Listen'
import { canGrade, canUndo, GRADE_WORDS, suggestedGrade, type Ready } from './machine'
import { Options } from './Options'
import { Prompt } from './Prompt'
import { hasSpoken, isTalk, soundPlaces } from './say'
import { TeachActions, TeachCard } from './TeachCard'
import { useReview, type ReviewScope } from './useReview'
import { Leeches } from './Leeches'

const SHEET = 'mx-auto flex w-full max-w-sheet flex-1 flex-col px-5 lg:px-12'

export function ReviewScreen({ scope, drill = null }: { scope?: ReviewScope; drill?: string | null }) {
  const resolved: ReviewScope = scope ?? (drill ? { kind: 'contrast', setId: drill } : { kind: 'today' })
  return (
    <PlayerProvider placed>
      <Review scope={resolved} />
    </PlayerProvider>
  )
}

function Review({ scope }: { scope: ReviewScope }) {
  const drill = scope.kind === 'contrast' ? scope.setId : null
  const review = useReview(scope)
  const openHelp = useOpenHelp()
  const { state } = review
  const [editing, setEditing] = useState(false)

  const sheet = useRef<HTMLElement>(null)
  const teachHeading = useRef<HTMLDivElement>(null)
  const prompt = useRef<HTMLDivElement>(null)
  const answer = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const chosenAt = useRef(-SETTLE_MS)
  const finished = useRef<HTMLDivElement>(null)

  const ready = state.status === 'ready' ? state : null
  const teach = ready?.view.teach ?? null
  const card = teach ? null : (ready?.card ?? null)
  const turn = ready?.turn ?? 0
  const revealed = ready?.revealed ?? false
  const choosing = Boolean(card?.prompt.options) && !revealed
  const writes = card?.mode === 'typed' || card?.mode === 'register' || card?.mode === 'upgrade'
  const listening = card?.mode === 'listen' && !revealed
  const choose = (option: string) => {
    chosenAt.current = performance.now()
    review.choose(option)
  }

  // A second press of the digit that ended the last card, here or in the drawer, would pick a choice on this one.
  useLayoutEffect(() => {
    if (choosing) restDigits()
    // Once for each card, when it comes: `choosing` ends with its answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn])

  // Every card starts in standard, and a conversation as people speak.
  const talk = card !== null && isTalk(card)
  const [chosen, setChosen] = useState<{ turn: number; register: Register }>({ turn: 0, register: 'standard' })
  const register = chosen.turn === turn ? chosen.register : talk ? 'spoken' : 'standard'
  const switchable = teach
    ? teach.track === 'fi' && Boolean(teach.spoken) && teach.spoken !== teach.lemma
    : card !== null && (revealed || talk) && hasSpoken(card)
  const switchRegister = () => setChosen({ turn, register: register === 'standard' ? 'spoken' : 'standard' })
  const sounds = card && soundPlaces(card, revealed, register)
  const toggle = switchable && (
    <Button onClick={switchRegister} aria-keyshortcuts="R">
      {register === 'standard' ? 'Spoken' : 'Standard'} <Kbd single>R</Kbd>
    </Button>
  )

  // A new card starts at the top of the sheet. This runs before focus, which may scroll further down.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [turn])

  // The pictures of this card and the next come in ahead, but are not in the page before the answer (REQ-029).
  // One that is the question is in the page from the start.
  const picture = card?.prompt.picture?.name ?? card?.picture
  const next = ready?.view.upcoming
  const nextPicture = next?.prompt.picture?.name ?? next?.picture
  useEffect(() => {
    void loadPicture(picture)
    void loadPicture(nextPicture)
  }, [picture, nextPicture])

  // Focus follows the review: the teach card, the answer field or prompt on a new card, then the answer.
  const teaching = teach !== null
  useEffect(() => {
    if (turn === 0) return
    const target = teaching ? teachHeading : revealed ? answer : field.current ? field : prompt.current ? prompt : finished.current ? finished : sheet
    target.current?.focus({ preventScroll: true })
    // At high zoom the answer, or the field with its buttons, can start under the bottom bar.
    // The root's scroll padding keeps it clear.
    const shown = target === answer ? answer.current : target === field ? field.current?.form : null
    shown?.scrollIntoView({ block: 'nearest' })
  }, [turn, revealed, card?.id, teach?.cardId, teaching])

  // Enter also advances a Teach card when focus is not on another button or input (R8.2b.3).
  useEffect(() => {
    if (!teach) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.repeat || event.isComposing) return
      const active = document.activeElement
      if (active instanceof HTMLElement && active.closest('button, a, input, textarea, select, [role="dialog"]')) return
      event.preventDefault()
      void review.introduce(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [teach, review])

  useShortcuts((command) => {
    if (teach) {
      switch (command.type) {
        case 'primary':
          void review.introduce(false)
          return true
        case 'know':
          void review.introduce(true)
          return true
        case 'bury':
          void review.buryTeach()
          return true
        case 'register':
          if (!switchable) return false
          switchRegister()
          return true
        case 'undo':
          if (!ready || !canUndo(ready)) return false
          void review.undo()
          return true
        case 'grade':
        case 'edit':
        case 'play':
        case 'doubt':
        case 'capture':
        case 'close':
        case 'help':
        case 'rail':
          return false
      }
    }
    switch (command.type) {
      case 'primary':
        if (!card || revealed) return false
        if (writes) field.current?.focus()
        else review.reveal()
        return true
      case 'grade':
        if (choosing) {
          const option = ready?.options[command.grade - 1]
          if (option !== undefined) choose(option)
        } else if (performance.now() - chosenAt.current >= SETTLE_MS) {
          review.grade(command.grade)
        }
        return true
      case 'undo':
        void review.undo()
        return true
      case 'edit':
        if (!revealed || ready?.pending || ready?.undo || ready?.miss) return false
        setEditing(true)
        return true
      case 'register':
        if (!switchable) return false
        switchRegister()
        return true
      case 'bury':
        if (!ready || ready.view.practiceMode === 'cram' || ready.pending || ready.undo || review.burying) return false
        void review.buryCurrent()
        return true
      case 'know':
      case 'play':
      case 'doubt':
      case 'capture':
      case 'close':
      case 'help':
      case 'rail':
        return false
    }
  })

  const cram = ready?.view.practiceMode === 'cram'
  const canBury = Boolean(ready && card && !cram && !ready.pending && !ready.undo && !ready.miss)

  return (
    <Accent value={(teach?.region ?? card?.region) ?? undefined}>
    {/* The sheet moves aside for the drawer, so that the card stays in view beside it. */}
    <div className={`flex flex-1 flex-col ${ready?.miss ? 'lg:pr-drawer' : ''}`}>
    <main id="content" ref={sheet} tabIndex={-1} data-quiet-focus="sheet" aria-label="Study sheet" className={SHEET}>
      <h1 className="sr-only">Review</h1>
      <div className="flex min-h-16 flex-wrap items-center justify-between gap-x-2 gap-y-1 sm:gap-x-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p aria-live="polite" className="type-data text-ink-muted">
            {/* While a grade is being saved, the counts are those before it: only the server knows the next ones. */}
            {ready && (teach || card) ? progressWords(ready.pending?.before ?? ready.view) : ''}
          </p>
          {cram && ready && (
            <p className="border-l-2 border-ochre pl-2 type-data text-ink">
              Practice drill · Schedule unchanged
            </p>
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-x-2 gap-y-1 sm:gap-x-4">
          {canBury && (
            <Button aria-disabled={review.burying} aria-keyshortcuts="B" onClick={() => void review.buryCurrent()}>
              Bury <Kbd single>B</Kbd>
            </Button>
          )}
          {ready && card && revealed && !ready.pending && !ready.undo && (
            <Button onClick={() => setEditing(true)} aria-keyshortcuts="E">
              Edit <Kbd single>E</Kbd>
            </Button>
          )}
          <span className="pointer-coarse:hidden lg:hidden">
            <Button onClick={openHelp}>
              Shortcuts <Kbd single>?</Kbd>
            </Button>
          </span>
          {/* Loaded in advance, so that leaving still works if the app has been stopped. */}
          <Link to="/" preload="render" className={`${BUTTON.quiet} ${ICON_AT_END}`} aria-label="Leave review">
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </Link>
        </div>
      </div>

      {state.status === 'loading' && <Skeleton />}

      {state.status === 'error' && (
        <div className="pt-12">
          <p role="alert" className="type-reading">
            {state.message}
          </p>
          <Button variant="secondary" className="mt-6" onClick={review.reload}>
            Try again
          </Button>
        </div>
      )}

      {ready && !teach && !card && <Finished state={ready} drill={drill !== null} scope={scope} ref={finished} />}

      {ready && teach && (
        <div key={`teach-${turn}`} className="flex flex-1 flex-col">
          <Hush when={turn} />
          <TeachCard teach={teach} register={register} onSwitchRegister={switchRegister} headingRef={teachHeading} />
        </div>
      )}

      {ready && card && sounds && (
        <div key={turn} className="flex-1 pb-8">
          <Prompt card={card} chapter={revealed ? (card.collectionAfterReveal ?? card.collection) : card.collection} drill={drill !== null} register={register} sounds={sounds} ref={prompt} />
          {listening && <Listen card={card} busy={ready.pending !== null || ready.undo !== null} onUnplayable={review.swap} />}
          {/* A conversation is switched here. Elsewhere the switch stands with the sentence that has two registers. */}
          {talk && toggle && <div className="mt-4">{toggle}</div>}
          <Heard />
          <Hush when={turn} />

          <div className="mt-8 border-t border-border-strong pt-6">
            {revealed ? (
              <>
                <Answer card={card} typed={ready.typed} register={register} sounds={sounds} toggle={talk ? null : toggle} ref={answer} />
                <div className="mt-6">
                  <Doubt key={card.noteId} noteId={card.noteId} />
                </div>
              </>
            ) : choosing ? (
              <>
                <Options options={ready.options} lang={card.answer.lang} busy={ready.typed?.checking ?? false} label="Choices" onChoose={choose} />
                <Button onClick={review.reveal} aria-keyshortcuts="Space" className="mt-4">
                  Show answer <Kbd>Space</Kbd>
                </Button>
              </>
            ) : writes ? (
              <WrittenForm card={card} checking={ready.typed?.checking ?? false} onSubmit={review.submit} onReveal={review.reveal} field={field} />
            ) : (
              <Button onClick={review.reveal} aria-keyshortcuts="Space">
                Show answer <Kbd>Space</Kbd>
              </Button>
            )}
          </div>
        </div>
      )}

      {ready && (
        // A rule only when there is something here to divide from the sheet. Empty, it takes no room.
        // Put away while the drawer is open: what it offers is in the drawer.
        <div className={`sticky bottom-0 mt-auto bg-canvas pb-safe ${ready.miss ? 'invisible' : ''} ${teach || revealed || noticeText(ready, review.slowLeave) || canUndo(ready) ? 'border-t border-border' : ''}`}>
          <NoticeLine state={ready} slowLeave={review.slowLeave} inField={!teach && writes && !revealed} onUndo={() => void review.undo()} onRetry={review.retry} onRetryUndo={review.retryUndo} />
          {teach && (
            <TeachActions
              busy={review.teachBusy}
              onContinue={() => void review.introduce(false)}
              onKnow={() => void review.introduce(true)}
              onBury={() => void review.buryTeach()}
            />
          )}
          {!teach && card && revealed && (
            <div className="min-h-24">
              <GradeRow
                intervals={card.intervals}
                suggested={suggestedGrade(ready)}
                chosen={ready.pending?.status === 'failed' ? ready.pending.input.grade : (ready.queued?.grade ?? null)}
                allowed={(g) => canGrade(ready, g)}
                onGrade={review.grade}
                hideIntervals={Boolean(cram)}
              />
            </div>
          )}
        </div>
      )}

      {ready?.miss && card && <Drawer state={ready} actions={{ ...review, edit: () => setEditing(true) }} />}

      {review.leaving && <LeaveDialog failed={review.leaving.failed} onAnswer={review.leaving.answer} />}

      {editing && card && <EditDialog card={card} onClose={() => setEditing(false)} onSaved={review.edited} />}
    </main>
    </div>
    </Accent>
  )
}

/** The answer in writing: a line, or for a rewrite a passage, where Enter sends and Shift+Enter breaks the line. */
function WrittenForm({
  card,
  checking,
  onSubmit,
  onReveal,
  field,
}: {
  card: StudyCard
  checking: boolean
  onSubmit: (text: string) => Promise<void>
  onReveal: () => void
  field: RefObject<(HTMLInputElement & HTMLTextAreaElement) | null>
}) {
  const [text, setText] = useState('')
  const [fresh, setFresh] = useState(true)
  const rewrite = card.mode === 'upgrade'
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void onSubmit(text)
  }
  const shared = {
    id: 'typed-answer',
    ref: field,
    'data-answer-field': fresh ? 'fresh' : 'typed',
    'aria-describedby': 'card-prompt',
    lang: card.answer.lang,
    value: text,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setText(e.target.value)
      setFresh(false)
    },
    readOnly: checking,
    maxLength: 600,
    autoComplete: 'off',
    autoCapitalize: rewrite ? 'sentences' : 'none',
    autoCorrect: 'off',
    spellCheck: false,
    className: 'min-h-target w-full rounded-sm border border-control bg-elevated px-3 py-2 type-reading',
  }
  return (
    <form onSubmit={submit}>
      <label htmlFor="typed-answer" className="mb-2 block type-ui">
        {rewrite && !card.prompt.turns ? 'Your version' : 'Your answer'}
      </label>
      {rewrite ? (
        <textarea
          {...shared}
          rows={3}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
            e.preventDefault()
            if (!e.repeat) void onSubmit(text)
          }}
        />
      ) : (
        <input {...shared} />
      )}
      <div className="mt-4 flex flex-wrap items-center gap-6">
        <Button type="submit" variant="primary" aria-disabled={checking || text.trim() === ''}>
          {rewrite ? 'Compare' : 'Check'} <Kbd onAccent>Enter</Kbd>
        </Button>
        <Button onClick={onReveal}>Show answer</Button>
      </div>
    </form>
  )
}

/** One line at the bottom of the sheet. It is always in the page, so that changes are announced. */
type NoticeProps = { state: Ready; slowLeave: boolean; inField: boolean; onUndo: () => void; onRetry: () => void; onRetryUndo: () => void }

/** In an answer field a plain Z is a letter, so the hint names the chord. */
const chord = () => (/Mac|iPhone|iPad/.test(navigator.platform) ? 'Cmd Z' : 'Ctrl Z')

function noticeText({ notice, pending, queued, undo, view }: Ready, slowLeave: boolean) {
  if (slowLeave) return 'Still saving. You will leave as soon as it is done.'
  if (pending?.status === 'failed' && notice?.kind === 'failed') return `${notice.message} ${GRADE_WORDS[pending.input.grade]} is not saved yet.`
  if (undo?.status === 'failed' && notice?.kind === 'failed') return `${notice.message} The undo may not have gone through.`
  if (queued) return `${GRADE_WORDS[queued.grade]} chosen. It is saved after the last grade.`
  if (notice?.kind === 'graded') {
    return view.practiceMode === 'cram'
      ? `Rated ${GRADE_WORDS[notice.grade]}. Schedule unchanged.`
      : `Graded ${GRADE_WORDS[notice.grade]}, next in ${longInterval(notice.inMs)}.`
  }
  return notice?.kind === 'info' ? notice.message : ''
}

function NoticeLine({ state, slowLeave, inField, onUndo, onRetry, onRetryUndo }: NoticeProps) {
  const { pending, undo } = state
  const undoFailed = undo?.status === 'failed'
  const failed = undoFailed || pending?.status === 'failed'
  const text = noticeText(state, slowLeave)

  return (
    <div className={`flex items-center justify-between gap-4 ${text || failed || canUndo(state) ? 'min-h-target' : ''}`}>
      <p role="status" className={`type-data ${failed ? 'text-ink' : 'text-ink-muted'}`}>
        {text}
      </p>
      {failed ? (
        <Button variant="secondary" onClick={undoFailed ? onRetryUndo : onRetry} className="shrink-0 whitespace-nowrap">
          Try again
        </Button>
      ) : (
        canUndo(state) && (
          <Button onClick={onUndo} aria-keyshortcuts={inField ? 'Meta+Z Control+Z' : 'Z'} className="shrink-0">
            Undo <Kbd single={!inField}>{inField ? chord() : 'Z'}</Kbd>
          </Button>
        )
      )}
    </div>
  )
}

function Finished({ state, drill, scope, ref }: { state: Ready; drill: boolean; scope: ReviewScope; ref: Ref<HTMLDivElement> }) {
  const { done, nextDueAt, practiceMode, scopedCollection } = state.view
  const scoped = scopedCollection !== null
  const cram = practiceMode === 'cram'
  // As on Today: no started chapter or pack has a card.
  const nothingStarted = !drill && !scoped && done === 0 && nextDueAt === null
  const [now] = useState(() => Date.now())
  if (state.pending) return <Skeleton />

  const heading = nothingStarted
    ? 'Nothing is started yet.'
    : cram
      ? 'Practice drill done.'
      : scoped
        ? scopedCollection.kind === 'chapter'
          ? 'Chapter practice done.'
          : 'Pack practice done.'
        : drill
          ? 'The drill is done.'
          : 'Nothing left to review now.'

  return (
    <div className="flex-1 pt-12">
      <div ref={ref} tabIndex={-1} data-quiet-focus>
        <p className="type-title">{heading}</p>
        <p className="mt-4 max-w-measure type-body text-ink-muted">
          {nothingStarted
            ? 'Start a Finnish chapter, and its cards come up here.'
            : cram
              ? `${done === 1 ? '1 card practised.' : `${done} cards practised.`} Schedule unchanged.`
              : `${done === 1 ? '1 review done.' : `${done} reviews done.`}`}
          {scoped && !cram && done > 0 && ' Cards you studied will return in Today when they are due.'}
          {scoped && !cram && done === 0 && ' Everything in this topic is caught up for now. You can drill all cards below without changing your schedule.'}
          {!scoped && nextDueAt !== null && ` The next card is ready ${whenAt(nextDueAt, now)}.`}
        </p>
      </div>
      <Leeches />
      <div className="mt-8 flex flex-wrap items-center gap-4">
        {scoped && (
          <Link
            to="/review"
            search={{
              collection: scopedCollection.id,
              mode: 'cram',
              preset: scope.kind === 'scoped' && scope.preset ? scope.preset : 'all',
              ...(scope.kind === 'scoped' && scope.sectionIndex ? { section: scope.sectionIndex } : {}),
              ...(scope.kind === 'scoped' && scope.noteId ? { note: scope.noteId } : {}),
            }}
            className={BUTTON.secondary}
          >
            Drill again (no schedule change)
          </Link>
        )}
        {scoped && scopedCollection.kind === 'chapter' && (
          <Link to="/finnish/$id" params={{ id: scopedCollection.id }} className={BUTTON.quiet}>
            Back to chapter
          </Link>
        )}
        {scoped && scopedCollection.kind === 'deck' && (
          <Link to={scopedCollection.track === 'fi' ? '/words' : '/decks'} search={{ pack: scopedCollection.id }} className={BUTTON.quiet}>
            Back to pack
          </Link>
        )}
        <Link to="/" className={scoped ? BUTTON.quiet : BUTTON.secondary}>
          Back to Today
        </Link>
      </div>
    </div>
  )
}
