// The company calendar. Everybody opens it. Whoever may post adds events and chooses who sees each one.
import './calendar.css'
import { useState } from 'react'
import { BellRing, Cake, CalendarDays, CalendarOff, ChevronLeft, ChevronRight, PartyPopper, Pencil, Plus, Tags, Trash2, Users } from 'lucide-react'
import { BIRTHDAY_COLOR, HOLIDAY_COLOR, OFF_COLOR, PLAIN, repeatSay, timesSay } from '../../shared/calendar.ts'
import { dayNames, dayNumber, weekDay } from '../../shared/recurrence.ts'
import { sameClock, timeIn, zoneName, E } from '../../shared/zones.ts'
import { Bars } from './charts.tsx'
import { DeleteEvent, EventForm, sayDay, type Setup } from './calendar-form.tsx'
import { Categories } from './calendar-categories.tsx'
import { CalendarSetup, DaysOff } from './calendar-setup.tsx'
import { can, many, stale, useGet, useParams, zone } from './lib.ts'
import { A, Button, Card, Empty, Figures, Head, Icon, Load, Seg } from './ui.tsx'

const date = (s: string) => new Date(s + 'T12:00:00Z'), iso = (d: Date) => d.toISOString().slice(0, 10)
const shift = (day: string, n: number) => { const d = date(day); d.setUTCDate(d.getUTCDate() + n); return iso(d) }
const at = (x: any) => timeIn(x.starts, E)
function hours(x: any) {
  const end = new Date(Date.parse(x.starts) + x.minutes * 60_000).toISOString(), mine = zone()
  return { eastern: `${at(x)} to ${timeIn(end, E)}`, theirs: sameClock(x.starts, E, mine) ? '' : `${timeIn(x.starts, mine)} ${zoneName(mine)}` }
}
const isEvent = (x: any) => x.category === 'event'
/** A web address inside the details opens with one tap. */
const Words = ({ text }: { text: string }) => <p className="pre">{text.split(/(https?:\/\/[^\s]+)/).map((t, i) => (i % 2 ? <a key={i} href={t} target="_blank" rel="noreferrer">{t}</a> : t))}</p>

function Row({ x, setup, onEdit, onDelete }: { x: any; setup: Setup; onEdit: () => void; onDelete: () => void }) {
  const l = setup.labels.find((y) => y.id === x.label), h = isEvent(x) ? hours(x) : null, I = x.category === 'birthdays' ? Cake : x.category === 'off' ? CalendarOff : x.category === 'holidays' ? PartyPopper : null
  return <article className={`cal-row ${x.category}`} style={{ borderColor: x.color }}>
    <div className="cal-when">{h ? <><b>{h.eastern}</b>{h.theirs && <small>{h.theirs}</small>}</> : <b>{x.category === 'off' ? 'No work' : 'All day'}</b>}</div>
    <div className="grow"><strong>{I && <I size={17} aria-hidden />}{x.title}</strong>
      {h && <div className="cal-facts">{l && <span><i className="cal-dot" style={{ background: l.color }} />{l.name}</span>}{x.pattern && x.pattern !== 'Once' && <span>{repeatSay({ ...x, day: (x.origin ?? x.local).slice(0, 10) })}</span>}{!x.source && <span><Users size={14} aria-hidden />{x.only === null ? 'Everyone' : x.people ? setup.people.filter((p) => x.people.includes(p.id)).map((p) => p.name.split(' ')[0]).join(', ') || many(x.only, 'person', 'people') : 'Only some people'}</span>}{!x.source && <span><BellRing size={14} aria-hidden />{timesSay(x.remind ?? setup.usual)}</span>}{x.by && <span>By {x.by}</span>}</div>}
      {x.notes && <Words text={x.notes} />}
    </div>
    {x.source ? <A className="btn small" to={`/r/${x.source}/${x.id}`}>Open</A> : x.edit && <div className="row cal-acts"><Button size="small" icon={Pencil} onClick={onEdit}>Change</Button><Button size="small" kind="risk" icon={Trash2} onClick={onDelete}>Delete</Button></div>}
  </article>
}

