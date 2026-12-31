// Alerts: the app watches itself and tells the owner and admins on their phones when something goes wrong,
// and again when it is fixed. Each problem is sent once, then again only if it is still there hours later.
import { statfsSync, readdirSync, statSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DateTime } from 'luxon'
import { config, log } from './config.ts'
import { all, count, now, one, saveSetting, setting } from './db.ts'
import { admins, notify } from './notify.ts'
import { zone } from './time.ts'
import { listBackups, lockWith } from './backup.ts'
import { known, lastOutside, r2On } from './r2.ts'
import { tgSend } from './telegram.ts'

type Problem = { key: string; title: string; body: string; link: string; every?: number; /** At most once a day, in the morning. */ daily?: boolean }
type State = Record<string, { since: string; sent: string }>
const REPEAT_HOURS = 6, MORNING = 9
/** Whether a problem that was already sent is due again. */
function due(p: Problem, sent: string) {
  if (!p.daily) return Date.parse(sent) < Date.now() - (p.every ?? REPEAT_HOURS) * 36e5
  const at = DateTime.now().setZone(zone()); return at.hour >= MORNING && at.toISODate() !== DateTime.fromISO(sent).setZone(zone()).toISODate()
}

/** Regular tasks (RingCentral and Zoom checks, backups, reminders) report here. Three failures in a row is a problem. */
const streak = new Map<string, { n: number; last: string }>()
export function taskFailed(what: string, error: string) { const s = streak.get(what) ?? { n: 0, last: '' }; streak.set(what, { n: s.n + 1, last: error.slice(0, 160) }) }
export const taskOk = (what: string) => { streak.delete(what) }

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
export function findProblems(): Problem[] {
  const out: Problem[] = []
  const errors = count('SELECT COUNT(*) n FROM watch_events WHERE at>? AND status>=500', ago(15)); if (errors >= 5) out.push({ key: 'errors', title: 'The app is showing errors', body: `${errors} requests failed with a server error in the last 15 minutes.`, link: '/admin/watch' })
  const jobs = all("SELECT kind, COUNT(*) n FROM jobs WHERE state='failed' AND finished_at>? AND COALESCE(error,'')||COALESCE(message,'') NOT LIKE '%out of credit%' GROUP BY kind ORDER BY n DESC", ago(60)), failed = jobs.reduce((n, j) => n + j.n, 0); if (failed >= 3) out.push({ key: 'jobs', title: 'Background work is failing', body: `${failed} tasks failed in the last hour (${jobs.map((j) => `${j.kind}: ${j.n}`).join(', ')}).`, link: '/admin/settings' })
  // No credit is one problem, however many recordings are tried meanwhile. It is over when Claude answers again, not when a try says something else.
  const ai = setting<any>('claude_trouble', null); if (ai && setting('claude_on', false) && (/out of credit/.test(ai.text) || setting<State>('alerts', {})?.credit)) { const n = count("SELECT COUNT(*) n FROM calls WHERE deleted_at IS NULL AND ai_state='failed' AND ai_note LIKE '%out of credit%'"); out.push({ key: 'credit', title: 'The Claude account is out of credit', body: `${n ? `${n} call recording${n === 1 ? ' is' : 's are'} waiting to be read. ` : ''}Add credit in your Claude account and they are read by themselves.`, link: '/admin/connections', daily: true }) }
  for (const [what, s] of streak) if (s.n >= 3) out.push({ key: `task:${what}`, title: `The ${what} keeps failing`, body: `It failed ${s.n} times in a row. Last error: ${s.last}`, link: '/admin/connections' })
  for (const [k, name] of [['rc_sync', 'RingCentral'], ['zoom_sync', 'Zoom']] as const) { const s = setting<any>(k, null); if (s?.notes?.length && Date.parse(s.at) > Date.now() - 30 * 60_000) { const same = (streak.get(`${name} sync notes`)?.n ?? 0) + 1; streak.set(`${name} sync notes`, { n: same, last: String(s.notes[0]) }) } else streak.delete(`${name} sync notes`); const n = streak.get(`${name} sync notes`); if (n && n.n >= 3) out.push({ key: `sync:${k}`, title: `Calls are not coming in from ${name}`, body: n.last, link: '/admin/connections' }) }
  if (config.backupHours) { const last = listBackups()[0], late = config.backupHours * 2 + 2; if (last && Date.now() - Date.parse(last.at) > late * 36e5) out.push({ key: 'backup', title: 'Backups have stopped', body: `The last backup was made ${Math.round((Date.now() - Date.parse(last.at)) / 36e5)} hours ago.`, link: '/admin/settings' })
    // No backup at all, and nothing outside this server, are problems too.
    const age = (Date.now() - Date.parse(one('SELECT MIN(created_at) a FROM users')?.a ?? now())) / 36e5, out1 = outsideCopy(); if (!last && age > 30) out.push({ key: 'nobackup', title: 'There is no backup', body: 'Not a single backup was made yet. Open Settings and backups and press Make a backup now.', link: '/admin/settings' })
    if (out1.on && last && (out1.error || !out1.at || Date.parse(last.at) - Date.parse(out1.at) > 30 * 36e5) && (Date.now() - Date.parse(out1.since ?? last.at)) / 36e5 > 6) out.push({ key: 'outside', title: 'The copy outside the server is behind', body: out1.at ? `The last copy that arrived is from ${new Date(out1.at).toUTCString().slice(5, 22)} UTC.${out1.error ? ` ${out1.error}` : ''}` : `No copy has arrived yet.${out1.error ? ` ${out1.error}` : ''}`, link: '/admin/settings' })
    if (out1.on && !lockWith() && age > 72) out.push({ key: 'nopass', title: 'Choose a passphrase for the backups', body: 'The copies outside the server are locked with a key that is only on this server. If the server is lost, they cannot be opened. Choose a passphrase in Settings and backups.', link: '/admin/settings', every: 7 * 24 })
    if (!out1.on && age > 72) out.push({ key: 'nocopy', title: 'All backups are on one server', body: 'If this server is lost, the backups are lost with it. Settings and backups has the steps to keep a copy somewhere else.', link: '/admin/settings', every: 7 * 24 }) }
  try { const f = statfsSync(config.storage), free = f.bavail * f.bsize, total = f.blocks * f.bsize; if (free < 2e9 || free / total < 0.08) out.push({ key: 'disk', title: 'The server is running out of space', body: `${(free / 1e9).toFixed(1)} GB free of ${(total / 1e9).toFixed(0)} GB.`, link: '/admin/settings' }) } catch { /* not every system reports this */ }
  return out
}

