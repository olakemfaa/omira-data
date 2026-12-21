// Accounts on the Nigerian team page: who can sign in, what they may do, requests and invitations.
import { STAFF_KINDS, isSetterJob } from '../../shared/schema.ts'
import { JobPick } from './people.tsx'
import { IclAccess } from './workspace.tsx'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Copy, Eye, Link2, Mail, MessageCircle, UserPlus } from 'lucide-react'
import { ACCESS, AREAS, BADGES, DEPARTMENTS, LADDER, MODULES, ROLES, WHOLE, WORDS } from '../../shared/schema.ts'
import { ago, api, can, copy, go, get, isAdmin, isOwner, many, oops, refresh, stale, toast, useAct, useGet, usePage, useUser, when } from './lib.ts'
import { Alert, Avatar, Badge, Head, Button, Card, Check, Confirm, Dialog, Empty, Field, Load, Pick, RefPick, Seg, Switch, Tag, Text, Wide } from './ui.tsx'

/** Full account administration is separate from approving requests and inviting. */
export const runsTeam = () => isAdmin() && can('team', 2)
export const useTeam = () => useGet<any>(runsTeam() ? '/api/team' : null, 30)
/** One button for every kind of invitation. With a person, it is for somebody already in the list. */
export function InviteBox({ person, onClose }: { person?: any; onClose: () => void }) {
  const [to, setTo] = useState('ng'), shut = () => { stale('/api/invites', '/api/team'); onClose() }; if (person) return <Invite person={person} owner={isOwner()} onClose={shut} />
  const top = <Seg label="Who is it for" value={to} options={[['ng', 'Someone in Nigeria'], ['other', 'Someone else']]} onChange={setTo} />
  return to === 'ng' ? <StaffInvite top={top} onClose={shut} /> : <Invite top={top} owner={isOwner()} onClose={shut} />
}
const signedIn = (u: any) => (u.status !== 'active' ? 'Turned off' : u.last_login_at ? `Signed in ${ago(u.last_login_at)}` : 'Never signed in'), levelOf = (u: any) => (u.role === 'owner' ? 'Main admin' : u.id === get().session?.executiveId ? 'Executive Admin' : roleName(u.role))
/** The account column in the team list. */
export const AccountCell = ({ u, onOpen, onInvite }: { u: any; onOpen: () => void; onInvite: () => void }) => u ? <><button className="link" onClick={onOpen}>{levelOf(u)}</button><small className="soft" style={{ display: 'block' }}>{signedIn(u)}</small></> : <button className="link" onClick={onInvite}>Invite</button>
/** People who can sign in but are not on the Nigerian team, such as the owners. */
export function Others({ rows, all, find, onOpen }: { rows: any[]; all?: boolean; find: string; onOpen: (id: string) => void }) {
  const L = rows.filter((p) => `${p.name} ${p.email}`.toLowerCase().includes(find.toLowerCase())); if (!L.length) return null
  return <div className="mt"><Card flush title={all ? 'People with an account' : 'Other people with an account'} text={all ? undefined : `${many(L.length, 'person', 'people')} who can sign in but have no record on the Nigerian team.`}><Wide><table className="tap"><thead><tr><th>Person</th><th>Role</th><th>Last sign-in</th></tr></thead><tbody>{L.map((p) => <tr key={p.id} onClick={() => onOpen(p.id)}><td><div className="row"><Avatar name={p.name} src={p.avatar} /><span className="grow"><button className="link" onClick={(e) => { e.stopPropagation(); onOpen(p.id) }}>{p.name}</button><small className="soft" style={{ display: 'block' }}>{p.email}</small></span></div></td><td>{levelOf(p)}</td><td>{signedIn(p)}</td></tr>)}</tbody></table></Wide></Card></div>
}
export function Requests({ team }: { team: any }) { const r = useGet<any>('/api/requests', 30), owner = isOwner(); return <Load of={r}>{(x) => x.rows.length ? <div className="stack">{x.rows.map((p: any) => <RequestCard key={p.id} p={p} presets={team.data?.presets} owner={owner} done={() => { void r.reload(); void team.reload(); void refresh() }} />)}{owner && <p className="faint">To stop new requests, use Settings and backups.</p>}</div> : <Card><Empty icon={Mail} title="No requests" text="People ask for an account from the sign-in page. Their requests wait here for you." /></Card>}</Load> }
export function Invitations() { const i = useGet<any>('/api/invites'), [busy, act] = useAct(); return <Load of={i}>{(x) => x.rows.length ? <Card flush><Wide><table><thead><tr><th>Person</th><th>Role</th><th>Runs out</th><th /></tr></thead><tbody>{x.rows.map((p: any) => <tr key={p.id}><td><b>{p.name ?? p.email ?? 'Anyone with the link'}</b>{p.name && p.email && <small className="soft" style={{ display: 'block' }}>{p.email}</small>}</td><td>{roleName(p.role)}{p.kind_of && <small className="soft" style={{ display: 'block' }}>Nigerian team</small>}</td><td>{when(p.expires_at)}</td><td className="right"><Button size="small" busy={busy} onClick={() => act(async () => { await api('DELETE', `/api/invites/${p.id}`); await i.reload() }, 'Invitation cancelled')}>Cancel</Button></td></tr>)}</tbody></table></Wide></Card> : <Card><Empty icon={UserPlus} title="No open invitations" text="Links you made that nobody has used yet show here." /></Card>}</Load> }

