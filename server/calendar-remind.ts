// Reminders for what is coming up on the company calendar. Checked once a minute, for both businesses.
// They go to everybody who can see the event, inside the app and to their phone, at the times chosen for it.
import { FARTHEST, span } from '../shared/calendar.ts'
import { dayNumber } from '../shared/recurrence.ts'
import { audience, offUsual, readers, saysWhen, takesPlace, usual } from './calendar.ts'
import { local, occurrences } from './calendar-series.ts'
import { all, json } from './db.ts'
import { notify } from './notify.ts'
import { offBetween } from './offdays.ts'
import { biz } from './senders.ts'
import { workspace } from './workspace-db.ts'

const MIN = 60_000, iso = (t: number) => new Date(t).toISOString()
/** A reminder that is late, because the app was restarting, still goes for a while. */
const grace = (m: number) => Math.max(5, Math.min(m / 2, 180)) * MIN

export function calendarBeat(t = Date.now()) {
  for (const w of ['omira', 'icl'] as const) workspace.run(w, () => { events(t); closed(t) })
}
function events(t: number) {
  const mine = usual(), said = [...all('SELECT remind FROM company_events WHERE workspace=? AND remind IS NOT NULL AND ends>?', biz(), iso(t)), ...all('SELECT remind FROM company_series WHERE workspace=? AND remind IS NOT NULL', biz())].flatMap((r) => json<number[]>(r.remind, []))
  const far = Math.min(FARTHEST, Math.max(0, ...mine, ...said)), from = iso(t - 10 * MIN), end = iso(t + (far + 1) * MIN)
  const rows: any[] = [...takesPlace(occurrences(undefined, from, end), from, end), ...all('SELECT * FROM company_events WHERE workspace=? AND starts>=? AND starts<?', biz(), from, end)]
  let L: string[] | null = null
  for (const x of rows) {
    const at = Date.parse(x.starts), set = Date.parse(x.timed_at ?? '') || 0
    // When two are due at once, only the one closest to the start goes.
    const m = json<number[]>(x.remind, mine).filter((n) => { const due = at - n * MIN; return due <= t && due >= set && t - due <= grace(n) && (n === 0 || at > t) }).sort((a, b) => a - b)[0]
    if (m === undefined) continue
    L ??= readers().map((u) => u.id as string)
    const left = Math.round((at - t) / MIN), say = m === 0 ? 'is starting now' : `starts in ${Math.abs(left - m) <= 2 ? span(m) : left >= 120 ? span(Math.round(left / 60) * 60) : span(left)}`
    notify(audience(x, L), { title: `${x.title} ${say}`, body: (tz) => saysWhen(x.starts)(tz) + (x.notes ? '\n' + String(x.notes).slice(0, 160) : ''), link: '/company-calendar?day=' + local(x.starts).toISODate(), kind: 'calendar', must: true, once: `cal:${x.mark || x.series || x.id}:${x.starts}:${m}` })
  }
}
/** Days off are said at 9 in the morning Eastern time. Days in a row are one message. */
function closed(t: number) {
  const steps = offUsual()
  if (!steps.length) return
  const today = local(iso(t)).toISODate()!, L = offBetween(local(today).minus({ days: 60 }).toISODate()!, local(today).plus({ days: 62 }).toISODate()!)
  const runs: (typeof L)[] = []
  for (const x of L) { const r = runs.at(-1); if (r && dayNumber(x.day) - dayNumber(r.at(-1)!.day) <= 1) r.push(x); else runs.push([x]) }
  for (const r of runs) {
    const first = r[0]!.day, last = r.at(-1)!.day, nine = +local(first + 'T09:00'), midnight = +local(first)
    // Added at the last minute: it still goes, a few minutes later, so a slip can be undone first.
    if (first < today || Math.max(...r.map((x) => Date.parse(x.saved))) > t - 5 * MIN) continue
    const m = steps.filter((n) => { const due = +local(first + 'T09:00').minus({ days: Math.round(n / 1440) }); return due <= t && (n ? t < midnight : t - nine < 180 * MIN) }).sort((a, b) => a - b)[0]
    if (m === undefined) continue
    const days = dayNumber(first) - dayNumber(today), say = (d: string) => local(d).toFormat('ccc, LLL d'), why = [...new Set(r.map((x) => x.title))]
    notify(readers().map((u) => u.id as string), { title: `No work ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'on ' + say(first)}: ${why.slice(0, 2).join(' and ')}`, body: first === last ? `The company is closed on ${say(first)}.` : `The company is closed from ${say(first)} to ${say(last)}.`, link: '/company-calendar?day=' + first, kind: 'calendar', must: true, once: `off:${first}:${m}` })
  }
}
