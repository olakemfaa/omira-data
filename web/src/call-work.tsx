import { Fragment, useState } from 'react'
import { CalendarCheck, RefreshCw } from 'lucide-react'
import './dayreport.css'
import { api, clock, stale, useAct, useGet, useUser, when, zone } from './lib.ts'
import { Button, Card, Load, Pick, Text } from './ui.tsx'
import { bothWhen } from './zones.tsx'
import { zoneName } from '../../shared/zones.ts'

export function Readiness({id}:{id:string}){
  const [bucket,pick]=useState(''), [page,setPage]=useState(0)
  const d=useGet('/api/dialer/readiness/'+id+'?bucket='+encodeURIComponent(bucket)+'&page='+page)
  return <Load of={d}>{x=><div className="stack">
    <div className="row between"><b>Campaign readiness</b><Button size="small" onClick={d.reload}>Refresh counts</Button></div>
    <small className="soft">Sheet only. Promised callbacks are assigned separately and come first.</small>
    <div className="chips">{['Callable','Repeats','Missing number','Do not call','Assigned','Known from another sheet','Resting or excluded'].map(k=>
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
/** Two open times to say out loud: a morning and an afternoon, in the prospect's own time. One press puts the chosen one in as the booking. */
export function TwoTimes({lead,closers=[],at,pick,slim}:{/** One row, for beside a call, where every button has to stay in view. */slim?:boolean;lead?:any;closers?:any[];at?:string|null;pick:(at:string,closer:string)=>void}){
  const [skip,setSkip]=useState(0), who=closers.find(c=>c.id===lead?.closer)??closers[0], d=useGet<any>('/api/offer-times?'+new URLSearchParams({lead:lead?.id||'',closer:who?.id||'',skip:String(skip)}),120), x=d.data
  if(!x || (!x.times.length && !skip)) return null
  const part=(v:string,o:any)=>new Date(v).toLocaleString('en-US',{...o,timeZone:x.tz}), away=Date.parse(x.times.at(-1)??'')-Date.now()>6*864e5
  const say=(v:string)=>part(v,{weekday:'long',...(away?{month:'long',day:'numeric'}:{})})+' at '+part(v,{hour:'numeric',minute:'2-digit'}).replace(':00','')
  const book=(t:string)=>pick(t,who?.id??''), other=()=>setSkip(skip>=14?0:skip+2)
  if(slim) return <section className="two-times slim" aria-label="Two times to offer"><b>Offer<small>their time</small></b>
    {x.times.length ? x.times.map((t:string,i:number)=><Fragment key={t}>{i>0&&<span className="soft">or</span>}<button type="button" className="chip" aria-pressed={at===t} aria-label={`Book ${say(t)}, their time`} title={`Would ${x.times.map(say).join(' or ')} work better for you?`} onClick={()=>book(t)}>{part(t,{weekday:'short',...(away?{month:'short',day:'numeric'}:{})})} {part(t,{hour:'numeric',minute:'2-digit'}).replace(':00','')}</button></Fragment>) : <span className="soft">No more open times</span>}
    <button type="button" className="two-more" aria-label="Neither works, show two other times" title="Neither works: show two other times" onClick={other}><RefreshCw size={16} aria-hidden/></button></section>
  return <section className="two-times" aria-label="Two times to offer"><p><small>Offer two times{x.assumed?', Eastern because no state is on file':`, in their time (${zoneName(x.tz)})`}</small>
      {x.times.length>1 ? <q>Would {say(x.times[0])} or {say(x.times[1])} work better for you?</q> : <span className="soft">No more open times this far ahead.</span>}</p>
    <div className="chips">{x.times.map((t:string)=><button key={t} type="button" className="chip" aria-pressed={at===t} title={'Book this time'+(who?` with ${who.name}`:'')} onClick={()=>book(t)}><CalendarCheck size={15} aria-hidden/>{say(t)}</button>)}
      <button type="button" className="link" onClick={other}>Neither works</button></div></section>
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
  return <Card title="Coaching action" className="call-action"><div className="stack">
    {c && <><Button onClick={()=>jump(c.seconds)}>Listen from {clock(c.seconds)}</Button><p className="pre">{c.action}</p>
      <small>{c.practiced?'Practiced '+when(c.practiced):c.acknowledged?'Acknowledged '+when(c.acknowledged):'Awaiting acknowledgment'}</small>
      {mine && !c.practiced && <Button busy={busy} onClick={()=>save({revision:c.revision,step:c.acknowledged?'practiced':'acknowledged'})}>{c.acknowledged?'Mark practiced':'Acknowledge'}</Button>}</>}
    {call.canReview && <><Text long label="Choose a transcript line or recording position, then give one action" value={note} onChange={setNote}/>
      <Button busy={busy} disabled={!note.trim()} onClick={()=>save({seconds:mark,action:note})}>{c?'Replace action':'Request acknowledgment'} at {clock(mark)}</Button></>}
  </div></Card>
}