export const roleName = (k: string) => (ROLES as Record<string, string>)[k] ?? k, roles = (owner: boolean) => LADDER.filter(([k]) => owner || k !== 'admin').map(([k]) => [k, roleName(k)]) as [string, string][], aboutRole = (k: string) => LADDER.find(([r]) => r === k)?.[1]
export const LinkBox = ({ title, text, link, onClose }: { title: string; text: string; link: string; onClose: () => void }) => <Dialog title={title} text={text} onClose={onClose} foot={<Button kind="main" icon={Copy} onClick={() => copy(link, 'Link copied')}>Copy link</Button>}><input className="in" readOnly aria-label="Link" value={link} onFocus={(e) => e.target.select()} /></Dialog>
/** Every tab in the app with its own switch. A tab that is on also says how much they can do there. */
const low = (k: string) => (WHOLE.includes(k) ? 2 : 1), first = (k: string) => (k === 'dialer' ? 3 : low(k)), start = (staff: boolean) => ({ teamclock: staff ? 1 : 0 }) as Record<string, number>
const choices = (k: string): [string, string][] => { if (k === 'staff') return [['1','Own record + directory'], ['2','All public profiles + own'], ['3','Edit private staff records']]; if (WORDS[k]) { const W = WORDS[k]!, L = [1, 2, 3, 4].filter((n) => n >= low(k)).map((n) => [String(n), W[n - 1]!] as [string, string]); return new Set(L.map((x) => x[1])).size > 1 ? L : [] } return ACCESS.filter(([v]) => Number(v.replace('v', '')) >= low(k)) }
/** What a tab is set to, as one of its choices. */
const chosen = (g: Record<string, number>, k: string) => { const at = g[k] ?? 0; if (!at) return '0'; if (k === 'staff') return String(Math.min(at,3)); if (WORDS[k]) return String(Math.max(at, low(k))); return g['view:' + k] === 1 && at === 1 ? 'v1' : String(at === 4 ? 3 : Math.max(at, low(k))) }
/** Set a tab to a choice; a tab that has no "their own" moves up to "See everything", and one that is only on or off is turned on. */
const setTo = (k: string, v: string): Record<string, number> => { if (v === '0') return { [k]: 0, ['view:' + k]: 0 }; if (!choices(k).length) return { [k]: first(k), ['view:' + k]: 0 }; const n = Number(v.replace('v', '')), m = Math.max(n, low(k)); return WORDS[k] ? { [k]: Math.min(m, 4) } : { [k]: m, ['view:' + k]: v === 'v1' && m === 1 ? 1 : 0 } }
// Bulk choices never silently grant payroll or private personnel access.
const separate = ['payroll','staff_payments','payarchive','checkins','misconduct','connections','settings','team']
const bulkLevel = (k: string, v: string, g: Record<string, number>) => {
  if (v !== '0' && separate.includes(k)) return {}
  if (k === 'staff' && v === '3' && (g.staff ?? 0) < 3) return setTo(k, '2')
  return setTo(k, v)
}
const ALL: [string, string][] = [['0', 'Off'], ...ACCESS]
function Switches({ g, set, lock, admin, shut, staffOnly }: { staffOnly?: boolean; g: Record<string, number>; set: (g: Record<string, number>) => void; lock?: boolean; admin?: boolean; shut?: boolean }) {
  const areas = AREAS.filter(([area]) => !staffOnly || area !== 'Admin').map(([t, k]) => (admin && t === 'Admin' ? [t, ['team', ...k]] : [t, k]) as [string, string[]])
  const every = areas.flatMap((x) => x[1])
  return <div className="perms"><p className="soft">Team members · Both read levels show names, photos, jobs and badges for everyone. Salary, home address and contact details stay private. Editing private staff records and financial permissions grant additional access. Turn on private editing, payroll, payment history, archives, check-ins, misconduct and admin tools separately. Bulk choices skip these except when switching everything off.</p>{!lock && <div className="perm perm-all"><b className="grow">Set every tab to</b><div className="perm-pick"><Pick small label="Set every tab to" any="Choose" value="" options={ALL} onChange={(v) => v && set(Object.assign({ ...g }, ...every.map((k) => bulkLevel(k, v, g))))} /></div></div>}{areas.map(([title, keys]) => { const on = keys.filter((k) => (g[k] ?? 0) > 0).length; return <details key={title} open={shut ? undefined : true}><summary><b className="grow">{title}</b><span className={on ? 'up' : 'faint'}>{on ? `${on} of ${keys.length} on` : 'All off'}</span></summary>{!lock && keys.length > 1 && <div className="perm perm-all"><span className="grow">Set everything in {title} to</span><div className="perm-pick"><Pick small label={`Set everything in ${title} to`} any="Choose" value="" options={ALL} onChange={(v) => v && set(Object.assign({ ...g }, ...keys.map((k) => bulkLevel(k, v, g))))} /></div></div>}{keys.map((k) => { const label = (MODULES as Record<string, string>)[k]!, at = g[k] ?? 0, C = choices(k), v = chosen(g, k); return <div key={k} className="perm"><Switch label={label} value={at > 0} disabled={lock} onChange={(on) => set({ ...g, ...setTo(k, on ? String(first(k)) : '0') })} />{at > 0 && C.length > 0 && (lock ? <span className="soft">{C.find((c) => c[0] === v)?.[1]}</span> : <div className="perm-pick"><Pick small label={`${label}: how much`} value={v} options={C} onChange={(x) => set({ ...g, ...setTo(k, x) })} /></div>)}</div> })}</details> })}</div>
}
const permissionsUrl = '/api/staff-permissions'
function ExecutiveAssignment({ data, reload }: { data: any; reload: () => Promise<void> }) {
  const [busy, act] = useAct(), [choice, setChoice] = useState<string | null>(null)
  const current = data.executiveId ?? '', id = choice ?? current
  const selected = data.options.find((u: any) => u.id === current)
  const [enabledFor, enabled] = useState('')
  return <Card title="Executive Admin" acts={selected && <Badge userId={current} />}
    text="Only the main admin can assign this position. It lets one person manage staff permissions without giving them control of admin accounts.">
    <div className="row wrap">
      <div className="grow"><Pick label="Executive Admin account" any="Unassigned" value={id}
        options={data.options.map((u: any) => [u.id, u.name + ' · ' + u.email])} onChange={setChoice} /></div>
      {current !== id && <Button kind="main" busy={busy} onClick={() => act(async () => {
        await api('PUT', permissionsUrl + '/executive', { id: id || null })
        await refresh()
        await reload()
        setChoice(null)
      }, 'Executive Admin updated')}>{id ? 'Assign Executive Admin' : 'Remove access'}</Button>}
    </div>
    {selected && current === id && <div className="stack mt">
      <p className="soft">You and {selected.name} can each customize or turn off the executive look in Profile → Personalize. Your other settings stay the same.</p>
      {enabledFor === current ? <p role="status">Executive appearance enabled for both accounts.</p> :
        <div><Button disabled={busy} onClick={() => act(async () => {
          const result = await api('PUT', permissionsUrl + '/executive-appearance', { executiveId: current })
          if (result.enabled !== 2) throw new Error('Could not confirm both accounts.')
          enabled(current)
          await refresh()
        })}>Enable executive appearance for both</Button></div>}
    </div>}
  </Card>
}
function Preview({person,draft}:{person:any;draft:any}){
  const g=draft||person.grants, j=person.joining
  const describe=(k:string,n:number)=>k==='staff' ? n>=3?'Edit private records':n?'Public profiles and own details':'Off':
    k==='dialer'?n>=3?'Make calls':'Off':n>=3?'Edit':n>=2?'Read all':n?'Own only':'Off'
  return <details className="mt"><summary>Access summary and sample menu</summary>
    <ul className="list">{['staff','payroll','staff_payments','payarchive','commissions','dialer'].map(k=>{
      const old=person.grants[k]||0, next=g[k]||0
      return <li key={k}><span className="grow">{(MODULES as any)[k]}<small>{person.custom.includes(k)?'Individual setting':'Account default'}</small></span>
        {describe(k,old)}{old!==next && <b> → {describe(k,next)}</b>}</li>})}
      <li>Approve accounts · {j.approve?'Yes':'No'} / Invite · {j.invite?'Yes':'No'}<small>{person.assignedJoining?'Owner assignment':'Role default'}</small></li>
    </ul>
    {['payroll','staff_payments','payarchive','commissions'].some(k=>g[k]>0) && <p className="money-warn">Separate financial access is enabled. Check it before saving.</p>}
    <h3>See their menu · sample</h3><div className="chips">{MOD.filter(m=>g[m.key]>0).map(m=><span key={m.key} className="chip">{m.label}</span>)}{(j.invite||j.approve) && <span className="chip">Requests &amp; invites</span>}</div>
  </details>
}
function StaffGrants({ person, reload }: { person: any; reload: () => Promise<void> }) {
  const [busy, act] = useAct(), [draft, setDraft] = useState<Record<string, number> | null>(null)
  const changes = Object.fromEntries(Object.entries(draft ?? {}).filter(([k,v]) => (person.grants[k] ?? 0) !== v))
  return <Card title={<span className="row wrap">{person.name}<Badge userId={person.id} v={person.badge} /></span>}
    text={[person.job_title, person.tier].filter(Boolean).join(' · ')}>
    {person.joining && <Preview person={person} draft={draft}/>}
    <Switches g={draft ?? person.grants} set={setDraft} staffOnly shut lock={busy} />
    {!!Object.keys(changes).length && <div className="row wrap mt">
      <Button kind="main" busy={busy} onClick={() => act(async () => {
        await api('PATCH', permissionsUrl + '/' + person.id, { changes })
        await reload()
        setDraft(null)
        stale('/api/team')
      }, 'Permissions saved for ' + person.name)}>Save permissions</Button>
      <Button disabled={busy} onClick={() => setDraft(null)}>Cancel</Button>
    </div>}
  </Card>
}
function JoiningAccess({ data, reload }: { data: any; reload: () => Promise<void> }) {
  const [id, choose] = useState(''), [busy, act] = useAct()
  const options = data.options.filter((p: any) => p.role !== 'admin' && p.id !== data.executiveId)
  const p = options.find((v: any) => v.id === id)
  const save = (change: object) => act(async () => {
    await api('PUT', permissionsUrl + '/joining/' + id, { approve: p.approve, invite: p.invite, ...change })
    await reload()
  }, 'Account access updated')
  return <Card title="Approvals and invitations" text="Admins and the Executive Admin have both. HR starts with both. You can change each person’s access here.">
    <div className="stack">
      <Pick label="Account access for" any="Choose an account" value={id} options={options.map((v: any) => [v.id, v.name + ' · ' + roleName(v.role) + ' · ' + v.email])} onChange={choose} />
      {p && <div className="row wrap">
        <Switch label="Accept team members" value={p.approve} disabled={busy} onChange={approve => void save({ approve })} />
        <Switch label="Send invitations" value={p.invite} disabled={busy} onChange={invite => void save({ invite })} />
      </div>}
    </div>
  </Card>
}

