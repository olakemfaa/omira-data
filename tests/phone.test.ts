import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'omira-phone-'))
const origin = 'https://phone.invalid'
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error', STORAGE_PAUSED: '1', RINGCENTRAL_SERVER: origin })
const { build } = await import('../server/main.ts')
const { one, count, closeDb, insert, now, saveSetting, update, uuid } = await import('../server/db.ts')
const { createUser, openSession } = await import('../server/auth.ts')
const { rcSync } = await import('../server/ringcentral.ts')
const app = await build()
// Stop at the job queue. This isolated test never runs transcription or an AI service.
const { startJobs } = await import('../server/jobs.ts')
const stop = startJobs()
stop()
const original = globalThis.fetch
after(async () => { globalThis.fetch = original; await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })

const owner = createUser({ role: 'owner', name: 'Owner', email: 'owner@example.test', hash: 'unused' })
const agent = createUser({ role: 'member', name: 'Caller', email: 'agent@example.test', hash: 'unused' })
update('users', agent, { grants: { dialer: 3 } })
const admin = openSession(owner), caller = openSession(agent)
async function req(method: 'GET'|'PUT'|'POST', url: string, payload?: any, session = admin, expected = 200) {
  const res = await app.inject({ method, url, payload, headers: { host: '127.0.0.1:4780', cookie: 'omira_session=' + session.token, 'x-csrf': session.csrf } })
  assert.equal(res.statusCode, expected, url + ' ' + res.body.slice(0, 300))
  return res.json()
}
const settings = '/api/ringcentral/phone', clientId = 'public-browser-id'
const config = { enabled: true, clientId, users: [agent] }
const number = '+12015550118'
test('RingCentral pilot access, click-to-call, recording reconciliation and campaign steps', async () => {
  const html = await app.inject({ method: 'GET', url: '/', headers: { host: '127.0.0.1:4780' } })
  for (const h of ['permissions-policy', 'content-security-policy']) assert.match(String(html.headers[h]), /https:\/\/apps\.ringcentral\.com/)
  assert.equal((await req('GET', settings)).enabled, false)
  await req('PUT', settings, config, caller, 403)
  await req('GET', settings, undefined, caller, 403)
  await req('PUT', settings, { ...config, users: [] }, admin, 422)
  await req('PUT', settings, { ...config, users: ['unknown'] }, admin, 422)
  saveSetting('zoom_embed', true)
  await req('PUT', settings, config)
  assert.equal((await req('GET', '/api/call')).provider, 'zoom')
  assert.equal((await req('GET', '/api/dialer', undefined, caller)).provider, 'ringcentral')
  assert.equal((await req('GET', '/api/call', undefined, caller)).records, false)
  await req('POST', '/api/call/start', { number }, caller, 409)
  assert.equal(count('SELECT COUNT(*) FROM calls'), 0)

  let recordings: any[] = []
  globalThis.fetch = async (url) => {
    const u = new URL(String(url))
    assert.equal(u.origin, origin)
    if (u.pathname.endsWith('/token')) return Response.json({ access_token: 'test' })
    if (u.pathname.endsWith('/extension')) return Response.json({ records: [{ id: 51, contact: { email: 'agent@example.test' } }] })
    assert.ok(u.pathname.endsWith('/call-log'))
    return Response.json({ records: recordings })
  }
  await req('PUT', '/api/ringcentral', { client: 'recordings-id', secret: 'fake-secret', jwt: 'fake-token' })
  await req('PUT', settings, { ...config, clientId: 'recordings-id' }, admin, 422)
  const started = await req('POST', '/api/call/start', { number, rcClient: clientId }, caller)
  assert.equal(started.records, true)
  assert.equal(started.live.provider, 'ringcentral')
  assert.equal(started.dial, number)
  assert.equal(started.rcClient, clientId)
  assert.doesNotMatch(JSON.stringify(started), /fake-secret|fake-token|recordings-id/)
  assert.equal((await req('GET', '/api/call/recent')).recent.length, 0)
  assert.equal((await req('GET', '/api/call/recent', undefined, caller)).recent[0].id, started.live.id)
  const id = started.live.id
  for (const step of ['connected', 'ended']) await req('POST', '/api/call/' + id + '/' + step, { providerId: 'wrong-session' }, caller)
  assert.equal(one('SELECT provider_id FROM calls WHERE id=?', id).provider_id, null)
  const log = { startTime: started.live.started_at, duration: 61, extension: { id: 51 }, from: { phoneNumber: number }, to: { phoneNumber: number } }
  recordings = ['Inbound', 'Outbound'].map(direction => ({ ...log, direction, recording: { id: direction, contentUri: origin + '/audio' } }))
  await rcSync()
  await rcSync()
  assert.equal(count('SELECT COUNT(*) FROM calls'), 2)
  const saved = one('SELECT * FROM calls WHERE id=?', id)
  assert.equal(saved.provider_id, 'rc:Outbound')
  assert.equal(saved.ai_state, 'waiting')
  assert.equal(count("SELECT COUNT(*) FROM jobs WHERE ref=? AND kind='call'", id), 1)
  assert.equal(one("SELECT direction FROM calls WHERE provider_id='rc:Inbound'").direction, 'Inbound')

  const lead = (await req('POST', '/api/r/leads', { business_name: 'Sample', phone: '201-555-0117' })).row.id
  update('leads', lead, { do_not_call: 1 })
  const blocked = await req('POST', '/api/call/start', { number: '+12015550117', rcClient: clientId }, caller, 409)
  assert.equal(blocked.error.code, 'dnc')
  update('leads', lead, { do_not_call: 0 })
  const manual = await req('POST', '/api/call/start', { number: '(201) 555-0117', rcClient: clientId }, caller)
  assert.equal(manual.live.lead.id, lead)
  const session = uuid()
  insert('dial_sessions', { id: session, user_id: agent, lead_id: lead, state: 'ready', started_at: now(), state_at: now() })
  await req('POST', '/api/dialer/dial', { rcClient: clientId }, caller, 409)
  await req('POST', '/api/call/' + manual.live.id + '/cancel', {}, caller)
  const dial = () => req('POST', '/api/dialer/dial', { rcClient: clientId }, caller)
  const first = await dial()
  assert.equal(first.call.provider, 'ringcentral')
  await req('POST', '/api/dialer/cancel', { callId: first.call.id }, caller)
  const next = await dial()
  const old = await req('POST', '/api/dialer/missed', { callId: first.call.id }, caller)
  assert.equal(old.session.state, 'dialing')
  assert.equal(old.call.id, next.call.id)
  await req('POST', '/api/dialer/connected', { callId: next.call.id }, caller)
  const wrapped = await req('POST', '/api/dialer/ended', { callId: next.call.id }, caller)
  assert.equal(wrapped.session.state, 'wrapping')
  assert.equal(wrapped.call.provider, 'ringcentral')
  await req('PUT', settings, { ...config, enabled: false })
  assert.equal((await req('GET', '/api/call', undefined, caller)).provider, 'zoom')
  saveSetting('zoom_embed', false)
  assert.equal((await req('GET', '/api/call', undefined, caller)).provider, 'click')
})
