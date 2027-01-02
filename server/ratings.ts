// Who rated which application, and when. Every rating ever given is read back from the history that the app keeps of each change,
// so ratings from before this page existed are counted too. Ratings that came with the old sheet have no time, only the name and day that came with them.
import { all, one, json, run, saveSetting, setting } from './db.ts'
import { level, type Actor } from './auth.ts'
import { getRow } from './crud.ts'
import { CURRENT } from './current.ts'
import { csv, sendFile, type Route } from './http.ts'
import { denied } from './config.ts'
import { byKey } from '../shared/schema.ts'
import { BANDS, TEN, whole } from '../shared/rating.ts'
import { DateTime, dayOf, local, period } from './time.ts'

export type Rate = { at: string | null; day: string | null; who: string; name: string; id: string; person: string; position: string; form: string; came: string; stage: string; from: number | null; to: number | null; why: string | null; kind: 'first' | 'changed' | 'reason' | 'removed' }
const CHANGED = `(changes LIKE '%"review":%' OR changes LIKE '%"review_why":%')`
const n1 = (x: number) => Math.round(x * 10) / 10, avg = (l: number[]) => (l.length ? n1(l.reduce((a, b) => a + b, 0) / l.length) : null), pct = (n: number, of: number) => (of ? n1((n / of) * 100) : null)
const middle = (l: number[]) => { if (!l.length) return null; const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2 }

/** Every rating of the applications that count today. People from a removed form and deleted applications are left out, as they are everywhere else. */
export function ratingLog(only?: string): Rate[] {
  const people = new Map(all(`SELECT id, name, position, form_id, stage, created_at, review, review_why, review_by, review_on FROM applicants t WHERE t.deleted_at IS NULL AND ${only ? 't.id=?' : CURRENT('t.')}`, ...(only ? [only] : [])).map((p) => [p.id as string, p]))
  const forms = new Map(all('SELECT id, title FROM forms').map((f) => [f.id, f.title as string])), users = all('SELECT id, name FROM users'), names = new Map(users.map((u) => [u.id as string, u.name as string])), byName = new Map(users.map((u) => [String(u.name).toLowerCase(), u.id as string]))
  const base = (p: any) => ({ id: p.id, person: p.name, position: p.position || 'Not given', form: forms.get(p.form_id) ?? 'No form', came: p.created_at, stage: p.stage }), L: Rate[] = [], had = new Set<string>()
  for (const h of all(`SELECT record_id, user_id, who, at, changes FROM history WHERE resource='applicants' AND kind='changed' AND ${CHANGED} ${only ? 'AND record_id=?' : ''} ORDER BY id`, ...(only ? [only] : []))) {
    const p = people.get(h.record_id), c = json<any>(h.changes, {}); if (!p || (!c.review && !c.review_why)) continue
    const [from, to] = c.review ?? [null, null], kind = !c.review ? 'reason' : to === null ? 'removed' : from === null ? 'first' : 'changed'
    // A rating that came with the old sheet and was changed here later still counts for whoever gave it first.
    if (from !== null && c.review && !had.has(p.id)) { const was = c.review_by?.[0] || 'Not given', id = byName.get(String(was).toLowerCase()); L.push({ ...base(p), at: null, day: c.review_on?.[0] ?? null, who: id ?? 'name:' + was, name: id ? names.get(id)! : was, from: null, to: from, why: c.review_why?.[0] ?? null, kind: 'first' }) }
    if (c.review) had.add(p.id)
    L.push({ ...base(p), at: h.at, day: dayOf(h.at), who: h.user_id ?? 'name:' + h.who, name: names.get(h.user_id) ?? h.who ?? 'Not given', from, to, why: c.review_why?.[1] ?? null, kind })
  }
  for (const p of people.values()) if (p.review !== null && !had.has(p.id)) { const name = p.review_by || 'Not given', id = byName.get(String(name).toLowerCase()); L.push({ ...base(p), at: null, day: p.review_on ?? null, who: id ?? 'name:' + name, name: id ? names.get(id)! : name, from: null, to: p.review, why: p.review_why, kind: 'first' }) }
  return L.sort((a, b) => (a.at ?? a.day ?? '').localeCompare(b.at ?? b.day ?? ''))
}
const given = (r: Rate) => r.kind === 'first' || r.kind === 'changed'
/** Each application counts once for a person, however often they changed their mind. Their newest rating is the one used. */
const latest = (L: Rate[]) => { const m = new Map<string, Rate>(); for (const r of L) if (given(r)) m.set(r.id, r); return [...m.values()] }
const inBand = (L: Rate[], k: string) => { const b = BANDS.find((x) => x.key === k)!; return L.filter((r) => whole(r.to!) >= b.from && whole(r.to!) <= b.to).length }
const STEPS = ['day', 'week', 'month'] as const
const FORWARD = ['Shortlisted', 'Approved', 'Interview scheduled', 'Interviewed', 'Skills test', 'Hired']

