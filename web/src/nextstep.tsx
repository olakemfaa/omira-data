// What happens after a meeting or a proposal: the next step, messages that are ready to send, and why somebody said no.
import { useEffect, useState } from 'react'
import { CalendarClock, Check as Tick, Copy, Mail, MessageSquareText, PhoneCall, Send, Settings2, X } from 'lucide-react'
import { LEFT_REASONS, LOST_REASONS, NEXT_STEPS } from '../../shared/schema.ts'
import { zoneName } from '../../shared/zones.ts'
import { api, can, copy, day, fromInput, go, many, num, oops, stale, toast, toInput, useAct, useGet, when, zone } from './lib.ts'
import { A, Alert, Button, Card, Check, Dialog, Field, Icon, Load, Pick, Tag, Text } from './ui.tsx'
import { bothTime, bothWhen, zoneHint } from './zones.tsx'
import { CallButton } from './phone.tsx'

const refreshAll = () => stale('/api/alerts', '/api/dashboard', '/api/r/', '/api/hub', '/api/scoreboard', '/api/commissions', '/api/stats', '/api/book')

// ---------- a moment on their clock ----------
/** An hour on their clock, some days from now. A weekend moves to Monday. */
export function theirMoment(tz: string, days: number, hour: number) {
  const ymd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d); let d = new Date(Date.now() + days * 864e5)
  while ([0, 6].includes(new Date(ymd(d) + 'T12:00:00Z').getUTCDay())) d = new Date(d.getTime() + 864e5)
  const want = Date.parse(`${ymd(d)}T${String(hour).padStart(2, '0')}:00:00Z`), p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(want)), g = (t: string) => p.find((x) => x.type === t)!.value
  return new Date(want - (Date.parse(`${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}:00Z`) - want)).toISOString()
}
function Moment({ label, value, onChange, tz, need }: { label: string; value: string | null; onChange: (v: string | null) => void; tz?: string | null; need?: boolean }) {
  const z = tz || 'America/New_York', quick: [string, number, number][] = [['Tomorrow, 10 AM', 1, 10], ['Tomorrow, 2 PM', 1, 14], ['In 2 days', 2, 10], ['In a week', 7, 10], ['In a month', 30, 10]]
  return <Field label={label} need={need} help={zoneHint(value, tz)}>{(id) => <div className="stack tight"><input id={id} className="in" type="datetime-local" value={toInput(value)} onChange={(e) => onChange(fromInput(e.target.value))} /><div className="chips" role="group" aria-label={`Quick choices, ${zoneName(z)} time`}>{quick.map(([t, d, h]) => { const v = theirMoment(z, d, h); return <button type="button" key={t} className="chip" aria-pressed={value === v} onClick={() => onChange(v)}>{t}</button> })}</div><small className="faint">These buttons use their time, {zoneName(z)}.</small></div>}</Field>
}

