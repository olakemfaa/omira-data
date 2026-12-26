// A calendar day is an integer here. Apply the Eastern time zone only when
// turning that date and a wall-clock time into an actual appointment.
export const patterns = ['Once', 'Daily', 'Weekly', 'Biweekly', 'Monthly', 'Weekdays'] as const
export type Pattern = (typeof patterns)[number]
export const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const ordinals = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Last']
export type Schedule = {
  pattern: Pattern
  startDate: string
  time: string
  until: string
  weekday: number // Sunday = 0
  ordinal: number // 0 = calendar date, 1..5 = nth weekday, 6 = last
  monthDay: number
}
const ms = 86400000
export const dayNumber = (s: string) => Date.parse(s + 'T00:00:00Z') / ms
export const dayString = (n: number) => new Date(n * ms).toISOString().slice(0, 10)
export const weekDay = (n: number) => (((n + 4) % 7) + 7) % 7
export const validDate = (s: string) => /^\d{4}-\d\d-\d\d$/.test(s) && Number.isInteger(dayNumber(s)) && dayString(dayNumber(s)) === s
export function easternNow() {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(new Date())
  return parts.replace(' ', 'T')
}
export function nextStart(time: string, now: string) {
  const today = now.slice(0, 10)
  return time > now.slice(11, 16) ? today : dayString(dayNumber(today) + 1)
}

// Jump directly to the visible range, even for a series started years ago.
export function* dates(r: Schedule, from: number, through: number): Generator<number> {
  const anchor = dayNumber(r.startDate)
  const lo = Math.max(from, anchor)
  const hi = Math.min(through, dayNumber(r.until || '9999-12-31'))
  if (!(lo <= hi)) return
  if (r.pattern === 'Once') {
    if (lo === anchor) yield anchor
  } else if (r.pattern === 'Monthly') {
    const month = new Date(lo * ms)
    month.setUTCDate(1)
    while (+month / ms <= hi) {
      const first = +month / ms
      month.setUTCMonth(month.getUTCMonth() + 1)
      const last = +month / ms - 1
      let d = Math.min(first + r.monthDay - 1, last)
      if (r.ordinal === 6) d = last - ((weekDay(last) - r.weekday + 7) % 7)
      else if (r.ordinal) d = first + ((r.weekday - weekDay(first) + 7) % 7) + (r.ordinal - 1) * 7
      if (d >= lo && d <= hi && d <= last) yield d
    }
  } else if (r.pattern === 'Weekly' || r.pattern === 'Biweekly') {
    const step = r.pattern === 'Weekly' ? 7 : 14
    const first = anchor + ((r.weekday - weekDay(anchor) + 7) % 7)
    for (let d = first + Math.max(0, Math.ceil((lo - first) / step)) * step; d <= hi; d += step) yield d
  } else {
    for (let d = lo; d <= hi; d++) {
      if (r.pattern !== 'Weekdays' || (weekDay(d) !== 0 && weekDay(d) !== 6)) yield d
    }
  }
}
export function firstDate(r: Schedule) {
  const d = dates(r, dayNumber(r.startDate), Infinity).next().value
  return d == null ? '' : dayString(d)
}
