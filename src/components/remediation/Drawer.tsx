import { Link } from '@tanstack/react-router'
import { Check, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from 'react'
import { PlayButtons } from '../audio/Play'
import { PracticeRun } from '../finnish/PracticeRun'
import { useShortcuts } from '../keys/KeyboardProvider'
import { restDigits, SETTLE_MS } from '../keys/rest'
import { Registers } from '../Registers'
import { Note } from '../review/Answer'
import type { RuleHelp } from '~/lib/shared/remediation'
import { longInterval } from '../review/format'
import { canOverride, type Cause, type Ready } from '../review/machine'
import { Options } from '../review/Options'
import { Forms } from '../review/Forms'
import { PromptText } from '../review/Prompt'
import { BUTTON, Button, ICON_AT_END } from '../ui/Button'
import { Kbd } from '../ui/Kbd'
import { Compare } from './Compare'
import { causeWords, STEP_NAMES } from './words'

/** Digits are ignored this long after the drawer opens, so that a second press of Again chooses nothing. */

export type DrawerActions = {
  chooseCause: (cause: Cause) => void
  correct: (text: string) => Promise<void>
  skip: () => void
  readRule: (draft: string) => void
  override: () => void
  edit: () => void
  suspend: () => void
  undo: () => Promise<boolean>
  retryStep: () => void
  retryUndo: () => void
  askClose: () => void
  stay: () => void
  abandon: () => void
}

const CAUSES: [Cause, string][] = [
  ['slip', 'A slip, I know this'],
  ['gap', 'I’m unsure of the rule'],
]

/** After a miss (DESIGN.md 4.3): the comparison, the cause, the rule and the answer once more. */
export function Drawer({ state, actions }: { state: Ready; actions: DrawerActions }) {
  const { miss, card, typed, undo } = state
  const ref = useRef<HTMLDialogElement>(null)
  const compare = useRef<HTMLDivElement>(null)
  const rule = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const foot = useRef<HTMLDivElement>(null)
  const openedAt = useRef(0)
  const heading = useId()

  const failed = Boolean(miss?.failed) || undo?.status === 'failed'
  const close = () => {
    if (miss?.asking) actions.stay()
    else if (failed) actions.askClose()
    else actions.skip()
  }

  useShortcuts((command) => {
    if (command.type === 'close') close()
    else if (command.type === 'undo') void actions.undo()
    else if (command.type === 'play') {
      const button = ref.current?.querySelector<HTMLButtonElement>(`[data-say="${command.slow ? 'slow' : 'normal'}"]`)
      button?.click()
    } else if (command.type === 'grade') {
      if (performance.now() - openedAt.current < SETTLE_MS || !miss || failed) return true
      if (!miss.cause) {
        const choice = CAUSES[command.grade - 1]
        if (choice) {
          restDigits()
          actions.chooseCause(choice[0])
        }
      } else if (!miss.extra) {
        const option = state.options[command.grade - 1]
        if (option !== undefined) void actions.correct(option)
      }
    } else return false
    return true
  }, 'open')

  useEffect(() => {
    openedAt.current = performance.now()
    const dialog = ref.current
    const from = document.activeElement
    dialog?.showModal()
    compare.current?.focus()
    return () => {
      dialog?.close()
      if (from instanceof HTMLElement && from.isConnected) from.focus()
    }
  }, [])

  const cause = miss?.cause ?? null
  const extra = miss?.extra ?? false
  // Once the cause is known, focus goes on to the field, or to the rule where there is none.
  useEffect(() => {
    if (!cause) return
    // From here on a digit answers the card, however long the save took.
    restDigits()
    const target = field.current ?? rule.current
    target?.focus({ preventScroll: true })
    // The buttons under the field first, then the field itself, which matters more if both do not fit.
    // 'nearest' leaves a drawer alone where all of it is in sight.
    foot.current?.scrollIntoView({ block: 'nearest' })
    target?.scrollIntoView({ block: 'nearest' })
  }, [cause])

  // What failed, and the button that tries it again, may stand below the edge.
  const failure = miss?.error || undo?.status === 'failed'
  useEffect(() => {
    if (failure) foot.current?.scrollIntoView({ block: 'nearest' })
  }, [failure])

  if (!miss || !card) return null
  const { answer } = card
  const written = card.mode === 'upgrade'
  const compared = card.mode !== 'flip' && !written
  const busy = miss.saving !== null || undo?.status === 'sending'
  const example = card.mode === 'register' && !answer.note ? answer.examples[0] : undefined

  return (
    <dialog
      ref={ref}
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      className="top-auto bottom-0 m-0 max-h-drawer-tall w-full max-w-none scroll-pt-24 overflow-y-auto rounded-t-lg border-t border-border-strong bg-elevated p-5 text-ink transition-transform duration-180 ease-drawer starting:translate-y-full lg:top-0 lg:left-auto lg:ml-auto lg:h-dvh lg:max-h-none lg:w-drawer lg:rounded-l-lg lg:rounded-tr-none lg:border-t-0 lg:border-l lg:p-8 lg:shadow-layer lg:backdrop:bg-transparent lg:starting:translate-x-full lg:starting:translate-y-0"
    >
      {/* Stays in sight, as in Dialog. */}
      <div className="sticky -top-5 z-10 -mx-5 -mt-5 mb-1 flex items-center justify-between gap-4 bg-elevated px-5 pt-5 pb-3 lg:-top-8 lg:-mx-8 lg:-mt-8 lg:px-8 lg:pt-8">
        <h2 id={heading} className="type-heading">
          Go over it
        </h2>
        <Button onClick={close} className={ICON_AT_END} aria-label="Close and skip this step" aria-keyshortcuts="Escape">
          <X size={18} strokeWidth={1.5} aria-hidden="true" />
        </Button>
      </div>

      <div ref={compare} tabIndex={-1} data-quiet-focus role="region" aria-label={compared ? 'What was expected' : 'The card'}>
        {compared && <Compare card={card} typed={typed} />}
        {card.mode === 'flip' && (
          <p lang={answer.lang} className="type-reading">
            {answer.display}
          </p>
        )}
      </div>
      {(card.track === 'fi' || card.mode === 'listen') && !written && (
        <div data-say-scope className="mt-2">
          <PlayButtons text={card.mode === 'flip' && card.prompt.lang === 'fi' ? card.prompt.text : answer.display} lang={card.track} name="the answer" />
        </div>
      )}
      {canOverride(state) && (
        <Button variant="secondary" className="mt-4" onClick={actions.override}>
          My answer was right
        </Button>
      )}

      <div className="mt-6 border-t border-border pt-4">
        <p id={`${heading}-cause`} className="type-ui">
          What happened?
        </p>
        <div role="group" aria-labelledby={`${heading}-cause`} className="mt-3 flex flex-col gap-3">
          {CAUSES.map(([value, label], i) => (
            <Button
              key={value}
              variant="secondary"
              className={`justify-start! py-2 text-left ${cause === value ? 'border-fjord bg-surface' : ''}`}
              aria-pressed={cause === value}
              aria-disabled={busy || cause !== null || failed}
              aria-keyshortcuts={String(i + 1)}
              onClick={() => actions.chooseCause(value)}
            >
              <Kbd single>{String(i + 1)}</Kbd>
              {label}
              {cause === value && <Check size={18} strokeWidth={1.5} aria-hidden="true" className="ml-auto shrink-0" />}
            </Button>
          ))}
        </div>
        <p aria-live="polite" className="mt-3 type-body text-ink-muted">
          {cause ? causeWords(cause, miss.changed, card, longInterval) : ''}
        </p>
      </div>

      {cause && (
        <div ref={rule} tabIndex={-1} data-quiet-focus>
          {answer.note && <Note note={answer.note} lang={card.track} />}
          {example && (
            <div className="mt-6">
              <Registers example={example} lang={card.track} />
            </div>
          )}
          {miss.help && !failed && (
            <p className="mt-3 type-body">
              <Link
                to="/finnish/$id"
                params={{ id: miss.help.chapterId }}
                hash={`section-${miss.help.section}`}
                // Another tab leaves this one as it is.
                onClick={(event) => !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && actions.readRule(field.current?.value ?? '')}
                className={BUTTON.quiet}
              >
                Read the rule: {miss.help.heading}
              </Link>
            </p>
          )}
        </div>
      )}

      {cause && !written && !extra && (
        <div className="mt-6 border-t border-border pt-4">
          <Again state={state} field={field} busy={busy || failed} onAnswer={(text) => void actions.correct(text)} />
        </div>
      )}

      {extra && miss.help && (
        <div className="mt-6 border-t border-border pt-4">
          <Extra help={miss.help} onEnd={actions.skip} />
        </div>
      )}

      {miss.error && (
        <div className="mt-6">
          <p role="alert" className="type-body">
            {miss.failed ? `${miss.error} ${STEP_NAMES[miss.failed.kind]} is not saved yet.` : miss.error}
          </p>
          {miss.failed && (
            <Button variant="secondary" className="mt-3" onClick={actions.retryStep}>
              Try again
            </Button>
          )}
        </div>
      )}
      {undo?.status === 'failed' && (
        <div className="mt-6">
          <p role="alert" className="type-body">
            {state.notice?.kind === 'failed' ? `${state.notice.message} ` : ''}The undo may not have gone through.
          </p>
          <Button variant="secondary" className="mt-3" onClick={actions.retryUndo}>
            Try the undo again
          </Button>
        </div>
      )}
      {miss.asking && <Asking onStay={actions.stay} onClose={actions.abandon} />}

      <div ref={foot} className="mt-6 flex scroll-mb-5 flex-col gap-4 border-t border-border pt-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          {cause && written ? (
            <Button variant="primary" onClick={actions.skip} aria-disabled={busy || failed}>
              Next card
            </Button>
          ) : (
            !failed && (
              <Button onClick={actions.skip} aria-disabled={busy}>
                Skip this step
              </Button>
            )
          )}
          <Button onClick={() => void actions.undo()} aria-disabled={busy} aria-keyshortcuts="Z">
            Undo <Kbd single>Z</Kbd>
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <Button onClick={actions.edit} aria-disabled={busy || failed}>
            Edit card
          </Button>
          <Button onClick={actions.suspend} aria-disabled={busy || failed}>
            Suspend card
          </Button>
          <Link to="/leeches" className={BUTTON.quiet}>
            Leeches
          </Link>
        </div>
      </div>
    </dialog>
  )
}

