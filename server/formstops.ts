// Where people stop filling in a form: the exact question, and the average of everybody who stopped.
import { isQuestion, pages, type Item, type Settings } from '../shared/forms.ts'

/** One place somebody can stop. `at` is the number of the question, and the screens after the last question carry on from there. */
export type Stop = { key: string; label: string; at: number; /** Nothing to answer here: they only had to confirm. */ plain?: boolean; /** Every id that means this place. */ ids: string[] }
/** Somebody who did something this recently is still filling the form in, and has not stopped. */
export const STILL = 60 * 60_000
export function stopList(items: Item[], settings: Settings): { list: Stop[]; of: number } {
  const P = pages(items), list: Stop[] = []; let n = 0; if (settings.email) list.push({ key: 'your-email', label: 'Your email', at: ++n, ids: ['your-email'] })
  // A text or picture on a screen of its own counts as the question after it.
  let notes: string[] = []; for (const p of P.filter((x) => !x.section?.after)) for (const i of p.items) { if (!isQuestion(i)) { notes.push(i.id); continue } list.push({ key: i.id, label: i.label, at: ++n, ids: [i.id, ...notes] }); notes = [] }
  list.push({ key: 'check', label: 'Confirm your answers', at: n, plain: true, ids: ['check', ...notes] })
  const late = P.filter((x) => x.section?.after), ask = late.flatMap((p) => p.items.filter(isQuestion)); if (late.length) { list.push({ key: 'late', label: late[0]!.section!.label || 'Last step', at: n + (ask.length ? 1 : 0), plain: !ask.length, ids: ['late', ...late.flatMap((p) => p.items.map((i) => i.id))] }); n += ask.length }
  return { list, of: n }
}
export const placeIn = (list: Stop[], key?: string | null) => (key ? list.findIndex((s) => s.ids.includes(key)) : -1)

type Open = { id: string; visitor_id: string | null; at: string; started_at: string | null; done_at: string | null; page: number | null; step: string | null; step_at: string | null }
export type Person = { page: number; done: boolean; now: boolean; /** The furthest place they got to, or -1 when only the section is known. */ step: number }
/** Everybody who started, once each, however many times they opened the form. Somebody who came back and finished did not stop. */
export function peopleOn(opens: Open[], everOpen: Open[], list: Stop[], when = Date.now()): Person[] {
  const who = (o: Open) => o.visitor_id ?? o.id, by = new Map<string, Open[]>(), ended = new Set(everOpen.filter((o) => o.done_at).map(who)); for (const o of opens) if (o.started_at) by.set(who(o), [...(by.get(who(o)) ?? []), o])
  return [...by].map(([id, l]) => {
    const page = Math.max(...l.map((o) => o.page ?? 0)), best = Math.max(...l.map((o) => placeIn(list, o.step))), seen = Math.max(...l.map((o) => Date.parse(o.step_at ?? o.started_at!)))
    // An older visit can have gone further than the one with an exact question. Then only the section is known.
    const exact = best >= 0 && !l.some((o) => !o.step && (o.page ?? 0) > Math.max(...l.filter((y) => y.step).map((y) => y.page ?? 0))); return { page, done: ended.has(id), now: when - seen < STILL, step: exact ? best : -1 }
  })
}
export function stopsOf(people: Person[], { list, of }: { list: Stop[]; of: number }) {
  const gone = people.filter((p) => !p.done && !p.now), known = gone.filter((p) => p.step >= 0), pct = (x: number, y: number) => (y ? Math.round((x / y) * 1000) / 10 : 0), spot = (n: number) => { const s = list.find((x) => x.at >= n && !x.plain) ?? list.at(-1)!; return { at: s.at, label: s.label } }
  const places = known.map((p) => list[p.step]!.at).sort((a, b) => a - b), mid = places.length ? places[Math.floor((places.length - 1) / 2)]! : 0, avg = places.length ? places.reduce((x, y) => x + y, 0) / places.length : 0
  const rows = list.map((s, i) => { const n = known.filter((p) => p.step === i).length; return { key: s.key, label: s.label, at: s.plain ? null : s.at, n, pct: pct(n, known.length) } }).filter((r) => r.n).sort((a, b) => b.n - a.n)
  return { started: people.length, finished: people.filter((p) => p.done).length, now: people.filter((p) => !p.done && p.now).length, stopped: gone.length, known: known.length, of, average: places.length ? { ...spot(Math.round(avg)), value: Math.round(avg * 10) / 10, pct: pct(avg, of) } : null, half: places.length ? spot(mid) : null, rows }
}
