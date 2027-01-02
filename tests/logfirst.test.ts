// An appointment setter cannot make the next call before the last one has a result. Auto dialer, manual dialer and Call buttons. Made-up people, nobody is called.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-logfirst-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'fatal' })
const { build } = await import('../server/main.ts'), { closeDb, insert, now, one, run, saveSetting, update, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { settle } = await import('../server/jobs.ts'), { nobodyAnswered } = await import('../server/callnow.ts'), { theirsToLog } = await import('../server/logfirst.ts')
const app = await build(); after(async () => { await settle(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string }
async function req(me: Me, method: string, url: string, body?: any) { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: me.cookie, 'x-csrf': me.csrf, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, payload: body !== undefined ? JSON.stringify(body) : undefined }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }, no = (x: { s: number; j: any }, why = 'log_first') => { assert.equal(x.s, 409, JSON.stringify(x.j).slice(0, 300)); assert.equal(x.j.error.code, why); return x.j.error.message as string }
const user = (name: string, role: string, grants: any = {}): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", JSON.stringify(grants), id); const s: any = openSession(id); return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id } }
const boss = user('Olive Owner', 'owner'), sam = user('Sam Setter', 'setter', { dialer: 3, calls: 1, leads: 2, followups: 1, setterhub: 1 })
insert('clock', { id: uuid(), calling: 1, user_id: sam.id, started_at: now(), break_seconds: 0 })
const sheet = uuid(); insert('sheets', { id: sheet, name: 'Demo sheet', created_at: now(), updated_at: now() }); let n = 100
const lead = (name: string) => { const id = uuid(), p = '2015550' + n++; insert('leads', { id, business_name: name, phone: p, phone_norm: p, sheet_id: sheet, state: 'NJ', stage: 'New lead', attempts: 0, created_at: now(), updated_at: now() }); return id }
const start = (me: Me, l: string) => req(me, 'POST', '/api/call/start', { leadId: l }), step = (me: Me, id: string, s: string, b: any = {}) => req(me, 'POST', `/api/call/${id}/${s}`, b), row = (id: string) => one('SELECT * FROM calls WHERE id=?', id)!
const A = lead('Ash Made Up'), B = lead('Birch Made Up'), C = lead('Cedar Made Up')

test('manual calls: the next one waits for the result, whoever picked up or not', async () => {
  const a = ok(await start(sam, A)).live.id; no(await start(sam, B), 'busy'); ok(await step(sam, a, 'connected')); const e = ok(await step(sam, a, 'ended')); assert.equal(e.lock.id, a); assert.equal(e.lock.lead.business_name, 'Ash Made Up'); assert.ok(e.lock.mail); assert.equal(e.mustLog, true)
  assert.match(no(await start(sam, B)), /Ash Made Up/); no(await req(sam, 'POST', '/api/call/start', { number: '(973) 555-0199' })); assert.equal(ok(await req(sam, 'GET', '/api/call/recent')).locked, 'Ash Made Up')
  ok(await req(sam, 'POST', `/api/calls/${a}/result`, { outcome: 'Not interested', got: [] })); assert.equal(ok(await req(sam, 'GET', '/api/call')).lock, null)
  const b = ok(await start(sam, B)).live.id, m = ok(await step(sam, b, 'missed', { providerId: 'made-up-1' })); assert.equal(m.lock.id, b, 'the phone says nobody answered, and the setter still chooses'); assert.equal(row(b).confirmed_at, null); nobodyAnswered(row(b)); assert.equal(row(b).confirmed_at, null, 'nothing files it for them'); assert.equal(theirsToLog(row(b)), true); no(await start(sam, C))
  ok(await req(sam, 'POST', `/api/calls/${b}/result`, { outcome: 'Voicemail', got: [] })); const c = ok(await start(sam, C)).live.id; assert.equal(ok(await step(sam, c, 'missed', { person: true })).lock, null, 'pressing Nobody answered is choosing'); assert.equal(row(c).outcome, 'No answer')
})
test('auto dialer: the next business only comes after the result, and the AI cannot be left to do it', async () => {
  const k = uuid(); insert('campaigns', { id: k, name: 'Demo run', sheet_id: sheet, status: 'Running', created_at: now(), updated_at: now() }); run('UPDATE leads SET next_call_at=NULL, attempts=0, last_outcome=NULL, last_called_at=NULL'); for (const x of ['Dogwood', 'Elm', 'Fir']) lead(x + ' Made Up')
  const s = ok(await req(sam, 'POST', '/api/dialer/start', { campaignId: k })); assert.equal(s.mustLog, true); assert.equal(s.session.state, 'ready'); const d = ok(await req(sam, 'POST', '/api/dialer/dial', {})), m = ok(await req(sam, 'POST', '/api/dialer/missed', { callId: d.call.id })); assert.equal(m.session.state, 'wrapping'); assert.equal(m.call.id, d.call.id); assert.equal(row(d.call.id).confirmed_at, null)
  saveSetting('zoom', { client: 'made-up' }); saveSetting('cloud_ai', { on: true, key: 'made-up', model: 'made-up', use: 'all' }); no(await req(sam, 'POST', '/api/dialer/later', {})); saveSetting('cloud_ai', null); saveSetting('zoom', null)
  for (const x of ['dial', 'next', 'skip', 'pause', 'stop']) assert.equal((await req(sam, 'POST', '/api/dialer/' + x, {})).s, 409, x); no(await start(sam, A), 'busy')
  const w = ok(await req(sam, 'POST', '/api/dialer/wrap', { callId: d.call.id, wrap: { outcome: 'No answer', got: [] } })); assert.equal(w.session.state, 'ready'); assert.notEqual(w.lead.id, d.lead.id); const d2 = ok(await req(sam, 'POST', '/api/dialer/dial', {})); ok(await req(sam, 'POST', '/api/dialer/connected', {})); assert.equal(ok(await req(sam, 'POST', '/api/dialer/ended', {})).session.state, 'wrapping'); no(await req(sam, 'POST', '/api/dialer/dial', {}), 'state'); ok(await req(sam, 'POST', '/api/dialer/wrap', { callId: d2.call.id, wrap: { outcome: 'Gatekeeper', got: [] } })); ok(await req(sam, 'POST', '/api/dialer/stop', {}))
})
test('a manual call without a result also stops the auto dialer, but never signing out', async () => {
  const k = one("SELECT id FROM campaigns WHERE name='Demo run'")!.id, a = ok(await start(sam, lead('Gum Made Up'))).live.id; ok(await step(sam, a, 'connected')); ok(await step(sam, a, 'ended')); no(await req(sam, 'POST', '/api/dialer/start', { campaignId: k })); ok(await req(sam, 'POST', `/api/calls/${a}/result`, { outcome: 'Gatekeeper', got: [] })); ok(await req(sam, 'POST', '/api/dialer/start', { campaignId: k })); ok(await req(sam, 'POST', '/api/dialer/stop', {}))
  const b = ok(await start(sam, lead('Hazel Made Up'))).live.id; ok(await step(sam, b, 'connected')); ok(await step(sam, b, 'ended')); ok(await req(sam, 'POST', '/api/hub/clock/out', {})); ok(await req(sam, 'POST', `/api/calls/${b}/result`, { outcome: 'Gatekeeper', got: [] })); insert('clock', { id: uuid(), calling: 1, user_id: sam.id, started_at: now(), break_seconds: 0 })
})
test('calls from before the rule, calls never placed, and people who are not setters are not held up', async () => {
  insert('calls', { id: uuid(), title: 'Old one', user_id: sam.id, direction: 'Outbound', provider: 'manual', number: '(201) 555-0999', started_at: '2026-12-01T15:00:00.000Z', ended_at: '2026-12-01T15:01:00.000Z', created_at: now(), updated_at: now() }); assert.equal(ok(await req(sam, 'GET', '/api/call')).lock, null)
  const a = ok(await start(sam, lead('Holly Made Up'))).live.id; ok(await step(sam, a, 'cancel')); assert.equal(ok(await req(sam, 'GET', '/api/call')).lock, null)
  const b = ok(await start(boss, lead('Ivy Made Up'))).live.id; ok(await step(boss, b, 'connected')); const e = ok(await step(boss, b, 'ended')); assert.equal(e.lock, null); assert.equal(e.mustLog, false); const c = ok(await start(boss, lead('Juniper Made Up'))).live.id; ok(await step(boss, c, 'missed')); assert.equal(row(c).outcome, 'No answer', 'filed at once, as before'); void update
})
