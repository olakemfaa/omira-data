import { useState } from 'react'
import { A, Button, Dialog, Head, Load, Seg, Text } from './ui.tsx'
import { api, can, useAct, useGet } from './lib.ts'
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
const categories = ['general', 'meetings', 'interviews', 'holidays', 'birthdays'] as const
const names = { general: 'Company', meetings: 'Team meetings', interviews: 'Interviews', holidays: 'Holidays', birthdays: 'Birthdays' }
const iso = (d: Date) => d.toISOString().slice(0, 10)
const date = (s: string) => new Date(s + 'T12:00:00Z')
function shift(day: string, n: number) {
  const d = date(day)
  d.setUTCDate(d.getUTCDate() + n)
  return iso(d)
}
const human = (day: string) => date(day).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
function repeatLabel(pattern: string, start: string) {
  if (pattern === 'Weekdays') return 'Repeats on weekdays (Monday–Friday)'
  if (!start || (pattern !== 'Weekly' && pattern !== 'Biweekly')) return pattern
  // Use the calendar's Eastern date, independent of the viewer's time zone.
  const weekday = date(start.slice(0, 10)).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })
  return pattern === 'Weekly' ? 'Every ' + weekday : 'Every other ' + weekday
}
function clock(x: any) {
  const d = new Date(x.local + ':00Z')
  const fmt = () => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })
  const start = fmt()
  d.setUTCMinutes(d.getUTCMinutes() + x.minutes)
  return start + ' – ' + fmt()
}
const colors = ['#279981', '#4985d1', '#9562dc', '#cc5e32', '#cb3f69', '#a08539']
export function Calendar() {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/New_York' })
  const [day, select] = useState(today),
    [mode, view] = useState('Month'),
    [filter, show] = useState(''),
    [v, edit] = useState<any>(),
    [busy, act] = useAct()
  const first = day.slice(0, 7) + '-01',
    start = shift(first, -date(first).getUTCDay())
  const options = categories.filter((k) => can(`cal_${k}`)),
    writes = options.filter((k) => k !== 'holidays' && k !== 'birthdays' && can(`cal_${k}`, 3))
  const d = useGet<any[]>(options.length ? '/api/company-calendar?day=' + start : null, 45)
  function move(n: number) {
    const m = date(first)
    m.setUTCMonth(m.getUTCMonth() + n)
    select(iso(m))
  }
  const change = (o: any) => edit({ ...v, ...o })
  const begin = (x?: any) =>
    edit({
      id: x?.id,
      category: x?.category || writes.find((k) => k === filter) || writes[0],
      start: x?.local || day + 'T09:00',
      title: x?.title || '',
      minutes: x?.minutes || 30,
      notes: x?.notes || '',
      color: x?.color || colors[0],
      pattern: 'Once',
      until: x?.until_day || shift(day, 90),
      series: false,
      old: x
    })
  const save = (remove = false) =>
    act(async () => {
      const { old, ...data } = v
      if (remove && !confirm(data.series ? 'Delete this entire series?' : 'Delete this event?')) return
      const result = await api('POST', '/api/company-calendar' + (remove ? '/delete' : ''), data)
      edit(null)
      select(result.firstDay ?? data.start.slice(0, 10))
      d.reload()
    })
  if (!options.length) return <p>Ask an admin for calendar access.</p>
  return (
    <div className="stack">
      <Head title="Company calendar" text="Team meetings, interviews and company events · Eastern time">
        {writes.length > 0 && (
          <Button kind="main" icon={Plus} onClick={() => begin()}>
            Add event
          </Button>
        )}
      </Head>
      <div className="desk-line">
        <Button aria-label="Previous month" icon={ChevronLeft} onClick={() => move(-1)} />
        <h2>{date(first).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</h2>
        <Button aria-label="Next month" icon={ChevronRight} onClick={() => move(1)} />
        <Button onClick={() => select(today)}>Today</Button>
        <Seg
          label="View"
          value={mode}
          onChange={view}
          options={[
            ['Month', 'Month'],
            ['Agenda', 'Agenda']
          ]}
        />
      </div>
      <div className="row wrap">
        {options.map((k) => (
          <button key={k} className="chip" aria-pressed={filter === k} onClick={() => show(filter === k ? '' : k)}>
            {names[k]}
          </button>
        ))}
      </div>
      <Load of={d}>
        {(data) => {
          const rows = data.filter((x) => !filter || x.category === filter)
          const shown = rows.filter((x) => x.local.startsWith(mode === 'Month' ? day : first.slice(0, 7)))
          return (
            <>
              {mode === 'Month' && (
                <div className="desk-month">
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((x) => (
                    <small key={x}>{x}</small>
                  ))}
                  {Array.from({ length: 42 }, (_, i) => {
                    const s = shift(start, i),
                      events = rows.filter((x) => x.local.startsWith(s))
                    return (
                      <button
                        type="button"
                        key={s}
                        aria-pressed={day === s}
                        aria-label={human(s) + ', ' + events.length + ' events'}
                        className={s === today ? 'today' : s.slice(0, 7) !== first.slice(0, 7) ? 'soft' : ''}
                        onClick={() => select(s)}
                      >
                        <b>{Number(s.slice(-2))}</b>
                        {events.slice(0, 2).map((x) => (
                          <span key={x.id} style={{ borderColor: x.color }}>
                            {!x.allDay && x.local.slice(11)} {x.title}
                          </span>
                        ))}
                        {events.length > 2 && <small>+{events.length - 2}</small>}
                      </button>
                    )
                  })}
                </div>
              )}
              <section className="card stack">
                <h2>
                  <CalendarDays size={18} /> {mode === 'Month' ? human(day) : 'Monthly agenda'}
                </h2>
                {!shown.length && <p className="soft">No events to show.</p>}
                {shown.map((x) => (
                  <div className="desk-event" key={x.id} style={{ borderColor: x.color }}>
                    <div className="desk-line">
                      <strong>{x.title}</strong>
                      <span>
                        {human(x.local.slice(0, 10))} · {x.allDay ? 'All day' : clock(x)}
                      </span>
                      <small>
                        {names[x.category as keyof typeof names]} {x.series ? ' · ' + repeatLabel(x.pattern, x.local) : ''}
                      </small>
                      {x.source ? (
                        <A className="link" to={'/r/' + x.source + '/' + x.id}>
                          Open record
                        </A>
                      ) : (
                        writes.some((k) => k === x.category) && (
                          <Button size="small" onClick={() => begin(x)}>
                            Edit
                          </Button>
                        )
                      )}
                    </div>
                    {x.notes && <p className="pre">{x.notes}</p>}
                  </div>
                ))}
              </section>
            </>
          )
        }}
      </Load>
      {v && (
        <Dialog
          title={v.id ? 'Edit calendar event' : 'Add event'}
          onClose={() => edit(null)}
          foot={
            <>
              {v.id && (
                <Button kind="risk" busy={busy} onClick={() => save(true)}>
                  Delete
                </Button>
              )}
              <Button kind="main" disabled={!v.title.trim()} busy={busy} onClick={() => save()}>
                Save event
              </Button>
            </>
          }
        >
          <div className="stack">
            <Text label="Title" value={v.title} onChange={(title) => change({ title })} />
            <label>
              Event type and visibility
              <select className="in" value={v.category} onChange={(e) => change({ category: e.target.value })}>
                {writes.map((k) => (
                  <option key={k} value={k}>
                    {names[k]}
                  </option>
                ))}
              </select>
            </label>
            {v.old?.series && (
              <label>
                <input
                  type="checkbox"
                  checked={v.series}
                  onChange={(e) =>
                    change({
                      series: e.target.checked,
                      pattern: e.target.checked ? v.old.pattern : 'Once',
                      start: e.target.checked ? v.old.origin : v.old.local
                    })
                  }
                />{' '}
                Edit all occurrences from the original start date
              </label>
            )}
            <div className="grid2">
              <Text type="datetime-local" label="Starts · Eastern" value={v.start} onChange={(start) => change({ start })} />
              <Text label="Minutes" type="number" min={1} max={1440} value={String(v.minutes)} onChange={(m) => change({ minutes: +m })} />
            </div>
            <div className="row wrap">
              {colors.map((c) => (
                <button
                  aria-label={'Color ' + c}
                  key={c}
                  className="chip"
                  style={{ background: c, color: 'white', minWidth: 36 }}
                  onClick={() => change({ color: c })}
                >
                  {v.color === c ? '✓' : ' '}
                </button>
              ))}
            </div>
            {!v.old?.shortlist && (
              <label>
                Repeat
                <select className="in" value={v.pattern} onChange={(e) => change({ pattern: e.target.value })}>
                  {['Once', 'Daily', 'Weekdays', 'Weekly', 'Biweekly', 'Monthly'].map((p) => (
                    <option key={p} value={p}>
                      {repeatLabel(p, v.start)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {v.pattern === 'Weekdays' && v.start && [0, 6].includes(date(v.start.slice(0, 10)).getUTCDay()) && (
              <small className="soft">This series starts on the following Monday.</small>
            )}
            {v.pattern !== 'Once' && (
              <Text type="date" label="Repeat through · up to one year" value={v.until} onChange={(until) => change({ until })} />
            )}
            <Text long label="Details or meeting link" value={v.notes} onChange={(notes) => change({ notes })} />
          </div>
        </Dialog>
      )}
    </div>
  )
}
