// Page permissions, the finer choices inside a page, and the Team members page. Temporary database, made-up people.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'omira-access-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts')
const { one, closeDb, insert, update, uuid, now } = await import('../server/db.ts')
const { createUser, openSession } = await import('../server/auth.ts')
const X = await import('../shared/access.ts')
const app = await build()
after(async () => { await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })

const rows = X.PAGE_GROUPS.flatMap((g) => g[1])
function person(name: string, role: 'owner' | 'admin' | 'member', extra: any = {}, grants?: any) {
  const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' }), staff = uuid()
  if (grants) update('users', id, { grants: JSON.stringify(grants) })
  insert('staff', { id: staff, user_id: id, name, status: 'Working', created_at: now(), updated_at: now(), ...extra })
  return { id, staff, name, ...openSession(id) }
}
async function req(me: any, method: 'GET' | 'PUT' | 'PATCH' | 'POST' | 'DELETE', url: string, payload?: any, status = 200) {
  const res = await app.inject({ method, url, payload, headers: { host: '127.0.0.1:4780', cookie: 'omira_session=' + me.token, 'x-csrf': me.csrf } })
  assert.equal(res.statusCode, status, `${method} ${url} ${res.body.slice(0, 200)}`)
  return res.json()
}
const zero = Object.fromEntries(rows.flatMap((r) => r.keys).map((k) => [k, 0]))
const owner = person('Olive Owner', 'owner', { pay_ngn: 900_000, tier: 'Executive' })
await req(owner, 'PUT', '/api/rate', { rate: 1500 })

test('hidden, see and edit turn into levels and back, and looking around never changes anything', () => {
  for (const r of rows) for (const all of [false, true]) for (const [c] of X.choicesOf(r)) {
    const g = X.setChoice(r, c, {}, {}, all)
    assert.equal(X.choiceOf(r, g), c, `${r.key} ${c} ${all}`)
    if (c === 'see') for (const k of r.keys) assert.ok((g[k] ?? 0) < 3, `${k} can only be seen`)
    if (c === 'hidden') for (const k of r.keys) assert.equal(g[k], 0)
  }
  // Every saved level, changed to each choice and back again, is exactly what it was.
  for (const r of rows) for (let n = 0; n <= 4; n++) for (const view of [0, 1]) {
    const was: any = { ...Object.fromEntries(r.keys.map((k) => [k, n])), ...(view && n === 1 ? { ['view:' + r.key]: 1 } : {}) }, start = X.choiceOf(r, was), all = X.everyone(r, was) ?? false
    for (const [c] of X.choicesOf(r)) assert.deepEqual(X.changed(was, X.setChoice(r, start, X.setChoice(r, c, was, was, all), was, all)), {}, `${r.key} level ${n} through ${c}`)
  }
  const opened = X.setGroup(rows, 'edit', {}, {}, true)
  for (const k of X.PRIVATE) assert.equal(opened[k] ?? 0, 0, k + ' is only opened one by one')
  assert.ok(opened.leads! >= 3)
})

test('a part follows its page until somebody chooses, and choosing the same again removes the setting', () => {
  for (const { parts } of Object.values(X.PARTS)) for (const p of parts) for (let n = 0; n <= 4; n++) {
    const g = { [p.follows]: n }, usual = X.partAt(g, p.key)
    assert.equal(X.partSaved(g, p.key), false)
    assert.equal(X.partSaved(X.setPart(p, usual, g), p.key), false)
    const other = usual === 1 ? 3 : 1, set = X.setPart(p, other, g)
    assert.equal(X.partAt(set, p.key), other); assert.equal(X.partAt(X.setPart(p, usual, set), p.key), usual)
  }
})