function line(L: Rate[]) {
  const one1 = latest(L), v = one1.map((r) => r.to!), days = new Map<string, Set<string>>(); for (const r of L) if (given(r) && r.day) days.set(r.day, (days.get(r.day) ?? new Set()).add(r.id))
  const best = [...days].map(([day, s]) => ({ day, n: s.size })).sort((a, b) => b.n - a.n || b.day.localeCompare(a.day))[0] ?? null, timed = L.filter((r) => r.at && given(r)), waits = L.filter((r) => r.kind === 'first' && r.at && r.came && r.at >= r.came).map((r) => (Date.parse(r.at!) - Date.parse(r.came)) / 36e5)
  return { n: one1.length, avg: avg(v), lowest: v.length ? Math.min(...v) : null, highest: v.length ? Math.max(...v) : null, high: inBand(one1, 'high'), mid: inBand(one1, 'mid'), low: inBand(one1, 'low'), changed: L.filter((r) => r.kind === 'changed').length, removed: L.filter((r) => r.kind === 'removed').length, reasons: pct(one1.filter((r) => r.why || L.some((x) => x.id === r.id && x.why)).length, one1.length), days: days.size, perDay: days.size ? n1([...days.values()].reduce((a, s) => a + s.size, 0) / days.size) : null, best, first: timed[0]?.at ?? null, last: timed.at(-1)?.at ?? null, wait: waits.length ? n1(middle(waits)!) : null, forward: one1.filter((r) => FORWARD.includes(r.stage)).length, hired: one1.filter((r) => r.stage === 'Hired').length, rejected: one1.filter((r) => r.stage === 'Rejected').length }
}
export function ratingStats(q: Record<string, string>) {
  const every = ratingLog(), fit = every.filter((r) => (!q.position || r.position === q.position) && (!q.form || r.form === q.form)), mine = q.who ? fit.filter((r) => r.who === q.who) : fit
  const span = period(q.period || '30', q.from, q.to), within = (L: Rate[], s: { fromDay: string; toDay: string }) => L.filter((r) => (q.period === 'all' && s === span ? true : !!r.day && r.day >= s.fromDay && r.day <= s.toDay)), now = within(mine, span)
  const days = Math.round((Date.parse(span.toDay) - Date.parse(span.fromDay)) / 864e5) + 1, d0 = DateTime.fromISO(span.fromDay), before = q.period === 'all' ? null : latest(within(mine, { fromDay: d0.minus({ days }).toISODate()!, toDay: d0.minus({ days: 1 }).toISODate()! })).length
  const W: [string, string][] = [['today', 'today'], ['yesterday', 'yesterday'], ['week', 'week'], ['last_week', 'lastWeek'], ['month', 'month'], ['last_month', 'lastMonth'], ['year', 'year']], fixed = (L: Rate[]) => ({ ...Object.fromEntries(W.map(([p, k]) => { const s = period(p); return [k, latest(L.filter((r) => r.day && r.day >= s.fromDay && r.day <= s.toDay)).length] })), all: latest(L).length }) as Record<string, number>
  const who = [...new Map(every.map((r) => [r.who, r.name]))].sort((a, b) => a[1].localeCompare(b[1])), people = who.filter(([k]) => !q.who || k === q.who).map(([key, name]) => { const L = mine.filter((r) => r.who === key); return { key, name, ...line(now.filter((r) => r.who === key)), when: fixed(L) } }).filter((p) => p.when.all || p.n || p.removed).sort((a, b) => b.n - a.n || b.when.all! - a.when.all!)
  // Day by day, week by week or month by month. Days with nothing are shown too, so a gap can be seen.
  const dated = now.filter((r) => given(r) && r.day), first = dated.map((r) => r.day!).sort()[0] ?? span.fromDay, start = q.period === 'all' || span.fromDay < first && days > 400 ? first : span.fromDay, len = Math.round((Date.parse(span.toDay) - Date.parse(start)) / 864e5) + 1, step = STEPS.find((s) => s === q.by) ?? (len <= 45 ? 'day' : len <= 300 ? 'week' : 'month'), bucket = (d: string) => { const x = DateTime.fromISO(d); return step === 'day' ? d : step === 'week' ? x.startOf('week').toISODate()! : x.toFormat('yyyy-MM') }, box = new Map<string, Rate[]>()
  for (let d = DateTime.fromISO(start), i = 0; i < 800 && d.toISODate()! <= span.toDay; d = d.plus({ days: 1 }), i++) if (!box.has(bucket(d.toISODate()!))) box.set(bucket(d.toISODate()!), [])
  for (const r of dated) { const k = bucket(r.day!); box.set(k, [...(box.get(k) ?? []), r]) }
  const time = [...box].sort((a, b) => a[0].localeCompare(b[0])).map(([k, L]) => ({ k, n: latest(L).length, avg: avg(latest(L).map((r) => r.to!)), who: Object.fromEntries(people.map((p) => [p.key, latest(L.filter((r) => r.who === p.key)).length]).filter((x) => x[1])) as Record<string, number> }))
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]); for (const r of now) if (given(r) && r.at) { const t = local(r.at); heat[t.weekday - 1]![t.hour]!++ }
  const groups = (get: (r: Rate) => string) => { const m = new Map<string, Rate[]>(); for (const r of now) if (given(r)) m.set(get(r), [...(m.get(get(r)) ?? []), r]); return [...m].map(([name, L]) => { const l = latest(L); return { name, n: l.length, avg: avg(l.map((r) => r.to!)), high: inBand(l, 'high'), mid: inBand(l, 'mid'), low: inBand(l, 'low'), who: Object.fromEntries(people.map((p) => [p.key, latest(L.filter((r) => r.who === p.key)).length])) as Record<string, number> } }).sort((a, b) => b.n - a.n).slice(0, 20) }
  const page = Math.max(1, Number(q.page) || 1), size = 50, L = [...now].reverse(), left = Number(one(`SELECT COUNT(*) n FROM applicants t WHERE t.deleted_at IS NULL AND t.review IS NULL AND ${CURRENT('t.')}`)!.n)
  return { label: span.label, span: { from: span.fromDay, to: span.toDay }, step, left, before, total: line(now), when: fixed(mine), people, time, heat: heat.flat().some(Boolean) ? heat : null, untimed: latest(now.filter((r) => !r.at)).length,
    spread: [0, ...TEN].map((k) => ({ k: String(k), n: latest(now).filter((r) => whole(r.to!) === k).length, who: Object.fromEntries(people.map((p) => [p.key, latest(now.filter((r) => r.who === p.key)).filter((r) => whole(r.to!) === k).length])) as Record<string, number> })), positions: groups((r) => r.position), forms: groups((r) => r.form),
    choices: { who, positions: [...new Set(every.map((r) => r.position))].sort(), forms: [...new Set(every.map((r) => r.form))].sort() }, log: { total: L.length, page, size, rows: L.slice((page - 1) * size, page * size) }, rows: L }
}
const WORD = { first: 'Rated', changed: 'Changed the rating', reason: 'Changed the reason', removed: 'Removed the rating' }
/** Once: writes the time on ratings given before the time was kept, from the history. */
export function timeRatings() {
  if (setting('ratings_timed', false)) return 0; let n = 0
  for (const h of all(`SELECT record_id, MAX(at) at FROM history WHERE resource='applicants' AND kind='changed' AND ${CHANGED} GROUP BY record_id`)) n += Number(run('UPDATE applicants SET review_at=? WHERE id=? AND review IS NOT NULL AND review_at IS NULL', h.at, h.record_id) ?? 0)
  saveSetting('ratings_timed', true); return n
}
const see = (a: Actor) => { if (level(a, 'candidates') < 2) throw denied() }
export const ratingRoutes = (route: Route) => {
  route('GET', '/api/ratings', { needs: ['candidates', 2] }, (_a, q) => { const { rows: _rows, ...s } = ratingStats(q.query); return s })
  /** Every rating one application was given, newest first. */
  route('GET', '/api/ratings/of/:id', {}, (a, q) => { see(a); getRow(a, byKey.applicants!, q.params.id!); return { rows: ratingLog(q.params.id!).reverse().map((r) => ({ at: r.at, day: r.day, name: r.name, from: r.from, to: r.to, why: r.why, kind: r.kind })) } })
  route('GET', '/api/ratings/export.csv', { needs: ['candidates', 2], about: 'Downloaded who rated applications', kind: 'download' }, (_a, q) => {
    const s = ratingStats(q.query), t = (v: string | null) => (v ? local(v).toFormat('yyyy-MM-dd h:mm a') : '')
    return sendFile(q.reply, csv([['Applications rated', s.label], [], ['Rated by', 'In this period', 'Average', '8 to 10', '5 to 7', '0 to 4', 'Ratings changed', 'Ratings removed', 'Days with a rating', 'Average per day', 'Today', 'Yesterday', 'This week', 'Last week', 'This month', 'Last month', 'This year', 'All time', 'Last rating'], ...s.people.map((p) => [p.name, p.n, p.avg, p.high, p.mid, p.low, p.changed, p.removed, p.days, p.perDay, p.when.today, p.when.yesterday, p.when.week, p.when.lastWeek, p.when.month, p.when.lastMonth, p.when.year, p.when.all, t(p.last)]), [], [s.step === 'day' ? 'Day' : s.step === 'week' ? 'Week starting' : 'Month', ...s.people.map((p) => p.name), 'Everybody'], ...s.time.map((b) => [b.k, ...s.people.map((p) => b.who[p.key] ?? 0), b.n]), [], ['Date and time', 'Rated by', 'What they did', 'Applicant', 'Applied for', 'Rating', 'Before', 'Reason'], ...s.rows.map((r) => [r.at ? t(r.at) : r.day ?? '', r.name, WORD[r.kind], r.person, r.position, r.to, r.from, r.why])]), 'text/csv; charset=utf-8', { download: 'applications-rated.csv' })
  })
}
