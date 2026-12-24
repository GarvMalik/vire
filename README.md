# Vire

A keyboard-first study app for one person: precise English at C1 to C2, and Finnish, both standard (*kirjakieli*) and spoken (*puhekieli*). The Finnish course is strong from A1 through B1 and introduces B2 to C1. It runs on your own Mac and keeps everything in one file there. No account is needed, and no network unless you use an AI service, a cloud voice or a link.

It comes with 74 Finnish grammar chapters, eleven Finnish packs, among them the basic words and short everyday conversations, and seven English packs: precise English at C1 to C2, idioms, C1 phrases, British, American and Gen Z slang, and rare finds.

## Start

You need macOS, [Git](https://git-scm.com) and [pnpm](https://pnpm.io/installation) 12. pnpm fetches the right version of Node by itself.

```bash
pnpm install
```

```bash
pnpm build
```

```bash
pnpm start
```

Then open <http://127.0.0.1:4310>. Only this Mac can reach that address; see below for your phone. Stop the app with Control and C in the same window.

To look around without touching your real data, use `pnpm demo` instead of `pnpm start`. It opens on <http://127.0.0.1:4311> and keeps its data in `.data-dev`.

**To update:** stop the app, get the new version, then run `pnpm install`, `pnpm build` and `pnpm start` again. A copy of your data is saved before the database changes.

## On your phone

Vire stays on your Mac, and your phone opens it through [Tailscale](https://tailscale.com), a private network between your own devices. It is free for personal use. Your reviews stay in one place, so the phone and the Mac always show the same thing. The Mac must be on, awake and running Vire.

1. Stop Vire and run `pnpm build`, so that no version without the password check is running. Install Tailscale on the Mac and on the phone, and sign in to the same account on both.
2. In Tailscale's admin page, under DNS, turn on MagicDNS and HTTPS certificates. This publishes the name of your Mac and of your private network in a public list, so give the Mac a name that says nothing about you.
3. Find the Mac's address, which looks like `mac.example.ts.net`, in the Tailscale app. Then choose a password for Vire. Use your own address in this command:

```bash
pnpm phone on mac.example.ts.net
```

4. Pass the address on to Vire. Only devices in your Tailscale network can reach it, so do not share the Mac there or invite others:

```bash
tailscale serve --bg 4310
```

   If the terminal does not know `tailscale`, the Mac app has a setting that installs the command.

5. Start Vire with `pnpm start`, and open `https://` and your address on the phone. In Safari, Share and then Add to Home Screen gives it an icon.

From then on Vire asks for the password on every device, the Mac too, and again after 30 days. After five wrong passwords it accepts none for 15 minutes. Settings, Other devices, signs a device out, or all of them. If you forget the password, set a new one with the same command.

To stop: `pnpm phone off`, then `tailscale serve --https=443 4310 off`. `pnpm phone` alone says whether it is on. A browser that has opened the address remembers for a year to use HTTPS there.

Do not use `tailscale funnel`: that would put the address on the public internet.

## Keys

Press `?` anywhere in the app for the whole list.

| Key | Does |
|---|---|
| `Space` | Start, show the answer |
| `1` `2` `3` `4` | Again, Hard, Good, Easy |
| `Z` | Undo |
| `A`, `Shift` and `A` | Play, play slowly |
| `R` | Standard or spoken Finnish |
| `N`, or `⌘` and `K` | Capture a word, sentence or link |
| `E` | Edit the card |
| `D` | Mark as doubtful |

Single-key shortcuts can be switched off in Settings.

## AI and voices (optional)

Studying, search, answer checking, your own cards and backups all work without this. A key adds suggestions when you capture something, and cloud voices.

```bash
cp .env.example .env
```

Open `.env` in a text editor, fill in only what you want to use, and start the app again. Keys stay on the server side of the app and are never sent to the browser. Git ignores `.env`: never put a key in another file. The services charge for use, and they receive the text that you ask them about.

| For | Fill in |
|---|---|
| Suggestions | `VIRE_AI_PROVIDER` (`anthropic`, `openai` or `google`) and that provider's key |
| Cloud voices | `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION`, or `ELEVENLABS_API_KEY` |

English items are read in the accent they belong to, where a voice for it exists. To hear 30 test clips of the voices you have, run `pnpm exec tsx --env-file-if-exists=.env scripts/audio-audition.ts` and open the page it names.

Without a cloud voice, the app uses the Mac's Finnish voice, Satu. If you have not got it, add it in System Settings, under Accessibility, in the settings for spoken content.

## Your data

Everything is in `~/Library/Application Support/Vire`. This folder is **not** in Git and not on GitHub, so include it in your own backup, such as Time Machine.

The app saves a checked copy each day and before every import, restore or update. It keeps the last 14 daily copies, and the others for 90 days. These copies are on the same disk: they help against mistakes, not against a lost or broken Mac.

**Restore:** Settings, then Backups. It first says how many newer reviews would go. If the app does not start, stop it and use the terminal:

```bash
pnpm backups
```

```bash
pnpm restore <file>
```

The second command only shows what would happen. Add `--yes` to do it. Both work on the profile in use. Add `--profile=<id>` for another one.

**Move to another Mac:** Settings, Export, JSON. On the other Mac, Settings, Import. Schedules and history come along.

After many years the export can be too large to import (above about 140,000 reviews). Then copy the newest file from the `backups` folder to the other Mac, stop Vire there, and run `pnpm restore` with the path of that file.

**Bring your own words:** in Settings, Import, there are two files to download. Give *Instructions for an AI* and your own file to an AI chat, and it makes a CSV file that fits. Or write the words into the *Template* yourself. Then choose the CSV file under Import. Look through what an AI made: it can be wrong.

**Other formats:** Markdown for reading, CSV for spreadsheets, and text for Anki. Import reads CSV files and Anki decks exported as text, but not `.apkg` files.

## How far to trust the Finnish

A Finnish word analyser checked that the written forms exist, and a second AI read most of the sentences. No Finnish speaker has read the course yet. Items that say *not read yet* have had no second reader that counts, and the filter *Reading* on Finnish, Words and Decks lists them. If something looks wrong, press `D`.

Do you know someone who speaks Finnish? This makes a page they can fill in without the app. Their answers come back as a file, and the lines at its top go into `curriculum/reading-log.txt`.

```bash
pnpm exec tsx scripts/reading-sheet.ts --unread
```

Add part of a file name, such as `health`, for a shorter one.

## For development

| Command | Does |
|---|---|
| `pnpm dev` | Development server on development data |
| `pnpm check` | Types, code style, unit tests, design rules and content, all at once |
| `pnpm build`, then `pnpm test:e2e` | Browser tests on the built app, with temporary data. The first time, run `pnpm exec playwright install chromium` |
| `pnpm test:build` | Starts the built app and checks that it answers |
| `pnpm content:compose` | Makes `src/content` from `curriculum/` |

Do not run `pnpm build` while the app is running from the same folder: it replaces the files the app is using.

The rules of the project are in [CLAUDE.md](CLAUDE.md), the requirements in [specs/requirements.md](specs/requirements.md), the design in [DESIGN.md](DESIGN.md), and the latest audit in [docs/qa-report.md](docs/qa-report.md).