/** A new sentence from the section of the rule, and a few more where that section was missed often (R7.3.4). */
function Extra({ help, onEnd }: { help: RuleHelp; onEnd: () => void }) {
  const [drilling, setDrilling] = useState(false)
  const id = useId()
  const end = { label: 'Next card', go: onEnd }
  const top = useRef<HTMLElement>(null)
  // The answer may have been picked with a digit, and a second press of it is not meant for this field.
  useEffect(restDigits, [])
  // The field has the focus by now. On a phone its sentence has to be in sight as well, and the button under it.
  useEffect(() => {
    top.current?.scrollIntoView({ block: 'start' })
  }, [drilling])
  return (
    <section ref={top} aria-labelledby={id}>
      <h3 id={id} className="mb-3 type-ui">
        {drilling ? 'Practise this rule' : 'A new sentence from the same section'}
      </h3>
      <PracticeRun key={drilling ? 'drill' : 'one'} chapterId={help.chapterId} items={drilling ? help.drill : help.next ? [help.next] : []} end={end} focus />
      {help.drill.length > 0 && !drilling && (
        <div className="mt-6 border-t border-border pt-4">
          <p className="type-body">You missed several cards from this section in the last two weeks.</p>
          <Button variant="secondary" className="mt-3" onClick={() => setDrilling(true)}>
            Practise this rule
          </Button>
        </div>
      )}
    </section>
  )
}

