---
trigger: glob
globs:
  - "curriculum/**"
  - "src/content/**"
  - "src/lib/audio/**"
  - "src/server/audio*"
  - "scripts/compose-content.*"
  - "scripts/validate-finnish.*"
---

# Curriculum & Audio Pipeline Rules

1. **Source of truth:** Edit files in `curriculum/` and run `pnpm content:compose` + `pnpm content:check`. Never hand-edit generated JSON under `src/content/chapters/` or `src/content/packs/`.
2. **Minimum Information Principle:** Exclude classroom bingo, partner interviews, Moodle logistics, and bare paradigm conjugation tables. Prefer atomic contextual clozes and minimal-pair contrast cards.
3. **Voikko verification & server isolation:** Validate all written Finnish forms with Voikko before shipping. Keep `@yongsk0066/voikko` strictly server-side; never import it from client components.
4. **Register neutrality:** `kirjakieli` and `yleispuhekieli` are registers, not right/wrong. Tag Tampere/Häme dialect forms as receptive/listening recognition only.
5. **Preserve existing packs:** Keep all 18 live packs (including the 6 English packs added in commit `26a5af0`) intact; add new content additively with stable `content_key` values so `syncContent` remains idempotent.
6. **Audio pipeline:** Never use retired OpenAI TTS models (`tts-1`, `tts-1-hd`, `gpt-4o-mini-tts`). Use SHA-256 content-hash caching with Azure Neural (`fi-FI-NooraNeural`, `fi-FI-HarriNeural`, `fi-FI-SelmaNeural`), ElevenLabs, optional external Piper, and macOS `say` / browser offline fallbacks.
