// The Nigerian team in one place: everybody's picture and how to reach them, and, for the people allowed, each person's salary and level.
import { useState } from 'react'
import { Cake, Mail, MessageCircle, Phone } from 'lucide-react'
import { TIERS } from '../../shared/schema.ts'
import { api, can, day, go, isAdmin, ngn, num, stale, usd, useAct, useGet } from './lib.ts'
import { Avatar, Badge, Button, Card, Dialog, Empty, Field, Figures, Load, Pick, Tag, Text } from './ui.tsx'
import { Ring } from './charts.tsx'
import { SetRate } from './money.tsx'

const TONE: Record<string, any> = { Executive: 'good', Commander: 'info', Agent: 'idle' }
const wa = (p: string) => `https://wa.me/${String(p).replace(/\D/g, '').replace(/^0/, '234')}`
const Level = ({ v }: { v?: string | null }) => (v ? <Tag tone={TONE[v]}>{v}</Tag> : null)

/** One person's monthly salary in naira, with the dollars it comes to at the current rate, and their level. */
export function PayLevel({ row, reload }: { row: any; reload: () => void }) {
  const admin = isAdmin(), setPay = can('staff_payments', 3), fx = useGet<any>('/api/rate', 600), R = fx.data?.rate as number | undefined, [edit, setEdit] = useState(false), [rate, setRate] = useState(false)
  const N = row.pay_ngn ?? (row.pay_usd && R ? Math.round(row.pay_usd * R) : null), D = row.pay_ngn && R ? Math.round((row.pay_ngn / R) * 100) / 100 : row.pay_usd ?? null
  const sees = row.pay_ngn !== undefined || row.pay_usd !== undefined; if (!admin && !sees) return null
  return <Card title="Salary and level" text="Everybody is paid monthly." acts={(admin || setPay) && <Button size="small" onClick={() => setEdit(true)}>{N ? 'Change' : 'Set salary'}</Button>}>
    <div className="row wrap" style={{ gap: 28, alignItems: 'flex-end' }}>
      <span><span className="soft" style={{ display: 'block' }}>Level</span>{row.tier ? <Level v={row.tier} /> : <span className="faint">Not set</span>}</span>
      {sees && <span><span className="soft" style={{ display: 'block' }}>Monthly salary</span><b className="money" style={{ font: '700 24px var(--head)' }}>{N ? ngn(N) : 'Not set'}</b></span>}
      {sees && D && R && <span><span className="soft" style={{ display: 'block' }}>In dollars, at {num(R)}{fx.data?.manual ? ' (your rate)' : ' (live rate)'}</span><b className="money" style={{ font: '600 18px var(--head)' }}>{usd(D)}</b></span>}
      {can('payroll', 3) && <Button size="small" kind="plain" onClick={() => setRate(true)}>Change the rate</Button>}
    </div>
    {edit && <EditPay row={row} rate={R} onClose={() => setEdit(false)} done={() => { setEdit(false); reload(); stale('/api/r/staff', '/api/team-directory', '/api/payroll') }} />}
    {rate && <SetRate now={R} manual={fx.data?.manual} onClose={() => { setRate(false); void fx.reload() }} />}
  </Card>
}

