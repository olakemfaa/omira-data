import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const dir=mkdtempSync(join(tmpdir(),'zoom-recovery-'))
Object.assign(process.env,{OMIRA_DATA:dir,NODE_ENV:'test',PUBLIC_URL:'',SETUP_CODE:'',LOG_LEVEL:'error',STORAGE_PAUSED:'1'})
const {build}=await import('../server/main.ts')
const {one,closeDb,insert,now,saveSetting,uuid}=await import('../server/db.ts')
const {createUser,openSession}=await import('../server/auth.ts')
const {callFor}=await import('../server/zoom.ts')
const {providerEnd}=await import('../server/zoom-recovery.ts')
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
