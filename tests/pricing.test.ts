// The assistant's wage in naira on the pricing page: the math, and who may see or change it. Temporary folder, made-up people.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
const dir = mkdtempSync(join(tmpdir(), 'omira-pricing-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'fatal' })
const { build } = await import('../server/main.ts'),
  { closeDb, insert, now, run, uuid } = await import('../server/db.ts'),
  { createUser, openSession } = await import('../server/auth.ts'),
  { split } = await import('../shared/desk.ts')
const app = await build()
after(async () => {
  await app.close()
  closeDb()
  rmSync(dir, { recursive: true, force: true })
})
const user = (name: string, role: string, grants: any = {}) => {
  const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any)
  run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", JSON.stringify(grants), id)
  insert('staff', { id: uuid(), user_id: id, name, status: 'Working', kind: 'Omira staff', created_at: now(), updated_at: now() })
  return openSession(id) as any
}
const req = async (s: any, method: string, body?: any) => {
  const r = await app.inject({
    method: method as any,
    url: '/api/desk/wage',
    headers: { host: '127.0.0.1:4780', cookie: 'omira_session=' + s.token, 'x-csrf': s.csrf, ...(body ? { 'content-type': 'application/json' } : {}) },
    payload: body && JSON.stringify(body)
  })
  return { s: r.statusCode, j: r.json() }
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.005, a + ' is not ' + b)

test('both sides of a quote, worked out by hand', () => {
  const f = split(160, 1700, 1480)
  near(f.month.client, 600)
  assert.equal(f.month.payNgn, 272_000)
  near(f.month.pay, 183.78)
  near(f.month.left, 416.22)
  assert.equal(f.payPct, 31)
  near(f.year.client, 7200)
  near(f.week.client * 52, f.year.client)
  near(f.hour.pay, 1.15)
  const p = split(80, 2200, 1480)
  near(p.month.client, 380)
  near(p.month.left, 261.08)
  assert.ok(split(160, 6000, 1480).month.left < 0, 'a wage above the price loses money')
})
test('only people who may see salaries get the wage, and only editors change it', async () => {
  const boss = user('Olive Owner', 'owner'),
    looks = user('Lola Looks', 'member', { 'part:staff.pay': 2, leads: 2 }),
    sam = user('Sam Setter', 'setter', { dialer: 3, leads: 2 })
  assert.deepEqual((await req(boss, 'GET')).j, { full: 1700, part: 2200, edit: true })
  assert.equal((await req(looks, 'GET')).j.edit, false)
  assert.equal((await req(sam, 'GET')).s, 403)
  assert.equal((await req(sam, 'PUT', { full: 1 })).s, 403)
  assert.equal((await req(looks, 'PUT', { full: 1 })).s, 403)
  assert.equal((await req(boss, 'PUT', { full: -5 })).s, 422)
  assert.equal((await req(boss, 'PUT', { full: 1850 })).s, 200)
  assert.deepEqual((await req(boss, 'GET')).j, { full: 1850, part: 2200, edit: true }, 'the part-time wage stays')
})
