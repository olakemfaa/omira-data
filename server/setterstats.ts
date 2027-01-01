// The appointment setter scoreboard: rankings, awards and every statistic, for a day, a week, a month, a quarter, a year or all time. And the reports made from the same numbers.
// Nothing is stored twice: a report reads the calls of its own days, so a result that is corrected later is right in the report too.
import { AppError } from './config.ts'
import { all, now, one } from './db.ts'
import { level, peopleWith, type Actor } from './auth.ts'
import { csv, sendFile, type Route } from './http.ts'
import { shifts } from './hub.ts'
import { notify } from './notify.ts'
import { numbers, ratios, setterIds, setterProgress } from './sales.ts'
import { setterGoal } from '../shared/schema.ts'
import { DateTime, local, period, today, zone, type Span } from './time.ts'

const F = ['dials', 'spoken', 'dms', 'dm_names', 'emails', 'callbacks', 'bookings', 'talk'] as const
type Sums = Record<(typeof F)[number], number>
export type Kind = 'week' | 'month' | 'quarter'
export const KINDS: Kind[] = ['week', 'month', 'quarter']
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null), blank = (): Sums => Object.fromEntries(F.map((k) => [k, 0])) as Sums
/** What a setter gets from calls: meetings, callbacks, names of decision makers and emails. The same sum MIRODATA used. */
export const deliverables = (n: { bookings: number; callbacks: number; dm_names: number; emails: number }) => n.bookings + n.callbacks + n.dm_names + n.emails
/** The setters as one value for a query. */
const list = (S: Set<string>) => JSON.stringify([...S])
const between = (from: string, to: string): Span => period('custom', from, to)
type Tab = 'scoreboard' | 'setterreports'
const mine = (a: Actor, tab: Tab, u?: string) => (level(a, tab) >= 2 ? u || undefined : a.userId)

