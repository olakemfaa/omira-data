// Reminders before a meeting: the switch and the times (Settings, and Emails and texts), and what one meeting gets.
import { useEffect, useState } from 'react'
import { BellRing, Mail, MessageSquareText, Plus, Send, Trash2 } from 'lucide-react'
import { agoWords, MAX_STEPS, stepsSay, unitOf, UNITS, type Step } from '../../shared/reminders.ts'
import { api, can, day, stale, useAct, useDebounced, useGet, when } from './lib.ts'
import { A, Alert, Button, Card, Check, Dialog, Field, Icon, Load, Pick, Switch, Tag, Text } from './ui.tsx'
import { Bars } from './charts.tsx'
import { connectEmail } from './senders.tsx'
import { bothWhen } from './zones.tsx'

const URL = '/api/meeting-reminders', how = (c: string) => (c === 'text' ? 'Text' : 'Email')
const fresh = () => stale(URL, '/api/outbox', '/api/meetings')

// ---------- the settings ----------
type Row = { n: string; unit: string; email: boolean; text: boolean }
const rowOf = (s: Step): Row => { const [n, unit] = unitOf(s.minutes); return { n: String(n), unit, email: s.email, text: s.text } }
const minutesOf = (r: Row) => Math.round(Number(r.n) * (UNITS.find(([k]) => k === r.unit)?.[2] ?? 1))
function Editor({ x, onClose }: { x: any; onClose: () => void }) {
  const [v, setV] = useState({ subject: x.rules.subject, text: x.rules.text, sms: x.rules.sms, link: x.rules.link ?? '' }), [steps, setSteps] = useState<Row[]>(x.rules.steps.map(rowOf)), [busy, act] = useAct(), [look, setLook] = useState<any>(null), put = (o: any) => setV((y) => ({ ...y, ...o })), set = (i: number, o: Partial<Row>) => setSteps((L) => L.map((r, j) => (j === i ? { ...r, ...o } : r)))
  const late = useDebounced(v, 400); useEffect(() => { let on = true; api('POST', `${URL}/preview`, late).then((r) => on && setLook(r)).catch(() => undefined); return () => { on = false } }, [late])
  const mins = steps.map(minutesOf), wrong = steps.some((r, i) => !(mins[i]! >= 5) || (!r.email && !r.text)) || new Set(mins).size !== mins.length || !steps.length
  // The next one offered is a time that is not on the list yet.
  const add = () => { const n = [1440, 60, 2880, 180, 15, 10080, 30, 720].find((m) => !mins.includes(m)) ?? 240; setSteps([...steps, rowOf({ minutes: n, email: true, text: false })]) }
  return <Dialog wide title="Meeting reminders" text="Choose when they go before every meeting, and what they say." onClose={onClose} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="main" busy={busy} disabled={wrong} onClick={() => void act(async () => { await api('PATCH', URL, { ...v, steps: steps.map((r, i) => ({ minutes: mins[i], email: r.email, text: r.text })) }); fresh(); onClose() }, 'Reminders saved')}>Save</Button></>}><div className="stack">
    <h3>When they go</h3>
    <ul className="remind-steps">{steps.map((r, i) => <li key={i}><input className="in" type="number" inputMode="numeric" min={1} aria-label={`Reminder ${i + 1}: how long before`} value={r.n} onChange={(e) => set(i, { n: e.target.value })} /><Pick label={`Reminder ${i + 1}: minutes, hours or days`} value={r.unit} options={UNITS.map(([k, t]) => [k, `${Number(r.n) === 1 ? t.replace(/s$/, '') : t} before`])} onChange={(unit) => set(i, { unit })} /><span className="remind-how"><Check label="Email" value={r.email} onChange={(email) => set(i, { email })} /><Check label="Text" value={r.text} onChange={(text) => set(i, { text })} /></span><Icon small icon={Trash2} label={`Remove reminder ${i + 1}`} onClick={() => setSteps(steps.filter((_, j) => j !== i))} /></li>)}</ul>
    {wrong && <p className="soft" role="status">{!steps.length ? 'Add at least one reminder.' : new Set(mins).size !== mins.length ? 'Two reminders have the same time.' : 'Each one needs a time of 5 minutes or more, and email, text or both.'}</p>}
    {steps.length < MAX_STEPS && <div><Button size="small" icon={Plus} onClick={add}>Add a reminder</Button></div>}
    {!x.texts && steps.some((r) => r.text) && <Alert tone="warn">Texts are not connected yet, so only the emails go out for now. The texts start automatically once a phone line that can text is connected.</Alert>}
    <Text label="Usual meeting link (optional)" type="url" value={v.link} onChange={(link) => put({ link: link.trim() })} placeholder="https://zoom.us/j/..." help="Used when a Zoom meeting has no link of its own, for example your personal Zoom room." />
    <h3>What they say</h3>
    <Text label="Email subject" value={v.subject} onChange={(subject) => put({ subject })} />
    <Field label="Email" help="Filled in by the app: {first} {business} {day} {date} {time} {where} {me} {company}">{(id) => <textarea id={id} className="in" rows={11} value={v.text} onChange={(e) => put({ text: e.target.value })} />}</Field>
    <Text long label="Text message" value={v.sms} onChange={(sms) => put({ sms })} help="{link} is the link to join, when there is one." />
    <button type="button" className="link" style={{ justifySelf: 'start' }} onClick={() => put({ subject: x.usual.subject, text: x.usual.text, sms: x.usual.sms })}>Put back the usual words</button>
    {look && <section className="stack tight remind-look" aria-label="How it looks"><h3>How it looks</h3><p><b>{look.subject}</b></p><p className="pre">{look.text}</p><h3>As a text</h3><p className="pre">{look.sms}</p></section>}
  </div></Dialog>
}
export function RemindersCard({ className = '' }: { className?: string }) {
  const d = useGet<any>(can('outbox', 1) ? URL : null, 60), [open, setOpen] = useState(false), [busy, act] = useAct(); if (!can('outbox', 1)) return null
  return <Card className={className} title="Meeting reminders" text="The person you are meeting gets these automatically." acts={d.data?.edit && <Button size="small" onClick={() => setOpen(true)}>Change times and words</Button>}><Load of={d}>{(x) => { const r = x.rules, h = x.held, pc = (y: any) => (y.total ? Math.round((y.held / y.total) * 100) : 0); return <div className="stack">
    {x.edit ? <Switch label="Send reminders automatically" value={r.on} disabled={busy} onChange={(on) => void act(async () => { await api('PATCH', URL, { on }); fresh() }, r.on ? 'Reminders are off' : 'Reminders are on')} /> : <p>{r.on ? 'Reminders are on.' : 'Reminders are off.'}</p>}
    <ul className="list">{r.steps.map((s: Step) => <li key={s.minutes}><BellRing size={18} className="soft" /><span className="grow">{agoWords(s.minutes)} before</span><span className="soft">{[s.email && 'Email', s.text && 'Text'].filter(Boolean).join(' and ')}</span></li>)}</ul>
    {!x.mailbox && <Alert tone="warn" acts={<Button size="small" onClick={() => connectEmail()}>Connect my email</Button>}>No email is connected yet, so nothing can go out by email.</Alert>}
    {!x.texts && r.steps.some((s: Step) => s.text) && <p className="soft">Texts are not connected yet. They start once a phone line that can text is connected.</p>}
    {x.next.length > 0 && <div><h3>Going out next</h3><ul className="list">{x.next.slice(0, 5).map((p: any) => <li key={p.id + p.minutes + p.channel}>{p.channel === 'text' ? <MessageSquareText size={18} className="soft" /> : <Mail size={18} className="soft" />}<A className="grow cut" to={`/r/meetings/${p.id}`}>{p.title}<small style={{ whiteSpace: 'normal' }}>{how(p.channel)}, {p.before} before: {bothWhen(p.at, p.tz)}</small></A>{(p.channel === 'text' ? !x.texts : !x.mailbox) && <Tag tone="warn">Not connected</Tag>}</li>)}</ul></div>}
    {h.reminded.total + h.not.total > 0 && <div><h3>Meetings that really happened, last 180 days</h3><Bars rows={[{ k: `With a reminder (${h.reminded.held} of ${h.reminded.total})`, n: pc(h.reminded), value: `${pc(h.reminded)}%` }, { k: `Without one (${h.not.held} of ${h.not.total})`, n: pc(h.not), value: `${pc(h.not)}%` }]} pct={false} /></div>}
    {x.edit && x.mailbox && <div><Button size="small" icon={Send} busy={busy} onClick={() => void act(async () => { const s = await api('POST', `${URL}/test`); return s }, 'A sample is on its way to your own email')}>Send me a sample</Button></div>}
  </div> }}</Load>{open && d.data && <Editor x={d.data} onClose={() => setOpen(false)} />}</Card>
}

