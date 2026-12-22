// The statistics behind the payment tracker: every payment recorded here, together with the older ones copied from MIRODATA.
import { all } from './db.ts'
import { denied } from './config.ts'
import { level, type Actor } from './auth.ts'
import { nameKey, nameWords, samePerson } from './archive.ts'
import { scope } from './crud.ts'
import { csv, sendFile, type Route } from './http.ts'
import { rate } from './rules.ts'
import { byKey } from '../shared/schema.ts'
import { DateTime, local, today } from './time.ts'

type Row = { id: string; old: boolean; date: string; who: string; reason: string; group: string; state: string; how: string; ngn: number; proof: boolean; covers: string; note: string }
/** MIRODATA used other words for the same things. */
const SAME: Record<string, string> = { Reimbursement: 'Refund of expenses', 'Data allowance': 'Data or power allowance' }
export const SIZES: [string, number, number][] = [['Under ₦10,000', 0, 10_000], ['₦10,000 to ₦49,999', 10_000, 50_000], ['₦50,000 to ₦99,999', 50_000, 100_000], ['₦100,000 to ₦199,999', 100_000, 200_000], ['₦200,000 to ₦499,999', 200_000, 500_000], ['₦500,000 or more', 500_000, Infinity]]
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], OUT = ['Sent', 'Confirmed'], NONE = 'Not given'
export const TIMES: [string, string][] = [['12m', 'Last 12 months'], ['month', 'This month'], ['last_month', 'Last month'], ['3m', 'Last 3 months'], ['6m', 'Last 6 months'], ['quarter', 'This quarter'], ['last_quarter', 'Last quarter'], ['year', 'This year'], ['last_year', 'Last year'], ['all', 'All time']]

