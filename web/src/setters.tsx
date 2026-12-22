// Appointment setters: the bar of things that cannot wait (on every page), Held / Not held on meetings,
// and commissions on held meetings. The scoreboard is in setterstats.tsx.
import { useState, type ReactNode } from 'react'
import { AlarmClock, CalendarCheck, CalendarClock, Check as Tick, Phone, PhoneCall, Trophy, Users, X } from 'lucide-react'
import { gradeOf } from '../../shared/schema.ts'
import { api, can, day, go, many, monthName, ngn, num, oops, stale, time, todayIso, useAct, useGet, useParams, usePage, when } from './lib.ts'
import { A, Alert, Avatar, Button, Card, Confirm, Dialog, Empty, Figures, Head, Load, Pick, Tag, Text, Wide } from './ui.tsx'
import { bothTime, bothWhen } from './zones.tsx'
import { Bars, ChartCard, Columns } from './charts.tsx'
import { Receipt, usePasted } from './receipt.tsx'
import { callNow } from './phone.tsx'

const soon = (iso: string) => { const m = Math.round((Date.parse(iso) - Date.now()) / 60_000); return m <= 0 ? 'now' : m < 60 ? `in ${m} min` : `in ${Math.floor(m / 60)} hr ${m % 60 ? `${m % 60} min` : ''}`.trim() }
const refreshAll = () => stale('/api/alerts', '/api/dashboard', '/api/r/meetings', '/api/hub', '/api/scoreboard', '/api/commissions')

/** Lead quality as a word with its score, for data sheets. */
export function Quality({ n }: { n: any }) { const g = gradeOf(n); if (!g) return null; return <span className="row" style={{ gap: 6 }} title={`Lead quality ${n} out of 100`}><Tag tone={g === 'Strong' ? 'good' : g === 'Good' ? 'info' : g === 'Fair' ? 'warn' : 'idle'}>{g}</Tag><small className="faint">{num(n)}</small></span> }

/** Held / Not held, for any meeting that has started. */
export function HeldButtons({ m, small }: { m: any; small?: boolean }) {
  const [busy, act] = useAct(), say = (held: boolean) => act(async () => { await api('POST', `/api/meetings/${m.id}/result`, { held }); refreshAll() }, held ? 'Marked held' : 'Marked not held')
  return <span className="row" style={{ gap: 8 }}><Button size={small ? 'small' : undefined} kind="main" icon={Tick} busy={busy} onClick={() => say(true)}>Held</Button><Button size={small ? 'small' : undefined} icon={X} busy={busy} onClick={() => say(false)}>Not held</Button></span>
}

/** On an open meeting: whether it was held, which pays the commission. */
export function MeetingResult({ row, reload }: { row: any; reload: () => void }) {
  const [busy, act] = useAct(), started = Date.parse(row.starts_at) <= Date.now(), say = (held: boolean) => act(async () => { await api('POST', `/api/meetings/${row.id}/result`, { held }); refreshAll(); reload() }, held ? 'Marked held' : 'Marked not held')
  if (row.status === 'Held') return <section className="card row wrap" style={{ gap: 12, alignItems: 'center' }}><CalendarCheck size={20} style={{ color: 'var(--good)' }} /><b className="grow">This meeting was held. The commissions are added.</b><Button size="small" busy={busy} onClick={() => say(false)}>Change to not held</Button></section>
  if (row.status === 'Not held') return <section className="card row wrap" style={{ gap: 12, alignItems: 'center' }}><X size={20} style={{ color: 'var(--bad)' }} /><b className="grow">This meeting was not held.</b><Button size="small" busy={busy} onClick={() => say(true)}>Change to held</Button></section>
  if (['Canceled', 'Rescheduled'].includes(row.status)) return null
  return <section className={`card row wrap ${started ? 'ask-held' : ''}`} style={{ gap: 12, alignItems: 'center' }}>{started ? <><CalendarClock size={20} /><b className="grow">Was this meeting held?<small className="soft" style={{ display: 'block', fontWeight: 400 }}>Held adds ₦ commission for the setter who booked it and the setter leader.</small></b><Button kind="main" icon={Tick} busy={busy} onClick={() => say(true)}>Held</Button><Button icon={X} busy={busy} onClick={() => say(false)}>Not held</Button></> : <><CalendarClock size={20} className="soft" /><span className="grow soft">Starts {soon(row.starts_at)}. When it has happened, say here whether it was held.</span></>}</section>
}

