// Days and periods are counted in the business time zone, so a late call does not land on tomorrow.
import { DateTime } from 'luxon'
import { config } from './config.ts'
import { one, setting } from './db.ts'
export const zone = () => setting('timezone', config.timezone) as string
/** The time zone a person set, or the one their phone or computer was last seen in, or the office's. */
export const userZone = (id?: string | null) => { const u = id ? one('SELECT timezone, zone_seen FROM users WHERE id=?', id) : null; return (u?.timezone || u?.zone_seen || zone()) as string }
export const local = (iso?: string) => (iso ? DateTime.fromISO(iso, { zone: 'utc' }) : DateTime.now()).setZone(zone())
export const today = () => local().toISODate()!
export const month = () => local().toFormat('yyyy-MM')
export const dayOf = (iso: string) => local(iso).toISODate()!
export type Span = { from: string; to: string; fromDay: string; toDay: string; label: string }
const span = (a: DateTime, b: DateTime, label: string): Span => ({ from: a.toUTC().toISO()!, to: b.toUTC().toISO()!, fromDay: a.toISODate()!, toDay: b.minus({ days: 1 }).toISODate()!, label })
/** The end of each period is the first moment after it. Weeks start on Monday. */
export function period(name: string, from?: string, to?: string): Span {
  const d = local().startOf('day'), next = d.plus({ days: 1 })
  if (name === 'yesterday') return span(d.minus({ days: 1 }), d, 'Yesterday'); if (name === 'week') return span(d.startOf('week'), next, 'This week'); if (name === 'last_week') return span(d.startOf('week').minus({ weeks: 1 }), d.startOf('week'), 'Last week'); if (name === 'month') return span(d.startOf('month'), next, 'This month'); if (name === 'last_month') return span(d.startOf('month').minus({ months: 1 }), d.startOf('month'), 'Last month'); if (name === 'quarter') return span(d.startOf('quarter'), next, 'This quarter'); if (name === 'last_quarter') return span(d.startOf('quarter').minus({ quarters: 1 }), d.startOf('quarter'), 'Last quarter'); if (name === 'last_year') return span(d.startOf('year').minus({ years: 1 }), d.startOf('year'), 'Last year'); if (name === 'year') return span(d.startOf('year'), next, 'This year'); if (name === 'all') return span(d.minus({ years: 20 }), next, 'All time')
  if (/^\d+$/.test(name)) return span(d.minus({ days: Number(name) - 1 }), next, `Last ${name} days`)
  if (name === 'day' && from) { const a = DateTime.fromISO(from, { zone: zone() }).startOf('day'); if (a.isValid) return span(a, a.plus({ days: 1 }), a.toFormat('MMM d, yyyy')) }
  if (name === 'custom' && from && to) { const a = DateTime.fromISO(from, { zone: zone() }).startOf('day'), b = DateTime.fromISO(to, { zone: zone() }).startOf('day').plus({ days: 1 }); if (a.isValid && b.isValid && b > a) return span(a, b, `${a.toFormat('MMM d')} to ${b.minus({ days: 1 }).toFormat('MMM d')}`) }
  return span(d, next, 'Today')
}
/** Three calendar months later, keeping the local hour and the end of short months. */
export const laterMonths = (iso: string, months: number, tz: string, hour = 10) => DateTime.fromISO(iso, { zone: 'utc' }).setZone(tz).plus({ months }).set({ hour, minute: 0, second: 0, millisecond: 0 })
export { DateTime }