// ---------- the next step after a meeting ----------
const SAYS: Record<string, string> = { 'Call them back': 'Most common. It is logged and you are told when it is time.', 'Send a proposal': 'A task is added for whoever ran the meeting.', 'Another meeting': 'It goes on the calendar.', 'They said yes': 'The deal is marked won.', 'Not interested': 'The deal is closed, with the reason.', 'Something else': 'Write what it is. A date is optional.' }
export function NextStepForm({ m, onClose, onSaved }: { m: any; onClose: () => void; onSaved?: () => void }) {
  const tz = m.timezone ?? m.tz, [step, setStep] = useState<string>(m.next_step ?? 'Call them back'), [at, setAt] = useState<string | null>(m.next_step_at ?? null), [note, setNote] = useState(m.next_step_note ?? ''), [lost, setLost] = useState(m.lost_reason ?? ''), [busy, act] = useAct()
  const timed = ['Call them back', 'Another meeting'].includes(step), date = timed || ['Send a proposal', 'Something else'].includes(step), ok = (!timed || !!at) && (step !== 'Something else' || !!note.trim()) && (step !== 'Not interested' || !!lost)
  const save = () => act(async () => { await api('POST', `/api/meetings/${m.id}/next`, { step, at: date ? at : null, note: note.trim() || null, lost: step === 'Not interested' ? lost : null }); refreshAll(); onSaved?.(); onClose() }, step === 'Call them back' ? `Logged. You will be told on ${bothWhen(at, tz)}` : 'Next step saved')
  return <Dialog title="What is the next step?" text={`${m.title}${m.contact_name ? `, with ${m.contact_name}` : ''}. Every meeting ends with one.`} onClose={onClose} foot={<><Button onClick={onClose}>Later</Button><Button kind="main" icon={Tick} busy={busy} disabled={!ok} onClick={save}>Save the next step</Button></>}><div className="stack">
    <div className="step-picks" role="radiogroup" aria-label="Next step">{NEXT_STEPS.map((s) => <button type="button" key={s} role="radio" aria-checked={step === s} className="step-pick" onClick={() => setStep(s)}><b>{s}</b><small>{SAYS[s]}</small></button>)}</div>
    {date && <Moment label={step === 'Call them back' ? 'When do we call them back?' : step === 'Another meeting' ? 'When is the next meeting?' : step === 'Send a proposal' ? 'Send it by (empty means the next workday)' : 'When (optional)'} need={timed} value={at} onChange={setAt} tz={tz} />}
    {step === 'Not interested' && <Field label="Why did they say no?" need>{() => <div className="chips">{LOST_REASONS.map((r) => <button type="button" key={r} className="chip" aria-pressed={lost === r} onClick={() => setLost(r)}>{r}</button>)}</div>}</Field>}
    <Text long label={step === 'Something else' ? 'What is the next step?' : 'What was said (optional)'} need={step === 'Something else'} value={note} onChange={setNote} placeholder={step === 'Send a proposal' ? 'Hours a week, tasks, price they agreed to' : 'What to remember for the next talk'} />
  </div></Dialog>
}

// ---------- a message that is ready to send ----------
type Msg = { subject: string; text: string; phone?: string | null; email?: string | null; who: string }
/** Opens their own email app with everything filled in. A long text is copied first, because email apps cut long links off. */
export function openEmail(m: { to?: string | null; subject: string; text: string }) {
  const long = encodeURIComponent(m.text).length > 1500; if (long) void copy(m.text, 'The text is copied. Paste it into the email')
  location.href = `mailto:${encodeURIComponent(m.to ?? '').replace('%40', '@')}?subject=${encodeURIComponent(m.subject)}${long ? '' : `&body=${encodeURIComponent(m.text)}`}`
}
export function Message({ url, title, text, onClose, yes, onYes }: { url: string; title: string; text?: string; onClose: () => void; yes?: string; onYes?: () => Promise<void> }) {
  const d = useGet<Msg>(url), [busy, act] = useAct(), [body, setBody] = useState<string | null>(null), m = d.data, say = body ?? m?.text ?? ''
  return <Dialog title={title} text={text} onClose={onClose} foot={<><Button onClick={onClose}>Close</Button>{yes && onYes && <Button kind="main" icon={Tick} busy={busy} onClick={() => act(async () => { await onYes(); refreshAll(); onClose() })}>{yes}</Button>}</>}><Load of={d}>{() => <div className="stack">
    <div className="facts"><div><dt>To</dt><dd>{m!.who}</dd></div><div><dt>Email</dt><dd>{m!.email ? <span className="row">{m!.email}<Icon small icon={Copy} label="Copy the email address" onClick={() => copy(m!.email!)} /></span> : <span className="faint">Not filled in</span>}</dd></div><div><dt>Phone</dt><dd>{m!.phone ? <span className="row">{m!.phone}<Icon small icon={Copy} label="Copy the number" onClick={() => copy(m!.phone!)} /></span> : <span className="faint">Not filled in</span>}</dd></div><div><dt>Subject</dt><dd><span className="row">{m!.subject}<Icon small icon={Copy} label="Copy the subject" onClick={() => copy(m!.subject)} /></span></dd></div></div>
    <Field label="Message" help="Change anything you like before you send it. The app does not send it for you.">{(id) => <textarea id={id} className="in" rows={11} value={say} onChange={(e) => setBody(e.target.value)} />}</Field>
    <div className="row wrap"><Button kind={yes ? undefined : 'main'} icon={Copy} onClick={() => copy(say, 'Message copied')}>Copy the message</Button><Button icon={Mail} onClick={() => openEmail({ to: m!.email, subject: m!.subject, text: say })}>Open in email</Button></div>
  </div>}</Load></Dialog>
}
export const ConfirmMeeting = ({ m, onClose }: { m: any; onClose: () => void }) => <Message url={`/api/meetings/${m.id}/message`} title="Confirm this meeting" text={`${m.title}, ${bothWhen(m.starts_at, m.timezone ?? m.tz)}. Send the message or call them, then press They confirmed.`} onClose={onClose} yes="They confirmed" onYes={async () => { await api('POST', `/api/meetings/${m.id}/confirm`); toast('Meeting confirmed') }} />

