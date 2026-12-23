import { useEffect, useState } from 'react'
import { api, can, clock, go, num, stale, useAct, useGet, useUser, when, zone } from './lib.ts'
import { Alert, Button, Card, Load, Pick, Text } from './ui.tsx'
import { bothWhen, useNow } from './zones.tsx'
import { timeIn, zoneName } from '../../shared/zones.ts'

const hour = (v:string) => { const [h,m]=v.split(':').map(Number) as [number,number]; return `${h%12||12}:${String(m).padStart(2,'0')} ${h%24<12?'AM':'PM'}` }
/** Why nobody in a campaign can be called right now, and when that changes. The page loads again by itself at that moment. */
export function HoursNote({c,reload}:{c:any;reload:()=>void}){
  const t=useNow(), at=c?.opens?.at
  useEffect(()=>{ if(!at) return; const wait=Date.parse(at)-Date.now()+1500, x=setTimeout(reload,Math.min(Math.max(wait,1500),2_000_000_000)); return ()=>clearTimeout(x) },[at])
  if(!c?.opens) return null
  return <Alert tone="warn"><b>Nobody can be called yet.</b> It is {c.zones.slice(0,3).map((z:string)=>`${timeIn(t,z)} ${zoneName(z)}`).join(', ')} for them, and this campaign calls Monday to Friday, {hour(c.from_hour||'09:00')} to {hour(c.to_hour||'17:00')} their time. {c.opens.say}{can('campaigns',3) && <div style={{marginTop:10}}><Button size="small" onClick={()=>go(`/r/campaigns/${c.id}`)}>Change the hours</Button></div>}</Alert>
}
export function Readiness({id}:{id:string}){
  const [bucket,pick]=useState(''), [page,setPage]=useState(0)
  const d=useGet('/api/dialer/readiness/'+id+'?bucket='+encodeURIComponent(bucket)+'&page='+page)
  return <Load of={d}>{x=><div className="stack">
    <div className="row between"><b>Campaign readiness</b><Button size="small" onClick={d.reload}>Refresh counts</Button></div>
    {!x.counts.Callable && x.counts['Outside hours']>0 && <p><b>{num(x.counts['Outside hours'])} {x.counts['Outside hours']===1?'number is':'numbers are'} ready.</b> They move to Callable when calling hours open.</p>}
    <small className="soft">Sheet only. Promised callbacks are assigned separately and come first.</small>
    <div className="chips">{['Callable','Repeats','Missing number','Do not call','Outside hours','Assigned','Known from another sheet','Resting or excluded'].map(k=>
      <button className="chip" key={k} aria-pressed={k===bucket} onClick={()=>{pick(k===bucket?'':k);setPage(0)}}>{k} · {x.counts[k]||0}</button>)}</div>
    {bucket && <><ul className="list">{x.rows.map((r:any)=><li key={r.id}>{r.business_name}</li>)}</ul>
      <div className="row"><Button size="small" disabled={!page} onClick={()=>setPage(page-1)}>Previous</Button>
      <Button size="small" disabled={!((page+1)*25<x.counts[bucket])} onClick={()=>setPage(page+1)}>Next</Button></div></>}
  </div>}</Load>
}
export function Coverage(){
  const d=useGet('/api/coverage',60), [busy,act]=useAct(), [to,setTo]=useState<Record<string,string>>({})
  if(d.error) return <Card>Could not load overdue callbacks. <Button size="small" onClick={d.reload}>Retry</Button></Card>
  if(!d.data?.people) return null
  return <Card><details><summary>Hand off overdue callbacks ({d.data.rows.length})</summary>
    <div className="row between">{!d.data.rows.length && <small>No overdue callbacks to hand off.</small>}
      <Button size="small" busy={d.busy} onClick={d.reload}>Refresh callbacks</Button></div>
    <ul className="list">{d.data.rows.map((f:any)=><li key={f.id} className="wrap">
      <span className="grow"><b>{f.business_name}</b> · {f.owner || 'Unassigned'} · {bothWhen(f.due_at, f.tz)}
        <small data-sensitive>{[f.reason,f.notes,f.recent].filter(Boolean).join(' · ')}</small></span>
      <Pick small label="New caller" any="Choose caller" value={to[f.id]||''} onChange={v=>setTo({...to,[f.id]:v})}
        options={d.data.people.filter((u:any)=>u.id!==f.owner_id).map((u:any)=>[u.id,u.name])}/>
      <Button size="small" busy={busy} disabled={!to[f.id]} onClick={()=>act(async()=>{
        try { await api('POST','/api/coverage/'+f.id,{owner:f.owner_id,to:to[f.id]}); stale('/api/alerts','/api/r/followups','/api/dashboard') }
        finally { await d.reload() }
      },'Callback reassigned')}>Reassign</Button></li>)}</ul></details></Card>
}
export function Times({at,lead,closer,pick}:{at:string;lead?:string|null;closer?:string;pick:(at:string)=>void}){
  const d=useGet('/api/booking-check?'+new URLSearchParams({at,lead:lead||'',closer:closer||''}))
  return <Load of={d}>{x=>{
    const format=(v:string,tz:string)=>new Date(v).toLocaleString('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZone:tz})
    return <div className="stack"><div className="times-two"><div><span>For them, {zoneName(x.tz)}{x.assumed?' (assumed, no state on file)':''}</span><b>{format(at,x.tz)}</b></div>
      <div><span>For you, {zoneName(zone())}</span><b>{format(at,zone())}</b></div></div>{x.weekend && <strong>Weekend in the prospect’s time zone</strong>}
      {closer && <><b role="status">{x.conflict?'Closer already booked. Pick another time.':'No conflicting meeting in Omira'}</b>
        {!!x.slots.length && <><small>Next open half hours, in their time ({zoneName(x.tz)})</small><div className="chips">{x.slots.map((s:string)=>
          <button className="chip" key={s} onClick={()=>pick(s)}>{format(s,x.tz)}</button>)}</div></>}</>}
    </div>
  }}</Load>
}
export function Coaching({call,mark,jump,reload}:{call:any;mark:number;jump:(s:number)=>void;reload:()=>void}){
  const mine=useUser().id===call.user_id, [busy,act]=useAct(), [note,setNote]=useState(''), c=call.coaching
  if(!call.user_id || (!c && !call.canReview)) return null
  const save=(body:any)=>act(async()=>{await api('POST','/api/calls/'+call.id+'/coach',body); setNote('');reload()},'Coaching updated')
  return <Card title="Coaching action"><div className="stack">
    {c && <><Button onClick={()=>jump(c.seconds)}>Listen from {clock(c.seconds)}</Button><p className="pre">{c.action}</p>
      <small>{c.practiced?'Practiced '+when(c.practiced):c.acknowledged?'Acknowledged '+when(c.acknowledged):'Awaiting acknowledgment'}</small>
      {mine && !c.practiced && <Button busy={busy} onClick={()=>save({revision:c.revision,step:c.acknowledged?'practiced':'acknowledged'})}>{c.acknowledged?'Mark practiced':'Acknowledge'}</Button>}</>}
    {call.canReview && <><Text label="Choose a transcript line or recording position, then give one action" value={note} onChange={setNote}/>
      <Button busy={busy} disabled={!note.trim()} onClick={()=>save({seconds:mark,action:note})}>{c?'Replace action':'Request acknowledgment'} at {clock(mark)}</Button></>}
  </div></Card>
}