/** The X on a message in the bar. */
const Shut = ({ onClose }: { onClose?: () => void }) => onClose ? <button type="button" className="alert-x" aria-label="Close this message" title="Close" onClick={onClose}><X size={18} /></button> : null
/** One or more callbacks. Pressing anywhere on it calls straight away; it goes away when the call has a result. */
function CallRow({ c, n = 1, due, onClose }: { c: any; n?: number; due: boolean; onClose?: () => void }) {
  const [busy, act] = useAct(), who = c.business_name ?? 'a lead', late = (Date.now() - Date.parse(c.due_at)) / 60_000 >= 5, may = can('dialer', 3) && !!c.phone && !!c.lead_id
  const title = !due ? `Callback at ${time(c.due_at)}: ${who}` : n > 1 ? `${num(n)} callbacks are ${late ? 'late' : 'due now'}. Call ${who} first` : `Callback ${late ? 'late' : 'due now'}: ${who}`
  const said = String(c.reason ?? '').trim().replace(/[.\s]*$/, ''), text = [due ? `Due ${late ? bothWhen(c.due_at, c.tz) : bothTime(c.due_at, c.tz)}` : bothTime(c.due_at, c.tz), said, may ? '' : c.lead_id ? 'It has no number that can be called' : 'No business is linked to it'].filter(Boolean).join('. ') + '.'
  const inside = <><AlarmClock size={19} /><span className="grow"><b>{title}</b><small>{text}</small></span></>
  return <div className={`must-row ${due ? 'bad' : 'warn'} ${may ? 'press' : ''}`}>{may ? <button type="button" className="must-press" disabled={busy} aria-label={`Call ${who} now. ${title}`} onClick={() => act(() => callNow({ leadId: c.lead_id, title: c.business_name }))}>{inside}<span className="btn small main"><Phone size={15} />{busy ? 'Calling' : 'Call now'}</span></button> : <>{inside}<A className="btn small main" to={`/r/followups/${c.id}`}>Open</A></>}{n > 1 && <A className="link" to="/r/followups?f.owner_id=me&f.status=Open">See them</A>}<Shut onClose={onClose} /></div>
}

/** The bar on every page: late callbacks, meetings about to start, meetings waiting for a result, and (for leaders) the team's late callbacks. Each can be closed, and comes back only for something new. An appointment setter's own ones have no X: they stay until they are done. */
export function AlertBar() {
  const on = can('followups', 1) || can('meetings', 1), d = useGet<any>(on ? '/api/alerts' : null, 30), x = d.data
  if (!x) return null
  const now = Date.now(), due = x.callbacks.filter((c: any) => Date.parse(c.due_at) <= now), next = x.callbacks.filter((c: any) => Date.parse(c.due_at) > now), close = x.meetings.filter((m: any) => Date.parse(m.starts_at) - now <= 60 * 60_000)
  const shut = (kind: string, ids: string[] = []) => (x.hold && kind !== 'team' ? undefined : () => void api('POST', '/api/alerts/close', { kind, ids }).then(d.put).catch(oops)), called = due.filter((c: any) => c.call), todo = due.filter((c: any) => !c.call), left = Math.max(todo.length, x.late - called.length)
  const rows: ReactNode[] = []
  for (const c of called) rows.push(<div key={c.id} className="must-row warn press"><button type="button" className="must-press" onClick={() => (c.call === 'dialer' ? go('/sales/dialer') : dispatchEvent(new Event('call-open')))}><PhoneCall size={19} /><span className="grow"><b>You called {c.business_name ?? 'a lead'}. What happened?</b><small>This callback is finished when the call has a result.</small></span><span className="btn small main">Finish the call</span></button><Shut onClose={shut('callbacks', [c.id])} /></div>)
  if (todo.length) rows.push(<CallRow key="due" c={todo.find((c: any) => c.phone && c.lead_id) ?? todo[0]} n={left} due onClose={shut('callbacks')} />)
  for (const c of next.filter((c: any) => !c.call).slice(0, 2)) rows.push(<CallRow key={c.id} c={c} due={false} onClose={shut('callbacks', [c.id])} />)
  for (const m of close) rows.push(<div key={m.id} className={`must-row ${Date.parse(m.starts_at) - now <= 15 * 60_000 ? 'bad' : 'warn'}`}><CalendarClock size={19} /><span className="grow"><b>Meeting {Date.parse(m.starts_at) <= now ? 'now' : `at ${time(m.starts_at)}, ${soon(m.starts_at)}`}: {m.title}</b><small>{[m.contact_name && `With ${m.contact_name}`, bothTime(m.starts_at, m.tz)].filter(Boolean).join('. ')}</small></span>{m.link && <a className="btn small main" href={m.link} target="_blank" rel="noopener noreferrer">Join</a>}<A className="link" to={`/r/meetings/${m.id}`}>Open</A><Shut onClose={shut('meeting', [m.id])} /></div>)
  for (const m of x.unsure.slice(0, 3)) rows.push(<div key={m.id} className="must-row info"><CalendarCheck size={19} /><span className="grow"><b>Was the meeting with {m.contact_name || m.title} held?</b><small>{m.title}, {when(m.starts_at)}. Your answer pays the commission.</small></span><HeldButtons m={m} small /><Shut onClose={shut('unsure', [m.id])} /></div>)
  if (x.unsure.length > 3) rows.push(<div key="more" className="must-row info"><CalendarCheck size={19} /><span className="grow"><b>{num(x.unsure.length - 3)} more meetings need held or not held</b></span><A className="link" to="/sales/calendar?view=list&f.status=Scheduled">See them</A><Shut onClose={shut('unsure', x.unsure.slice(3).map((m: any) => m.id))} /></div>)
  for (const t of x.team.slice(0, 3)) rows.push(<div key={'t' + t.id} className="must-row warn"><Users size={19} /><span className="grow"><b>{t.name} has {num(t.n)} late {t.n === 1 ? 'callback' : 'callbacks'}</b><small>The oldest was due {when(t.oldest)}.</small></span><A className="link" to={`/r/followups?f.status=Open${t.id ? `&f.owner_id=${t.id}` : ''}`}>See them</A><Shut onClose={shut('team', [t.id ?? ''])} /></div>)
  if (!rows.length) return null
  return <section className="must" aria-label="Needs doing now" role="region">{rows}</section>
}