/** The copy of the backups that is not on this server: in R2, or in a folder that a cloud service keeps in step. */
export function outsideCopy(): { on: boolean; how: 'r2' | 'folder' | null; at: string | null; size: number | null; error: string | null; since: string | null } {
  if (r2On()) { const l = lastOutside(), day = l && /omira-data-(\d{4}-\d\d-\d\d)-(\d\d)-(\d\d)-(\d\d)/.exec(l.key), s = streak.get('R2 storage'); return { on: true, how: 'r2', at: day ? `${day[1]}T${day[2]}:${day[3]}:${day[4]}.000Z` : l?.at ?? null, size: l?.size ?? null, error: s ? s.last : null, since: setting<any>('r2_copy', null)?.since ?? null } }
  const w = setting<any>('backup_away', null); return { on: !!w?.on, how: w?.on ? 'folder' : null, at: w?.at ?? null, size: w?.size ?? null, error: w?.on ? setting<any>('backup_away_error', null)?.error ?? null : null, since: null }
}
const diskFree = () => { try { const f = statfsSync(config.storage); return { free: f.bavail * f.bsize, total: f.blocks * f.bsize } } catch { return null } }

/** Self-healing: when the disk is getting full, free space right away instead of only warning.
 * An older backup only goes when a copy of it is known to be outside this server, or when two newer ones are here. Stale temp files go too. */
