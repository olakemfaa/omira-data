// Business numbers fill in revenue and labor cost, take expenses, and project from there. Made-up people and money.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { breakEven, monthsTo, neededFor, nextMonth, project, type Plan } from '../shared/projection.ts'

const dir = mkdtempSync(join(tmpdir(), 'omira-proj-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'fatal', PUBLIC_URL: 'https://demo.example.test' })
const { build } = await import('../server/main.ts'), { closeDb, insert, now, run, saveSetting, setting, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { settle } = await import('../server/jobs.ts'), { month, today } = await import('../server/time.ts')
const app = await build(); after(async () => { await settle(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string; staff: string }
async function req(me: Me, method: string, url: string, body?: any) { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: me.cookie, 'x-csrf': me.csrf, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, payload: body !== undefined ? JSON.stringify(body) : undefined }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const user = (name: string, role: string, grants: any = {}, o: any = {}): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any), staff = uuid(); insert('staff', { id: staff, name, user_id: id, status: 'Working', kind: 'Omira staff', created_at: now(), updated_at: now(), ...o }); run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", JSON.stringify(grants), id); const s: any = openSession(id); return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id, staff } }
const boss = user('Olive Owner', 'owner'), M = month(), E = '/api/r/expenses'; saveSetting('fx_manual', 1500)
const plan: Plan = { first: '2027-01', clients: 0, fee: 600, vaNgn: 300_000, teamNgn: 1_500_000, winNgn: 30_000, rate: 1500, leavePct: 0, feePct: 0, other: 0 }

test('the sums match numbers worked out by hand', () => {
  assert.equal(nextMonth('2026-12'), '2027-01'); assert.equal(nextMonth('2027-01', -1), '2026-12'); assert.equal(nextMonth('2027-03', 21), '2028-12'); assert.equal(monthsTo('2027-01', '2027-12'), 12)
  // 4 new clients: 2 on average in the first month. 2 x 600 = 1200 in. 2 x 200 for assistants, 1000 for the team, 4 x 20 commission = 1480. 50 of costs.
  const [a, b] = project(plan, 4, 12, { '2027-01': 50 }); assert.deepEqual(a, { month: '2027-01', clients: 4, won: 4, lost: 0, revenue: 1200, labor: 1480, expenses: 50, profit: -330, total: -330 })
  assert.equal(b!.revenue, 3600); assert.equal(b!.labor, 2280); assert.equal(b!.profit, 1320); assert.equal(b!.total, 990)
  const gone = project({ ...plan, clients: 10, leavePct: 10, feePct: 3, other: 5 }, 0, 1)[0]!; assert.equal(gone.clients, 9); assert.equal(gone.revenue, 5700); assert.equal(gone.expenses, 176)
  assert.equal(breakEven(plan, 0), 3); assert.equal(breakEven(plan, 200), 3); assert.equal(breakEven(plan, 201), 4); assert.equal(breakEven({ ...plan, fee: 200 }, 0), null)
  assert.equal(neededFor(plan, 40, '2027-12'), 3.4); assert.equal(neededFor({ ...plan, clients: 40 }, 40, '2027-12'), 0); assert.equal(neededFor(plan, 40, '2026-11'), null)
  const n = neededFor({ ...plan, clients: 5, leavePct: 5 }, 40, '2027-12')!; assert.ok(project({ ...plan, clients: 5, leavePct: 5 }, n, 12).at(-1)!.clients >= 40)
})
test('with no clients yet it starts from the price list, and says so', async () => {
  run('UPDATE staff SET pay_ngn=600000 WHERE id=?', boss.staff); const x = ok(await req(boss, 'GET', '/api/projections'))
  assert.equal(x.plan.clients, 0); assert.equal(x.plan.fee, 600); assert.match(x.told.fee, /price list/); assert.equal(x.plan.vaNgn, 272_000); assert.equal(x.plan.teamNgn, 600_000); assert.equal(x.plan.winNgn, 20_000); assert.equal(x.pace, 0); assert.equal(x.goal.target, 40); assert.equal(x.plan.first, nextMonth(M))
})
test('revenue and labor cost fill in by themselves, and an expense changes profit at once', async () => {
  const c = uuid(), va = user('Vera Assistant', 'va', {}, { kind: 'Virtual assistant', pay_ngn: 300_000 }), t = { created_at: now(), updated_at: now() }; user('Wale Waiting', 'va', {}, { kind: 'Virtual assistant', status: 'Available', pay_ngn: 150_000 })
  insert('clients', { id: c, name: 'Oak Cleaning', status: 'Active', monthly_fee: 900, start_date: today(), ...t }); insert('placements', { id: uuid(), client_id: c, staff_id: va.staff, status: 'Active', start_date: today(), ...t }); insert('client_payments', { id: uuid(), client_id: c, month: M, expected: 900, actual: 900, fee: 27, status: 'Paid', ...t })
  let b = ok(await req(boss, 'GET', '/api/business')); assert.equal(b.mrr, 900); assert.deepEqual([b.thisMonth.labor.team, b.thisMonth.labor.clients, b.thisMonth.labor.waiting], [400, 200, 100]); assert.equal(b.payroll, 700); assert.equal(b.thisMonth.fees, 27); const was = b.trend.at(-1).profit
  ok(await req(boss, 'POST', E, { name: 'Phone lines', amount: 60, month: M, repeats: true })); ok(await req(boss, 'POST', E, { name: 'Logo', amount: 45, month: M, repeats: false })); ok(await req(boss, 'POST', E, { name: 'Ads next month', amount: 500, month: nextMonth(M), repeats: false }))
  b = ok(await req(boss, 'GET', '/api/business')); assert.equal(b.thisMonth.costs, 60); assert.deepEqual(b.thisMonth.list.map((e: any) => e.name), ['Phone lines', 'Logo']); assert.equal(b.trend.at(-1).expenses, 132); assert.equal(b.trend.at(-1).profit, was - 105)
  const x = ok(await req(boss, 'GET', '/api/projections')); assert.equal(x.plan.clients, 1); assert.equal(x.plan.fee, 900); assert.equal(x.plan.vaNgn, 300_000); assert.equal(x.plan.teamNgn, 750_000); assert.equal(x.plan.feePct, 3); assert.equal(x.costs[nextMonth(M)], 560); assert.equal(x.costs[nextMonth(M, 2)], 60); assert.equal(x.plan.other, 45, 'a one-time cost this month, and none before it')
})
test('a saved projection keeps its rows, is worked out by the server, and can be deleted', async () => {
  const x = ok(await req(boss, 'GET', '/api/projections')), { id } = ok(await req(boss, 'POST', '/api/projections', { name: 'January plan', won: 3, months: 12, plan: x.plan })); ok(await req(boss, 'POST', E, { name: 'Added later', amount: 999, month: nextMonth(M), repeats: true }))
  const s = ok(await req(boss, 'GET', '/api/projections')).saved[0]; assert.equal(s.name, 'January plan'); assert.equal(s.by, 'Olive Owner'); assert.deepEqual(s.rows, project(x.plan, 3, 12, x.costs)); assert.equal((await req(boss, 'POST', '/api/projections', { name: 'Bad', won: -1, months: 12, plan: x.plan })).s, 422); assert.equal((await req(boss, 'POST', '/api/projections', { name: 'Bad', won: 1, months: 99, plan: x.plan })).s, 422)
  ok(await req(boss, 'DELETE', '/api/projections/' + id)); assert.equal((await req(boss, 'DELETE', '/api/projections/' + id)).s, 404); assert.deepEqual(setting('projections', null), [])
})
test('only people who may see fees and pay see projections, and it can be hidden on its own', async () => {
  const all = { ops_stats: 2, client_payments: 2, staff_payments: 2, clients: 2 }, get = async (g: any) => (await req(user('Pat Person', 'member', g), 'GET', '/api/projections')).s
  assert.equal(await get({}), 403); assert.equal(await get({ ops_stats: 2, client_payments: 2 }), 403); assert.equal(await get({ ops_stats: 2, staff_payments: 2 }), 403); assert.equal(await get(all), 200); assert.equal(await get({ ...all, 'part:business.projections': 1 }), 403)
  const look = user('Lee Looks', 'member', all), x = ok(await req(look, 'GET', '/api/projections')); assert.equal(x.change, false); assert.equal((await req(look, 'POST', '/api/projections', { name: 'No', won: 1, months: 6, plan: x.plan })).s, 403)
  const b = ok(await req(user('Kay Counts', 'member', { ops_stats: 2 }), 'GET', '/api/business')); assert.equal(b.thisMonth.labor, null); assert.equal(b.thisMonth.costs, null); assert.equal(b.thisMonth.fees, null); assert.equal(b.thisMonth.list, null); assert.equal(b.mrr, null)
})