function Tracker(){
  const d=useGet('/api/onboarding',45), [link,setLink]=useState(''), [busy,act]=useAct()
  return <Card><details><summary>Onboarding progress</summary><small className="soft">Access means at least one permission beyond team clock-in. Older invitations may have no linked history.</small>
    <Load of={d}>{x=><Wide><table><thead><tr>{['Person','Invited','Accepted','Staff record','Access','Profile','First clock-in','Next step'].map(k=><th key={k}>{k}</th>)}</tr></thead>
      <tbody>{x.rows.map((r:any)=><tr key={r.id}><td>{r.name}</td><td>{r.expired?'Expired':r.kind==='Invited'||r.invited?'Yes':'—'}</td>
        {[r.kind==='Accepted',r.linked,r.assigned,r.complete,r.clocked].map((v,i)=><td key={i}>{v?'Yes':'—'}</td>)}
        <td>{r.expired?<Button busy={busy} size="small" onClick={()=>act(async()=>{
          const x=await api('POST','/api/onboarding/'+r.id+'/renew');setLink(x.link);await d.reload()
        })}>Renew invitation</Button>:r.possible?<Button size="small" busy={busy} onClick={()=>act(async()=>{await api('POST','/api/onboarding/'+r.id+'/review')},'Admin review requested')}>Ask admin to check match</Button>:
          !r.linked && r.kind==='Accepted'?'Admin to link staff':r.linked&&!r.assigned?'Review permissions':r.kind==='Request'?'Review request':r.kind==='Invited'?'Share invitation':!r.complete?'Complete profile':!r.clocked?'Clock in':'Complete'}</td></tr>)}</tbody></table></Wide>}</Load>
  </details>{link && <Dialog title="Replacement invitation" text="Share privately with the intended recipient. Valid for seven days." onClose={()=>setLink('')}><Button onClick={()=>copy(link)}>Copy invitation link</Button></Dialog>}</Card>
}
export function Joining() {
  usePage('Requests & invites')
  const access = get().session?.joining, [invite, show] = useState(false), [busy, act] = useAct()
  const pending = useGet(access?.approve && !isAdmin() ? '/api/requests' : null, 30), team = useTeam()
  return <div className="page"><Head title="Requests & invites" text="New team accounts start with team clock-in. Other permissions are assigned separately.">
    {access?.invite && <Button kind="main" icon={UserPlus} onClick={() => show(true)}>Invite team member</Button>}
  </Head>
  <Tracker />
  {access?.approve && (isAdmin() ? <Requests team={team} /> : <Load of={pending}>{x => <div className="stack">
    {!x.rows.length && <Card><Empty title="No pending requests" text="New account requests will appear here." /></Card>}
    {x.rows.map((p: any) => <Card key={p.id} title={p.name} text={p.job_title} acts={
      <Button kind="main" busy={busy} onClick={() => act(async () => {
        await api('POST', '/api/requests/' + p.id, { approve: true })
        stale('/api/onboarding','/api/team-directory', '/api/staff-permissions', '/api/r/staff')
        await pending.reload()
        await refresh()
      }, 'Team member accepted')}>Accept team member</Button>}><span data-sensitive>{p.email}</span></Card>)}
  </div>}</Load>)}
  {invite && (isAdmin() ? <InviteBox onClose={() => show(false)} /> : <StaffInvite top={null} onClose={() => show(false)} />)}
  </div>
}

