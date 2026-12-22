// Looking after clients: payments that are late, what happens when a client leaves, the best assistant for each client,
// and the weekly report that shows a client what their assistant finished.
import { z } from 'zod'
import { AppError, notFound } from './config.ts'
import { all, insert, json, now, one, run, update, uuid } from './db.ts'
import { level, peopleWith, type Actor } from './auth.ts'
import { after, before, keepHistory, save } from './crud.ts'
import type { Route } from './http.ts'
import { notify } from './notify.ts'
import { DateTime, local, today, zone } from './time.ts'
import { company } from './chase.ts'
import { inIcl } from './workspace-db.ts'
import { byKey, ENGLISH, VA_KIND } from '../shared/schema.ts'
import { E } from '../shared/zones.ts'

const usd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`
const some = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

// ---------- payments that are late ----------
/** The day of the reminder a late payment is at: the first day, then day 3, day 7 and every week after that. */
export const lateStep = (days: number) => (days < 1 ? 0 : days < 3 ? 1 : days < 7 ? 3 : Math.floor(days / 7) * 7)
/** Late means money is still owed after the due day, also when part of it came in. The reminder comes back until it is paid. */
export function latePayments(d = today()) {
  for (const p of all("SELECT p.*, c.name client FROM client_payments p JOIN clients c ON c.id=p.client_id WHERE p.status IN ('Not paid','Part paid','Late') AND p.due_on<? AND p.deleted_at IS NULL", d)) {
    const owed = Math.round((Number(p.expected ?? 0) - Number(p.actual ?? 0)) * 100) / 100; if (Number(p.expected) > 0 && owed <= 0) continue
    if (p.status !== 'Late') { update('client_payments', p.id, { status: 'Late', updated_at: now() }); keepHistory(null, 'client_payments', p.id, 'changed', { status: [p.status, 'Late'] }) }
    const days = Math.round(DateTime.fromISO(d).diff(DateTime.fromISO(p.due_on), 'days').days), step = lateStep(days)
    notify(peopleWith('client_payments', 3), { title: `${p.client} is ${some(days, 'day')} late paying`, body: `${usd(owed)} is still owed${Number(p.actual) ? ` (${usd(Number(p.actual))} came in)` : ''}. It was due ${DateTime.fromISO(p.due_on).toFormat('LLL d')}.`, link: `/r/client_payments/${p.id}`, kind: 'money', once: `pay:${p.id}:${p.due_on}:${step}` })
  }
}

// ---------- a client who leaves ----------
before.clients = (_a, s, o) => {
  if (!o || s.status === undefined || s.status === o.status) return
  if (s.status === 'Ended') { if (!(s.end_reason ?? o.end_reason)) throw new AppError(422, 'left', 'Choose why they left.'); if (!(s.end_date ?? o.end_date)) s.end_date = today() }
  else if (o.status === 'Ended') { if (!('end_date' in s) || s.end_date === o.end_date) s.end_date = null; s.end_reason = null; s.end_note = null }
}
after.clients = (a, r, o) => {
  if (!o || r.status === o.status || r.status !== 'Ended') return
  // Nobody keeps working for a client who left, and their assistants are free again.
  const as = { ...a, grants: { ...a.grants, assistants: 4 as const } }, L = all("SELECT id FROM placements WHERE client_id=? AND status IN ('Active','Trial','Paused') AND deleted_at IS NULL", r.id); for (const p of L) save(as, byKey.placements!, { status: 'Ended', end_date: r.end_date }, p.id)
  notify(peopleWith('clients', 3), { title: 'A client left', body: `${r.name}. Reason: ${r.end_reason}.`, link: `/r/clients/${r.id}`, kind: 'ops', except: a.userId })
}
/** Clients who left, why, and how long they stayed. */
export function leavers() {
  const rows = all("SELECT id, name, start_date, end_date, end_reason, end_note, created_at, updated_at, industry FROM clients WHERE status='Ended' AND deleted_at IS NULL").map((c) => { const from = c.start_date ?? local(c.created_at).toISODate()!, to = c.end_date ?? local(c.updated_at).toISODate()!; return { id: c.id, name: c.name, industry: c.industry, reason: c.end_reason ?? 'Not written down', note: c.end_note, left: to, months: Math.max(0, Math.round(DateTime.fromISO(to).diff(DateTime.fromISO(from), 'months').months * 10) / 10) } }).sort((x, y) => y.left.localeCompare(x.left))
  const n = new Map<string, number>(); for (const r of rows) n.set(r.reason, (n.get(r.reason) ?? 0) + 1); const y = today().slice(0, 4), m = today().slice(0, 7), stay = rows.map((r) => r.months)
  return { total: rows.length, year: rows.filter((r) => r.left.startsWith(y)).length, month: rows.filter((r) => r.left.startsWith(m)).length, avgMonths: stay.length ? Math.round((stay.reduce((a, b) => a + b, 0) / stay.length) * 10) / 10 : null, reasons: [...n].map(([k, v]) => ({ k, n: v })).sort((a, b) => b.n - a.n), rows: rows.slice(0, 60) }
}

// ---------- the right assistant for a client ----------
type Slot = [number, number]
/** The hours of one usual week, as moments, so different time zones can be compared. */
function slots(days: string[], from: string | null, to: string | null, tz: string): Slot[] {
  if (!days.length || !from) return []
  const w = DateTime.now().setZone(tz).startOf('week'), at = (d: DateTime, t: string) => d.set({ hour: Number(t.slice(0, 2)), minute: Number(t.slice(3, 5)) || 0 })
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].flatMap((k, i) => { if (!days.includes(k)) return []; const d = w.plus({ days: i }), a = at(d, from); let b = to ? at(d, to) : a.plus({ hours: 8 }); if (b <= a) b = b.plus({ days: 1 }); return [[a.toMillis(), b.toMillis()] as Slot] })
}
const WEEK_MS = 7 * 864e5, length = (L: Slot[]) => L.reduce((n, [a, b]) => n + b - a, 0) / 36e5
/** Hours that two weeks have in common. A shift at the end of Sunday also meets one at the start of Monday. */
const shared = (A: Slot[], B: Slot[]) => A.reduce((n, [a, b]) => n + B.reduce((m, [c, d]) => m + [-WEEK_MS, 0, WEEK_MS].reduce((q, s) => q + Math.max(0, Math.min(b, d + s) - Math.max(a, c + s)), 0), 0), 0) / 36e5
export type Match = { id: string; name: string; photo: string | null; status: string; score: number; good: string[]; gaps: string[]; clash: boolean; clients: string[]; hoursFree: number | null }
/** Every assistant, best first, with the reasons. Only things that are filled in count, so an empty profile is never marked down for the wrong thing. */
export function matches(clientId: string) {
  const c = one('SELECT * FROM clients WHERE id=? AND deleted_at IS NULL', clientId); if (!c) throw notFound('That client')
  const need = json<string[]>(c.skills_needed, []), days = json<string[]>(c.days_needed, []), tz = c.timezone || E, want = slots(days.length ? days : c.from_time ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] : [], c.from_time, c.to_time, tz), wantHours = length(want), places = all("SELECT p.*, c.name client FROM placements p JOIN clients c ON c.id=p.client_id WHERE p.deleted_at IS NULL AND p.status IN ('Active','Trial')"), mine = places.filter((p) => p.client_id === c.id), since = local().minus({ days: 60 }).toUTC().toISO()!
  const rows = all("SELECT * FROM staff WHERE deleted_at IS NULL AND COALESCE(status,'')<>'Former' AND kind=?", VA_KIND).map((s): Match => {
    const good: string[] = [], gaps: string[] = []; let got = 0, of = 0; const add = (w: number, v: number) => { of += w; got += w * Math.max(0, Math.min(1, v)) }
    if (need.length) { const has = json<string[]>(s.skills, []), hit = need.filter((x) => has.includes(x)), miss = need.filter((x) => !has.includes(x)); add(40, hit.length / need.length); if (hit.length) good.push(`Has ${hit.length === need.length ? 'every skill they need' : hit.join(', ').toLowerCase()}`); if (miss.length) gaps.push(`${has.length ? 'Not listed' : 'No skills filled in. Needs'}: ${miss.join(', ').toLowerCase()}`) }
    if (c.english_needed) { const w = ENGLISH.indexOf(c.english_needed), h = ENGLISH.indexOf(s.english); add(15, h < 0 ? 0.25 : h >= w ? 1 : 1 - (w - h) * 0.45); if (h >= w) good.push(`${s.english} English`); else gaps.push(h < 0 ? 'English level not filled in' : `${s.english} English, they need ${c.english_needed.toLowerCase()}`) }
    const own = places.filter((p) => p.staff_id === s.id && p.client_id !== c.id), busy = own.flatMap((p) => slots(json<string[]>(p.days, []), p.shift_start, p.shift_end, p.timezone || zone())), over = want.length ? shared(want, busy) : 0; let clash = false
    if (want.length) {
      const hours = slots(json<string[]>(s.work_days, []), s.work_start, s.work_end, s.work_zone || 'Africa/Lagos'), covered = hours.length ? shared(want, hours) / wantHours : 1; clash = over > 0.25; add(25, clash ? 0.4 * (1 - over / wantHours) : covered)
      if (clash) gaps.push(`Busy ${Math.round(over * 10) / 10} of those ${Math.round(wantHours)} hours a week with ${[...new Set(own.map((p) => p.client))].join(' and ')}`); else if (hours.length && covered < 0.95) gaps.push(`Their usual hours cover ${Math.round(covered * 100)}% of the time needed`); else good.push('Free at those hours')
    } else if (own.length) { clash = length(busy) >= 35; add(25, clash ? 0.2 : 0.6); gaps.push(`Already works for ${[...new Set(own.map((p) => p.client))].join(' and ')}`) } else { add(25, 1); good.push('Has no client yet') }
    add(8, (s.power && s.power !== 'None' ? 0.5 : 0) + (s.internet ? 0.25 : 0) + (s.computer ? 0.25 : 0)); if (s.power && s.power !== 'None') good.push(`Backup power: ${String(s.power).toLowerCase()}`); else gaps.push(s.power === 'None' ? 'No backup power' : 'Backup power not filled in')
    const q = one('SELECT COUNT(*) n, AVG((COALESCE(accuracy,0)+COALESCE(speed,0)+COALESCE(communication,0)+COALESCE(reliability,0))/NULLIF((accuracy IS NOT NULL)+(speed IS NOT NULL)+(communication IS NOT NULL)+(reliability IS NOT NULL),0)) v FROM quality WHERE staff_id=? AND deleted_at IS NULL', s.id)!, bad = Number(one('SELECT COUNT(*) n FROM complaints WHERE staff_id=? AND deleted_at IS NULL AND created_at>=?', s.id, since)!.n), late = Number(one('SELECT COUNT(*) n FROM clock WHERE staff_id=? AND late_min>10 AND started_at>=?', s.id, since)!.n)
    if (q.v || bad || late) { add(12, (q.v ? Number(q.v) / 5 : 0.8) - bad * 0.2 - late * 0.04); if (q.v) (q.v >= 4 ? good : gaps).push(`Quality checks average ${Math.round(q.v * 10) / 10} of 5`); if (bad) gaps.push(`${some(bad, 'complaint')} in the last 60 days`); if (late > 2) gaps.push(`Late ${late} times in the last 60 days`) }
    if (s.status === 'Training') gaps.push('Still in training'); if (s.status === 'On leave') gaps.push('On leave now')
    const score = Math.round((got / of) * 100) - (s.status === 'On leave' ? 30 : s.status === 'Training' ? 8 : 0)
    return { id: s.id, name: s.name, photo: s.photo ?? null, status: s.status, score: Math.max(0, score), good, gaps, clash, clients: [...new Set(own.map((p) => p.client as string))], hoursFree: want.length ? Math.round((wantHours - over) * 10) / 10 : null }
  }).sort((x, y) => Number(x.clash) - Number(y.clash) || y.score - x.score || x.name.localeCompare(y.name))
  const now_ = mine[0] ? rows.find((r) => r.id === mine[0]!.staff_id) ?? null : null, able = rows.filter((r) => !r.clash && r.status !== 'On leave'), best = now_ ?? able[0] ?? null, spare = able.find((r) => r.id !== best?.id) ?? null, set = mine[0]?.backup_id ? rows.find((r) => r.id === mine[0]!.backup_id) ?? null : null
  const empty = [!need.length && 'the skills they need', !c.english_needed && 'the English level', !days.length && 'the days', !(c.from_time && c.to_time) && 'the hours'].filter(Boolean) as string[]
  return { client: { id: c.id, name: c.name, status: c.status, skills: need, english: c.english_needed, days, from: c.from_time, to: c.to_time, tz }, missing: empty, assignment: mine[0] ? { id: mine[0].id, staff_id: mine[0].staff_id, backup_id: mine[0].backup_id ?? null } : null, current: now_, backup: set, best, spare, rows }
}
/** Who can step in when somebody does not show up: the backup on the assignment, or the best free person when there is none. */
export function standIn(staffId: string, clientName?: string | null): string {
  const p = one(`SELECT p.client_id, b.name backup, b.phone FROM placements p JOIN clients c ON c.id=p.client_id LEFT JOIN staff b ON b.id=p.backup_id AND b.deleted_at IS NULL AND COALESCE(b.status,'')<>'Former' WHERE p.staff_id=? AND p.status IN ('Active','Trial') AND p.deleted_at IS NULL ${clientName ? 'AND c.name=?' : ''} ORDER BY p.backup_id IS NULL LIMIT 1`, staffId, ...(clientName ? [clientName] : [])); if (!p) return ''
  if (p.backup) return ` The backup is ${p.backup}${p.phone ? `, ${p.phone}` : ''}.`
  const m = matches(p.client_id).rows.find((r) => r.id !== staffId && !r.clash && r.status !== 'On leave'); return m ? ` No backup is set. ${m.name} fits best.` : ' No backup is set.'
}

// ---------- the weekly client report ----------
export type ReportLine = { id: string; day: string; staff_id: string; staff: string; hours: number; text: string; hide?: boolean }
const mondayOf = (d: string) => DateTime.fromISO(d).startOf('week').toISODate()!, sundayOf = (w: string) => DateTime.fromISO(w).plus({ days: 6 }).toISODate()!
export const weekName = (w: string) => { const a = DateTime.fromISO(w), b = a.plus({ days: 6 }); return `${a.toFormat('LLLL d')} to ${a.month === b.month ? b.toFormat('d') : b.toFormat('LLLL d')}, ${b.year}` }
/** The work somebody wrote down for a client in one week. Work without a client counts for their only client. Entries sent back for changes are left out until they are fixed. */
function workOf(clientId: string, week: string): ReportLine[] {
  return all(`SELECT w.id, w.work_date, w.staff_id, w.hours, w.summary, s.name staff FROM worklogs w JOIN staff s ON s.id=w.staff_id WHERE w.deleted_at IS NULL AND w.status<>'Needs changes' AND w.work_date>=? AND w.work_date<=? AND (w.client_id=? OR (w.client_id IS NULL AND (SELECT COUNT(DISTINCT p.client_id) FROM placements p WHERE p.staff_id=w.staff_id AND p.deleted_at IS NULL AND p.status IN ('Active','Trial'))=1 AND EXISTS (SELECT 1 FROM placements p WHERE p.staff_id=w.staff_id AND p.client_id=? AND p.deleted_at IS NULL AND p.status IN ('Active','Trial')))) ORDER BY w.work_date, w.created_at`, week, sundayOf(week), clientId, clientId).map((w) => ({ id: w.id, day: w.work_date, staff_id: w.staff_id, staff: w.staff, hours: Number(w.hours ?? 0), text: String(w.summary ?? '').trim() }))
}
const sums = (L: ReportLine[]) => ({ hours: Math.round(L.reduce((n, l) => n + l.hours, 0) * 100) / 100, days_worked: new Set(L.map((l) => l.day)).size })
/** Who the report is about, the person with the most hours first. With no work written down it is whoever is assigned. */
function whoWorked(clientId: string, L: ReportLine[]) { const h = new Map<string, number>(); for (const l of L) h.set(l.staff_id, (h.get(l.staff_id) ?? 0) + l.hours + 0.01); const ids = [...h].sort((a, b) => b[1] - a[1]).map(([k]) => k); return ids.length ? ids : all("SELECT staff_id FROM placements WHERE client_id=? AND status IN ('Active','Trial') AND deleted_at IS NULL", clientId).map((p) => p.staff_id as string) }
const facts = (clientId: string, L: ReportLine[]) => { const ids = whoWorked(clientId, L); return { ...sums(L), staff_id: ids[0] ?? null, staff_ids: ids } }
/** One report for each client who has an assistant or had work done that week. What is already there stays. */
export function makeReports(week: string, a: Actor | null, only?: string) {
  const w = mondayOf(week), out: string[] = []
  for (const c of all(`SELECT id, name FROM clients c WHERE c.deleted_at IS NULL ${only ? 'AND c.id=?' : "AND (c.status<>'Ended' OR c.end_date>=?)"} AND (EXISTS (SELECT 1 FROM placements p WHERE p.client_id=c.id AND p.deleted_at IS NULL AND p.status IN ('Active','Trial') AND (p.start_date IS NULL OR p.start_date<=?)) OR EXISTS (SELECT 1 FROM worklogs l WHERE l.client_id=c.id AND l.deleted_at IS NULL AND l.work_date>=? AND l.work_date<=?))`, only ?? w, sundayOf(w), w, sundayOf(w))) {
    if (one('SELECT 1 x FROM client_reports WHERE client_id=? AND week_start=? AND deleted_at IS NULL', c.id, w)) continue
    const L = workOf(c.id, w), id = uuid(), t = now(); insert('client_reports', { id, title: `${c.name}, ${weekName(w)}`, client_id: c.id, week_start: w, week_end: sundayOf(w), status: 'Draft', lines: L, ...facts(c.id, L), created_at: t, updated_at: t, created_by: a?.userId ?? null }); keepHistory(a, 'client_reports', id, 'added', {}); out.push(id)
  } return out
}
/** Reads the work log again. Texts somebody already improved here are kept. */
function readAgain(r: any, a: Actor | null) {
  const had = new Map(json<ReportLine[]>(r.lines, []).map((l) => [l.id, l])), changed = Number(r.edited) === 1, L = workOf(r.client_id, r.week_start).map((l) => { const o = had.get(l.id); return o && changed ? { ...l, text: o.text, hide: o.hide } : l }), shown = L.filter((l) => !l.hide); if (JSON.stringify(L) === JSON.stringify([...had.values()])) return r
  update('client_reports', r.id, { lines: L, ...facts(r.client_id, shown), updated_at: now() }); if (a) keepHistory(a, 'client_reports', r.id, 'read the work log again', {}); return one('SELECT * FROM client_reports WHERE id=?', r.id)!
}
let looked = 0
/** From Saturday 9 AM the reports of that week are ready to check. On Monday and Wednesday the ones not sent yet are mentioned again. */
export function weeklyReports() {
  if (inIcl() || Date.now() - looked < 10 * 60_000) return; looked = Date.now()
  const L = local(), ready = L.weekday > 6 || (L.weekday === 6 && L.hour >= 9), w = L.startOf('week').minus({ weeks: ready ? 0 : 1 }).toISODate()!, who = peopleWith('client_reports', 3), n = makeReports(w, null).length
  if (n) notify(who, { title: n === 1 ? 'A weekly client report is ready' : `${n} weekly client reports are ready`, body: `${weekName(w)}. Check them, then send them.`, link: `/r/client_reports?week=${w}`, kind: 'ops', once: `clientreports:${w}:${n}` })
  if ((L.weekday === 1 || L.weekday === 3) && L.hour >= 10) { const left = Number(one("SELECT COUNT(*) n FROM client_reports WHERE week_start=? AND status<>'Sent' AND deleted_at IS NULL", w)!.n); if (left) notify(who, { title: `${some(left, 'weekly client report')} not sent yet`, body: weekName(w), link: `/r/client_reports?week=${w}`, kind: 'ops', once: `clientreports:${w}:late:${L.weekday}` }) }
}
export const forgetLooked = () => { looked = 0 }

const first = (n: any) => String(n ?? '').trim().split(/\s+/)[0] || 'there', hrs = (n: number) => `${Math.round(n * 100) / 100} ${n === 1 ? 'hour' : 'hours'}`
const says = (d: string) => DateTime.fromISO(d).toFormat('cccc, LLLL d')
/** The report as the client reads it, and the same thing as an email. */
export function reportView(r: any) {
  const c = one('SELECT id, name, contact_name, email, timezone FROM clients WHERE id=?', r.client_id) ?? {}, every = json<ReportLine[]>(r.lines, []), L = every.filter((l) => !l.hide), days = [...new Set(L.map((l) => l.day))].sort().map((d) => ({ day: d, name: says(d), hours: Math.round(L.filter((l) => l.day === d).reduce((n, l) => n + l.hours, 0) * 100) / 100, lines: L.filter((l) => l.day === d) }))
  const ids = json<string[]>(r.staff_ids, []), team = ids.map((id) => { const s = one('SELECT id, name, photo FROM staff WHERE id=?', id); return s && { id: s.id, name: s.name, photo: s.photo ?? null, hours: Math.round(L.filter((l) => l.staff_id === id).reduce((n, l) => n + l.hours, 0) * 100) / 100 } }).filter(Boolean) as { id: string; name: string; photo: string | null; hours: number }[], before_ = one("SELECT hours, days_worked FROM client_reports WHERE client_id=? AND week_start=? AND deleted_at IS NULL", r.client_id, DateTime.fromISO(r.week_start).minus({ weeks: 1 }).toISODate()), s = sums(L), many = team.length > 1, co = company(), names = team.map((t) => first(t.name)).join(' and ') || 'your assistant'
  const intro = String(r.intro ?? '').trim() || (L.length ? `Here is what ${names} finished for you this week.` : `Here is your update for this week.`)
  const list = (t: any) => String(t ?? '').split(/\r?\n/).map((x) => x.replace(/^[\s•*-]+/, '').trim()).filter(Boolean), wins = list(r.highlights), next = list(r.next_week)
  const text = [`Hi ${first(c.contact_name)},`, '', intro, '', ...(L.length ? [`Total: ${hrs(s.hours)} over ${some(s.days_worked, 'day')}`, ''] : []), ...(wins.length ? ['Main results', ...wins.map((x) => `- ${x}`), ''] : []), ...days.flatMap((d) => [`${d.name} (${hrs(d.hours)})`, ...d.lines.flatMap((l) => list(l.text).map((x) => `- ${many ? `${first(l.staff)}: ` : ''}${x}`)), '']), ...(next.length ? ['Planned for next week', ...next.map((x) => `- ${x}`), ''] : []), 'If you would like anything changed or added for next week, just reply to this email.', '', 'Best regards,', co].join('\n')
  return { id: r.id, title: r.title, status: r.status, week: r.week_start, to: r.week_end, label: weekName(r.week_start), client: c, team, hours: s.hours, days_worked: s.days_worked, before: before_ ? { hours: Number(before_.hours ?? 0), days: Number(before_.days_worked ?? 0) } : null, days, lines: every, intro, own: { intro: r.intro ?? '', highlights: r.highlights ?? '', next_week: r.next_week ?? '' }, wins, next, sent_on: r.sent_on, sent_to: r.sent_to, sent_by: r.sent_by ? one('SELECT name FROM users WHERE id=?', r.sent_by)?.name ?? null : null, company: co, email: { to: c.email ?? '', subject: `Your weekly report: ${weekName(r.week_start)}`, text } }
}
export function clientCareRoutes(route: Route) {
  route('GET', '/api/clients/:id/matches', { needs: ['assistants', 2] }, (_a, q) => matches(q.params.id!))
  const S = { needs: ['client_reports', 2] as [any, any] }, W = { needs: ['client_reports', 3] as [any, any], kind: 'ops' as const }, get = (id: string) => { const r = one('SELECT * FROM client_reports WHERE id=? AND deleted_at IS NULL', id); if (!r) throw notFound('That report'); return r }, open = (r: any) => { if (r.status === 'Sent') throw new AppError(409, 'sent', 'This report was already sent. Open it again first.'); return r }
  /** The page: one week at a time, and the numbers of the last 12 weeks. */
  route('GET', '/api/client-reports', S, (a, q) => {
    const L = local(), last = L.startOf('week').minus({ weeks: L.weekday >= 6 ? 0 : 1 }).toISODate()!, week = /^\d{4}-\d\d-\d\d$/.test(q.query.week ?? '') ? mondayOf(q.query.week!) : one('SELECT MAX(week_start) w FROM client_reports WHERE deleted_at IS NULL')?.w ?? last
    const rows = all('SELECT r.id, r.title, r.status, r.hours, r.days_worked, r.sent_on, r.client_id, r.staff_ids, r.lines, c.name client, c.email FROM client_reports r JOIN clients c ON c.id=r.client_id WHERE r.week_start=? AND r.deleted_at IS NULL ORDER BY c.name COLLATE NOCASE', week).map(({ lines, staff_ids, ...r }) => ({ ...r, entries: json<ReportLine[]>(lines, []).filter((l) => !l.hide).length, team: json<string[]>(staff_ids, []).map((id) => one('SELECT name FROM staff WHERE id=?', id)?.name).filter(Boolean) }))
    const from = DateTime.fromISO(last).minus({ weeks: 11 }).toISODate()!, by = new Map(all("SELECT week_start k, COUNT(*) n, SUM(status='Sent') sent, SUM(COALESCE(hours,0)) hours, SUM(status='Sent' AND sent_on<=date(week_start,'+8 days')) on_time FROM client_reports WHERE deleted_at IS NULL AND week_start>=? GROUP BY week_start", from).map((r) => [r.k, r])), weeks = Array.from({ length: 12 }, (_x, i) => { const k = DateTime.fromISO(from).plus({ weeks: i }).toISODate()!, r = by.get(k); return { week: k, n: Number(r?.n ?? 0), sent: Number(r?.sent ?? 0), onTime: Number(r?.on_time ?? 0), hours: Number(r?.hours ?? 0) } }), T = weeks.reduce((x, w) => ({ n: x.n + w.n, sent: x.sent + w.sent, onTime: x.onTime + w.onTime, hours: x.hours + w.hours }), { n: 0, sent: 0, onTime: 0, hours: 0 })
    return { week, label: weekName(week), earlier: DateTime.fromISO(week).minus({ weeks: 1 }).toISODate(), later: week < L.startOf('week').toISODate()! ? DateTime.fromISO(week).plus({ weeks: 1 }).toISODate() : null, rows, weeks, totals: T, canEdit: level(a, 'client_reports') >= 3, byClient: all("SELECT c.id, c.name k, SUM(COALESCE(r.hours,0)) n, COUNT(*) reports FROM client_reports r JOIN clients c ON c.id=r.client_id WHERE r.deleted_at IS NULL AND r.week_start>=? GROUP BY c.id ORDER BY n DESC LIMIT 20", from), byStaff: all("SELECT s.id, s.name k, SUM(w.hours) n FROM worklogs w JOIN staff s ON s.id=w.staff_id WHERE w.deleted_at IS NULL AND w.work_date>=? AND w.client_id IS NOT NULL GROUP BY s.id ORDER BY n DESC LIMIT 20", from) }
  })
  route('POST', '/api/client-reports/make', { ...W, about: 'Prepared weekly client reports', body: z.object({ week: z.string().regex(/^\d{4}-\d\d-\d\d$/), client_id: z.string().nullish() }) }, (a, q) => { const w = mondayOf(q.body.week); if (w > local().startOf('week').toISODate()!) throw new AppError(422, 'week', 'That week has not started yet.'); const ids = makeReports(w, a, q.body.client_id ?? undefined); return { added: ids.length, week: w } })
  route('GET', '/api/client-reports/:id', S, (a, q) => { let r = get(q.params.id!); if (r.status === 'Draft') r = readAgain(r, null); return { ...reportView(r), canEdit: level(a, 'client_reports') >= 3 } })
  route('PUT', '/api/client-reports/:id', { ...W, about: 'Changed a weekly client report', body: z.object({ intro: z.string().trim().max(4000), highlights: z.string().trim().max(6000), next_week: z.string().trim().max(6000), lines: z.array(z.object({ id: z.string(), text: z.string().trim().max(10_000), hide: z.boolean().optional() })).max(500) }) }, (a, q) => {
    const r = open(get(q.params.id!)), b = q.body, by = new Map(b.lines.map((l: any) => [l.id, l])), was = json<ReportLine[]>(r.lines, []), L = was.map((l) => { const n: any = by.get(l.id); return n ? { ...l, text: n.text, hide: !!n.hide } : l }), touched = L.some((l, i) => l.text !== was[i]!.text || !!l.hide !== !!was[i]!.hide)
    update('client_reports', r.id, { intro: b.intro || null, highlights: b.highlights || null, next_week: b.next_week || null, lines: L, ...facts(r.client_id, L.filter((l) => !l.hide)), edited: touched || Number(r.edited) === 1 ? 1 : 0, updated_at: now() }); keepHistory(a, 'client_reports', r.id, 'changed', {}); q.note({ target: r.title }); return { ...reportView(get(r.id)), canEdit: true }
  })
  route('POST', '/api/client-reports/:id/status', { ...W, about: 'Moved a weekly client report along', body: z.object({ status: z.enum(['Draft', 'Approved', 'Sent']) }) }, (a, q) => {
    const r = get(q.params.id!), to = q.body.status, c = one('SELECT email FROM clients WHERE id=?', r.client_id)
    update('client_reports', r.id, { status: to, sent_on: to === 'Sent' ? today() : null, sent_by: to === 'Sent' ? a.userId : null, sent_to: to === 'Sent' ? c?.email ?? null : null, updated_at: now() }); keepHistory(a, 'client_reports', r.id, 'changed', { status: [r.status, to] }); q.note({ target: `${r.title}: ${to}` }); return { ...reportView(get(r.id)), canEdit: true }
  })
}
void run
