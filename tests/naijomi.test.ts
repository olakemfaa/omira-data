// The Naijomi profile, against a small stand-in for Naijomi. No real address, account or password is used.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'omira-naijomi-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts')
const { all, closeDb, one, run } = await import('../server/db.ts')
const { openSession, createUser } = await import('../server/auth.ts')
const { cleanAddress } = await import('../server/naijomi.ts')
const { config } = await import('../server/config.ts')
const { RULES, ruleFor } = await import('../shared/naijomi.ts')

// ---------- the stand-in ----------
const PASS = 'correct-horse-7', people: Record<string, any> = { boss: { roles: ['admin'], main: true }, second: { roles: ['admin'], totp: '123456' }, editor: { roles: ['editor'] }, member: { roles: [] } }, live = new Map<string, string>(), asked: { method: string; url: string; cookie: string; body: string }[] = []
let serial = 0, broken = false
const text = (r: IncomingMessage) => new Promise<string>((ok) => { const l: Buffer[] = []; r.on('data', (x) => l.push(x)).on('end', () => ok(Buffer.concat(l).toString())) })
const fake = createServer(async (req, res) => {
  const body = await text(req), url = req.url!, cookie = /nj_sid=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '', who = live.get(cookie), send = (s: number, j: unknown, h = {}) => { res.writeHead(s, { 'content-type': 'application/json', ...h }); res.end(JSON.stringify(j)) }
  asked.push({ method: req.method!, url, cookie, body }); if (broken) return send(500, { message: 'Broken' })
  if (url === '/api/boot') return send(200, { mode: 'demo', nav: [], topics: ['nigeria'], states: ['Lagos'], skills: [{ id: 'va', name: 'Virtual assistant', aliases: [] }], user: who ? { handle: who, name: who.toUpperCase(), status: 'active', roles: people[who].roles, main: !!people[who].main, posts: true, mfa: true, email: 'private@test.invalid' } : null })
  if (url === '/api/auth/login') { const b = JSON.parse(body), p = people[b.login]; if (req.headers['x-naijomi'] !== '1') return send(403, { code: 'origin' }); if (!p || b.password !== PASS) return send(400, { code: 'wrong', message: 'Wrong' }); if (p.totp && !b.totp) return send(400, { code: 'totp', message: 'Code' }); if (p.totp && b.totp !== p.totp) return send(400, { code: 'totp_wrong', message: 'Bad code' }); const t = `ticket-number-abcdefgh-${++serial}`; live.set(t, b.login); return send(200, { ok: true }, { 'set-cookie': `nj_sid=${t}; HttpOnly; Path=/` }) }
  if (url === '/api/auth/logout') { live.delete(cookie); return send(200, { ok: true }) }
  if (!who) return send(401, { code: 'sign_in', message: 'Sign in' })
  if (url === '/api/staff/today') return send(200, { queues: [], stats: { members: 5 } })
  if (url === '/api/staff/gigs' && req.method === 'POST') return send(409, { code: 'no_funds', message: 'There is not enough budget.' })
  if (url === '/api/files/f123') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<script>1</script>') }
  return send(200, { ok: true, url, body: body ? JSON.parse(body) : null })
})
await new Promise<void>((ok) => fake.listen(0, '127.0.0.1', ok))
const address = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`
const app = await build()
after(async () => { await app.close(); fake.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
const person = (role: 'owner' | 'admin' | 'member', name: string) => { const id = createUser({ name, email: name + '@test.invalid', hash: 'unused', role }); return { id, ...openSession(id) } }
const owner = person('owner', 'olu'), helper = person('admin', 'helper'), other = person('member', 'other')
const raw = (method: 'GET' | 'POST' | 'PUT', url: string, body?: any, me = owner) => app.inject({ method, url, headers: { host: '127.0.0.1:4780', cookie: 'omira_session=' + me.token, 'x-csrf': me.csrf }, payload: body })
const ask = async (method: 'GET' | 'POST' | 'PUT', url: string, body?: any, me = owner, status = 200) => { const r = await raw(method, url, body, me); assert.equal(r.statusCode, status, `${method} ${url} ${r.body.slice(0, 300)}`); return r.json() }
const save = async (o: any, me = owner, status = 200) => { const { version, members, address: a } = await ask('GET', '/api/naijomi/settings'); return ask('PUT', '/api/naijomi/settings', { version, members, address: a, ...o }, me, status) }

test('Only the main admin and the people they choose can see the profile, and only the main admin can change it', async () => {
  assert.equal((await ask('GET', '/api/session')).workspace.naijomi, true); assert.equal((await ask('GET', '/api/session', undefined, helper)).workspace.naijomi, false)
  for (const me of [helper, other]) { await ask('GET', '/api/naijomi', undefined, me, 403); await ask('GET', '/api/naijomi/do/today', undefined, me, 403); await ask('POST', '/api/naijomi/login', { login: 'boss', password: PASS }, me, 403); await ask('GET', '/api/naijomi/settings', undefined, me, 403); await save({ members: [me.id] }, me, 403) }
  assert.equal((await ask('GET', '/api/naijomi')).address, ''); await ask('POST', '/api/naijomi/login', { login: 'boss', password: PASS }, owner, 409)
  await save({ members: ['nobody'] }, owner, 422); await save({ version: 99 }, owner, 409)
  await save({ address, members: [helper.id] }); assert.equal((await ask('GET', '/api/session', undefined, helper)).workspace.naijomi, true); assert.equal((await ask('GET', '/api/session', undefined, other)).workspace.naijomi, false)
})
test('The address must be a real public address that answers like Naijomi', async () => {
  for (const bad of ['http://naijomi.com', 'https://10.0.0.5', 'https://naijomi.com:8443', 'https://db.internal', 'https://me:pw@naijomi.com', 'ftp://x.com', 'nonsense']) assert.throws(() => cleanAddress(bad), /address/i, bad)
  assert.equal(cleanAddress('naijomi.com/staff?x=1'), 'https://naijomi.com'); assert.equal(cleanAddress(' '), '')
  const was = config.hosted; try { (config as any).hosted = true; assert.throws(() => cleanAddress(address)) } finally { (config as any).hosted = was }
  broken = true; await save({ address: address.replace('127.0.0.1', 'localhost') }, owner, 422); broken = false
})
test('Only Naijomi admins get in, with the right password and code', async () => {
  assert.equal((await ask('POST', '/api/naijomi/login', { login: 'boss', password: 'wrong' }, owner, 422)).error.code, 'naijomi_wrong')
  for (const login of ['member', 'editor']) { assert.equal((await ask('POST', '/api/naijomi/login', { login, password: PASS }, owner, 403)).error.code, 'naijomi_admins'); assert.equal([...live.values()].includes(login), false, 'the refused sign-in is ended on Naijomi too') }
  assert.equal(one('SELECT COUNT(*) n FROM naijomi_logins').n, 0)
  assert.deepEqual(await ask('POST', '/api/naijomi/login', { login: 'second', password: PASS }, helper), { code: true }); await ask('POST', '/api/naijomi/login', { login: 'second', password: PASS, code: '000000' }, helper, 422)
  await ask('POST', '/api/naijomi/login', { login: 'second', password: PASS, code: '123456' }, helper); await ask('POST', '/api/naijomi/login', { login: 'boss', password: PASS })
  const mine = await ask('GET', '/api/naijomi'), theirs = await ask('GET', '/api/naijomi', undefined, helper); assert.equal(mine.me.handle, 'boss'); assert.equal(theirs.me.handle, 'second'); assert.equal(mine.sample, true); assert.deepEqual(mine.lists.skills, [{ id: 'va', name: 'Virtual assistant' }])
})
test('Passwords and the Naijomi sign-in never reach the browser, the history or the database in the open', async () => {
  const r = await raw('GET', '/api/naijomi'), rows = all('SELECT * FROM naijomi_logins'); assert.equal(rows.length, 2); assert.ok(!/ticket-number/.test(r.body) && !/ticket-number/.test(JSON.stringify(rows)))
  const kept = (all("SELECT name FROM sqlite_master WHERE type='table'") as any[]).map((t) => { try { return JSON.stringify(all(`SELECT * FROM "${t.name}"`), (_k, v) => (typeof v === 'bigint' ? String(v) : v)) } catch { return '' } }).join('\n')
  assert.ok(!kept.includes(PASS), 'no password is kept'); assert.ok(!kept.includes('ticket-number'), 'no open sign-in is kept'); assert.ok(kept.includes('Signed in to Naijomi'), 'the sign-in itself is in the history')
})
test('Listed requests pass under the right account, and everything else is closed', async () => {
  assert.equal((await ask('GET', '/api/naijomi/do/today')).stats.members, 5)
  assert.equal((await ask('GET', '/api/naijomi/do/stats?days=30&secret=1')).url, '/api/staff/stats?days=30')
  const p = await ask('POST', '/api/naijomi/do/news/s1/publish', { at: 5 }, helper); assert.deepEqual(p.body, { at: 5 }); assert.equal(live.get(asked.at(-1)!.cookie), 'second')
  const no = await ask('POST', '/api/naijomi/do/gigs', { title: 'x' }, owner, 409); assert.deepEqual([no.error.code, no.error.message], ['naijomi_no_funds', 'There is not enough budget.'])
  const n = asked.length
  for (const [m, u] of [['GET', 'money'], ['GET', 'chats'], ['GET', 'watch'], ['GET', 'money/account/w1'], ['POST', 'money/settle'], ['POST', 'money/fund'], ['POST', 'money/adjust'], ['POST', 'team/second/main'], ['POST', 'news/writer'], ['POST', 'news/leads/l1/write'], ['GET', 'members/..%2f..%2fauth'], ['GET', '../auth/me'], ['POST', 'today']] as const) { const r = await raw(m, '/api/naijomi/do/' + u, m === 'POST' ? {} : undefined); assert.equal(r.statusCode, 404, `${m} ${u} ${r.statusCode}`) }
  assert.equal(asked.length, n, 'nothing closed reached Naijomi'); assert.ok(!ruleFor('GET', 'money') && RULES.every(([m, , words]) => m === 'GET' || !!words))
  const f = await raw('GET', '/api/naijomi/files/f123'); assert.equal(f.headers['content-type'], 'application/octet-stream'); assert.match(String(f.headers['content-disposition']), /attachment/)
})
test('Losing the admin role, being taken off the list, or signing out ends it at once', async () => {
  people.second.roles = ['editor']; run('UPDATE naijomi_logins SET checked_at=0'); await ask('GET', '/api/naijomi/do/today', undefined, helper, 403); assert.equal(one('SELECT COUNT(*) n FROM naijomi_logins').n, 1); people.second.roles = ['admin']
  await ask('POST', '/api/naijomi/login', { login: 'second', password: PASS, code: '123456' }, helper); await save({ members: [] }); await ask('GET', '/api/naijomi/do/today', undefined, helper, 403); assert.equal(one('SELECT COUNT(*) n FROM naijomi_logins').n, 1)
  live.clear(); assert.equal((await ask('GET', '/api/naijomi/do/today', undefined, owner, 409)).error.code, 'naijomi_sign_in'); assert.equal((await ask('GET', '/api/naijomi')).me, null)
  await ask('POST', '/api/naijomi/login', { login: 'boss', password: PASS }); run('UPDATE naijomi_logins SET created_at=created_at-8*86400000'); assert.equal((await ask('GET', '/api/naijomi')).me, null, 'a sign-in lasts seven days')
  await ask('POST', '/api/naijomi/login', { login: 'boss', password: PASS }); broken = true; assert.equal((await ask('GET', '/api/naijomi/do/today', undefined, owner, 502)).error.code, 'naijomi_error'); broken = false; assert.equal((await ask('GET', '/api/naijomi')).me.handle, 'boss', 'one bad moment does not sign anybody out')
  const open = live.size; await ask('POST', '/api/logout'); await new Promise((ok) => setTimeout(ok, 80)); assert.equal(one('SELECT COUNT(*) n FROM naijomi_logins').n, 0); assert.equal(live.size, open - 1, 'signing out of OMIRA DATA ends the Naijomi sign-in too')
})
