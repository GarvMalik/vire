---
name: vire-browser-audit
description: Visual and interaction browser verification procedure for Vire at 390x844 and 1440x900 in Light and Dark modes.
---

# Vire Browser Visual & Accessibility Audit

Use Playwright and Antigravity's browser verification at both viewports in Light and Dark modes:

1. **Viewports & themes:**
   - Mobile: `390x844` (Light + Dark)
   - Desktop: `1440x900` (Light + Dark)
2. **Routes to inspect:**
   - `/`, `/review`, `/finnish`, `/words`, `/decks`, `/memory`, `/leeches`, `/capture`, `/settings`, plus active Recovery Mode banner and Reset confirmation dialog.
3. **Mandatory checks:**
   - Zero horizontal overflow (`document.documentElement.scrollWidth <= document.documentElement.clientWidth`).
   - Zero `@axe-core/playwright` violations with tags `['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']`.
   - Pointer target boxes: `>= 28x28px` desktop, `>= 44x44px` mobile (specifically verify the search clear button).
   - Keyboard-only Tab/Shift+Tab/Escape focus order and 200% zoom no-clipping check on `/review`, `/settings`, and confirmation dialogs.
   - Visual Nordic editorial check: hairline rows, crisp Newsreader/Plex hierarchy, no un-tokenized colors, no occluded focus rings.