/** The month in numbers. */
function Numbers({ rows, setup, month }: { rows: any[]; setup: Setup; month: string }) {
  const L = rows.filter(isEvent), closed = new Set(rows.filter((x) => x.category === 'off').map((x) => x.local.slice(0, 10))), count = (f: (x: any) => string) => { const m = new Map<string, number>(); for (const x of L) m.set(f(x), (m.get(f(x)) ?? 0) + 1); return m }
  const by = count((x) => setup.labels.find((l) => l.id === x.label)?.name ?? 'No category'), days = count((x) => dayNames[weekDay(dayNumber(x.local.slice(0, 10)))]!)
  return <details className="cal-numbers"><summary>{month} in numbers</summary><div className="stack">
    <Figures items={[{ label: 'Events', value: String(L.length) }, { label: 'Hours planned', value: (L.reduce((n, x) => n + x.minutes, 0) / 60).toFixed(1).replace(/\.0$/, '') }, { label: 'Days off', value: String(closed.size) }, { label: 'Birthdays', value: String(rows.filter((x) => x.category === 'birthdays').length) }] as any} />
    {L.length > 0 && <div className="cols"><div className="s6"><Card title="By color"><Bars rows={[...by].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ k, n }))} /></Card></div><div className="s6"><Card title="By weekday"><Bars pct={false} rows={dayNames.filter((d) => days.has(d)).map((k) => ({ k, n: days.get(k)! }))} /></Card></div></div>}
  </div></details>
}

