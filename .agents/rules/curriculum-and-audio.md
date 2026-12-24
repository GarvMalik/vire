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

1. **Source of truth & provenance:** Edit files in `curriculum/` and run `pnpm content:compose` + `pnpm content:check`. Never hand-edit generated JSON under `src/content/chapters/` or `src/content/packs/`. Default all newly authored items to `needs-review`; never write a `person` entry in `curriculum/reading-log.txt` without real human sign-off.
2. **Minimum Information Principle:** Exclude classroom bingo, partner interviews, Moodle logistics, and bare paradigm conjugation tables. Prefer atomic contextual clozes, minimal-pair contrast cards, and sentence-level listening cards (`audio:` on `> listen` cards when spoken text differs from `answer.display`).
3. **Voikko verification & server isolation:** Validate all written Finnish forms with Voikko before shipping. Keep `@yongsk0066/voikko` strictly server-side; never import it from client components.
4. **Register neutrality:** `kirjakieli` and `yleispuhekieli` are registers, not right/wrong. Tag Tampere/Häme dialect forms as receptive/listening recognition only.
5. **Preserve existing packs:** Keep all 22 live packs (all 18 baseline packs including the 6 original English packs plus the 4 Phase 7.5 Batch 1 thematic sub-packs) intact; add new content additively with stable `content_key` values so `syncContent` remains idempotent.
6. **Audio pipeline:** Never use retired OpenAI TTS models (`tts-1`, `tts-1-hd`, `gpt-4o-mini-tts`). Use SHA-256 content-hash caching with Azure Neural (`fi-FI-NooraNeural`, `fi-FI-HarriNeural`, `fi-FI-SelmaNeural`, and region-aware English voices `en-GB`, `en-US`, `en-AU`), ElevenLabs, optional external Piper, and macOS `say` / browser offline fallbacks.
