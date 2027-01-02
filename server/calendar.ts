// The company calendar. Everybody on the team can open it. Whoever may post decides, for each post, whether everybody sees it or only some people.
import { byKey } from '../shared/schema.ts'
import { BIRTHDAY_COLOR, FARTHEST, HOLIDAY_COLOR, LABELS, MOST_LABELS, MOST_TIMES, OFF_COLOR, OFF_USUAL, PLAIN, USUAL, repeatSay, sorted, type Label } from '../shared/calendar.ts'
import { bothTimes, E, sameClock } from '../shared/zones.ts'
import { scope } from './crud.ts'
import { observances } from './observances.ts'
import { DateTime } from 'luxon'
import { z } from 'zod'
import { all, insert, json, now, one, run, saveSetting, setting, tx, uuid } from './db.ts'
import { AppError, denied, notFound } from './config.ts'
import { grantsFor, isAdmin, level, peopleWith, type Actor } from './auth.ts'
import type { Route } from './http.ts'
import { notify } from './notify.ts'
import { closedOn, holidaysOf, offBetween, runsCalendar } from './offdays.ts'
import { biz, own } from './senders.ts'
import { hasIcl } from './workspaces.ts'

import { dates, dayNumber, dayString, firstDate, nextStart, patterns, validDate, weekDay, type Schedule } from '../shared/recurrence.ts'
import { zone, local, occurrence, occurrences, findOccurrence, removeOccurrence, seriesConflict, type Series } from './calendar-series.ts'

// ---------- colors, reminders and people ----------
export const labels = () => setting<Label[]>(own('calendar_labels'), LABELS)
export const usual = () => setting<number[]>(own('calendar_usual'), USUAL)
export const offUsual = () => setting<number[]>(own('calendar_off_usual'), OFF_USUAL)
const chosen = (x: any): string[] | null => (x.people == null ? null : Array.isArray(x.people) ? x.people : json<string[]>(x.people, []))
/** The main admins see every post. Everybody else sees what is for everybody, what they were chosen for, and what they posted. */
const sees = (a: Actor, x: any) => isAdmin(a) || x.creator === a.userId || (chosen(x)?.includes(a.userId) ?? true)
const edits = (a: Actor, x: any) => level(a, 'calendar') >= 3 && (isAdmin(a) || x.creator === a.userId)
/** Everybody who can open the calendar in this business. */
export const readers = () => all("SELECT * FROM users WHERE status='active'").filter((u) => (grantsFor(u as any).calendar ?? 0) >= 2 && (biz() !== 'icl' || hasIcl(u.id as string)))
/** Who hears about a post: everybody, or the people chosen for it and whoever posted it. */
export function audience(x: any, L: string[] = readers().map((u) => u.id as string)) {
  const only = chosen(x)
  return only ? L.filter((id) => id === x.creator || only.includes(id)) : L
}
/** A repeating meeting does not take place on a day the company is closed. */
export function takesPlace(rows: any[], from: string, end: string) {
  const closed = new Set(offBetween(local(from).minus({ days: 1 }).toISODate()!, local(end).toISODate()!).map((x) => x.day))
  return closed.size ? rows.filter((x) => !closed.has(local(x.starts).toISODate()!)) : rows
}
/** Eastern time first, because the calendar is kept in it, then the time where the reader is. */
export const saysWhen = (at: string) => (tz: string) => bothTimes(at, E, sameClock(at, E, tz) ? null : tz, true).replace(' for them', '')
const link = (at: string) => '/company-calendar?day=' + local(at).toISODate()

