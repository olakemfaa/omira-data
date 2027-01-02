// Every call gets a result: when the AI cannot write one up, the person who made the call is asked. No AI and no phone company is contacted.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-noresult-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'fatal', PUBLIC_URL: 'https://demo.example.test' })
const { config } = await import('../server/config.ts'); Object.assign(config, { llama: '', llamaModel: '' }) // no free AI on this computer either
const { build } = await import('../server/main.ts'), { all, closeDb, count, insert, now, one, run, saveSetting, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { enqueue, settle } = await import('../server/jobs.ts'), { noResult } = await import('../server/callnow.ts')
const app = await build(); after(async () => { await settle(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string }
async function req(me: Me, method: string, url: string, body?: any) { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: me.cookie, 'x-csrf': me.csrf, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, payload: body !== undefined ? JSON.stringify(body) : undefined }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const user = (name: string, role: string, grants: any = {}): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", JSON.stringify(grants), id); const s: any = openSession(id); return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id } }
const boss = user('Olive Owner', 'owner'), sam = user('Sam Setter', 'setter', { dialer: 3, calls: 1, leads: 2, followups: 1 }), ago = (h: number) => new Date(Date.now() - h * 36e5).toISOString()
const cloud = (on: boolean) => saveSetting('cloud_ai', on ? { on: true, key: 'made-up', model: 'made-up', use: 'all' } : null)
const lead = uuid(); insert('leads', { id: lead, business_name: 'Demo Tile Shop', phone: '(201) 555-9123', phone_norm: '2015559123', state: 'NJ', stage: 'New lead', attempts: 0, created_at: now(), updated_at: now() })
const call = (o: any = {}) => { const id = uuid(); insert('calls', { id, title: 'Demo Tile Shop', lead_id: lead, user_id: sam.id, direction: 'Outbound', provider: 'manual', number: '(201) 555-9123', started_at: ago(3), ended_at: ago(3), seconds: 60, created_at: ago(3), updated_at: ago(3), ...o }); return id }

test('the AI is only offered when recordings arrive and it can read them', async () => {
  const at = async () => { const x = ok(await req(sam, 'GET', '/api/dialer')); return [x.records, x.ai] }; cloud(true); assert.deepEqual(await at(), [false, false], 'no recordings'); saveSetting('zoom', { client: 'made-up' }); assert.deepEqual(await at(), [true, true]); cloud(false); assert.deepEqual(await at(), [true, false], 'recordings, and no AI')
  const c = call({ started_at: now(), ended_at: now() }); insert('dial_sessions', { id: uuid(), user_id: sam.id, lead_id: lead, call_id: c, state: 'wrapping', started_at: now(), state_at: now() }); const r = await req(sam, 'POST', '/api/dialer/later', {}); assert.equal(r.s, 409); assert.match(JSON.stringify(r.j), /Choose the result of this call yourself/); run("UPDATE dial_sessions SET state='ended', ended_at=?", now()); run('DELETE FROM calls')
})
test('when the AI fails, the caller is asked once and the call stays on the list until it has a result', async () => {
  const id = call({ segments: JSON.stringify([{ speaker: 'Speaker 1', start: 0, end: 5, text: 'Hello this is Sam from Omira Staffing how are you today' }, { speaker: 'Speaker 2', start: 5, end: 9, text: 'We are not interested thank you very much goodbye now' }]) }); enqueue('call', id); await settle(); const c = one('SELECT * FROM calls WHERE id=?', id)!; assert.equal(c.ai_state, 'failed'); assert.equal(c.confirmed_at, null)
  const told = all("SELECT title, link, user_id FROM notifications WHERE title='How did this call go?'"); assert.deepEqual(told.map((x) => [x.link, x.user_id]), [[`/sales/calls/${id}`, sam.id]]); enqueue('call', id); await settle(); assert.equal(count("SELECT COUNT(*) n FROM notifications WHERE title='How did this call go?'"), 1, 'asked once')
  const old = call({ started_at: ago(24 * 20), ended_at: ago(24 * 20) }), waiting = ok(await req(sam, 'GET', '/api/call')).waiting.map((x: any) => x.id); assert.deepEqual(waiting.sort(), [id, old].sort(), 'also one from three weeks ago'); assert.equal(noResult(), 2); assert.equal(ok(await req(boss, 'GET', '/api/calls')).unfiled, 2); assert.equal(ok(await req(sam, 'GET', '/api/calls')).unfiled, 0)
  for (const x of [id, old]) ok(await req(sam, 'POST', `/api/calls/${x}/result`, { outcome: 'Not interested' })); assert.equal(noResult(), 0); assert.equal(ok(await req(sam, 'GET', '/api/call')).waiting.length, 0)
})
test('a call that just ended and a meeting recording are not counted as late', () => { call({ started_at: now(), ended_at: now() }); call({ direction: 'Meeting' }); assert.equal(noResult(), 0) })
