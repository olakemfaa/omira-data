// The appointment setter hub. A setter clocks in, calls, and clocks out. Everything they did in between is that day's record.
// The figures are read from the calls themselves, so a result that arrives late, or is corrected, still lands on the right day.
import { z } from 'zod'
import { AppError, denied, notFound } from './config.ts'
import { all, count, insert, now, one, tx, update, uuid } from './db.ts'
import { announce, judge, judgeOut, noPhoto, rejudge } from './clocking.ts'
import { asActor, level, peopleWith, type Actor } from './auth.ts'
import { byKey, setterGoal, SETTER_DIALS } from '../shared/schema.ts'
import { save, scope, shape } from './crud.ts'
import { csv, sendFile, type Route } from './http.ts'
import { notify } from './notify.ts'
import { numbers, ratios, setterIds, stopDialing } from './sales.ts'
import { dayOf, local, period, zone } from './time.ts'
import { rowZone } from './geo.ts'

export const isSetter = (a: Actor) => a.role === 'setter'
const secs = (from: string, to: string) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000))
const open = (userId: string) => one('SELECT * FROM clock WHERE user_id=? AND calling=1 AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1', userId)
/** Time at work without breaks. */
const worked = (k: any, t = now()) => Math.max(0, secs(k.started_at, k.ended_at ?? t) - (k.break_seconds ?? 0) - (k.break_at ? secs(k.break_at, k.ended_at ?? t) : 0))
const JOIN = "calls c ON c.user_id=k.user_id AND c.started_at>=k.started_at AND c.started_at<COALESCE(k.ended_at,'9999') AND c.deleted_at IS NULL AND c.direction='Outbound' AND COALESCE(c.provider,'')<>'upload'"
const D = 'c.confirmed_at IS NOT NULL', SUMS = [`SUM(${D}) dials`, `SUM(${D} AND c.human) spoken`, `SUM(${D} AND c.dm_reached) dms`, `SUM(${D} AND c.dm_name_got) dm_names`, `SUM(${D} AND c.email_got) emails`, `SUM(${D} AND c.outcome='Callback requested') callbacks`, `SUM(${D} AND c.outcome='Meeting booked') bookings`, `SUM(${D} AND c.outcome='Interested') interested`, `SUM(CASE WHEN ${D} AND c.human THEN c.seconds ELSE 0 END) talk`, `SUM(CASE WHEN ${D} THEN c.wrap_seconds ELSE 0 END) wrap`, `SUM(${D} AND c.wrap_seconds IS NOT NULL) wraps`, `SUM(CASE WHEN ${D} THEN COALESCE(c.manager_score,c.score,0) ELSE 0 END) score`, `SUM(${D} AND COALESCE(c.manager_score,c.score) IS NOT NULL) scored`, 'SUM(c.id IS NOT NULL AND c.confirmed_at IS NULL AND (c.zoom_recovery IS NULL OR c.zoom_recovery=\'resolved\')) waiting'].join(', ')
const SUMMED = ['dials', 'spoken', 'dms', 'dm_names', 'emails', 'callbacks', 'bookings', 'interested', 'talk', 'wrap', 'wraps', 'score', 'scored', 'waiting'] as const
type Sum = Record<(typeof SUMMED)[number], number> & { worked: number; rest: number }
const none = (): Sum => ({ ...(Object.fromEntries(SUMMED.map((k) => [k, 0])) as any), worked: 0, rest: 0 })
const rates = (s: Sum) => ({ ...s, ...ratios({ ...s, answered: 0 } as any), perHour: s.worked >= 600 ? Math.round((s.dials / (s.worked / 3600)) * 10) / 10 : null })
/** Shifts with what was done in each, newest first. */
export function shifts(where: string, ...p: any[]) {
  return all(`SELECT k.id, k.user_id, k.started_at, k.ended_at, k.break_at, k.break_seconds, k.note, k.auto_out, k.fixed_by, u.name, ${SUMS} FROM clock k JOIN users u ON u.id=k.user_id LEFT JOIN ${JOIN} WHERE k.calling=1 AND ${where} GROUP BY k.id ORDER BY k.started_at DESC`, ...p).map((k) => { const s = none(); for (const x of SUMMED) s[x] = Number(k[x] ?? 0); s.worked = worked(k); s.rest = (k.break_seconds ?? 0) + (k.break_at ? secs(k.break_at, k.ended_at ?? now()) : 0); return { id: k.id, user_id: k.user_id, name: k.name, day: dayOf(k.started_at), started_at: k.started_at, ended_at: k.ended_at, break_at: k.break_at, break_seconds: k.break_seconds ?? 0, note: k.note, auto: !!k.auto_out, fixed: !!k.fixed_by, ...rates(s) } })
}
type Shift = ReturnType<typeof shifts>[number]
const add = (L: Shift[]) => { const s = none(); for (const x of L) { for (const k of SUMMED) s[k] += x[k]; s.worked += x.worked; s.rest += x.rest } return rates(s) }
/** What somebody did, counted like the rankings and the daily goal: every call of the day, also one made before clocking in and a day typed in by hand. The hours come from the shifts. */
const done = (s: Sum, n: any) => rates({ ...none(), ...(n ?? {}), worked: s.worked, rest: s.rest, waiting: s.waiting } as Sum)
const group = <T,>(L: T[], key: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of L) { const k = key(x); m.has(k) ? m.get(k)!.push(x) : m.set(k, [x]) } return m }
const results = (where: string, ...p: any[]) => all(`SELECT c.outcome k, COUNT(*) n FROM clock k JOIN ${JOIN} WHERE k.calling=1 AND c.confirmed_at IS NOT NULL AND ${where} GROUP BY c.outcome ORDER BY n DESC`, ...p)
/** One line for each person and day: first in, last out, hours and everything done. */
const days = (L: Shift[]) => [...group(L, (x) => `${x.day}|${x.user_id}`).values()].map((S) => { const t = add(S), g = setterGoal(t); return { day: S[0]!.day, user_id: S[0]!.user_id, name: S[0]!.name, in: S.at(-1)!.started_at, out: S.some((x) => !x.ended_at) ? null : S[0]!.ended_at, shifts: S, notes: S.map((x) => x.note).filter(Boolean), met: g.met, reason: g.reason, ...t } })

