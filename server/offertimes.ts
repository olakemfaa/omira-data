// Two open times a setter can offer on a call: a morning and an afternoon, on the next two business days, in the time zone of the prospect.
import { json, all, one } from './db.ts'
import { level } from './auth.ts'
import { AppError, denied } from './config.ts'
import { occurrences } from './calendar-series.ts'
import { interviewBusy, officesClosed } from './calendar.ts'
import { available } from './call-work.ts'
import { E } from '../shared/zones.ts'
import { rowZone } from './geo.ts'
import type { Route } from './http.ts'
import { closedOn } from './offdays.ts'
import { biz } from './senders.ts'
import { DateTime } from './time.ts'

const HALF = 30 * 60_000
/** Everything on the company calendar that keeps somebody busy: interviews, and events of a few hours for them or for everybody. Whole days are notes, not appointments. */
function engaged(from: string, to: string, closer: string) {
  const events = [...all('SELECT starts, ends, people, creator, category FROM company_events WHERE workspace=? AND starts<? AND ends>?', biz(), to, from), ...occurrences(undefined, from, to)]
    .filter((x: any) => x.category !== 'interviews' && Date.parse(x.ends) - Date.parse(x.starts) <= 4 * 36e5)
    .filter((x: any) => { const P = Array.isArray(x.people) ? x.people : json<string[] | null>(x.people, null); return !P?.length || !closer || P.includes(closer) || x.creator === closer })
    .map((x: any) => [Date.parse(x.starts), Date.parse(x.ends)] as const)
  return [...events, ...interviewBusy(from, to)]
}
/** Nobody chosen to run the meeting yet: any meeting at that time counts, so two people are never promised the same half hour. */
const free = (closer: string, at: string) => closer ? available(closer, at) && !one("SELECT 1 x FROM meetings WHERE closer_id IS NULL AND deleted_at IS NULL AND status IN ('Scheduled','Confirmed') AND ABS(julianday(starts_at)-julianday(?))*1440<30", at)
  : !one("SELECT 1 x FROM meetings WHERE deleted_at IS NULL AND status IN ('Scheduled','Confirmed') AND julianday(starts_at)<julianday(?)+30/1440.0 AND julianday(starts_at)+COALESCE(minutes,30)/1440.0>julianday(?)", at, at)
/** The times to try, the best one first. */
const MORNING = [[10, 0], [10, 30], [11, 0], [9, 30], [11, 30], [9, 0]], AFTERNOON = [[14, 0], [14, 30], [13, 30], [15, 0], [13, 0], [15, 30], [16, 0]]
/** `skip` moves on to the following days, for when neither time suits them. */
export function offerTimes(tz: string, closer = '', skip = 0, t: DateTime = DateTime.now()): string[] {
  const out: string[] = [], start = t.setZone(tz).startOf('day'), busy = engaged(start.toUTC().toISO()!, start.plus({ days: 60 }).toUTC().toISO()!, closer); let d = start, day = 0
  const open = (at: DateTime) => { const ours = at.setZone(E), ms = +at, iso = at.toUTC().toISO()!; return ms > +t + 2 * 36e5 && ours.hour >= 8 && ours.hour < 18 && !busy.some(([s, e]) => s < ms + HALF && e > ms) && free(closer, iso) }
  while (out.length < 2 && ++day < 60) {
    d = d.plus({ days: 1 }); const on = d.toISODate()!; if (d.weekday > 5 || closedOn(on) || officesClosed(on)) continue
    if (skip > 0) { skip--; continue }
    const list = out.length ? [...AFTERNOON, ...MORNING] : [...MORNING, ...AFTERNOON], hit = list.map(([hour, minute]) => d.set({ hour, minute, second: 0, millisecond: 0 })).find(open)
    if (hit) out.push(hit.toUTC().toISO()!)
  }
  return out
}
export function offerRoutes(route: Route) {
  route('GET', '/api/offer-times', {}, (a, q) => {
    if (level(a, 'calls') < 1 && level(a, 'dialer') < 3 && level(a, 'meetings') < 1) throw denied()
    const closer = q.query.closer || '', skip = Number(q.query.skip ?? 0), l = q.query.lead ? one('SELECT state, zip_code, town FROM leads WHERE id=?', q.query.lead) : null
    if (!Number.isInteger(skip) || skip < 0 || skip > 20) throw new AppError(422, 'skip', 'Choose a time from the calendar.')
    if (closer && !one("SELECT 1 x FROM users WHERE status='active' AND role IN ('owner','admin','sales_manager') AND id=?", closer)) throw denied()
    const tz = rowZone(l); return { tz, assumed: !l?.state, times: offerTimes(tz, closer, skip) }
  })
}
