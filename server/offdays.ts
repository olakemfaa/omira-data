// Days the company is closed. A holiday from the list is kept by its name, so it finds its own date every year.
import { z } from 'zod'
import { dayNumber, dayString, validDate } from '../shared/recurrence.ts'
import type { HolidayRow, OffDay } from '../shared/calendar.ts'
import { isAdmin, type Actor } from './auth.ts'
import { zone } from './calendar-series.ts'
import { AppError, denied, notFound } from './config.ts'
import { all, insert, json, now, one, run, tx, update, uuid } from './db.ts'
import type { Route } from './http.ts'
import { executiveId } from './leadership.ts'
import { observances } from './observances.ts'
import { clearOff } from './offclear.ts'
import { biz } from './senders.ts'
import { DateTime } from './time.ts'

/** Who sets up the calendar for everybody: the main admin, admins and the executive admin. */
export const runsCalendar = (a: Actor) => isAdmin(a) || a.userId === executiveId()
const plain = (t: string) => t.replace(' · tentative', '')
const years = new Map<number, Map<string, { days: string[]; guess: boolean }>>()
/** Every holiday the calendar knows for a year, by name. */
export function holidaysOf(y: number) {
  const had = years.get(y)
  if (had) return had
  const m = new Map<string, { days: string[]; guess: boolean }>()
  for (let d = DateTime.fromObject({ year: y, month: 1, day: 1 }, { zone }); d.year === y; d = d.plus({ days: 42 }))
    for (const x of observances(d, true, [])) {
      const on = DateTime.fromISO(x.starts!, { zone: 'utc' }).setZone(zone).toISODate()!
      if (!on.startsWith(String(y))) continue
      const k = plain(x.title), r = m.get(k) ?? { days: [], guess: false }
      if (!r.days.includes(on)) r.days.push(on)
      if (k !== x.title) r.guess = true
      m.set(k, r)
    }
  for (const r of m.values()) r.days.sort()
  if (years.size > 40) years.clear()
  years.set(y, m)
  return m
}
const yearOf = (d: string) => Number(d.slice(0, 4))
const inYear = (d: string, y: number) => { const md = d.slice(5); return `${y}-${md === '02-29' && !DateTime.utc(y).isInLeapYear ? '02-28' : md}` }
/** The days one entry closes in the year it starts in. */
function daysIn(r: any, y: number): string[] {
  const from = yearOf(r.first_day)
  if (y < from || (!r.yearly && y > from) || (r.ended && y >= r.ended) || json<number[]>(r.skipped, []).includes(y)) return []
  if (r.holiday) return holidaysOf(y).get(r.holiday)?.days ?? []
  const start = dayNumber(inYear(r.first_day, y)), n = dayNumber(r.last_day) - dayNumber(r.first_day)
  return Array.from({ length: n + 1 }, (_, i) => dayString(start + i))
}
const entries = (w = biz()) => all('SELECT * FROM company_off WHERE workspace=? ORDER BY first_day', w)
const shape = (r: any, days: string[]): OffDay => ({ id: r.id, title: r.title, holiday: r.holiday ?? null, first: days[0]!, last: days.at(-1)!, days, yearly: !!r.yearly && !r.ended })
/** Every closed day from one date to another, both included, in order. */
export function offBetween(from: string, to: string, w = biz()) {
  const out: { day: string; title: string; id: string; holiday: string | null; saved: string }[] = []
  for (const r of entries(w)) for (let y = yearOf(from) - 1; y <= yearOf(to); y++) for (const day of daysIn(r, y)) if (day >= from && day <= to) out.push({ day, title: r.title, id: r.id, holiday: r.holiday ?? null, saved: r.saved_at })
  return out.sort((a, b) => a.day.localeCompare(b.day))
}
/** After a day off was saved or removed: alerts about those days go away, also for days that already passed. */
const settle = <T>(out: T) => { if (biz() === 'omira') clearOff(); return out }
/** The name of the closed day, or null when everybody works. */
export const closedOn = (day: string, w = biz()) => offBetween(day, day, w)[0]?.title ?? null

