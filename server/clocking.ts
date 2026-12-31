// The rules of the time clock, shared by the team clock-in, the setter hub and the work log, so there is one clock and never two.
import { AppError } from './config.ts'
import { all, json, now, one, setting, tx, update } from './db.ts'
import { peopleWith, type Actor } from './auth.ts'
import { save } from './crud.ts'
import { admins, notify } from './notify.ts'
import { DateTime, dayOf, zone } from './time.ts'
import { byKey } from '../shared/schema.ts'
import { standIn } from './clientcare.ts'
import { closedOn } from './offdays.ts'

/** The team works from Nigeria, so every time they see is Nigeria time. */
export const NG = 'Africa/Lagos'
export const ngTime = (iso: string) => DateTime.fromISO(iso, { zone: 'utc' }).setZone(NG).toFormat('h:mm a')
export const ngDay = (iso: string) => DateTime.fromISO(iso, { zone: 'utc' }).setZone(NG).toISODate()!
export const secs = (from: string, to: string) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000))
/** Time at work without breaks. */
export const workedIn = (k: any, t = now()) => Math.max(0, secs(k.started_at, k.ended_at ?? t) - (k.break_seconds ?? 0) - (k.break_at ? secs(k.break_at, k.ended_at ?? t) : 0))
/** Minutes after the start time that still count as on time. */
export const grace = () => Math.max(0, Number(setting('clock_grace', 5)))
export const badgeOf = (s: any, role?: string) => s?.badge || (role === 'hr' ? 'HR' : null)
/** Who hears about every clock-in: HR, the main admin, admins, and anybody who runs the team clock. */
export const watchers = () => [...new Set([...admins(), ...all("SELECT u.id FROM users u LEFT JOIN staff s ON s.user_id=u.id AND s.deleted_at IS NULL WHERE u.status='active' AND (u.role='hr' OR s.badge='HR')").map((u) => u.id as string), ...peopleWith('teamclock', 3)])]
export const openShift = (a: { userId: string; staffId: string | null }) => one('SELECT * FROM clock WHERE ended_at IS NULL AND (user_id=? OR staff_id=?) ORDER BY started_at DESC LIMIT 1', a.userId, a.staffId ?? '-') ?? null