/** Setters call on the clock, so every call counts for a day. Somebody who
 * calls without clocking in is clocked in by the call, late if they are late. Calling while on a break ends it. */
export function onTheClock(a: Actor) { if (!isSetter(a)) return; const k = open(a.userId); if (!k) { const id = uuid(), t = now(); insert('clock', { id, calling: 1, staff_id: a.staffId, user_id: a.userId, client_id: null, started_at: t, break_seconds: 0, ...judge(a.staffId, t) }); announce(one('SELECT * FROM clock WHERE id=?', id), 'in'); return } if (k.break_at) update('clock', k.id, { break_at: null, break_seconds: (k.break_seconds ?? 0) + secs(k.break_at, now()) }) }
export const busy = (userId: string) => !!one("SELECT 1 x FROM dial_sessions WHERE user_id=? AND ended_at IS NULL AND state IN ('dialing','talking','wrapping')", userId) || !!one("SELECT 1 x FROM calls WHERE user_id=? AND deleted_at IS NULL AND confirmed_at IS NULL AND zoom_recovery IS NULL AND ended_at IS NULL AND direction='Outbound' AND COALESCE(provider,'')<>'upload' AND started_at>?", userId, new Date(Date.now() - 3 * 36e5).toISOString())
const said = (k: Shift) => `${k.dials} dials, ${k.spoken} spoken to, ${k.callbacks} callbacks, ${k.bookings} meetings booked.${k.note ? ` ${k.note}` : ''}`
/** Ends the shift. Somebody with a staff record also gets the hours in the work log, where pay is worked out from. */
export function finish(a: Actor, k: any, at: string, set: Record<string, any> = {}) {
  tx(() => {
    update('clock', k.id, { ended_at: at, break_at: null, break_seconds: Math.min(secs(k.started_at, at), (k.break_seconds ?? 0) + (k.break_at && k.break_at < at ? secs(k.break_at, at) : 0)), ...judgeOut(k, at, !!set.auto_out), ...set }); stopDialing(a.userId)
    if (a.staffId && !k.worklog_id) { const s = shifts('k.id=?', k.id)[0]!, w = save({ ...a, grants: { ...a.grants, worklog: 1 as const } }, byKey.worklogs!, { work_date: s.day, staff_id: a.staffId, hours: Math.min(24, Math.round(s.worked / 36) / 100), summary: said(s), clock_in: s.started_at, clock_out: at, status: 'Submitted' }); update('clock', k.id, { worklog_id: w.id }) }
  })
}
/** A shift left open for 12 hours ends at the last thing that happened in it, not at midnight. */
export function closeForgotten() {
  for (const k of all('SELECT * FROM clock WHERE calling=1 AND ended_at IS NULL AND started_at<?', new Date(Date.now() - 12 * 36e5).toISOString())) {
    const u = one('SELECT * FROM users WHERE id=?', k.user_id); if (!u || busy(k.user_id)) continue; const last = one('SELECT MAX(COALESCE(ended_at,started_at)) t FROM calls WHERE user_id=? AND deleted_at IS NULL AND started_at>=?', k.user_id, k.started_at)?.t, at = [k.started_at, last, k.break_at].filter(Boolean).sort().at(-1)!
    finish(asActor(u), k, at, { auto_out: 1 }); notify([k.user_id, ...peopleWith('daylog', 3)], { title: `${u.name} forgot to clock out`, body: 'The shift was ended at the last call. A manager can correct the time.', link: '/sales/log', kind: 'sales', once: `forgot:${k.id}` })
  }
}

