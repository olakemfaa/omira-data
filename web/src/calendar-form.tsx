// Adding or changing one event: what, when, which color, who sees it, and when phones are reminded.
import { useMemo, useState } from 'react'
import { Pencil, Plus } from 'lucide-react'
import { REPEATS, TIMES, repeatSay, sorted, span, timesSay, type Label } from '../../shared/calendar.ts'
import { dayNames, dayNumber, easternNow, firstDate, nextStart, ordinals, patterns, validDate, weekDay, type Pattern, type Schedule } from '../../shared/recurrence.ts'
import { api, many, useAct } from './lib.ts'
import { NewCategory } from './calendar-categories.tsx'
import { Avatar, Button, Confirm, Dialog, Field, Pick, SearchBox, Seg, Text } from './ui.tsx'

export type Person = { id: string; name: string; avatar: string | null; phone: boolean; admin: boolean }
export type Setup = { labels: Label[]; usual: number[]; offUsual: number[]; post: boolean; runs: boolean; me: { id: string; phone: boolean }; people: Person[] }
export const sayDay = (day: string, year = false) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' })
const LENGTHS = [15, 30, 45, 60, 90, 120, 180, 240, 480]
const long = (m: number) => (m < 60 ? `${m} minutes` : m % 60 ? `${(m / 60).toFixed(m % 30 ? 2 : 1)} hours` : span(m))
const clock = (t: string) => new Date(`2000-01-01T${t}:00Z`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })

/** When reminders go: tap the times you want. */
export function TimeChips({ value, onChange, options, say, label }: { value: number[]; onChange: (v: number[]) => void; options: number[]; say: (m: number) => string; label: string }) {
  const L = [...new Set([...options, ...value])].sort((a, b) => a - b)
  return <div className="chips" role="group" aria-label={label}>{L.map((m) => { const on = value.includes(m); return <button key={m} type="button" className="chip" aria-pressed={on} onClick={() => onChange(sorted(on ? value.filter((x) => x !== m) : [...value, m]))}>{say(m)}</button> })}</div>
}
export const beforeSay = (m: number) => (m ? `${span(m)} before` : 'When it starts')

function People({ people, value, me, onChange }: { people: Person[]; value: string[]; me: string; onChange: (v: string[]) => void }) {
  const [look, setLook] = useState(''), L = people.filter((p) => p.name.toLowerCase().includes(look.trim().toLowerCase())), every = L.length > 0 && L.every((p) => value.includes(p.id))
  return <div className="cal-people">
    <div className="row wrap">{people.length > 7 && <SearchBox value={look} onChange={setLook} label="Find a person" />}<Button size="small" onClick={() => onChange(every ? value.filter((id) => !L.some((p) => p.id === id)) : [...new Set([...value, ...L.map((p) => p.id)])])}>{every ? 'Clear' : 'Select all'}</Button><span className="soft">{many(value.length, 'person', 'people')} chosen</span></div>
    <div className="cal-who">{L.map((p) => { const on = value.includes(p.id); return <button key={p.id} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== p.id) : [...value, p.id])}><Avatar name={p.name} src={p.avatar} size="small" /><span>{p.name}{p.id === me && ' (you)'}</span></button> })}</div>
  </div>
}

function from(x: any, whole: boolean) {
  const start = whole ? x.origin : x.local
  return { series: whole, pattern: (whole ? x.pattern : 'Once') as Pattern, startDate: start.split('T')[0] as string, time: (whole && x.time ? x.time : start.split('T')[1]) as string, weekday: whole ? x.weekday : undefined, ordinal: whole ? x.ordinal || 0 : 0, monthDay: whole ? x.monthDay : undefined, until: whole ? x.until_day || '' : '' }
}
function fresh(day: string) {
  const t = easternNow(), today = t.slice(0, 10)
  if (day > today || Number(t.slice(11, 13)) >= 23) return { startDate: day > today ? day : nextStart('09:00', t), time: '09:00' }
  const half = Number(t.slice(11, 13)) * 60 + Number(t.slice(14, 16)), next = (Math.floor(half / 30) + 1) * 30
  return { startDate: today, time: `${String(Math.floor(next / 60)).padStart(2, '0')}:${String(next % 60).padStart(2, '0')}` }
}

