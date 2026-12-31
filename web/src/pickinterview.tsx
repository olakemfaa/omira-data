// The box a prospect gets right after choosing somebody: the next five business days, the free times, and one button.
import { useState } from 'react'
import { CalendarCheck } from 'lucide-react'
import { api, oops, useAct, useGet } from './lib.ts'
import { Alert, Button, Dialog, Pulse, Text } from './ui.tsx'

const E = 'America/New_York', mine = Intl.DateTimeFormat().resolvedOptions().timeZone
const say = (at: string, o: Intl.DateTimeFormatOptions, timeZone = E) => new Date(at).toLocaleString('en-US', { ...o, timeZone })
const clock = { hour: 'numeric', minute: '2-digit' } as const
/** Shown only when the reader's own clock is not on Eastern time. */
const theirs = (at: string) => (say(at, clock, mine) === say(at, clock) ? '' : say(at, clock, mine))
/** "Monday, January 4 at 10:00 AM Eastern (8:00 AM your time)" */
export const saysInterview = (at: string) => `${say(at, { weekday: 'long', month: 'long', day: 'numeric' })} at ${say(at, clock)} Eastern${theirs(at) ? ` (${theirs(at)} your time)` : ''}`

export function PickInterview({ base, v, preview, onClose, onDone, onUndo }: { base: string; v: any; preview: boolean; onClose: () => void; onDone: (at: string) => void; onUndo: () => void }) {
  const d = useGet<{ days: { day: string; times: { at: string; label: string }[] }[] }>(`${base}/times`, 30), days = d.data?.days ?? [], [chosen, setDay] = useState(''), [slot, setSlot] = useState(''), [note, setNote] = useState(''), [busy, act] = useAct()
  const on = days.find((x) => x.day === chosen) ?? days[0], pick = on?.times.some((t) => t.at === slot) ? slot : ''
  const book = () => act(async () => { try { await api('POST', `${base}/book`, { n: v.n, slot: pick, note }); onDone(pick) } catch (e) { oops(e); setSlot(''); void d.reload() } })
  const half = (title: string, L: { at: string; label: string }[]) => L.length > 0 && <section><h3>{title}</h3><div className="iv-times">{L.map((t) => <button type="button" key={t.at} aria-pressed={pick === t.at} onClick={() => setSlot(t.at)}><b>{t.label}</b>{theirs(t.at) && <small>{theirs(t.at)} yours</small>}</button>)}</div></section>
  return <Dialog title={`Interview ${v.first}`} text="Pick a day and a time. The interview takes 30 minutes, by video call." onClose={onClose} foot={<><Button onClick={onClose}>Pick later</Button><Button kind="main" icon={CalendarCheck} busy={busy} disabled={!pick || preview} onClick={() => void book()}>Book the interview</Button></>}>
    <div className="stack iv">
      {preview ? <Alert>This is a preview. The client can press the last button.</Alert> : <Alert tone="good"><b>{v.first} is saved as your choice.</b> We already know. Now pick a time.</Alert>}
      {d.error ? <Alert tone="warn" acts={<Button size="small" onClick={() => void d.reload()}>Try again</Button>}>The times did not load.</Alert> : !d.data ? <Pulse /> : !days.length ? <Alert tone="warn">Every time in the next five business days is taken. We will contact you to set one.</Alert> : <>
        <div className="iv-days" role="group" aria-label="Day">{days.map((x) => { const at = `${x.day}T12:00:00Z`; return <button type="button" key={x.day} aria-pressed={x === on} aria-label={say(at, { weekday: 'long', month: 'long', day: 'numeric' })} onClick={() => { setDay(x.day); setSlot('') }}><small>{say(at, { weekday: 'short' })}</small><b>{say(at, { day: 'numeric' })}</b><small>{say(at, { month: 'short' })}</small></button> })}</div>
        <p className="soft">Times are in Eastern time.{theirs(on!.times[0]!.at) && ' Your own time is under each one.'}</p>
        {half('Morning', on!.times.filter((t) => t.label.endsWith('AM')))}{half('Afternoon', on!.times.filter((t) => t.label.endsWith('PM')))}
        <Text long label="Anything we should know? (optional)" value={note} onChange={setNote} />
        {pick && <p className="iv-sum" role="status"><b>{v.first}, {saysInterview(pick)}</b></p>}</>}
      {!preview && <button type="button" className="link iv-undo" onClick={onUndo}>I pressed this by mistake. Undo my choice</button>}
    </div>
  </Dialog>
}
