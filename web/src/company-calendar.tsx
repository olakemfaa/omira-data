import { useState } from 'react'
import {
  dayNames,
  dayNumber,
  easternNow,
  firstDate,
  nextStart,
  ordinals,
  patterns,
  validDate,
  weekDay,
  type Pattern,
  type Schedule
} from '../../shared/recurrence.ts'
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
const choices: Record<Pattern, string> = {
  Once: 'Does not repeat',
  Daily: 'Daily',
  Weekly: 'Weekly',
  Biweekly: 'Bi-weekly',
  Monthly: 'Monthly',
  Weekdays: 'Weekdays (Mon - Fri)'
}
const frequencyOptions = patterns.map((p) => (
  <option key={p} value={p}>
    {choices[p]}
  </option>
))
const dayOptions = dayNames.map((name, i) => (
  <option key={name} value={i}>
    {name}
  </option>
))
function repeatLabel(x: any) {
  const day = dayNames[x.weekday ?? weekDay(dayNumber(x.local.slice(0, 10)))]
  if (x.pattern === 'Weekly') return 'Every ' + day
  if (x.pattern === 'Biweekly') return 'Every other ' + day
  if (x.pattern === 'Monthly') {
    if (x.ordinal) return 'Every ' + ordinals[x.ordinal - 1].toLowerCase() + ' ' + day + ' of the month'
    return 'Monthly on day ' + (x.monthDay ?? Number(x.origin.slice(8, 10)))
  }
  return choices[x.pattern as Pattern]
}
function scheduleFields(x: any, series: boolean) {
  const start = series ? x.origin : x.local
  return {
    series,
    pattern: series ? x.pattern : 'Once',
    startDate: start.split('T')[0],
    time: series && x.time ? x.time : start.split('T')[1],
    weekday: series ? x.weekday : undefined,
    ordinal: series ? x.ordinal || 0 : 0,
    monthDay: series ? x.monthDay : undefined,
    until: series ? x.until_day || '' : '',
    indefinite: !series || !x.until_day
  }
}
function preview(v: any): Schedule {
  const startDate = v.startDate || nextStart(v.time, easternNow())
  return {
    pattern: v.pattern,
    startDate,
    time: v.time,
    until: v.pattern === 'Once' || v.indefinite ? '' : v.until,
    weekday: v.weekday ?? weekDay(dayNumber(startDate)),
    ordinal: v.ordinal,
    monthDay: v.monthDay ?? Number(startDate.slice(8))
  }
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
    [frequency, setFrequency] = useState(''),
    [onDay, setOnDay] = useState(''),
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
      ...scheduleFields(x || { local: day + 'T09:00' }, false),
      ...(!x && day === today ? { startDate: '' } : {}),
      title: x?.title || '',
      minutes: x?.minutes || 30,
      notes: x?.notes || '',
      color: x?.color || colors[0],
      old: x
    })
  const rule = v && preview(v)
  const next = rule && rule.time && validDate(rule.startDate) && (v.indefinite || v.pattern === 'Once' || v.until) ? firstDate(rule) : ''
  const save = (remove = false) =>
    act(async () => {
      const { old, indefinite, ...data } = v
      if (remove && !confirm(data.series ? 'Delete this entire series?' : 'Delete this event?')) return
      const result = await api(
        'POST',
        '/api/company-calendar' + (remove ? '/delete' : ''),
        remove
          ? { id: data.id, series: data.series }
          : {
              ...data,
              ...rule,
              startDate: data.startDate
            }
      )
      edit(null)
      if (result.firstDay) {
        select(result.firstDay)
        if (frequency && frequency !== data.pattern) setFrequency('')
        if (onDay && Number(onDay) !== weekDay(dayNumber(result.firstDay))) setOnDay('')
        if (filter && filter !== data.category) show('')
      }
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
        <select
          aria-label="Filter by repeat"
          className="in"
          style={{ width: 'auto' }}
          value={frequency}
          onChange={(e) => setFrequency(e.target.value)}
        >
          <option value="">All schedules</option>
          {frequencyOptions}
        </select>
        <select aria-label="Filter by day" className="in" style={{ width: 'auto' }} value={onDay} onChange={(e) => setOnDay(e.target.value)}>
          <option value="">All days</option>
          {dayOptions}
        </select>
      </div>
      <Load of={d}>
        {(data) => {
          const rows = data.filter(
            (x) =>
              (!filter || x.category === filter) &&
              (!frequency || (x.pattern || 'Once') === frequency) &&
              (!onDay || weekDay(dayNumber(x.local.slice(0, 10))) === Number(onDay))
          )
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
                        {names[x.category as keyof typeof names]} {x.series ? ' · ' + repeatLabel(x) + (!x.until_day ? ' · No end date' : '') : ''}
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
              <Button kind="main" disabled={!v.title.trim() || !next || v.minutes < 1 || v.minutes > 1440} busy={busy} onClick={() => save()}>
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
                <input type="checkbox" checked={v.series} onChange={(e) => change(scheduleFields(v.old, e.target.checked))} /> Edit all occurrences
                from the original start date
              </label>
            )}
            <div className="grid2">
              <Text type="time" label="Time · Eastern" value={v.time} onChange={(time) => change({ time })} />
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
              <div className="grid2">
                <label>
                  Repeats
                  <select className="in" value={v.pattern} onChange={(e) => change({ pattern: e.target.value })}>
                    {frequencyOptions}
                  </select>
                </label>
                {v.pattern === 'Monthly' && (
                  <label>
                    On
                    <select className="in" value={v.ordinal} onChange={(e) => change({ ordinal: Number(e.target.value) })}>
                      <option value={0}>Day of the month</option>
                      {ordinals.map((name, i) => (
                        <option key={name} value={i + 1}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {(v.pattern === 'Weekly' || v.pattern === 'Biweekly' || (v.pattern === 'Monthly' && v.ordinal > 0)) && (
                  <label>
                    Day of the week
                    <select className="in" value={rule.weekday} onChange={(e) => change({ weekday: Number(e.target.value) })}>
                      {dayOptions}
                    </select>
                  </label>
                )}
                {v.pattern === 'Monthly' && !v.ordinal && (
                  <label>
                    Day of the month
                    <select className="in" value={rule.monthDay} onChange={(e) => change({ monthDay: Number(e.target.value) })}>
                      {Array.from({ length: 31 }, (_, i) => (
                        <option key={i} value={i + 1}>
                          {i + 1}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}
            <div className="grid2">
              <Text
                type="date"
                label="Start date (optional)"
                value={v.startDate}
                onChange={(startDate) => change({ startDate })}
                help={!v.startDate ? 'Leave blank to start at the next matching time.' : undefined}
              />
              {v.pattern !== 'Once' && (
                <div className="stack">
                  <label className="check">
                    <input type="checkbox" checked={v.indefinite} onChange={(e) => change({ indefinite: e.target.checked })} />
                    No end date
                  </label>
                  {!v.indefinite && (
                    <Text type="date" label="Repeat through" min={rule.startDate} value={v.until} onChange={(until) => change({ until })} />
                  )}
                </div>
              )}
            </div>
            <div className="soft" aria-live="polite">
              {next ? (
                <>
                  {v.pattern !== 'Once' && <strong>{repeatLabel(rule)} · </strong>}
                  {v.pattern === 'Once' ? 'Scheduled for ' : 'Starts '}
                  {human(next)}, {next.slice(0, 4)} at {rule.time} Eastern
                  {v.pattern !== 'Once' && (v.indefinite ? ' · No end date' : ' · Through ' + human(rule.until) + ', ' + rule.until.slice(0, 4))}
                  {v.pattern === 'Monthly' && v.ordinal === 5 && ' · Skips months without a fifth ' + dayNames[rule.weekday]}
                  {v.pattern === 'Monthly' && !v.ordinal && rule.monthDay > 28 && ' · Uses the last day in shorter months'}
                </>
              ) : !v.time ? (
                'Choose a time.'
              ) : !v.indefinite && !v.until ? (
                'Choose an end date or select No end date.'
              ) : (
                'No matching dates. Change the schedule or end date.'
              )}
            </div>
            <Text long label="Details or meeting link" value={v.notes} onChange={(notes) => change({ notes })} />
          </div>
        </Dialog>
      )}
    </div>
  )
}
