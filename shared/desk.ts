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
export function monthHours(mode: string, hours: number, days: number) {
  return mode === 'Month' ? hours : (hours * (mode === 'Schedule' ? days : 1) * 52) / 12
}
