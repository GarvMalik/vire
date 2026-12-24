import type { Settings } from '~/lib/shared/scheduling'

export type ThemeChoice = Settings['theme']
export const THEME_KEY = 'vire-theme'
export const RAIL_KEY = 'vire-rail'

/**
 * Runs in the document head before first paint. It goes through the router's `head().scripts`, so
 * it carries the request's CSP nonce like Start's own scripts.
 */
export const THEME_SCRIPT = `(function(){var d=document.documentElement,t=null,r=null;try{t=localStorage.getItem('${THEME_KEY}');r=localStorage.getItem('${RAIL_KEY}')}catch(e){}if(t!=='light'&&t!=='dark')t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';d.setAttribute('data-theme',t);if(r==='slim')d.setAttribute('data-rail','slim');var sync=function(){var bg=getComputedStyle(d).backgroundColor;if(!bg||bg==='transparent'||/,\\s*0\\)$/.test(bg))return;var m=document.querySelector('meta[name="theme-color"]');if(!m){m=document.createElement('meta');m.name='theme-color';document.head.appendChild(m)}m.setAttribute('content',bg)};sync();window.addEventListener('DOMContentLoaded',sync,{once:true});window.addEventListener('load',sync,{once:true})})()`

/** Keeps `<meta name="theme-color">` aligned with the active `--color-canvas` token in both themes. */
export function syncThemeColor() {
  if (typeof document === 'undefined') return
  const bg = getComputedStyle(document.documentElement).backgroundColor
  if (!bg || bg === 'transparent' || /,\s*0\)$/.test(bg)) return
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (!meta) {
    meta = document.createElement('meta')
    meta.name = 'theme-color'
    document.head.appendChild(meta)
  }
  meta.content = bg
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Private windows may refuse storage. The choice then lasts until reload.
  }
}

/** Saves the choice and applies it. `system` follows the operating system. */
export function applyTheme(choice: ThemeChoice) {
  write(THEME_KEY, choice)
  const dark = choice === 'dark' || (choice === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light')
  syncThemeColor()
}

export function followSystemTheme(): () => void {
  const query = window.matchMedia('(prefers-color-scheme: dark)')
  const update = () => {
    const saved = read(THEME_KEY)
    if (saved !== 'light' && saved !== 'dark') applyTheme('system')
  }
  query.addEventListener('change', update)
  return () => query.removeEventListener('change', update)
}

export function toggleRail() {
  const root = document.documentElement
  const slim = root.getAttribute('data-rail') !== 'slim'
  if (slim) root.setAttribute('data-rail', 'slim')
  else root.removeAttribute('data-rail')
  write(RAIL_KEY, slim ? 'slim' : 'wide')
}
