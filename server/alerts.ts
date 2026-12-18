// Alerts: the app watches itself and tells the owner and admins on their phones when something goes wrong,
// and again when it is fixed. Each problem is sent once, then again only if it is still there hours later.
import { statfsSync } from 'node:fs'
import { config, log } from './config.ts'
import { all, count, now, saveSetting, setting } from './db.ts'
import { admins, notify } from './notify.ts'
import { listBackups } from './backup.ts'

type Problem = { key: string; title: string; body: string; link: string }
type State = Record<string, { since: string; sent: string }>
const REPEAT_HOURS = 6

/** Regular tasks (RingCentral and Zoom checks, backups, reminders) report here. Three failures in a row is a problem. */
const streak = new Map<string, { n: number; last: string }>()
export function taskFailed(what: string, error: string) { const s = streak.get(what) ?? { n: 0, last: '' }; streak.set(what, { n: s.n + 1, last: error.slice(0, 160) }) }
export const taskOk = (what: string) => { streak.delete(what) }

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
export function findProblems(): Problem[] {
  const out: Problem[] = []
  const errors = count('SELECT COUNT(*) n FROM watch_events WHERE at>? AND status>=500', ago(15)); if (errors >= 5) out.push({ key: 'errors', title: 'The app is showing errors', body: `${errors} requests failed with a server error in the last 15 minutes.`, link: '/admin/watch' })
  const jobs = all("SELECT kind, COUNT(*) n FROM jobs WHERE state='failed' AND finished_at>? GROUP BY kind ORDER BY n DESC", ago(60)), failed = jobs.reduce((n, j) => n + j.n, 0); if (failed >= 3) out.push({ key: 'jobs', title: 'Background work is failing', body: `${failed} tasks failed in the last hour (${jobs.map((j) => `${j.kind}: ${j.n}`).join(', ')}).`, link: '/admin/settings' })
  for (const [what, s] of streak) if (s.n >= 3) out.push({ key: `task:${what}`, title: `The ${what} keeps failing`, body: `It failed ${s.n} times in a row. Last error: ${s.last}`, link: '/admin/connections' })
  for (const [k, name] of [['rc_sync', 'RingCentral'], ['zoom_sync', 'Zoom']] as const) { const s = setting<any>(k, null); if (s?.notes?.length && Date.parse(s.at) > Date.now() - 30 * 60_000) { const same = (streak.get(`${name} sync notes`)?.n ?? 0) + 1; streak.set(`${name} sync notes`, { n: same, last: String(s.notes[0]) }) } else streak.delete(`${name} sync notes`); const n = streak.get(`${name} sync notes`); if (n && n.n >= 3) out.push({ key: `sync:${k}`, title: `Calls are not coming in from ${name}`, body: n.last, link: '/admin/connections' }) }
  if (config.backupHours) { const last = listBackups()[0], late = config.backupHours * 2 + 2; if (last && Date.now() - Date.parse(last.at) > late * 36e5) out.push({ key: 'backup', title: 'Backups have stopped', body: `The last backup was made ${Math.round((Date.now() - Date.parse(last.at)) / 36e5)} hours ago.`, link: '/admin/settings' }) }
  try { const f = statfsSync(config.storage), free = f.bavail * f.bsize, total = f.blocks * f.bsize; if (free < 2e9 || free / total < 0.08) out.push({ key: 'disk', title: 'The server is running out of space', body: `${(free / 1e9).toFixed(1)} GB free of ${(total / 1e9).toFixed(0)} GB.`, link: '/admin/settings' }) } catch { /* not every system reports this */ }
  return out
}

/** Runs every few minutes. Sends new problems, repeats old ones after a while, and says when one is over. */
export function checkAlerts() {
  const state = setting<State>('alerts', {}) ?? {}, problems = findProblems(), to = admins(), t = now(), next: State = {}
  for (const p of problems) { const had = state[p.key]; if (!had || Date.parse(had.sent) < Date.now() - REPEAT_HOURS * 36e5) { notify(to, { title: p.title, body: p.body, link: p.link, kind: 'system' }); log('warn', 'alert sent', { key: p.key, body: p.body }) } next[p.key] = { since: had?.since ?? t, sent: had && Date.parse(had.sent) >= Date.now() - REPEAT_HOURS * 36e5 ? had.sent : t } }
  for (const k of Object.keys(state)) if (!next[k]) notify(to, { title: 'Back to normal', body: `Fixed: ${titleOf(k)}. It started ${new Date(state[k]!.since).toUTCString().slice(5, 22)} UTC.`, link: '/', kind: 'system' })
  saveSetting('alerts', next); return problems
}
const titleOf = (k: string) => ({ errors: 'the app was showing errors', jobs: 'background work was failing', backup: 'backups had stopped', disk: 'the server was running out of space' } as Record<string, string>)[k] ?? (k.startsWith('sync:') ? `calls were not coming in from ${k.includes('rc') ? 'RingCentral' : 'Zoom'}` : `the ${k.replace(/^task:/, '')} was failing`)

/** The app writes down that it is alive every minute. When it starts after a long gap, the site was down, and admins are told for how long. */
export function heartbeat() { saveSetting('alive_at', now()) }
export function noticeDowntime() {
  const last = setting<string | null>('alive_at', null), clean = setting<string | null>('stopped_at', null); if (!last) return; const gap = (Date.now() - Date.parse(last)) / 60_000, planned = !!clean && Date.parse(clean) >= Date.parse(last) - 5_000
  if (gap > 10) notify(admins(), { title: planned ? 'The site was restarted' : 'The site was down', body: `It was unreachable for about ${gap < 120 ? `${Math.round(gap)} minutes` : `${Math.round(gap / 60)} hours`}, from ${new Date(last).toUTCString().slice(5, 22)} UTC. It is back now.`, link: '/', kind: 'system' })
}
export const stopped = () => saveSetting('stopped_at', now())
