---
trigger: glob
globs:
  - "src/styles/**"
  - "src/components/**"
  - "src/routes/**"
  - "DESIGN.md"
  - "scripts/audit-ui.mjs"
---

# Nordic Editorial UI Craft & WCAG 2.2 AA Rules

1. **Strict `@theme` token wall:** Keep `--color-*: initial;` in `src/styles/tokens.css`. Never introduce hex/rgb/hsl/oklch literals outside `tokens.css` or default Tailwind palette classes. `pnpm audit:ui` must pass with 0 findings.
2. **Hairline ledger layout & integer spacing:** Avoid SaaS card grids. Use integer 4px spacing tokens only (zero fractional half-steps such as `.25`, `.5`, `.75`).
3. **Typography:** Use Newsreader (`type-headword`, `type-title`, `type-heading`, `type-reading`), IBM Plex Sans (`type-body`, `type-ui`), and IBM Plex Mono with `tabular-nums` (`type-data`, `type-hint`). Mark Finnish text with `lang="fi"`.
4. **WCAG 2.2 AA targets & focus:** Every interactive pointer target must be at least `28x28px` on desktop and `44x44px` on mobile, with visible `:focus-visible` outlines that are never obscured by sticky bars.
5. **Motion restraint:** 0ms instant response on review hotkeys (`Space`, `1-4`, next card, search, filter changes). Overlays/drawers under 200ms (`cubic-bezier(0.23, 1, 0.32, 1)`), respecting `prefers-reduced-motion` and `pointer-fine`.
6. **Voice & copy:** Calm, neutral phrasing. No streaks, points, praise, exclamation marks, emoji, or em dashes (`U+2014`).
7. **Inner-page navigation:** Preserve `Back.tsx` (`<Page under="...">`) on all non-top-level screens.