/** Every number for a stretch of time, for the team and for each setter, ranked by meetings held, then booked, then calls. Calls by anybody whose job is not appointment setter are left out. */
function count(s: Span, u?: string) {
  const S = setterIds(), n = numbers(s, u, S), p = [s.from, s.to, ...(u ? [u] : [])], meet = new Map(all(`SELECT setter_id k, SUM(status='Held') held, SUM(status='Not held') missed, SUM(status IN ('Scheduled','Confirmed')) coming FROM meetings WHERE deleted_at IS NULL AND starts_at>=? AND starts_at<? AND setter_id IS NOT NULL ${u ? 'AND setter_id=?' : ''} GROUP BY setter_id`, ...p).filter((r) => S.has(r.k)).map((r) => [r.k as string, r])), work = new Map<string, number>(), clocked: { day: string; user_id: string; worked: number }[] = []
  for (const k of shifts(`k.started_at>=? AND k.started_at<?${u ? ' AND k.user_id=?' : ''}`, ...p)) if (S.has(k.user_id)) { work.set(k.user_id, (work.get(k.user_id) ?? 0) + k.worked); clocked.push({ day: k.day, user_id: k.user_id, worked: k.worked }) }
  const known = all('SELECT id, name, avatar, status FROM users').filter((r) => S.has(r.id)), active = new Map(known.map((r) => [r.id as string, r])), setters = known.filter((r) => r.status === 'active').map((r) => r.id as string)
  const more = (x: any, cells: typeof n.cells, m: any[], secs: number) => { const held = m.reduce((t, r) => t + (r.held ?? 0), 0), missed = m.reduce((t, r) => t + (r.missed ?? 0), 0), on = cells.filter((c) => c.dials > 0); return { ...x, deliverables: deliverables(x), delRate: pct(deliverables(x), x.spoken), held, missed, coming: m.reduce((t, r) => t + (r.coming ?? 0), 0), showRate: held + missed ? Math.round((held / (held + missed)) * 100) : null, worked: secs, perHour: secs >= 600 ? Math.round((x.dials / (secs / 3600)) * 10) / 10 : null, days: on.length, goalDays: on.filter((c) => setterGoal(c).met).length, perDay: on.length ? Math.round(x.dials / on.length) : null } }
  const by = new Map(n.people.map((r) => [r.id, r])), ids = new Set([...by.keys(), ...meet.keys(), ...work.keys(), ...setters].filter((id) => !u || id === u)), empty = { ...ratios({ ...blank(), answered: 0, interested: 0, scored: 0, score: 0, wrap: 0, wraps: 0 }) }
  const people = [...ids].map((id) => ({ ...more(by.get(id) ?? empty, n.cells.filter((c) => c.user_id === id), meet.has(id) ? [meet.get(id)] : [], work.get(id) ?? 0), id, name: String(active.get(id)?.name ?? 'Unassigned'), avatar: active.get(id)?.avatar ?? null })).sort((a: any, b: any) => b.held - a.held || b.bookings - a.bookings || b.dials - a.dials || a.name.localeCompare(b.name)) as any[]
  return { n, clocked, total: more(n.total, n.cells, [...meet.values()], [...work.values()].reduce((a, b) => a + b, 0)) as any, people }
}
const stepOf = (d: string, by: string) => { const x = DateTime.fromISO(d); return by === 'day' ? d : by === 'week' ? x.startOf('week').toISODate()! : by === 'quarter' ? `${x.year} Q${x.quarter}` : d.slice(0, 7) }
/** The same days split into steps, with an empty step where nobody called. */
function split(cells: any[], from: string, to: string, by: 'day' | 'week' | 'month' | 'quarter', clocked: { day: string; user_id: string; worked: number }[] = []) {
  const out = new Map<string, any>(); let x = DateTime.fromISO(from).startOf(by); const end = DateTime.fromISO(to); for (let i = 0; x <= end && i < 400; i++) { out.set(stepOf(x.toISODate()!, by), { ...blank(), deliverables: 0, worked: 0, who: {} }); x = x.plus({ [by + 's']: 1 }) }
  for (const c of cells) { const g = out.get(stepOf(c.day, by)); if (!g) continue; const w = (g.who[c.user_id] ??= { ...blank(), deliverables: 0, worked: 0 }); for (const k of F) { g[k] += c[k] ?? 0; w[k] += c[k] ?? 0 } g.deliverables += deliverables(c); w.deliverables += deliverables(c) }
  for (const c of clocked) { const g = out.get(stepOf(c.day, by)); if (!g) continue; const w = (g.who[c.user_id] ??= { ...blank(), deliverables: 0, worked: 0 }); g.worked += c.worked; w.worked += c.worked }
  return [...out].map(([k, g]) => ({ k, ...g }))
}
/** What the calls were made to. Days typed in by hand have no calls behind them, so they are not in these. */
const sources = (s: Span, u?: string) => all(`SELECT COALESCE(NULLIF(h.industry,''), NULLIF(h.name,''), 'No data sheet') k, COUNT(*) dials, SUM(COALESCE(c.human,0)) spoken, SUM(COALESCE(c.outcome='Meeting booked',0)) bookings, SUM(COALESCE(c.outcome='Meeting booked',0) + COALESCE(c.email_got,0) + COALESCE(c.dm_name_got,0) + (COALESCE(c.outcome='Callback requested',0) OR COALESCE(c.got_callback,0))) deliverables FROM calls c LEFT JOIN main.leads l ON l.id=c.lead_id LEFT JOIN sheets h ON h.id=l.sheet_id WHERE c.deleted_at IS NULL AND c.direction='Outbound' AND c.confirmed_at IS NOT NULL AND c.started_at>=? AND c.started_at<? AND c.user_id IN (SELECT value FROM json_each(?)) ${u ? 'AND c.user_id=?' : ''} GROUP BY k ORDER BY dials DESC LIMIT 40`, ...[s.from, s.to, list(setterIds()), ...(u ? [u] : [])]).map((r) => ({ ...r, answered: pct(r.spoken, r.dials), rate: pct(r.deliverables, r.dials) })) as any[]
const UNITS = ['day', 'week', 'month', 'quarter', 'year'] as const
type Unit = (typeof UNITS)[number]
/** The time somebody chose: a day, week, month, quarter or year (this one, or the one `at` is in), all time, or any two dates. Always with the time just before it, to compare with. */
function chosen(q: Record<string, string>) {
  const name = q.period === 'today' ? 'day' : q.period ?? 'week', t = today()
  if (name === 'all') { const s = period('all'); return { unit: 'all', s, was: null, against: '', earlier: null, later: null, current: true, label: 'All time' } }
  if (name === 'custom' && q.from && q.to) { const s = period('custom', q.from, q.to), a = DateTime.fromISO(s.fromDay), n = Math.round(DateTime.fromISO(s.toDay).diff(a, 'days').days) + 1; return { unit: 'custom', s, was: between(a.minus({ days: n }).toISODate()!, a.minus({ days: 1 }).toISODate()!), against: n === 1 ? 'the day before' : `the ${n} days before`, earlier: null, later: null, current: s.fromDay <= t && s.toDay >= t, label: s.label } }
  const unit = (UNITS.includes(name as Unit) ? name : 'week') as Unit, at = /^\d{4}-\d\d-\d\d$/.test(q.at ?? '') ? DateTime.fromISO(q.at!, { zone: zone() }) : local(), d = (at.isValid && at <= local() ? at : local()).startOf(unit), end = d.endOf(unit).toISODate()!, current = end >= t, s = between(d.toISODate()!, [end, t].sort()[0]!)
  // A time that is not over yet is compared with the same part of the one before, so it is fair.
  const p = d.minus({ [unit + 's']: 1 }), pEnd = p.endOf(unit).toISODate()!, upTo = current ? [p.plus({ days: Math.round(DateTime.fromISO(t).diff(DateTime.fromISO(s.fromDay), 'days').days) }).toISODate()!, pEnd].sort()[0]! : pEnd, was = between(p.toISODate()!, upTo)
  if (unit === 'day' && current) was.to = local().minus({ days: 1 }).toUTC().toISO()!
  return { unit, s, was, against: unit === 'day' ? (current ? 'yesterday by this time' : 'the day before') : upTo === pEnd ? `the ${unit} before` : `the same days of the ${unit} before`, earlier: p.toISODate()!, later: current ? null : d.plus({ [unit + 's']: 1 }).toISODate()!, current, label: unit === 'day' ? d.toFormat('cccc, LLL d, yyyy') : unit === 'year' ? String(d.year) : nameOf(unit, d) }
}
const AWARDS: [string, string, string][] = [['dials', 'Most calls', 'calls'], ['bookings', 'Most meetings booked', 'booked'], ['held', 'Most meetings held', 'held'], ['dms', 'Most decision makers reached', 'decision makers'], ['dm_names', 'Most decision maker names', 'names'], ['emails', 'Most emails collected', 'emails'], ['callbacks', 'Most callbacks set', 'callbacks'], ['spoken', 'Most people spoken to', 'conversations']]
/** The winners of each award: everybody tied at the top, and nobody when nobody did any. */
const winners = (rows: any[]) => AWARDS.map(([k, title, unit]) => { const top = Math.max(0, ...rows.map((r) => r[k])); return { k, title, unit, n: top, who: top > 0 ? rows.filter((r) => r[k] === top).map((r) => r.name) : [] } }).concat((() => { const ok = rows.filter((r) => r.dials >= 100 && r.bookingRate !== null), top = Math.max(0, ...ok.map((r) => r.bookingRate)); return [{ k: 'bookingRate', title: 'Best booking rate', unit: '% of calls (100 calls or more)', n: top, who: top > 0 ? ok.filter((r) => r.bookingRate === top).map((r) => r.name) : [] }] })())
/** What only the person and whoever may see everybody's numbers can see. */
const PRIVATE = ['worked', 'perHour', 'days', 'goalDays', 'perDay', 'scored', 'score', 'avgScore', 'wrap', 'wraps', 'avgWrap'], open = (r: any) => Object.fromEntries(Object.entries(r).filter(([k]) => !PRIVATE.includes(k)))
/** The whole page. Everybody who can open it sees the team's rankings, totals and awards. The details of one person are for that person and for whoever may see everybody's. */
export function scoreboard(a: Actor, q: Record<string, string>) {
  const every = level(a, 'scoreboard') >= 2, S = setterIds(), u = !q.user ? undefined : every && q.user !== 'me' ? q.user : a.userId, w = chosen(q), s = w.s, x = count(s, u), all_ = w.unit === 'all', from = all_ ? x.n.days[0]?.day ?? s.toDay : s.fromDay, len = Math.round(DateTime.fromISO(s.toDay).diff(DateTime.fromISO(from), 'days').days) + 1, full = every || !!u, show = full ? (r: any) => r : open
  const by = (['day', 'week', 'month', 'quarter'].includes(q.by ?? '') && !(q.by === 'day' && len > 120) ? q.by : len <= 31 ? 'day' : len <= 190 ? 'week' : 'month') as 'day' | 'week' | 'month' | 'quarter', week = Array.from({ length: 7 }, () => ({ ...blank(), deliverables: 0, days: new Set<string>() }))
  for (const c of x.n.cells) { const y = week[DateTime.fromISO(c.day).weekday - 1]!; for (const k of F) y[k] += c[k] ?? 0; y.deliverables += deliverables(c); if (c.dials) y.days.add(c.day) }
  const L = local().startOf('month'), months = u ? null : [0, 1, 2, 3, 4, 5].map((i) => { const m = L.minus({ months: i }), c = count(between(m.toISODate()!, m.endOf('month').toISODate()!)); return { month: m.toFormat('yyyy-MM'), label: m.toFormat('LLLL yyyy'), awards: winners(c.people), total: { dials: c.total.dials, bookings: c.total.bookings, held: c.total.held } } })
  const goal = every ? u : a.userId
  return { asOf: now(), unit: w.unit, label: w.label, against: w.against, earlier: w.earlier, later: w.later, current: w.current, span: { from, to: s.toDay, days: len }, by, every, full, user: u ?? null, me: S.has(a.userId), setters: every ? all("SELECT id, name FROM users WHERE id IN (SELECT value FROM json_each(?)) AND (status='active' OR id IN (SELECT user_id FROM calls WHERE user_id IS NOT NULL UNION SELECT user_id FROM setter_days)) ORDER BY name", list(S)) : [], today: setterProgress(numbers(period('today'), goal, S), goal), total: show(x.total) as any, people: x.people.map(show) as any[], before: w.was && (show(count(w.was, u).total) as any), time: split(x.n.cells, from, s.toDay, by, full ? x.clocked : []), weekday: full ? week.map((y, i) => ({ ...y, k: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i], days: y.days.size })) : null, hours: full ? x.n.hours : null, results: full ? x.n.results : null, sources: full ? sources(s, u) : null, typed: x.n.cells.filter((c) => c.typed).length, months }
}