// ---------- on an open meeting ----------
export function MeetingNext({ row, reload }: { row: any; reload: () => void }) {
  const [open, setOpen] = useState(false), tz = row.timezone ?? row.tz
  return <section className={`card row wrap ${row.next_step ? '' : 'ask-held'}`} style={{ gap: 12, alignItems: 'center' }}><CalendarClock size={20} style={{ flex: 'none' }} /><b className="grow">{row.next_step ? `Next step: ${row.next_step}` : 'What is the next step?'}<small className="soft" style={{ display: 'block', fontWeight: 400 }}>{row.next_step ? [row.next_step_at && bothWhen(row.next_step_at, tz), row.next_step_note].filter(Boolean).join('. ') || 'Saved' : 'Every held meeting needs one. Most of the time it is a date to call them back.'}</small></b>{row.next_meeting_id && <A className="link" to={`/r/meetings/${row.next_meeting_id}`}>Open the next meeting</A>}<Button size="small" kind={row.next_step ? undefined : 'main'} onClick={() => setOpen(true)}>{row.next_step ? 'Change' : 'Write it down'}</Button>{open && <NextStepForm m={row} onClose={() => setOpen(false)} onSaved={reload} />}</section>
}
export function MeetingConfirm({ row, reload }: { row: any; reload: () => void }) {
  const [open, setOpen] = useState(false)
  return <section className="card row wrap" style={{ gap: 12, alignItems: 'center' }}>{row.status === 'Confirmed' ? <><Tick size={20} style={{ color: 'var(--good)' }} /><b className="grow">They confirmed this meeting.</b></> : <><Send size={19} className="soft" /><span className="grow">Not confirmed yet.<small className="soft" style={{ display: 'block' }}>Confirming the day before means fewer no-shows. The message is ready.</small></span></>}<Button size="small" icon={MessageSquareText} onClick={() => setOpen(true)}>{row.status === 'Confirmed' ? 'Open the message' : 'Confirm it'}</Button><Button size="small" icon={Mail} onClick={() => dispatchEvent(new CustomEvent('outbox-meeting', { detail: row.id }))}>Send the details</Button>{open && (row.status === 'Confirmed' ? <Message url={`/api/meetings/${row.id}/message`} title="Message for this meeting" onClose={() => setOpen(false)} /> : <ConfirmMeeting m={row} onClose={() => { setOpen(false); reload() }} />)}</section>
}

