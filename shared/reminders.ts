/** One reminder before a meeting: how many minutes before, and how it goes. */
export type Step = { minutes: number; email: boolean; text: boolean }
export type RemindRules = { on: boolean; steps: Step[]; subject: string; text: string; sms: string; /** The usual meeting link, for meetings without one of their own. */ link: string }
export const MAX_STEPS = 8
/** Off until somebody who may change it turns it on, because it writes to real people by itself. */
export const REMIND: RemindRules = {
  on: false, steps: [{ minutes: 1440, email: true, text: true }, { minutes: 60, email: true, text: true }],
  subject: 'Reminder: our meeting is {day} at {time}',
  text: 'Hi {first},\n\nThis is a quick reminder that we are meeting {day} at {time}.\n\n{where}\n\nIf you need a different time, just reply to this email and we will move it.\n\nTalk soon,\n{me}\n{company}',
  sms: 'Hi {first}, this is {me} from {company}. A reminder that we are meeting {day} at {time}. {link} Reply here if you need a different time, or STOP for no more texts.',
  link: '',
}
export const UNITS: [string, string, number][] = [['m', 'minutes', 1], ['h', 'hours', 60], ['d', 'days', 1440]]
/** 1440 is one day, 90 is 90 minutes: the biggest unit that fits without a rest. */
export const unitOf = (min: number): [number, string] => { const u = [...UNITS].reverse().find(([, , n]) => min >= n && min % n === 0) ?? UNITS[0]!; return [min / u[2], u[0]] }
export const agoWords = (min: number) => { const [n, k] = unitOf(min), w = UNITS.find(([x]) => x === k)![1]; return `${n} ${n === 1 ? w.slice(0, -1) : w}` }
/** "1 day and 1 hour before" */
export const stepsSay = (steps: Step[]) => { const L = [...steps].sort((a, b) => b.minutes - a.minutes).map((s) => agoWords(s.minutes)); return `${L.length > 1 ? `${L.slice(0, -1).join(', ')} and ${L.at(-1)}` : L[0] ?? 'Nothing'} before` }