// ---------- the reports ----------
const start = (kind: Kind, key: string): DateTime => { const Q = /^(\d{4})-Q([1-4])$/.exec(key), d = kind === 'quarter' ? (Q ? DateTime.fromObject({ year: Number(Q[1]), month: Number(Q[2]) * 3 - 2, day: 1 }, { zone: zone() }) : null) : kind === 'month' ? (/^\d{4}-\d\d$/.test(key) ? DateTime.fromISO(key + '-01', { zone: zone() }) : null) : /^\d{4}-\d\d-\d\d$/.test(key) ? DateTime.fromISO(key, { zone: zone() }).startOf('week') : null; if (!d?.isValid) throw new AppError(404, 'not_found', 'That report was not found.'); return d }
const keyOf = (kind: Kind, d: DateTime) => (kind === 'quarter' ? `${d.year}-Q${d.quarter}` : kind === 'month' ? d.toFormat('yyyy-MM') : d.startOf('week').toISODate()!)
function nameOf(kind: Kind, d: DateTime) { const e = d.endOf(kind); return kind === 'quarter' ? `Quarter ${d.quarter}, ${d.year}` : kind === 'month' ? d.toFormat('LLLL yyyy') : `${d.toFormat('LLL d')} to ${e.month === d.month ? e.toFormat('d') : e.toFormat('LLL d')}, ${e.year}` }
/** A report is ready at 6 in the evening of its last day. Until then it shows the numbers so far. */
const readyAt = (kind: Kind, d: DateTime) => d.endOf(kind).startOf('day').plus({ hours: 18 })
const spanOf = (kind: Kind, d: DateTime) => between(d.toISODate()!, d.endOf(kind).toISODate()!), NAMES: Record<Kind, string> = { week: 'Weekly', month: 'Monthly', quarter: 'Quarterly' }
const some = (n: number, one: string, more = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`, said = (L: string[]) => (L.length < 3 ? L.join(' and ') : `${L.slice(0, -1).join(', ')} and ${L.at(-1)}`)

/** The list of every report there is, newest first, each with its main numbers. */
export function reportList(a: Actor, q: Record<string, string>) {
  const u = mine(a, 'setterreports', q.user), S = setterIds(), who = [list(S), ...(u ? [u] : [])], n = numbers({ ...period('all'), toDay: today() }, u, S), firstDay = [...n.days.map((d) => d.day), ...all(`SELECT MIN(starts_at) t FROM meetings WHERE deleted_at IS NULL AND status IN ('Held','Not held') AND setter_id IN (SELECT value FROM json_each(?)) ${u ? 'AND setter_id=?' : ''}`, ...who).map((r) => (r.t ? local(r.t).toISODate()! : ''))].filter(Boolean).sort()[0], held = all(`SELECT starts_at FROM meetings WHERE deleted_at IS NULL AND status='Held' AND setter_id IN (SELECT value FROM json_each(?)) ${u ? 'AND setter_id=?' : ''}`, ...who).map((r) => local(r.starts_at).toISODate()!)
  const made = (kind: Kind, max: number) => { const out: any[] = []; if (!firstDay) return out; let d = local().startOf(kind); for (let i = 0; i < max && d.endOf(kind).toISODate()! >= firstDay; i++, d = d.minus({ [kind + 's']: 1 })) { const f = d.toISODate()!, t = d.endOf(kind).toISODate()!, g = { ...blank(), deliverables: 0 }; for (const c of n.days) if (c.day >= f && c.day <= t) { for (const k of F) g[k] += c[k] ?? 0; g.deliverables += deliverables(c) } out.push({ kind, key: keyOf(kind, d), label: nameOf(kind, d), from: f, to: t, done: local() >= readyAt(kind, d), ...g, held: held.filter((x) => x >= f && x <= t).length }) } return out }
  return { own: level(a, 'setterreports') < 2, week: made('week', 260), month: made('month', 120), quarter: made('quarter', 40) }
}
export function report(kind: Kind, key: string, u?: string) {
  const d = start(kind, key), s = spanOf(kind, d), p = d.minus({ [kind + 's']: 1 }), done = local() >= readyAt(kind, d), x = count(s, u)
  // Half a week is compared with the same half of the week before, so an unfinished report is still fair.
  const cut = !done && today() >= s.fromDay ? Math.round(DateTime.fromISO(today()).diff(DateTime.fromISO(s.fromDay), 'days').days) : null, pEnd = p.endOf(kind).toISODate()!, upTo = cut === null ? pEnd : [p.plus({ days: cut }).toISODate()!, pEnd].sort()[0]!, b = count(between(p.toISODate()!, upTo), u), was = new Map(b.people.map((r) => [r.id, r]))
  const people = x.people.map((r) => { const o = was.get(r.id); return { ...r, was: o ? { dials: o.dials, deliverables: o.deliverables, bookings: o.bookings, spoken: o.spoken } : null } }).filter((r) => r.dials || r.held || r.missed || r.worked || r.was?.dials || one("SELECT 1 x FROM users WHERE id=? AND status='active' AND substr(created_at,1,10)<=?", r.id, s.toDay)), step = kind === 'week' ? 'day' : kind === 'month' ? 'week' : 'month'
  let parts = split(x.n.cells, s.fromDay, [s.toDay, today()].sort()[0]!, step); const run: any = { ...blank(), deliverables: 0 }; parts = parts.map((r) => { for (const k of [...F, 'deliverables'] as const) run[k] += r[k]; const at = step === 'week' ? { from: r.k < s.fromDay ? s.fromDay : r.k, to: [DateTime.fromISO(r.k).plus({ days: 6 }).toISODate()!, s.toDay].sort()[0]! } : null; return { ...r, ...at, so_far: { ...run } } })
  const src = sources(s, u), T = x.total, B = b.total
  return { kind, key: keyOf(kind, d), title: `${NAMES[kind]} report`, label: nameOf(kind, d), from: s.fromDay, to: s.toDay, done, ready: readyAt(kind, d).toUTC().toISO(), before: { label: nameOf(kind, p), from: p.toISODate(), to: upTo, part: upTo !== pEnd, ...B }, earlier: keyOf(kind, p), later: d.plus({ [kind + 's']: 1 }) <= local() ? keyOf(kind, d.plus({ [kind + 's']: 1 })) : null, total: T, people, step, parts, results: x.n.results, hours: x.n.hours, sources: src, asOf: now(), ...words(kind, T, B, people, x.n, src, !!u, upTo !== pEnd) }
}
/** The report in sentences: what went well, and what needs attention. Only things the numbers show. */
function words(kind: Kind, T: any, B: any, people: any[], n: ReturnType<typeof numbers>, src: any[], single: boolean, part: boolean) {
  const good: string[] = [], watch: string[] = [], move = (a: number, b: number) => (b ? Math.round(((a - b) / b) * 100) : null), top = (k: string) => { const m = Math.max(0, ...people.map((r) => r[k])); return m ? { n: m, who: said(people.filter((r) => r[k] === m).map((r) => r.name)) } : null }, before = part ? `the same days of the ${kind} before` : `the ${kind} before`
  const tell = (a: number, b: number, one: string, more: string) => { const m = move(a, b); if (m === null) { if (a) good.push(`${some(a, one, more)}, against none ${before}.`) } else if (m >= 10) good.push(`${some(a, one, more)}, up ${m}% on ${before}.`); else if (m <= -10) watch.push(`${some(a, one, more)}, down ${-m}% on ${before} (${b.toLocaleString('en-US')}).`) }
  if (T.dials || B.dials) { tell(T.dials, B.dials, 'call', 'calls'); tell(T.deliverables, B.deliverables, 'deliverable', 'deliverables'); tell(T.bookings, B.bookings, 'meeting booked', 'meetings booked') }
  if (!single && people.length > 1) { const m = top('bookings'), v = top('deliverables'), c = top('dials'); if (m) good.push(`Most meetings booked: ${m.who}, with ${m.n}.`); if (v) good.push(`Most deliverables: ${v.who}, with ${v.n}.`); if (c) good.push(`Most calls: ${c.who}, with ${c.n.toLocaleString('en-US')}.`) }
  const day = [...n.days].sort((a, b) => deliverables(b) - deliverables(a) || b.dials - a.dials)[0]; if (day && n.days.length > 1 && deliverables(day)) good.push(`Best day: ${DateTime.fromISO(day.day).toFormat('cccc, LLL d')}, with ${some(deliverables(day), 'deliverable')} from ${some(day.dials, 'call')}.`)
  const hour = n.hours.map((h, i) => ({ ...h, i, r: h.dials ? h.spoken / h.dials : 0 })).filter((h) => h.dials >= 20).sort((a, b) => b.r - a.r)[0]; if (hour && hour.r) good.push(`Best hour to call: ${hour.i % 12 || 12} ${hour.i < 12 ? 'AM' : 'PM'}, when ${Math.round(hour.r * 100)}% of ${hour.dials} calls were answered.`)
  const best = src.filter((r) => r.dials >= 30 && r.k !== 'No data sheet').sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0)); if (best.length > 1 && best[0].rate) good.push(`Best list: ${best[0].k}, with ${some(best[0].deliverables, 'deliverable')} from ${some(best[0].dials, 'call')}.`); if (T.showRate !== null && T.held) good.push(`${some(T.held, 'meeting')} held. ${T.showRate}% of people showed up.`)
  if (T.missed) watch.push(`${some(T.missed, 'meeting was', 'meetings were')} not held.`)
  for (const r of people) { const w = single ? 'You' : r.name; if (!r.dials) { if (!single || !T.dials) watch.push(`${w} made no calls.`); continue } if (r.days >= 2 && r.goalDays / r.days < 0.5) watch.push(`${w} reached the daily goal on ${r.goalDays} of ${some(r.days, 'day')}.`); if (r.dials >= 300 && !r.bookings) watch.push(`${w} booked no meeting from ${some(r.dials, 'call')}.`); if (r.dials >= 100 && r.connectRate !== null && T.connectRate && r.connectRate < T.connectRate * 0.6) watch.push(`${w} reached somebody on ${r.connectRate}% of calls. The team reached ${T.connectRate}%.`) }
  return { good, watch }
}
/** At the end of every week, month and quarter, everybody who may see the numbers is told, and each setter gets their own. */
const told = new Set<string>()
export function reportReminders() {
  const L = local(); for (const kind of KINDS) {
    let d = L.startOf(kind); if (L < readyAt(kind, d)) d = d.minus({ [kind + 's']: 1 }); if (L.diff(readyAt(kind, d), 'hours').hours > 48) continue
    const key = keyOf(kind, d); if (told.has(`${kind}:${key}`)) continue; const T = count(spanOf(kind, d)); if (!T.total.dials && !T.total.bookings) continue; told.add(`${kind}:${key}`); const link = `/sales/reports?kind=${kind}&at=${key}`, seeAll = peopleWith('setterreports', 2), line = (r: any) => `${some(r.dials, 'call')}, ${some(r.deliverables, 'deliverable')}, ${some(r.bookings, 'meeting')} booked.`
    notify(seeAll, { title: `The ${NAMES[kind].toLowerCase()} setter report is ready`, body: `${nameOf(kind, d)}: ${line(T.total)}`, link, kind: 'sales', once: `setterreport:${kind}:${key}` })
    for (const r of T.people) if (r.dials && !seeAll.includes(r.id) && peopleWith('setterreports', 1).includes(r.id)) notify(r.id, { title: `Your ${NAMES[kind].toLowerCase()} report is ready`, body: `${nameOf(kind, d)}: ${line(r)}`, link, kind: 'sales', once: `setterreport:${kind}:${key}` })
  }
}
const COLS: [string, (r: any) => any][] = [['Calls', (r) => r.dials], ['Spoken to', (r) => r.spoken], ['Decision makers', (r) => r.dms], ['DM names', (r) => r.dm_names], ['Emails', (r) => r.emails], ['Callbacks', (r) => r.callbacks], ['Meetings booked', (r) => r.bookings], ['Deliverables', (r) => r.deliverables], ['Meetings held', (r) => r.held], ['Not held', (r) => r.missed], ['Answered %', (r) => r.connectRate], ['Booking %', (r) => r.bookingRate], ['Talk minutes', (r) => Math.round(r.talk / 60)], ['Hours on the clock', (r) => Math.round(r.worked / 360) / 10], ['Calls an hour', (r) => r.perHour], ['Days called', (r) => r.days], ['Goal days', (r) => r.goalDays], ['Call score of 18', (r) => r.avgScore]]
export function setterStatsRoutes(route: Route) {
  const kindOf = (k: string) => { if (!KINDS.includes(k as Kind)) throw new AppError(404, 'not_found', 'That report was not found.'); return k as Kind }, S = { needs: ['scoreboard', 1] as [any, any] }, R = { needs: ['setterreports', 1] as [any, any] }
  route('GET', '/api/scoreboard', S, (a, q) => scoreboard(a, q.query))
  route('GET', '/api/scoreboard.csv', { ...S, about: 'Downloaded the setter numbers', kind: 'download' }, (a, q) => { const u = q.query.user === 'me' ? a.userId : mine(a, 'scoreboard', q.query.user), s = chosen(q.query).s, x = count(s, u); return sendFile(q.reply, csv([['Appointment setter numbers', `${s.fromDay} to ${s.toDay}`], [], ['Setter', ...COLS.map((c) => c[0])], ...x.people.map((p) => [p.name, ...COLS.map((c) => c[1](p) ?? '')]), ...(x.people.length > 1 ? [['Team', ...COLS.map((c) => c[1](x.total) ?? '')]] : []), [], ['Day', 'Setter', 'Calls', 'Spoken to', 'Decision makers', 'DM names', 'Emails', 'Callbacks', 'Meetings booked', 'Deliverables', 'Talk minutes', 'Typed in'], ...x.n.cells.map((c) => [c.day, c.name, c.dials, c.spoken, c.dms, c.dm_names, c.emails, c.callbacks, c.bookings, deliverables(c), Math.round(c.talk / 60), c.typed ? 'Yes' : ''])]), 'text/csv', { download: 'Setter numbers.csv' }) })
  route('GET', '/api/setters/reports', R, (a, q) => reportList(a, q.query))
  route('GET', '/api/setters/reports/:kind/:key', R, (a, q) => ({ ...report(kindOf(q.params.kind!), q.params.key!, mine(a, 'setterreports', q.query.user)), own: level(a, 'setterreports') < 2 }))
  route('GET', '/api/setters/reports/:kind/:key/file.csv', { ...R, about: 'Downloaded a setter report', kind: 'download' }, (a, q) => { const r = report(kindOf(q.params.kind!), q.params.key!, mine(a, 'setterreports', q.query.user)); q.note({ target: r.label }); return sendFile(q.reply, csv([[r.title, r.label], [], ['Setter', ...COLS.map((c) => c[0])], ...r.people.map((p) => [p.name, ...COLS.map((c) => c[1](p) ?? '')]), ...(r.people.length > 1 ? [['Team', ...COLS.map((c) => c[1](r.total) ?? '')]] : [])]), 'text/csv', { download: `Setter report ${r.key}.csv` }) })
}