/** Every meeting today, on the dashboard. */
export function TodayMeetings({ rows }: { rows: any[] }) {
  const now = Date.now()
  return <Card title={<span className="row"><CalendarClock size={18} />{rows.length === 1 ? 'A meeting today' : `${rows.length} meetings today`}</span>} acts={<A to="/sales/calendar" className="link">Calendar</A>}><ul className="list">{rows.map((m) => { const end = Date.parse(m.starts_at) + (Number(m.minutes) || 30) * 60_000, open = ['Scheduled', 'Confirmed'].includes(m.status); return <li key={m.id}><b className="meet-time">{time(m.starts_at)}</b><span className="grow cut"><A to={`/r/meetings/${m.id}`} className="link">{m.title}</A><small>{[bothTime(m.starts_at, m.tz), m.contact_name && `with ${m.contact_name}`, m.setter && `booked by ${m.setter}`, m.mode].filter(Boolean).join(', ')}</small></span>{open && end <= now ? <HeldButtons m={m} small /> : open ? <Tag tone={Date.parse(m.starts_at) - now <= 60 * 60_000 ? 'warn' : 'info'}>{Date.parse(m.starts_at) <= now ? 'Now' : soon(m.starts_at)}</Tag> : <Tag v={m.status} />}</li> })}</ul></Card>
}

