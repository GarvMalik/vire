import { HeadContent, Link, Outlet, Scripts, createRootRoute } from '@tanstack/react-router'
import newsreader from '@fontsource-variable/newsreader/files/newsreader-latin-opsz-normal.woff2?url'
import plexSans from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2?url'
import { AppShell } from '~/components/shell/AppShell'
import { Page } from '~/components/shell/Page'
import { THEME_SCRIPT } from '~/components/theme'
import { BUTTON } from '~/components/ui/Button'
import appCss from '~/styles/app.css?url'

const preload = (href: string) => ({ rel: 'preload', as: 'font', type: 'font/woff2', href, crossOrigin: 'anonymous' as const })

export const Route = createRootRoute({
  head: ({ matches }) => ({
    // Each route names itself. At an address with no route, only the root matches.
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: matches.length === 1 ? 'Page not found · Vire' : 'Vire' },
    ],
    links: [preload(newsreader), preload(plexSans), { rel: 'stylesheet', href: appCss }, { rel: 'icon', href: '/icon.svg', type: 'image/svg+xml' }, { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' }, { rel: 'manifest', href: '/manifest.webmanifest' }],
    scripts: [{ children: THEME_SCRIPT }],
  }),
  component: Root,
  notFoundComponent: NotFound,
})

function Root() {
  return (
    // The head script sets the theme on <html> before React takes over.
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <AppShell>
          <Outlet />
        </AppShell>
        <Scripts />
      </body>
    </html>
  )
}

function NotFound() {
  return (
    <Page title="Page not found" under="/">
      <p className="type-body text-ink-muted">There is nothing at this address.</p>
      <Link to="/" className={`${BUTTON.secondary} mt-6`}>
        Go to Today
      </Link>
    </Page>
  )
}
