---
trigger: glob
globs:
  - "src/lib/srs/**"
  - "src/db/study-service*"
  - "src/db/memory-service*"
  - "src/db/leech-service*"
  - "src/db/optimise-*"
---

# SRS Engine & FSRS-7 Rules

1. **Pure scheduling modules:** `src/lib/srs/**` must never read the system clock, `Math.random()`, or the database. Pass `now` and deterministic seeds explicitly.
2. **Use `S90` for memory thresholds:** In FSRS-7, raw `stability` is not days to 90% recall. Always call `scheduler.s90(state)` (`model.nextInterval(state, 0.9)`).
3. **Fractional persistence:** Keep `stability`, `stability_fast`, `difficulty`, and `scheduled_days` as floating-point `REAL` values without integer flooring.
4. **Cold-start guardrails:** Initialize `DefaultScheduler` with `version: 'FSRS-7'`, `allowModelOverride: false`, `enableShortTerm: true`, `learningSteps: ['1m', '10m']`, `relearningSteps: ['10m']`, `graduatingInterval: 1`, `enableFuzz: true`, plus bounded cold-start graduation intervals when default weights are active.
5. **Safe optimizer invocation:** Always pass `modelVersion: 'FSRS-7'` to `@open-spaced-repetition/binding`, never call `computeOptimalSteps` under FSRS-7, filter training logs to the active `study_epochs.id`, and gate weight adoption behind held-out evaluation.
6. **Queue ergonomics:** Enforce same-day sibling burying, mature sibling due-date dispersion, intra-language interleaved due review (zero adjacent same-chapter due cards when 3+ chapters are due), and calm language micro-blocks.
