// Everybody on the team sees what was paid to them, whatever they were given, and never what was paid to anybody else. Made-up people.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-ownpay-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'fatal', PUBLIC_URL: 'https://demo.example.test' })
const { build } = await import('../server/main.ts'), { closeDb, insert, now, one, run, saveSetting, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { settle } = await import('../server/jobs.ts'), { store } = await import('../server/files.ts')
const app = await build(); after(async () => { await settle(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string; staff: string }
async function req(me: Me, method: string, url: string, body?: any) { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: me.cookie, 'x-csrf': me.csrf, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, payload: body !== undefined ? JSON.stringify(body) : undefined }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const user = (name: string, role: string, grants: any = null, onTeam = true): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any), staff = uuid(); if (onTeam) insert('staff', { id: staff, name, user_id: id, status: 'Working', created_at: now(), updated_at: now() }); run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", grants && JSON.stringify(grants), id); const s: any = openSession(id); return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id, staff } }
const boss = user('Olive Owner', 'owner'), dev = user('Dayo Developer', 'member'), ada = user('Ada Okafor', 'setter', { leads: 3, staff_payments: 0 }), guest = user('Gina Guest', 'member', null, false); saveSetting('fx_manual', 1500)
const P = '/api/r/staff_payments', pay = async (to: Me, amount_ngn: number) => ok(await req(boss, 'POST', P, { staff_id: to.staff, amount_ngn, category: 'Salary', notes: 'Talk to them about the late days' })).row.id as string
const mine = await pay(dev, 150_000), hers = await pay(ada, 200_000), shot = (id: string) => store({ name: 'receipt.png', type: 'image/png', data: Buffer.from('made-up') } as any, { resource: 'staff_payments', recordId: id, by: boss.id }).id, myShot = shot(mine), herShot = shot(hers)

test('each person sees their own payment and its screenshot, and the notification opens it', async () => {
  for (const [me, id, file, n] of [[dev, mine, myShot, 150_000], [ada, hers, herShot, 200_000]] as const) {
    const l = ok(await req(me, 'GET', P)); assert.deepEqual(l.rows.map((r: any) => [r.id, r.amount_ngn]), [[id, n]]); assert.equal(l.total, 1)
    const d = ok(await req(me, 'GET', `${P}/${id}`)); assert.equal(d.canEdit, false); assert.equal(d.canDelete, false); assert.equal(d.files.length, 1); assert.deepEqual(d.history, [])
    assert.equal((await req(me, 'GET', '/api/files/' + file)).s, 200); assert.equal(one("SELECT link FROM notifications WHERE user_id=? AND title='A payment was sent to you'", me.id)!.link, `/r/staff_payments/${id}`)
  }
})
test('nobody sees what somebody else was paid', async () => {
  assert.equal((await req(dev, 'GET', `${P}/${hers}`)).s, 404); assert.notEqual((await req(dev, 'GET', '/api/files/' + herShot)).s, 200); assert.equal(ok(await req(dev, 'GET', `${P}?f.staff_id=${ada.staff}`)).rows.length, 0); assert.equal(ok(await req(dev, 'GET', `${P}?q=Ada`)).rows.length, 0)
  const s = ok(await req(dev, 'GET', '/api/payments/stats?time=all')); assert.equal(s.sum.total, 150_000); assert.doesNotMatch(JSON.stringify(s), /Ada/); assert.doesNotMatch(JSON.stringify(ok(await req(dev, 'GET', '/api/search?q=Ada'))), new RegExp(hers))
})
test('the notes stay with the people who handle pay', async () => {
  assert.doesNotMatch(JSON.stringify([ok(await req(dev, 'GET', P)), ok(await req(dev, 'GET', `${P}/${mine}`))]), /late days/); assert.doesNotMatch(String((await req(dev, 'GET', P + '/export.csv')).j), /late days/); assert.equal(ok(await req(dev, 'GET', `${P}?q=late`)).rows.length, 0); assert.equal(ok(await req(dev, 'GET', '/api/payments/stats?time=all&q=late')).sum.n, 0)
  assert.equal(ok(await req(boss, 'GET', `${P}/${mine}`)).row.notes, 'Talk to them about the late days')
})
test('they can only look', async () => {
  assert.equal((await req(dev, 'PATCH', `${P}/${mine}`, { amount_ngn: 1 })).s, 403); assert.equal((await req(dev, 'DELETE', `${P}/${mine}`)).s, 403); assert.equal((await req(dev, 'POST', P, { staff_id: dev.staff, amount_ngn: 5, category: 'Bonus' })).s, 403); assert.equal((await req(dev, 'GET', '/api/archive/payments')).s, 403); assert.equal((await req(dev, 'GET', '/api/business')).s, 403)
})
test('an account that is not on the team sees nothing', async () => { assert.equal((await req(guest, 'GET', P)).s, 403) })