export type Plan = { start: string; end: string; client?: string; /** No finish time is set, so the end is only a guess. */ open?: boolean }
/** The shift somebody should be working around a moment: from their own working hours, or else from their client assignments. On a day the company is closed there is none, so nobody is late. */
export function planned(staffId: string | null, at = now()): Plan | null {
  if (!staffId) return null; const s = one('SELECT * FROM staff WHERE id=?', staffId), t = DateTime.fromISO(at, { zone: 'utc' }); if (!s) return null
  const rows = s.work_start ? [{ days: s.work_days, from: s.work_start, to: s.work_end, tz: s.work_zone || NG, client: undefined, a: null, b: null }] : all("SELECT p.*, c.name client FROM placements p JOIN clients c ON c.id=p.client_id WHERE p.staff_id=? AND p.status IN ('Active','Trial') AND p.deleted_at IS NULL", staffId).filter((p) => p.shift_start && json<string[]>(p.days, []).length).map((p) => ({ days: p.days, from: p.shift_start, to: p.shift_end, tz: p.timezone || zone(), client: p.client, a: p.start_date, b: p.end_date })), hit: Plan[] = []
  for (const r of rows) for (const back of [-1, 0, 1]) {
    const d = t.setZone(r.tz).startOf('day').plus({ days: back }), days = json<string[]>(r.days, []), day = d.toISODate()!; if ((days.length && !days.includes(d.toFormat('ccc'))) || (r.a && r.a > day) || (r.b && r.b < day) || closedOn(day, 'omira')) continue
    const on = (v: string) => d.set({ hour: Number(v.slice(0, 2)), minute: Number(v.slice(3, 5)) || 0 }), start = on(r.from); let end = r.to ? on(r.to) : start.plus({ hours: 8 }); if (end <= start) end = end.plus({ days: 1 })
    if (t >= start.minus({ hours: 3 }) && t < end) hit.push({ start: start.toUTC().toISO()!, end: end.toUTC().toISO()!, client: r.client, ...(r.to ? {} : { open: true }) })
  }
  return hit.sort((x, y) => x.start.localeCompare(y.start))[0] ?? null
}
/** How late a clock-in is. Only the first one of a shift is judged, so coming back after lunch is never late. */
export function judge(staffId: string | null, at = now(), not = ''): { due_at: string | null; late_min: number | null } {
  const p = planned(staffId, at); if (!p) return { due_at: null, late_min: null }; if (one('SELECT 1 x FROM clock WHERE staff_id=? AND id<>? AND started_at>=? AND started_at<?', staffId, not, new Date(Date.parse(p.start) - 3 * 36e5).toISOString(), at)) return { due_at: null, late_min: null }
  return { due_at: p.start, late_min: lateBy(p.start, at) }
}
export const lateBy = (due: string, at: string) => { const m = Math.floor((Date.parse(at) - Date.parse(due)) / 60_000); return m > grace() ? m : 0 }
/** How late a clock-out is, against the finish time of the shift that was worked. Nobody is judged without a finish time, or when they forgot to clock out. */
export function judgeOut(k: any, at: string | null, forgot = false): { out_due_at: string | null; out_late_min: number | null } {
  const p = at && !forgot ? planned(k.staff_id, k.started_at) : null; return p && !p.open ? { out_due_at: p.end, out_late_min: lateBy(p.end, at!) } : { out_due_at: null, out_late_min: null }
}
/** Judges a corrected shift again. It keeps the times that were due on that day, so changing somebody's hours later never changes the past. */
export const rejudge = (k: any, from: string, to: string | null) => ({ ...(k.due_at ? { late_min: lateBy(k.due_at, from) } : judge(k.staff_id, from, k.id)), ...(to && k.out_due_at ? { out_late_min: lateBy(k.out_due_at, to) } : judgeOut({ ...k, started_at: from }, to)) })
export const long = (min: number) => (min < 60 ? `${min} ${min === 1 ? 'minute' : 'minutes'}` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`)

/** Tells HR and the admins. Somebody who is late gets a message that says so, with how late and when they were due. */
export function announce(k: any, what: 'in' | 'out') {
  const u = one('SELECT name FROM users WHERE id=?', k.user_id), name = u?.name ?? one('SELECT name FROM staff WHERE id=?', k.staff_id)?.name ?? 'Somebody', late = what === 'in' && k.late_min > 0, over = what === 'out' && k.out_late_min > 0
  notify(watchers(), { title: late ? `${name} is late` : over ? `${name} clocked out late` : `${name} clocked ${what}`, body: what === 'in' ? `Clocked in at ${ngTime(k.started_at)} Nigeria time${late ? `. Due at ${ngTime(k.due_at)}, ${long(k.late_min)} late.` : '.'}` : `Clocked out at ${ngTime(k.ended_at)} Nigeria time, after ${long(Math.round(workedIn(k) / 60))} of work.${over ? ` Due to finish at ${ngTime(k.out_due_at)}, ${long(k.out_late_min)} late.` : ''}`, link: '/team/clock', kind: 'people', except: k.user_id })
}
/** Ends an ordinary shift and puts the hours in the work log, where pay is worked out from. */
export function endShift(a: Actor, k: any, at: string, o: { summary?: string | null; blockers?: string | null; set?: Record<string, any> } = {}) {
  const rest = Math.min(secs(k.started_at, at), (k.break_seconds ?? 0) + (k.break_at && k.break_at < at ? secs(k.break_at, at) : 0)), hours = Math.min(24, Math.round((secs(k.started_at, at) - rest) / 36) / 100)
  tx(() => {
    update('clock', k.id, { ended_at: at, break_at: null, break_seconds: rest, ...judgeOut(k, at), ...(o.summary ? { note: o.summary } : {}), ...o.set })
    if (k.staff_id && !k.worklog_id) { const w = save({ ...a, staffId: k.staff_id, grants: { ...a.grants, worklog: 1 as const } }, byKey.worklogs!, { work_date: dayOf(k.started_at), staff_id: k.staff_id, client_id: k.client_id, hours, summary: o.summary || 'Clocked out on the team clock', blockers: o.blockers ?? null, clock_in: k.started_at, clock_out: at, status: 'Submitted' }); update('clock', k.id, { worklog_id: w.id }) }
  }); return hours
}
export const noPhoto = () => new AppError(409, 'photo', 'Clock in on the Team clock-in page, with a picture.')

/** Somebody who should have started and has not. Checked once a minute. */
export function noShows() {
  for (const s of all("SELECT s.id, s.name, s.user_id FROM staff s WHERE s.deleted_at IS NULL AND COALESCE(s.status,'') NOT IN ('Former','On leave') AND (COALESCE(s.work_start,'')<>'' OR EXISTS (SELECT 1 FROM placements p WHERE p.staff_id=s.id AND p.status IN ('Active','Trial') AND p.deleted_at IS NULL))")) {
    const p = planned(s.id); if (!p) continue; const late = (Date.now() - Date.parse(p.start)) / 60_000; if (late < Math.max(15, grace()) || late > 60) continue
    if (one('SELECT 1 x FROM clock WHERE staff_id=? AND (started_at>=? OR ended_at IS NULL)', s.id, new Date(Date.parse(p.start) - 3 * 36e5).toISOString())) continue
    notify([s.user_id, ...watchers(), ...peopleWith('worklog', 3)], { title: 'Not clocked in yet', body: `${s.name} was due to start${p.client ? ` for ${p.client}` : ''} at ${ngTime(p.start)} Nigeria time.${standIn(s.id, p.client)}`, link: '/team/clock', kind: 'people', once: `noshow:${s.id}:${p.start}` })
  }
}
/** A shift left open for 16 hours ends when it was planned to. Nobody knows when the work stopped, so no hours are counted until HR sets the time. */
export function closeLeft() {
  for (const k of all('SELECT * FROM clock WHERE COALESCE(calling,0)=0 AND ended_at IS NULL AND started_at<?', new Date(Date.now() - 16 * 36e5).toISOString())) {
    const p = planned(k.staff_id, k.started_at), at = p && p.end > k.started_at ? p.end : k.started_at; update('clock', k.id, { ended_at: at, break_at: null, auto_out: 1 })
    notify([k.user_id, ...watchers()], { title: `${one('SELECT name FROM users WHERE id=?', k.user_id)?.name ?? 'Somebody'} forgot to clock out`, body: 'The shift was closed. HR can set the right time on the team clock, and the hours are counted then.', link: '/team/clock', kind: 'people', once: `left:${k.id}` })
  }
}