/** The answer once more: typed, or picked again where the card gives choices. */
function Again({ state, field, busy, onAnswer }: { state: Ready; field: RefObject<HTMLInputElement | null>; busy: boolean; onAnswer: (text: string) => void }) {
  const [text, setText] = useState(state.miss?.draft ?? '')
  const [fresh, setFresh] = useState(text === '')
  const id = useId()
  const { card, miss, options } = state
  if (!card || !miss) return null
  const checking = miss.retry?.status === 'checking'
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!busy) onAnswer(text)
  }
  return (
    <>
      <div id={`${id}-prompt`}>
        <PromptText card={card} />
      </div>
      {card.prompt.options ? (
        <div className="mt-4">
          <Options options={options} lang={card.answer.lang} busy={busy} label="Choose it again" onChoose={onAnswer} />
        </div>
      ) : (
        <form onSubmit={submit} className="mt-4">
          <label htmlFor={id} className="mb-1 block type-ui">
            {card.mode === 'flip' ? 'Write the answer' : 'Type it again'}
          </label>
          <input
            id={id}
            ref={field}
            data-answer-field={fresh ? 'fresh' : 'typed'}
            aria-describedby={`${id}-prompt ${id}-result`}
            lang={card.answer.lang}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setFresh(false)
            }}
            readOnly={busy || checking}
            maxLength={600}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="min-h-target w-full rounded-sm border border-control bg-elevated px-3 py-2 type-reading"
          />
          <Button type="submit" variant="primary" className="mt-3" aria-disabled={busy || checking || text.trim() === ''}>
            {card.mode === 'flip' ? 'Done' : 'Check'} <Kbd onAccent>Enter</Kbd>
          </Button>
        </form>
      )}
      <p id={`${id}-result`} aria-live="polite" className="mt-3 type-body">
        {miss.retry?.status === 'mismatch' &&
          (miss.retry.reason ? <Forms text={miss.retry.reason} lang={card.track} /> : 'That differs from the expected answer. Try once more, or skip this step.')}
      </p>
    </>
  )
}

function Asking({ onStay, onClose }: { onStay: () => void; onClose: () => void }) {
  const stay = useRef<HTMLButtonElement>(null)
  const id = useId()
  useEffect(() => {
    stay.current?.focus()
  }, [])
  return (
    <div role="group" aria-labelledby={id} className="mt-6 flex flex-wrap items-center gap-4">
      <p id={id} className="w-full type-body">
        Close without saving? It may not be saved.
      </p>
      <Button variant="secondary" ref={stay} aria-describedby={id} onClick={onStay}>
        Stay
      </Button>
      <Button variant="secondary" onClick={onClose}>
        Close
      </Button>
    </div>
  )
}
