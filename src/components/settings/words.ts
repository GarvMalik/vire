/** What the memory settings, import and backups say. Pure. */
import type { FitReport, Optimiser } from '~/lib/shared/memory'
import type { BackupView, ImportPreview } from '~/lib/shared/transfer'
import { count, plural } from '../memory/figures'

export const when = (ms: number) =>
  new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export function offerWords({ usable, offered, nextAt }: Optimiser): string {
  const studied = `${plural(usable, 'usable review')}, of cards studied on two days or more.`
  if (offered) return `There ${usable === 1 ? 'is' : 'are'} ${studied} Weights can be fitted to them.`
  return `There ${usable === 1 ? 'is' : 'are'} ${studied} ${usable < 300 ? 'Fitting is offered at 300.' : `The next fit is offered at ${count(nextAt)}.`}`
}

export const fitWords = ({ recommended }: FitReport) =>
  recommended
    ? 'The fitted weights are better on both measures.'
    : 'The fitted weights are not better on both measures. Keeping the current weights is recommended.'

export const measure = (n: number) => n.toFixed(4)

export function addedWords({ notes, cards, reviews, collections }: ImportPreview['add']): string {
  return [plural(notes, 'item'), plural(cards, 'card'), plural(reviews, 'review'), plural(collections, 'chapter or deck', 'chapters and decks')].join(', ')
}

export const addsNothing = ({ notes, cards, reviews, collections }: ImportPreview['add']) => notes + cards + reviews + collections === 0

const REASONS: Record<string, string> = {
  migration: 'Made before an update of the app',
  restore: 'Made before a restore',
  import: 'Made before an import',
  weights: 'Made before a change of weights',
  'due-dates': 'Made before due dates were moved',
  content: 'Made before an update of the course',
  manual: 'Made by you',
}

export function backupKind({ kind, name }: Pick<BackupView, 'kind' | 'name'>): string {
  if (kind === 'daily') return 'Daily copy'
  if (kind === 'start') return 'Copy from the last start or close'
  const reason = Object.keys(REASONS).find((r) => name.includes(`-${r}`))
  return (reason && REASONS[reason]) || 'Made before a change'
}

export const newerWords = (newer: number) =>
  newer === 0
    ? 'No reviews are newer than this copy.'
    : `${plural(newer, 'review')} ${newer === 1 ? 'is' : 'are'} newer than this copy and will no longer be in use.`

export const restoreLabel = (newer: number) => (newer === 0 ? 'Restore this copy' : `Restore and set aside ${plural(newer, 'review')}`)
