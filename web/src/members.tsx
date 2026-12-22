// The Nigerian team as cards: who they are, how to reach them, what they are paid, and everything that can be done for them.
import { useState, type ReactNode } from 'react'
import { CalendarDays, FolderOpen, Mail, MapPin, Pencil, Phone, RotateCcw, ShieldCheck, Trash2, UserMinus, UserPlus } from 'lucide-react'
import { TIERS } from '../../shared/schema.ts'
import { api, day, go, isOwner, many, ngn, num, oops, stale, toast, todayIso, usd, useAct, useGet, useUser } from './lib.ts'
import { Alert, Avatar, Badge, Button, Card, Confirm, Dialog, Empty, Figures, Pick, SearchBox, Switch, Tag, Text } from './ui.tsx'
import { Bars, ChartCard, Ring } from './charts.tsx'
import { RecordForm } from './records.tsx'
import { Rate, SetRate } from './money.tsx'
import { Level, Profile } from './people.tsx'
import { PermissionsDialog, type useAccess } from './permissions.tsx'

export const freshTeam = () => stale('/api/team-directory', '/api/r/staff', '/api/staff', '/api/payroll', '/api/stats', '/api/dashboard', '/api/team')

/** The only place the team's pay is shown in dollars: the total, at today's rate. */
export function TotalPay({ x }: { x: any }) {
  const n = x.rows.filter((p: any) => p.pay_ngn > 0).length, fx = useGet<any>('/api/rate', 600), [set, setSet] = useState(false), T = x.total, R = fx.data?.rate; if (!T) return null
  return <section className="card pay-total"><div className="grow"><span className="soft">{T.all ? 'Total monthly pay, all staff' : 'Total monthly pay, for the salaries you can see'}</span><b className="money pay-big">{ngn(T.ngn)}</b>{n > 1 && <small className="soft">{ngn(T.ngn / n)} each on average</small>}{T.unset > 0 && <small className="money-warn">{many(T.unset, 'person has', 'people have')} no salary set</small>}</div>
    <div className="grow"><span className="soft">In dollars</span><b className="money pay-usd">{T.usd === null ? 'Rate not known' : usd(T.usd)}</b><small className="soft">{R ? `At ₦${num(R)} for $1, ${fx.data?.manual ? 'the rate you set' : 'today’s live rate'}` : 'Set the rate to see this'}</small></div>
    {x.can.rate && <div className="row wrap">{fx.data?.manual && <Button size="small" kind="plain" onClick={() => void api('PUT', '/api/rate', { rate: null }).then(() => { stale('/api/rate', '/api/payroll', '/api/business', '/api/team-directory'); toast('Back to the live rate') }, oops)}>Use the live rate</Button>}<Button size="small" onClick={() => setSet(true)}>Change rate</Button></div>}
    {set && <SetRate now={R} manual={fx.data?.manual} onClose={() => { setSet(false); void fx.reload() }} />}</section>
}

