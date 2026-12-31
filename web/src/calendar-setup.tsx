// What the main admins set for everybody: the colors and their names, the usual reminder times, and the days off.
import { useState } from 'react'
import { CalendarOff, ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { MOST_LABELS, OFF_TIMES, PALETTE, TIMES, offSay, span, timesSay, type HolidayRow, type OffDay } from '../../shared/calendar.ts'
import { api, many, stale, useAct, useGet } from './lib.ts'
import { Alert, Button, Dialog, Empty, Icon, Load, Pick, Switch, Text } from './ui.tsx'
import { TimeChips, beforeSay, sayDay, type Setup } from './calendar-form.tsx'

export function CalendarSetup({ setup, onClose, onSaved }: { setup: Setup; onClose: () => void; onSaved: () => void }) {
  const [L, setL] = useState<{ id?: string; name: string; color: string }[]>(setup.labels), [usual, setUsual] = useState(setup.usual), [off, setOff] = useState(setup.offUsual), [open, setOpen] = useState(-1), [busy, act] = useAct()
  const put = (i: number, o: any) => setL(L.map((x, n) => (n === i ? { ...x, ...o } : x))), silent = setup.people.filter((p) => !p.phone)
  return <Dialog title="Calendar settings" onClose={onClose} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="main" busy={busy} disabled={L.some((x) => !x.name.trim())} onClick={() => act(async () => { await api('PATCH', '/api/company-calendar/setup', { labels: L, usual, offUsual: off }); onSaved() }, 'Calendar settings saved')}>Save</Button></>}>
    <div className="stack">
      <section className="stack tight"><h3>Colors</h3><p className="soft">Name each color anything you like. Events change with it.</p>
        {L.map((x, i) => <div key={x.id ?? 'new' + i} className="cal-color">
          <button type="button" className="cal-swatch" style={{ background: x.color }} aria-label={`Change the color of ${x.name || 'this label'}`} aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)} />
          <input className="in" aria-label="Name of this color" value={x.name} maxLength={40} placeholder="Training" onChange={(e) => put(i, { name: e.target.value })} />
          <Icon small icon={Trash2} label={`Remove ${x.name || 'this color'}`} onClick={() => { setL(L.filter((_, n) => n !== i)); setOpen(-1) }} />
          {open === i && <div className="cal-palette" role="group" aria-label="Pick a color">{[...new Set([...PALETTE, x.color])].map((c) => <button key={c} type="button" style={{ background: c }} aria-label={`Color ${c}`} aria-pressed={x.color === c} onClick={() => { put(i, { color: c }); setOpen(-1) }} />)}</div>}
        </div>)}
        {L.length < MOST_LABELS && <div><Button size="small" icon={Plus} onClick={() => setL([...L, { name: '', color: PALETTE.find((c) => !L.some((x) => x.color === c)) ?? PALETTE[0]! }])}>Add a color</Button></div>}
      </section>
      <section className="stack tight"><h3>Usual reminders for events</h3><TimeChips label="Usual reminders" value={usual} options={TIMES} say={beforeSay} onChange={setUsual} /><p className="soft">{timesSay(usual)}. You can still choose other times for any event.</p></section>
      <section className="stack tight"><h3>Reminders for days off</h3><TimeChips label="Reminders for days off" value={off} options={OFF_TIMES} say={(m) => (m ? `${span(m)} before` : 'On the day')} onChange={setOff} /><p className="soft">{offSay(off)}. Everybody gets them.</p></section>
      <section className="stack tight"><h3>Who gets them on their phone</h3>
        {silent.length ? <Alert tone="warn"><b>{many(silent.length, 'person has', 'people have')} not turned on phone notifications</b><p>{silent.map((p) => p.name).join(', ')}. They still see reminders inside the app. Each person turns it on once, on their own phone, under Profile, Pop-up notifications. On an iPhone they add the app to the Home Screen first.</p></Alert> : <p className="soft">Everybody has turned on phone notifications.</p>}
      </section>
    </div>
  </Dialog>
}

