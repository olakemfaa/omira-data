# OMIRA DATA: build notes (for Claude or a developer)

Source: this folder. Runs from `%USERPROFILE%\OMIRA DATA Files\runtime` on http://127.0.0.1:4780. Records: `OMIRA DATA Files\storage\omira.db`. Never edit the runtime copy by hand, and never open the real database in a test.

## Commands
- `scripts\setup.ps1`: install or update (closes the app, copies, builds, makes the desktop shortcut)
- `scripts\start.ps1`, `scripts\stop.ps1`, `scripts\online.ps1`
- `node scripts/import-mirodata.ts`: copies the saved MIRODATA sheets in, safe to repeat (run in the runtime folder, app closed)
- In the runtime folder: `npx tsc --noEmit -p .`, `node --test tests/app.test.ts`, and the slow real-AI checks `tests/brain.try.ts`, `library.try.ts`, `workshop.try.ts`

## Shape
- `server/`: Node runs the TypeScript directly (no enums, no parameter properties). Fastify and the built-in SQLite. One file per area.
- `shared/schema.ts`: every record type, its fields and who may see it. Lists, forms, filters, statistics and the Brain all read it, so a new section starts there.
- `web/src/`: React. `records.tsx` draws every list and record, `charts.tsx` every chart, `app.css` every colour and size.
- `scripts/run.ts` keeps the app running, and puts the last working version back when a change does not start.

## AI
llama-server and whisper-server come from icL Scribe's tools. Models are in `OMIRA DATA Files\models`: Qwen3.5-4B (main), Qwen3.5-9B (second opinion), nomic-embed-text (meaning search). With little free memory the models are read from disk. The Brain's long instructions are read once and kept in `storage\ai-ready`, so the first start after a change to them takes a few minutes. Claude and other cloud AIs are off until the owner connects one.

## Before handing over a change
- Open every page twice: with sample data, and on a brand new empty app right after the main admin account is made. The first real sign-in crashed because only the first was checked.
- The app reads its start page once, so restart it after building the screens.

## Not proven yet
- Live Zoom: calling inside the page, recording sync and webhooks were tested against a stand-in, never a real account. The app's address must also be approved for Zoom's Smart Embed.
- Notifications on a real iPhone: they need an https address and Add to Home Screen.
- The Claude connection: written, never called.
- Email needs a mail account connected in Connections.

## Added December 16, 2026
- Account requests: username required, accept screen with level and permission boxes, staff record made on acceptance (`addToStaff` in accounts.ts). Levels are in `LADDER`, sections in `AREAS` (shared/schema.ts).
- `ai_log` keeps every AI question, answer and search, word for word, for the main admin only. Clearing a chat does not clear it.
- `server/instant.ts` answers plain questions from the records with no AI. It steps in only when every word is understood.
- Claude: monthly limit, cost record (`ai_use`), falls back to the free AI. Tested against a stand-in only, never with a real key.


## Leads split and lead scraper, December 16, 2026

- `leads.lead_at` is empty while a business is only data. It is set by a call that reached somebody, a deal, a meeting or a manual change of stage (`makeLead` in rules.ts). The leads list, map and statistics filter on it; sheets pass `all=1`.
- Lead scraper: `server/kinds.ts` (63 business types and the plain-words reader), `server/finder-worker.ts` (child process: sources, merging, website checks), `server/finder.ts` (queue, tables `finds` and `found`, routes), `web/src/finder.tsx`.
- Sources: Overture Maps and Foursquare (Feb 2025 copy) read with DuckDB, saved per state in `OMIRA DATA Files\finder` (32 days, about 2 GB at most), SBA small business search, NPI for health, state and city license lists (NJ, WA, OR, TX, DE, CT, NY city, Chicago, Los Angeles), OpenStreetMap. A source that fails is skipped and named on the page.
- Measured here: NJ HVAC 5,136 found, 3,043 websites checked, 60 to 150 seconds in all. TX dental 18,355 listed in 32 seconds, websites about 3.5 minutes.
- Not proven: OpenStreetMap was too busy in every test. Accuracy was judged by reading samples, not by calling businesses. License lists other than NJ and TX were not run inside the app.
- "Cleaners" on its own means a dry cleaner, so it is kept out of commercial cleaning. Check a sample whenever a type's words change.

## Calling, menus and staff links
- `server/callnow.ts` and `web/src/phone.tsx`: the Call button and the phone panel on every page. One Zoom window stays open for the whole visit and the dialer uses it too. Zoom's events become `phone` window events (ringing, connected, ended, missed).
- A call without a result waits in `GET /api/call` for four days. `callai.ts` files it from the recording, and asks the person when a date is missing.
- `shell.tsx` NAV holds the sections; `tabs` on a link puts several pages under one menu entry. Each person's order is `prefs.order`.
- `POST /api/invites/staff` makes a staff link; `ABOUT_ME` in `accounts.ts` is the list of fields a new person may fill in.
- The deeper dive is `deeper()` in `finder-worker.ts`. Tested with made-up businesses only, never yet on the real list.