const who = (a: Actor, u?: string) => (level(a, 'daylog') >= 2 ? u || undefined : a.userId)
function log(a: Actor, q: Record<string, string>, only: string | undefined = who(a, q.user)) {
  const s = period(q.period ?? '30', q.from, q.to), u = only, w = `k.started_at>=? AND k.started_at<?${u ? ' AND k.user_id=?' : ''}`, p = [s.from, s.to, ...(u ? [u] : [])], S = setterIds(), L = shifts(w, ...p).filter((k) => u || S.has(k.user_id)), D = days(L), by = group(L, (x) => x.day), line = [...by].sort((x, y) => x[0].localeCompare(y[0])).map(([day, S]) => ({ day, ...add(S) }))
  return { span: s, total: add(L), worked: D.length, met: D.filter((d) => d.met).length, days: D, line, results: results(w + (u ? '' : ' AND k.user_id IN (SELECT value FROM json_each(?))'), ...p, ...(u ? [] : [JSON.stringify([...S])])), people: [...group(L, (x) => x.user_id).values()].map((S) => { const d = days(S); return { id: S[0]!.user_id, name: S[0]!.name, days: d.length, met: d.filter((x) => x.met).length, ...add(S) } }).sort((x, y) => y.bookings - x.bookings || y.dials - x.dials) }
}
function mine(a: Actor) {
  const t = period('today'), k = open(a.userId), L = shifts('k.user_id=? AND (k.started_at>=? OR k.ended_at IS NULL)', a.userId, t.from), n = numbers(t, a.userId), day = n.total, F = level(a, 'followups') && level(a, 'leads') >= 2 ? scope(a, byKey.followups!) : null, M = level(a, 'meetings') ? scope(a, byKey.meetings!) : null, soon = new Date(Date.now() - 36e5).toISOString()
  return {
    setter: true, zone: zone(), shift: L.find((x) => x.id === k?.id) ?? null, today: done(add(L), day), done: L.filter((x) => x.ended_at), results: n.results, goal: { target: SETTER_DIALS, dials: day.dials, bookings: day.bookings, ...setterGoal(day) },
    callbacks: !F ? [] : all(`SELECT t.id, t.lead_id, t.due_at, t.reason, CASE WHEN l.do_not_call=1 THEN NULL ELSE l.phone END phone, l.business_name, l.dm_name, t.timezone, l.state, l.zip_code, l.town FROM followups t LEFT JOIN main.leads l ON l.id=t.lead_id WHERE ${F.sql} AND t.owner_id=? AND t.deleted_at IS NULL AND t.status='Open' AND t.due_at<? ORDER BY t.due_at LIMIT 30`, ...F.p, a.userId, t.to).map((c) => ({ ...c, tz: rowZone(c) })),
    meetings: !M ? [] : shape(a, byKey.meetings!, all(`SELECT t.* FROM meetings t WHERE ${M.sql} AND t.setter_id=? AND t.deleted_at IS NULL AND t.status IN ('Scheduled','Confirmed') AND t.starts_at>=? ORDER BY t.starts_at LIMIT 6`, ...M.p, a.userId, soon)),
    unfinished: !level(a, 'calls') ? 0 : count("SELECT COUNT(*) n FROM calls WHERE user_id=? AND deleted_at IS NULL AND confirmed_at IS NULL AND (zoom_recovery IS NULL OR zoom_recovery='resolved') AND direction='Outbound' AND COALESCE(provider,'')<>'upload' AND started_at>?", a.userId, new Date(Date.now() - 30 * 864e5).toISOString()),
    feedback: !level(a, 'calls') ? [] : all('SELECT id, title, ROUND(COALESCE(manager_score, score)*0.18,1) points, manager_note, shared_at FROM calls WHERE user_id=? AND shared_at IS NOT NULL AND deleted_at IS NULL ORDER BY shared_at DESC LIMIT 4', a.userId),
    scripts: level(a, 'playbook') >= 2 ? all("SELECT id, name, kind FROM playbook WHERE status='Approved' AND deleted_at IS NULL AND kind<>'Objections' ORDER BY CASE kind WHEN 'Script' THEN 0 ELSE 1 END, name LIMIT 6") : [], history: log(a, { period: '14' }, a.userId), week: done(log(a, { period: 'week' }, a.userId).total, numbers(period('week'), a.userId).total), month: done(log(a, { period: 'month' }, a.userId).total, numbers(period('month'), a.userId).total),
  }
}
function team(a: Actor) {
  const t = period('today'), who = setterIds(), L = shifts('(k.started_at>=? OR k.ended_at IS NULL)', t.from).filter((k) => who.has(k.user_id)), by = group(L, (x) => x.user_id), n = numbers(t, undefined, who), N = new Map(n.people.map((p) => [p.id, p])), next = level(a, 'followups') < 2 ? [] : all("SELECT owner_id k, COUNT(*) n FROM followups WHERE status='Open' AND deleted_at IS NULL AND due_at<? GROUP BY owner_id", t.to), due = new Map(next.map((x) => [x.k, x.n]))
  const rows = all("SELECT id, name, avatar FROM users WHERE status='active' ORDER BY name").filter((u) => who.has(u.id)).map((u) => { const S = by.get(u.id) ?? [], k = S.find((x) => !x.ended_at), d = N.get(u.id) ?? { dials: 0, bookings: 0 }; return { ...u, state: k ? (k.break_at ? 'On a break' : 'Working') : S.length ? 'Finished' : 'Not in yet', since: k?.break_at ?? k?.started_at ?? null, in: S.at(-1)?.started_at ?? null, out: k ? null : S[0]?.ended_at ?? null, due: due.get(u.id) ?? 0, ...done(add(S), d), id: u.id, name: u.name, goal: setterGoal(d) } })
  const order = ['Working', 'On a break', 'Finished', 'Not in yet']; return { setter: false, zone: zone(), rows: rows.sort((x, y) => order.indexOf(x.state) - order.indexOf(y.state) || y.bookings - x.bookings || y.dials - x.dials), total: done(add(L), n.total), results: n.results, hours: n.hours, history: log(a, { period: '14' }, ''), target: SETTER_DIALS }
}

