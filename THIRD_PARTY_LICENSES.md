# Third-Party Licenses & Attribution

Vire is a personal local-first study application. Below are the key third-party packages, linguistic resources, and optional external tools used by Vire, along with their upstream licenses and architectural boundaries.

## Linguistic Analysis & Dictionary Data

| Component | Package / Source | License | Usage & Boundary in Vire |
|---|---|---|---|
| **Voikko Finnish Analyzer** | `@yongsk0066/voikko` (0.4.0) / upstream `corevoikko` & `libvoikko` | Repository: **GPL-3.0+**; `libvoikko` code: tri-licensed **MPL-1.1 / GPL-2.0+ / LGPL-2.1+** | Strictly server-side Node execution (`src/lib/nlp/finnish-analyzer.ts`) and build-time curriculum scripts. Never bundled into client browser assets (enforced by `scripts/smoke-build.mjs`). |
| **Voikko Finnish VFST Dictionary (`voikko-fi`)** | Bundled inside `@yongsk0066/voikko` | **GPL-2.0+** (copyleft; no MPL or LGPL option) | Isolated strictly to the local Node server process via `nitro.traceDeps`. If Vire is ever distributed or hosted beyond personal local use, GPL-2.0+ / GPL-3.0+ obligations apply to the server distribution. |
| **Kotus *Nykysuomen sanalista*** | Kotimaisten kielten keskus (Institute for the Languages of Finland), updated 2024-04-30 (`https://kotus.fi/sanakirjat/kielitoimiston-sanakirja/nykysuomen-sana-aineistot/nykysuomen-sanalista/`) | **CC BY 4.0** (Creative Commons Attribution 4.0 International) | Static Finnish lexical and inflection reference metadata. Vire avoids non-commercial/no-derivatives wordlists such as CSC `taajuussanasto9996` (CC BY-NC-ND 1.0). |
| **UralicNLP** (dev-only) | `uralicnlp` (1.0.2, devDependency) | Library: **Apache-2.0**; Finnish Omorfi/FINCG models: **GPL-3.0** | Used strictly in offline content verification scripts, never imported in runtime application code. |

## Optional External Speech Tools

| Component | Source | License | Usage & Boundary in Vire |
|---|---|---|---|
| **Piper TTS** (optional) | `OHF-Voice/piper1-gpl` (`fi_FI-harri-medium` dataset CC0) | **GPL-3.0-or-later** | Not bundled with Vire. Invoked only as an optional user-installed external CLI process (`src/lib/audio/local.server.ts`) if present on the local machine. |

## Core Runtime Libraries

| Component | Package | License |
|---|---|---|
| TanStack Start / Router / Query | `@tanstack/react-start`, `@tanstack/react-router`, `@tanstack/react-query` | MIT |
| Nitro | `nitro` | MIT |
| React | `react`, `react-dom` | MIT |
| Drizzle ORM & SQLite Client | `drizzle-orm`, `@libsql/client` | Apache-2.0 / MIT |
| Spaced Repetition Engine | `ts-fsrs`, `@open-spaced-repetition/binding` | MIT |
| AI SDK | `ai`, `@ai-sdk/anthropic`, `@ai-sdk/openai`, `@ai-sdk/google` | Apache-2.0 |
| Typography & Icons | `@fontsource-variable/newsreader` (OFL-1.1), `@fontsource/ibm-plex-sans` (OFL-1.1), `@fontsource/ibm-plex-mono` (OFL-1.1), `lucide-react` (ISC) | OFL-1.1 / ISC |
| Styling & Validation | `tailwindcss`, `zod` | MIT |