// ---------- on an open meeting ----------
const SAY: Record<string, [string, any]> = { sent: ['Sent', 'good'], failed: ['Did not go', 'bad'], skipped: ['Did not go', 'warn'], later: ['Will go', 'info'], now: ['Going now', 'info'], draft: ['Going now', 'info'], sending: ['Going now', 'info'], missed: ['Its time has passed', 'idle'], 'booked after': ['Booked too late for this one', 'idle'] }
export function MeetingReminders({ row }: { row: any }) {
  const d = useGet<any>(`/api/meetings/${row.id}/reminders`, 60), [busy, act] = useAct(), x = d.data; if (!x) return null
  const turn = (off: boolean) => act(async () => { await api('POST', `/api/meetings/${row.id}/reminders`, { off }); d.reload() }, off ? 'They get no reminders for this meeting' : 'Reminders are on for this meeting')
  const wants = (c: string) => x.plan.some((p: any) => p.channel === c)
  return <section className="card stack"><div className="row wrap" style={{ gap: 12, alignItems: 'center' }}><BellRing size={20} className="soft" style={{ flex: 'none' }} /><b className="grow">{!x.on ? 'Reminders are off' : x.off ? 'No reminders for this meeting' : `They are reminded ${stepsSay(x.plan.map((p: any) => ({ minutes: p.minutes, email: true, text: true })).filter((s: Step, i: number, L: Step[]) => L.findIndex((y) => y.minutes === s.minutes) === i))}`}<small className="soft" style={{ display: 'block', fontWeight: 400 }}>{!x.on ? (x.rules ? 'Turn them on under Emails and texts.' : 'An admin can turn them on.') : x.off ? 'Somebody turned them off here.' : x.from ? `Sent automatically, from ${x.from}` : 'Sent automatically'}</small></b>{!x.on && x.rules && <A className="btn small" to="/sales/messages">Open the settings</A>}{x.on && x.edit && <Switch label="Remind them" value={!x.off} disabled={busy} onChange={(on) => void turn(!on)} />}</div>
    {x.on && !x.off && <>{x.blocked ? <Alert tone="warn">This business is marked Do not call, so they get no reminders.</Alert> : <>{wants('email') && !x.email && <Alert tone="warn">There is no email address for them yet. Add one with Change.</Alert>}{wants('email') && x.email && !x.mailbox && <Alert tone="warn">No email is connected yet, so the reminders cannot go out.</Alert>}{/zoom/i.test(row.mode || 'Zoom') && !x.link && <Alert tone="warn">This meeting has no Zoom link yet. Add it with Change, so the reminder can carry it.</Alert>}</>}
      <ul className="list">{x.plan.map((p: any) => <li key={p.minutes + p.channel}>{p.channel === 'text' ? <MessageSquareText size={18} className="soft" /> : <Mail size={18} className="soft" />}<span className="grow">{how(p.channel)}, {p.before} before<small>{p.sent_at ? `Sent ${when(p.sent_at)}` : p.note ?? (p.channel === 'text' && !x.texts ? 'Texts are not connected yet' : bothWhen(p.at, row.timezone ?? row.tz))}</small></span>{['later', 'now'].includes(p.state) && (p.channel === 'text' ? !x.texts : !x.mailbox) ? <Tag tone="warn">Not connected</Tag> : <Tag tone={SAY[p.state]?.[1]}>{SAY[p.state]?.[0] ?? p.state}</Tag>}</li>)}</ul></>}
  </section>
}
void day
