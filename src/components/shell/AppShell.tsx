import { Link, useRouterState } from '@tanstack/react-router'
import { BookA, Brain, Layers, PanelLeft, Plus, Settings, Sun } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { DEFAULT_SETTINGS } from '~/lib/shared/scheduling'
import { call } from '../call'
import { CapturePanel } from '../capture/CapturePanel'
import { Dialog } from '../ui/Dialog'
import { KeyboardProvider, useShortcuts } from '../keys/KeyboardProvider'
import { ShortcutsDialog } from '../ShortcutsDialog'
import { onSignInAsked } from '../sign-in'
import { SignInDialog } from '../SignInDialog'
import { studyApi } from '../study-client'
import { applyTheme, followSystemTheme, toggleRail } from '../theme'
import { BUTTON, Button } from '../ui/Button'
import { Kbd } from '../ui/Kbd'
import { RecoveryBanner, RecoveryProvider } from './RecoveryBanner'
import { ApplySettings, HelpContext, SettingsContext } from './settings'

/** A language has no picture of its own that is clear, so Finnish gets its two letters. */
const Letters = ({ children }: { children: string }) => (
  <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center type-data">
    {children}
  </span>
)
const ICON = { size: 18, strokeWidth: 1.5, 'aria-hidden': true, className: 'shrink-0' } as const

const PLACES = [
  { to: '/', label: 'Today', icon: <Sun {...ICON} /> },
  { to: '/finnish', label: 'Finnish', icon: <Letters>FI</Letters> },
  { to: '/words', label: 'Words', icon: <BookA {...ICON} /> },
  { to: '/decks', label: 'Decks', icon: <Layers {...ICON} /> },
  { to: '/memory', label: 'Memory', icon: <Brain {...ICON} /> },
] as const

const RAIL_ITEM =
  'flex min-h-target w-full items-center gap-3 border-l-2 border-transparent px-4 type-ui text-ink-muted pointer-fine:hover:text-ink current:border-fjord current:text-ink'

