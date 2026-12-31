// The owner is told about every payment and commission that is logged. Temporary folder, made-up people.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-alerts-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts'), { closeDb, insert, now, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { settle } = await import('../server/jobs.ts')
const app = await build(); after(async () => { await settle(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string }
async function req(me: Me, method: string, url: string, body?: any, o: any = {}) { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: me.cookie, 'x-csrf': me.csrf, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...o.headers }, payload: o.raw ?? (body !== undefined ? JSON.stringify(body) : undefined) }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j, r } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const user = (name: string, role: string, grants: any = {}): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", JSON.stringify(grants), id); insert('staff', { id: uuid(), user_id: id, name, status: 'Working', kind: 'Omira staff', created_at: now(), updated_at: now() }); const s: any = openSession(id); return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id } }
const { all, one, saveSetting } = await import('../server/db.ts'), { subscribe } = await import('../server/notify.ts')
const boss = user('Test Owner', 'owner'), admin = user('Ann Admin', 'admin'), logger = user('Mia Logger', 'member', { staff_payments: 3, meetings: 4, commissions: 3 }), setter = user('Sam Setter', 'setter', { appointments: 1, meetings: 1 }), lead = user('Lee Leader', 'setter'); saveSetting('fx_manual', 1500); const t = now()
const staff = (u: Me) => one('SELECT id FROM staff WHERE user_id=?', u.id)!.id, told = (u: Me) => all("SELECT title, body, link, kind FROM notifications WHERE user_id=? AND (kind='money' OR title LIKE '%ommission%') ORDER BY rowid", u.id), last = (u: Me) => told(u).at(-1)

test('opening the app keeps the time of the last pop-up', () => {
  const s = { endpoint: 'https://web.push.apple.com/made-up-address-for-a-test', keys: {} }, row = () => one('SELECT last_ok, fails, off FROM push_subs WHERE user_id=?', admin.id)!
  assert.ok(subscribe(admin.id, s, 'Test phone')); assert.deepEqual({ ...row() }, { last_ok: null, fails: 0, off: 0 }); run('UPDATE push_subs SET last_ok=?, fails=2 WHERE user_id=?', t, admin.id); assert.ok(subscribe(admin.id, s, 'Test phone')); assert.deepEqual({ ...row() }, { last_ok: t, fails: 2, off: 0 }); run('DELETE FROM push_subs')
})
test('the owner is told about every payment and commission', async () => {
  const pay = async (me: Me, b: any) => ok(await req(me, 'POST', '/api/r/staff_payments', { paid_on: '2026-12-30', ...b })).row.id
  const p = await pay(logger, { staff_id: staff(setter), category: 'Salary', amount_ngn: 296000 })
  assert.deepEqual({ ...last(boss) }, { title: 'Payment logged: ₦296,000', body: 'Salary for Sam Setter, paid Dec 30. Logged by Mia Logger.', link: '/r/staff_payments/' + p, kind: 'money' })
  assert.equal(last(setter).title, 'A payment was sent to you'); assert.equal(told(admin).length, 0, 'pay stays between the owner and the people who handle it'); assert.equal(told(logger).length, 0)
  await pay(logger, { recipient: 'Pat Printer', category: 'Company work', what_for: 'Flyers', amount_ngn: 45000 }); assert.equal(last(boss).body, 'Company work: Flyers. Sent to Pat Printer, paid Dec 30. Logged by Mia Logger.')
  await pay(boss, { staff_id: staff(setter), category: 'Bonus', amount_ngn: 5000 }); assert.equal(last(boss).title, 'Payment logged: ₦5,000', 'their own entries too')
  await pay(logger, { staff_id: staff(boss), category: 'Salary', amount_ngn: 7000 }); assert.equal(told(boss).length, 4, 'one alert, not two, when the owner is the one paid')
  ok(await req(logger, 'PATCH', '/api/r/staff_payments/' + p, { amount_ngn: 300000 })); assert.equal(told(boss).length, 4, 'a correction is not a new payment')

  ok(await req(boss, 'PUT', '/api/commissions/rules', { setter: 15000, leader: 5000, leaderId: lead.id }))
  const m = ok(await req(boss, 'POST', '/api/r/meetings', { title: 'Made-Up Prints', starts_at: new Date(Date.now() - 2 * 36e5).toISOString(), setter_id: setter.id, contact_name: 'Jo' })).row.id, held = async () => ok(await req(setter, 'POST', `/api/meetings/${m}/result`, { held: true }))
  await held(); await held(); assert.equal(told(boss).length, 5, 'once for each commission')
  assert.deepEqual({ ...last(boss) }, { title: 'Commission logged: ₦20,000', body: 'Made-Up Prints. ₦15,000 for Sam Setter and ₦5,000 for Lee Leader. Marked held by Sam Setter.', link: '/sales/commissions', kind: 'money' })
  ok(await req(logger, 'POST', '/api/commissions/pay', { ids: all('SELECT id FROM commissions').map((c: any) => c.id), paid: true })); assert.deepEqual(told(boss).slice(5).map((n: any) => n.title).sort(), ['Commission paid: ₦15,000', 'Commission paid: ₦5,000'])
  assert.equal(told(admin).length, 0)
})
