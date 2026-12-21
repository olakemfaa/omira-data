// Appointment setters: the bar of things that cannot wait (on every page), Held / Not held on meetings,
// the scoreboard everyone sees with monthly awards, and commissions on held meetings.
import { LEADER_BADGE } from '../../shared/schema.ts'
import { useState, type ReactNode } from 'react'
import { AlarmClock, CalendarCheck, CalendarClock, Check as Tick, Crown, Medal, Phone, Trophy, Users, X } from 'lucide-react'
import { gradeOf } from '../../shared/schema.ts'
import { api, can, day, monthName, ngn, num, stale, time, useAct, useGet, useParams, usePage, when } from './lib.ts'
import { A, Avatar, Badge, Button, Card, Dialog, Empty, Figures, Head, Load, Pick, Seg, Tag, Wide, type Fig } from './ui.tsx'
import { Bars, ChartCard, Columns, Line } from './charts.tsx'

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

/** The bar on every page: late callbacks, meetings about to start, meetings waiting for a result, and (for leaders) the team's late callbacks. It stays until each is done. */
export function AlertBar() {
  const on = can('followups', 1) || can('meetings', 1), d = useGet<any>(on ? '/api/alerts' : null, 30), x = d.data
  if (!x) return null
  const now = Date.now(), due = x.callbacks.filter((c: any) => Date.parse(c.due_at) <= now), next = x.callbacks.filter((c: any) => Date.parse(c.due_at) > now), close = x.meetings.filter((m: any) => Date.parse(m.starts_at) - now <= 60 * 60_000)
  const rows: ReactNode[] = []
  if (due.length) { const first = due[0], late = Math.round((now - Date.parse(first.due_at)) / 60_000); rows.push(<div key="due" className="must-row bad"><AlarmClock size={19} /><span className="grow"><b>{x.late === 1 ? `Callback ${late >= 5 ? 'late' : 'due now'}: ${first.business_name ?? 'a lead'}` : `${num(x.late)} callbacks are due or late`}</b><small>{x.late === 1 ? `${first.reason ?? ''} Due ${time(first.due_at)}.` : `The oldest was due ${when(first.due_at)}.`} Call now. The dialer brings them first.</small></span>{can('dialer', 3) && <A className="btn small main" to="/sales/dialer"><Phone size={15} />Call now</A>}<A className="link" to="/r/followups?f.owner_id=me&f.status=Open">See them</A></div>) }
  for (const c of next.slice(0, 2)) rows.push(<div key={c.id} className="must-row warn"><AlarmClock size={19} /><span className="grow"><b>Callback at {time(c.due_at)}: {c.business_name ?? 'a lead'}</b><small>{c.reason}</small></span><A className="link" to="/sales/dialer">Open the dialer</A></div>)
  for (const m of close) rows.push(<div key={m.id} className={`must-row ${Date.parse(m.starts_at) - now <= 15 * 60_000 ? 'bad' : 'warn'}`}><CalendarClock size={19} /><span className="grow"><b>Meeting {Date.parse(m.starts_at) <= now ? 'now' : `at ${time(m.starts_at)}, ${soon(m.starts_at)}`}: {m.title}</b><small>{[m.contact_name && `With ${m.contact_name}`, m.theirs].filter(Boolean).join('. ')}</small></span>{m.link && <a className="btn small main" href={m.link} target="_blank" rel="noopener noreferrer">Join</a>}<A className="link" to={`/r/meetings/${m.id}`}>Open</A></div>)
  for (const m of x.unsure.slice(0, 3)) rows.push(<div key={m.id} className="must-row info"><CalendarCheck size={19} /><span className="grow"><b>Was the meeting with {m.contact_name || m.title} held?</b><small>{m.title}, {when(m.starts_at)}. Your answer pays the commission.</small></span><HeldButtons m={m} small /></div>)
  if (x.unsure.length > 3) rows.push(<div key="more" className="must-row info"><CalendarCheck size={19} /><span className="grow"><b>{num(x.unsure.length - 3)} more meetings need held or not held</b></span><A className="link" to="/sales/calendar?view=list&f.status=Scheduled">See them</A></div>)
  for (const t of x.team.slice(0, 3)) rows.push(<div key={'t' + t.id} className="must-row warn"><Users size={19} /><span className="grow"><b>{t.name} has {num(t.n)} late {t.n === 1 ? 'callback' : 'callbacks'}</b><small>The oldest was due {when(t.oldest)}.</small></span><A className="link" to={`/r/followups?f.status=Open${t.id ? `&f.owner_id=${t.id}` : ''}`}>See them</A></div>)
  if (!rows.length) return null
  return <section className="must" aria-label="Needs doing now" role="region">{rows}</section>
}