/** What this person may see: their own payments, or everybody's, and the older ones only with the payment archive. */
function rows(a: Actor): { rows: Row[]; own: boolean; fresh: boolean; older: boolean } {
  const l = level(a, 'staff_payments'), older = level(a, 'payarchive') >= 2, fresh = l >= 1; if (!fresh && !older) throw denied(); const out: Row[] = [], staff = all('SELECT id, name, status FROM staff WHERE deleted_at IS NULL ORDER BY name')
  if (fresh) { const s = scope(a, byKey.staff_payments!, 't'); for (const r of all(`SELECT t.*, s.name staff, s.status working, (SELECT COUNT(*) FROM files f WHERE f.resource='staff_payments' AND f.record_id=t.id AND f.deleted_at IS NULL) proof FROM staff_payments t LEFT JOIN staff s ON s.id=t.staff_id WHERE t.deleted_at IS NULL AND ${s.sql}`, ...s.p)) out.push({ id: r.id, old: false, date: String(r.paid_on ?? r.created_at).slice(0, 10), who: r.staff ?? r.recipient ?? 'Unknown', reason: r.category ?? 'Other', group: r.staff_id ? (r.working === 'Former' ? 'Former team member' : 'Team member') : r.category === 'Project work' ? 'Project work' : 'Miscellaneous', state: r.status ?? 'Sent', how: String(r.method ?? '').trim() || NONE, ngn: Number(r.amount_ngn) || 0, proof: r.proof > 0, covers: r.period ?? '', note: r.notes ?? '' }) }
  if (older) for (const r of all('SELECT * FROM old_payments')) out.push({ id: r.id, old: true, date: String(r.paid_on).slice(0, 10), who: r.person ?? 'Unknown', reason: SAME[r.category] ?? r.category ?? 'Other', group: r.group_name ?? 'Miscellaneous', state: 'Sent', how: NONE, ngn: Number(r.amount_ngn) || 0, proof: !!r.file_id, covers: '', note: [r.reason, r.notes].filter(Boolean).join('. ') })
  // One person, one line: names written in another order, or without a middle name, belong together. Today's team name is used when there is one.
  const seen = new Map<string, string>(), times = new Map<string, Map<string, number>>(); for (const r of out) { const k = nameKey(r.who) || r.who, m = times.get(k) ?? new Map<string, number>(); m.set(r.who, (m.get(r.who) ?? 0) + 1); times.set(k, m) }
  const team = new Map<string, string[]>(); for (const s of staff) for (const w of nameWords(s.name)) team.set(w, [...(team.get(w) ?? []), s.name])
  for (const [k, m] of times) { const near = [...new Set(nameWords(k).flatMap((w) => team.get(w) ?? []))].filter((n) => samePerson(n, k)); seen.set(k, near.length === 1 ? near[0]! : [...m].sort((x, y) => y[1] - x[1])[0]![0]) }
  for (const r of out) r.who = seen.get(nameKey(r.who) || r.who) ?? r.who; return { rows: out, own: l === 1 && !older, fresh, older }
}
/** The days a choice of time covers, and the same length of time just before it. */
export function days(name: string, from?: string, to?: string): { from: string | null; to: string | null; was: [string, string] | null } {
  const d = local().startOf('day'), iso = (x: DateTime) => x.toISODate()!, back = (a: DateTime, b: DateTime, was: DateTime, until: DateTime) => ({ from: iso(a), to: iso(b), was: [iso(was), iso(until)] as [string, string] }), m = d.startOf('month'), qr = d.startOf('quarter')
  if (name === 'all') return { from: null, to: null, was: null }
  if (name === 'custom') { const a = DateTime.fromISO(from ?? ''), b = DateTime.fromISO(to ?? ''), n = a.isValid && b.isValid ? Math.round(b.diff(a, 'days').days) + 1 : 0; return { from: a.isValid ? iso(a) : null, to: b.isValid ? iso(b) : null, was: n > 0 ? [iso(a.minus({ days: n })), iso(a.minus({ days: 1 }))] : null } }
  if (name === 'month') return back(m, d, m.minus({ months: 1 }), d.minus({ months: 1 })); if (name === 'last_month') return back(m.minus({ months: 1 }), m.minus({ days: 1 }), m.minus({ months: 2 }), m.minus({ months: 1, days: 1 }).endOf('month'))
  if (name === 'quarter') return back(qr, d, qr.minus({ quarters: 1 }), d.minus({ quarters: 1 })); if (name === 'last_quarter') return back(qr.minus({ quarters: 1 }), qr.minus({ days: 1 }), qr.minus({ quarters: 2 }), qr.minus({ quarters: 1 }).minus({ days: 1 }))
  if (name === 'year') return back(d.startOf('year'), d, d.startOf('year').minus({ years: 1 }), d.minus({ years: 1 })); if (name === 'last_year') { const y = d.startOf('year').minus({ years: 1 }); return back(y, y.endOf('year'), y.minus({ years: 1 }), y.minus({ days: 1 })) }
  const n = name === '3m' ? 3 : name === '6m' ? 6 : 12, a = m.minus({ months: n - 1 }); return back(a, d, a.minus({ months: n }), d.minus({ months: n }))
}
const many = (v?: string) => (v ? v.split('|').filter(Boolean) : []), dayNo = (d: string) => DateTime.fromISO(d).weekday - 1, sizeOf = (n: number) => SIZES.find(([, a, b]) => n >= a && n < b)![0]
export const STEPS = ['day', 'week', 'month', 'quarter', 'year'] as const
const at = (d: string, by: string) => { const x = DateTime.fromISO(d); return by === 'day' ? d : by === 'week' ? x.startOf('week').toISODate()! : by === 'quarter' ? `${x.year} Q${x.quarter}` : by === 'year' ? String(x.year) : d.slice(0, 7) }
/** Every step between the first and the last, so a month with nothing sent shows as a gap. */
function run(first: string, last: string, by: string) { const out: string[] = []; let x = DateTime.fromISO(first).startOf(by as any), n = 0; const end = DateTime.fromISO(last); while (x <= end && n++ < 800) { out.push(at(x.toISODate()!, by)); x = x.plus({ [by + 's']: 1 }) } return out }
type Sum = { k: string; total: number; n: number; people: number; most: number }
function by(L: Row[], f: (r: Row) => string): Sum[] { const m = new Map<string, { total: number; n: number; who: Set<string>; most: number }>(); for (const r of L) { const k = f(r), g = m.get(k) ?? { total: 0, n: 0, who: new Set<string>(), most: 0 }; g.total += r.ngn; g.n++; g.who.add(r.who); g.most = Math.max(g.most, r.ngn); m.set(k, g) } return [...m].map(([k, g]) => ({ k, total: g.total, n: g.n, people: g.who.size, most: g.most })).sort((a, b) => b.total - a.total || b.n - a.n || a.k.localeCompare(b.k)) }
const inOrder = (L: Sum[], keys: readonly string[]) => keys.map((k) => L.find((x) => x.k === k) ?? { k, total: 0, n: 0, people: 0, most: 0 })
const total = (L: Row[]) => L.reduce((n, r) => n + r.ngn, 0)