/** Type the salary in naira, or in dollars to have the naira worked out. It is kept in naira, so it does not move when the rate does. */
function EditPay({ row, rate, onClose, done }: { row: any; rate?: number; onClose: () => void; done: () => void }) {
  const admin = isAdmin(), setPay = can('staff_payments', 3), N0 = row.pay_ngn ?? (row.pay_usd && rate ? Math.round(row.pay_usd * rate) : null), [n, setN] = useState(N0 ? String(N0) : ''), [d, setD] = useState(N0 && rate ? String(Math.round((N0 / rate) * 100) / 100) : ''), [tier, setTier] = useState<string>(row.tier ?? ''), [busy, act] = useAct()
  const typeD = (v: string) => { setD(v); setN(rate && Number(v) ? String(Math.round(Number(v) * rate)) : '') }, typeN = (v: string) => { setN(v); setD(rate && Number(v) ? String(Math.round((Number(v) / rate) * 100) / 100) : '') }
  const save = () => act(async () => { const b: any = {}; if (setPay) b.pay_ngn = n === '' ? null : Math.round(Number(n)); if (admin) b.tier = tier || null; await api('PATCH', `/api/r/staff/${row.id}`, b); done() }, 'Saved')
  return <Dialog title={`${row.name}: salary and level`} text="Paid monthly, in naira. You can also type dollars and the naira fills in at the current rate." onClose={onClose} foot={<Button kind="main" busy={busy} disabled={n !== '' && !(Number(n) >= 0)} onClick={() => void save()}>Save</Button>}>
    <div className="stack">
      {setPay && <div className="grid2"><Text label="Monthly salary in naira" type="number" inputMode="decimal" value={n} onChange={typeN} help="This is what is saved." /><Text label="Monthly salary in dollars" type="number" inputMode="decimal" value={d} onChange={typeD} disabled={!rate} help={rate ? `At ${num(rate)} naira for a dollar.` : 'The rate is not known yet.'} /></div>}
      {admin && <Field label="Level" help="Levels identify roles. The team directory keeps private details visible only to their owner and admins.">{(id) => <Pick id={id} any="Not set" value={tier} options={TIERS} onChange={setTier} />}</Field>}
    </div>
  </Dialog>
}

/** Today's birthdays on the team, with their picture, for everybody: the person sees a message for them, the rest are asked to wish them well. */
export function Birthdays() {
  const d = useGet<any>('/api/birthdays', 900), x = d.data; if (!x?.today?.length && !x?.soon?.length) return null
  const when = (n: number) => (n === 1 ? 'tomorrow' : new Date(Date.now() + n * 864e5).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'Africa/Lagos' }))
  return <section className="bday-wrap" aria-label="Birthdays">
    {x.today.map((p: any) => <div key={p.id} className="bday" role="status">
      <Avatar size="big" name={p.name} src={p.photo} />
      <div className="grow" style={{ minWidth: 0 }}>
        <h2 className="bday-title">{p.me ? `Happy birthday, ${p.first}!` : `Today is ${p.name}'s birthday!`}</h2>
        <p>{p.me ? 'The whole Omira team is celebrating you today. Have a wonderful day.' : `Everybody, wish ${p.first} a happy birthday today.${p.job_title ? ` ${p.first} is our ${String(p.job_title).toLowerCase()}.` : ''}`}</p>
        {!p.me && <div className="row wrap" style={{ gap: 8, marginTop: 10 }}>{p.whatsapp && <a className="btn small main" href={`${wa(p.whatsapp)}?text=${encodeURIComponent(`Happy birthday ${p.first}! Wishing you a wonderful year. From the Omira team`)}`} target="_blank" rel="noreferrer"><MessageCircle size={15} aria-hidden />Wish {p.first} on WhatsApp</a>}{p.user_id && can('chat', 1) && <Button size="small" onClick={() => go('/chat')}>Say it in the team chat</Button>}</div>}
      </div>
      <Cake className="bday-icon" size={44} strokeWidth={1.6} aria-hidden />
    </div>)}
    {x.soon.length > 0 && <p className="soft bday-soon"><Cake size={15} aria-hidden /> Coming up: {x.soon.map((p: any) => `${p.first} ${when(p.in)}`).join(', ')}.</p>}
  </section>
}

