// Nobody joins with half a profile, and whoever is missing something is asked when they come back. Temporary folder, made-up people.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-joining-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'fatal', PUBLIC_URL: 'https://demo.example.test' })
const { build } = await import('../server/main.ts'), { all, closeDb, insert, json, now, one, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { hoursProblem, hoursSay, daysSay } = await import('../shared/hours.ts')
const app = await build(); after(async () => { await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string }
async function req(me: Me | null, method: string, url: string, body?: any) { run('DELETE FROM usage_limits'); const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', ...(me ? { cookie: me.cookie, 'x-csrf': me.csrf } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { payload: JSON.stringify(body) } : {}) }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const enter = (id: string): Me => { const s: any = openSession(id); return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id } }
const boss = enter(createUser({ name: 'Olive Owner', role: 'owner', hash: 'unused', email: 'olive@example.test' } as any))
const FACE = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]).toString('base64'), WORK = { work_days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], work_start: '08:00', work_end: '16:00', work_zone: 'America/New_York' }
const person = { name: 'Nia Newcomer', email: 'nia@example.test', username: 'nia.n', password: 'Omira-Test-Pass-77', photo: FACE, phone: '08035550101', birthday: '1995-04-12', gender: 'Female', telegram: '@nia_test', job_title: 'Appointment setter', state: 'Lagos', city: 'Ikeja', address: '12 Allen Avenue, Ikeja', pin: { lat: 6.6018, lon: 3.3515 }, emergency_name: 'Ada Kin', emergency_phone: '08030009999', emergency_relation: 'Parent', ...WORK }

test('hours in words, in both countries', () => {
  assert.match(hoursSay(WORK), /^8:00 AM to 4:00 PM Eastern, which is (1|2):00 PM to (9|10):00 PM in Nigeria$/); assert.match(hoursSay({ ...WORK, work_zone: 'Africa/Lagos' }), /^8:00 AM to 4:00 PM in Nigeria, which is (2|3):00 AM/)
  assert.equal(daysSay(WORK.work_days), 'Monday to Friday'); assert.equal(daysSay('["Sun","Mon"]'), 'Mon, Sun'); assert.equal(hoursProblem({ ...WORK, work_days: JSON.stringify(WORK.work_days) }), null); assert.match(hoursProblem({ ...WORK, work_end: '08:00' })!, /same/); assert.match(hoursProblem({ ...WORK, work_start: '25:00' })!, /start/)
})
test('a request with anything missing is refused, and a full one arrives on the staff record', async () => {
  for (const [bad, code] of [[{ photo: undefined }, 'photo'], [{ gender: '' }, 'about'], [{ birthday: '' }, 'about'], [{ telegram: '' }, 'about'], [{ job_title: '' }, 'work'], [{ work_days: [] }, 'work'], [{ work_start: '' }, 'work'], [{ work_end: undefined }, 'work'], [{ work_zone: 'Mars/Base' }, 'work'], [{ pin: undefined }, 'home'], [{ emergency_name: '' }, 'emergency']] as [any, string][]) { const x = await req(null, 'POST', '/api/request-account', { ...person, ...bad }); assert.equal(x.s, 422, JSON.stringify(bad)); assert.equal(x.j.error.code, code, JSON.stringify(bad)) }
  ok(await req(null, 'POST', '/api/request-account', person)); const r = ok(await req(boss, 'GET', '/api/requests')).rows[0]; assert.equal(r.work_start, '08:00'); ok(await req(boss, 'POST', '/api/requests/' + r.id, { approve: true, role: 'setter' }))
  const s = one("SELECT * FROM staff WHERE email='nia@example.test'")!; assert.deepEqual([s.gender, json(s.work_days, []), s.work_start, s.work_end, s.work_zone], ['Female', WORK.work_days, '08:00', '16:00', 'America/New_York']); assert.deepEqual(ok(await req(enter(s.user_id as string), 'GET', '/api/session')).user.todo, [])
})
test('an invitation needs the same details', async () => {
  const l = ok(await req(boss, 'POST', '/api/invites/staff', { role: 'member', kind: 'Omira Staff' })), url = '/api/invite/' + l.link.split('/').pop(), { name, email: _e, username: _u, password, photo, phone, ...rest } = person, me = { name, email: 'ivy@example.test', username: 'ivy.i', password, photo, phone }, staff = { ...rest, whatsapp: phone }
  for (const bad of [{ gender: '' }, { work_days: [] }, { work_start: '' }, { work_zone: '' }]) assert.equal((await req(null, 'POST', url, { ...me, staff: { ...staff, ...bad } })).s, 422, JSON.stringify(bad)); assert.equal((await req(null, 'POST', url, { ...me, photo: undefined, staff })).s, 422)
  ok(await req(null, 'POST', url, { ...me, staff })); const s = one("SELECT * FROM staff WHERE email='ivy@example.test'")!; assert.equal(s.work_zone, 'America/New_York'); assert.deepEqual(json(s.work_days, []), WORK.work_days); assert.equal(s.gender, 'Female')
})
test('somebody already on the team fills in their hours once, the admins hear it, and only an admin changes them after', async () => {
  const s = one("SELECT * FROM staff WHERE email='ivy@example.test'")!, ivy = enter(s.user_id as string), todo = async () => ok(await req(ivy, 'GET', '/api/session')).user.todo
  assert.equal((await req(ivy, 'PATCH', '/api/me/staff', { ...WORK, work_start: '11:00' })).s, 403, 'nobody moves their own start time to look on time')
  run('UPDATE staff SET work_days=NULL, work_start=NULL, work_end=NULL, gender=NULL WHERE id=?', s.id); assert.deepEqual(await todo(), ['about', 'hours']); assert.equal((await req(ivy, 'PATCH', '/api/me/staff', { work_start: '09:00' })).s, 422); assert.equal((await req(ivy, 'PATCH', '/api/me/staff', { gender: 'Something' })).s, 422)
  ok(await req(ivy, 'PATCH', '/api/me/staff', { ...WORK, gender: 'Male' })); assert.deepEqual(await todo(), []); const n = one("SELECT * FROM notifications WHERE user_id=? AND title LIKE '%working hours'", boss.id)!; assert.match(String(n.body), /^Monday to Friday, 8:00 AM to 4:00 PM Eastern, which is/)
  // An assistant with a client already has hours: the client's.
  run('UPDATE staff SET work_days=NULL, work_start=NULL, work_end=NULL WHERE id=?', s.id); const c = uuid(); insert('clients', { id: c, name: 'Demo Client', created_at: now() }); insert('placements', { id: uuid(), client_id: c, staff_id: s.id, status: 'Active', shift_start: '09:00', shift_end: '17:00', created_at: now() }); assert.deepEqual(await todo(), [])
  assert.deepEqual(ok(await req(boss, 'GET', '/api/session')).user.todo, [], 'the main admins are never asked')
  assert.ok(all('SELECT 1 FROM users').length)
})
