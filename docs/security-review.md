# Security and data-loss review (T5.2)

2026-12-23. A read-only reviewer that had not built the app looked at all of it: requests, imports, fetched links, model calls, backups, migrations, secrets and dependencies. The setting is one person on their own Mac, with the server on `127.0.0.1`. The attackers are another web page, pasted or fetched text, an imported file, a badly behaved model, and accidents.

**Found: no P0, no P1, six P2, nine P3.** No path that was tried loses a saved review, leaks a key, or lets a web page read or change anything.

| # | Finding | What was done |
|---|---|---|
| 1, P2 | On a full disk the app stopped with a general error and advised restoring an older copy | It says that the disk is full and the reviews are safe, and never advises a restore for this |
| 2, P2 | An import could change the settings of a used app without saying so | Settings are left alone. In a fresh app they are taken over, and the preview says so |
| 3, P2 | An export of more than about 140,000 reviews cannot be imported | The limit stays. The message and the README give the way that has no limit: moving a backup copy |
| 4, P2 | A damaged capture in an imported file hid all open captures | The import refuses it, and one unreadable capture no longer hides the rest |
| 5, P2 | After a crash, two starts at the same moment could both get the data folder; a reused process number could block a start | The lock is now a transaction on `lock.db`, which the system releases when the process ends |
| 6, P2 | REQ-019 and REQ-014 disagreed about captured text in exports | REQ-019 corrected |
| 7, P3 | No limit on the size of a request | 413 above 450 MB, before the body is read |
| 8, P3 | Text after `;` could start a formula in a spreadsheet with Finnish settings | Escaped on export, undone on import |
| 9, P3 | Voice programs were given the API keys | They get seven harmless variables only |
| 10, P3 | A bad migration was found out only after it had changed the database | It runs on a copy first |
| 11, P3 | `NITRO_HOST` could override the loopback address | `start` and `demo` set it |
| 12, P3 | `pnpm backups` and `restore` did not read `.env` | They do |
| 13, P3 | Reading a session can close one whose day is over, by GET | Harmless; written down in architecture section 9 |
| 14, P3 | Markdown exports could hold images that a viewer would fetch | Escaped |
| 15, P3 | `.gitignore` did not cover `*.sqlite` | It does, except for the test fixture |

**The same reviewer then checked the fixes** and found no way to lose data, two P2 and seven P3. All are fixed: of several starts at the same moment one now always wins; a full disk is also named during a restore; a folder without write access is named; a card whose text says "disk is full" is not taken for one; a busy database is not taken for a bad update; escaping covers quotes in front of a formula, and backslashes in Markdown.

**Do not start a build from before 2026-12-23 and a newer one on the same data at the same moment,** right after a crash. Started one after the other, the second is refused.

**Known and accepted:** `pnpm audit` names one moderate advisory, GHSA-67mh-4wv8-2f99, in an old `esbuild` that `drizzle-kit` brings along. It concerns a development server that is not used here.

**Not checked:** whether Safari sends `Sec-Fetch-Site` to loopback addresses (if not, another page could start a download, but not read it), real AI providers and voice services, a DNS answer that changes in the middle of a request, a power cut, and a disk that is really full: the tests imitate one.