// ---------- commissions ----------
const paidStale = () => stale('/api/commissions', '/api/r/staff_payments', '/api/payments/stats', '/api/dashboard', '/api/stats')
/** Paying commissions: the screenshot of each person's payment is asked for, and the payment lands in the payment tracker by itself. */
function LogPay({ rows, onClose, onDone }: { rows: any[]; onClose: () => void; onDone: () => void }) {
  const people = [...new Map(rows.map((r) => [r.user_id, r.person ?? 'Unknown']))].map(([id, name]) => { const L = rows.filter((r) => r.user_id === id); return { id: id as string, name: name as string, n: L.length, sum: L.reduce((n, r) => n + Number(r.amount), 0), months: [...new Set(L.map((r) => r.month))] as string[] } })
  const [shots, setShots] = useState<Record<string, File | null>>({}), [on, setOn] = useState(todayIso()), [note, setNote] = useState(''), [skip, setSkip] = useState(false), [busy, act] = useAct(), gap = people.filter((p) => !shots[p.id]), total = people.reduce((n, p) => n + p.sum, 0), track = can('staff_payments', 1)
  usePasted((f) => { const p = gap[0] ?? people[0]!; setShots((s) => ({ ...s, [p.id]: f })) })
  const send = (later: boolean) => act(async () => { const b = new FormData(); b.append('ids', JSON.stringify(rows.map((r) => r.id))); b.append('paid_on', on); b.append('note', note.trim()); if (later) b.append('later', '1'); for (const p of people) if (shots[p.id]) b.append('shot:' + p.id, shots[p.id]!); await api('POST', '/api/commissions/payout', b); paidStale(); onDone(); onClose() }, 'Paid, and logged in the payment tracker')
  return <Dialog title={people.length === 1 ? `Pay ${people[0]!.name}` : `Pay ${people.length} people`} text="Attach the screenshot of the payment. It is saved in the payment tracker for you." onClose={onClose} foot={<><span className="grow"><b className="money">{ngn(total)}</b></span><Button onClick={onClose}>Cancel</Button><Button kind="main" busy={busy} disabled={!on || gap.length > 0} onClick={() => send(false)}>Mark paid</Button></>}><div className="stack">
    {people.map((p) => <section key={p.id} className="pay-one"><div className="row"><Avatar size="small" name={p.name} /><span className="grow cut"><b>{p.name}</b><small className="soft" style={{ display: 'block' }}>{many(p.n, 'commission')} for {p.months.map((m) => monthName(m)).join(' and ')}</small></span><b className="money">{ngn(p.sum)}</b></div><Receipt paste file={shots[p.id] ?? null} onFile={(f) => setShots((s) => ({ ...s, [p.id]: f }))} label={people.length > 1 ? `Screenshot of ${p.name.split(' ')[0]}'s payment` : 'Screenshot of the payment'} /></section>)}
    <div className="grid2"><Text label="Day it was paid" type="date" max={todayIso()} value={on} onChange={setOn} /><Text label="Note (you can skip this)" value={note} onChange={setNote} /></div>
    <p className="faint">{track ? 'It shows in the payment tracker as a Commission for ' : 'It is logged as a Commission for '}{[...new Set(people.flatMap((p) => p.months))].map((m) => monthName(m)).join(' and ')}. No money is moved by this app.</p>
    {gap.length > 0 && (skip ? <Alert tone="warn" acts={<Button size="small" busy={busy} onClick={() => send(true)}>Mark paid without it</Button>}>The payment will show "No screenshot" until you add one.</Alert> : <p><button type="button" className="link" onClick={() => setSkip(true)}>I do not have the screenshot yet</button></p>)}
  </div></Dialog>
}
/** Adds the screenshot that was missing on the day. */
function AddShot({ row, onClose, onDone }: { row: any; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState<File | null>(null), [busy, act] = useAct(); usePasted(setF)
  return <Dialog title="Add the screenshot" text={`${row.person}, ${day(row.paid_at)}`} onClose={onClose} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="main" busy={busy} disabled={!f} onClick={() => act(async () => { const b = new FormData(); b.append('file', f!); await api('POST', `/api/commissions/${row.id}/screenshot`, b); paidStale(); onDone(); onClose() }, 'Screenshot saved')}>Save</Button></>}><Receipt paste file={f} onFile={setF} /></Dialog>
}
export function Commissions() {
  const [paying, setPaying] = useState<any[] | null>(null), [back, setBack] = useState<string[] | null>(null), [shot, setShot] = useState<any>(null)
  const [detail,show]=useState(''), source=detail.startsWith('Still')?'owed':detail.includes('all time')?'all':'month'
  usePage('Commissions'); const [q, put] = useParams(), mo = q.month ?? '', d = useGet<any>(`/api/commissions?source=${source}&month=${mo}`), [busy, act] = useAct(), [sel, setSel] = useState<Set<string>>(new Set())
  const pay = (ids: string[], paid: boolean) => { const L = (d.data?.rows ?? []).filter((r: any) => ids.includes(r.id) && (r.status === 'Paid') !== paid); if (!L.length) return; if (paid) setPaying(L); else setBack(L.map((r: any) => r.id)) }, done = () => { setSel(new Set()); void d.reload() }
  const unpay = (ids: string[]) => act(async () => { await api('POST', '/api/commissions/pay', { ids, paid: false }); paidStale(); done() }, 'Marked unpaid')
  const L = new Date(), months = Array.from({ length: 12 }, (_, i) => { const x = new Date(L.getFullYear(), L.getMonth() - i, 15); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}` })
  return <div className="page"><Load of={d}>{(x) => { const earned = x.people.reduce((n: number, p: any) => n + Number(p.earned), 0), paid = x.people.reduce((n: number, p: any) => n + Number(p.paid), 0), held = x.people.reduce((n: number, p: any) => n + Number(p.held), 0), unpaidRows = x.rows.filter((r: any) => r.status === 'Unpaid')
    return <><Head title="Commissions" text={`${ngn(x.rules.setter)} to the setter for every booked meeting that is held, and ${ngn(x.rules.leader)} to the setter leader${x.rules.leaderName ? ` (${x.rules.leaderName})` : ''} for every other setter's held meeting. Added on their own when a meeting is marked held.`}><Pick label="Month" value={x.month} options={months.map((m) => [m, monthName(m)])} onChange={(v) => put({ month: v })} /></Head>
      <div className="stack">{paying && <LogPay rows={paying} onClose={() => setPaying(null)} onDone={done} />}{shot && <AddShot row={shot} onClose={() => setShot(null)} onDone={done} />}{back && <Confirm title={back.length === 1 ? 'Mark this unpaid?' : `Mark ${back.length} unpaid?`} text="The payment is also taken out of the payment tracker. You can bring it back from its deleted records." yes="Mark unpaid" onClose={() => setBack(null)} onYes={() => unpay(back)} />}
        {detail && <Dialog title={detail} text={(source==='month'?monthName(x.month):'All months')+' · NGN · As of '+when(x.asOf)} onClose={()=>show('')}>
          <ul className="list" data-sensitive>{(x.source||x.rows).filter((r:any)=>detail==='Paid'?r.status==='Paid':detail==='Meetings held'?r.kind==='Booked the meeting':true).map((r:any)=><li className="wrap" key={r.id}>
            <span className="grow"><A className="link" to={'/r/meetings/'+r.meeting_id}>{r.title}</A><small>{r.person} · {r.kind} · {day(r.held_on)}</small></span><b>{ngn(r.amount)} · {r.status}</b></li>)}</ul>
        </Dialog>}
        <Figures onOpen={show} items={[{ label: `Earned in ${monthName(x.month)}`, value: ngn(earned) }, { label: 'Paid', value: ngn(paid) }, { label: 'Still to pay, every month', value: ngn(x.owed), note: x.owed ? 'Owed now' : 'Nothing owed' }, { label: 'Meetings held', value: num(held), note: monthName(x.month) }, { label: 'Earned, all time', value: ngn(x.ever) }]} />
        {!x.all && <p className="soft">These are your own commissions.</p>}
        {x.people.length > 0 && <div className="cols">
          <ChartCard className="s6" title={`Who earned what in ${monthName(x.month)}`} head={['Person', 'Held meetings', 'Leader share', 'Earned', 'Paid', 'To pay']} rows={x.people.map((p: any) => [p.name, num(p.held), num(p.led), ngn(p.earned), ngn(p.paid), ngn(p.unpaid)])}><Bars pct={false} rows={x.people.map((p: any) => ({ k: p.name ?? 'Unknown', n: Number(p.earned), value: ngn(p.earned) }))} /></ChartCard>
          <Card className="s6" title="To pay this month"><ul className="list">{x.people.map((p: any) => <li key={p.id}><Avatar size="small" name={p.name} /><span className="grow cut">{p.name}<small>{num(p.held)} held {p.held === 1 ? 'meeting' : 'meetings'}{p.led ? `, leader share on ${num(p.led)}` : ''}</small></span><b className={p.unpaid ? 'money-warn' : 'money'}>{p.unpaid ? ngn(p.unpaid) : 'Paid'}</b>{x.canPay && p.unpaid > 0 && <Button size="small" kind="main" busy={busy} onClick={() => pay(x.rows.filter((r: any) => r.user_id === p.id && r.status === 'Unpaid').map((r: any) => r.id), true)}>Pay</Button>}</li>)}</ul></Card>
        </div>}
        {x.months.length > 0 && <ChartCard title="Commissions by month" head={['Month', 'Held meetings', 'Earned', 'Paid']} rows={x.months.map((m: any) => [monthName(m.k), num(m.held), ngn(m.earned), ngn(m.paid)])}><Columns rows={x.months.map((m: any) => ({ k: m.k, n: Number(m.earned) }))} /></ChartCard>}
        <Card flush title={`Every commission in ${monthName(x.month)}`} acts={x.canPay && sel.size > 0 ? <span className="row"><Button size="small" kind="main" busy={busy} onClick={() => pay([...sel], true)}>Pay {num(sel.size)}</Button><Button size="small" busy={busy} onClick={() => pay([...sel], false)}>Mark unpaid</Button></span> : undefined}>
          {x.rows.length ? <Wide><table><thead><tr>{x.canPay && <th style={{ width: 40 }}><input type="checkbox" aria-label="Choose every unpaid one" checked={unpaidRows.length > 0 && unpaidRows.every((r: any) => sel.has(r.id))} onChange={(e) => setSel(e.target.checked ? new Set(unpaidRows.map((r: any) => r.id)) : new Set())} /></th>}<th>Held on</th><th>Meeting</th><th>Person</th><th>For</th><th className="num">Amount</th><th>Status</th><th>Marked held by</th>{x.canSet && <th />}</tr></thead><tbody>{x.rows.map((r: any) => <tr key={r.id}>{x.canPay && <td><input type="checkbox" aria-label={`Choose ${r.title}`} checked={sel.has(r.id)} onChange={() => { const n = new Set(sel); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); setSel(n) }} /></td>}<td>{day(r.held_on)}</td><td><A className="link" to={`/r/meetings/${r.meeting_id}`}>{r.title}</A>{r.note && <small className="faint" style={{ display: 'block' }}>{r.note}</small>}</td><td>{r.person}</td><td>{r.kind}</td><td className="num"><b>{ngn(r.amount)}</b></td><td>{x.canPay ? <button className="link" onClick={() => pay([r.id], r.status !== 'Paid')} title={r.status === 'Paid' ? 'Mark unpaid' : 'Mark paid'}><Tag tone={r.status === 'Paid' ? 'good' : 'warn'}>{r.status}</Tag></button> : <Tag tone={r.status === 'Paid' ? 'good' : 'warn'}>{r.status}</Tag>}{r.paid_at && <small className="faint" style={{ display: 'block' }}>{day(r.paid_at)}{r.payer ? `, ${r.payer}` : ''}</small>}{r.status === 'Paid' && r.payment_id && <small style={{ display: 'block' }}>{can('staff_payments', 1) && <A className="link" to={`/r/staff_payments/${r.payment_id}`}>See the payment</A>}{!r.shots && (x.canPay ? <button className="link" style={{ marginLeft: can('staff_payments', 1) ? 10 : 0 }} onClick={() => setShot(r)}>Add the screenshot</button> : null)}</small>}</td><td>{r.marked ?? ''}</td>{x.canSet && <td><button className="link" onClick={() => { if (confirm('Remove this commission? Use this only for a mistake.')) void act(async () => { await api('DELETE', `/api/commissions/${r.id}`); await d.reload() }, 'Removed') }}>Remove</button></td>}</tr>)}</tbody></table></Wide> : <Empty icon={Trophy} title="No commissions this month" text="When a meeting is marked held, the commissions show here on their own." />}
        </Card>
        <Rules x={x} reload={d.reload} />
      </div></> }}</Load></div>
}