/** A job title from the list, or "Add new role", which keeps the new one for next time. */
export function JobPick({ value, onChange, label = 'Job title' }: { value: string; onChange: (v: string) => void; label?: string }) {
  const d = useGet<any>('/api/job-titles', 300), [adding, setAdding] = useState(false), [name, setName] = useState(''), [busy, act] = useAct(), rows: string[] = d.data?.rows ?? [], NEW = '+ Add new role'
  const opts = [...(value && !rows.includes(value) ? [value] : []), ...rows, ...(can('staff', 3) ? [NEW] : [])]
  const add = () => act(async () => { const r = await api('POST', '/api/job-titles', { name }); stale('/api/job-titles'); await d.reload(); onChange(r.name); setAdding(false); setName('') }, 'Role added')
  return <Field label={label} help={adding ? 'It is kept, so it is in the list next time.' : undefined}>{(id) => adding ? <div className="row" style={{ gap: 8 }}><input id={id} className="in" style={{ flex: 1, minWidth: 0 }} autoFocus value={name} placeholder="For example: Team lead, Sales" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (name.trim().length >= 2) void add() } }} /><Button size="small" kind="main" busy={busy} disabled={name.trim().length < 2} onClick={() => void add()}>Add</Button><Button size="small" onClick={() => setAdding(false)}>Cancel</Button></div> : <Pick id={id} any="Choose" value={value} options={opts} onChange={(v) => (v === NEW ? setAdding(true) : onChange(v))} />}</Field>
}

/** The job title on somebody's staff page. */
export function JobCard({ row, reload }: { row: any; reload: () => void }) {
  const [busy, act] = useAct(); if (!can('staff', 3)) return null
  return <Card title="Job" text={row.kind ?? undefined}><div style={{ maxWidth: 360 }} aria-busy={busy}><JobPick value={row.job_title ?? ''} onChange={(job_title) => void act(async () => { await api('PATCH', `/api/r/staff/${row.id}`, { job_title }); reload(); stale('/api/r/staff', '/api/team-directory', '/api/job-titles') }, 'Saved')} /></div></Card>
}

/** Everybody on the team, with their picture, phone, WhatsApp and email. Home addresses and salaries show only to the people allowed to see them. */
export function Everyone() {
  const d = useGet<any>('/api/team-directory', 60), [find, setFind] = useState(''), [open, setOpen] = useState<string | null>(null)
  return <Load of={d}>{(x) => {
    const f = find.trim().toLowerCase(), rows: any[] = x.rows.filter((p: any) => !f || [p.name, p.job_title, p.city, p.state, p.tier, p.badge, p.department].some((v) => String(v ?? '').toLowerCase().includes(f))), sel = x.rows.find((p: any) => p.id === open)
    const by = (k: string, none: string) => Object.entries(x.rows.reduce((m: Record<string, number>, p: any) => { const v = p[k] || none; m[v] = (m[v] ?? 0) + 1; return m }, {})).map(([k, n]) => ({ k, n: n as number })).sort((a, b) => b.n - a.n), paid = x.rows.filter((p: any) => p.pay_ngn > 0)
    if (!x.rows.length) return <Empty title="Nobody on the team yet" text="People show here once their account is accepted." />
    return <div className="stack">
      <Figures items={[{ label: 'On the team', value: num(x.rows.length) }, ...TIERS.map((t) => ({ label: t + 's', value: num(x.rows.filter((p: any) => p.tier === t).length) })), { label: 'No level yet', value: num(x.rows.filter((p: any) => !p.tier).length) }, ...(paid.length ? [{ label: 'Salaries you can see, a month', value: <span className="money">{ngn(paid.reduce((n: number, p: any) => n + Number(p.pay_ngn), 0))}</span>, note: `${usd(Math.round(paid.reduce((n: number, p: any) => n + Number(p.pay_usd ?? 0), 0)))} in dollars` }] : [])]} />
      <details><summary className="link" style={{ cursor: 'pointer' }}>Charts of the team</summary><div className="cols mt"><Card className="s4" title="By level"><Ring size={130} rows={by('tier', 'No level yet')} /></Card><Card className="s4" title="By department"><Ring size={130} rows={by('department', 'Not given')} /></Card><Card className="s4" title="By job"><Ring size={130} rows={by('job_title', 'Not given')} /></Card></div></details>
      <div style={{ maxWidth: 360 }}><Text label="Find someone" type="search" value={find} onChange={setFind} placeholder="Name, job or level" /></div>
      <div className="people-grid">{rows.map((p) => <button key={p.id} className="person-card" onClick={() => setOpen(p.id)}><Avatar size="big" name={p.name} src={p.photo} /><b>{p.name}</b><span className="row wrap" style={{ gap: 6, justifyContent: 'center' }}><Level v={p.tier} /><Badge v={p.badge} userId={p.user_id} /></span><small className="soft">{[p.job_title, p.department].filter(Boolean).join(', ')}</small></button>)}</div>
      {!rows.length && <p className="soft">Nobody matches that.</p>}
      {sel && <Profile p={sel} rate={x.rate} admin={x.admin} onClose={() => setOpen(null)} reload={() => void d.reload()} />}
    </div>
  }}</Load>
}