/** Every meeting today, on the dashboard. */
export function TodayMeetings({ rows }: { rows: any[] }) {
  const now = Date.now()
  return <Card title={<span className="row"><CalendarClock size={18} />{rows.length === 1 ? 'A meeting today' : `${rows.length} meetings today`}</span>} acts={<A to="/sales/calendar" className="link">Calendar</A>}><ul className="list">{rows.map((m) => { const end = Date.parse(m.starts_at) + (Number(m.minutes) || 30) * 60_000, open = ['Scheduled', 'Confirmed'].includes(m.status); return <li key={m.id}><b className="meet-time">{time(m.starts_at)}</b><span className="grow cut"><A to={`/r/meetings/${m.id}`} className="link">{m.title}</A><small>{[m.contact_name && `with ${m.contact_name}`, m.setter && `booked by ${m.setter}`, m.mode].filter(Boolean).join(', ')}</small></span>{open && end <= now ? <HeldButtons m={m} small /> : open ? <Tag tone={Date.parse(m.starts_at) - now <= 60 * 60_000 ? 'warn' : 'info'}>{Date.parse(m.starts_at) <= now ? 'Now' : soon(m.starts_at)}</Tag> : <Tag v={m.status} />}</li> })}</ul></Card>
}

// ---------- the scoreboard ----------
const COLS: [string, string, (r: any) => string][] = [['dials', 'Calls', (r) => num(r.dials)], ['spoken', 'Spoken to', (r) => num(r.spoken)], ['dms', 'Decision makers', (r) => num(r.dms)], ['dm_names', 'DM names', (r) => num(r.dm_names)], ['emails', 'Emails', (r) => num(r.emails)], ['callbacks', 'Callbacks', (r) => num(r.callbacks)], ['bookings', 'Booked', (r) => num(r.bookings)], ['held', 'Held', (r) => num(r.held)], ['missed', 'Not held', (r) => num(r.missed)], ['showRate', 'Show rate', (r) => (r.showRate === null ? '' : `${r.showRate}%`)], ['bookingRate', 'Booking rate', (r) => (r.bookingRate === null ? '' : `${r.bookingRate}%`)], ['perBooking', 'Calls per booking', (r) => num(r.perBooking)], ['talk', 'Talk minutes', (r) => num(r.talk)]]
const PERIODS: [string, string][] = [['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['last_month', 'Last month'], ['90', '90 days'], ['all', 'All time']]
const PLACE = ['var(--gold, #c99a06)', 'var(--silver, #8a8f98)', 'var(--bronze, #a5622b)']

export function Scoreboard() {
  usePage('Setter scoreboard'); const [q, put] = useParams(), p = q.period ?? 'month', d = useGet<any>(`/api/scoreboard?period=${p}`, 120), [sort, setSort] = useState('')
  return <div className="page"><Head title={<span className="row"><Trophy size={24} />Setter scoreboard</span>} text="Every setter's calls, deliverables and meetings. Meetings held count most, then meetings booked, then calls." />
    <div style={{ marginBottom: 16 }}><Seg label="Period" value={p} onChange={(v) => put({ period: v })} options={PERIODS} /></div>
    <Load of={d}>{(x) => { const t = x.total, rows = sort ? [...x.rows].sort((a: any, b: any) => (b[sort] ?? -1) - (a[sort] ?? -1)) : x.rows, top = x.rows.filter((r: any) => r.held || r.bookings || r.dials).slice(0, 3)
      const figs: Fig[] = [{ label: 'Calls', value: num(t.dials ?? 0), note: t.connectRate !== null ? `${t.connectRate}% answered` : undefined }, { label: 'Decision makers reached', value: num(t.dms ?? 0) }, { label: 'DM names got', value: num(t.dm_names ?? 0) }, { label: 'Emails got', value: num(t.emails ?? 0) }, { label: 'Callbacks set', value: num(t.callbacks ?? 0) }, { label: 'Meetings booked', value: num(t.bookings ?? 0), note: t.bookingRate !== null ? `${t.bookingRate}% of calls` : undefined }, { label: 'Meetings held', value: num(t.held ?? 0), note: t.showRate !== null ? `${t.showRate}% showed up` : t.waiting ? `${num(t.waiting)} waiting for an answer` : undefined }]
      return <div className="stack">
        <Figures items={figs} />
        {!x.rows.length ? <Card><Empty icon={Trophy} title="No setters yet" text="Setters show here once they have an account with the Appointment setter job." /></Card> : <>
          {top.length > 0 && <div className="podium">{top.map((r: any, i: number) => <section key={r.id} className={`card place p${i + 1}`}><span className="place-no" style={{ color: PLACE[i] }}>{i === 0 ? <Crown size={26} /> : <Medal size={24} />}<b>{i + 1}</b></span><Avatar name={r.name} src={r.avatar} size="big" /><b className="place-name">{r.name}</b><Badge userId={r.id} v={r.leader ? LEADER_BADGE : null} /><div className="place-nums"><span><b>{num(r.held)}</b>held</span><span><b>{num(r.bookings)}</b>booked</span><span><b>{num(r.dials)}</b>calls</span></div></section>)}</div>}
          <Card flush title="Leaderboard" text="Choose a heading to rank by it."><Wide><table className="score"><thead><tr><th>#</th><th>Setter</th>{COLS.map(([k, l]) => <th key={k} className="num"><button className={sort === k ? 'on' : ''} onClick={() => setSort(sort === k ? '' : k)}>{l}</button></th>)}</tr></thead><tbody>{rows.map((r: any, i: number) => <tr key={r.id}><td className="num">{i + 1}</td><td><span className="row" style={{ gap: 8 }}><Avatar name={r.name} src={r.avatar} size="small" /><b>{r.name}</b><Badge userId={r.id} v={r.leader ? LEADER_BADGE : null} /></span></td>{COLS.map(([k, , f]) => <td key={k} className={`num ${sort === k ? 'on' : ''}`}>{f(r)}</td>)}</tr>)}</tbody></table></Wide></Card>
          <div className="cols">
            <ChartCard className="s6" title="Meetings booked and held" head={['Setter', 'Booked', 'Held']} rows={x.rows.map((r: any) => [r.name, num(r.bookings), num(r.held)])}><Bars pct={false} rows={x.rows.map((r: any) => ({ k: r.name, n: r.bookings, label: `${num(r.bookings)} booked, ${num(r.held)} held` }))} /></ChartCard>
            <ChartCard className="s6" title="Calls" head={['Setter', 'Calls', 'Spoken to']} rows={x.rows.map((r: any) => [r.name, num(r.dials), num(r.spoken)])}><Bars pct={false} rows={x.rows.map((r: any) => ({ k: r.name, n: r.dials }))} /></ChartCard>
            <ChartCard className="s6" title="Deliverables, the whole team" head={['Deliverable', 'Count']} rows={[['Meetings booked', num(t.bookings)], ['Callbacks', num(t.callbacks)], ["Decision makers' names", num(t.dm_names)], ['Emails', num(t.emails)]]}><Bars pct={false} rows={[{ k: 'Meetings booked', n: t.bookings ?? 0 }, { k: 'Callbacks', n: t.callbacks ?? 0 }, { k: "Decision makers' names", n: t.dm_names ?? 0 }, { k: 'Emails', n: t.emails ?? 0 }]} /></ChartCard>
            <ChartCard className="s6" title="Emails and DM names by setter" head={['Setter', 'Emails', 'DM names', 'Decision makers']} rows={x.rows.map((r: any) => [r.name, num(r.emails), num(r.dm_names), num(r.dms)])}><Bars pct={false} rows={x.rows.map((r: any) => ({ k: r.name, n: r.emails + r.dm_names, label: `${num(r.emails)} emails, ${num(r.dm_names)} names` }))} /></ChartCard>
            {x.days.length > 1 && <ChartCard className="s12" title="Calls each day" head={['Day', 'Calls', 'Spoken to', 'Booked']} rows={x.days.map((r: any) => [day(r.day), num(r.dials), num(r.spoken), num(r.bookings)])}><Line keys={x.days.map((r: any) => r.day)} series={[{ name: 'Calls', values: x.days.map((r: any) => r.dials) }, { name: 'Spoken to', values: x.days.map((r: any) => r.spoken) }]} /></ChartCard>}
          </div>
        </>}
        <Awards months={x.months} />
      </div> }}</Load></div>
}

function Awards({ months }: { months: any[] }) {
  const [now, ...past] = months, shown = past.filter((m) => m.awards.some((a: any) => a.who.length))
  return <>
    {now && <Card title={<span className="row"><Trophy size={18} />{now.label} awards so far</span>} text="The winners for the month. They are final on the last day of the month.">{now.awards.some((a: any) => a.who.length) ? <div className="awards">{now.awards.map((a: any) => <div key={a.k} className={`award ${a.who.length ? '' : 'none'}`}><Trophy size={20} /><span>{a.title}</span><b>{a.who.length ? a.who.join(', ') : 'Nobody yet'}</b>{a.who.length > 0 && <small>{num(a.n)} {a.unit}</small>}</div>)}</div> : <p className="soft">No calls yet this month. The first winners show here after the first calls.</p>}</Card>}
    {shown.length > 0 && <Card title="Past months" text="Who won each award.">{shown.map((m) => <div key={m.month} className="hall"><b>{m.label}</b><div className="awards small">{m.awards.filter((a: any) => a.who.length).map((a: any) => <div key={a.k} className="award"><Medal size={16} /><span>{a.title}</span><b>{a.who.join(', ')}</b><small>{num(a.n)} {a.unit}</small></div>)}</div></div>)}</Card>}
    {months.length > 0 && <ChartCard title="Meetings held each month" head={['Month', 'Calls', 'Booked', 'Held']} rows={[...months].reverse().map((m) => [m.label, num(m.total.dials ?? 0), num(m.total.bookings ?? 0), num(m.total.held ?? 0)])}><Columns rows={[...months].reverse().map((m) => ({ k: m.month, n: m.total.held ?? 0 }))} /></ChartCard>}
  </>
}

// ---------- commissions ----------
export function Commissions() {
  const [detail,show]=useState(''), source=detail.startsWith('Still')?'owed':detail.includes('all time')?'all':'month'
  usePage('Commissions'); const [q, put] = useParams(), mo = q.month ?? '', d = useGet<any>(`/api/commissions?source=${source}&month=${mo}`), [busy, act] = useAct(), [sel, setSel] = useState<Set<string>>(new Set())
  const pay = (ids: string[], paid: boolean) => act(async () => { await api('POST', '/api/commissions/pay', { ids, paid }); setSel(new Set()); await d.reload() }, paid ? 'Marked paid' : 'Marked unpaid')
  const L = new Date(), months = Array.from({ length: 12 }, (_, i) => { const x = new Date(L.getFullYear(), L.getMonth() - i, 15); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}` })
  return <div className="page"><Load of={d}>{(x) => { const earned = x.people.reduce((n: number, p: any) => n + Number(p.earned), 0), paid = x.people.reduce((n: number, p: any) => n + Number(p.paid), 0), held = x.people.reduce((n: number, p: any) => n + Number(p.held), 0), unpaidRows = x.rows.filter((r: any) => r.status === 'Unpaid')
    return <><Head title="Commissions" text={`${ngn(x.rules.setter)} to the setter for every booked meeting that is held, and ${ngn(x.rules.leader)} to the setter leader${x.rules.leaderName ? ` (${x.rules.leaderName})` : ''} for every other setter's held meeting. Added on their own when a meeting is marked held.`}><Pick label="Month" value={x.month} options={months.map((m) => [m, monthName(m)])} onChange={(v) => put({ month: v })} /></Head>
      <div className="stack">
        {detail && <Dialog title={detail} text={(source==='month'?monthName(x.month):'All months')+' · NGN · As of '+when(x.asOf)} onClose={()=>show('')}>
          <ul className="list" data-sensitive>{(x.source||x.rows).filter((r:any)=>detail==='Paid'?r.status==='Paid':detail==='Meetings held'?r.kind==='Booked the meeting':true).map((r:any)=><li className="wrap" key={r.id}>
            <span className="grow"><A className="link" to={'/r/meetings/'+r.meeting_id}>{r.title}</A><small>{r.person} · {r.kind} · {day(r.held_on)}</small></span><b>{ngn(r.amount)} · {r.status}</b></li>)}</ul>
        </Dialog>}
        <Figures onOpen={show} items={[{ label: `Earned in ${monthName(x.month)}`, value: ngn(earned) }, { label: 'Paid', value: ngn(paid) }, { label: 'Still to pay, every month', value: ngn(x.owed), note: x.owed ? 'Owed now' : 'Nothing owed' }, { label: 'Meetings held', value: num(held), note: monthName(x.month) }, { label: 'Earned, all time', value: ngn(x.ever) }]} />
        {!x.all && <p className="soft">These are your own commissions.</p>}
        {x.people.length > 0 && <div className="cols">
          <ChartCard className="s6" title={`Who earned what in ${monthName(x.month)}`} head={['Person', 'Held meetings', 'Leader share', 'Earned', 'Paid', 'To pay']} rows={x.people.map((p: any) => [p.name, num(p.held), num(p.led), ngn(p.earned), ngn(p.paid), ngn(p.unpaid)])}><Bars pct={false} rows={x.people.map((p: any) => ({ k: p.name ?? 'Unknown', n: Number(p.earned), label: ngn(p.earned) }))} /></ChartCard>
          <Card className="s6" title="To pay this month"><ul className="list">{x.people.map((p: any) => <li key={p.id}><Avatar size="small" name={p.name} /><span className="grow cut">{p.name}<small>{num(p.held)} held {p.held === 1 ? 'meeting' : 'meetings'}{p.led ? `, leader share on ${num(p.led)}` : ''}</small></span><b className={p.unpaid ? 'money-warn' : 'money'}>{p.unpaid ? ngn(p.unpaid) : 'Paid'}</b>{x.canPay && p.unpaid > 0 && <Button size="small" busy={busy} onClick={() => pay(x.rows.filter((r: any) => r.user_id === p.id && r.status === 'Unpaid').map((r: any) => r.id), true)}>Mark paid</Button>}</li>)}</ul></Card>
        </div>}
        {x.months.length > 0 && <ChartCard title="Commissions by month" head={['Month', 'Held meetings', 'Earned', 'Paid']} rows={x.months.map((m: any) => [monthName(m.k), num(m.held), ngn(m.earned), ngn(m.paid)])}><Columns rows={x.months.map((m: any) => ({ k: m.k, n: Number(m.earned) }))} /></ChartCard>}
        <Card flush title={`Every commission in ${monthName(x.month)}`} acts={x.canPay && sel.size > 0 ? <span className="row"><Button size="small" kind="main" busy={busy} onClick={() => pay([...sel], true)}>Mark {num(sel.size)} paid</Button><Button size="small" busy={busy} onClick={() => pay([...sel], false)}>Mark unpaid</Button></span> : undefined}>
          {x.rows.length ? <Wide><table><thead><tr>{x.canPay && <th style={{ width: 40 }}><input type="checkbox" aria-label="Choose every unpaid one" checked={unpaidRows.length > 0 && unpaidRows.every((r: any) => sel.has(r.id))} onChange={(e) => setSel(e.target.checked ? new Set(unpaidRows.map((r: any) => r.id)) : new Set())} /></th>}<th>Held on</th><th>Meeting</th><th>Person</th><th>For</th><th className="num">Amount</th><th>Status</th><th>Marked held by</th>{x.canSet && <th />}</tr></thead><tbody>{x.rows.map((r: any) => <tr key={r.id}>{x.canPay && <td><input type="checkbox" aria-label={`Choose ${r.title}`} checked={sel.has(r.id)} onChange={() => { const n = new Set(sel); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); setSel(n) }} /></td>}<td>{day(r.held_on)}</td><td><A className="link" to={`/r/meetings/${r.meeting_id}`}>{r.title}</A>{r.note && <small className="faint" style={{ display: 'block' }}>{r.note}</small>}</td><td>{r.person}</td><td>{r.kind}</td><td className="num"><b>{ngn(r.amount)}</b></td><td>{x.canPay ? <button className="link" onClick={() => pay([r.id], r.status !== 'Paid')} title={r.status === 'Paid' ? 'Mark unpaid' : 'Mark paid'}><Tag tone={r.status === 'Paid' ? 'good' : 'warn'}>{r.status}</Tag></button> : <Tag tone={r.status === 'Paid' ? 'good' : 'warn'}>{r.status}</Tag>}{r.paid_at && <small className="faint" style={{ display: 'block' }}>{day(r.paid_at)}{r.payer ? `, ${r.payer}` : ''}</small>}</td><td>{r.marked ?? ''}</td>{x.canSet && <td><button className="link" onClick={() => { if (confirm('Remove this commission? Use this only for a mistake.')) void act(async () => { await api('DELETE', `/api/commissions/${r.id}`); await d.reload() }, 'Removed') }}>Remove</button></td>}</tr>)}</tbody></table></Wide> : <Empty icon={Trophy} title="No commissions this month" text="When a meeting is marked held, the commissions show here on their own." />}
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
