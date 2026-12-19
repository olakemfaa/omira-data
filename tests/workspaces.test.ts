import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(),'omira-profiles-'))
Object.assign(process.env,{ OMIRA_DATA:dir, NODE_ENV:'test', PUBLIC_URL:'', SETUP_CODE:'', LOG_LEVEL:'error' })
const {build} = await import('../server/main.ts')
const {one, insert, closeDb, update, now, uuid, count} = await import('../server/db.ts')
const {openSession,createUser} = await import('../server/auth.ts')
const {workspace} = await import('../server/workspace-db.ts')
const {callProfile}=await import('../server/workspace-calls.ts')
const {enqueue}=await import('../server/jobs.ts')
const app = await build()
after(async()=>{ await app.close(); closeDb(); rmSync(dir,{recursive:true,force:true}) })
const person = (role:'owner'|'member') => {
  const id=createUser({name:role,email:role+'@test.invalid',hash:'unused',role})
  return {id,...openSession(id)}
}
const owner=person('owner'), user=person('member')
async function request(icl:boolean, method:'POST'|'GET'|'PUT'|'PATCH', url:string, body?:any, me=owner, status=200){
  const r=await app.inject({ method,url,headers:{host:'127.0.0.1:4780',cookie:'omira_session='+me.token,'x-csrf':me.csrf,...(icl?{'x-workspace':'icl'}:{})},payload:body })
  assert.equal(r.statusCode,status,method+' '+url+' '+r.body.slice(0,300))
  return r.json()
}
test('Opt in, preserve underlying grants, reject stale changes and revoke immediately',async()=>{
  assert.equal((await request(false,'GET','/api/session',undefined,user)).workspace.access,false)
  await request(true,'GET','/api/dashboard',undefined,user,403)
  await request(false,'GET','/api/dashboard?workspace=icl',undefined,user,403)
  const s=await request(false,'GET','/api/workspaces/icl')
  assert.ok(s.tabs.includes('/data/finder') && !s.tabs.includes('/r/staff'))
  const cfg={members:[user.id],tabs:[...s.tabs,'/r/staff'],version:s.version}
  await request(false,'PUT','/api/workspaces/icl',cfg,user,403)
  await request(false,'PUT','/api/workspaces/icl',cfg)
  await request(false,'PUT','/api/workspaces/icl',cfg,owner,409)
  const info=(await request(true,'GET','/api/session',undefined,user)).workspace
  assert.equal(info.active,'icl'); assert.ok(info.tabs.includes('/r/staff'))
  await request(true,'GET','/api/r/staff',undefined,user,403)
  await request(true,'PUT','/api/workspaces/icl',{...cfg,version:s.version+1,members:[]})
  await request(true,'GET','/api/session',undefined,user,403)
})
test('Shared sheets, contact edits and scraper results, separate calls, appointments and deal stages',async()=>{
  const sheet=(await request(true,'POST','/api/sheets',{name:'Print shops (NJ)',state:'NJ'})).id
  assert.ok((await request(false,'GET','/api/sheets')).rows.some((s:any)=>s.id===sheet))
  const lead=(await request(false,'POST','/api/r/leads',{business_name:'Alder Print',phone:'201-555-2124',sheet_id:sheet})).row.id
  update('leads',lead,{stage:'Won',attempts:5,lead_at:now()})
  await request(true,'PATCH','/api/r/leads/'+lead,{email:'alder@shop.test'})
  assert.equal(one('SELECT email FROM leads WHERE id=?',lead).email,'alder@shop.test')
  await request(true,'POST','/api/calls',{leadId:lead,wrap:{outcome:'No answer'}})
  const deal=(await request(true,'POST','/api/r/deals',{name:'Website design',lead_id:lead,stage:'Interested',amount:495})).row
  assert.equal(count('SELECT COUNT(*) FROM calls'),0)
  assert.equal(count('SELECT COUNT(*) FROM deals'),0)
  assert.equal(one('SELECT stage FROM leads WHERE id=?',lead).stage,'Won')
  assert.equal(one('SELECT attempts FROM leads WHERE id=?',lead).attempts,5)
  await workspace.run('icl',async()=>{
    assert.equal(count('SELECT COUNT(*) FROM calls'),1)
    assert.equal(one('SELECT name FROM deals WHERE id=?',deal.id).name,'Website design')
    assert.equal(one('SELECT attempts FROM leads WHERE id=?',lead).attempts,1)
    insert('meetings',{id:uuid(),title:'Consultation',lead_id:lead,starts_at:now()})
    insert('finds',{id:uuid(),title:'Print shop replay',state:'Done',kinds:'[]',states:'["NJ"]',created_at:now()})
    update('leads',lead,{do_not_call:1})
  })
  assert.equal(count('SELECT COUNT(*) FROM meetings'),0)
  assert.equal(count('SELECT COUNT(*) FROM finds'),1)
  assert.equal(one('SELECT do_not_call FROM leads WHERE id=?',lead).do_not_call,1)
  const [left,right]=await Promise.all([request(false,'GET','/api/r/deals'),request(true,'GET','/api/r/deals')])
  assert.equal(left.total,0); assert.equal(right.total,1)
  await request(true,'GET','/api/dashboard')
  await request(true,'GET','/api/hub')
  await request(true,'GET','/api/setting')
  await request(true,'GET','/api/dialer')
  const c=one('SELECT * FROM icl_calls LIMIT 1')
  assert.equal(callProfile('test-id','2015552124',c.started_at,owner.id),'icl')
  assert.equal(callProfile('other','2025557777',c.started_at,owner.id),'omira')
  workspace.run('icl',()=>update('calls',c.id,{provider_id:'test-id'}))
  assert.equal(callProfile('test-id'),'icl')
  const jobId=workspace.run('icl',()=>enqueue('call',c.id))
  assert.equal(one('SELECT workspace FROM jobs WHERE id=?',jobId).workspace,'icl')
  update('jobs',jobId,{state:'done'})
  await new Promise<void>(resolve=>setImmediate(resolve))
  closeDb()
  assert.equal(count('SELECT COUNT(*) FROM calls'),0)
  workspace.run('icl',()=>assert.equal(count('SELECT COUNT(*) FROM calls'),1))
})
test('icL client book and proposals: website and ads clients, waiting on decision, numbers kept apart from Omira',async()=>{
  await request(true,'POST','/api/r/clients',{name:'Maple Daycare',service:'Website',status:'Ended',total_paid:2500,project_fee:2500,start_date:'2025-03-01',industry:'Daycare',contact_name:'Ana Bell',email:'ana@maple.test',service_details:'Five-page site'})
  await request(true,'POST','/api/r/clients',{name:'Oak Dental',service:'Ads',status:'Active',monthly_fee:600,total_paid:3600,ad_platforms:['Google'],ad_budget:1500})
  await request(false,'POST','/api/r/clients',{name:'Omira Client',service:'Virtual assistant',status:'Active',monthly_fee:1800,total_paid:9000})
  const web=await request(true,'GET','/api/book/clients?service=Website'); assert.equal(web.n,1); assert.equal(web.paid,2500); assert.equal(web.ended,1); assert.equal(web.top[0].name,'Maple Daycare')
  const all=await request(true,'GET','/api/book/clients'); assert.equal(all.n,2); assert.equal(all.monthly,600); assert.equal(all.paid,6100); assert.equal(all.services.length,2)
  assert.equal((await request(false,'GET','/api/book/clients')).n,1,'Omira sees only its own clients')
  assert.equal((await request(true,'GET','/api/r/clients?f.service=Ads')).total,1)
  await request(true,'POST','/api/r/proposals',{name:'Birch Gym',service:'Website',status:'Waiting on decision',one_time:3000,met_on:'2026-12-01',decision_by:'2026-12-05',contact_name:'Lee'})
  await request(true,'POST','/api/r/proposals',{name:'Pine Spa',service:'Ads',status:'Won',monthly:500})
  await request(true,'POST','/api/r/proposals',{name:'Elm Print',service:'Virtual assistant',status:'Lost',monthly:1800})
  const p=await request(true,'GET','/api/book/proposals'); assert.equal(p.waiting,1); assert.equal(p.open_once,3000); assert.equal(p.won,1); assert.equal(p.rate,50); assert.equal(p.late,1)
  assert.equal((await request(true,'GET','/api/book/proposals?service=Ads')).n,1); assert.equal((await request(false,'GET','/api/book/proposals')).n,0)
  assert.equal((await request(true,'GET','/api/r/proposals?f.status=Waiting%20on%20decision')).total,1)
})
test('Scraper contacts and email evidence written from icL land in the shared records, and stay apart from sales progress',async()=>{
  const {addRows}=await import('../server/sheets.ts')
  const sheet=(await request(true,'POST','/api/sheets',{name:'Gyms (NY)',state:'NY'})).id, s=one('SELECT * FROM sheets WHERE id=?',sheet)
  const row={business_name:'Peak Fitness',phone:'212-555-0101',town:'Albany',email:'mia@peak.test',email_from:'Website',email_score:88,email_status:'Server accepts it',dm_name:'Mia Ross',dm_score:80,email_others:'info@peak.test (Website, 75% sure)',dm_others:'Sam Lee, Manager (Website)',phone_others:'(212) 555-0199 (Website)'}
  const out=workspace.run('icl',()=>addRows(null,s,[row,{...row,email:'owner@peak.test',dm_name:'Dan Cole',phone_others:'(212) 555-0177 (Yelp)'},{business_name:''}]))
  assert.equal(out.added,1); assert.equal(out.duplicates,1); assert.equal(out.merged,1); assert.equal(out.empty,1); assert.equal(out.ids[0],out.ids[1]); assert.equal(out.ids[2],null)
  const l=one('SELECT * FROM leads WHERE id=?',out.ids[0])
  assert.equal(l.email,'mia@peak.test'); assert.equal(l.email_score,88); assert.equal(l.email_status,'Server accepts it'); assert.equal(l.dm_score,80)
  assert.match(l.email_others,/info@peak\.test/); assert.match(l.email_others,/owner@peak\.test/); assert.match(l.dm_others,/Dan Cole/); assert.match(l.phone_others,/555-0199/); assert.match(l.phone_others,/555-0177/)
  update('leads',l.id,{stage:'Won',attempts:3})
  workspace.run('icl',()=>{ update('leads',l.id,{email_status:'Bounced',attempts:1}); const i=one('SELECT stage, attempts, email_status, email_others FROM leads WHERE id=?',l.id); assert.equal(i.stage,'New lead'); assert.equal(i.attempts,1); assert.equal(i.email_status,'Bounced'); assert.match(i.email_others,/owner@peak/) })
  const o=one('SELECT stage, attempts, email_status FROM leads WHERE id=?',l.id); assert.equal(o.stage,'Won'); assert.equal(o.attempts,3); assert.equal(o.email_status,'Bounced')
  const both=await Promise.all([request(false,'GET','/api/sheets'),request(true,'GET','/api/sheets')]); for (const b of both) assert.equal(b.rows.find((r:any)=>r.id===sheet).emails,1)
})
