// The company calendar: the colors a team can name, when reminders go, and how a repeat is said in words.
import { dayNames, dayNumber, ordinals, weekDay, type Pattern } from './recurrence.ts'

export type Label = { id: string; name: string; color: string }
/** The colors it starts with. A main admin can rename, recolor, add and remove them. */
export const LABELS: Label[] = [
  { id: 'meeting', name: 'Team meeting', color: '#279981' },
  { id: 'interview', name: 'Interview', color: '#9562dc' },
  { id: 'client', name: 'Client meeting', color: '#cc5e32' }
]
export const PALETTE = ['#279981', '#4985d1', '#9562dc', '#cc5e32', '#cb3f69', '#a08539', '#2f9fb8', '#5c9e3f', '#d17fb4', '#7a6cf0', '#b0503a', '#7d8894']
export const PLAIN = '#7d8894', OFF_COLOR = '#d43f4f', HOLIDAY_COLOR = '#e3c35a', BIRTHDAY_COLOR = '#c35194'
export const MOST_LABELS = 30

/** Minutes before an event. 0 is when it starts. */
export const TIMES = [0, 5, 10, 15, 30, 60, 120, 1440, 2880, 10080]
export const USUAL = [60, 10]
/** Days before a closed day, always at 9 in the morning Eastern time. */
export const OFF_TIMES = [0, 1440, 2880, 4320, 10080, 20160]
export const OFF_USUAL = [1440]
export const MOST_TIMES = 10
export const FARTHEST = 60 * 24 * 60

export const span = (min: number) => {
  const [n, w] = min && min % 10080 === 0 ? [min / 10080, 'week'] : min && min % 1440 === 0 ? [min / 1440, 'day'] : min && min % 60 === 0 ? [min / 60, 'hour'] : [min, 'minute']
  return `${n} ${w}${n === 1 ? '' : 's'}`
}
const joined = (L: string[]) => (L.length > 1 ? `${L.slice(0, -1).join(', ')} and ${L.at(-1)}` : L[0] ?? '')
export const sorted = (L: number[]) => [...new Set(L)].sort((a, b) => b - a)
/** "1 hour and 10 minutes before, and when it starts" */
export function timesSay(L: number[]) {
  const before = sorted(L).filter((m) => m > 0).map(span), start = L.includes(0)
  if (!before.length) return start ? 'When it starts' : 'No reminders'
  return `${joined(before)} before${start ? ', and when it starts' : ''}`
}
export const offSay = (L: number[]) => {
  const before = sorted(L).filter((m) => m > 0).map(span), same = L.includes(0)
  if (!before.length) return same ? 'At 9 AM on the day itself' : 'No reminders'
  return `${joined(before)} before${same ? ', and on the day itself' : ''}, at 9 AM Eastern`
}

export const REPEATS: Record<Pattern, string> = { Once: 'Does not repeat', Daily: 'Every day', Weekdays: 'Every weekday (Mon to Fri)', Weekly: 'Every week', Biweekly: 'Every 2 weeks', Monthly: 'Every month' }
export function repeatSay(x: { pattern: Pattern; weekday?: number; ordinal?: number; monthDay?: number; day: string }) {
  const day = dayNames[x.weekday ?? weekDay(dayNumber(x.day))]
  if (x.pattern === 'Weekly') return 'Every ' + day
  if (x.pattern === 'Biweekly') return 'Every other ' + day
  if (x.pattern === 'Monthly') return x.ordinal ? `Every ${ordinals[x.ordinal - 1]!.toLowerCase()} ${day} of the month` : `Every month on day ${x.monthDay ?? Number(x.day.slice(8, 10))}`
  return REPEATS[x.pattern]
}

/** One entry of the list of closed days. */
export type OffDay = { id: string; title: string; holiday: string | null; first: string; last: string; days: string[]; yearly: boolean }
export type HolidayRow = { title: string; days: string[]; guess: boolean; off: string | null; yearly: boolean }
