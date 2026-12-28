// Changing a form while it is open: nobody who is halfway through gets stuck. Made-up people only.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.OMIRA_DATA = mkdtempSync(join(tmpdir(), 'omira-formopen-')); process.env.NODE_ENV = 'test'; process.env.LOG_LEVEL = 'error'; process.env.PUBLIC_URL = ''
const { build } = await import('../server/main.ts'), { settle } = await import('./ready.ts'), { all, closeDb, insert, now, one, run, uuid } = await import('../server/db.ts'), { createUser } = await import('../server/auth.ts'), { openSession } = await import('../server/auth.ts')
const app = await build(); after(async () => { settle(); await app.close(); closeDb() })
const uid = createUser({ name: 'Olive Owner', role: 'owner', hash: 'unused', email: 'olive@example.test' } as any); run("UPDATE users SET avatar='made-up' WHERE id=?", uid); const s: any = openSession(uid), nap = () => new Promise((r) => setTimeout(r, 15))
const team = async (method: string, url: string, body?: any) => { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: 'omira_session=' + s.token, 'x-csrf': s.csrf, ...(body ? { 'content-type': 'application/json' } : {}) }, payload: body ? JSON.stringify(body) : undefined }); assert.equal(r.statusCode, 200, r.body); return r.json() as any }
const open = async () => (await app.inject({ method: 'GET', url: '/api/f/va', headers: { host: '127.0.0.1:4780' } })).json() as any
const send = async (answers: any, visit?: string) => { const b = '----x', part = (n: string, v: string) => `--${b}\r\ncontent-disposition: form-data; name="${n}"\r\n\r\n${v}\r\n`, r = await app.inject({ method: 'POST', url: '/api/f/va', headers: { host: '127.0.0.1:4780', 'content-type': `multipart/form-data; boundary=${b}` }, payload: part('answers', JSON.stringify(answers)) + (visit ? part('visit', visit) : '') + `--${b}--\r\n` }); return { s: r.statusCode, said: (r.json() as any)?.error?.message } }
const id = uuid(), t = now(), NAME = { id: 'name', type: 'text', label: 'Full Name', required: true, maps: 'name' }, HOW = { id: 'eng', type: 'select', label: 'How well do you speak English?', required: true, options: ['Basic', 'Good', 'Very good', 'Fluent'] }
insert('forms', { id, slug: 'va', title: 'Made-up job', intro: '', kind: 'application', status: 'Open', items: JSON.stringify([NAME, { id: 'opt', type: 'text', label: 'Anything else?' }]), settings: '{}', created_at: t, updated_at: t })
const change = async (f: (items: any[]) => any[]) => { const x = (await team('GET', '/api/forms/' + id)).form; await team('PUT', '/api/forms/' + id, { title: x.title, intro: x.intro, slug: x.slug, status: x.status, items: f(x.items), settings: x.settings, was: x.updated_at }) }

test('a new question never blocks somebody who opened the form before it was there', async () => {
  const early = await open(); await nap(); await change((l) => [l[0], HOW, l[1]]); await nap(); const late = await open()
  assert.equal(late.items.length, 3); assert.ok(!JSON.stringify(late).includes('since'), 'the public page does not show it')
  assert.equal((await send({ name: 'Early Example' }, early.visit)).s, 200)
  const r = await send({ name: 'Late Example' }, late.visit); assert.equal(r.s, 422); assert.match(r.said!, /How well do you speak English/)
  assert.equal((await send({ name: 'No Visit' })).s, 422); assert.equal((await send({ name: 'Other Visit' }, uuid())).s, 422)
  assert.equal((await send({}, early.visit)).s, 422, 'questions they did see still have to be answered')
  assert.equal((await send({ name: 'Late Example', eng: 'Fluent' }, late.visit)).s, 200)
  assert.deepEqual(all('SELECT name FROM applicants ORDER BY name').map((x: any) => x.name), ['Early Example', 'Late Example'])
})
test('other changes keep the moment, and making a question required counts as new', async () => {
  const at = () => Object.fromEntries((JSON.parse((one('SELECT items FROM forms WHERE id=?', id) as any).items) as any[]).map((i) => [i.id, i.since])), a = at(); assert.ok(a.eng); assert.equal(a.name, undefined)
  await nap(); await change((l) => l.map((i) => ({ ...i, since: undefined, help: 'Be honest' }))); assert.equal(at().eng, a.eng); const seen = await open(); await nap()
  await change((l) => l.map((i) => (i.id === 'opt' ? { ...i, required: true } : i))); assert.ok(at().opt > a.eng); assert.equal((await send({ name: 'Mid Example', eng: 'Good' }, seen.visit)).s, 200); assert.equal((await send({ name: 'Mid Example' }, seen.visit)).s, 422)
})
