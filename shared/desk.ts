export const signals = [
  'Interested',
  'Positive reply',
  'Requested info',
  'Urgent',
  'Needs pricing',
  'Hiring',
  'Too much admin',
  'Missed calls',
  'Scheduling',
  'Inbox help',
  'Lead follow-up',
  'Part time',
  'Full time',
  'Budget concern',
  'Decision maker',
  'Wants examples',
  'Transfer ready',
  'Revisit later'
] as const
export function price(hours: number) {
  const rate = hours >= 160 ? 3.75 : 4.75
  return { hours, rate, total: Math.round(hours * rate * 100) / 100, valid: Number.isFinite(hours) && hours >= 80 }
}
/** Naira an hour that Ola confirmed on December 17, 2026, until an admin saves another usual wage. */
export const USUAL_WAGE = { full: 1700, part: 2200 }
/** One quote from both sides, in dollars: what the client pays, what the assistant earns and what is left. `rate` is naira for one dollar. */
export function split(hours: number, wage: number, rate: number) {
  const client = price(hours).rate,
    row = (n: number) => ({ client: client * n, pay: (wage * n) / rate, payNgn: wage * n, left: client * n - (wage * n) / rate })
  return { hour: row(1), week: row((hours * 12) / 52), month: row(hours), year: row(hours * 12), payPct: Math.round((wage / rate / client) * 100) }
}
export function monthHours(mode: string, hours: number, days: number) {
  return mode === 'Month' ? hours : (hours * (mode === 'Schedule' ? days : 1) * 52) / 12
}