function pick(a: Actor, q: Record<string, string>) {
  const R = rows(a), reason = many(q.reason), group = many(q.group), state = many(q.state), how = many(q.how), low = Number(q.min) || 0, high = Number(q.max) || Infinity, words = (q.q ?? '').slice(0, 80).toLowerCase().split(/\s+/).filter(Boolean)
  // Everything but the time and the state, so the time before can be compared and planned money can be shown beside it.
  const wide = R.rows.filter((r) => (!q.person || r.who === q.person) && (!reason.length || reason.includes(r.reason)) && (!group.length || group.includes(r.group)) && (!how.length || how.includes(r.how)) && (!q.from_where || (q.from_where === 'old') === r.old) && (!q.proof || (q.proof === 'yes') === r.proof) && r.ngn >= low && r.ngn <= high && (!words.length || words.every((w) => `${r.who} ${r.reason} ${r.note} ${r.how}`.toLowerCase().includes(w))))
  const isIn = (r: Row, f: string | null, t: string | null) => (!f || r.date >= f) && (!t || r.date <= t), T = days(q.time || '12m', q.from, q.to), counts = (r: Row) => (state.length ? state.includes(r.state) : OUT.includes(r.state)); return { R, wide, T, isIn, counts }
}
export function paymentStats(a: Actor, q: Record<string, string>) {
  const { R, wide, T, isIn, counts } = pick(a, q), sent = wide.filter(counts), L = sent.filter((r) => isIn(r, T.from, T.to)), was = T.was ? sent.filter((r) => isIn(r, ...T.was!)) : null, sum = total(L), dates = L.map((r) => r.date).sort(), first = dates[0], last = dates.at(-1)
  const span = first ? Math.max(1, DateTime.fromISO(last!).diff(DateTime.fromISO(first), 'days').days) : 1, step = (STEPS as readonly string[]).includes(q.by ?? '') && !(q.by === 'day' && span > 400) ? q.by! : span <= 45 ? 'day' : span <= 1200 ? 'month' : 'quarter'
  const start = first && T.from && (step !== 'day' || (T.to && DateTime.fromISO(T.to).diff(DateTime.fromISO(T.from), 'days').days < 62)) && T.from > '2000' ? (T.from < first ? T.from : first) : first, stop = first ? (T.to && T.to > last! ? (T.to > today() ? (last! > today() ? last! : today()) : T.to) : last!) : null, keys = first ? run(start!, stop!, step) : []
  const time = inOrder(by(L, (r) => at(r.date, step)), keys), months = by(L, (r) => r.date.slice(0, 7)), monthRun = first ? run(first, stop!, 'month') : [], reasons = by(L, (r) => r.reason), people = by(L, (r) => r.who), sizes = L.map((r) => r.ngn).sort((x, y) => x - y), mid = sizes.length ? (sizes[(sizes.length - 1) >> 1]! + sizes[sizes.length >> 1]!) / 2 : 0
  const fixed = by(R.rows, (r) => r.reason).slice(0, 6).map((r) => r.k), top = fixed.filter((k) => reasons.some((r) => r.k === k)), names = reasons.some((r) => !fixed.includes(r.k)) ? [...top, 'Everything else'] : top, slot = new Map(keys.map((k, i) => [k, i])), stack = names.map((k) => ({ name: k, values: keys.map(() => 0) })); for (const r of L) { const i = slot.get(at(r.date, step)); if (i !== undefined) stack[top.includes(r.reason) ? top.indexOf(r.reason) : top.length]!.values[i]! += r.ngn }
  const M = today().slice(0, 7), B = local().minus({ months: 1 }).toFormat('yyyy-MM'), B2 = local().minus({ months: 1 }).toISODate()!, open = wide.filter((r) => isIn(r, T.from, T.to)), best = [...months].sort((x, y) => y.total - x.total)[0]
  const years = [...new Set(sent.map((r) => r.date.slice(0, 4)))].sort().slice(-4), whoTop = people.slice(0, 15).map((p) => p.k), cols = monthRun.slice(-12)
  return {
    asOf: new Date().toISOString(), rate: rate().rate, own: R.own, older: R.older, fresh: R.fresh, recorded: R.rows.filter((r) => !r.old).length, span: { from: T.from ?? first ?? null, to: T.to ?? last ?? null, first, last }, step,
    sum: { total: sum, n: L.length, people: people.length, average: L.length ? Math.round(sum / L.length) : 0, middle: Math.round(mid), most: sizes.at(-1) ?? 0, least: sizes[0] ?? 0, monthly: monthRun.length ? Math.round(sum / monthRun.length) : 0, months: monthRun.length, perPerson: people.length ? Math.round(sum / people.length) : 0, best: best ? { k: best.k, total: best.total } : null, proof: L.filter((r) => r.proof).length, salary: sum ? Math.round((total(L.filter((r) => r.reason === 'Salary')) / sum) * 1000) / 10 : 0 },
    was: was && { total: total(was), n: was.length, people: new Set(was.map((r) => r.who)).size, from: T.was![0], to: T.was![1] },
    now: { month: M, total: total(sent.filter((r) => r.date.startsWith(M))), before: total(sent.filter((r) => r.date.startsWith(B))), toDate: total(sent.filter((r) => r.date.startsWith(B) && r.date <= B2)) }, planned: { n: open.filter((r) => r.state === 'Planned').length, total: total(open.filter((r) => r.state === 'Planned')) }, failed: { n: open.filter((r) => r.state === 'Failed').length, total: total(open.filter((r) => r.state === 'Failed')) },
    time, stack, fixed, dims: { reason: reasons, person: people, group: by(L, (r) => r.group), state: by(open, (r) => r.state), how: by(L, (r) => r.how), where: by(L, (r) => (r.old ? 'From MIRODATA' : 'Recorded here')), proof: by(L, (r) => (r.proof ? 'With a screenshot' : 'No screenshot')), weekday: inOrder(by(L, (r) => DAYS[dayNo(r.date)]!), DAYS), size: inOrder(by(L, (r) => sizeOf(r.ngn)), SIZES.map((s) => s[0])), month: inOrder(months, monthRun), quarter: first ? inOrder(by(L, (r) => at(r.date, 'quarter')), run(first, stop!, 'quarter')) : [], year: by(L, (r) => r.date.slice(0, 4)).sort((x, y) => x.k.localeCompare(y.k)) },
    // Year against year uses every year, whatever time was chosen, so there is something to compare with.
    years: years.map((y) => ({ name: y, values: Array.from({ length: 12 }, (_, i) => { const k = `${y}-${String(i + 1).padStart(2, '0')}`; return k > M ? null : total(sent.filter((r) => r.date.startsWith(k))) }) })),
    grid: { cols, rows: whoTop.map((w) => { const mine = L.filter((r) => r.who === w); return { k: w, total: total(mine), cells: cols.map((c) => total(mine.filter((r) => r.date.startsWith(c)))) } }) },
    largest: [...L].sort((x, y) => y.ngn - x.ngn || y.date.localeCompare(x.date)).slice(0, 10).map((r) => ({ id: r.id, old: r.old, date: r.date, who: r.who, reason: r.reason, ngn: r.ngn })),
    options: { people: [...new Set(R.rows.map((r) => r.who))].sort((x, y) => x.localeCompare(y, undefined, { sensitivity: 'base' })), reasons: by(R.rows, (r) => r.reason).map((x) => x.k), groups: by(R.rows, (r) => r.group).map((x) => x.k), states: ['Sent', 'Confirmed', 'Planned', 'Failed'].filter((s) => R.rows.some((r) => r.state === s)), hows: by(R.rows, (r) => r.how).map((x) => x.k) },
  }
}
export function payStatsRoutes(route: Route) {
  route('GET', '/api/payments/stats', {}, (a, q) => paymentStats(a, q.query))
  route('GET', '/api/payments/stats.csv', { about: 'Downloaded the payment statistics', kind: 'download' }, (a, q) => {
    if (level(a, 'staff_payments') < 4 && level(a, 'payarchive') < 4) throw denied('Only someone with full control can download this list.')
    const { wide, T, isIn, counts } = pick(a, q.query), L = wide.filter((r) => isIn(r, T.from, T.to) && (q.query.state ? counts(r) : true) && level(a, r.old ? 'payarchive' : 'staff_payments') >= 4).sort((x, y) => y.date.localeCompare(x.date))
    q.note({ detail: { rows: L.length } }); return sendFile(q.reply, csv([['Date', 'Paid to', 'For', 'Group', 'Naira', 'State', 'Sent with', 'Covers', 'Screenshot', 'Where it is from', 'Notes'], ...L.map((r) => [r.date, r.who, r.reason, r.group, r.ngn, r.state, r.how === NONE ? '' : r.how, r.covers, r.proof ? 'Yes' : 'No', r.old ? 'MIRODATA' : 'OMIRA DATA', r.note])]), 'text/csv', { download: 'Omira payments.csv' })
  })
}