function Profile({ p, rate, admin, onClose, reload }: { p: any; rate?: number; admin: boolean; onClose: () => void; reload: () => void }) {
  const [edit, setEdit] = useState(false), line = (label: string, v: any) => v ? <div><span className="soft" style={{ display: 'block' }}>{label}</span>{v}</div> : null
  return <Dialog side title={<span className="row wrap" style={{ gap: 8 }}>{p.name}<Level v={p.tier} /><Badge v={p.badge} userId={p.user_id} /></span>} text={[p.job_title, p.department].filter(Boolean).join(', ') || undefined} onClose={onClose}>
    <div className="stack">
      <div style={{ textAlign: 'center' }}><Avatar size="big" name={p.name} src={p.photo} /></div>
      <div className="row wrap" style={{ gap: 8 }}>{p.phone && <a className="btn small" href={`tel:${p.phone}`}><Phone size={15} aria-hidden />Call</a>}{(p.whatsapp || p.phone) && <a className="btn small" href={wa(p.whatsapp || p.phone)} target="_blank" rel="noreferrer"><MessageCircle size={15} aria-hidden />WhatsApp</a>}{p.email && <a className="btn small" href={`mailto:${p.email}`}><Mail size={15} aria-hidden />Email</a>}</div>
      <p className="soft">{p.status}</p><div className="grid2" data-sensitive>{line('Phone', p.phone)}{line('WhatsApp', p.whatsapp && p.whatsapp !== p.phone ? p.whatsapp : null)}{line('Email', p.email)}{line('State', p.state)}{p.city !== undefined && line('City or town', p.city)}{line('Birthday', p.birthday ? new Date(`2000-${p.birthday}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }) : null)}{line('With Omira since', p.start_date ? day(p.start_date) : null)}</div>
      {p.address !== undefined && <Card title="Home address">{p.address ? <p data-sensitive>{p.address}{p.city ? `, ${p.city}` : ''}{p.state ? `, ${p.state}` : ''}</p> : <p className="soft">Not given yet.</p>}</Card>}
      {p.pay_usd !== undefined && <Card title="Monthly salary" acts={admin && <Button size="small" onClick={() => setEdit(true)}>Change</Button>}>{p.pay_ngn ? <p><b className="money" style={{ font: '700 22px var(--head)' }}>{ngn(p.pay_ngn)}</b>{p.pay_usd ? <span className="soft">, {usd(p.pay_usd)} at {num(rate ?? 0)}</span> : null}</p> : <p className="soft">Not set.</p>}</Card>}
      {admin && p.pay_ngn === undefined && <Button onClick={() => setEdit(true)}>Set salary and level</Button>}
      {admin && <div><Button size="small" kind="plain" onClick={() => go(`/r/staff/${p.id}`)}>Open the full staff record</Button></div>}
    </div>
    {edit && <EditPay row={p} rate={rate} onClose={() => setEdit(false)} done={() => { setEdit(false); reload(); stale('/api/r/staff', '/api/payroll') }} />}
  </Dialog>
}
