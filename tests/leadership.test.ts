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
function person(role: 'owner'|'admin'|'executive'|'member', tier: string, email = uuid() + '@example.test') {
  const id = createUser({ name: 'Same name', role, hash: 'unused', email })
  insert('staff', { id: uuid(), user_id: id, name: 'Same name', tier, created_at: now(), updated_at: now() })
  return { id, ...openSession(id) }
}
const owner = person('owner', 'Executive'), admin = person('admin', 'Agent'), senior = person('member', 'Executive')
const executive = person('member', 'Executive', 'executive@example.test'), peer = person('executive', 'Commander')
const junior = person('member', 'Agent'), manager = person('member', 'Commander')
const path = '/api/staff-permissions'
async function req(me: typeof owner, method: 'GET'|'PUT'|'PATCH', url: string, payload?: any, status = 200) {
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