const Fact = ({ icon: I, label, children }: { icon: any; label: string; children?: ReactNode }) => <div><dt><I size={16} aria-hidden /><span className="sr">{label}</span></dt><dd>{children || <span className="faint">{label} not given</span>}</dd></div>
type Do = { edit?: () => void; remove?: () => void; fire?: () => void; back?: () => void; perms?: () => void; invite?: () => void }
function Member({ p, full, does, open }: { p: any; full: boolean; does: Do; open: () => void }) {
  const place = [p.address, p.city, p.state].filter(Boolean).join(', '), former = p.status === 'Former'
  return <article className="member">
    <button type="button" className="person-card" onClick={open}><Avatar size="big" name={p.name} src={p.photo} /><span className="member-name"><b>{p.name}</b><small className="soft">{[p.job_title, p.department].filter(Boolean).join(', ') || 'No job title yet'}</small><span className="row wrap" style={{ gap: 6 }}><Tag v={p.status} /><Level v={p.tier} /><Badge v={p.badge} userId={p.user_id} />{full && !former && p.account === 'off' && <Tag tone="bad">Account off</Tag>}</span></span></button>
    {full && <><dl className="member-facts" data-sensitive><Fact icon={Phone} label="Phone">{p.phone && <a href={`tel:${String(p.phone).replace(/[^\d+]/g, '')}`}>{p.phone}</a>}</Fact><Fact icon={Mail} label="Email">{p.email && <a href={`mailto:${p.email}`}>{p.email}</a>}</Fact><Fact icon={MapPin} label="Address">{place}</Fact><Fact icon={CalendarDays} label={former ? 'End date' : 'Start date'}>{former ? p.end_date && `Left ${day(p.end_date)}` : p.start_date && `Started ${day(p.start_date)}`}</Fact></dl>
      {p.pay_ngn !== undefined && <p className="member-pay" data-sensitive>{p.pay_ngn ? <><b className="money">{ngn(p.pay_ngn)}</b> a month</> : <span className="money-warn">Salary not set</span>}</p>}
      <div className="member-acts"><Button size="small" icon={FolderOpen} onClick={open}>Profile &amp; documents</Button>{does.perms && <Button size="small" icon={ShieldCheck} onClick={does.perms}>Permissions</Button>}{does.invite && <Button size="small" icon={UserPlus} onClick={does.invite}>Invite to the app</Button>}{does.edit && <Button size="small" icon={Pencil} onClick={does.edit}>Edit</Button>}{does.remove && <Button size="small" icon={Trash2} onClick={does.remove}>Delete</Button>}{does.fire && <Button size="small" kind="risk" icon={UserMinus} onClick={does.fire}>Fire</Button>}{does.back && <Button size="small" kind="main" icon={RotateCcw} onClick={does.back}>Bring back</Button>}</div></>}
  </article>
}
/** The whole record, salary and bank included, in one form. */
function EditMember({ id, onClose }: { id: string; onClose: () => void }) { const d = useGet<any>(`/api/r/staff/${id}`); return d.data?.row ? <RecordForm resource="staff" title={`Change ${d.data.row.name}`} row={d.data.row} onClose={onClose} onSaved={freshTeam} /> : d.error ? <Dialog title="This record did not open" onClose={onClose}><Alert tone="bad">{d.error.message}</Alert></Dialog> : null }
function Fire({ p, onClose }: { p: any; onClose: () => void }) {
  const [on, setOn] = useState(todayIso()), [reason, setReason] = useState(''), [busy, act] = useAct()
  return <Dialog title={`Fire ${p.name}?`} text={`${p.name} moves to Former members${p.user_id ? ', is signed out at once and can no longer sign in' : ''}. Their record, documents and payments stay.`} onClose={onClose} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="risk" busy={busy} onClick={() => act(async () => { const r = await api('POST', `/api/staff/${p.id}/fire`, { end_date: on || undefined, reason: reason.trim() || undefined }); freshTeam(); onClose(); toast(r.clients ? `${p.name} is a former member now. They still have ${many(r.clients, 'client', 'clients')}, so choose somebody else on Virtual assistants.` : `${p.name} is a former member now`) })}>Fire {String(p.name).split(' ')[0]}</Button></>}>
    <div className="stack"><Text label="Last day" type="date" value={on} onChange={setOn} /><Text label="Reason (optional)" long value={reason} onChange={setReason} help="It is kept in the notes on their record." /></div></Dialog>
}
function Back({ p, onClose }: { p: any; onClose: () => void }) {
  const [account, setAccount] = useState(true), [busy, act] = useAct()
  return <Dialog title={`Bring ${p.name} back?`} text="They return to the team as Available and their end date is cleared." onClose={onClose} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="main" busy={busy} onClick={() => act(async () => { await api('POST', `/api/staff/${p.id}/rehire`, { account: !!p.user_id && account }); freshTeam(); onClose() }, `${p.name} is back on the team`)}>Bring back</Button></>}>{p.user_id ? <Switch label="Let them sign in again, with the permissions they had" value={account} onChange={setAccount} /> : <p className="soft">They have no app account. You can invite them afterwards.</p>}</Dialog>
}