const listed = (y: number) => {
  const off = entries().map((r) => ({ r, days: daysIn(r, y) })).filter((x) => x.days.length)
  // A break that started in December and runs into this year is on this year's list too.
  const over = entries().filter((r) => !r.yearly).map((r) => ({ r, days: daysIn(r, y - 1) })).filter((x) => x.days.length && x.days.at(-1)! >= `${y}-01-01`)
  return {
    year: y,
    days: [...over, ...off].map((x) => shape(x.r, x.days)).sort((a, b) => a.first.localeCompare(b.first)),
    holidays: [...holidaysOf(y)].map(([title, h]): HolidayRow => { const x = off.find((o) => o.r.holiday === title); return { title, days: h.days, guess: h.guess, off: x?.r.id ?? null, yearly: !!x && !!x.r.yearly && !x.r.ended } }).sort((a, b) => a.days[0]!.localeCompare(b.days[0]!))
  }
}
const Year = z.number().int().min(2020).max(2100)
const Day = z.string().refine(validDate, 'Choose a date.')
export function offRoutes(route: Route) {
  const need = (a: Actor) => { if (!runsCalendar(a)) throw denied('Only the main admins can change the days off.') }
  const find = (id: string) => { const r = one('SELECT * FROM company_off WHERE id=? AND workspace=?', id, biz()); if (!r) throw notFound('That day off'); return r }
  route('GET', '/api/company-calendar/off', { needs: ['calendar', 2] }, (a, q) => {
    const y = Year.safeParse(Number(q.query.year))
    if (!y.success) throw new AppError(422, 'year', 'Choose a year.')
    return { ...listed(y.data), edit: runsCalendar(a) }
  })
  route('POST', '/api/company-calendar/off', { needs: ['calendar', 2], about: 'Added or changed a day off', kind: 'people', body: z.object({
    year: Year, holiday: z.string().max(160).optional(), title: z.string().trim().max(120).optional(), first: Day.optional(), last: Day.optional(), yearly: z.boolean(), id: z.string().optional() }) }, (a, q) => {
    need(a)
    return settle(tx(() => {
      const b = q.body, at = now()
      if (b.id && !b.first) { // Only "every year" was changed.
        const r = find(b.id), from = yearOf(r.first_day)
        if (b.yearly) update('company_off', r.id, { yearly: 1, ended: null, saved_at: at })
        else if (from >= b.year) update('company_off', r.id, { yearly: 0, ended: null, saved_at: at })
        else update('company_off', r.id, { ended: b.year + 1, saved_at: at })
        q.note({ target: r.title })
        return listed(b.year)
      }
      let first = b.first ?? '', last = b.last || first, title = b.title ?? ''
      if (b.holiday) {
        const h = holidaysOf(b.year).get(b.holiday)
        if (!h) throw notFound('That holiday')
        first = h.days[0]!; last = h.days.at(-1)!; title = b.holiday.split(' · ')[0]!
        const had = entries().find((r) => r.holiday === b.holiday && (daysIn(r, b.year).length || json<number[]>(r.skipped, []).includes(b.year)))
        if (had) { update('company_off', had.id, { skipped: json<number[]>(had.skipped, []).filter((y) => y !== b.year), ...(b.yearly ? { yearly: 1, ended: null } : {}), saved_at: at }); return listed(b.year) }
      }
      if (!title) throw new AppError(422, 'title', 'Say why the company is closed.')
      if (!first) throw new AppError(422, 'first', 'Choose the first day.')
      if (last < first) throw new AppError(422, 'last', 'The last day is before the first day.')
      if (dayNumber(last) - dayNumber(first) > 60) throw new AppError(422, 'long', 'Keep one entry to 60 days or fewer.')
      const set = { title, first_day: first, last_day: last, yearly: b.yearly ? 1 : 0, ended: null, skipped: [], saved_at: at }
      if (b.id) { find(b.id); update('company_off', b.id, set) } else insert('company_off', { id: uuid(), workspace: biz(), holiday: b.holiday ?? null, creator: a.userId, ...set })
      q.note({ target: title, detail: { first, last, yearly: b.yearly } })
      return listed(yearOf(first))
    }))
  })
  route('POST', '/api/company-calendar/off/remove', { needs: ['calendar', 2], about: 'Removed a day off', kind: 'people', body: z.object({ id: z.string(), year: Year, all: z.boolean() }) }, (a, q) => {
    need(a)
    const r = find(q.body.id), y = q.body.year, repeats = r.yearly && !r.ended
    // The years that already passed stay on the calendar as they were.
    if (repeats && !q.body.all) update('company_off', r.id, { skipped: [...new Set([...json<number[]>(r.skipped, []), y])], saved_at: now() })
    else if (r.yearly && yearOf(r.first_day) < y) update('company_off', r.id, { ended: y, saved_at: now() })
    else run('DELETE FROM company_off WHERE id=?', r.id)
    q.note({ target: r.title, detail: { year: y, all: q.body.all } })
    return settle(listed(y))
  })
}