export function Calendar() {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: E }), [q, put] = useParams(), day = /^\d{4}-\d\d-\d\d$/.test(q.day ?? '') ? q.day! : today, mode = q.view === 'list' ? 'list' : 'month'
  const [only, setOnly] = useState(''), [form, setForm] = useState<{ old?: any } | null>(null), [gone, setGone] = useState<any>(null), [colors, setColors] = useState(q.reminders === '1'), [cats, setCats] = useState(false), [off, setOff] = useState(false)
  const first = day.slice(0, 7) + '-01', start = shift(first, -date(first).getUTCDay()), month = date(first).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  const open = can('calendar'), s = useGet<Setup>(open ? '/api/company-calendar/setup' : null), d = useGet<any[]>(open ? '/api/company-calendar?day=' + start : null, 45)
  const go = (to: string) => put({ day: to === today ? null : to }), move = (n: number) => { const m = date(first); m.setUTCMonth(m.getUTCMonth() + n); const to = iso(m); go(to.slice(0, 7) === today.slice(0, 7) ? today : to) }
  if (!open) return <Empty icon={CalendarDays} title="The calendar is turned off for you" text="Ask an admin to turn it on." />
  return <div className="stack">
    <Head title="Company calendar" text="Times are Eastern. Your own time shows next to them.">
      <Button icon={CalendarOff} onClick={() => setOff(true)}>Days off</Button>
      {s.data?.runs && <><Button icon={Tags} onClick={() => setCats(true)}>Categories</Button><Button icon={BellRing} onClick={() => setColors(true)}>Reminders</Button></>}
      {s.data?.post && <Button kind="main" icon={Plus} onClick={() => setForm({})}>Add event</Button>}
    </Head>
    <div className="cal-bar"><div className="row"><Icon icon={ChevronLeft} label="Previous month" onClick={() => move(-1)} /><h2>{month}</h2><Icon icon={ChevronRight} label="Next month" onClick={() => move(1)} /></div><Button size="small" onClick={() => go(today)}>Today</Button><Seg label="View" value={mode} onChange={(v) => put({ view: v === 'list' ? 'list' : null })} options={[['month', 'Month'], ['list', 'List']]} /></div>
    <Load of={s}>{(setup) => <Load of={d}>{(data) => {
      const keyOf = (x: any) => (isEvent(x) ? x.label ?? 'none' : x.category), here = data.filter((x) => x.local.startsWith(first.slice(0, 7))), kinds: [string, string, string][] = [...setup.labels.map((l): [string, string, string] => [l.id, l.name, l.color]), ...(data.some((x) => isEvent(x) && !x.label) ? [['none', 'No category', PLAIN] as [string, string, string]] : []), ['off', 'Days off', OFF_COLOR], ['birthdays', 'Birthdays', BIRTHDAY_COLOR], ['holidays', 'Holidays', HOLIDAY_COLOR]]
      const rows = kinds.some(([k]) => k === only) ? data.filter((x) => keyOf(x) === only) : data, shown = rows.filter((x) => x.local.startsWith(mode === 'month' ? day : first.slice(0, 7))), days = [...new Set(shown.map((x) => x.local.slice(0, 10)))], line = (x: any) => <Row key={x.id} x={x} setup={setup} onEdit={() => setForm({ old: x })} onDelete={() => setGone(x)} />
      return <>
        <div className="chips cal-key" role="group" aria-label="Show only one category">{kinds.map(([k, name, color]) => <button key={k} type="button" className="chip" aria-pressed={only === k} onClick={() => setOnly(only === k ? '' : k)}><i className="cal-dot" style={{ background: color }} />{name}</button>)}</div>
        {mode === 'month' && <div className="cal-month">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((x) => <small key={x}>{x}</small>)}{Array.from({ length: 42 }, (_, i) => {
          const on = shift(start, i), L = rows.filter((x) => x.local.startsWith(on)), shut = L.some((x) => x.category === 'off')
          return <button key={on} type="button" aria-pressed={day === on} aria-label={`${sayDay(on)}${shut ? ', no work' : ''}, ${many(L.length, 'entry', 'entries')}`} className={[on === today && 'today', on.slice(0, 7) !== first.slice(0, 7) && 'out', shut && 'shut'].filter(Boolean).join(' ')} onClick={() => go(on)}>
            <b>{Number(on.slice(-2))}</b>
            {L.slice(0, 3).map((x) => <span key={x.id} style={{ '--k': x.color } as any}>{x.category === 'birthdays' && <Cake size={12} aria-hidden />}{isEvent(x) && <em>{at(x)}</em>}{x.title}</span>)}
            {L.length > 3 && <small>{L.length - 3} more</small>}
          </button>
        })}</div>}
        {mode === 'month' ? <Card title={sayDay(day)} acts={setup.post && <Button size="small" icon={Plus} onClick={() => setForm({})}>Add</Button>}>{shown.length ? <div className="cal-list">{shown.map(line)}</div> : <p className="soft">Nothing on this day.</p>}</Card>
          : <Card title={month}>{days.length ? days.map((k) => <section key={k} className="cal-day"><h3 className={k === today ? 'now' : ''}>{sayDay(k)}{k === today && ' (today)'}</h3><div className="cal-list">{shown.filter((x) => x.local.startsWith(k)).map(line)}</div></section>) : <p className="soft">Nothing this month.</p>}</Card>}
        {(setup.post || setup.runs) && <Numbers rows={here} setup={setup} month={month} />}
        {form && <EventForm old={form.old} day={day} setup={setup} onClose={() => setForm(null)} onColors={() => setCats(true)} onSaved={(to) => { setForm(null); if (to) go(to); void d.reload() }} />}
        {gone && <DeleteEvent x={gone} onClose={() => setGone(null)} onGone={() => { setGone(null); void d.reload() }} />}
        {cats && <Categories setup={setup} onClose={() => { setCats(false); void s.reload(); void d.reload() }} />}
        {colors && <CalendarSetup setup={setup} onClose={() => setColors(false)} onSaved={() => { setColors(false); stale('/api/company-calendar'); void s.reload(); void d.reload() }} />}
        {off && <DaysOff year={Number(day.slice(0, 4))} onClose={() => { setOff(false); void d.reload() }} />}
      </>
    }}</Load>}</Load>
  </div>
}