const range = (days: string[]) => (days.length === 1 ? sayDay(days[0]!) : days.length === 2 ? `${sayDay(days[0]!)} and ${sayDay(days[1]!)}` : `${sayDay(days[0]!)} to ${sayDay(days.at(-1)!)}`)
type Listed = { year: number; days: OffDay[]; holidays: HolidayRow[]; edit: boolean }
export function DaysOff({ year: from, onClose }: { year: number; onClose: () => void }) {
  const [year, setYear] = useState(from), d = useGet<Listed>(`/api/company-calendar/off?year=${year}`), [add, setAdd] = useState<any>(null), [ask, setAsk] = useState<{ id: string; title: string } | null>(null), [busy, act] = useAct()
  const send = (url: string, body: any, said?: string) => act(async () => { await api('POST', '/api/company-calendar/off' + url, body); stale('/api/company-calendar'); await d.reload(); setAdd(null); setAsk(null) }, said)
  const away = (x: { id: string; title: string; yearly: boolean }) => (x.yearly ? setAsk(x) : send('/remove', { id: x.id, year, all: false }, 'It is a working day again'))
  const when = (x: { id: string; yearly: boolean; title: string }) => <Pick small label={`${x.title}, how often`} value={x.yearly ? 'y' : 'o'} options={[['o', `${year} only`], ['y', 'Every year']]} onChange={(v) => send('', { id: x.id, year, yearly: v === 'y' })} />
  return <Dialog title="Days off" text="Days the company is closed. Nobody is marked late, and repeating meetings are skipped." onClose={onClose} foot={<Button kind="main" onClick={onClose}>Done</Button>}>
    <div className="stack">
      <div className="row"><Icon icon={ChevronLeft} label="Year before" onClick={() => setYear(year - 1)} /><h3 className="cal-year">{year}</h3><Icon icon={ChevronRight} label="Next year" onClick={() => setYear(year + 1)} /><span className="grow" />{d.data?.edit && !add && <Button kind="main" size="small" icon={Plus} onClick={() => setAdd({ title: '', first: '', last: '', yearly: false })}>Add days off</Button>}</div>
      {add && <section className="cal-add stack tight">
        <Text label="Why is the company closed?" value={add.title} autoFocus maxLength={120} placeholder="Year-end break" onChange={(title) => setAdd({ ...add, title })} />
        <div className="grid2"><Text type="date" label="First day" value={add.first} onChange={(first) => setAdd({ ...add, first, last: !add.last || add.last < first ? first : add.last })} /><Text type="date" label="Last day" min={add.first} value={add.last} onChange={(last) => setAdd({ ...add, last })} /></div>
        <Switch label="The same dates every year" value={add.yearly} onChange={(yearly) => setAdd({ ...add, yearly })} />
        <div className="row"><Button onClick={() => setAdd(null)}>Cancel</Button><Button kind="main" busy={busy} disabled={!add.title.trim() || !add.first || !add.last || add.last < add.first} onClick={() => send('', { ...add, year: Number(add.first.slice(0, 4)) }, 'Day off added')}>Save</Button></div>
      </section>}
      {ask && <Alert tone="warn" onClose={() => setAsk(null)}><b>{ask.title} is a day off every year</b><div className="row wrap mt"><Button size="small" busy={busy} onClick={() => send('/remove', { id: ask.id, year, all: false }, `${year} is a working day`)}>Work in {year} only</Button><Button size="small" busy={busy} onClick={() => send('/remove', { id: ask.id, year, all: true }, 'It is a working day from now on')}>Work every year from {year}</Button></div></Alert>}
      <Load of={d}>{(x) => <>
        <section className="stack tight"><h3>Closed in {x.year}</h3>
          {!x.days.length ? <Empty icon={CalendarOff} title="No days off yet" text={x.edit ? 'Turn on a holiday below, or add your own days.' : 'They show here when a main admin adds them.'} /> : <ul className="list">{x.days.map((o) => <li key={o.id}><span className="grow"><b>{o.title}</b><small>{range(o.days)}{!x.edit && o.yearly && ', every year'}</small></span>{x.edit && <>{when(o)}<Icon small icon={Trash2} label={`Remove ${o.title}`} onClick={() => away(o)} /></>}</li>)}</ul>}
        </section>
        {x.edit && <section className="stack tight"><h3>Holidays in {x.year}</h3><p className="soft">Turn one on to close the company that day.</p>
          <ul className="list cal-holidays">{x.holidays.map((h) => <li key={h.title}><span className="grow">{h.title}<small>{range(h.days)}{h.guess && ' (the date is not confirmed yet)'}</small></span>{h.off && when({ id: h.off, yearly: h.yearly, title: h.title.split(' · ')[0]! })}<Switch label={<span className="sr">{h.title} is a day off</span>} value={!!h.off} disabled={busy} onChange={(on) => (on ? send('', { year, holiday: h.title, yearly: false }, `${h.title.split(' · ')[0]} is a day off`) : away({ id: h.off!, title: h.title.split(' · ')[0]!, yearly: h.yearly }))} /></li>)}</ul></section>}
      </>}</Load>
    </div>
  </Dialog>
}