const invalid = () => new AppError(422, 'time', 'Check the Eastern time and date range.')
const conflict = () => new AppError(409, 'occupied', 'That interview overlaps another interview. Choose another time.')
export const interviewBusy = (start: string, end: string) => busy(start, end)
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
/** The free half hours for interviews on one day: 8 AM to 5 PM Eastern, so the last one starts at 4:30. */
export function slots(day: string) {
  const base = local(day).startOf('day')
  if (!base.isValid || base.toISODate() !== day) throw invalid()
  if (closedOn(day)) return []
  const taken = busy(base.toUTC().toISO()!, base.plus({ days: 1 }).toUTC().toISO()!)
  return Array.from({ length: 18 }, (_, i) => base.set({ hour: 8 }).plus({ minutes: i * 30 }))
    .filter((t) => +t > Date.now() && !taken.some(([s, e]) => s < +t + 1800000 && e > +t))
    .map((t) => ({ at: t.toUTC().toISO()!, label: t.toFormat('h:mm a') }))
}
/** Holidays when U.S. offices are closed. */
const OFFICES = /^(New Year|Martin Luther|Presidents|Memorial|Juneteenth|Independence|Labor|Thanksgiving|Christmas).*· US/
export const officesClosed = (day: string) => [...holidaysOf(Number(day.slice(0, 4)))].some(([name, h]) => OFFICES.test(name) && h.days.includes(day))
/** The next five business days, starting tomorrow, and only those with a free time left. */
export function interviewDays() {
  const out: { day: string; times: { at: string; label: string }[] }[] = []
  let d = DateTime.now().setZone(E).startOf('day')
  for (let n = 0, tries = 0; n < 5 && tries < 60; tries++) {
    d = d.plus({ days: 1 })
    const day = d.toISODate()!
    if (d.weekday > 5 || closedOn(day) || officesClosed(day)) continue
    n++
    const times = slots(day)
    if (times.length) out.push({ day, times })
  }
  return out
}
/** Books one person for one time. */
export function reserve(s: any, at: string, va: { id: string; name: string }, note: string) {
  return tx(() => {
    const t = local(at)
    if (!t.isValid || !interviewDays().some((d) => d.times.some((x) => x.at === at))) throw new AppError(409, 'occupied', 'Somebody just took that time. Choose another one.')
    if (one('SELECT id FROM company_events WHERE workspace=? AND shortlist=? AND va=? AND ends>?', biz(), s.id, va.id, now()))
      throw new AppError(409, 'booked', 'This interview is already booked. Contact us to change the time.')
    insert('company_events', {
      id: uuid(),
      workspace: biz(),
      category: 'interviews',
      title: (s.business || s.contact_name) + ' · ' + va.name,
      starts: at,
      ends: t.plus({ minutes: 30 }).toUTC().toISO(),
      notes: note,
      color: '#9562dc',
      creator: s.created_by,
      label: 'interview',
      people: peopleWith('shortlists', 2),
      timed_at: now(),
      shortlist: s.id,
      va: va.id
    })
  })
}
const event = z.object({
  id: z.string().optional(),
  title: z.string().trim().min(1).max(160),
  /** One of the named colors, or none. */
  label: z.string().max(60).nullable(),
  /** Who may see it. Null is everybody. It has no default, so a post is never opened to everybody by accident. */
  people: z.array(z.string().max(60)).min(1, 'Choose at least one person.').max(500).nullable(),
  /** Minutes before. Null is the usual times, and an empty list is none. */
  remind: z.array(z.number().int().min(0).max(FARTHEST)).max(MOST_TIMES).nullable().default(null),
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
/** A post, one time of a repeating one, or the whole repeating one. */
function find(id: string, whole: boolean) {
  if (id.includes('@')) {
    const s = findOccurrence(id)
    if (!s) throw notFound('That event')
    const x = occurrence(s, dayNumber(id.split('@')[1]!))
    return { ...s, series: s as Series, starts: x.starts, ends: x.ends, whole }
  }
  const x = one('SELECT * FROM company_events WHERE workspace=? AND id=?', biz(), id)
  if (!x) throw notFound('That event')
  return { ...x, series: null as Series | null, old: x.series, whole } as any
}
function remove(x: any, id: string) {
  if (x.series) removeOccurrence(x.series, id, x.whole)
  else if (x.whole && x.old) run('DELETE FROM company_events WHERE workspace=? AND series=? AND category=?', biz(), x.old, x.category)
  else run('DELETE FROM company_events WHERE workspace=? AND id=?', biz(), id)
}
const Color = z.string().regex(/^#[a-f0-9]{6}$/i)
const Times = z.array(z.number().int().min(0).max(FARTHEST)).max(MOST_TIMES, `Use up to ${MOST_TIMES} reminders.`)
export function calendarRoutes(route: Route) {
  const setup = (a: Actor) => {
    const post = level(a, 'calendar') >= 3, runs = runsCalendar(a)
    const phones = new Map(all('SELECT user_id, COUNT(*) n FROM push_subs WHERE off IS NOT 1 GROUP BY user_id').map((r) => [r.user_id, Number(r.n)]))
    return {
      labels: labels(), usual: usual(), offUsual: offUsual(), post, runs, me: { id: a.userId, phone: (phones.get(a.userId) ?? 0) > 0 },
      people: post || runs ? readers().map((u) => ({ id: u.id, name: u.name, avatar: u.avatar, phone: phones.has(u.id), admin: u.role === 'owner' || u.role === 'admin' })).sort((x, y) => String(x.name).localeCompare(String(y.name))) : []
    }
  }
  route('GET', '/api/company-calendar/setup', { needs: ['calendar', 2] }, setup)
  route('PATCH', '/api/company-calendar/setup', { needs: ['calendar', 2], about: 'Changed the company calendar settings', kind: 'people', body: z.object({
    labels: z.array(z.object({ id: z.string().max(60).optional(), name: z.string().trim().min(1, 'Give every category a name.').max(40), color: Color })).max(MOST_LABELS, `Use up to ${MOST_LABELS} categories.`).optional(),
    usual: Times.optional(), offUsual: Times.optional() }) }, (a, q) => {
    if (!runsCalendar(a)) throw denied('Only the main admins can change the calendar settings.')
    const b = q.body
    if (b.labels) {
      if (new Set(b.labels.map((l) => l.name.toLowerCase())).size !== b.labels.length) throw new AppError(422, 'twice', 'Two categories have the same name. Change one of them.')
      const had = new Set(labels().map((l) => l.id))
      saveSetting(own('calendar_labels'), b.labels.map((l) => ({ id: l.id && (had.has(l.id) || LABELS.some((x) => x.id === l.id)) ? l.id : uuid(), name: l.name, color: l.color })))
    }
    if (b.usual) saveSetting(own('calendar_usual'), sorted(b.usual))
    if (b.offUsual) saveSetting(own('calendar_off_usual'), sorted(b.offUsual))
    return setup(a)
  })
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
  route('GET', '/api/company-calendar', { needs: ['calendar', 2] }, (a, q) => {
    const d = local(q.query.day || '').startOf('day')
    if (!d.isValid) throw invalid()
    const start = d.toUTC().toISO()!,
      end = d.plus({ days: 42 }).toUTC().toISO()!,
      named = new Map(labels().map((l) => [l.id, l])),
      writers = new Map(all('SELECT id, name FROM users').map((u) => [u.id, u.name]))
    const posts = [
      ...takesPlace(occurrences(undefined, start, end), start, end),
      ...all(
        'SELECT e.*,(SELECT min(h.starts) FROM company_events h WHERE h.series=e.series AND h.workspace=e.workspace AND h.category=e.category) origin FROM company_events e WHERE workspace=? AND starts<? AND ends>?',
        biz(),
        end,
        start
      )
    ].filter((x: any) => sees(a, x)).map(({ people, mark, timed_at, creator, category, color, ...x }: any) => {
      const l = named.get(x.label), only = json<string[] | null>(people, null), edit = edits(a, { creator })
      return { ...x, category: 'event', label: l ? l.id : null, color: l?.color ?? color ?? PLAIN, remind: json<number[] | null>(x.remind, null), by: writers.get(creator) ?? null, edit, only: only ? only.length : null, ...(edit ? { people: only } : {}) }
    })
    const rows: any[] = [...posts]
    // Interviews with applicants keep their own page. Whoever can open it sees them here too.
    if (level(a, 'interviews') >= 2 && biz() === 'omira')
      rows.push(
        ...all(
          "SELECT id,name title,held_at starts,minutes,'event' category,'interviews' source FROM interviews WHERE deleted_at IS NULL AND held_at>=? AND held_at<?",
          start,
          end
        ).map((x) => ({ ...x, label: named.has('interview') ? 'interview' : null, color: named.get('interview')?.color ?? '#9562dc' }))
      )
    // Everybody on the team, always.
    const birthdays =
      biz() === 'omira'
        ? all(
            "SELECT name,photo,substr(birthday,6,5) md FROM staff WHERE deleted_at IS NULL AND coalesce(status,'') <> 'Former' AND birthday LIKE '____-__-__' ORDER BY name"
          )
        : []
    const faces = new Map(birthdays.map((p) => [`${p.name}’s birthday`, p.photo]))
    const off = offBetween(d.toISODate()!, d.plus({ days: 41 }).toISODate()!), marked = new Set(off.filter((x) => x.holiday).map((x) => x.day + x.holiday))
    rows.push(...off.map((x) => ({ id: `off-${x.id}-${x.day}`, title: x.title, category: 'off', allDay: true, color: OFF_COLOR, starts: local(x.day).toUTC().toISO() })))
    // A holiday the company closes for is shown once, as a day off.
    rows.push(...observances(d, true, birthdays as any).filter((x) => !marked.has(local(x.starts!).toISODate()! + x.title.replace(' · tentative', ''))).map((x) => ({ ...x, color: x.category === 'birthdays' ? BIRTHDAY_COLOR : HOLIDAY_COLOR, ...(x.category === 'birthdays' ? { photo: faces.get(x.title) ?? null } : {}) })))
    const rank = (x: any) => (x.category === 'off' ? 0 : x.category === 'birthdays' ? 1 : x.category === 'holidays' ? 2 : 3)
    return rows
      .sort((a, b) => (local(a.starts).toISODate()! + rank(a)).localeCompare(local(b.starts).toISODate()! + rank(b)) || a.starts.localeCompare(b.starts))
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
    { needs: ['calendar', 3], body: z.object({ id: z.string(), series: z.boolean() }), about: 'Removed calendar event', kind: 'people' },
    (a, q) => {
      const x = find(q.body.id, q.body.series)
      if (!edits(a, x)) throw denied('Only whoever posted this, or a main admin, can remove it.')
      remove(x, q.body.id)
      // A day of it that was changed on its own goes too.
      if (x.whole && x.series) run('DELETE FROM company_events WHERE workspace=? AND mark=?', biz(), x.mark || x.series.id)
      q.note({ target: x.title })
      const next = x.whole && x.series ? upcoming(x.series) : x.starts
      if (next && next > now()) notify(audience(x), { title: 'Called off: ' + x.title, body: (tz) => (x.whole && x.series ? repeats(x.series) + '. None of them will take place.' : saysWhen(next)(tz)), link: link(next), kind: 'calendar', except: a.userId, must: true })
      return { ok: true }
    }
  )
  route('POST', '/api/company-calendar', { needs: ['calendar', 3], body: event, about: 'Saved calendar event', kind: 'people' }, (a, q) => {
    const done = tx(() => {
      const b = q.body,
        old = b.id ? find(b.id, b.series) : null
      if (old && !edits(a, old)) throw denied('Only whoever posted this, or a main admin, can change it.')
      if (old) remove(old, b.id!)
      if (old?.shortlist && b.pattern !== 'Once') throw invalid()
      const tag = b.label ? labels().find((l) => l.id === b.label) : null
      if (b.label && !tag) throw new AppError(422, 'label', 'That category was deleted. Choose another one.')
      // Interviews never overlap, because clients book them from a shortlist.
      const k = b.label === 'interview' || old?.shortlist ? 'interviews' : 'general'
      const known = new Set(readers().map((u) => u.id)), people = b.people && [...new Set(b.people)].filter((id) => known.has(id))
      if (people && !people.length) throw new AppError(422, 'people', 'Choose at least one person.')
      const rule = schedule(b)
      const firstDay = firstDate(rule)
      if (!firstDay) throw new AppError(422, 'empty', 'No matching dates. Change the repeat settings or end date.')
      const stamp = firstDay + 'T' + rule.time
      const first = local(stamp)
      if (!first.isValid || first.toFormat("yyyy-MM-dd'T'HH:mm") !== stamp) throw invalid()
      // An event keeps its id, so a reminder that already went does not go again. One time taken out of a series becomes its own event.
      const split = old?.series && !old.whole
      const id = old && !split ? old.series?.id ?? old.id : uuid()
      const fields = { id, workspace: biz(), category: k, title: b.title, color: tag?.color ?? PLAIN, label: b.label, people, remind: b.remind && sorted(b.remind), notes: b.notes, creator: old?.creator ?? a.userId, mark: old ? old.mark || old.series?.id || old.id : id }
      q.note({ target: b.title })
      if (b.pattern === 'Once') {
        const starts = first.toUTC().toISO()!,
          ends = first.plus({ minutes: b.minutes }).toUTC().toISO()!
        if (k === 'interviews' && busy(starts, ends).some(([s, e]) => s < Date.parse(ends) && e > +first)) throw conflict()
        const moved = !old || (old.whole && old.series) || old.starts !== starts
        const row = { ...fields, starts, ends, pattern: 'Once', shortlist: old?.shortlist || null, va: old?.va || null, timed_at: moved ? now() : old.timed_at }
        insert('company_events', row)
        return { out: { count: 1, firstDay }, row, old, moved, series: null as Series | null }
      }
      // Anchor to the first real occurrence, keeping the chosen day for short months.
      rule.startDate = firstDay
      // An edited or deleted occurrence is an exception to the series. Keep
      // that date excluded when updating the series title, timing or end date.
      const skipped: number[] = (old?.whole && old.series ? old.series.skipped : []).filter((n: number) => !dates(rule, n, n).next().done)
      const moved = !(old?.whole && old.series) || when(old.series.schedule) !== when(rule)
      const series: any = { ...fields, minutes: b.minutes, schedule: rule, skipped, timed_at: moved ? now() : old.series.timed_at }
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
      // The page opens on the first time that really takes place, which is never a day the company is closed.
      for (const n of dates(rule, dayNumber(visibleDay), dayNumber(visibleDay) + 366)) if (!skip.has(n) && !closedOn(dayString(n))) { visibleDay = dayString(n); break }
      if (k === 'interviews') checkInterviews(series, firstDay)
      insert('company_series', series)
      let count: number | null = null
      if (rule.until) {
        count = -skipped.length
        for (const _ of dates(rule, dayNumber(firstDay), dayNumber(rule.until))) count++
      }
      return { out: { count, firstDay: visibleDay }, row: series, old, moved, series: series as Series }
    })
    tell(a, done)
    return done.out
  })
}
/** Everything that decides when a series takes place. */
const when = (r: Schedule) => [r.pattern, r.startDate, r.time, r.weekday, r.ordinal, r.monthDay].join('|')
const clock = (r: Schedule) => DateTime.fromISO('2000-01-01T' + r.time).toFormat('h:mm a')
const repeats = (s: Series) => `${repeatSay({ ...s.schedule, day: s.schedule.startDate })} at ${clock(s.schedule)} Eastern`
/** The next time a series really takes place, looking a year ahead. */
function upcoming(s: Series, t = now()) {
  const today = dayNumber(local(t).toISODate()!), skip = new Set(s.skipped)
  for (const n of dates(s.schedule, today, today + 366)) {
    if (skip.has(n)) continue
    const x = occurrence(s, n)
    if (x.starts > t && !closedOn(dayString(n))) return x.starts
  }
  return null
}
/** Says right away that something was added or moved. A small correction to the words or the color stays quiet. */
function tell(a: Actor, d: { row: any; old: any; moved: boolean; series: Series | null }) {
  const next = d.series ? upcoming(d.series) : d.row.starts
  if (!next || next <= now()) return
  const L = audience(d.row), before = d.old ? new Set(audience(d.old)) : new Set<string>()
  const body = (tz: string) => (d.series ? `${repeats(d.series)}. Next: ${saysWhen(next)(tz)}` : saysWhen(next)(tz)), o = { link: link(next), kind: 'calendar' as const, except: a.userId, must: true }
  notify(L.filter((id) => !before.has(id)), { ...o, title: 'New on the calendar: ' + d.row.title, body })
  if (d.old && d.moved) notify(L.filter((id) => before.has(id)), { ...o, title: 'New time: ' + d.row.title, body })
}
