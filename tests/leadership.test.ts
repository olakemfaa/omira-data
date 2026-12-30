import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'omira-staff-access-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts')
const { one, closeDb, insert, update, uuid, now } = await import('../server/db.ts')
const { createUser, openSession } = await import('../server/auth.ts')
const { executiveId } = await import('../server/leadership.ts')
const app = await build()
after(async () => { await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
function person(role: 'owner'|'admin'|'executive'|'member'|'hr', tier: string, email = uuid() + '@example.test') {
  const id = createUser({ name: 'Same name', role, hash: 'unused', email })
  insert('staff', { id: uuid(), user_id: id, name: 'Same name', tier, created_at: now(), updated_at: now() })
  return { id, ...openSession(id) }
}
const owner = person('owner', 'Executive'), admin = person('admin', 'Agent'), senior = person('member', 'Executive')
const executive = person('member', 'Executive', 'executive@example.test'), peer = person('executive', 'Commander')
const junior = person('member', 'Agent'), manager = person('member', 'Commander')
const path = '/api/staff-permissions'
async function req(me: typeof owner, method: 'GET'|'PUT'|'PATCH'|'POST', url: string, payload?: any, status = 200) {
  const res = await app.inject({ method, url, payload, headers: { host: '127.0.0.1:4780', cookie: 'omira_session=' + me.token, 'x-csrf': me.csrf } })
  assert.equal(res.statusCode, status, url + ' ' + res.body.slice(0, 200))
  return res.json()
}
test('Executive Admin is assigned by the owner by account ID, with immediate owner revocation and lower staff only', async () => {
  assert.equal(executiveId(), null)
  await req(owner, 'PUT', path + '/executive', { id: executive.id })
  assert.equal(executiveId(), executive.id)
  assert.equal((await req(junior, 'GET', '/api/session')).executiveId, executive.id)
  const list = await req(executive, 'GET', path)
  assert.deepEqual(new Set(list.rows.map((u:any) => u.id)), new Set([junior.id, manager.id]))
  assert.equal(list.options, undefined)
  await req(junior, 'GET', path, undefined, 403)
  const changes = { tasks: 1, 'view:tasks': 1, dialer: 3 }
  const change = (id: string, status = 200) => req(executive, 'PATCH', path + '/' + id, { changes }, status)
  for (const target of [owner, admin, executive, senior, peer]) await change(target.id, 403)
  await req(executive, 'PUT', path + '/executive', { id: manager.id }, 403)
  for (const k of ['watch', 'team', 'settings', 'connections', 'role', '__proto__'])
    await req(executive, 'PATCH', path + '/' + junior.id, { changes: { [k]: 4 } }, 403)
  await req(executive, 'PATCH', path + '/' + junior.id, { changes, role: 'admin' }, 422)
  await req(executive, 'PATCH', '/api/team/' + junior.id, { role: 'admin' }, 403)
  await change(junior.id)
  const user = (await req(junior, 'GET', '/api/session')).user
  assert.equal(user.grants.dialer, 3)
  assert.equal(user.grants['view:tasks'], 1)
  assert.equal(user.role, 'member')
  await change(manager.id)
  update('staff', one('SELECT id FROM staff WHERE user_id=?', manager.id).id, { tier: 'Executive' })
  await change(manager.id, 403)
  await req(owner, 'PUT', path + '/executive', { id: null })
  assert.equal(executiveId(), null)
  await change(junior.id, 403)
})

test('new member approvals and invitations stay separate from account administration', async () => {
  const hr = person('hr','Commander'), route = path + '/joining/' + hr.id
  await req(owner,'PUT',path + '/executive',{id: executive.id})
  for (const who of [executive, hr]) {
    const id = uuid()
    const {store}=await import('../server/files.ts')
    const data=await (await import('sharp')).default({create:{width:160,height:160,channels:3,background:'#026734'}}).jpeg().toBuffer()
    const photo=store({name:'test.jpg',data},{resource:'avatar',recordId:id}).id
    insert('account_requests',{id,photo,birthday:'1995-06-24',job_title:'Support', email:id+'@example.test',name:'Test Member',phone:'1234567890',address:'Private address',created_at:now(),status:'pending',password_hash:'unused'})
    const rows = (await req(who,'GET','/api/requests')).rows
    assert.ok(rows.find((x:any) => x.id === id && !x.address && !x.phone && !x.password_hash))
    for (const extra of [{role:'admin'}, {role:'hr'}, {grants:{team:4}}, {staffId:'other'}, {staff:{badge:'HR'}}])
      await req(who,'POST','/api/requests/'+id,{approve:true,...extra},403)
    const made = await req(who,'POST','/api/requests/'+id,{approve:true})
    assert.equal(one('SELECT role FROM users WHERE id=?',made.userId).role,'member')
    await req(who,'GET','/api/team',undefined,403)
    await req(who,'POST','/api/invites/staff',{kind:'Virtual assistant',role:'executive'},403)
    assert.ok((await req(who,'POST','/api/invites/staff',{kind:'Virtual assistant',role:'member'})).link)
    await req(who,'PUT',route,{approve:true,invite:true},403)
  }
  await req(owner,'PUT',route,{approve:false,invite:true})
  await req(hr,'GET','/api/requests',undefined,403)
  await req(hr,'POST','/api/invites/staff',{kind:'Virtual assistant',role:'member'})
  await req(owner,'PUT',route,{approve:true,invite:false})
  await req(hr,'GET','/api/requests')
  await req(hr,'POST','/api/invites/staff',{kind:'Virtual assistant',role:'member'},403)
  await req(owner,'PUT',path+'/executive',{id:null})
  await req(executive,'GET','/api/requests',undefined,403)
})

test('private preferences persist, use safe defaults and respect executive revocation', async () => {
  await req(owner,'PUT',path+'/executive',{id:executive.id})
  for (const who of [owner,executive,senior,junior]) {
    await req(who,'PATCH','/api/me',{prefs:{welcomed:true}})
    await req(who,'PATCH','/api/me',{prefs:{personal:{executive:true,name:who.id.slice(0,6),motto:'Only for '+who.id,ambient:'bad',birthday:true,birthdayDate:'02-31',motion:'Expressive',messages:'Glass'}}})
    const p = (await req(who,'GET','/api/session')).user.prefs
    assert.equal(p.welcomed,true)
    assert.equal(p.personal.executive,who===owner||who===executive)
    assert.equal(p.personal.motto,'Only for '+who.id)
    assert.equal(p.personal.birthdayDate,'')
    assert.equal(p.personal.motion,'Expressive')
    assert.equal(p.personal.messages,'Glass')
    assert.equal(p.personal.ambient,'Off')
  }
  assert.ok(!JSON.stringify(await req(owner,'GET','/api/team')).includes('Only for'))
  await req(owner,'PUT',path+'/executive',{id:null})
  assert.equal((await req(executive,'GET','/api/session')).user.prefs.personal.executive,false)
})

test('paired appearance is owner-only, applies once and preserves independent choices', async () => {
  const enable = path + '/executive-appearance', pair = { executiveId: executive.id }
  await req(owner,'PUT',path+'/executive',{id:executive.id})
  const profile = async (me: typeof owner) => (await req(me,'GET','/api/session')).user.prefs
  const configure = (me: typeof owner, personal: object) => req(me,'PATCH','/api/me',{prefs:{personal}})
  for (const who of [owner,executive]) await req(who,'PATCH','/api/me',{prefs:{welcomed:true}})
  await configure(owner,{accent:'Rose',art:'Waves',executive:false})
  await configure(executive,{name:'Test',cover:'Woven',executive:false})
  const other = await profile(junior)
  for (const who of [admin,executive,junior]) await req(who,'PUT',enable,pair,403)
  await req(owner,'PUT',enable,{executiveId:junior.id},403)
  await req(owner,'PUT',enable,{...pair,role:'owner'},422)
  assert.equal((await profile(owner)).personal.executive,false)
  assert.equal((await req(owner,'PUT',enable,pair)).enabled,2)
  const a = await profile(owner), b = await profile(executive)
  assert.ok(a.personal.executive && b.personal.executive && a.welcomed && b.welcomed)
  assert.equal(a.personal.executiveAccent,'Champagne gold')
  assert.equal(a.personal.art,'Waves')
  assert.equal(b.personal.cover,'Woven')
  assert.equal(b.personal.name,'Test')
  assert.deepEqual(await profile(junior),other)
  await configure(owner,{...a.personal,executiveAccent:'Emerald'})
  await configure(executive,{...b.personal,executiveAccent:'Lavender'})
  assert.equal((await profile(owner)).personal.executiveAccent,'Emerald')
  assert.equal((await profile(executive)).personal.executiveAccent,'Lavender')
  await configure(owner,{...a.personal,executive:false})
  assert.equal((await profile(owner)).personal.accent,'Rose')
  assert.equal((await profile(owner)).personal.executive,false)
  assert.equal((await profile(executive)).personal.executive,true)
  await req(owner,'PUT',path+'/executive',{id:null})
  await req(owner,'PUT',enable,pair,403)
  assert.equal((await profile(executive)).personal.executive,false)
})

test('both read levels show public photos and keep staff data scoped to self', async () => {
  const id = one('SELECT id FROM staff WHERE user_id=?', senior.id).id
  update('staff',id,{address:'Secret lane',phone:'1111111111',pay_ngn:72811,emergency_name:'Private contact',photo:'demo-photo'})
  for (const staff of [1,2]) {
    update('users',junior.id,{grants:{staff,teamclock:0}})
    const row = (await req(junior,'GET','/api/team-directory')).rows.find((p:any) => p.id===id)
    assert.equal(row.photo,'demo-photo')
    assert.deepEqual(Object.keys(row).sort(),['badge','department','id','job_title','name','photo','status','tier','user_id'])
    await req(junior,'GET','/api/r/staff/'+id,undefined,404)
    await req(junior,'GET','/api/staff/'+id+'/papers',undefined,404)
    assert.equal((await req(junior,'GET','/api/r/staff?q=Secret')).total,0)
    assert.equal((await req(junior,'GET','/api/r/staff')).total,1)
  }
})