// ---------- on an open proposal ----------
const OUT = ['Sent', 'Waiting on decision']
export function ProposalNext({ row, reload }: { row: any; reload: () => void }) {
  const [open, setOpen] = useState(''), [busy, act] = useAct(), edit = can('proposals', 3), out = OUT.includes(row.status), plan = useGet<any>(out && can('followups', 1) ? '/api/chase' : null), f = useGet<any>(out && can('followups', 1) ? `/api/r/followups?f.proposal_id=${row.id}&f.status=Open&counts=0` : null), next = f.data?.rows?.[0], days = row.chase_days || plan.data?.rules.days.join(', ')
  if (!out) return null
  const set = (o: any, said: string) => act(async () => { await api('PATCH', `/api/r/proposals/${row.id}`, { ...o, _was: row.updated_at }); refreshAll(); reload() }, said)
  const won = () => set({ status: 'Won' }, 'Won. The deal moved with it'), lose = async () => { const o = await withReason('proposals', { status: 'Lost' }); if (o) void set(o, 'Marked lost. The deal moved with it') }
  return <section className="card stack"><div className="row wrap chase-next" style={{ gap: 12, alignItems: 'center' }}><PhoneCall size={20} style={{ flex: 'none' }} /><b className="grow">{next ? `Next follow-up: ${bothWhen(next.due_at, next.tz)}` : f.data ? 'No follow-up is planned' : 'Follow up on this proposal'}<small className="soft" style={{ display: 'block', fontWeight: 400 }}>{next ? [next.reason, next.owner_id__name && `By ${next.owner_id__name}`].filter(Boolean).join('. ') : days ? 'Every planned day has passed, or somebody already promised to call them.' : ''}</small></b><Button size="small" kind="main" icon={MessageSquareText} onClick={() => setOpen('msg')}>Message to send</Button>{next && <A className="btn small" to={`/r/followups/${next.id}`}>Open</A>}</div>
    {(edit || days) && <div className="row wrap" style={{ gap: 8 }}>{days && <span className="soft" style={{ flexBasis: '100%' }}>Follows up {String(days).replace(/,(?=[^,]*$)/, ' and')} days after it was sent{(row.chase_time || plan.data?.rules.time) && `, at ${clockSay(row.chase_time || plan.data.rules.time)} their time`}.</span>}{edit && <><Button size="small" onClick={() => setOpen('days')}>Change the days</Button><Button size="small" busy={busy} onClick={won}>They said yes</Button><Button size="small" busy={busy} onClick={() => void lose()}>They said no</Button></>}</div>}
    {open === 'msg' && <Message url={`/api/proposals/${row.id}/message`} title="Follow up on this proposal" text="Send it, or use it as a guide when you call." onClose={() => setOpen('')} />}{open === 'days' && <Days row={row} usual={plan.data?.rules} onClose={() => setOpen('')} onSave={(o) => { void set(o, 'Saved'); setOpen('') }} />}</section>
}
const clockSay = (t: string) => { const [h = 0, m = 0] = t.split(':').map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}` }
function Days({ row, usual, onClose, onSave }: { row: any; usual?: any; onClose: () => void; onSave: (o: any) => void }) {
  const [d, setD] = useState(row.chase_days ?? ''), [t, setT] = useState(row.chase_time ?? '')
  return <Dialog title="When to follow up on this proposal" text="Only for this one. Leave both empty to use the usual days." onClose={onClose} foot={<><Button onClick={() => onSave({ chase_days: null, chase_time: null })}>Use the usual days</Button><Button kind="main" onClick={() => onSave({ chase_days: d.trim() || null, chase_time: t || null })}>Save</Button></>}><div className="stack"><Text label="Days after it was sent" value={d} onChange={setD} placeholder={usual?.days.join(', ') ?? '2, 5, 10'} help="Numbers with commas, for example 1, 3, 7, 14." /><Text label="Time of day, on their clock" type="time" value={t} onChange={setT} /></div></Dialog>
}

// ---------- how we follow up, for everything ----------
export function FollowRules({ onClose }: { onClose: () => void }) {
  const d = useGet<any>('/api/chase'), [v, setV] = useState<any>(null), [busy, act] = useAct(), edit = can('followups', 3); useEffect(() => { if (d.data && !v) setV({ ...d.data.rules, days: d.data.rules.days.join(', ') }) }, [d.data]); const put = (o: any) => setV({ ...v, ...o })
  return <Dialog wide title="How we follow up" text="These rules work by themselves. A single proposal can have its own days." onClose={onClose} foot={edit && v && <><Button onClick={() => setV({ ...d.data.usual, days: d.data.usual.days.join(', ') })}>Put back the usual ones</Button><Button kind="main" busy={busy} onClick={() => act(async () => { const { who, days, time, tries, confirm, confirm_subject, confirm_text, proposal_subject, proposal_text } = v; await api('PUT', '/api/chase', { who, days, time, tries: Number(tries), confirm, confirm_subject, confirm_text, proposal_subject, proposal_text }); stale('/api/chase', '/api/r/followups', '/api/dashboard', '/api/alerts'); onClose() }, 'Saved')}>Save</Button></>}><Load of={d}>{() => v && <fieldset className="stack plain" disabled={!edit}>
    <h3>Proposals</h3><Field label="Who follows up on proposals" help="Not always the person who makes them. Follow-ups that are waiting move to this person.">{(id) => <Pick id={id} any={d.data.owner ?? 'The owner'} value={v.who ?? ''} options={[...(d.data.people ?? []), ['maker', 'Whoever made the proposal']]} onChange={(x) => put({ who: x })} />}</Field><div className="grid2"><Text label="Follow up this many days after sending" value={v.days} onChange={(x) => put({ days: x })} help="Numbers with commas. Weekends move to Monday." /><Text label="Time of day, on their clock" type="time" value={v.time} onChange={(x) => put({ time: x })} help="Between 7 AM and 8 PM." /></div>
    <Text label="Subject" value={v.proposal_subject} onChange={(x) => put({ proposal_subject: x })} /><Text long label="Message" value={v.proposal_text} onChange={(x) => put({ proposal_text: x })} />
    <h3>Promised calls nobody answers</h3><Text label="Try this many times before giving up" type="number" value={String(v.tries)} onChange={(x) => put({ tries: x })} help="The first try again is later the same day, then on the next workdays at different hours." />
    <h3>Meetings</h3><Check label="Ask somebody to confirm every meeting the workday before" value={!!v.confirm} onChange={(x) => put({ confirm: x })} /><Text label="Subject" value={v.confirm_subject} onChange={(x) => put({ confirm_subject: x })} /><Text long label="Message" value={v.confirm_text} onChange={(x) => put({ confirm_text: x })} />
    <p className="faint">These fill in by themselves: {'{first}'} their first name, {'{business}'}, {'{me}'} your first name, {'{company}'}, {'{day}'}, {'{time}'}, {'{link}'} and {'{sent}'} the day the proposal went out.</p>
  </fieldset>}</Load></Dialog>
}
export function FollowHead() {
  const [open, setOpen] = useState(false), d = useGet<any>('/api/chase'), r = d.data?.rules
  return <>{r && <section className="card row wrap" style={{ gap: 12, alignItems: 'center', marginBottom: 14 }}><Settings2 size={19} className="soft" style={{ flex: 'none' }} /><span className="grow">{d.data.by ? `${d.data.by} follows up on proposals` : 'Whoever made a proposal follows up'} {r.days.join(', ').replace(/,(?=[^,]*$)/, ' and')} days after sending, at {clockSay(r.time)} their time.<small className="soft" style={{ display: 'block' }}>A promised call nobody answers comes back up to {many(r.tries, 'time')}.</small></span><Button size="small" onClick={() => setOpen(true)}>{can('followups', 3) ? 'Change who, when and the messages' : 'See the messages'}</Button></section>}{open && <FollowRules onClose={() => setOpen(false)} />}</>
}

// ---------- on the dashboard ----------
export function NextSteps({ x, reload }: { x: any; reload: () => void }) {
  const [ask, setAsk] = useState<any>(null), link = (f: any) => (f.proposal_id ? `/r/proposals/${f.proposal_id}` : f.meeting_id ? `/r/meetings/${f.meeting_id}` : `/r/followups/${f.id}`)
  return <Card title="Next steps" acts={<A className="link" to="/r/followups?f.status=Open">All follow-ups</A>}><ul className="list">
    {x.missing.map((m: any) => <li key={'m' + m.id}><span className="grow cut"><A className="link" to={`/r/meetings/${m.id}`}>{m.title}</A><small>Met {day(m.starts_at)}{m.closer && `, by ${m.closer}`}. No next step written down.</small></span><Button size="small" kind="main" onClick={() => setAsk(m)}>Write it down</Button></li>)}
    {x.rows.map((f: any) => { const late = Date.parse(f.due_at) <= Date.now(); return <li key={f.id}><span className="grow cut"><A className="link" to={link(f)}>{f.title}</A><small>{[f.reason, f.owner].filter(Boolean).join('. ')}</small></span><span className="right"><Tag tone={late ? 'bad' : 'info'}>{late ? 'Due' : Date.parse(f.due_at) - Date.now() < 864e5 ? bothTime(f.due_at) : day(f.due_at)}</Tag></span>{f.phone && f.lead_id && <CallButton leadId={f.lead_id} number={f.phone} title={f.title} />}</li> })}
  </ul>{ask && <NextStepForm m={ask} onClose={() => setAsk(null)} onSaved={reload} />}</Card>
}

// ---------- questions that can come up on any page ----------
type Ask = { kind: 'next'; m: any } | { kind: 'why'; what: 'client' | 'lost'; set: any; done: (v: any | null) => void }
let show: ((a: Ask | null) => void) | null = null
/** After a meeting was held: opens the question for the next step, on whatever page somebody is. */
export const askNext = (m: any) => show?.({ kind: 'next', m })
/** Before a client is ended or a deal is lost, asks why. Gives back everything to save, or null when it was closed. */
export function withReason(resource: string, set: any): Promise<any | null> {
  const what = resource === 'clients' && set.status === 'Ended' && !set.end_reason ? 'client' : ((resource === 'deals' && set.stage === 'Lost') || (resource === 'proposals' && set.status === 'Lost')) && !set.lost_reason ? 'lost' : null
  return !what || !show ? Promise.resolve(set) : new Promise((done) => show!({ kind: 'why', what, set, done }))
}
export function AskHost() {
  const [a, setA] = useState<Ask | null>(null); useEffect(() => { show = setA; return () => { show = null } }, [])
  if (!a) return null; if (a.kind === 'next') return <NextStepForm key={a.m.id} m={a.m} onClose={() => setA(null)} />
  return <Why a={a} end={(v) => { a.done(v); setA(null) }} />
}
function Why({ a, end }: { a: Extract<Ask, { kind: 'why' }>; end: (v: any | null) => void }) {
  const [r, setR] = useState(''), [note, setNote] = useState(''), client = a.what === 'client'
  return <Dialog title={client ? 'Why did this client leave?' : 'Why was it lost?'} text={client ? 'The answers show what to fix. Their assistant is set free at the same time.' : 'It shows on your statistics what stops people from buying.'} onClose={() => end(null)} foot={<><Button icon={X} onClick={() => end(null)}>Cancel</Button><Button kind="main" disabled={!r} onClick={() => end({ ...a.set, ...(client ? { end_reason: r, ...(note.trim() ? { end_note: note.trim() } : {}) } : { lost_reason: r }) })}>{client ? 'End this client' : 'Mark it lost'}</Button></>}><div className="stack"><div className="chips">{(client ? LEFT_REASONS : LOST_REASONS).map((x) => <button type="button" key={x} className="chip" aria-pressed={r === x} onClick={() => setR(x)}>{x}</button>)}</div>{client && <Text long label="What happened (optional)" value={note} onChange={setNote} />}</div></Dialog>
}
void go; void num; void oops; void Alert; void Pick; void when; void zone
