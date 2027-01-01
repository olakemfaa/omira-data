// When a day turns out to be a day off, also one that already passed, what the clock said about it is taken back:
// "Not clocked in yet", "is late" and the report reminders go away, and nobody was late on that day.
import { all, json, run, tx, update } from './db.ts'
import { NIGERIA } from '../shared/zones.ts'
import { offBetween } from './offdays.ts'
import { DateTime, today } from './time.ts'

/** The same moment can be two dates, in Nigeria and in New York. It only counts as a day off when both are. */
const onOff = (iso: string, off: Set<string>) => [NIGERIA, 'America/New_York'].every((z) => off.has(DateTime.fromISO(iso, { zone: 'utc' }).setZone(z).toISODate()!))
const MARKS = ['due_at', 'late_min', 'out_due_at', 'out_late_min'] as const

export function clearOff() {
  const from = DateTime.fromISO(today()).minus({ days: 120 }).toISODate()!, to = DateTime.fromISO(today()).plus({ days: 1 }).toISODate()!
  const off = new Set(offBetween(from, to, 'omira').map((x) => x.day))
  return tx(() => {
    let notes = 0, shifts = 0
    if (off.size) for (const n of all("SELECT id, at FROM notifications WHERE at>=? AND ((link='/team/clock' AND (title='Not clocked in yet' OR title LIKE '% is late')) OR title='Send your daily report' OR title LIKE '% has not sent a report for three workdays')", from))
      if (onOff(n.at, off)) { run('DELETE FROM notifications WHERE id=?', n.id); notes++ }
    // The marks are put aside, not thrown away, so they come back when the day off is removed again.
    for (const k of all('SELECT * FROM clock WHERE started_at>=? AND (due_at IS NOT NULL OR off_was IS NOT NULL)', from)) {
      const was = json<Record<string, any> | null>(k.off_was, null), day = k.due_at ?? was?.due_at, free = !!day && onOff(day, off)
      if (free && !was) { update('clock', k.id, { ...Object.fromEntries(MARKS.map((m) => [m, null])), off_was: JSON.stringify(Object.fromEntries(MARKS.map((m) => [m, k[m] ?? null]))) }); shifts++ }
      else if (!free && was) update('clock', k.id, { ...was, off_was: null })
    }
    return { notes, shifts }
  })
}
/** The last working days before today, newest first: no weekends and no days off. */
export function workdaysBefore(n: number) {
  const out: string[] = []; let d = DateTime.fromISO(today()); const from = d.minus({ days: 90 }).toISODate()!, off = new Set(offBetween(from, today(), 'omira').map((x) => x.day))
  while (out.length < n && d.toISODate()! > from) { d = d.minus({ days: 1 }); if (d.weekday <= 5 && !off.has(d.toISODate()!)) out.push(d.toISODate()!) }
  return out
}
