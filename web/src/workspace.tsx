import { useState } from 'react'
import { Festive } from './holidays.tsx'
import { ArrowRight, CalendarDays, Check, ChevronDown, Database, PhoneCall, Radar, Settings2, UserRoundCheck } from 'lucide-react'
import { ROLES, type Role } from '../../shared/schema.ts'
import { defaultTabs, type ProfileSettings } from '../../shared/workspaces.ts'
import type { NaijomiSettings } from '../../shared/naijomi.ts'
import { can, get, isIcl, isNaijomi, hasTab, stale, type Profile, isOwner, api, num, refresh, switchProfile, useAct, useGet, usePage } from './lib.ts'
import { A, Button, Dialog, Figures, Head, Load, Pop, Switch, Text } from './ui.tsx'
import { PARTS } from './dashboard.tsx'
import { PendingTasks } from './tasks.tsx'

type Group = { title: string; links: {to:string; text:string; tabs?: {to:string; text:string}[]}[] }
type Member = { id:string; name:string; email:string; role:Role; status:string }
type Settings = ProfileSettings & { people:Member[] }
type NjSettings = NaijomiSettings & { people:Member[] }
const NAMES: Record<Profile,[full:string,short:string,badge:string]> = { omira:['Omira Data','Omira','O'], icl:['icL Digital Services','icL Digital','icL'], naijomi:['Naijomi','Naijomi','N'] }

export function WorkspaceMenu({nav}:{nav:Group[]}) {
  const [edit, setEdit] = useState<''|'icl'|'naijomi'>(''), [busy, act] = useAct(), mine = get().session?.workspace
  if (!mine?.access && !mine?.naijomi) return null
  const at: Profile = isNaijomi() ? 'naijomi' : isIcl() ? 'icl' : 'omira', open = (['omira','icl','naijomi'] as const).filter(id => id === 'omira' || (id === 'icl' ? mine.access : mine.naijomi))
  const change = (next:Profile) => act(async () => {
    if (can('dialer', 2)) {
      const [phone,dialer] = await Promise.all([api('GET','/api/call'),api('GET','/api/dialer')])
      if (phone.live || ['dialing','talking','wrapping'].includes(dialer.session?.state)) throw Error('Finish your call and save its result before switching profiles.')
    }
    switchProfile(next)
  })
  return <><Pop label="Business profiles" button={o => <button className="business-picker" aria-label="Switch business profile" disabled={busy} {...o}>
    <span className="biz-dot" /><span>{NAMES[at][1]}</span><ChevronDown size={15}/>
  </button>}>{close => <div className="business-list">
    <p>Business profiles</p>
    {open.map(id => {
      const active = id === at
      return <button key={id} className="item" aria-pressed={active} onClick={() => {close(); if (!active) change(id)}}>
        <span aria-hidden="true" className={'business-badge ' + id}>{NAMES[id][2]}</span>
        <b className="grow">{NAMES[id][0]}</b>{active && <Check size={17}/>}
      </button>
    })}
    {isOwner() && <button className="item manage-icl" onClick={() => {close();setEdit('icl')}}><Settings2 size={17}/> Who can use icL, and its pages</button>}
    {isOwner() && <button className="item" onClick={() => {close();setEdit('naijomi')}}><Settings2 size={17}/> Who can use Naijomi, and its address</button>}
  </div>}</Pop>
  {edit === 'icl' && <Manage nav={nav} close={() => setEdit('')} />}{edit === 'naijomi' && <ManageNaijomi close={() => setEdit('')} />}</>
}