test('each kind of pin on the map can be opened or closed for one person', async () => {
  const mapper = person('Mia Mapper', 'member', {}, { ...zero, map: 2, clients: 2, staff: 1 })
  insert('clients', { id: 'c1', name: 'Demo Client', status: 'Active', monthly_fee: 777, lat: 41, lon: -71, city: 'Demo', state: 'RI', created_at: now(), updated_at: now() })
  update('staff', owner.staff, { lat: 6.61234, lon: 3.35678, city: 'Ikeja', state: 'Lagos' })
  const look = () => req(mapper, 'GET', '/api/map'), set = (grants: any) => req(owner, 'PATCH', '/api/team/' + mapper.id, { grants: { ...zero, map: 2, clients: 2, staff: 1, ...grants } })
  let m = await look()
  assert.equal(m.clients.rows.length, 1); assert.ok(!('monthly_fee' in m.clients.rows[0]), 'the fee needs its own permission'); assert.equal(m.leads, undefined)
  await set({ 'part:map.clients': 1 }); assert.equal((await look()).clients, undefined)
  await set({ 'part:map.staff': 3 }); m = await look()
  const pin = m.staff.rows.find((x: any) => x.id === owner.staff); assert.ok(pin.area); assert.ok(!pin.city)
  assert.ok(Math.abs(pin.lat - 6.61234) > 0.01 || Math.abs(pin.lon - 3.35678) > 0.01, 'never the exact home'); assert.ok(!JSON.stringify(m).includes('6.61234'))
  await set({ 'part:map.staff': 1 }); assert.equal((await look()).staff, undefined)
  await set({ 'part:clients.fee': 2 }); assert.equal((await look()).clients.rows[0].monthly_fee, 777)
  assert.equal((await req(mapper, 'GET', '/api/r/clients')).rows[0].monthly_fee, 777)
  await set({ 'part:clients.fee': 1 }); assert.ok(!('monthly_fee' in (await req(mapper, 'GET', '/api/r/clients')).rows[0]))
  // Made-up keys and levels are dropped.
  await set({ 'part:map.secret': 3, 'part:map.clients': 4 }); assert.doesNotMatch(one('SELECT grants FROM users WHERE id=?', mapper.id)!.grants, /secret|part:map\.clients/)
})

test('a statistics section and call recordings can be hidden on their own', async () => {
  const s = person('Sam Stats', 'member', {}, { ...zero, stats: 1, clients: 2, calls: 2 }), base = { ...zero, stats: 1, clients: 2, calls: 2 }
  insert('calls', { id: 'k1', title: 'Demo call', user_id: owner.id, started_at: now(), transcript: 'Private words', media_url: 'https://example.test/a.mp3', segments: '[{"text":"Private words"}]', created_at: now(), updated_at: now() })
  await req(s, 'GET', '/api/stats/clients'); assert.match(JSON.stringify(await req(s, 'GET', '/api/calls/k1')), /Private words/)
  await req(owner, 'PATCH', '/api/team/' + s.id, { grants: { ...base, 'part:stats.clients': 1, 'part:calls.recordings': 1 } })
  await req(s, 'GET', '/api/stats/clients', undefined, 403)
  assert.doesNotMatch(JSON.stringify(await req(s, 'GET', '/api/calls/k1')), /Private words|a\.mp3/)
})

const agent = person('Ada Agent', 'member', { tier: 'Agent', pay_ngn: 300_000, phone: '08031234567', address: '12 Demo Close', email: 'ada@example.test' })
const boss = person('Eve Executive', 'member', { tier: 'Executive', pay_ngn: 800_000 })

test('Team members: contacts, pay and the total only for those allowed to see them', async () => {
  const at = async (me: any) => { const d = await req(me, 'GET', '/api/team-directory'); return { d, ada: d.rows.find((r: any) => r.id === agent.staff), eve: d.rows.find((r: any) => r.id === boss.staff) } }
  const o = await at(owner), sum = o.d.rows.reduce((n: number, r: any) => n + (r.pay_ngn ?? 0), 0)
  assert.equal(o.ada.pay_ngn, 300_000); assert.equal(o.d.total.ngn, sum); assert.equal(o.d.total.usd, Math.round(sum / 1500)); assert.equal(o.d.total.all, true); assert.ok(o.d.can.fire)
  const viewer = person('Vic Viewer', 'member', {}, { ...zero, staff: 1 }), v = await at(viewer)
  assert.deepEqual(Object.keys(v.ada).sort(), ['badge', 'department', 'id', 'job_title', 'name', 'photo', 'status', 'tier', 'user_id']); assert.equal(v.d.total, null); assert.equal(v.d.former, 0)
  // Editing staff opens contacts. Pay and homes stay closed without their own permission.
  const editor = person('Ed Editor', 'member', {}, { ...zero, staff: 3 }), e = await at(editor)
  assert.equal(e.ada.phone, '08031234567'); assert.ok(!('pay_ngn' in e.ada)); assert.ok(!('address' in e.ada)); assert.equal(e.d.total, null); assert.equal(e.d.can.fire, false)
  // With the salary permission they see it, but never an executive's, and the total says it is not everybody.
  await req(owner, 'PATCH', '/api/team/' + editor.id, { grants: { ...zero, staff: 3, 'part:staff.pay': 2 } })
  const p = await at(editor); assert.equal(p.ada.pay_ngn, 300_000); assert.ok(!('pay_ngn' in p.eve)); assert.equal(p.d.total.all, false)
  await req(editor, 'PATCH', '/api/r/staff/' + agent.staff, { pay_ngn: 1 }); assert.equal(one('SELECT pay_ngn FROM staff WHERE id=?', agent.staff)!.pay_ngn, 300_000)
  await req(viewer, 'GET', '/api/team-directory?former=1', undefined, 403)
})

