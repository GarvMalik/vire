/** A key hint. Hidden on touch screens, and single keys are hidden when they are switched off. */
export function Kbd({ children, single = false, onAccent = false }: { children: string; single?: boolean; onAccent?: boolean }) {
  return (
    <kbd
      aria-hidden="true"
      className={`type-hint pointer-coarse:hidden ${onAccent ? 'text-on-accent' : 'text-ink-subtle'} ${single ? 'single-off:hidden' : ''}`}
    >
      {children}
    </kbd>
  )
}
