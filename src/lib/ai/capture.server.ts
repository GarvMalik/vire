/** Quick capture: recognise, find duplicates, enrich, check, accept. Nothing is studied until accepted. */
import { loadAnalyzer } from '~/lib/nlp/finnish-analyzer'
import { CAPTURE_LIMIT, type AcceptInput, type AnalysisPrefill, type CaptureKind, type CaptureView, type Suggestion } from '~/lib/shared/capture'
import type { Track } from '~/lib/shared/card'
import type { NoteView } from '~/lib/shared/library'
import { fail, type Result } from '~/lib/shared/result'
import { FetchError, fetchLink } from '~/server/fetch-link.server'
import { enrich, EnrichError } from './enrich.server'
import type { Models } from './provider.server'
import { isFinnish, isLink, linkUrl, recognise } from './recognise'

export const NO_KEY = 'No AI key is set up, so fill in the form yourself.'

type Fields = {
  text: string
  kind: CaptureKind
  track: Track
  lemmas: string[]
  analysis?: AnalysisPrefill | null
  source?: string | null
  link: CaptureView['link']
  status: CaptureView['status']
  message: string | null
}

/** What this needs from the database (src/db/capture-service.server.ts). */
export type CaptureStore = {
  create(input: Fields, now: number): Promise<Result<CaptureView>>
  update(change: { id: string; suggestions?: Suggestion[] } & Partial<Fields>, now: number): Promise<Result<CaptureView>>
  get(input: { id: string }, now: number): Promise<Result<CaptureView>>
  open(now: number): Promise<Result<CaptureView[]>>
  discard(input: { id: string }, now: number): Promise<Result<null>>
  accept(input: AcceptInput, now: number): Promise<Result<NoteView[]>>
}

export type CaptureDeps = {
  store: CaptureStore
  models: () => Models | null
  fetchPage?: typeof fetchLink
  now?: () => number
}

export function createCaptureService({ store, models, fetchPage = fetchLink, now = Date.now }: CaptureDeps) {
  /** One request per capture at a time. Discarding or sending again cancels the one in flight. */
  const running = new Map<string, AbortController>()
  const cancel = (id: string) => {
    running.get(id)?.abort()
    running.delete(id)
  }
  const analyser = () => loadAnalyzer().catch(() => null)

  return {
    async recognise({
      text,
      kind,
      id,
      inbox,
      source,
    }: {
      text: string
      kind: CaptureKind | null
      id: string | null
      inbox?: boolean | undefined
      source?: string | null | undefined
    }): Promise<Result<CaptureView>> {
      if (kind === 'link' && !isLink(text)) return fail('invalid', 'That is not a web address.')
      const found = recognise(text, await analyser(), kind)
      const usable = models() !== null
      const fields: Fields = {
        text,
        ...found,
        source: source ?? null,
        link: found.kind === 'link' ? { url: linkUrl(text), title: null } : null,
        status: inbox ? 'recognised' : usable ? 'recognised' : 'manual',
        message: inbox ? null : usable ? null : NO_KEY,
      }
      if (id === null) return store.create(fields, now())
      cancel(id)
      return store.update({ id, ...fields, suggestions: [] }, now())
    },

    async enrich({ id }: { id: string }): Promise<Result<CaptureView>> {
      const read = await store.get({ id }, now())
      if (!read.ok) return read
      const view = read.data
      const available = models()
      if (!available) return store.update({ id, status: 'manual', message: NO_KEY }, now())

      cancel(id)
      const controller = new AbortController()
      running.set(id, controller)
      const { signal } = controller
      /** A request that has been replaced or discarded writes nothing. */
      const current = () => running.get(id) === controller
      try {
        const analyzer = await analyser()
        let { text, kind } = view
        let link = view.link
        if (kind === 'link') {
          const url = link?.url ?? linkUrl(text)
          const page = await fetchPage(url, { signal })
          link = { url, title: page.title }
          text = page.text.slice(0, CAPTURE_LIMIT)
          kind = isFinnish(text, analyzer) ? 'fi-text' : 'en-item'
        }
        const suggestions = await enrich({ kind, text, models: available, analyzer, signal })
        if (!current()) return await store.get({ id }, now())
        return await store.update({ id, status: 'ready', message: null, link, suggestions }, now())
      } catch (error) {
        if (!current()) return await store.get({ id }, now())
        const message = error instanceof EnrichError || error instanceof FetchError ? error.message : 'That did not work. Your text is kept; send it again.'
        return await store.update({ id, status: 'failed', message }, now())
      } finally {
        if (current()) running.delete(id)
      }
    },

    accept(input: AcceptInput): Promise<Result<NoteView[]>> {
      cancel(input.id)
      return store.accept(input, now())
    },

    async discard({ id }: { id: string }): Promise<Result<null>> {
      cancel(id)
      return store.discard({ id }, now())
    },

    listOpen: (): Promise<Result<CaptureView[]>> => store.open(now()),
  }
}