/** The main admin says where Naijomi is online, and who besides them may open this profile. */
export function ManageNaijomi({close}:{close:()=>void}) {
  const info = useGet<NjSettings>('/api/naijomi/settings'), [draft,set] = useState<NjSettings|null>(null), [query,search] = useState(''), [busy,act] = useAct(), form = draft ?? info.data
  const save = () => act(async () => { if (!draft) return; const {version,members,address} = draft; await api('PUT','/api/naijomi/settings',{version,members,address}); await refresh(); stale('/api/naijomi'); close() }, 'Naijomi profile updated')
  return <Dialog title="Manage the Naijomi profile" text="For Naijomi admins only. Each person still signs in with their own Naijomi admin account." onClose={close} foot={<><Button onClick={close}>Cancel</Button><Button kind="main" busy={busy} disabled={!draft} onClick={save}>Save changes</Button></>}>
    <Load of={info}>{data => { const f = form ?? data, people = data.people.filter(p=>(p.name+' '+p.email+' '+ROLES[p.role]).toLowerCase().includes(query.trim().toLowerCase()))
      return <div className="business-settings">
        <Text label="Naijomi's web address" value={f.address} onChange={v=>set({...f,address:v})} placeholder="https://" inputMode="url" autoCapitalize="none" autoComplete="off" help="The address members open the app on. We check that Naijomi answers there before saving." />
        <h3>Team access</h3><p className="soft">You always have access. Turn it on only for people who help run Naijomi.</p>
        {data.people.length > 6 && <input type="search" aria-label="Search team members" value={query} placeholder="Search team members" onChange={e=>search(e.target.value)}/>}
        {people.map(p=><Switch key={p.id} value={f.members.includes(p.id)} disabled={p.status!=='active'&&!f.members.includes(p.id)} onChange={v=>set({...f,members:v?[...f.members,p.id]:f.members.filter(x=>x!==p.id)})} label={<><b>{p.name}</b><small>{ROLES[p.role]}, {p.email}{p.status!=='active'?`, ${p.status}`:''}</small></>}/>)}
        {!people.length && <p className="soft">{query?'No matching team members.':'Add accounts in Omira’s Team section first.'}</p>}
      </div> }}</Load>
  </Dialog>
}

/** Both business switches on one person's permissions. */
export const BusinessAccess = (p:{id:string;name:string;role:string}) => <><IclAccess {...p}/><NaijomiAccess {...p}/></>
function NaijomiAccess({id,name,role}:{id:string;name:string;role:string}) {
  const on = isOwner() && role !== 'owner', info = useGet<NjSettings>(on ? '/api/naijomi/settings' : null), [busy,act] = useAct()
  if (!on) return null
  return <div className="icl-access"><Load of={info}>{d => <Switch value={d.members.includes(id)} disabled={busy} label={<><b>Naijomi</b><small>{`Lets ${name} open the Naijomi profile. They also need their own Naijomi admin account.`}</small></>} onChange={v => act(async () => {
    await api('PUT','/api/naijomi/settings',{version:d.version,address:d.address,members:v?[...new Set([...d.members,id])]:d.members.filter(x=>x!==id)}); await info.reload()
  }, v ? `${name} can open the Naijomi profile now` : `${name} no longer sees Naijomi`)}/>}</Load></div>
}

/** The icL switch on one person's permissions, so access is given where every other permission is. Only the main admin sees it. */
export function IclAccess({id,name,role}:{id:string;name:string;role:string}) {
  const owner = isOwner(), info = useGet<Settings>(owner && role !== 'owner' ? '/api/workspaces/icl' : null), [busy,act] = useAct()
  if (!owner) return null
  const title = <><b>icL Digital Services</b><small>{role === 'owner' ? 'The main admin can always use both businesses.' : `Lets ${name} switch between Omira and icL from the business picker at the top of every page.`}</small></>
  if (role === 'owner') return <div className="icl-access"><Switch label={title} value disabled onChange={()=>{}}/></div>
  return <div className="icl-access"><Load of={info}>{d => {
    const on = d.members.includes(id)
    return <Switch label={title} value={on} disabled={busy} onChange={v => act(async () => {
      const members = v ? [...new Set([...d.members,id])] : d.members.filter(x=>x!==id)
      await api('PUT','/api/workspaces/icl',{version:d.version,members,tabs:d.tabs}); await info.reload()
    }, v ? `${name} can use icL Digital Services now` : `${name} no longer sees icL Digital Services`)}/>
  }}</Load></div>
}

