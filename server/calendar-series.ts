import { DateTime } from 'luxon'
import { dates, dayNumber, dayString, validDate, weekDay, type Schedule } from '../shared/recurrence.ts'
import { all, one, run } from './db.ts'
import { biz } from './senders.ts'

export const zone = 'America/New_York'
export const local = (s: string) => DateTime.fromISO(s, { zone })
export type Series = {
  id: string
  category: string
  title: string
  color: string
  minutes: number
  notes: string
  creator: string
  label?: string | null
  people?: string | null
  remind?: string | null
  mark?: string | null
  timed_at?: string | null
  schedule: Schedule
  skipped: number[]
}
function parse(row: any): Series {
  return { ...row, schedule: JSON.parse(row.schedule), skipped: JSON.parse(row.skipped) }
}
function seriesFor(category?: string) {
  return (category ? all('SELECT * FROM company_series WHERE workspace=? AND category=?', biz(), category) : all('SELECT * FROM company_series WHERE workspace=?', biz())).map(parse)
}
function* active(s: Series, from: number, through: number) {
  const skipped = new Set(s.skipped)
  for (const day of dates(s.schedule, from, through)) if (!skipped.has(day)) yield day
}
const at = (r: Schedule, n: number) => local(dayString(n) + 'T' + r.time)
export function occurrence(s: Series, n: number) {
  const { schedule: r, skipped, ...fields } = s
  const start = at(r, n)
  return {
    ...fields,
    id: s.id + '@' + dayString(n),
    series: s.id,
    pattern: r.pattern,
    origin: local(r.startDate + 'T' + r.time)
      .toUTC()
      .toISO(),
    until_day: r.until,
    weekday: r.weekday,
    ordinal: r.ordinal,
    monthDay: r.monthDay,
    time: r.time,
    starts: start.toUTC().toISO()!,
    ends: start.plus({ minutes: s.minutes }).toUTC().toISO()!
  }
}
export function occurrences(category: string | undefined, from: string, end: string) {
  // Include overnight events overlapping the left edge, including on DST weekends.
  const lo = dayNumber(local(from).toISODate()!) - 2,
    hi = dayNumber(local(end).toISODate()!)
  const rows = []
  for (const s of seriesFor(category)) {
    for (const n of active(s, lo, hi)) {
      const x = occurrence(s, n)
      if (x.starts < end && x.ends > from) rows.push(x)
    }
  }
  return rows
}
export function findOccurrence(id: string) {
  const [key, date, extra] = id.split('@')
  if (extra !== undefined || !date || !validDate(date)) return
  const row = one('SELECT * FROM company_series WHERE id=? AND workspace=?', key, biz())
  if (!row) return
  const s = parse(row),
    n = dayNumber(date)
  if (active(s, n, n).next().done) return
  return s
}
export function removeOccurrence(s: Series, id: string, entire: boolean) {
  if (entire) run('DELETE FROM company_series WHERE id=? AND workspace=?', s.id, biz())
  else run('UPDATE company_series SET skipped=? WHERE id=? AND workspace=?', [...s.skipped, dayNumber(id.split('@')[1])], s.id, biz())
}

// Compare recurring interviews in calendar order. A Gregorian cycle spans
// 400 years and an odd number of weeks, so two cycles cover biweekly parity.
// Usually the dates are disjoint or the first matching date settles it.
function overlaps(a: Series, b: Series) {
  const ra = a.schedule,
    rb = b.schedule
  const from = Math.max(dayNumber(ra.startDate), dayNumber(rb.startDate)) - 2
  const lastSkip = [...a.skipped, ...b.skipped].reduce((n, d) => Math.max(n, d), from)
  const through = Math.min(dayNumber(ra.until || '9999-12-31'), dayNumber(rb.until || '9999-12-31')) + 2
  const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
  const ma = minutes(ra.time),
    mb = minutes(rb.time)
  const offset = mb - ma
  const daytime = Math.min(ma, mb) >= 240 && Math.max(ma + a.minutes, mb + b.minutes) <= 1440
  // Ordinary business hours cannot cross a clock change or a date boundary.
  if (daytime && (offset <= -b.minutes || offset >= a.minutes)) return false
  const weekly = ra.pattern !== 'Monthly' && rb.pattern !== 'Monthly'
  const cycle = daytime && weekly ? 14 : ra.pattern === 'Biweekly' || rb.pattern === 'Biweekly' ? 292194 : 146097
  const end = Math.min(through, lastSkip + cycle + 4)
  const left = active(a, from, end),
    right = active(b, from, end)
  let x = left.next(),
    y = right.next()
  while (!x.done && !y.done) {
    const delta = (y.value - x.value) * 1440 + offset
    // Eastern clock changes can move the elapsed time by an hour.
    if (delta > -b.minutes - 60 && delta < a.minutes + 60) {
      // Avoid costly time-zone conversions except near possible Sunday clock changes.
      const sunday = Math.min(x.value, y.value) + ((7 - weekDay(Math.min(x.value, y.value))) % 7)
      const transition = !daytime && sunday <= Math.max(x.value, y.value) && [2, 3, 9, 10].includes(new Date(sunday * 86400000).getUTCMonth())
      const actual = transition ? (+at(rb, y.value) - +at(ra, x.value)) / 60000 : delta
      if (actual > -b.minutes && actual < a.minutes) return true
    }
    if (delta >= 0) x = left.next()
    else y = right.next()
  }
  return false
}
export function seriesConflict(s: Series) {
  return seriesFor('interviews').some((other) => overlaps(s, other))
}
