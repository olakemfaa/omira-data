import { byKey } from '../shared/schema.ts'
import { scope } from './crud.ts'
import { observances } from './observances.ts'
import { DateTime } from 'luxon'
import { z } from 'zod'
import { all, insert, now, one, run, tx, uuid } from './db.ts'
import { AppError, denied, notFound } from './config.ts'
import { level, type Actor } from './auth.ts'
import type { Route } from './http.ts'
import { biz } from './senders.ts'

import { dates, dayNumber, dayString, firstDate, nextStart, patterns, validDate, weekDay, type Schedule } from '../shared/recurrence.ts'
import { zone, local, occurrences, findOccurrence, removeOccurrence, seriesConflict, type Series } from './calendar-series.ts'
const categories = ['general', 'meetings', 'interviews'] as const
type Category = (typeof categories)[number]
const access = (a: Actor, k: Category) => level(a, `cal_${k}`)
const invalid = () => new AppError(422, 'time', 'Check the Eastern time and date range.')
const conflict = () => new AppError(409, 'occupied', 'That interview overlaps another interview. Choose another time.')
function busy(start: string, end: string, includeSeries = true) {
  return [
    ...(includeSeries ? occurrences('interviews', start, end) : []),
    ...all("SELECT starts,ends FROM company_events WHERE workspace=? AND category='interviews' AND starts<? AND ends>?", biz(), end, start),
    ...(biz() === 'omira'
      ? all(
          'SELECT held_at starts,minutes FROM interviews WHERE deleted_at IS NULL AND held_at<? AND held_at>=?',
          end,
          local(start).minus({ days: 1 }).toUTC().toISO()
        )
      : [])
  ].map((x) => [Date.parse(x.starts), x.ends ? Date.parse(x.ends) : Date.parse(x.starts) + (x.minutes || 30) * 60000] as const)
}
export function slots(day: string) {
  const base = local(day).startOf('day')
  if (!base.isValid || base.toISODate() !== day) throw invalid()
  const taken = busy(base.toUTC().toISO()!, base.plus({ days: 1 }).toUTC().toISO()!)
  return Array.from({ length: 24 }, (_, i) => base.plus({ hours: 8, minutes: i * 30 }))
    .filter((t) => +t > Date.now() && !taken.some(([s, e]) => s < +t + 1800000 && e > +t))
    .map((t) => ({ at: t.toUTC().toISO()!, label: t.toFormat('h:mm a') }))
}
export function reserve(s: any, at: string, names: string[], note: string) {
  return tx(() => {
    const t = local(at)
    if (!t.isValid || !slots(t.toISODate()!).some((x) => x.at === at)) throw conflict()
    if (one('SELECT id FROM company_events WHERE workspace=? AND shortlist=? AND ends>?', biz(), s.id, now()))
      throw new AppError(409, 'booked', 'An interview is already scheduled. Contact the team to change it.')
    insert('company_events', {
      id: uuid(),
      workspace: biz(),
      category: 'interviews',
      title: (s.business || s.contact_name) + ' · ' + names.join(', '),
      starts: at,
      ends: t.plus({ minutes: 30 }).toUTC().toISO(),
      notes: note,
      color: '#9562dc',
      creator: s.created_by,
      shortlist: s.id
    })
    return t.toFormat('ccc, LLL d, yyyy · h:mm a ZZZZ')
  })
}
const event = z.object({
  id: z.string().optional(),
  category: z.enum(categories),
  title: z.string().trim().min(1).max(160),
  color: z.string().regex(/^#[a-f0-9]{6}$/i),
  start: z.string().optional(), // Older clients send a combined local date and time.
  startDate: z.string().optional(),
  time: z.string().optional(),
  weekday: z.number().int().min(0).max(6).optional(),
  ordinal: z.number().int().min(0).max(6).default(0),
  monthDay: z.number().int().min(1).max(31).optional(),
  minutes: z.number().int().min(1).max(1440),
  pattern: z.enum(patterns),
  until: z.string().default(''),
  notes: z.string().max(4000),
  series: z.boolean()
})
function schedule(b: z.infer<typeof event>): Schedule {
  const time = b.time ?? b.start?.slice(11) ?? '09:00'
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw invalid()
  const today = DateTime.now().setZone(zone).toFormat("yyyy-MM-dd'T'HH:mm")
  const startDate = b.startDate || b.start?.slice(0, 10) || nextStart(time, today)
  const until = b.pattern === 'Once' ? '' : b.until
  if (!validDate(startDate) || (b.start && b.start !== startDate + 'T' + time) || (until && (!validDate(until) || until < startDate))) throw invalid()
  return {
    pattern: b.pattern,
    startDate,
    time,
    until,
    weekday: b.weekday ?? weekDay(dayNumber(startDate)),
    ordinal: b.ordinal,
    monthDay: b.monthDay ?? Number(startDate.slice(8))
  }
}

function checkInterviews(s: Series, first: string) {
  if (seriesConflict(s)) throw conflict()
  // For existing one-off bookings, check only dates near the booked slots.
  const end = s.schedule.until ? local(s.schedule.until).endOf('day').plus({ days: 2 }).toUTC().toISO()! : '9999-12-31T23:59:59.999Z'
  for (const [start, finish] of busy(local(first).toUTC().toISO()!, end, false)) {
    const n = dayNumber(DateTime.fromMillis(start, { zone }).toISODate()!)
    for (const day of dates(s.schedule, n - 2, n + 2)) {
      if (s.skipped.includes(day)) continue
      const t = +local(dayString(day) + 'T' + s.schedule.time)
      if (t < finish && t + s.minutes * 60000 > start) throw conflict()
    }
  }
}
export function calendarRoutes(route: Route) {
  function remove(a: Actor, id: string, series: boolean) {
    if (id.includes('@')) {
      const s = findOccurrence(id)
      if (!s) throw notFound()
      if (access(a, s.category as Category) < 3) throw denied()
      removeOccurrence(s, id, series)
      return series ? s : null
    }
    const x = one('SELECT * FROM company_events WHERE workspace=? AND id=?', biz(), id)
    if (!x) throw notFound()
    if (access(a, x.category) < 3) throw denied()
    if (series && x.series) run('DELETE FROM company_events WHERE workspace=? AND series=? AND category=?', biz(), x.series, x.category)
    else run('DELETE FROM company_events WHERE workspace=? AND id=?', biz(), id)
    return x
  }
  route('GET', '/api/sales/calendar-calls', { needs: ['meetings', 1] }, (a, q) => {
    const calls = scope(a, byKey.followups!, 'f')
    const meetings = scope(a, byKey.meetings!, 'm')
    const month = DateTime.fromISO(q.query.month + '-01', { zone: 'utc' })
    if (!month.isValid || month.toFormat('yyyy-MM') !== q.query.month) throw invalid()
    // Include the boundaries of the viewer's local month. The client groups by their time zone.
    return all(
      `SELECT f.id, f.reason, f.due_at, f.timezone FROM followups f
       WHERE f.deleted_at IS NULL AND f.status='Open' AND ${calls.sql}
         AND f.due_at>=? AND f.due_at<?
         AND (f.kind IN ('Callback','Rebook') OR (f.kind='Next step' AND EXISTS (
           SELECT 1 FROM meetings m WHERE m.id=f.meeting_id AND m.deleted_at IS NULL
             AND m.next_step='Call them back' AND ${meetings.sql}
         )))
       ORDER BY f.due_at`,
      ...calls.p,
      month.minus({ days: 1 }).toISO(),
      month.plus({ months: 1, days: 1 }).toISO(),
      ...meetings.p
    )
  })
  route('GET', '/api/company-calendar', {}, (a, q) => {
    const d = local(q.query.day || '').startOf('day')
    if (!d.isValid) throw invalid()
    const start = d.toUTC().toISO(),
      end = d.plus({ days: 42 }).toUTC().toISO(),
      rows: any[] = []
    for (const k of categories)
      if (access(a, k) >= 2)
        rows.push(
          ...occurrences(k, start!, end!),
          ...all(
            'SELECT e.*,(SELECT min(h.starts) FROM company_events h WHERE h.series=e.series AND h.workspace=e.workspace AND h.category=e.category) origin FROM company_events e WHERE workspace=? AND category=? AND starts<? AND ends>?',
            biz(),
            k,
            end,
            start
          )
        )
    // Internal meetings live in company_events. CRM appointments belong only on the sales calendar.
    if (access(a, 'interviews') >= 2 && level(a, 'interviews') >= 2 && biz() === 'omira')
      rows.push(
        ...all(
          "SELECT id,name title,held_at starts,minutes,'interviews' category,'#9562dc' color,'interviews' source FROM interviews WHERE deleted_at IS NULL AND held_at>=? AND held_at<?",
          start,
          end
        )
      )
    const birthdays =
      level(a, 'cal_birthdays') >= 2 && biz() === 'omira'
        ? all(
            "SELECT name,substr(birthday,6,5) md FROM staff WHERE deleted_at IS NULL AND coalesce(status,'') <> 'Former' AND birthday LIKE '____-__-__' ORDER BY name"
          )
        : []
    rows.push(...observances(d, level(a, 'cal_holidays') >= 2, birthdays))
    return rows
      .sort((a, b) => a.starts.localeCompare(b.starts))
      .map((x) => ({
        ...x,
        origin: x.origin ? local(x.origin).toFormat("yyyy-MM-dd'T'HH:mm") : undefined,
        local: local(x.starts).toFormat("yyyy-MM-dd'T'HH:mm"),
        minutes: x.ends ? (Date.parse(x.ends) - Date.parse(x.starts)) / 60000 : x.minutes || 30
      }))
  })
  route(
    'POST',
    '/api/company-calendar/delete',
    { body: z.object({ id: z.string(), series: z.boolean() }), about: 'Removed calendar event' },
    (a, q) => {
      remove(a, q.body.id, q.body.series)
      return { ok: true }
    }
  )
  route('POST', '/api/company-calendar', { body: event, about: 'Saved calendar event' }, (a, q) =>
    tx(() => {
      const b = q.body,
        k = b.category
      if (access(a, k) < 3) throw denied()
      const old = b.id ? remove(a, b.id, b.series) : null
      if (old?.shortlist && (k !== 'interviews' || b.pattern !== 'Once')) throw invalid()
      const rule = schedule(b)
      const firstDay = firstDate(rule)
      if (!firstDay) throw new AppError(422, 'empty', 'No matching dates. Change the repeat settings or end date.')
      const stamp = firstDay + 'T' + rule.time
      const first = local(stamp)
      if (!first.isValid || first.toFormat("yyyy-MM-dd'T'HH:mm") !== stamp) throw invalid()
      const fields = { id: uuid(), workspace: biz(), category: k, title: b.title, color: b.color, notes: b.notes, creator: a.userId }
      if (b.pattern === 'Once') {
        const starts = first.toUTC().toISO()!,
          ends = first.plus({ minutes: b.minutes }).toUTC().toISO()!
        if (k === 'interviews' && busy(starts, ends).some(([s, e]) => s < Date.parse(ends) && e > +first)) throw conflict()
        insert('company_events', { ...fields, starts, ends, pattern: 'Once', shortlist: old?.shortlist || null })
        return { count: 1, firstDay }
      }
      // Anchor to the first real occurrence, keeping the chosen day for short months.
      rule.startDate = firstDay
      // An edited or deleted occurrence is an exception to the series. Keep
      // that date excluded when updating the series title, timing or end date.
      const skipped: number[] = (old?.skipped ?? []).filter((n: number) => !dates(rule, n, n).next().done)
      const series = { ...fields, minutes: b.minutes, schedule: rule, skipped }
      const skip = new Set(skipped)
      let visibleDay = firstDay
      if (skip.size) {
        let next: number | undefined
        for (const n of dates(rule, dayNumber(firstDay), Infinity)) {
          if (!skip.has(n)) {
            next = n
            break
          }
        }
        if (next === undefined) throw new AppError(422, 'empty', 'All matching dates were skipped. Choose another date range.')
        visibleDay = dayString(next)
      }
      if (k === 'interviews') checkInterviews(series, firstDay)
      insert('company_series', series)
      let count: number | null = null
      if (rule.until) {
        count = -skipped.length
        for (const _ of dates(rule, dayNumber(firstDay), dayNumber(rule.until))) count++
      }
      return { count, firstDay: visibleDay }
    })
  )
}