export function freeDiskIfLow() {
  const d = diskFree(); if (!d || (d.free >= 2e9 && d.free / d.total >= 0.1)) return null
  const actions: string[] = []; let freed = 0
  for (const [i, b] of listBackups().entries()) { if (!i || (i < 2 && !(r2On() && known(`backups/${b.name}`)))) continue; try { const p = join(config.backupsDir, b.name); freed += statSync(p).size; rmSync(p, { force: true }) } catch { /* gone already */ } }
  if (freed) actions.push(`freed older local backups`)
  try { for (const f of readdirSync(config.tmpDir)) { const p = join(config.tmpDir, f); try { const s = statSync(p); if (Date.now() - s.mtimeMs > 36e5) { freed += s.size; rmSync(p, { recursive: true, force: true }) } } catch { /* skip */ } } if (freed) actions.push('cleared stale temp files') } catch { /* no temp dir */ }
  log('warn', 'disk self-heal', { freedMb: Math.round(freed / 1e6), actions, freeGbAfter: Number(((diskFree()?.free ?? 0) / 1e9).toFixed(2)) })
  return { freed, actions }
}

/** A one-line health snapshot in the logs every few minutes, so an outside monitor can read how the app is doing. */
export function healthBeat() {
  const d = diskFree(), diskFreePct = d ? Math.round((d.free / d.total) * 100) : -1
  const errors1h = count('SELECT COUNT(*) n FROM watch_events WHERE at>? AND status>=500', ago(60))
  const jobsFailing = count("SELECT COUNT(*) n FROM jobs WHERE state='failed' AND finished_at>?", ago(60))
  const last = listBackups()[0]?.at ?? null, backupAgeH = last ? Math.round((Date.now() - Date.parse(last)) / 36e5) : -1
  log('info', 'health', { diskFreePct, errors1h, jobsFailing, backupAgeH })
  return { diskFreePct, errors1h, jobsFailing, backupAgeH }
}

/** Runs every few minutes. Sends new problems, repeats old ones after a while, and says when one is over. */
export function checkAlerts() {
  freeDiskIfLow() // act before we measure, so a disk problem may already be fixed by the time we decide whether to warn
  const state = setting<State>('alerts', {}) ?? {}, problems = findProblems(), to = admins(), t = now(), next: State = {}
  for (const p of problems) { const had = state[p.key], send = !had || due(p, had.sent); if (send) { notify(to, { title: p.title, body: p.body, link: p.link, kind: 'system' }); tgSend(`⚠️ <b>${p.title}</b>\n${p.body}`); log('warn', 'alert sent', { key: p.key, body: p.body }) } next[p.key] = { since: had?.since ?? t, sent: send ? t : had.sent } }
  for (const k of Object.keys(state)) if (!next[k]) { notify(to, { title: 'Back to normal', body: `Fixed: ${titleOf(k)}. It started ${new Date(state[k]!.since).toUTCString().slice(5, 22)} UTC.`, link: '/', kind: 'system' }); tgSend(`✅ Back to normal: ${titleOf(k)}.`) }
  saveSetting('alerts', next); return problems
}
const titleOf = (k: string) => ({ errors: 'the app was showing errors', jobs: 'background work was failing', credit: 'the Claude account was out of credit', backup: 'backups had stopped', nobackup: 'there was no backup', outside: 'the copy outside the server was behind', nocopy: 'all backups were on one server', nopass: 'the backups had no passphrase', disk: 'the server was running out of space' } as Record<string, string>)[k] ?? (k.startsWith('sync:') ? `calls were not coming in from ${k.includes('rc') ? 'RingCentral' : 'Zoom'}` : `the ${k.replace(/^task:/, '')} was failing`)

/** The app writes down that it is alive every minute. When it starts after a long gap, the site was down, and admins are told for how long. */
export function heartbeat() { saveSetting('alive_at', now()) }
export function noticeDowntime() {
  const last = setting<string | null>('alive_at', null), clean = setting<string | null>('stopped_at', null); if (!last) return; const gap = (Date.now() - Date.parse(last)) / 60_000, planned = !!clean && Date.parse(clean) >= Date.parse(last) - 5_000
  if (gap > 10) { const body = `It was unreachable for about ${gap < 120 ? `${Math.round(gap)} minutes` : `${Math.round(gap / 60)} hours`}, from ${new Date(last).toUTCString().slice(5, 22)} UTC. It is back now.`; notify(admins(), { title: planned ? 'The site was restarted' : 'The site was down', body, link: '/', kind: 'system' }); tgSend(`${planned ? 'ℹ️ The site was restarted' : '⚠️ The site was down'}\n${body}`) }
}
export const stopped = () => saveSetting('stopped_at', now())
