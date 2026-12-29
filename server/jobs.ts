// Work that takes a while, done one at a time in the background. Interviews, videos and sending sheets to Mailstream can take an hour, so each has a line of its own and never holds up the rest. Jobs are stored, so a restart never loses one.
import { workspace, inIcl } from './workspace-db.ts'
import { AppError, config, log, redact } from './config.ts'
import { all, insert, now, one, run, tx, uuid } from './db.ts'
export type Job = { id: string; kind: string; ref: string; payload: string | null; attempts: number }
const handlers: Record<string, (j: Job, say: (m: string) => void) => Promise<string | void>> = {}, failed: Record<string, (j: Job, message: string) => void> = {}
export function handle(kind: string, f: (typeof handlers)[string], onFail?: (j: Job, message: string) => void) { handlers[kind] = f; if (onFail) failed[kind] = onFail }
export function enqueue(kind: string, ref: string, payload?: object, priority = 0) { const e = one("SELECT id FROM jobs WHERE kind=? AND ref=? AND state='waiting'", kind, ref); if (e) return e.id as string; const id = uuid(); insert('jobs', { id, kind, ref, payload, workspace: inIcl() ? 'icl' : 'omira', state: 'waiting', run_after: now(), message: 'Waiting to start', created_at: now(), priority }); setImmediate(kick); return id }
export const jobFor = (ref: string) => one('SELECT kind, state, message, error, created_at, started_at FROM jobs WHERE ref=? ORDER BY created_at DESC LIMIT 1', ref) ?? null
const busy = { interview: false, mailstream: false, film: false, rest: false }, LINES = ['rest', 'interview', 'mailstream', 'film'] as const; let stopped = false
const kick = async () => { await Promise.all(LINES.map(line)) }
async function line(l: (typeof LINES)[number]) {
  if (busy[l] || stopped) return; busy[l] = true
  try { for (;;) {
    const j = tx(() => { const x = one(`SELECT * FROM jobs WHERE state='waiting' AND run_after<=? AND ${l === 'rest' ? "kind NOT IN ('interview','mailstream','film')" : `kind='${l}'`} ORDER BY priority DESC, created_at LIMIT 1`, now()); if (x) run("UPDATE jobs SET state='working', attempts=attempts+1, started_at=?, message='Starting' WHERE id=?", now(), x.id); return x }); if (!j || stopped) break
    const say = (m: string) => { run('UPDATE jobs SET message=? WHERE id=?', m, j.id) }
    try { const f = handlers[j.kind]; if (!f) throw new AppError(500, 'job', 'Unknown job.'); const m = await workspace.run(j.workspace === 'icl' ? 'icl' : 'omira', () => f({ ...j, attempts: j.attempts + 1 }, say)); run("UPDATE jobs SET state='done', message=?, finished_at=?, error=NULL WHERE id=?", m || 'Done', now(), j.id) }
    catch (e: any) { if (stopped) { run("UPDATE jobs SET state='waiting' WHERE id=?", j.id); break } const known = e instanceof AppError, msg = known ? e.message : 'Something went wrong while doing this.'; log('error', 'job failed', { kind: j.kind, ref: j.ref, attempt: j.attempts + 1, error: redact(String(e.stack ?? e)).slice(0, 1200) }); const again = j.attempts + 1 < 3 && (!known || e.status >= 500 || e.status === 429); run(`UPDATE jobs SET state=?, message=?, error=?, run_after=?, finished_at=? WHERE id=?`, again ? 'waiting' : 'failed', again ? `${msg} Trying again soon.` : msg, msg, new Date(Date.now() + 30_000 * 4 ** j.attempts).toISOString(), again ? null : now(), j.id); if (!again) workspace.run(j.workspace === 'icl' ? 'icl' : 'omira', () => failed[j.kind]?.(j, msg)) }
  } } finally { busy[l] = false }
}
export function startJobs() { run("UPDATE jobs SET state='waiting', message='Picking up where it stopped' WHERE state='working'"); const t = setInterval(() => void kick(), 5000); t.unref(); void kick(); return () => { stopped = true; clearInterval(t) } }
export const jobList = () => all("SELECT * FROM jobs ORDER BY CASE state WHEN 'working' THEN 0 WHEN 'waiting' THEN 1 WHEN 'failed' THEN 2 ELSE 3 END, created_at DESC LIMIT 40")
export const retry = (id: string) => { run("UPDATE jobs SET state='waiting', attempts=0, run_after=? WHERE id=? AND state='failed'", now(), id); void kick() }
/** For tests: waits until nothing is left to do. */
export async function settle(ms = 600_000) { const end = Date.now() + ms; while (Date.now() < end) { const idle = !busy.rest && !busy.interview && !busy.mailstream && !busy.film; if (idle && !one("SELECT 1 x FROM jobs WHERE state IN ('waiting','working')")) return; if (config.test && idle) run("UPDATE jobs SET run_after=? WHERE state='waiting' AND attempts>0", now()); void kick(); await new Promise((r) => setTimeout(r, 100)) } throw new Error('jobs did not finish') }
