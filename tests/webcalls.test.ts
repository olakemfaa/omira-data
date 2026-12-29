// Calls booked on the public website: who gets in, what is written down, and who is told. Temporary folder, made-up people.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, mock, test } from 'node:test'
import assert from 'node:assert/strict'

// A Tuesday, 11:00 in New York.
mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-16T15:00:00Z') })
const dir = mkdtempSync(join(tmpdir(), 'omira-web-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'fatal', PUBLIC_URL: 'https://demo.example.test' })
const { build } = await import('../server/main.ts'), { all, closeDb, count, insert, now, one, run, uuid } = await import('../server/db.ts'), { createUser } = await import('../server/auth.ts'), { settle } = await import('../server/jobs.ts'), { chaseWebCalls, openNow, SITES } = await import('../server/webcalls.ts')
const app = await build(); after(async () => { await settle(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
const SITE = 'https://olakemfaa.github.io', owner = createUser({ name: 'Olive Owner', role: 'owner', hash: 'unused', email: 'olive@example.test' } as any), helper = createUser({ name: 'Hal Helper', role: 'assistant', hash: 'unused', email: 'hal@example.test' } as any)
const send = async (method: string, body?: any, origin: string | null = SITE) => { const r = await app.inject({ method: method as any, url: '/api/web/calls', headers: { host: 'demo.example.test', ...(origin ? { origin } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, payload: body ? JSON.stringify(body) : undefined }); let j: any = null; try { j = r.json() } catch { /* nothing in it */ } return { s: r.statusCode, j, h: r.headers } }
const ask = (o: any = {}) => ({ id: uuid(), when: '2027-03-17T14:00:00.000Z', name: 'Pat Jones', phone: '(212) 555-0101', email: 'Pat@Demo.test', company: 'Demo Cleaning', kind: 'cleaning', tasks: ['Calls', 'Quotes'], hours: 'Full-time', tz: 'America/New_York', website: '', ...o })
const told = (title: RegExp) => (all('SELECT user_id, title, body, link FROM notifications') as any[]).filter((n) => title.test(n.title))
beforeEach(() => { for (const t of ['notifications', 'reminders', 'meetings', 'followups', 'history', 'leads', 'usage_limits']) run(`DELETE FROM ${t}`) })

test('only the Omira websites get in, and only here', async () => {
  const pre = await send('OPTIONS'); assert.equal(pre.s, 204); assert.equal(pre.h['access-control-allow-origin'], SITE); assert.match(String(pre.h['access-control-allow-methods']), /POST/)
  const bad = await send('POST', ask(), 'https://evil.example'); assert.equal(bad.s, 403); assert.equal(bad.h['access-control-allow-origin'], undefined); assert.equal(count('SELECT COUNT(*) n FROM meetings'), 0)
  const other = await app.inject({ method: 'POST', url: '/api/login', headers: { host: 'demo.example.test', origin: SITE, 'content-type': 'application/json' }, payload: '{}' }); assert.equal(other.statusCode, 403); assert.equal(other.headers['access-control-allow-origin'], undefined)
  assert.ok(SITES.includes('https://omirastaffing.com'))
})
test('free hours: weekdays 9 to 5 Eastern from tomorrow, without the taken ones, and nothing about anybody', async () => {
  const a = await send('GET'); assert.equal(a.s, 200); assert.deepEqual(Object.keys(a.j).sort(), ['free', 'now']); assert.equal(a.j.now, true); assert.equal(a.j.free[0], '2027-03-17T13:00:00.000Z'); assert.equal(a.j.free.length, 80)
  assert.ok(a.j.free.every((x: string) => ![0, 6].includes(new Date(x).getUTCDay())))
  insert('meetings', { id: uuid(), title: 'Private', starts_at: '2027-03-17T13:45:00.000Z', minutes: 30, status: 'Scheduled', created_at: now(), updated_at: now() })
  const b = (await send('GET')).j.free; assert.equal(b.length, 79); assert.ok(!b.includes('2027-03-17T14:00:00.000Z')); assert.ok(!JSON.stringify(b).includes('Private'))
})
test('a booked time lands on the sales calendar with its lead, and the people who run sales are told', async () => {
  const x = ask({ tz: 'America/Detroit' }), r = await send('POST', x); assert.equal(r.s, 200, JSON.stringify(r.j)); assert.deepEqual(r.j, { ok: true })
  const m: any = one('SELECT * FROM meetings WHERE id=?', x.id); assert.equal(m.title, 'Demo Cleaning'); assert.equal(m.contact_name, 'Pat Jones'); assert.equal(m.phone, '(212) 555-0101'); assert.equal(m.email, 'pat@demo.test'); assert.equal(m.mode, 'Phone'); assert.equal(m.minutes, 15); assert.equal(m.timezone, 'America/New_York'); assert.equal(m.setter_id, null); assert.match(m.reason, /Calls, Quotes.*full-time/)
  const l: any = one('SELECT * FROM leads WHERE id=?', m.lead_id); assert.equal(l.stage, 'Meeting booked'); assert.equal(l.dm_name, 'Pat'); assert.equal(l.industry, 'Commercial cleaning'); assert.equal(l.phone_norm, '2125550101')
  const n = told(/booked on the website/); assert.deepEqual(n.map((y) => y.user_id), [owner]); assert.match(n[0].body, /Demo Cleaning/); assert.equal(n[0].link, `/r/meetings/${x.id}`); assert.notEqual(helper, owner)
  assert.deepEqual((await send('POST', x)).j, { ok: true }); assert.equal(count('SELECT COUNT(*) n FROM meetings'), 1); assert.equal(told(/booked/).length, 1)
  const second = await send('POST', ask({ phone: '212 555 0199' })); assert.equal(second.s, 409); assert.equal(second.j.error.code, 'taken')
})
test('call me now: an urgent callback, and phones ring again until somebody calls', async () => {
  const x = ask({ when: 'now', company: '' }); assert.equal((await send('POST', x)).s, 200); const f: any = one('SELECT * FROM followups WHERE id=?', x.id); assert.equal(f.priority, 'High'); assert.equal(Date.parse(f.due_at) - Date.now(), 600_000); assert.equal((one('SELECT next_call_at n FROM leads WHERE id=?', f.lead_id) as any).n, f.due_at)
  assert.equal(told(/^Call now: Pat Jones/).length, 1); assert.match(told(/^Call now/)[0].body, /\(212\) 555-0101/)
  mock.timers.tick(3 * 60_000); chaseWebCalls(); assert.equal(told(/Still waiting/).length, 0); mock.timers.tick(90_000); chaseWebCalls(); chaseWebCalls(); assert.equal(told(/Still waiting/).length, 1); mock.timers.tick(4 * 60_000); chaseWebCalls(); assert.equal(told(/Still waiting/).length, 2)
  run("DELETE FROM notifications"); run("DELETE FROM reminders"); run('UPDATE leads SET last_called_at=? WHERE id=?', now(), f.lead_id); chaseWebCalls(); assert.equal(told(/Still waiting/).length, 0)
})
test('call me now is only promised while somebody can keep it', async () => {
  const { DateTime } = await import('../server/time.ts'), at = (s: string) => openNow(DateTime.fromISO(s, { zone: 'America/New_York' }))
  assert.equal(at('2027-03-16T09:00'), true); assert.equal(at('2027-03-16T08:59'), false); assert.equal(at('2027-03-16T16:49'), true); assert.equal(at('2027-03-16T16:55'), false); assert.equal(at('2027-03-20T12:00'), false); assert.equal(at('2027-01-01T12:00'), false)
})
test('a business we know keeps its details, whoever types its number', async () => {
  const id = uuid(); insert('leads', { id, business_name: 'Real Name LLC', phone: '(212) 555-0101', phone_norm: '2125550101', email: 'real@demo.test', dm_name: 'Rita', stage: 'Contacted', do_not_call: 1, created_at: now(), updated_at: now() })
  const x = ask({ company: 'Fake Name', name: 'Somebody Else' }); assert.equal((await send('POST', x)).s, 200); assert.equal(count('SELECT COUNT(*) n FROM leads'), 1); const l: any = one('SELECT * FROM leads WHERE id=?', id); assert.deepEqual([l.business_name, l.email, l.dm_name, l.do_not_call, l.stage], ['Real Name LLC', 'real@demo.test', 'Rita', 1, 'Meeting booked']); assert.match((one('SELECT reason FROM meetings WHERE id=?', x.id) as any).reason, /Do not call/)
})
test('what is wrong is refused in plain words, and nothing is written', async () => {
  const no = async (o: any, code: string) => { const r = await send('POST', ask(o)); assert.ok(r.s >= 400 && r.s < 500, JSON.stringify([o, r.s])); assert.equal(r.j.error.code, code, JSON.stringify(r.j)) }
  await no({ phone: '555-0101' }, 'phone'); await no({ email: 'pat' }, 'invalid'); await no({ name: ' ' }, 'invalid'); await no({ when: '2027-03-20T14:00:00.000Z' }, 'time'); await no({ when: '2027-03-17T14:20:00.000Z' }, 'time'); await no({ when: '2027-03-16T14:00:00.000Z' }, 'time'); await no({ when: '2027-06-16T14:00:00.000Z' }, 'time'); await no({ id: 'x' }, 'invalid')
  assert.equal((await send('POST', ask({ website: 'http://spam.test' }))).s, 200); assert.equal(count('SELECT (SELECT COUNT(*) FROM meetings)+(SELECT COUNT(*) FROM leads)+(SELECT COUNT(*) FROM followups) n'), 0)
})
test('one person cannot fill the calendar', async () => {
  const at = (h: number) => `2027-03-18T${h}:00:00.000Z`; for (const h of [13, 14]) assert.equal((await send('POST', ask({ when: at(h) }))).s, 200); assert.equal((await send('POST', ask({ when: at(15) }))).j.error.code, 'already')
  for (const [i, h] of [15, 16, 17, 18].entries()) if (i < 3) assert.equal((await send('POST', ask({ when: at(h), phone: `212555020${i}` }))).s, 200); assert.equal((await send('POST', ask({ when: at(19), phone: '2125550209' }))).s, 429)
})