export function hubRoutes(route: Route) {
  const R = { needs: ['setterhub', 1] as ['setterhub', 1] }, D = { needs: ['daylog', 1] as ['daylog', 1] }
  route('GET', '/api/hub', R, (a) => { const all = level(a, 'setterhub') >= 2; return isSetter(a) ? { ...mine(a), /** A setter who leads the others sees them too. */ crew: all ? team(a) : null } : all ? team(a) : mine(a) })
  route('GET', '/api/hub/clock', R, (a) => ({ shift: isSetter(a) ? shifts('k.user_id=? AND k.ended_at IS NULL', a.userId)[0] ?? null : null }))
  route('POST', '/api/hub/clock/:action', { ...R, kind: 'sales', about: 'Used the time clock', body: z.object({ note: z.string().trim().max(3000).optional() }) }, (a, q) => {
    if (!isSetter(a)) throw denied('Only appointment setters clock in here.'); const x = q.params.action, t = now(), k = open(a.userId); if (x !== 'in' && !k) throw new AppError(409, 'clock', 'You are not clocked in.')
    if (x === 'in') { if (k) throw new AppError(409, 'clock', 'You are already clocked in.'); throw noPhoto() }
    if (x === 'break') { if (k.break_at) throw new AppError(409, 'clock', 'You are already on a break.'); if (busy(a.userId)) throw new AppError(409, 'busy', 'Finish the call you are on first.'); tx(() => { update('clock', k.id, { break_at: t }); stopDialing(a.userId) }); q.note({ action: 'Started a break' }); return mine(a) }
    if (x === 'back') { if (!k.break_at) throw new AppError(409, 'clock', 'You are not on a break.'); update('clock', k.id, { break_at: null, break_seconds: (k.break_seconds ?? 0) + secs(k.break_at, t) }); q.note({ action: 'Came back from a break' }); return mine(a) }
    if (x !== 'out') throw notFound(); if (busy(a.userId)) throw new AppError(409, 'busy', 'Finish the call you are on first, so its result is not lost.')
    finish(a, k, t, { note: q.body.note || null }); announce(one('SELECT * FROM clock WHERE id=?', k.id), 'out'); const s = shifts('k.id=?', k.id)[0]!; q.note({ action: 'Clocked out', detail: { hours: Math.round(s.worked / 36) / 100, dials: s.dials, bookings: s.bookings } }); return mine(a)
  })
  route('GET', '/api/hub/log', D, (a, q) => ({ ...log(a, q.query), canPick: level(a, 'daylog') >= 2, canFix: level(a, 'daylog') >= 3, setters: level(a, 'daylog') >= 2 ? all("SELECT id, name FROM users WHERE id IN (SELECT value FROM json_each(?)) ORDER BY name", JSON.stringify([...setterIds()])) : [] }))
  route('PUT', '/api/hub/shift/:id', { needs: ['daylog', 3], kind: 'sales', about: 'Corrected a shift', body: z.object({ started_at: z.string().datetime({ offset: true }), ended_at: z.string().datetime({ offset: true }).nullable(), breakMinutes: z.number().int().min(0).max(720) }) }, (a, q) => {
    const k = one('SELECT * FROM clock WHERE id=? AND calling=1', q.params.id); if (!k) throw notFound('That shift'); const b = q.body, from = new Date(b.started_at).toISOString(), to = b.ended_at ? new Date(b.ended_at).toISOString() : null, t = now()
    if (a.userId === k.user_id && a.role !== 'owner') throw denied('Ask somebody else to correct your own hours.'); if (k.ended_at && !to) throw new AppError(422, 'time', 'Give the time they clocked out.'); if (from > t || (to && to > t)) throw new AppError(422, 'time', 'That time has not happened yet.'); if (to && to <= from) throw new AppError(422, 'time', 'Clocking out must be after clocking in.'); if (secs(from, to ?? t) > 24 * 3600) throw new AppError(422, 'time', 'A shift cannot be longer than 24 hours.'); if (b.breakMinutes * 60 > secs(from, to ?? t)) throw new AppError(422, 'time', 'The break is longer than the shift.')
    if (one("SELECT 1 x FROM clock WHERE calling=1 AND user_id=? AND id<>? AND started_at<? AND COALESCE(ended_at,'9999')>?", k.user_id, k.id, to ?? '9999', from)) throw new AppError(409, 'overlap', 'That overlaps another shift of the same person.')
    tx(() => { const u = asActor(one('SELECT * FROM users WHERE id=?', k.user_id)); if (!k.ended_at && to) finish(u, { ...k, started_at: from, break_at: null }, to, { started_at: from, break_seconds: b.breakMinutes * 60, fixed_by: a.userId, ...rejudge(k, from, to) }); else update('clock', k.id, { ...rejudge(k, from, to), started_at: from, ended_at: to, break_seconds: b.breakMinutes * 60, fixed_by: a.userId, ...(to ? { auto_out: 0 } : {}) }); const s = shifts('k.id=?', k.id)[0]!, w = k.worklog_id ? one("SELECT id FROM worklogs WHERE id=? AND status<>'Approved' AND deleted_at IS NULL", k.worklog_id) : null; if (w && to) update('worklogs', w.id, { work_date: s.day, hours: Math.round(s.worked / 36) / 100, clock_in: from, clock_out: to, updated_at: t }) })
    q.note({ target: one('SELECT name FROM users WHERE id=?', k.user_id)?.name, detail: { from, to } })
  })
  route('GET', '/api/hub/export.csv', { ...D, kind: 'download', about: 'Downloaded the daily log' }, (a, q) => { const f = (v: string | null) => (v ? local(v).toFormat('h:mm a') : 'Still in'); return sendFile(q.reply, csv([['Day', 'Person', 'Clocked in', 'Clocked out', 'Hours worked', 'Break minutes', 'Dials', 'Dials an hour', 'Spoken to', 'Decision makers', 'Emails', 'Callbacks', 'Meetings', 'Talk minutes', 'Pick-up %', 'Booking %', 'Goal met', 'Note'], ...log(a, q.query).days.map((d) => [d.day, d.name, f(d.in), f(d.out), Math.round(d.worked / 36) / 100, Math.round(d.rest / 60), d.dials, d.perHour, d.spoken, d.dms, d.emails, d.callbacks, d.bookings, Math.round(d.talk / 60), d.connectRate, d.bookingRate, d.met ? 'Yes' : 'No', d.notes.join(' ')])]), 'text/csv', { download: 'setter-daily-log.csv' }) })
}
/** A line for the Brain: hours on the clock in a period. */
export function hoursFor(from: string, to: string, userId?: string) { const L = shifts(`k.started_at>=? AND k.started_at<?${userId ? ' AND k.user_id=?' : ''}`, from, to, ...(userId ? [userId] : [])); return [...group(L, (x) => x.user_id).values()].map((S) => { const t = add(S); return `${S[0]!.name} ${Math.round(t.worked / 360) / 10} hours on the clock, ${t.perHour === null ? 'too early to measure dials per hour' : t.perHour + ' dials an hour'}${S.some((x) => !x.ended_at) ? ' (clocked in now)' : ''}` }) }
