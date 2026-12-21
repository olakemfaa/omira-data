import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
const dir=mkdtempSync(join(tmpdir(),'omira-workflow-'))
Object.assign(process.env,{ OMIRA_DATA:dir,NODE_ENV:'test',PUBLIC_URL:'',SETUP_CODE:'',LOG_LEVEL:'error' })
const {build}=await import('../server/main.ts')
const {createUser,openSession}=await import('../server/auth.ts')
const {insert,uuid,one,now,update,closeDb}=await import('../server/db.ts')
const app=await build()
after(async()=>{await app.close();closeDb();rmSync(dir,{recursive:true,force:true})})
function person(role:'owner'|'member'){
  const id=createUser({role,email:uuid()+'@example.test',name:'Example',hash:'unused'})
  return {id,...openSession(id)}
}
const boss=person('owner'), setter=person('member'), other=person('member')
update('users',setter.id,{grants:{dialer:3,calls:1,followups:1}})
async function request(method:'GET'|'POST',url:string,payload?:any,status=200,user=boss){
  const res=await app.inject({method,url,payload,headers:{host:'127.0.0.1:4780',cookie:'omira_session='+user.token,'x-csrf':user.csrf}})
  assert.equal(res.statusCode,status,url+' '+res.body.slice(0,160))
  return res.json()
}
const sheet=uuid(), campaign=uuid(), lead=uuid()
insert('sheets',{id:sheet,name:'Test',created_at:now()})
insert('campaigns',{id:campaign,status:'Running',name:'Test',sheet_id:sheet,from_hour:'00:00',to_hour:'24:00'})
test('sheet imports and subsequent lead conversions reconcile with each drilldown',async()=>{
  for(const i of [0,1,2]) insert('leads',{id:i?uuid():lead,sheet_id:sheet,row_no:i,business_name:'Synthetic',stage:'New lead',phone_norm:i<2?'5550100':'',lead_at:i?null:now(),created_at:i?now():'2001-01-01T00:00:00.000Z'})
  const a=(await request('GET','/api/dashboard')).activity
  for(const [kind,values,n] of [['lead',a.leads,1],['sheet',a.businesses,2]] as const){
    assert.equal(values.reduce((s:number,v:number)=>s+v,0),n)
    assert.equal((await request('GET','/api/activity?kind='+kind+'&from='+a.days[0])).rows.length,n)
  }
  const preview=await request('GET','/api/dialer/readiness/'+campaign)
  assert.equal(preview.counts.Repeats,1)
  assert.equal(preview.counts['Missing number'],1)
  assert.equal(one('SELECT COUNT(*) n FROM lead_leases').n,0)
})
test('duplicate checks use a phone lookup per row and keep numbers on different sheets independent',async()=>{
  const {duplicate}=await import('../server/call-work.ts')
  const {all}=await import('../server/db.ts')
  const plan=all(`EXPLAIN QUERY PLAN SELECT l.id FROM leads l WHERE l.sheet_id=? AND l.deleted_at IS NULL AND NOT ${duplicate}`,sheet)
  assert.ok(plan.some(p=>/SEARCH z USING .*leads_phone/.test(p.detail)),JSON.stringify(plan))
  insert('leads',{id:uuid(),sheet_id:uuid(),row_no:-1,business_name:'Elsewhere',phone_norm:'5550100'})
  const pre=await request('GET','/api/dialer/readiness/'+campaign+'?bucket=Repeats')
  assert.equal(pre.rows.length,1)
  assert.notEqual(pre.rows[0].id,lead)
})
test('retry, duplicate, explicit installment and changed receipt',async()=>{
  const id=uuid()
  insert('staff',{id,name:'Demo',status:'Working',pay_usd:25,created_at:now(),updated_at:now()})
  const b={receipt:uuid(),month:now().slice(0,7),paid_on:now().slice(0,10),status:'Planned',people:[{id,usd:25}]}
  const pay=(body:any,status=200)=>request('POST','/api/payroll',body,status)
  assert.deepEqual(await pay(b),await pay(b))
  await pay({...b,receipt:uuid()},409)
  await pay({...b,status:'Sent'},409)
  assert.equal(one('SELECT COUNT(*) n FROM staff_payments').n,1)
  await pay({...b,receipt:uuid(),installment:true})
  assert.equal(one('SELECT COUNT(*) n FROM staff_payments').n,2)
  await request('GET','/api/payroll')
})
test('closer conflict returns alternatives without meeting details',async()=>{
  const at=new Date(Date.now()+36e5).toISOString()
  insert('meetings',{id:uuid(),starts_at:at,minutes:30,closer_id:boss.id,title:'Private',status:'Scheduled'})
  const x=await request('GET','/api/booking-check?at='+at+'&closer='+boss.id)
  assert.equal(x.conflict,true)
  assert.ok(x.slots.length>0 && !JSON.stringify(x).includes('Private'))
})
test('only supervisors can transfer a late promise and a stale transfer fails',async()=>{
  const id=uuid()
  insert('followups',{id,lead_id:lead,due_at:now(),status:'Open',owner_id:boss.id,reason:'Requested'})
  const body={owner:boss.id,to:setter.id}, url='/api/coverage/'+id
  await request('POST',url,body,403,setter)
  await request('POST',url,body)
  await request('POST',url,body,409)
  assert.equal(one('SELECT owner_id FROM followups WHERE id=?',id).owner_id,setter.id)
})
test('coaching is tied to the reviewed call and acknowledgment revision',async()=>{
  const id=uuid(), url='/api/calls/'+id
  insert('calls',{id,user_id:setter.id,title:'Demo',started_at:now(),media_url:'example'})
  await request('POST',url+'/coach',{action:'Practice greeting',seconds:12})
  const {revision}= (await request('GET',url,undefined,200,setter)).call.coaching
  await request('POST',url+'/coach',{step:'practiced',revision},409,setter)
  for(const step of ['acknowledged','practiced']) await request('POST',url+'/coach',{step,revision},200,setter)
})
test('only permitted accounts can see onboarding and services',async()=>{
  await request('GET','/api/onboarding',undefined,403,other)
  await request('GET','/api/settings/services',undefined,403,other)
  assert.ok((await request('GET','/api/onboarding')).rows.length)
  const {createBackup}=await import('../server/backup.ts')
  createBackup()
  const a=await request('POST','/api/settings/restore-check',{})
  assert.equal((await request('GET','/api/settings/services')).checked.at,a.at)
})
test('recording resumes at verified chunk and refuses changed contents',async()=>{
  const id=uuid(),url='/api/interviews/'+id+'/upload'
  insert('interviews',{id,name:'Synthetic',held_at:now()})
  const buf=Buffer.alloc(4194304,7), hash=createHash('sha256').update(buf).digest('hex')
  const b={name:'demo.wav',size:buf.length*2,hashes:[hash,hash]}
  const first=await request('POST',url,b)
  const r=await app.inject({method:'POST',url:url+'/'+first.upload+'?at=0',headers:{host:'127.0.0.1:4780',cookie:'omira_session='+boss.token,'x-csrf':boss.csrf,'content-type':'multipart/form-data; boundary=xxPart'},
    payload:Buffer.concat([Buffer.from('--xxPart\r\nContent-Disposition: form-data; name="file"; filename="part.bin"\r\nContent-Type: application/octet-stream\r\n\r\n'),buf,Buffer.from('\r\n--xxPart--\r\n')])})
  assert.equal(r.statusCode,200,r.body.slice(0,100))
  const next=await request('POST',url,b)
  assert.equal(next.got,buf.length)
  await request('POST',url,{...b,hashes:[hash,'0'.repeat(64)]},409)
})
