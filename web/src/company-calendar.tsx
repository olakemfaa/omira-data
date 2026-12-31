// The company calendar. Everybody opens it. Whoever may post adds events and chooses who sees each one.
import './calendar.css'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { BellRing, Cake, CalendarDays, CalendarOff, ChevronLeft, ChevronRight, PartyPopper, Pencil, Plus, Tags, Trash2, Users } from 'lucide-react'
import { BIRTHDAY_COLOR, HOLIDAY_COLOR, OFF_COLOR, PLAIN, repeatSay, timesSay } from '../../shared/calendar.ts'
import { dayNames, dayNumber, weekDay } from '../../shared/recurrence.ts'
import { sameClock, timeIn, zoneName, E } from '../../shared/zones.ts'
import { Bars } from './charts.tsx'
import { DeleteEvent, EventForm, sayDay, type Setup } from './calendar-form.tsx'
import { Categories } from './calendar-categories.tsx'
import { CalendarSetup, DaysOff } from './calendar-setup.tsx'
import { can, many, stale, useGet, useParams, zone } from './lib.ts'
import { A, Avatar, Button, Card, Empty, Figures, Head, Icon, Load, Seg } from './ui.tsx'

const date = (s: string) => new Date(s + 'T12:00:00Z'), iso = (d: Date) => d.toISOString().slice(0, 10)
const shift = (day: string, n: number) => { const d = date(day); d.setUTCDate(d.getUTCDate() + n); return iso(d) }
const at = (x: any) => timeIn(x.starts, E)
function hours(x: any) {
  const end = new Date(Date.parse(x.starts) + x.minutes * 60_000).toISOString(), mine = zone()
  return { eastern: `${at(x)} to ${timeIn(end, E)}`, theirs: sameClock(x.starts, E, mine) ? '' : `${timeIn(x.starts, mine)} ${zoneName(mine)}` }
}
const isEvent = (x: any) => x.category === 'event'
const paint = (color: string) => ({ '--k': color }) as CSSProperties
/** "New Year's Day · US & Nigeria" is a name and where it counts. */
const named = (x: any): [string, string] => { const [a, ...b] = x.category === 'holidays' || x.category === 'off' ? String(x.title).split(' · ') : [x.title]; return [a, b.join(', ')] }
const Mark = ({ x, size = 17 }: { x: any; size?: number }) => { const I = x.category === 'birthdays' ? Cake : x.category === 'off' ? CalendarOff : x.category === 'holidays' ? PartyPopper : null; return I ? <I size={size} aria-hidden /> : null }
/** How far away it is, in words. */
function away(x: any, today: string) {
  const n = dayNumber(x.local.slice(0, 10)) - dayNumber(today), ms = Date.parse(x.starts) - Date.now(), m = Math.round(ms / 60_000)
  if (isEvent(x) && ms <= 0) return 'Now'
  if (isEvent(x) && m < 60) return `In ${many(Math.max(1, m), 'minute')}`
  if (isEvent(x) && n === 0) return `In ${many(Math.round(m / 60), 'hour')}`
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`
}
/** The date as a small tile. */
const Tile = ({ day, now }: { day: string; now: boolean }) => { const d = date(day), say = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString('en-US', { ...o, timeZone: 'UTC' }); return <h3 className={`cal-tile${now ? ' now' : ''}`} aria-label={sayDay(day) + (now ? ' (today)' : '')}><small>{say({ weekday: 'short' })}</small><b>{d.getUTCDate()}</b><small>{now ? 'Today' : say({ month: 'short' })}</small></h3> }

/** The top of the page: the month, washed in the colors of what is in it, and the next things to happen. */
function Hero({ rows, month, next, today, open, children }: { rows: any[]; month: string; next: any[]; today: string; open: (day: string) => void; children: ReactNode }) {
  const tally = new Map<string, number>(); for (const x of rows) tally.set(x.color, (tally.get(x.color) ?? 0) + 1)
  const L = [...tally].sort((a, b) => b[1] - a[1]).map(([c]) => c), wash = Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`--w${i}`, L.length ? L[i % L.length] : 'var(--brand)'])) as CSSProperties
  const [name, year] = month.split(' '), n = (c: string) => rows.filter((x) => x.category === c).length, off = new Set(rows.filter((x) => x.category === 'off').map((x) => x.local.slice(0, 10))).size
  const facts = [[n('event'), 'event', 'events'], [n('birthdays'), 'birthday', 'birthdays'], [off, 'day off', 'days off'], [n('holidays'), 'holiday', 'holidays']].filter(([k]) => k) as [number, string, string][]
  return <section className="cal-hero" style={wash}>
    <div className="cal-title"><h2>{name} <span>{year}</span></h2><p>{facts.length ? facts.map(([k, a, b]) => <span key={a}><b>{k}</b> {k === 1 ? a : b}</span>) : 'Nothing planned yet'}</p><div className="cal-bar">{children}</div></div>
    {next.length > 0 && <div className="cal-next"><h3>Coming up</h3><ul>{next.map((x) => <li key={x.id}><button type="button" style={paint(x.color)} onClick={() => open(x.local.slice(0, 10))}>{x.category === 'birthdays' ? <Avatar name={x.title.replace(/’s birthday$/, '')} src={x.photo} /> : <i>{isEvent(x) ? <CalendarDays size={18} aria-hidden /> : <Mark x={x} size={18} />}</i>}<span><b>{named(x)[0]}</b><small>{sayDay(x.local.slice(0, 10))}{isEvent(x) && `, ${at(x)}`}</small></span><em>{away(x, today)}</em></button></li>)}</ul></div>}
  </section>
}
/** A web address inside the details opens with one tap. */
const Words = ({ text }: { text: string }) => <p className="pre">{text.split(/(https?:\/\/[^\s]+)/).map((t, i) => (i % 2 ? <a key={i} href={t} target="_blank" rel="noreferrer">{t}</a> : t))}</p>

function Row({ x, setup, onEdit, onDelete }: { x: any; setup: Setup; onEdit: () => void; onDelete: () => void }) {
  const l = setup.labels.find((y) => y.id === x.label), h = isEvent(x) ? hours(x) : null, [title, where] = named(x)
  return <article className={`cal-row ${x.category}`} style={paint(x.color)}>
    <div className="cal-when">{h ? <><b>{h.eastern}</b>{h.theirs && <small>{h.theirs}</small>}</> : <b>{x.category === 'off' ? 'No work' : 'All day'}</b>}</div>
    <div className="grow"><strong>{x.category === 'birthdays' ? <Avatar size="small" name={x.title.replace(/’s birthday$/, '')} src={x.photo} /> : <Mark x={x} />}{title}</strong>
      {where && <div className="cal-facts"><span>{where}</span></div>}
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
  const open = can('calendar'), s = useGet<Setup>(open ? '/api/company-calendar/setup' : null), d = useGet<any[]>(open ? '/api/company-calendar?day=' + start : null, 45), soon = useGet<any[]>(open ? '/api/company-calendar?day=' + today : null, 60)
  const go = (to: string) => put({ day: to === today ? null : to }), move = (n: number) => { const m = date(first); m.setUTCMonth(m.getUTCMonth() + n); const to = iso(m); go(to.slice(0, 7) === today.slice(0, 7) ? today : to) }
  if (!open) return <Empty icon={CalendarDays} title="The calendar is turned off for you" text="Ask an admin to turn it on." />
  return <div className="stack">
    <Head title="Company calendar" text="Times are Eastern. Your own time shows next to them.">
      <Button icon={CalendarOff} onClick={() => setOff(true)}>Days off</Button>
      {s.data?.runs && <><Button icon={Tags} onClick={() => setCats(true)}>Categories</Button><Button icon={BellRing} onClick={() => setColors(true)}>Reminders</Button></>}
      {s.data?.post && <Button kind="main" icon={Plus} onClick={() => setForm({})}>Add event</Button>}
    </Head>
    <Load of={s}>{(setup) => <Load of={d}>{(data) => {
      const keyOf = (x: any) => (isEvent(x) ? x.label ?? 'none' : x.category), here = data.filter((x) => x.local.startsWith(first.slice(0, 7))), kinds: [string, string, string][] = [...setup.labels.map((l): [string, string, string] => [l.id, l.name, l.color]), ...(data.some((x) => isEvent(x) && !x.label) ? [['none', 'No category', PLAIN] as [string, string, string]] : []), ['off', 'Days off', OFF_COLOR], ['birthdays', 'Birthdays', BIRTHDAY_COLOR], ['holidays', 'Holidays', HOLIDAY_COLOR]]
      const rows = kinds.some(([k]) => k === only) ? data.filter((x) => keyOf(x) === only) : data, shown = rows.filter((x) => x.local.startsWith(mode === 'month' ? day : first.slice(0, 7))), days = [...new Set(shown.map((x) => x.local.slice(0, 10)))], line = (x: any) => <Row key={x.id} x={x} setup={setup} onEdit={() => setForm({ old: x })} onDelete={() => setGone(x)} />
      const next = (soon.data ?? []).filter((x) => (isEvent(x) ? Date.parse(x.starts) + x.minutes * 60_000 > Date.now() : x.local.slice(0, 10) >= today)).sort((a, b) => a.local.slice(0, 10).localeCompare(b.local.slice(0, 10)) || Number(isEvent(a)) - Number(isEvent(b)) || a.starts.localeCompare(b.starts)).slice(0, 3)
      return <>
        <Hero rows={here} month={month} next={next} today={today} open={go}><div className="row"><Icon icon={ChevronLeft} label="Previous month" onClick={() => move(-1)} /><Button size="small" onClick={() => go(today)}>Today</Button><Icon icon={ChevronRight} label="Next month" onClick={() => move(1)} /></div><Seg label="View" value={mode} onChange={(v) => put({ view: v === 'list' ? 'list' : null })} options={[['month', 'Month'], ['list', 'List']]} /></Hero>
        <div className="chips cal-key" role="group" aria-label="Show only one category">{kinds.map(([k, name, color]) => <button key={k} type="button" className="chip" aria-pressed={only === k} onClick={() => setOnly(only === k ? '' : k)}><i className="cal-dot" style={{ background: color }} />{name}</button>)}</div>
        {mode === 'month' ? <div className="cal-split"><div className="cal-month">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((x) => <small key={x}>{x}</small>)}{Array.from({ length: 42 }, (_, i) => {
          const on = shift(start, i), L = rows.filter((x) => x.local.startsWith(on)), shut = L.some((x) => x.category === 'off')
          return <button key={on} type="button" aria-pressed={day === on} aria-label={`${sayDay(on)}${shut ? ', no work' : ''}, ${many(L.length, 'entry', 'entries')}`} style={L.length ? paint(L[0].color) : undefined} className={[on === today && 'today', on < today && 'past', on.slice(0, 7) !== first.slice(0, 7) && 'out', shut && 'shut', L.length > 0 && 'has', L.length === 1 && 'one', (i % 7 === 0 || i % 7 === 6) && 'rest'].filter(Boolean).join(' ')} onClick={() => go(on)}>
            <b>{Number(on.slice(-2))}</b>
            {L.slice(0, 3).map((x) => <span key={x.id} style={paint(x.color)}><Mark x={x} size={12} />{isEvent(x) && <em>{at(x)}</em>}{named(x)[0]}</span>)}
            {L.length > 3 && <small>{L.length - 3} more</small>}
          </button>
        })}</div>
          <section className="card cal-side"><header><Tile day={day} now={day === today} /><p>{shown.length ? many(shown.length, 'entry', 'entries') : 'Nothing on this day'}</p>{setup.post && <Button size="small" icon={Plus} onClick={() => setForm({})}>Add</Button>}</header>{shown.length > 0 && <div className="cal-list">{shown.map(line)}</div>}</section></div>
          : days.length ? <div className="cal-days">{days.map((k) => <section key={k} className={`cal-day${k < today ? ' past' : ''}`}><Tile day={k} now={k === today} /><div className="cal-list">{shown.filter((x) => x.local.startsWith(k)).map(line)}</div></section>)}</div> : <Card><Empty icon={CalendarDays} title="Nothing this month" /></Card>}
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