function Manage({nav,close}:{nav:Group[];close:()=>void}) {
  const info = useGet<Settings>('/api/workspaces/icl'), [section,choose] = useState<'members'|'tabs'>('members')
  const [draft, set] = useState<ProfileSettings|null>(null), [query, search] = useState(''), [busy,act] = useAct()
  const form = draft ?? info.data
  const flip = (key:'members'|'tabs',id:string) => {
    if (!form) return
    set({...form,[key]:form[key].includes(id) ? form[key].filter(x=>x!==id) : [...form[key],id]})
  }
  const save = () => act(async () => {
    if (!draft) return
    const {version,members,tabs} = draft
    await api('PUT','/api/workspaces/icl',{version,members,tabs})
    await refresh(); close()
  }, 'icL profile updated')
  return <Dialog title="Manage icL Digital Services" text="Data sheets, contact details and lead searches are shared with Omira. Sales progress stays separate." onClose={close}
      foot={<><Button onClick={close}>Cancel</Button><Button kind="main" busy={busy} disabled={!draft} onClick={save}>Save changes</Button></>}>
    <div className="row"><Button on={section==='members'} onClick={()=>{choose('members');search('')}}>Team access</Button><Button on={section==='tabs'} onClick={()=>{choose('tabs');search('')}}>Visible tabs</Button></div>
    <Load of={info}>{data => {
      const current = form ?? data, matches = (v:string) => v.toLowerCase().includes(query.trim().toLowerCase())
      const people = data.people.filter(p=>matches(p.name+' '+p.email+' '+ROLES[p.role]))
      return <div className="business-settings">
        <p className="soft">{section==='tabs' ? 'Choose which pages appear in the icL menu. Shared team and company settings still apply to both profiles.' : 'The main admin always has access. Team members keep their existing tab permissions.'}</p>
        <input type="search" aria-label="Filter list" value={query} placeholder={section==='members'?'Search team members':'Search tabs'} onChange={e=>search(e.target.value)}/>
        {section==='members' ? <>
          {people.map(p=><Switch key={p.id} value={current.members.includes(p.id)} disabled={p.status!=='active'&&!current.members.includes(p.id)} onChange={()=>flip('members',p.id)} label={<><b>{p.name}</b><small>{ROLES[p.role]} · {p.email}{p.status!=='active'?' · '+p.status:''}</small></>}/>)}
          {!people.length && <p className="soft">{query?'No matching team members.':'Add accounts in Omira’s Team section first.'}</p>}
        </> : <>
          {nav.map(g=>{
            const tabs=g.links.flatMap(l=>l.tabs ?? [l]).filter(t=>t.to!=='/' && matches(g.title+' '+t.text))
            return tabs.length ? <section key={g.title}><h3>{g.title||'Tools'}</h3>{tabs.map(t=><Switch key={t.to} label={t.text} value={current.tabs.includes(t.to)} onChange={()=>flip('tabs',t.to)}/>)}</section> : null
          })}
          <Button size="small" onClick={()=>set({...current,tabs:defaultTabs})}>Restore default tabs</Button>
        </>}
      </div>
    }}</Load>
  </Dialog>
}

export function IclHome() {
  usePage('Dashboard')
  const d=useGet<any>('/api/dashboard',60)
  const parts: Record<string,string> = {sales:'/sales/setting',callers:'/sales/setting',meetings:'/sales/calendar',callbacks:'/r/followups',pipeline:'/sales/pipeline',tasks:'/r/tasks',feedback:'/sales/calls'}
  return <div className="page"><Festive place="home" /><Head title="icL Digital Services" text="Sales and operations">
    {can('setterhub',1) && hasTab('/sales/hub') && <A className="btn" to="/sales/hub">Setter hub<ArrowRight size={16}/></A>}
    {can('dialer',2) && hasTab('/sales/dialer') && <A className="btn main" to="/sales/dialer"><PhoneCall size={16}/>Open dialer</A>}
  </Head><PendingTasks />
  <Load of={d}>{x=>{
    const sales=hasTab('/sales/setting') && x.sales
    const enabled = Object.keys(parts).map(k=>PARTS.find(p=>p.key===k)!).filter(p=>hasTab(parts[p.key]!) && p.has(x))
    return <>
      {sales && <Figures items={[
        {label:'Dials today',value:num(sales.today.dials),note:num(sales.yesterday.dials)+' yesterday',icon:PhoneCall,to:'/sales/setting'},
        {label:'Decision makers reached',value:num(sales.today.dms ?? 0),note:'Today',icon:UserRoundCheck,to:'/sales/setting'},
        {label:'Meetings booked',value:num(sales.week.bookings),note:'This week',icon:CalendarDays,to:'/sales/setting?period=week'}
      ]}/>}
      {((can('sheets',2)&&hasTab('/data'))||(can('finder',2)&&hasTab('/data/finder'))) && <section className="linked-data">
        <div className="grow"><b>Shared business data</b><small>Changes to sheets and searches appear in both profiles.</small></div>
        {can('sheets',2)&&hasTab('/data')&&<A className="btn small" to="/data"><Database size={16}/>Data sheets</A>}
        {can('finder',2)&&hasTab('/data/finder')&&<A className="btn small" to="/data/finder"><Radar size={16}/>Lead scraper</A>}
      </section>}
      <div className="cols dash-cards">{enabled.map(p=><div key={p.key} className={p.key==='sales' && !enabled.some(i=>i.key==='callers') ? 's12' : p.size}>{p.show(x,d.reload)}</div>)}</div>
      {!sales && !enabled.length && !can('sheets',2) && !can('finder',2) && <p className="soft">Open your available pages from the menu. Your admin manages tab access in Omira.</p>}
    </>
  }}</Load></div>
}
