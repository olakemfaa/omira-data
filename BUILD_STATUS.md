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
