import type { ReactNode } from 'react'
import { Back, type Above } from './Back'

/** A reading page: one column, left edge aligned, at most the sheet's width. `under`: the page above it, for every page that is not in the main navigation. */
export function Page({ title, aside, under, children }: { title: ReactNode; aside?: ReactNode; under?: Above; children: ReactNode }) {
  return (
    <main id="content" tabIndex={-1} data-quiet-focus className="mx-auto w-full max-w-sheet flex-1 px-5 py-8 lg:px-12 lg:py-16">
      {under && <Back to={under} />}
      <div className="mb-8 flex flex-wrap items-baseline justify-between gap-x-4">
        <h1 className="type-title">{title}</h1>
        {aside}
      </div>
      {children}
    </main>
  )
}

export function PlainPage({ title, children }: { title: string; children: string }) {
  return (
    <Page title={title}>
      <p className="max-w-measure type-body text-ink-muted">{children}</p>
    </Page>
  )
}