test('firing somebody closes their account at once, and they can be brought back', async () => {
  const fire = (me: any, p: any, status = 200, body: any = {}) => req(me, 'POST', `/api/staff/${p.staff}/fire`, body, status), admin = person('Ann Admin', 'admin'), other = person('Ari Admin', 'admin'), hr = person('Hal Helper', 'member', {}, { ...zero, staff: 4 })
  await fire(hr, agent, 403); await fire(admin, owner, 403); await fire(admin, other, 403); await fire(admin, admin, 403); await fire(owner, owner, 403)
  await req(agent, 'GET', '/api/session')
  await fire(admin, agent, 200, { end_date: '2026-12-01', reason: 'Demo reason' })
  const s = one('SELECT * FROM staff WHERE id=?', agent.staff)!; assert.equal(s.status, 'Former'); assert.equal(s.end_date, '2026-12-01'); assert.match(s.notes, /Demo reason/); assert.equal(s.pay_ngn, 300_000)
  assert.equal(one('SELECT status FROM users WHERE id=?', agent.id)!.status, 'off'); await req(agent, 'GET', '/api/team-directory', undefined, 401)
  await fire(admin, agent, 409)
  let d = await req(owner, 'GET', '/api/team-directory'); assert.ok(!d.rows.some((r: any) => r.id === agent.staff)); assert.equal(d.former, 1)
  d = await req(owner, 'GET', '/api/team-directory?former=1'); assert.deepEqual(d.rows.map((r: any) => r.id), [agent.staff]); assert.equal(d.total, null)
  await req(hr, 'POST', `/api/staff/${agent.staff}/rehire`, { account: true }, 403)
  await req(admin, 'POST', `/api/staff/${agent.staff}/rehire`, { account: true }); assert.equal(one('SELECT status FROM users WHERE id=?', agent.id)!.status, 'active')
  const b = one('SELECT status, end_date FROM staff WHERE id=?', agent.staff)!; assert.deepEqual([b.status, b.end_date], ['Available', null])
  await req(admin, 'POST', `/api/staff/${agent.staff}/rehire`, { account: true }, 409)
})

test('payments are typed in naira, dollars are worked out, and a repeat salary is caught', async () => {
  const pay = (await req(owner, 'POST', '/api/r/staff_payments', { staff_id: agent.staff, amount_ngn: 150_000, category: 'Bonus' })).row
  assert.deepEqual([pay.amount_ngn, pay.amount_usd, pay.rate], [150_000, 100, 1500])
  const more = (await req(owner, 'PATCH', '/api/r/staff_payments/' + pay.id, { amount_ngn: 300_000 })).row; assert.deepEqual([more.amount_ngn, more.amount_usd], [300_000, 200])
  await req(owner, 'POST', '/api/r/staff_payments', { staff_id: agent.staff, category: 'Bonus' }, 422)
  const send = (status = 200, extra: any = {}) => req(owner, 'POST', '/api/payroll', { receipt: crypto.randomUUID(), month: '2026-12', paid_on: '2026-12-20', status: 'Sent', people: [{ id: agent.staff, ngn: 100_001 }], ...extra }, status)
  await send(); await send(409)
  const row = (await req(owner, 'GET', '/api/payroll?month=2026-12')).rows.find((r: any) => r.id === agent.staff); assert.equal(row.sent, 100_001); assert.equal(row.naira, 300_000)
})
