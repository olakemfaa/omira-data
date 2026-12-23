// Money sent to somebody for company work: it needs a reason, is never counted as their pay, and is a cost of the company. Made-up people.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-company-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'fatal', PUBLIC_URL: 'https://demo.example.test' })
const { build } = await import('../server/main.ts'), { closeDb, insert, now, one, run, saveSetting, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { settle } = await import('../server/jobs.ts'), { today } = await import('../server/time.ts')
const app = await build(); after(async () => { await settle(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string; staff: string }
async function req(me: Me, method: string, url: string, body?: any) { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: me.cookie, 'x-csrf': me.csrf, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, payload: body !== undefined ? JSON.stringify(body) : undefined }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const user = (name: string, role: string, grants: any = {}): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any), staff = uuid(); insert('staff', { id: staff, name, user_id: id, status: 'Working', created_at: now(), updated_at: now() }); run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", JSON.stringify(grants), id); const s: any = openSession(id); return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id, staff } }
const boss = user('Olive Owner', 'owner'), dev = user('Dayo Developer', 'member', { staff_payments: 1 }), ada = user('Ada Okafor', 'member'); saveSetting('fx_manual', 1500)
const P = '/api/r/staff_payments', stats = async (me: Me, q = '') => ok(await req(me, 'GET', '/api/payments/stats?time=all' + q))
let id = ''

test('it needs a reason, and the person is told it is not pay', async () => {
  const base = { staff_id: dev.staff, amount_ngn: 45_000, category: 'Company work', spent_on: 'Software' }; const no = await req(boss, 'POST', P, base); assert.equal(no.s, 422); assert.match(no.j.error.message, /what the money was for/)
  const r = ok(await req(boss, 'POST', P, { ...base, what_for: 'Website security plugin' })).row; id = r.id; assert.equal(r.what_for, 'Website security plugin'); assert.equal(r.amount_usd, 30); const n = one('SELECT title, body FROM notifications WHERE user_id=?', dev.id)!; assert.equal(n.title, 'Money was sent to you for company work'); assert.match(n.body, /Website security plugin/)
  assert.equal((await req(boss, 'PATCH', `${P}/${id}`, { what_for: ' ' })).s, 422)
})
test('the statistics keep it apart from their pay', async () => {
  ok(await req(boss, 'POST', P, { staff_id: dev.staff, amount_ngn: 150_000, category: 'Salary' })); ok(await req(boss, 'POST', P, { staff_id: ada.staff, amount_ngn: 200_000, category: 'Salary' })); let x = await stats(boss)
  assert.equal(x.sum.total, 395_000); assert.equal(x.sum.pay, 350_000); assert.equal(x.sum.company, 45_000); assert.equal(x.sum.companyN, 1); assert.equal(x.sum.perPerson, 175_000); assert.equal(x.dims.person.find((p: any) => p.k === 'Dayo Developer').total, 150_000, 'only their own pay'); assert.equal(x.dims.cost[0].k, 'Software'); assert.equal(x.bought[0].what, 'Website security plugin'); assert.ok(x.dims.group.some((g: any) => g.k === 'Company work'))
  x = await stats(boss, '&reason=Company%20work'); assert.equal(x.sum.total, 45_000); assert.equal(x.dims.person[0].k, 'Dayo Developer'); assert.equal((await stats(boss, '&q=plugin')).sum.n, 1); const own = await stats(dev); assert.equal(own.sum.pay, 150_000); assert.equal(own.sum.company, 45_000); assert.match(String((await req(boss, 'GET', '/api/payments/stats.csv?time=all')).j), /Company work,Website security plugin,Software/)
})
test('in the business numbers it is a cost, not pay, and changing a payment moves it', async () => {
  const M = today().slice(0, 7), line = async () => ok(await req(boss, 'GET', '/api/business')).trend.find((t: any) => t.month === M); let t = await line(); assert.equal(Math.round(t.payroll), 233); assert.equal(Math.round(t.expenses), 30); const profit = t.profit
  ok(await req(boss, 'PATCH', `${P}/${id}`, { category: 'Bonus' })); t = await line(); assert.equal(Math.round(t.payroll), 263); assert.equal(Math.round(t.expenses), 0); assert.ok(Math.abs(t.profit - profit) < 0.02, 'the profit stays the same'); assert.equal(one('SELECT spent_on FROM staff_payments WHERE id=?', id)!.spent_on, null); assert.equal((await stats(boss)).sum.companyN, 0); ok(await req(boss, 'PATCH', `${P}/${id}`, { category: 'Company work', spent_on: 'Software' })); assert.equal((await stats(boss)).sum.company, 45_000)
})
