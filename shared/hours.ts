// The days and times somebody works. Everybody on the team gives them once, when they join.
import { TIMEZONES, WEEK } from './schema.ts'
import { E, timeIn, zoneName } from './zones.ts'

export const NIGERIA = 'Africa/Lagos'
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const list = (v: unknown): string[] => { if (Array.isArray(v)) return v; try { const x = JSON.parse(String(v ?? '[]')); return Array.isArray(x) ? x : [] } catch { return [] } }
export function hoursProblem(x: any): string | null {
  const days = list(x.work_days)
  if (!days.length || days.some((d) => !WEEK.includes(d))) return 'Choose the days you work.'
  if (!TIME.test(String(x.work_start ?? ''))) return 'Choose the time you start work.'
  if (!TIME.test(String(x.work_end ?? ''))) return 'Choose the time you finish work.'
  if (x.work_start === x.work_end) return 'The time you start and the time you finish are the same.'
  return TIMEZONES.includes(x.work_zone) ? null : 'Choose which time zone your working hours are in.'
}
/** The same clock time today, in another place. */
function moved(time: string, from: string, to: string) {
  const now = new Date(), p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: from, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(now).map((x) => [x.type, Number(x.value)])) as any
  const gap = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(+now / 60_000) * 60_000, [h, m] = time.split(':').map(Number)
  return timeIn(Date.UTC(p.year, p.month - 1, p.day, h, m) - gap, to)
}
/** 8:00 AM to 4:00 PM Eastern, which is 1:00 PM to 9:00 PM in Nigeria. */
export function hoursSay(x: any): string {
  if (!TIME.test(String(x.work_start ?? '')) || !TIME.test(String(x.work_end ?? ''))) return ''
  const own = x.work_zone || NIGERIA, other = own === NIGERIA ? E : NIGERIA, at = (tz: string) => `${moved(x.work_start, own, tz)} to ${moved(x.work_end, own, tz)}`
  return `${at(own)} ${own === NIGERIA ? 'in Nigeria' : zoneName(own)}, which is ${at(other)} ${other === NIGERIA ? 'in Nigeria' : zoneName(other)}`
}
export const daysSay = (v: unknown) => { const d = WEEK.filter((x) => list(v).includes(x)); return d.length === 7 ? 'Every day' : d.join() === 'Mon,Tue,Wed,Thu,Fri' ? 'Monday to Friday' : d.join(', ') }