export function StaffPermissions() {
  usePage('Staff permissions')
  const data = useGet(permissionsUrl), [id, select] = useState('')
  return <div className="page"><Head title="Staff permissions" text="Choose which tabs each staff member can open and what they can do there."><Button icon={UserPlus} onClick={() => go('/team/join')}>Requests &amp; invites</Button></Head>
    <Load of={data}>{x => {
      const person = x.rows.find((u: any) => u.id === id)
      return <div className="stack">
        {isOwner() && <JoiningAccess data={x} reload={data.reload} />}
        {isOwner() && <ExecutiveAssignment data={x} reload={data.reload} />}
        <Card title="Team member" text="Only active staff below executive level appear here. Admin accounts are excluded.">
          <Pick label="Team member" any="Choose a team member" value={id} options={x.rows.map((u: any) => [u.id, [u.name, u.job_title].filter(Boolean).join(' · ')])} onChange={select} />
        </Card>
        {person && <StaffGrants key={person.id} person={person} reload={data.reload} />}
      </div>
    }}</Load></div>
}

/** The switches on somebody's profile. Each one is saved as soon as it is touched. */
export function AccessCard({ u, presets, done }: { u: any; presets: any; done: () => void }) {
  const me = useUser(), [g, setG] = useState<Record<string, number>>(u.grants), waiting = useRef(0), line = useRef<Promise<unknown>>(Promise.resolve()), lock = u.role === 'owner' || u.id === me.id || (u.role === 'admin' && !isOwner()), tabs = AREAS.flatMap((x) => x[1]), on = tabs.filter((k) => (g[k] ?? 0) > 0).length; useEffect(() => { if (!waiting.current) setG(u.grants) }, [JSON.stringify(u.grants)])
  const put = (n: Record<string, number>) => { setG(n); waiting.current++; line.current = line.current.then(() => api('PATCH', `/api/team/${u.id}`, { grants: n })).then(() => { waiting.current--; if (!waiting.current) { toast('Saved'); done() } }, (e) => { waiting.current--; oops(e); setG(u.grants) }) }
  return <Card title="What they can open" text={u.role === 'owner' ? 'The main admin can always see and change everything.' : u.id === me.id ? 'You cannot change your own permissions.' : `${on} of ${tabs.length} tabs are on. Changes are saved right away.`} acts={!lock && u.role !== 'admin' && on < 3 ? <Button size="small" onClick={() => put({ ...presets[u.role], teamclock: Math.max(presets[u.role].teamclock, g.teamclock ?? 0) })}>{`Turn on the usual ${roleName(u.role)} set`}</Button> : undefined}><IclAccess id={u.id} name={u.name} role={u.role} /><Switches shut g={g} set={put} lock={lock} admin={u.role === 'admin' || u.role === 'owner'} /></Card>
}
function RequestCard({ p, presets, owner, done }: { p: any; presets: any; owner: boolean; done: () => void }) { const [open, setOpen] = useState(false), [busy, act] = useAct(); return <Card><div className="row wrap" style={{ alignItems: 'flex-start', gap: 20 }}><div className="grow" style={{ minWidth: 220 }}><b>{p.name}</b><p className="soft">{[p.username && `Username ${p.username}`, p.email, p.phone, p.job_title, p.city].filter(Boolean).join(', ')}</p>{p.emergency_name && <p className="soft">Emergency contact: {[p.emergency_name, p.emergency_relation?.toLowerCase(), p.emergency_phone].filter(Boolean).join(', ')}</p>}{p.note && <p className="pre">{p.note}</p>}<p className="faint">Asked {ago(p.created_at)} from {[p.place, p.ip, p.device].filter(Boolean).join(', ')}</p></div>{p.status !== 'pending' ? <Tag v={p.status} /> : <div className="row"><Button kind="main" onClick={() => setOpen(true)}>Accept</Button><Button busy={busy} onClick={() => act(async () => { await api('POST', `/api/requests/${p.id}`, { approve: false }); done() }, 'Request declined')}>Decline</Button></div>}</div>{open && presets && <Accept p={p} presets={presets} owner={owner} onClose={() => setOpen(false)} done={done} />}</Card> }
function Accept({ p, presets, owner, onClose, done }: { p: any; presets: any; owner: boolean; onClose: () => void; done: () => void }) {
  const [role, setRole] = useState(isSetterJob(p.job_title) ? 'setter' : 'member'), [g, setG] = useState<Record<string, number>>(start(true)), [s, setS] = useState({ kind: isSetterJob(p.job_title) ? 'Omira office staff' : 'Virtual assistant', job_title: p.job_title ?? '', department: '', badge: '' }), [list, setList] = useState(true), [link, setLink] = useState<any>(null), [busy, act] = useAct()
  return <Dialog side title={`Accept ${p.name}`} text="They start with the team clock-in and nothing else. Turn on whatever else they need, now or later from their profile." onClose={onClose} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="main" busy={busy} onClick={() => act(async () => { await api('POST', `/api/requests/${p.id}`, { approve: true, role, grants: g, staffId: (list && link) || undefined, staff: list ? { kind: s.kind, job_title: s.job_title || undefined, department: s.department || undefined, badge: s.badge || undefined } : null }); stale('/api/r/staff', '/api/stats', '/api/dashboard'); done(); onClose() }, `${p.name} can sign in now`)}>Accept</Button></>}><div className="stack">
    <Field label="Role" help={aboutRole(role)}>{(id) => <Pick id={id} value={role} options={roles(owner)} onChange={(r) => { setRole(r); if (r === 'admin' || role === 'admin') setG(r === 'admin' ? { ...presets.admin } : start(list)); setS({ ...s, kind: ['va', 'member'].includes(r) ? 'Virtual assistant' : 'Omira office staff' }) }} />}</Field>
    <Check label="Add them to the Nigerian team" help="They then appear in staff, hours, the schedule, payroll, reports, check-ins and statistics." value={list} onChange={(v) => { setList(v); if (role !== 'admin') setG({ ...g, teamclock: v ? Math.max(1, g.teamclock ?? 0) : 0 }) }} />{list && <div className="grid2"><Field label="Type">{(id) => <Pick id={id} value={s.kind} options={STAFF_KINDS} onChange={(kind) => setS({ ...s, kind })} />}</Field><JobPick value={s.job_title ?? ''} onChange={(job_title) => setS({ ...s, job_title })} /><Field label="Department">{(id) => <Pick id={id} value={s.department} any="Not set" options={DEPARTMENTS} onChange={(department) => setS({ ...s, department })} />}</Field><Field label="Special role">{(id) => <Pick id={id} value={s.badge} any="None" options={BADGES} onChange={(badge) => setS({ ...s, badge })} />}</Field><Field label="Already in the staff list?">{(id) => <RefPick id={id} of="staff" value={link} onChange={(v) => setLink(v)} any="No, make a new record" />}</Field></div>}
    <div><h3>What they can open</h3>{role !== 'admin' && <button className="link" onClick={() => setG({ ...presets[role] })}>Turn on the usual {roleName(role)} set</button>}</div><Switches g={g} set={setG} admin={role === 'admin'} /></div></Dialog>
}
/** A link for one new person in Nigeria. They fill in everything about themselves. */
function StaffInvite({ top, onClose }: { top: ReactNode; onClose: () => void }) {
  const [v, setV] = useState({ name: '', role: 'va', kind: 'Virtual assistant', job_title: '', department: '' }), [r, setR] = useState<any>(null), [busy, act] = useAct(), here = /^(localhost|127\.)/.test(location.hostname), msg = r ? `Hello${v.name ? ` ${v.name}` : ''}, please create your OMIRA DATA account and fill in your details here: ${r.link}` : ''
  if (r) return <Dialog title="The link is ready" text="It is for one person and works once, for 7 days. Make another one for the next person." onClose={onClose} foot={<><Button onClick={() => setR(null)}>Make another</Button><Button icon={MessageCircle} onClick={() => open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener')}>Send on WhatsApp</Button><Button kind="main" icon={Copy} onClick={() => copy(r.link, 'Link copied')}>Copy link</Button></>}><div className="stack"><input className="in" readOnly aria-label="Link" value={r.link} onFocus={(e) => e.target.select()} />{here && <Alert tone="warn">OMIRA DATA is only on this computer for now, so this link opens here and nowhere else. It works for everybody once the app is online.</Alert>}</div></Dialog>
  return <Dialog title="Invite to the team" text="They open the link, choose a username and password, and fill in their own details. Their record on this page is made for you." onClose={onClose} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="main" icon={Link2} busy={busy} onClick={() => act(async () => setR(await api('POST', '/api/invites/staff', { name: v.name.trim() || undefined, role: v.role, kind: v.kind, job_title: v.job_title.trim() || undefined, department: v.department || undefined })))}>Make the link</Button></>}><div className="stack">{top}<Text label="Their name (optional)" value={v.name} onChange={(name) => setV({ ...v, name })} /><Field label="Type">{(id) => <Pick id={id} value={v.kind} options={STAFF_KINDS} onChange={(kind) => setV({ ...v, kind, role: kind === 'Virtual assistant' ? 'va' : 'member' })} />}</Field><Field label="Role" help="They start with the team clock-in only. An authorized manager can add permissions after they join.">{(id) => <Pick id={id} value={v.role} options={roles(false).filter(([k]) => isAdmin() || ['member','va','setter'].includes(k))} onChange={(role) => setV({ ...v, role })} />}</Field><div className="grid2"><JobPick value={v.job_title ?? ''} onChange={(job_title) => setV({ ...v, job_title })} /><Field label="Department">{(id) => <Pick id={id} any="Not set" value={v.department} options={DEPARTMENTS} onChange={(department) => setV({ ...v, department })} />}</Field></div></div></Dialog>
}
/** A link for one email address: a person in the list who has no account yet, or somebody outside the Nigerian team. */
function Invite({ owner, top, person, onClose }: { owner: boolean; top?: ReactNode; person?: any; onClose: () => void }) { const [v, setV] = useState({ name: person?.name ?? '', email: person?.email ?? '', role: person ? 'va' : 'member' }), [staff, setStaff] = useState<any>(person?.id ?? null), [r, setR] = useState<any>(null), [busy, act] = useAct(); if (r) return <LinkBox title="Invitation ready" text={`Send this link to ${v.name || v.email}. It works once, until ${when(r.expires)}.`} link={r.link} onClose={onClose} />; return <Dialog title={person ? `Invite ${person.name}` : 'Invite to the team'} text={person ? 'They get their own sign-in, joined to their record here.' : undefined} onClose={onClose} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="main" busy={busy} disabled={!/.+@.+\..+/.test(v.email)} onClick={() => act(async () => setR(await api('POST', '/api/invites', { name: v.name || undefined, email: v.email.trim(), role: v.role, staffId: staff || undefined })))}>Make the invitation</Button></>}><div className="stack">{top}<Text label="Name" value={v.name} onChange={(name) => setV({ ...v, name })} /><Text label="Email" need type="email" value={v.email} onChange={(email) => setV({ ...v, email })} /><Field label="Role" help={v.role === 'admin' ? aboutRole('admin') : 'They start with nothing but the team clock-in, if they are on the Nigerian team. You turn on the rest after they join.'}>{(id) => <Pick id={id} value={v.role} options={roles(owner)} onChange={(role) => setV({ ...v, role })} />}</Field>{!person && <Field label="Their staff record" help="Needed for clocking in and seeing their own pay.">{(id) => <RefPick id={id} of="staff" value={staff} onChange={(x) => setStaff(x)} any="None" />}</Field>}</div></Dialog> }
const MOD = Object.entries(MODULES).map(([key, label]) => ({ key, label }))
export function Person({ p, presets, owner, part, onClose, done, onLink }: { p: any; part?: string; presets: any; owner: boolean; onClose: () => void; done: () => void; onLink: (l: string) => void }) {
  const me = useUser(), base = (r: string) => presets?.[r] ?? {}, [v, setV] = useState({ name: p.name, role: p.role, phone: p.phone ?? '', zoom_email: p.zoom_email ?? '', staffId: (p.staff?.id ?? null) as string | null }), [g, setG] = useState<Record<string, number>>({ ...(p.grants ?? {}) }), [off, setOff] = useState<string[]>(p.brainOff ?? []), [tab, setTab] = useState(part ?? 'about'), [busy, act] = useAct(), [ask, setAsk] = useState(false), lock = p.role === 'owner' || (p.role === 'admin' && !owner)
  const save = (o: any, said: string) => act(async () => { await api('PATCH', `/api/team/${p.id}`, o); done(); if (p.id === me.id) await refresh() }, said)
  return <Dialog side title={p.name} text={p.email} onClose={onClose} foot={!lock || p.id === me.id ? <Button kind="main" busy={busy} disabled={lock && p.id !== me.id} onClick={async () => { const o: any = { name: v.name, phone: v.phone || null, zoom_email: v.zoom_email || null, staffId: v.staffId || null, brainOff: off }; if (!lock) { o.role = v.role; o.grants = g } if (await save(o, 'Saved')) onClose() }}>Save</Button> : undefined}>
    <div className="stack"><Seg label="Part" value={tab} options={[['about', 'About'], ['access', 'Permissions'], ['brain', 'Brain access']]} onChange={setTab} />{p.role === 'owner' && <Alert>The main admin can always see and change everything.</Alert>}
      {tab === 'about' && <><p className="soft">{p.last_login_at ? `Last signed in ${ago(p.last_login_at)}` : 'Never signed in'}. Two-step sign-in is {p.mfa ? 'on' : 'off'}.{p.status !== 'active' && ' This account is turned off.'}</p><div className="grid2"><Text label="Name" value={v.name} onChange={(name) => setV({ ...v, name })} /><Text label="Phone" value={v.phone} onChange={(phone) => setV({ ...v, phone })} />{p.role !== 'owner' && <Field label="Role" help={aboutRole(v.role)}>{(id) => <Pick id={id} value={v.role} options={roles(owner)} onChange={(role) => { if (role === 'admin' || v.role === 'admin') setG(role === 'admin' ? { ...base('admin') } : start(!!p.staff)); setV({ ...v, role }) }} />}</Field>}<Text label="Their email in Zoom" value={v.zoom_email} onChange={(zoom_email) => setV({ ...v, zoom_email })} help="So their calls are filed under their name." /><Field label="Staff record" wide>{(id) => <RefPick id={id} of="staff" value={v.staffId} name={p.staff?.name} onChange={(x) => setV({ ...v, staffId: x })} any="Not linked" />}</Field></div>{!lock && !p.staff && <div><Button size="small" icon={UserPlus} busy={busy} onClick={() => act(async () => { const r = await api('POST', `/api/team/${p.id}/staff`); setV((o) => ({ ...o, staffId: r.staffId })); stale('/api/r/staff'); done() }, `${p.name} is on the Nigerian team now`)}>Add to the Nigerian team</Button></div>}
        {!lock && <div className="row wrap"><Button size="small" busy={busy} onClick={() => act(async () => onLink((await api('POST', `/api/team/${p.id}/reset-link`)).link))}>Make a password link</Button><Button size="small" busy={busy} onClick={() => act(() => api('POST', `/api/team/${p.id}/sign-out`), 'Signed out everywhere')}>Sign out everywhere</Button>{owner && p.mfa && <Button size="small" busy={busy} onClick={() => act(async () => { await api('POST', `/api/team/${p.id}/clear-two-step`); done() }, 'Two-step sign-in is off for this person')}>Turn off two-step</Button>}{p.id !== me.id && <Button size="small" kind={p.status === 'active' ? 'risk' : undefined} onClick={() => setAsk(true)}>{p.status === 'active' ? 'Turn off this account' : 'Turn this account on'}</Button>}{owner && <Button size="small" icon={Eye} onClick={() => go(`/admin/watch?who=${p.id}`)}>See activity</Button>}</div>}</>}
      {tab === 'access' && <><IclAccess id={p.id} name={p.name} role={p.role} /><p className="soft">Each tab is on or off. A tab that is on also says how much they can do there.</p>{!lock && v.role !== 'admin' && <button className="link" onClick={() => setG({ ...base(v.role) })}>Turn on the usual {roleName(v.role)} set</button>}<Switches g={p.role === 'owner' ? Object.fromEntries(MOD.map((m) => [m.key, 4])) : g} set={setG} lock={lock || p.id === me.id} admin={v.role === 'admin' || p.role === 'owner'} />{v.role !== 'admin' && p.role !== 'owner' && <p className="faint">Accepting people and changing permissions is for the Admin role. Omira Watch is only ever for you, the main admin.</p>}</>}
      {tab === 'brain' && <><p className="soft">The Brain never shows anyone more than they can already see. Turn a section off to keep the Brain out of it for this person, even if they can open the pages themselves.</p>{MOD.filter((m) => !['brain', 'team', 'watch'].includes(m.key)).map((m) => <Check key={m.key} label={m.label} value={!off.includes(m.key)} onChange={(on) => setOff(on ? off.filter((x) => x !== m.key) : [...off, m.key])} />)}</>}</div>
    {ask && <Confirm title={p.status === 'active' ? `Turn off ${p.name}'s account?` : `Turn on ${p.name}'s account?`} text={p.status === 'active' ? 'They are signed out and cannot sign in. Their records stay.' : 'They can sign in again.'} yes={p.status === 'active' ? 'Turn off' : 'Turn on'} onClose={() => setAsk(false)} onYes={async () => { await api('PATCH', `/api/team/${p.id}`, { status: p.status === 'active' ? 'off' : 'active' }); done(); onClose() }} />}</Dialog>
}
