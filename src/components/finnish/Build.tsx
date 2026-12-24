import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { sentenceOf, shownOrder, shownText } from '~/lib/finnish/build'
import type { BuildCheck, BuildExercise, BuiltSentence } from '~/lib/shared/practice'
import { call } from '../call'
import { libraryApi } from '../library-client'
import { Forms, Gloss } from '../review/Forms'
import { useSettings } from '../shell/settings'
import { Button } from '../ui/Button'
import { Kbd } from '../ui/Kbd'
import { Solution } from './Solution'
import { missing, remarks } from './practice-words'

/**
 * A sentence put together from its pieces (R7.3.1, DESIGN.md 4.4). Everything works from the keyboard,
 * and by touch alone. The keys count only while the focus is inside, because the page has others.
 */
export function Build({ chapterId, build, next, focus = false }: { chapterId: string; build: BuildExercise; next: { label: string; go: () => void } | null; focus?: boolean }) {
  const { singleKeyShortcuts } = useSettings()
  const shown = shownOrder(build)
  const [placed, setPlaced] = useState<BuiltSentence>([])
  const [check, setCheck] = useState<BuildCheck | null>(null)
  const [said, setSaid] = useState('')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const line = useRef<HTMLDivElement>(null)
  /** Where the focus goes once the change is on screen: the field of a piece, or the sentence. */
  const goTo = useRef<number | 'line' | null>(focus ? 'line' : null)

  useEffect(() => {
    if (goTo.current === null) return
    const field = goTo.current === 'line' ? null : box.current?.querySelector<HTMLInputElement>(`[data-piece="${goTo.current}"]`)
    ;(field ?? line.current)?.focus()
    goTo.current = null
  }, [placed])

  const change = (to: BuiltSentence) => {
    setPlaced(to)
    setCheck(null)
    setSaid('')
  }
  const place = (piece: number | undefined) => {
    if (piece === undefined || busy || placed.some((p) => p.piece === piece)) return
    const isBase = build.pieces[piece]?.form !== undefined
    goTo.current = isBase ? piece : 'line'
    change([...placed, { piece, form: isBase ? '' : null }])
  }
  const takeBack = (piece: number | undefined) => {
    if (piece === undefined || busy) return
    goTo.current = 'line'
    change(placed.filter((p) => p.piece !== piece))
  }
  const type = (piece: number, form: string) => change(placed.map((p) => (p.piece === piece ? { piece, form } : p)))

  const submit = async () => {
    if (busy) return
    const lacks = missing(build, placed)
    if (lacks) return setSaid(lacks)
    setBusy(true)
    const result = await call(() => libraryApi.checkExercise({ data: { chapterId, slug: build.slug, given: { pieces: placed } } }))
    setBusy(false)
    if (!result.ok) return setSaid(result.error.message)
    if (result.data.kind !== 'build') return
    setSaid('')
    setCheck(result.data.check)
    if (result.data.check.right) setOpen(true)
  }

  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return
    const field = event.target instanceof HTMLInputElement ? event.target : null
    if (/^[1-9]$/.test(event.key) && singleKeyShortcuts) {
      // Used or not, the number is meant for this exercise and not for another one on the page.
      event.preventDefault()
      if (!open) place(shown[Number(event.key) - 1])
    } else if (event.key === 'Backspace' && !open && (!field || field.value === '')) {
      event.preventDefault()
      takeBack(field ? Number(field.dataset.piece) : placed.at(-1)?.piece)
    } else if (event.key === 'Enter' && !open && (field || event.target === line.current)) {
      event.preventDefault()
      if (!event.repeat) void submit()
    }
  }

  const label = (piece: number) => {
    const p = build.pieces[piece]
    return p ? shownText(p) : ''
  }

  const right = check?.right ?? false
  const whole = missing(build, placed) === null
  // A right form is written as it is listed, whatever its capitals and marks. A wrong one stays as it was typed.
  const formOf = (i: number) => {
    const found = check?.forms.find((f) => f.piece === i)?.check
    return (found?.verdict === 'match' ? found.matched : null) ?? placed.find((p) => p.piece === i)?.form?.trim() ?? build.pieces[i]?.text ?? ''
  }
  const built = sentenceOf(build, placed.map((p) => p.piece), formOf)

  return (
    // The controls inside take the focus; this only listens to what they let through.
    // eslint-disable-next-line jsx-a11y-x/no-noninteractive-element-interactions
    <div ref={box} role="group" aria-label="Sentence to build" onKeyDown={keys}>
      <p className="type-reading">
        <Gloss text={build.gloss} lang="fi" />
      </p>
      {open ? (
        <Solution
          sentence={right ? built : sentenceOf(build)}
          written={right || !whole ? null : built}
          verdict={right ? 'That is right.' : null}
          rule={build.rule.text}
          also={build.orders.map((order) => sentenceOf(build, order)).filter((sentence, i) => (right ? sentence !== built : i > 0))}
          next={next}
        />
      ) : (
        <>
          <div
            ref={line}
            role="group"
            aria-label="Your sentence"
            tabIndex={-1}
            data-quiet-focus
            className="mt-4 flex min-h-target flex-wrap items-end gap-x-2 gap-y-3 border-b border-control pb-3"
          >
            {placed.length === 0 && <p className="self-center type-body text-ink-muted">Your sentence will stand here.</p>}
            {placed.map(({ piece, form }) =>
              form === null ? (
                <Button key={piece} aria-label={`${label(piece)}, take back`} className="px-2" onClick={() => takeBack(piece)}>
                  <span lang="fi" className="type-reading text-ink">
                    {label(piece)}
                  </span>
                </Button>
              ) : (
                <span key={piece} className="flex max-w-full flex-col items-start">
                  <Button aria-label={`${label(piece)}, take back`} className="px-2" onClick={() => takeBack(piece)}>
                    <span lang="fi">{label(piece)}</span>
                  </Button>
                  <input
                    data-piece={piece}
                    aria-label={`The form of ${label(piece)}`}
                    aria-invalid={check?.forms.some((f) => f.piece === piece && f.check.verdict === 'mismatch') || undefined}
                    lang="fi"
                    value={form}
                    size={Math.max(8, label(piece).length + 4)}
                    maxLength={100}
                    readOnly={busy}
                    autoComplete="off"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    onChange={(e) => type(piece, e.target.value)}
                    className="min-h-target max-w-full rounded-sm border border-control bg-elevated px-3 py-2 type-reading"
                  />
                </span>
              ),
            )}
          </div>
          {/* The focus stays on the line when a piece is placed or goes back, so its words are said here. */}
          <p aria-live="polite" lang="fi" className="sr-only">
            {placed.map(({ piece, form }) => form?.trim() || label(piece)).join(' ')}
          </p>
          <div role="group" aria-label="Pieces" className="mt-4 flex flex-wrap gap-3">
            {shown.map((piece, i) =>
              placed.some((p) => p.piece === piece) ? null : (
                <Button key={piece} variant="secondary" aria-keyshortcuts={singleKeyShortcuts ? String(i + 1) : undefined} onClick={() => place(piece)}>
                  <span lang="fi">
                    {label(piece)}
                    {build.pieces[piece]?.form && '…'}
                  </span>
                  {build.pieces[piece]?.form && <span className="sr-only">, needs its form</span>} <Kbd single>{String(i + 1)}</Kbd>
                </Button>
              ),
            )}
          </div>
          <p className="mt-3 type-data text-ink-muted">Put the pieces in order. A word with … is a base form: type the form it needs. A piece goes back when you press it again.</p>
          <div className="mt-4 flex flex-wrap items-center gap-6">
            <Button variant="primary" aria-disabled={busy || missing(build, placed) !== null} onClick={() => void submit()}>
              Check <Kbd onAccent>Enter</Kbd>
            </Button>
            <Button onClick={() => setOpen(true)}>Show answer</Button>
          </div>
        </>
      )}
      <div role="status" className="mt-4 flex max-w-measure flex-col gap-2">
        {said && (
          <p className="type-body">
            <Forms text={said} lang="fi" />
          </p>
        )}
        {!open &&
          check &&
          remarks(check, placed).map((text) => (
            <p key={text} className="type-body">
              <Forms text={text} lang="fi" />
            </p>
          ))}
      </div>
    </div>
  )
}
