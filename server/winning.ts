// Winning lists: which sheet, industry, state, time of day, script or person turns calls into meetings and clients, and what each one costs.
// Everything is counted from the calls themselves, so a result that is corrected later is right here too.
import { all, json, one } from './db.ts'
import { PAID_NGN } from './commissionpaid.ts'
import { level, type Actor } from './auth.ts'
import { csv, sendFile, type Route } from './http.ts'
import { rowZone } from './geo.ts'
import { monthlyPay, rate } from './rules.ts'
import { setterIds } from './sales.ts'
import { DateTime, local, period, today, zone, type Span } from './time.ts'
import { gradeOf } from '../shared/schema.ts'
import { zoneName } from '../shared/zones.ts'

type Row = { dials: number; spoken: number; dms: number; booked: number; held: number; missed: number; won: number; sheet: string | null; sheetId: string | null; industry: string | null; state: string | null; town: string | null; tz: string | null; hour: number | null; day: number | null; ourHour: number | null; campaign: string | null; caller: string | null; attempt: number | null; quality: string | null; hasName: boolean | null; script: string | null }
const SUM = ['dials', 'spoken', 'dms', 'booked', 'held', 'missed', 'won'] as const
type Sums = Record<(typeof SUM)[number], number>
const zero = (): Sums => ({ dials: 0, spoken: 0, dms: 0, booked: 0, held: 0, missed: 0, won: 0 }), pct = (n: number, of: number) => (of ? Math.round((n / of) * 1000) / 10 : null)
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], hourName = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`

/** The hour and weekday somewhere, worked out once for every quarter of an hour. */
const clocks = new Map<string, { h: number; d: number }>()
const clockAt = (at: string, tz: string) => { const k = `${tz}|${at.slice(0, 14)}${Math.floor(Number(at.slice(14, 16)) / 15)}`; let c = clocks.get(k); if (!c) { if (clocks.size > 120_000) clocks.clear(); const d = DateTime.fromISO(at).setZone(tz); c = { h: d.hour, d: d.weekday - 1 }; clocks.set(k, c) } return c }

/** Every call in that time with what came of it, and the meetings somebody added by hand. */
function read(s: Span): Row[] {
  const home = zone(), names = new Map(all('SELECT id, name FROM users').map((u) => [u.id as string, u.name as string])), camps = new Map(all('SELECT id, name, script_id FROM campaigns').map((c) => [c.id as string, c])), scripts = new Map(all("SELECT id, name FROM playbook WHERE kind='Script'").map((p) => [p.id as string, p.name as string]))
  const won = new Set(all('SELECT c.lead_id FROM clients c WHERE c.lead_id IS NOT NULL AND c.deleted_at IS NULL AND EXISTS (SELECT 1 FROM client_payments p WHERE p.client_id=c.id AND p.actual>0 AND p.status IN (\'Paid\',\'Part paid\') AND p.deleted_at IS NULL)').map((c) => c.lead_id as string)), meets = new Map(all('SELECT id, lead_id, status, starts_at, created_at, setter_id FROM meetings WHERE deleted_at IS NULL').map((m) => [m.id as string, m])), linked = new Set<string>(), given = new Set<string>()
  const lead = 'l.state, l.zip_code, l.town, l.quality, l.dm_name, l.industry li, h.id sheet_id, h.name sheet, h.industry hi FROM', join = 'LEFT JOIN main.leads l ON l.id=x.lead_id LEFT JOIN sheets h ON h.id=l.sheet_id'
  const calls = all(`SELECT x.id, x.lead_id, x.user_id, x.campaign_id, x.script_id, x.meeting_id, x.started_at, x.human, x.dm_reached, x.outcome, ${lead} calls x ${join} WHERE x.deleted_at IS NULL AND x.direction='Outbound' AND x.confirmed_at IS NOT NULL AND x.started_at>=? AND x.started_at<? ORDER BY x.started_at DESC`, s.from, s.to)
  // Which try this was: counted over every call to that business, also the ones before this time.
  const nth = new Map(all("SELECT id, ROW_NUMBER() OVER (PARTITION BY lead_id ORDER BY started_at) n FROM calls WHERE deleted_at IS NULL AND direction='Outbound' AND confirmed_at IS NOT NULL AND lead_id IS NOT NULL AND lead_id IN (SELECT lead_id FROM calls WHERE started_at>=? AND started_at<? AND lead_id IS NOT NULL)", s.from, s.to).map((r) => [r.id as string, Number(r.n)]))
  const place = (x: any) => ({ sheet: x.sheet ?? null, sheetId: x.sheet_id ?? null, industry: x.hi || x.li || null, state: x.state ? String(x.state).toUpperCase() : null, town: x.town ?? null, quality: x.lead_id ? gradeOf(x.quality) : null, hasName: x.lead_id ? !!x.dm_name : null })
  const out: Row[] = calls.map((x) => {
    const tz = x.state ? rowZone(x) : home, c = clockAt(x.started_at, tz), us = clockAt(x.started_at, home), camp = x.campaign_id ? camps.get(x.campaign_id) : null, m = x.meeting_id ? meets.get(x.meeting_id) : null, booked = x.outcome === 'Meeting booked'; if (m) linked.add(m.id)
    // The client is credited once, to the last call that booked a meeting with them.
    const client = booked && x.lead_id && won.has(x.lead_id) && !given.has(x.lead_id); if (client) given.add(x.lead_id)
    return { dials: 1, spoken: x.human ? 1 : 0, dms: x.dm_reached ? 1 : 0, booked: booked ? 1 : 0, held: m?.status === 'Held' ? 1 : 0, missed: m && ['Not held', 'Canceled'].includes(m.status) ? 1 : 0, won: client ? 1 : 0, ...place(x), tz: x.state ? tz : null, hour: c.h, day: c.d, ourHour: us.h, campaign: camp?.name ?? null, caller: names.get(x.user_id) ?? null, attempt: nth.get(x.id) ?? null, script: scripts.get(x.script_id ?? camp?.script_id) ?? null }
  })
  for (const x of all(`SELECT x.id, x.lead_id, x.status, x.setter_id, x.created_at, ${lead} meetings x ${join} WHERE x.deleted_at IS NULL AND x.created_at>=? AND x.created_at<? AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.meeting_id=x.id AND c.deleted_at IS NULL)`, s.from, s.to)) {
    if (linked.has(x.id) || !x.setter_id) continue; const client = x.lead_id && won.has(x.lead_id) && !given.has(x.lead_id); if (client) given.add(x.lead_id)
    out.push({ dials: 0, spoken: 0, dms: 0, booked: 1, held: x.status === 'Held' ? 1 : 0, missed: ['Not held', 'Canceled'].includes(x.status) ? 1 : 0, won: client ? 1 : 0, ...place(x), tz: x.state ? rowZone(x) : null, hour: null, day: null, ourHour: null, campaign: null, caller: names.get(x.setter_id) ?? null, attempt: null, script: null })
  }
  return out
}
const VIEWS: { key: string; label: string; one: string; get: (r: Row) => string | null; order?: string[]; hint?: string }[] = [
  { key: 'sheet', label: 'Data sheet', one: 'data sheet', get: (r) => r.sheet },
  { key: 'industry', label: 'Industry', one: 'industry', get: (r) => r.industry },
  { key: 'state', label: 'State', one: 'state', get: (r) => r.state },
  { key: 'hour', label: 'Time of day, their clock', one: 'hour', get: (r) => (r.hour === null ? null : hourName(r.hour)), order: Array.from({ length: 24 }, (_x, i) => hourName(i)) },
  { key: 'day', label: 'Day of the week', one: 'day', get: (r) => (r.day === null ? null : DAYS[r.day]!), order: DAYS },
  { key: 'ourHour', label: 'Time of day, our clock', one: 'hour', get: (r) => (r.ourHour === null ? null : hourName(r.ourHour)), order: Array.from({ length: 24 }, (_x, i) => hourName(i)) },
  { key: 'zone', label: 'Time zone', one: 'time zone', get: (r) => (r.tz ? zoneName(r.tz) : null) },
  { key: 'town', label: 'Town', one: 'town', get: (r) => (r.town ? `${r.town}${r.state ? `, ${r.state}` : ''}` : null) },
  { key: 'campaign', label: 'Campaign', one: 'campaign', get: (r) => r.campaign },
  { key: 'script', label: 'Script', one: 'script', get: (r) => r.script },
  { key: 'caller', label: 'Who called', one: 'person', get: (r) => r.caller },
  { key: 'attempt', label: 'Which try', one: 'try', get: (r) => (r.attempt === null ? null : r.attempt >= 6 ? '6th or later' : ['1st call', '2nd call', '3rd call', '4th call', '5th call'][r.attempt - 1]!), order: ['1st call', '2nd call', '3rd call', '4th call', '5th call', '6th or later'] },
  { key: 'quality', label: 'Lead quality', one: 'quality', get: (r) => r.quality, order: ['Strong', 'Good', 'Fair', 'Weak'] },
  { key: 'name', label: 'Owner name known before', one: 'answer', get: (r) => (r.hasName === null ? null : r.hasName ? 'Name known' : 'No name yet'), order: ['Name known', 'No name yet'] },
]
/** What calling cost in that time: the setters' salaries for those days and their commissions: what was really paid, or what is still owed. */
function costOf(s: Span) {
  const fx = rate().rate, ids = setterIds(), staff = all("SELECT * FROM staff WHERE deleted_at IS NULL AND user_id IS NOT NULL").filter((x) => ids.has(x.user_id)), to = [s.toDay, today()].sort()[0]!, first = one("SELECT MIN(started_at) t FROM calls WHERE deleted_at IS NULL AND confirmed_at IS NOT NULL")?.t, from = [s.fromDay, first ? local(first).toISODate()! : to].sort()[1]!
  const pay = staff.reduce((n, x) => { const a = [from, x.start_date || from].sort()[1]!, b = x.status === 'Former' && x.end_date && x.end_date < to ? x.end_date : to; if (x.status === 'Former' && !x.end_date) return n; const days = Math.round(DateTime.fromISO(b).diff(DateTime.fromISO(a), 'days').days) + 1; return days > 0 ? n + (monthlyPay(x).usd * 12 * days) / 365 : n }, 0)
  const naira = Number(one(`SELECT COALESCE(SUM(CASE WHEN c.status='Paid' THEN ${PAID_NGN} ELSE c.amount END),0) n FROM commissions c WHERE c.deleted_at IS NULL AND c.held_on>=? AND c.held_on<=?`, s.fromDay, s.toDay)!.n), bonus = fx ? naira / fx : 0
  return { salaries: Math.round(pay * 100) / 100, commissions: Math.round(bonus * 100) / 100, total: Math.round((pay + bonus) * 100) / 100, noPay: staff.filter((x) => !x.pay_ngn && !x.pay_usd).length, setters: staff.length }
}
const rates = (n: Sums, cost: number | null, all_: number) => { const c = cost === null ? null : all_ ? (cost * n.dials) / all_ : 0; return { ...n, connect: pct(n.spoken, n.dials), book: pct(n.booked, n.dials), talkBook: pct(n.booked, n.spoken), show: pct(n.held, n.held + n.missed), perMeeting: n.booked ? Math.round((n.dials / n.booked) * 10) / 10 : null, cost: c === null ? null : Math.round(c * 100) / 100, costBooked: c === null || !n.booked ? null : Math.round((c / n.booked) * 100) / 100, costHeld: c === null || !n.held ? null : Math.round((c / n.held) * 100) / 100, costClient: c === null || !n.won ? null : Math.round((c / n.won) * 100) / 100 } }
const plus = (a: Sums, r: Row) => { for (const k of SUM) a[k] += r[k] }
/** A group needs enough calls before it can be called the best. */
export const ENOUGH = 30
export function winning(a: Actor, q: Record<string, string>) {
  const s = period(q.period || '90', q.from, q.to), pick = (r: Row) => (!q.industry || r.industry === q.industry) && (!q.state || r.state === q.state) && (!q.sheet || r.sheetId === q.sheet) && (!q.caller || r.caller === q.caller), every = read(s), rows = every.filter(pick), money = level(a, 'staff_payments') >= 2, spent = money ? costOf(s) : null, dialsAll = every.reduce((n, r) => n + r.dials, 0), T = zero(); for (const r of rows) plus(T, r)
  // The cost is shared by calls, so a filter shows its own part.
  const cost = spent ? (dialsAll ? (spent.total * T.dials) / dialsAll : 0) : null, total = rates(T, cost, T.dials)
  const views = VIEWS.map((v) => {
    const m = new Map<string, Sums>(); let unknown = 0; for (const r of rows) { const k = v.get(r); if (!k) { unknown += r.dials; continue } let g = m.get(k); if (!g) m.set(k, (g = zero())); plus(g, r) }
    let L = [...m].map(([k, n]) => ({ k, ...rates(n, cost, T.dials) })); L = v.order ? L.sort((x, y) => v.order!.indexOf(x.k) - v.order!.indexOf(y.k)) : L.sort((x, y) => y.booked - x.booked || y.held - x.held || (y.book ?? 0) - (x.book ?? 0) || y.dials - x.dials)
    const able = L.filter((x) => x.dials >= ENOUGH), best = able.filter((x) => x.booked).sort((x, y) => (y.book ?? 0) - (x.book ?? 0) || y.booked - x.booked)[0] ?? null, most = [...L].sort((x, y) => y.booked - x.booked || y.dials - x.dials)[0], talk = able.filter((x) => x.spoken).sort((x, y) => (y.connect ?? 0) - (x.connect ?? 0))[0] ?? null
    return { key: v.key, label: v.label, one: v.one, ordered: !!v.order, groups: L.length, unknown, rows: L.slice(0, 60), best: best && { k: best.k, book: best.book, booked: best.booked, dials: best.dials }, most: most?.booked ? { k: most.k, booked: most.booked } : null, talk: talk && { k: talk.k, connect: talk.connect, dials: talk.dials } }
  }).filter((v) => v.rows.length)
  const grid = (key: 'spoken' | 'booked' | 'dials') => { const g = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]); for (const r of rows) if (r.hour !== null && r.day !== null) g[r.day]![r.hour]! += r[key]; return g }
  const line = new Map<string, Sums>(), get = (k: string) => views.find((v) => v.key === k)
  // What to do with it, in words. Only said when there are enough calls behind it.
  const tips: string[] = [], h = get('hour'), st = get('state'), ind = get('industry'), sh = get('sheet'), d = get('day'), at = get('attempt')
  if (h?.best) tips.push(`Call more at ${h.best.k} on their clock. ${h.best.booked} ${h.best.booked === 1 ? 'meeting' : 'meetings'} from ${h.best.dials.toLocaleString('en-US')} calls (${h.best.book}%).`); else if (h?.talk) tips.push(`People pick up most at ${h.talk.k} on their clock: ${h.talk.connect}% of ${h.talk.dials.toLocaleString('en-US')} calls.`)
  if (d?.best && d.groups > 1) tips.push(`${d.best.k} is the best day: ${d.best.book}% of calls book a meeting.`); if (ind?.best && ind.groups > 1) tips.push(`${ind.best.k} books best of the industries: ${ind.best.book}% of ${ind.best.dials.toLocaleString('en-US')} calls.`)
  if (st?.best && st.groups > 1) tips.push(`${st.best.k} books best of the states: ${st.best.book}% of ${st.best.dials.toLocaleString('en-US')} calls.`); if (sh?.best && sh.groups > 1) tips.push(`Best sheet: ${sh.best.k}, ${sh.best.booked} booked from ${sh.best.dials.toLocaleString('en-US')} calls.`)
  const weak = sh?.rows.filter((r) => r.dials >= 200 && !r.booked) ?? []; for (const w of weak.slice(0, 2)) tips.push(`${w.k} has ${w.dials.toLocaleString('en-US')} calls and no meeting yet. Rest it, or try another script.`)
  const late = at?.rows.filter((r) => r.k !== '1st call').reduce((n, r) => n + r.booked, 0) ?? 0; if (late && T.booked) tips.push(`${late} of ${T.booked} meetings came from a second call or later, so keep calling back.`)
  void line; void json
  return { asOf: new Date().toISOString(), span: s, money, spent, total, views, enough: ENOUGH, heat: { spoken: grid('spoken'), booked: grid('booked'), dials: grid('dials') }, tips, choices: { industries: [...new Set(every.map((r) => r.industry).filter(Boolean))].sort(), states: [...new Set(every.map((r) => r.state).filter(Boolean))].sort(), callers: [...new Set(every.map((r) => r.caller).filter(Boolean))].sort(), sheets: [...new Map(every.filter((r) => r.sheetId).map((r) => [r.sheetId, r.sheet]))].sort((x, y) => String(x[1]).localeCompare(String(y[1]))) } }
}
export function winningRoutes(route: Route) {
  const N = { needs: ['winning', 2] as [any, any] }
  route('GET', '/api/winning', N, (a, q) => winning(a, q.query))
  route('GET', '/api/winning.csv', { ...N, about: 'Downloaded the winning lists', kind: 'download' }, (a, q) => { const w = winning(a, q.query), H = ['Group', 'Value', 'Calls', 'Spoken to', 'Decision makers', 'Meetings booked', 'Meetings held', 'Not held', 'Clients won', 'Answered %', 'Booked % of calls', 'Booked % of conversations', 'Showed up %', ...(w.money ? ['Cost', 'Cost per booked meeting', 'Cost per held meeting', 'Cost per client'] : [])]; return sendFile(q.reply, csv([['Winning lists', `${w.span.fromDay} to ${w.span.toDay}`], [], H, ...w.views.flatMap((v) => v.rows.map((r) => [v.label, r.k, r.dials, r.spoken, r.dms, r.booked, r.held, r.missed, r.won, r.connect, r.book, r.talkBook, r.show, ...(w.money ? [r.cost, r.costBooked, r.costHeld, r.costClient] : [])]))]), 'text/csv', { download: 'Winning lists.csv' }) })
}