function Rules({ x, reload }: { x: any; reload: () => void }) {
  const [v, setV] = useState({ setter: String(x.rules.setter), leader: String(x.rules.leader), leaderId: x.rules.leaderId ?? '' }), [busy, act] = useAct()
  if (!x.canSet) return null
  return <Card title="How commissions are worked out" text="New amounts apply to meetings marked held from now on. Earlier commissions keep their amount."><div className="grid3">
    <label className="field"><span className="lab">Setter, per held meeting (₦)</span><input className="in" inputMode="numeric" value={v.setter} onChange={(e) => setV({ ...v, setter: e.target.value.replace(/\D/g, '') })} /></label>
    <label className="field"><span className="lab">Setter leader, per held meeting (₦)</span><input className="in" inputMode="numeric" value={v.leader} onChange={(e) => setV({ ...v, leader: e.target.value.replace(/\D/g, '') })} /><small className="soft">{Number(v.setter) ? `${Math.round((Number(v.leader) / Number(v.setter)) * 100)}% of the setter's` : ''}</small></label>
    <label className="field"><span className="lab">Setter leader</span><Pick label="Setter leader" any="Nobody" value={v.leaderId} options={x.rules.staff.map((s: any) => [s.id, s.badge ? `${s.name} (${s.badge})` : s.name])} onChange={(id) => setV({ ...v, leaderId: id })} /></label>
  </div><div className="row mt"><Button kind="main" busy={busy} onClick={() => act(async () => { await api('PUT', '/api/commissions/rules', { setter: Number(v.setter) || 0, leader: Number(v.leader) || 0, leaderId: v.leaderId || null }); reload() }, 'Saved')}>Save</Button></div></Card>
}