export function AppShell({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  const [help, setHelp] = useState(false)
  const [signIn, setSignIn] = useState(false)
  useEffect(() => onSignInAsked(setSignIn), [])

  useEffect(() => {
    void call(() => studyApi.getSettings()).then((result) => {
      if (!result.ok) return
      setSettings(result.data)
      applyTheme(result.data.theme)
    })
    return followSystemTheme()
  }, [])

  useEffect(() => {
    document.documentElement.setAttribute('data-single-keys', settings.singleKeyShortcuts ? 'on' : 'off')
  }, [settings.singleKeyShortcuts])

  return (
    <SettingsContext.Provider value={settings}>
     <ApplySettings.Provider
      value={(next) => {
        setSettings(next)
        applyTheme(next.theme)
      }}
    >
      <HelpContext.Provider value={() => setHelp(true)}>
        <RecoveryProvider>
          <KeyboardProvider singleKeys={settings.singleKeyShortcuts}>
            <Frame onHelp={() => setHelp(true)}>{children}</Frame>
            {help && <ShortcutsDialog singleKeys={settings.singleKeyShortcuts} onClose={() => setHelp(false)} />}
            {signIn && <SignInDialog />}
          </KeyboardProvider>
        </RecoveryProvider>
      </HelpContext.Provider>
     </ApplySettings.Provider>
    </SettingsContext.Provider>
  )
}

/** Pages that are a list of links to what was just read. */
const LISTS = ['/finnish', '/words', '/words/doubtful', '/decks']

function Frame({ children, onHelp }: { children: ReactNode; onHelp: () => void }) {
  const reviewing = useRouterState({ select: (s) => s.location.pathname === '/review' })
  const path = useRouterState({ select: (s) => s.location.pathname })
  /** The page the panel was opened over. */
  const [capturingAt, setCapturingAt] = useState<string | null>(null)
  // A link inside the panel leaves it.
  if (capturingAt !== null && capturingAt !== path) setCapturingAt(null)
  const capture = () => {
    // The capture page already is the panel.
    if (path === '/capture') document.querySelector<HTMLElement>('#content [data-first-focus]')?.focus()
    else setCapturingAt(path)
  }

  // After a move to another page, focus goes to its main area. The review places its own.
  const page = useRouterState({ select: (s) => s.resolvedLocation?.pathname })
  const last = useRef(page)
  useEffect(() => {
    if (last.current !== undefined && page !== last.current && page !== '/review') {
      // Back in a list, focus goes to the row that was opened, so that the next one is one key away.
      const row = page && LISTS.includes(page) ? document.querySelector<HTMLElement>(`#content li a[href="${CSS.escape(last.current)}"]`) : null
      if (row) row.focus()
      else document.getElementById('content')?.focus({ preventScroll: true })
    }
    last.current = page
  }, [page])

  useShortcuts((command) => {
    if (command.type === 'help') onHelp()
    else if (command.type === 'capture') capture()
    else if (command.type === 'rail') {
      if (!reviewing) toggleRail()
    } else return false
    return true
  })

  return (
    <div data-review={reviewing ? '' : undefined} className="flex min-h-dvh flex-col lg:flex-row">
      <a
        href="#content"
        className="sr-only bg-elevated type-ui focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-20 focus:rounded-sm focus:px-4 focus:py-3"
      >
        Skip to content
      </a>

      <nav
        aria-label="Main"
        className="sticky top-0 hidden h-dvh w-rail shrink-0 flex-col border-r border-border bg-surface py-4 lg:flex slim:w-rail-slim"
      >
        <p className="mb-4 px-5 type-heading slim:sr-only">Vire</p>
        <ul className="flex flex-col">
          {PLACES.map(({ to, label, icon }) => (
            <li key={to}>
              <Link to={to} className={RAIL_ITEM} title={label}>
                {icon}
                <span className="slim:sr-only">{label}</span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="mt-4 border-t border-border pt-4">
          <button type="button" onClick={capture} className={RAIL_ITEM} title="Capture" aria-keyshortcuts="N Meta+K Control+K">
            <Plus size={18} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
            <span className="flex-1 text-left slim:sr-only">Capture</span>
            <span className="slim:hidden">
              <Kbd single>N</Kbd>
            </span>
          </button>
        </div>
        <div className="mt-auto">
          <Link to="/settings" className={RAIL_ITEM} title="Settings">
            <Settings size={18} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
            <span className="slim:sr-only">Settings</span>
          </Link>
          <button type="button" onClick={onHelp} className={RAIL_ITEM} aria-label="Keyboard shortcuts">
            <span aria-hidden="true" className="w-5 shrink-0 text-center type-data">
              ?
            </span>
            <span className="text-left slim:sr-only">Shortcuts</span>
          </button>
          {!reviewing && (
            <button type="button" onClick={toggleRail} className={RAIL_ITEM} aria-label="Narrow or widen the side rail" aria-keyshortcuts="[">
              <PanelLeft size={18} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
              <span className="flex-1 text-left slim:sr-only">Narrow</span>
              <span className="slim:hidden">
                <Kbd single>[</Kbd>
              </span>
            </button>
          )}
        </div>
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <RecoveryBanner />
        {!reviewing && (
          <header className="flex flex-wrap items-center justify-between border-b border-border px-5 py-2 lg:hidden">
            <span className="type-heading">Vire</span>
            <span className="flex flex-wrap items-center gap-x-4">
              <Link to="/settings" className={BUTTON.quiet}>
                Settings
              </Link>
              <Button variant="secondary" onClick={capture}>
                <Plus size={18} strokeWidth={1.5} aria-hidden="true" />
                Capture
              </Button>
            </span>
          </header>
        )}
        {children}
        {capturingAt === path && (
          <Dialog title="Capture" onClose={() => setCapturingAt(null)}>
            <CapturePanel />
          </Dialog>
        )}
        {!reviewing && (
          <nav aria-label="Main" className="@container sticky bottom-0 z-10 mt-auto border-t border-border bg-canvas pb-safe lg:hidden">
            <ul className="grid grid-cols-5 px-1 sm:px-3 cramped:grid-cols-3">
              {PLACES.map(({ to, label, icon }) => (
                <li key={to} className="min-w-0">
                  <Link
                    to={to}
                    className="flex min-h-target flex-col items-center justify-center gap-1 border-t-2 border-transparent px-1 py-2 text-center type-hint text-ink-muted underline-offset-4 cramped:border-t-0 cramped:py-1 sm:min-h-16 sm:type-ui current:border-fjord current:text-ink cramped:current:underline"
                  >
                    <span className="cramped:hidden">{icon}</span>
                    <span>{label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </div>
    </div>
  )
}
