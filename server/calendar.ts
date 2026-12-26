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

const zone = 'America/New_York'
const categories = ['general', 'meetings', 'interviews'] as const
type Category = (typeof categories)[number]
const access = (a: Actor, k: Category) => level(a, `cal_${k}`)
const local = (s: string) => DateTime.fromISO(s, { zone })
const invalid = () => new AppError(422, 'time', 'Check the Eastern date and time. A repeating schedule can run up to one year.')
const conflict = () => new AppError(409, 'occupied', 'That interview overlaps another interview. Choose another time.')
function busy(start: string, end: string) {
  return [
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
  start: z.string(),
  minutes: z.number().int().min(1).max(1440),
  pattern: z.enum(['Once', 'Daily', 'Weekdays', 'Weekly', 'Biweekly', 'Monthly']),
  until: z.string(),
  notes: z.string().max(4000),
  series: z.boolean()
})
export function calendarRoutes(route: Route) {
  function remove(a: Actor, id: string, series: boolean) {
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
      if (old?.shortlist && k !== 'interviews') throw invalid()
      const first = local(b.start),
        repeat = b.pattern !== 'Once',
        last = repeat ? local(b.until).endOf('day') : first
      if (
        !first.isValid ||
        first.toFormat("yyyy-MM-dd'T'HH:mm") !== b.start ||
        !last.isValid ||
        last < first ||
        last > first.plus({ years: 1, days: 1 })
      )
        throw invalid()
      const series = repeat ? uuid() : null
      const stepDays = b.pattern === 'Weekly' ? 7 : b.pattern === 'Biweekly' ? 14 : 1
      let count = 0
      let firstDay: string | null = null
      for (let i = 0; i < 368; i++) {
        // Advance by Eastern calendar days so the wall time survives DST changes.
        const d = first.plus(b.pattern === 'Monthly' ? { months: i } : { days: i * stepDays })
        if (d > last) break
        if (b.pattern === 'Weekdays' && d.weekday > 5) continue
        firstDay ??= d.toISODate()
        const starts = d.toUTC().toISO()!,
          ends = d.plus({ minutes: b.minutes }).toUTC().toISO()!
        if (k === 'interviews' && busy(starts, ends).some(([s, e]) => s < Date.parse(ends) && e > +d)) throw conflict()
        insert('company_events', {
          id: uuid(),
          category: k,
          workspace: biz(),
          title: b.title,
          notes: b.notes,
          starts,
          ends,
          color: b.color,
          creator: a.userId,
          series,
          pattern: b.pattern,
          until_day: b.until,
          shortlist: old?.shortlist || null
        })
        count++
      }
      if (!count) throw new AppError(422, 'weekdays', 'Include at least one weekday in the date range.')
      return { count, firstDay }
    })
  )
}
