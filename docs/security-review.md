# Security and data-loss review (T5.2)

## Access from other devices (T5.7), 2026-12-24

The same kind of reviewer, read-only and not the builder, looked at the sign-in of REQ-028: a stranger who can send any request through a proxy, a hostile web page, and the address opened to the internet by mistake. Tried on a real build and on the functions themselves.

**Found before any use: no P0, one P1, two P2, five P3.** No way past the sign-in to data.

| # | Finding | What was done |
|---|---|---|
| A1, P1 | The limit of five wrong passwords could be passed: requests held back and finished newest first carried an older time, which wiped the count | The clock is read when the guess is looked at. The attack is a test |
| A2, P2 | A new password did not end the wait after five wrong ones, though the README gives it as the way out | The count belongs to one password |
| A3, P2 | `pnpm phone` did not read `.env` and could act on another data folder than the app | It reads it, and says when access is off |
| A4, P3 | A session from the local address, which has no HTTPS, was also good from outside | What a session was made for is part of what is hashed |
| A5, P3 | The way back after signing in took addresses with `//` and `..` | Refused. The framework itself answers `//` addresses with a redirect before the guard; no data is in it |
| A6, P3 | Recordings stayed in the browser after signing out | The browser is told to drop them. Unsaved capture text stays, and Settings says so |
| A7, P3 | The command and the app could overwrite each other's change in the same instant | The command looks again and repeats. `sign-out`, left out at first, does so too |
| A8, P3 | The README did not say to stop an older build first, and its way to turn Tailscale off was too broad | Corrected |

The reviewer checked the fixes: all hold. The repeat of `sign-out` in A7 came after that check, and was read again.

**Added after the review:** a dialog in the app that asks for the password again when a session ends (QA5-36). It sends the same form to the same address, so the same checks hold, and a refused request is sent again only after a right password. The reviewer read it and found one P3: a write whose answer was lost could be sent twice if the session ended at that moment. Now only what the gate itself refused is sent again.

**Known and accepted:** a stranger in the private network can keep the sign-in waiting with five wrong passwords every 15 minutes; devices that are signed in are not affected. A plain TCP forwarder that adds no proxy headers looks like the Mac itself; while access is on the password still holds. The data folder is closed to other users of the Mac, but nothing in it is encrypted.

**Not checked:** real Tailscale (which `Host` it passes on; if it changes it, Vire refuses the request), and Safari on a phone.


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