export function TeamCards({ x, former, access, openFull, invite }: { x: any; former?: boolean; access: ReturnType<typeof useAccess>; openFull: boolean; invite?: (p: any) => void }) {
  const me = useUser(), [find, setFind] = useState(''), [lv, setLv] = useState(''), [st, setSt] = useState(''), [is, set] = useState<{ what: 'edit' | 'fire' | 'back' | 'kill' | 'perms' | 'look'; p: any } | null>(null), shut = () => set(null), f = find.trim().toLowerCase(), all: any[] = x.rows
  const rows = all.filter((p) => (!f || [p.name, p.job_title, p.city, p.state, p.tier, p.badge, p.department, p.email, p.phone].some((v) => String(v ?? '').toLowerCase().includes(f))) && (!lv || (lv === 'none' ? !p.tier : p.tier === lv)) && (!st || p.status === st)), kinds = [...new Set(all.map((p) => p.status).filter(Boolean))] as string[]
  return <>
    {!all.length ? <Card><Empty title={former ? 'No former members' : 'Nobody on the team yet'} text={former ? 'People you let go are kept here, with their records.' : 'Add a team member, or invite somebody and they fill in their own details.'} /></Card> : <>
      <div className="tools"><SearchBox label="Find someone" value={find} onChange={setFind} />{!former && <><div style={{ width: 170 }}><Pick label="Level" any="Every level" value={lv} options={[...TIERS.map((t) => [t, t + 's'] as [string, string]), ['none', 'No level yet']]} onChange={setLv} /></div>{kinds.length > 1 && <div style={{ width: 170 }}><Pick label="Status" any="Every status" value={st} options={kinds} onChange={setSt} /></div>}</>}</div>
      <div className={x.can.edit ? 'members' : 'members small'}>{rows.map((p) => { const acc = access.of(p.user_id), full = p.phone !== undefined, safe = p.user_id === me.id || acc?.role === 'owner' || (acc?.role === 'admin' && !isOwner()); return <Member key={p.id} p={p} full={full} open={() => (openFull || p.end_date !== undefined && x.can.edit ? go(`/r/staff/${p.id}${location.search}`, { keep: true }) : set({ what: 'look', p }))} does={{ perms: !former && acc ? () => set({ what: 'perms', p: acc }) : undefined, invite: !former && !p.user_id && invite ? () => invite(p) : undefined, edit: x.can.edit ? () => set({ what: 'edit', p }) : undefined, remove: x.can.remove && !safe ? () => set({ what: 'kill', p }) : undefined, fire: !former && x.can.fire && !safe ? () => set({ what: 'fire', p }) : undefined, back: former && x.can.fire ? () => set({ what: 'back', p }) : undefined }} /> })}</div>
      {!rows.length && <Card><Empty title="Nobody matches that" text="Change the search or the filters to see more." /></Card>}</>}
    {is?.what === 'edit' && <EditMember id={is.p.id} onClose={shut} />}{is?.what === 'fire' && <Fire p={is.p} onClose={shut} />}{is?.what === 'back' && <Back p={is.p} onClose={shut} />}{is?.what === 'perms' && <PermissionsDialog u={is.p} access={access} onClose={shut} />}{is?.what === 'look' && <Profile p={is.p} onClose={shut} />}
    {is?.what === 'kill' && <Confirm title={`Delete ${is.p.name}?`} text={`Their record moves to deleted records, where it can be brought back.${is.p.account === 'active' ? ' They can still sign in: use Fire instead if they are leaving.' : ''}`} yes="Delete" onClose={shut} onYes={async () => { const p = is.p; try { await api('DELETE', `/api/r/staff/${p.id}`); freshTeam(); toast(`${p.name} deleted`, { undo: () => void api('POST', `/api/r/staff/${p.id}/restore`).then(() => { freshTeam(); toast('Brought back') }, oops) }) } catch (e) { oops(e) } }} />}
  </>
}
/** Counts and charts of the team, with pay by person for those allowed to see it. */
export function TeamNumbers({ x }: { x: any }) {
  const rows: any[] = x.rows, fx = useGet<any>(x.total ? '/api/rate' : null, 600), by = (k: string, none: string) => Object.entries(rows.reduce((m: Record<string, number>, p: any) => { const v = p[k] || none; m[v] = (m[v] ?? 0) + 1; return m }, {})).map(([k, n]) => ({ k, n: n as number })).sort((a, b) => b.n - a.n), paid = rows.filter((p) => p.pay_ngn > 0)
  if (!rows.length) return null
  return <div className="stack"><Figures items={[{ label: 'On the team', value: num(rows.length) }, ...TIERS.map((t) => ({ label: t + 's', value: num(rows.filter((p) => p.tier === t).length) })), { label: 'No level yet', value: num(rows.filter((p) => !p.tier).length) }]} />
    <details><summary className="link" style={{ cursor: 'pointer' }}>Charts of the team</summary><div className="cols mt"><Card className="s4" title="By level"><Ring size={130} rows={by('tier', 'No level yet')} /></Card><Card className="s4" title="By department"><Ring size={130} rows={by('department', 'Not given')} /></Card><Card className="s4" title="By job"><Ring size={130} rows={by('job_title', 'Not given')} /></Card>
      {x.total && <><Card className="s6" title="Who earns what, a month"><div data-sensitive><Bars pct={false} u="ngn" rows={paid.map((p) => ({ k: p.name, n: Number(p.pay_ngn) })).sort((a, b) => b.n - a.n)} /></div></Card><ChartCard className="s6" title="Naira for one dollar" text={<>{fx.data?.manual ? 'You set this rate by hand.' : 'Checked several times a day.'} <a className="link" href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer">Rates By Exchange Rate API</a></>} head={['Day', 'Rate']} rows={(fx.data?.days ?? []).map((r: any) => [day(r.day), num(r.rate)])}><Rate days={fx.data?.days ?? []} /></ChartCard></>}</div></details></div>
}
