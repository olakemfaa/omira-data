import { useState } from 'react'
import { Festive } from './holidays.tsx'
import { ArrowRight, CalendarDays, Check, ChevronDown, Database, PhoneCall, Radar, Settings2, UserRoundCheck } from 'lucide-react'
import { ROLES, type Role } from '../../shared/schema.ts'
import { defaultTabs, type ProfileSettings } from '../../shared/workspaces.ts'
import { can, get, isIcl, hasTab, isOwner, api, num, refresh, switchProfile, useAct, useGet, usePage } from './lib.ts'
import { A, Button, Dialog, Figures, Head, Load, Pop, Switch } from './ui.tsx'
import { PARTS } from './dashboard.tsx'

type Group = { title: string; links: {to:string; text:string; tabs?: {to:string; text:string}[]}[] }
type Member = { id:string; name:string; email:string; role:Role; status:string }
type Settings = ProfileSettings & { people:Member[] }

export function WorkspaceMenu({nav}:{nav:Group[]}) {
  const [edit, setEdit] = useState(false), [busy, act] = useAct()
  if (!get().session?.workspace?.access) return null
  const change = (next:'omira'|'icl') => act(async () => {
    if (can('dialer', 2)) {
      const [phone,dialer] = await Promise.all([api('GET','/api/call'),api('GET','/api/dialer')])
      if (phone.live || ['dialing','talking','wrapping'].includes(dialer.session?.state)) throw Error('Finish your call and save its result before switching profiles.')
    }
    switchProfile(next)
  })
  return <><Pop label="Business profiles" button={o => <button className="business-picker" aria-label="Switch business profile" disabled={busy} {...o}>
    <span className="biz-dot" /><span>{isIcl() ? 'icL Digital' : 'Omira'}</span><ChevronDown size={15}/>
  </button>}>{close => <div className="business-list">
    <p>Business profiles</p>
    {(['omira','icl'] as const).map(id => {
      const active = (id === 'icl') === isIcl()
      return <button key={id} className="item" aria-pressed={active} onClick={() => {close(); if (!active) change(id)}}>
        <span aria-hidden="true" className={'business-badge ' + id}>{id === 'icl' ? 'icL' : 'O'}</span>
        <b className="grow">{id === 'icl' ? 'icL Digital Services' : 'Omira Data'}</b>{active && <Check size={17}/>}
      </button>
    })}
    {isOwner() && <button className="item manage-icl" onClick={() => {close();setEdit(true)}}><Settings2 size={17}/> Who can use icL, and its pages</button>}
  </div>}</Pop>
  {edit && <Manage nav={nav} close={() => setEdit(false)} />}</>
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
  </Head>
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