/** Asks before anything comes off the calendar. A repeating event asks which: this one, or all of them. */
export function DeleteEvent({ x, onClose, onGone }: { x: any; onClose: () => void; onGone: () => void }) {
  const [busy, act] = useAct(), away = (series: boolean) => act(async () => { await api('POST', '/api/company-calendar/delete', { id: x.id, series }); onGone() }, 'Deleted')
  if (!x.series) return <Confirm title={`Delete "${x.title}"?`} text="It comes off the calendar. If it has not started yet, everybody who could see it is told." yes="Delete" risk onYes={async () => { await api('POST', '/api/company-calendar/delete', { id: x.id, series: false }); onGone() }} onClose={onClose} />
  return <Dialog title={`Delete "${x.title}"?`} text="This event repeats. Delete one day, or all of it at once? Everybody who could see it is told." onClose={onClose} foot={<Button onClick={onClose}>Cancel</Button>}><div className="stack tight"><Button kind="risk" wide busy={busy} onClick={() => away(false)}>Only {sayDay(x.local.slice(0, 10))}</Button><Button kind="risk" wide busy={busy} onClick={() => away(true)}>All the repeated events</Button></div></Dialog>
}

export function EventForm({ old, day, setup, onClose, onSaved, onColors }: { old?: any; day: string; setup: Setup; onClose: () => void; onSaved: (day?: string) => void; onColors: () => void }) {
  const [v, setV] = useState<any>(() => ({ title: old?.title ?? '', minutes: old?.minutes ?? 30, notes: old?.notes ?? '', label: old ? old.label : setup.labels[0]?.id ?? null, people: old?.people ?? null, remind: old?.remind ?? null, ...(old ? from(old, false) : { series: false, pattern: 'Once', ordinal: 0, until: '', ...fresh(day) }) }))
  const [busy, act] = useAct(), [gone, setGone] = useState(false), [newCat, setNewCat] = useState(false), [made, setMade] = useState<Label[]>([]), labels = [...setup.labels, ...made.filter((m) => !setup.labels.some((l) => l.id === m.id))], put = (o: any) => setV((x: any) => ({ ...x, ...o }))
  const rule = useMemo<Schedule>(() => ({ pattern: v.pattern, startDate: v.startDate, time: v.time, until: v.pattern === 'Once' ? '' : v.until, weekday: v.weekday ?? (validDate(v.startDate) ? weekDay(dayNumber(v.startDate)) : 1), ordinal: v.ordinal, monthDay: v.monthDay ?? (Number(v.startDate.slice(8)) || 1) }), [v])
  const next = rule.time && validDate(rule.startDate) && (!rule.until || validDate(rule.until)) ? firstDate(rule) : '', only = v.people as string[] | null, times: number[] = v.remind ?? setup.usual
  const wrong = !v.title.trim() ? 'Write a title.' : !v.startDate ? 'Choose the date.' : !v.time ? 'Choose the time.' : !next ? 'No date matches. Change the repeat or the end date.' : only && !only.length ? 'Choose who sees it.' : ''
  const names = only ? setup.people.filter((p) => only.includes(p.id)) : setup.people, silent = names.filter((p) => !p.phone)
  const save = () => act(async () => {
    const r = await api('POST', '/api/company-calendar', { id: old?.id, title: v.title, label: v.label, people: only, remind: v.remind, notes: v.notes, minutes: v.minutes, series: v.series, ...rule })
    onSaved(r.firstDay)
  }, old ? 'Saved' : 'Added to the calendar')
  if (gone) return <DeleteEvent x={old} onClose={() => setGone(false)} onGone={() => onSaved()} />
  return <Dialog title={old ? 'Change event' : 'Add event'} onClose={onClose} foot={<>{old && <Button kind="risk" onClick={() => setGone(true)}>Delete</Button>}<span className="grow soft" aria-live="polite">{wrong}</span><Button kind="main" busy={busy} disabled={!!wrong} onClick={save}>{old ? 'Save' : 'Add event'}</Button></>}>
    <div className="stack cal-form">
      <Text label="Title" value={v.title} maxLength={160} autoFocus={!old} onChange={(title) => put({ title })} placeholder="Sales meeting" />
      {old?.series && <Seg label="What to change" value={v.series ? 'all' : 'one'} options={[['one', 'Only this one'], ['all', 'Every one of them']]} onChange={(x) => put(from(old, x === 'all'))} />}
      <div className="grid3">
        <Text type="date" label={v.pattern === 'Once' ? 'Date' : 'First date'} value={v.startDate} onChange={(startDate) => put({ startDate, weekday: undefined, monthDay: undefined })} />
        <Text type="time" label="Time, Eastern" value={v.time} onChange={(time) => put({ time })} />
        <Field label="How long">{(id) => <Pick id={id} value={String(v.minutes)} options={[...new Set([...LENGTHS, v.minutes])].sort((a, b) => a - b).map((m) => [String(m), long(m)])} onChange={(m) => put({ minutes: Number(m) })} />}</Field>
      </div>
      {!old?.shortlist && <div className="grid2">
        <Field label="Repeats">{(id) => <Pick id={id} value={v.pattern} options={patterns.map((p) => [p, REPEATS[p]])} onChange={(pattern) => put({ pattern })} />}</Field>
        {v.pattern === 'Monthly' && <Field label="On">{(id) => <Pick id={id} value={String(v.ordinal)} options={[['0', `Day ${rule.monthDay} of the month`], ...ordinals.map((n, i): [string, string] => [String(i + 1), `${n} ${dayNames[rule.weekday]}`])]} onChange={(n) => put({ ordinal: Number(n) })} />}</Field>}
        {v.pattern !== 'Once' && <Text type="date" label="Last date (leave empty for no end)" min={v.startDate} value={v.until} onChange={(until) => put({ until })} />}
      </div>}
      <Field label="Category">{() => <div className="chips" role="group" aria-label="Category">
        {labels.map((l) => <button key={l.id} type="button" className="chip" aria-pressed={v.label === l.id} onClick={() => put({ label: l.id })}><i className="cal-dot" style={{ background: l.color }} />{l.name}</button>)}
        <button type="button" className="chip" aria-pressed={v.label === null} onClick={() => put({ label: null })}><i className="cal-dot none" />None</button>
        {setup.runs && <><button type="button" className="chip" aria-expanded={newCat} onClick={() => setNewCat(!newCat)}><Plus size={14} />New category</button><button type="button" className="chip" onClick={onColors}><Pencil size={14} />Edit categories</button></>}
      </div>}</Field>
      {newCat && <NewCategory setup={setup} onClose={() => setNewCat(false)} onAdded={(s, id) => { setMade(s.labels); put({ label: id }); setNewCat(false) }} />}
      <Field label="Who sees it">{() => <div className="stack tight"><Seg label="Who sees it" value={only ? 'some' : 'all'} options={[['all', 'Everyone'], ['some', 'Only people I choose']]} onChange={(x) => put({ people: x === 'all' ? null : old?.people ?? [] })} />
        {only && <><People people={setup.people} value={only} me={setup.me.id} onChange={(people) => put({ people })} /><p className="soft">Whoever posts it and the main admins can always see it.</p></>}</div>}</Field>
      <Field label="Phone reminders">{() => <div className="stack tight"><TimeChips label="Phone reminders" value={times} options={TIMES} say={beforeSay} onChange={(L) => put({ remind: L })} />
        <p className="soft">{timesSay(times)}.{v.remind && <> <button type="button" className="link" onClick={() => put({ remind: null })}>Back to the usual times</button></>}{silent.length > 0 && times.length > 0 && ` ${many(silent.length, 'person has', 'people have')} not turned on phone notifications yet and will see it inside the app only.`}</p></div>}</Field>
      <Text long label="Details or meeting link" value={v.notes} maxLength={4000} onChange={(notes) => put({ notes })} />
      {next && <p className="cal-sum"><b>{v.pattern === 'Once' ? sayDay(next, true) : repeatSay({ ...rule, day: next })}</b> at {clock(rule.time)} Eastern{v.pattern !== 'Once' && <>, from {sayDay(next, true)}{rule.until ? ` to ${sayDay(rule.until, true)}` : ''}. Days off are skipped.</>}</p>}
    </div>
  </Dialog>
}
