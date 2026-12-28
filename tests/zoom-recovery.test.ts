import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const dir=mkdtempSync(join(tmpdir(),'zoom-recovery-'))
Object.assign(process.env,{OMIRA_DATA:dir,NODE_ENV:'test',PUBLIC_URL:'',SETUP_CODE:'',LOG_LEVEL:'error',STORAGE_PAUSED:'1'})
const {build}=await import('../server/main.ts')
const {one,all,update,closeDb,insert,now,saveSetting,uuid}=await import('../server/db.ts')
const {createUser,openSession}=await import('../server/auth.ts')
const {callFor}=await import('../server/zoom.ts')
const {guardZoom,providerEnd}=await import('../server/zoom-recovery.ts')
const app=await build()
after(async()=>{await app.close();closeDb();rmSync(dir,{recursive:true,force:true})})
saveSetting('zoom_embed',true)
const row=(id:string)=>one('SELECT * FROM calls WHERE id=?',id)
let index=0
for(const auto of [false,true]) test((auto?'campaign':'manual')+' recovery, ownership, verification and late evidence',async()=>{
  const uid=createUser({role:'owner',name:'Tester',email:'test'+(++index)+'@example.test',hash:'unused'})
  const first=openSession(uid), second=openSession(uid)
  async function post(url:string,payload:any={},status=200,session=first) {
    const r=await app.inject({method:'POST',url,payload,headers:{host:'127.0.0.1:4780',cookie:'omira_session='+session.token,'x-csrf':session.csrf}})
    assert.equal(r.statusCode,status,url+' '+r.body.slice(0,200))
    return r.json()
  }
  const lead=uuid(),sid=uuid(),number='201555010'+index
  insert('leads',{id:lead,business_name:'Sample',phone:number,phone_norm:number,stage:'New',attempts:0})
  const campaign=uuid()
  if(auto) insert('campaigns',{id:campaign,name:'Sample campaign',status:'Running'})
  if(auto) insert('dial_sessions',{id:sid,campaign_id:campaign,user_id:uid,lead_id:lead,state:'ready',started_at:now(),state_at:now()})
  const session=()=>one('SELECT * FROM dial_sessions WHERE id=?',sid)
  const dial=async(status=200,token=first)=>{
    const r=await post(auto?'/api/dialer/dial':'/api/call/start',{number},status,token)
    return (auto?r.call:r.live)?.id
  }
  const step=(id:string,x:string,data:any={},status=200)=>post(auto?'/api/dialer/'+x:'/api/call/'+id+'/'+x,{callId:id,...data},status)
  const event=(id:string,evidence:string,providerId?:string)=>post('/api/call/'+id+'/evidence',{evidence,providerId})
  const a=await dial()
  await step(a,'cancel')
  assert.equal(row(a).deleted_at,null)
  assert.equal(row(a).zoom_recovery,'check')
  await dial(409,second)
  await event(a,'idle')
  await dial(409,second)
  assert.equal(one('SELECT attempts FROM leads WHERE id=?',lead).attempts,0)
  if(auto) assert.equal(session().lead_id,lead)
  const b=(await post('/api/call/start',{number:'201555012'+index})).live.id
  const old='old'+index
  await event(a,'ringing',old)
  await event(a,'connected',old)
  const r=await event(a,'ended',old)
  assert.ok(r.waiting.some((x:any)=>x.id===a))
  assert.equal(row(a).provider_id,old)
  assert.equal(row(b).provider_id,null)
  assert.equal(row(b).ended_at,null)
  await post('/api/call/'+b+'/ended',{providerId:'other'+index})
  const id=await dial(), providerId='verified'+index
  for(const x of ['connected','missed','ended']) await step(id,x,{providerId:old},409)
  assert.equal(row(id).ended_at,null)
  assert.equal(row(id).outcome,null)
  if(auto) assert.equal(session().call_id,id)
  await step(id,'connected',{providerId})
  await step(id,'ended',{providerId,person:true})
  const confirmed=row(id)
  assert.equal(confirmed.end_source,'person')
  assert.equal(confirmed.seconds,null)
  await step(id,'ended',{providerId,person:true})
  assert.deepEqual(row(id),confirmed)
  if(auto) assert.equal(session().state,'wrapping')
  const wrap={outcome:'Voicemail',notes:'Keep this note'}
  if(auto) await step(id,'wrap',{wrap})
  else await post('/api/calls/'+id+'/result',wrap)
  assert.equal(row(id).seconds,null)
  const snapshot=session()
  await event(id,'connected',providerId)
  await post('/api/call/start',{number:'201555014'+index},409,second)
  const end=new Date(Date.parse(confirmed.started_at)+35000).toISOString()
  providerEnd(callFor({callId:providerId,to:number,uid}),35,end)
  providerEnd(row(id),77,now())
  assert.equal(row(id).ended_at,end)
  assert.equal(row(id).seconds,35)
  assert.equal(row(id).notes,wrap.notes)
  assert.equal(row(id).outcome,wrap.outcome)
  assert.deepEqual(session(),snapshot)
  // Historical duplicates can predate the guard. Never select either by time.
  const same='201555017'+index
  const ids=[uuid(),uuid()]
  for(const id of ids) insert('calls',{id,user_id:uid,number:same,provider:'zoom',started_at:now(),direction:'Outbound',zoom_recovery:id===ids[0]?'idle':null})
  for(const key of ['unknown-b','unknown-a','unknown-b']) {
    assert.throws(()=>callFor({uid,callId:key+index,to:same,seconds:20}),/uniquely match/)
    for(const id of ids) {
      assert.equal(row(id).provider_id,null)
      assert.equal(row(id).outcome,null)
      assert.equal(row(id).ended_at,null)
    }
  }
})
for(const auto of [false,true]) test((auto?'auto':'manual')+' explicit missed files once, delayed replay cannot affect the next call',async()=>{
  const {uid,post}=tester(),sid=uuid(),campaign=uuid(),lead=uuid()
  const number=auto?'2025550163':'2025550164'
  if(auto) {
    insert('campaigns',{id:campaign,name:'Demo',status:'Running'})
    insert('leads',{id:lead,business_name:'Local',phone:number,phone_norm:number,stage:'New',attempts:0})
    insert('dial_sessions',{id:sid,lead_id:lead,campaign_id:campaign,user_id:uid,state:'ready',started_at:now(),state_at:now()})
  }
  const r=await post(auto?'/api/dialer/dial':'/api/call/start',{number})
  const callId=(auto?r.call:r.live).id, providerId=uuid()
  const miss=()=>post(auto?'/api/dialer/missed':'/api/call/'+callId+'/missed',{callId,providerId})
  await miss()
  const c=row(callId), after=one('SELECT * FROM dial_sessions WHERE id=?',sid)
  assert.equal(c.outcome,'No answer')
  assert.ok(c.confirmed_at)
  if(auto) assert.notEqual(after.call_id,callId)
  await miss()
  assert.deepEqual(row(callId),c)
  assert.deepEqual(one('SELECT * FROM dial_sessions WHERE id=?',sid),after)
})
for(const auto of [false,true]) test((auto?'auto':'manual')+' ignores another line, a recording before late embed events, and a mismatched RC end',async()=>{
  const {uid,post}=tester(), sid=uuid(), number=auto?'2025550155':'2025550156'
  const lead=uuid(), campaign=uuid()
  insert('leads',{id:lead,business_name:'Local',phone:number,phone_norm:number,stage:'New',attempts:0})
  if(auto) {
    insert('campaigns',{id:campaign,name:'Local',status:'Running'})
    insert('dial_sessions',{id:sid,lead_id:lead,campaign_id:campaign,user_id:uid,state:'ready',started_at:now(),state_at:now()})
  }
  const act=(callId:string,x:string,providerId:string,status=200)=>post(auto?'/api/dialer/'+x:'/api/call/'+callId+'/'+x,{callId,providerId},status)
  const prior=uuid(), key=uuid(), at=stamp(Date.now()-120000)
  insert('calls',{id:prior,provider:'zoom',provider_id:key,number,user_id:uid,direction:'Outbound',started_at:at,file_id:uuid(),connected_at:at})
  providerEnd(row(prior),undefined,stamp(Date.now()-80000))
  const r=await post(auto?'/api/dialer/dial':'/api/call/start',{number})
  const id=(auto?r.call:r.live).id
  assert.deepEqual(r.priorLines,[key])
  const session=()=>one('SELECT * FROM dial_sessions WHERE id=?',sid)
  const before=session(), snapshot=row(id)
  for(const step of ['ended','connected','missed']) await act(id,step,key,409)
  assert.deepEqual(session(),before)
  assert.deepEqual(row(id),snapshot)
  const exact=uuid()
  providerEnd(callFor({callId:exact,to:number,uid,at:snapshot.started_at}),undefined,now())
  const terminal=row(id)
  await act(id,'connected',exact)
  await act(id,'missed',exact)
  assert.deepEqual(row(id),terminal)
  assert.equal(terminal.seconds,null)
  assert.equal(terminal.outcome,null)
  if(auto) assert.equal(session().state,'wrapping')
  const rc=uuid()
  insert('calls',{id:rc,user_id:uid,provider:'ringcentral',provider_id:'rc:'+rc,number,direction:'Outbound',started_at:now()})
  if(auto) update('dial_sessions',sid,{state:'dialing',call_id:rc})
  await act(rc,'ended','rc:other',409)
  assert.equal(row(rc).ended_at,null)
  if(auto) assert.equal(session().state,'dialing')
})
const {noResult}=await import('../server/callnow.ts')
const {zoomMatch,linkWindowMs}=await import('../server/workspace-calls.ts')
const tester=(role:any='owner')=>{
  const uid=createUser({role,name:'Tester',email:uuid()+'@example.test',hash:'unused'})
  update('users',uid,{grants:{dialer:3}})
  const session=openSession(uid)
  async function post(url:string,payload:any={},expected=200) {
    const r=await app.inject({method:'POST',url,payload,headers:{host:'127.0.0.1:4780',cookie:'omira_session='+session.token,'x-csrf':session.csrf}})
    assert.equal(r.statusCode,expected,url+' '+r.body.slice(0,180))
    return r.json()
  }
  return {uid,post}
}
const stamp=(ms:number)=>new Date(ms).toISOString()
for(const auto of [false,true]) test((auto?'campaign':'manual')+' preserves cancelled rows, unknown ends and protected redials',async()=>{
  const {uid,post}=tester(), other=tester(), number=auto?'2015550152':'2015550151'
  const lead=uuid(), sid=uuid(), campaign=uuid()
  insert('leads',{id:lead,business_name:'Synthetic',phone:number,phone_norm:number,stage:'New',attempts:0})
  if(auto) {
    insert('campaigns',{id:campaign,name:'Fixture',status:'Running'})
    insert('dial_sessions',{id:sid,lead_id:lead,campaign_id:campaign,user_id:uid,state:'ready',started_at:now(),state_at:now()})
  }
  const snapshot=()=>[one('SELECT * FROM dial_sessions WHERE id=?',sid),one('SELECT * FROM leads WHERE id=?',lead)]
  const dial=async(status=200)=>{
    const r=await post(auto?'/api/dialer/dial':'/api/call/start',{number},status)
    return (auto?r.call:r.live)?.id
  }
  const act=(id:string,x:string,data:any={},status=200)=>post(auto?'/api/dialer/'+x:'/api/call/'+id+'/'+x,{callId:id,...data},status)
  const verify=(id:string,evidence:string,status=200,providerId?:string)=>post('/api/call/'+id+'/evidence',{evidence,providerId},status)
  const before=noResult(), a=await dial()
  await act(a,'cancel')
  const queue=snapshot()
  await verify(a,'not_placed',409)
  await verify(a,'idle')
  await other.post('/api/call/'+a+'/evidence',{evidence:'not_placed'},404)
  await verify(a,'not_placed')
  const old=row(a)
  assert.equal(old.zoom_cleared_by,uid)
  assert.ok(old.zoom_cleared_at)
  assert.equal(old.zoom_recovery,'not_placed')
  assert.equal(old.deleted_at,null)
  assert.equal(old.confirmed_at,null)
  assert.deepEqual(snapshot(),queue)
  await post('/api/calls/'+a+'/result',{outcome:'Busy'},409)
  update('calls',a,{started_at:stamp(Date.now()-3*86400000)})
  assert.equal(noResult(),before)
  // A recent attempt can still send late events, so a redial is held for the caller to watch.
  update('calls',a,{started_at:old.started_at})
  const b=await dial(), active=row(b), fresh=snapshot()
  assert.equal(active.zoom_caution,1)
  for(const order of ['rec','rce','erc','ecr','cre','cer']) {
    const id=uuid()
    for(const kind of order) {
      if(kind==='c') assert.throws(()=>callFor({uid,callId:id,to:number,at:row(a).started_at}),/uniquely match/)
      else await verify(a,kind==='r'?'ringing':'ended',200,id)
    }
    for(const x of ['connected','ended','missed']) await act(b,x,{providerId:id},409)
    assert.deepEqual(row(b),active)
    assert.deepEqual(snapshot(),fresh)
  }
  await act(b,'ended',{person:true})
  await verify(b,'reviewed')
  assert.equal(row(b).seconds,null)
  assert.ok(row(b).zoom_cleared_at)
  // The hold on this number ends ten minutes after the old attempts started.
  assert.equal(guardZoom(uid,number),true)
  for(const id of [a,b]) update('calls',id,{started_at:stamp(Date.now()-660000)})
  assert.equal(guardZoom(uid,number),false)
  for(const fields of [{provider_id:uuid()},{file_id:uuid()},{connected_at:now()},{media_url:'fixture'}]) {
    const id=uuid()
    insert('calls',{id,user_id:uid,provider:'zoom',number,zoom_recovery:'idle',zoom_checked_at:now(),...fields})
    await verify(id,'not_placed',409,(fields as any).provider_id)
    assert.equal(row(id).zoom_recovery,'idle')
  }
})
test('start boundaries, late evidence, two callers, exact shared ID and independent ownership',()=>{
  const {uid}=tester(),other=tester().uid, base=Date.now()-3600000
  let index=0
  function candidate(fields:object={}) {
    const id=uuid(), number='20255501'+(10+index++)
    insert('calls',{id,number,user_id:uid,direction:'Outbound',provider:'zoom',started_at:stamp(base),...fields})
    return row(id)
  }
  for(const delta of [-1,0,linkWindowMs,linkWindowMs+1]) {
    const c=candidate(), find=()=>zoomMatch(uuid(),c.number,stamp(base+delta),uid)
    if(delta<0) assert.throws(find,/uniquely match/)
    else if(delta>linkWindowMs) assert.equal(find(),undefined)
    else assert.equal(find().id,c.id)
  }
  for(const fields of [{zoom_recovery:'idle',zoom_checked_at:stamp(base+20)},{end_source:'person',ended_at:stamp(base+20)}]) {
    const c=candidate(fields)
    for(const delta of [21,3*86400000]) {
      const id=uuid()
      assert.throws(()=>callFor({to:c.number,uid,callId:id,at:stamp(base+delta)}),/uniquely match/)
      assert.ok(one('SELECT key FROM zoom_holds WHERE provider_id=?',id))
      assert.equal(row(c.id).provider_id,null)
    }
  }
  const shared=candidate({provider_id:uuid()})
  const meta={uid:other,to:'+1'+shared.number,callId:shared.provider_id,at:stamp(base+50)}
  assert.equal(callFor(meta).id,shared.id)
  assert.equal(row(shared.id).user_id,uid)
  assert.equal(row(shared.id).zoom_owner,other)
  assert.throws(()=>callFor({...meta,at:stamp(base-1)}),/uniquely match/)
  const unknown=candidate()
  assert.throws(()=>callFor({...meta,callId:uuid(),to:unknown.number}),/uniquely match/)
  candidate({number:unknown.number,user_id:other})
  assert.throws(()=>callFor({...meta,callId:uuid(),to:unknown.number}),/uniquely match/)
})
test('owner test mode ignores injected targets and protects the queue, roles, stop and unsent cancellation',async()=>{
  const {uid,post}=tester(), lead=uuid(), campaign=uuid(), number='2025550199'
  insert('campaigns',{id:campaign,name:'Live fixture',status:'Running'})
  insert('leads',{id:lead,business_name:'Demo',phone:'2025550198',phone_norm:'2025550198',stage:'New',attempts:0})
  insert('followups',{id:uuid(),lead_id:lead,owner_id:uid,status:'Open',kind:'Callback',due_at:stamp(Date.now()-600000)})
  const target='/api/dialer/test', d='/api/dialer/'
  const snap=()=>['leads','lead_leases','campaigns','followups'].map(t=>all('SELECT * FROM '+t))
  const before=snap()
  for(const role of ['admin','setter','member','va']) await tester(role).post(target,{number},403)
  await post(target,{number:'2025550198'},409)
  for(const mode of ['stop','skip','pause','next','unsent','missed','answered','confirmed']) {
    const test=(await post(target,{number})).session
    const dial={expectedLead:test.id,expectedAt:test.state_at,number:'2025550198'}
    await post(target,{number},409)
    await post(d+'dial',{...dial,expectedLead:lead},409)
    if(['stop','skip','pause','next'].includes(mode)) {
      await post(d+mode)
      assert.equal(one('SELECT id FROM calls WHERE user_id=?',uid),undefined)
      continue
    }
    const c=(await post(d+'dial',dial)).call, callId=c.id
    assert.equal(c.number,'+1'+number)
    assert.equal(c.lead_id,null)
    await post(d+'stop',{},409)
    if(mode==='unsent') {
      await post(d+'cancel',{callId,unsent:true})
      assert.equal(row(callId).zoom_recovery,'not_placed')
      assert.equal(row(callId).deleted_at,null)
    } else if(mode==='missed') await post(d+'missed',{callId,providerId:uuid()})
    else {
      if(mode==='answered') await post(d+'connected',{callId,providerId:uuid()})
      await post(d+'ended',{callId,person:mode==='confirmed'})
      await post(d+'wrap',{callId,wrap:{outcome:'Interested'}})
      assert.equal(row(callId).outcome,'Other')
    }
    assert.equal(one('SELECT id FROM dial_sessions WHERE user_id=? AND ended_at IS NULL',uid),undefined)
    assert.deepEqual(snap(),before)
  }
})
