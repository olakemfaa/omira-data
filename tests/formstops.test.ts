// Where people stop filling in a form, and the average of everybody who stopped. Made-up people only.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.OMIRA_DATA = mkdtempSync(join(tmpdir(), 'omira-formstops-')); process.env.NODE_ENV = 'test'; process.env.LOG_LEVEL = 'error'; process.env.PUBLIC_URL = ''
const { build } = await import('../server/main.ts'), { settle } = await import('./ready.ts'), { closeDb, insert, now, one, run, uuid } = await import('../server/db.ts'), { formStats } = await import('../server/forms.ts'), { stopList } = await import('../server/formstops.ts')
const app = await build(); after(async () => { settle(); await app.close(); closeDb() })
const q = (id: string, label = id) => ({ id, type: 'text', label, required: true }) as any, items = [q('name'), q('b'), { id: 'n', type: 'note', label: 'Read this' } as any, q('c'), q('d'), { id: 'end', type: 'section', label: 'One last step', after: true } as any, { id: 'vid', type: 'file', label: 'Your video', kinds: ['video'] } as any], id = uuid(), t = now(), H = { host: '127.0.0.1:4780' }
insert('forms', { id, slug: 'made-up', title: 'Made-up job', intro: '', kind: 'survey', status: 'Open', items: JSON.stringify(items), settings: '{}', created_at: t, updated_at: t })
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString(), stats = () => formStats({ id, items, settings: {}, kind: 'survey' } as any, {}) as any
const visit = (o: any) => { const v = uuid(); insert('form_opens', { id: v, form_id: id, visitor_id: uuid(), at: ago(300), started_at: ago(300), step_at: ago(200), page: 0, ...o }); return v }
const tell = async (v: string, page: number, step?: string, slug = 'made-up') => (await app.inject({ method: 'POST', url: `/api/f/${slug}/progress`, headers: { ...H, 'content-type': 'application/json' }, payload: JSON.stringify({ visit: v, page, step }) })).statusCode

test('the places to stop are numbered like the questions', () => {
  const { list, of } = stopList(items, {}); assert.equal(of, 5); assert.deepEqual(list.map((s) => [s.key, s.at]), [['name', 1], ['b', 2], ['c', 3], ['d', 4], ['check', 4], ['late', 5]]); assert.deepEqual(stopList(items, { email: true }).list.slice(0, 2).map((s) => [s.key, s.at]), [['your-email', 1], ['name', 2]])
})
test('the furthest question is kept, and nobody else can write to it', async () => {
  const v = (await app.inject({ method: 'GET', url: '/api/f/made-up', headers: H })).json().visit, step = () => one('SELECT step FROM form_opens WHERE id=?', v)!.step
  assert.equal(await tell(v, 0, 'name'), 200); await tell(v, 0, 'c'); await tell(v, 0, 'b'); assert.equal(step(), 'c', 'going back is not stopping there'); await tell(v, 0, 'n'); assert.equal(step(), 'c'); await tell(v, 0, 'made-up-id'); assert.equal(step(), 'c'); await tell(v, 0, 'd', 'another'); assert.equal(step(), 'c', 'another form'); assert.equal(await tell(v, 0, 'bad id!'), 422)
  await tell(v, 1, 'late'); assert.equal(step(), 'late'); assert.equal(await tell(v, 1), 200, 'an older page that says no question still works'); assert.equal(step(), 'late')
  const s = stats().stops; assert.equal(s.now, 1, 'they are still on it'); assert.equal(s.stopped, 0); run('DELETE FROM form_opens')
})
test('everybody is counted once, and somebody who came back and finished did not stop', () => {
  visit({ step: 'name' }); visit({ step: 'b' }); visit({ step: 'b' }); visit({ step: 'late', page: 1 }); const back = uuid(); visit({ step: 'b', visitor_id: back }); visit({ visitor_id: back, step: 'late', page: 1, done_at: ago(100) }); const twice = uuid(); visit({ step: 'name', visitor_id: twice }); visit({ step: 'd', visitor_id: twice }); visit({ started_at: null, step_at: null })
  let s = stats(), x = s.stops; assert.equal(x.started, 6); assert.equal(x.finished, 1); assert.equal(x.stopped, 5); assert.equal(x.known, 5); assert.deepEqual(x.rows.map((r: any) => [r.key, r.n, r.pct]), [['b', 2, 40], ['name', 1, 20], ['d', 1, 20], ['late', 1, 20]])
  assert.equal(x.average.value, 2.8, '1, 2, 2, 4 and 5'); assert.deepEqual([x.average.at, x.average.label, x.average.pct], [3, 'c', 56]); assert.deepEqual(x.half, { at: 2, label: 'b' }); assert.deepEqual(s.stop.map((p: any) => [p.reached, p.left]), [[6, 4], [2, 1]])
  // Before the exact question was recorded, only the part is known. They never bend the average.
  visit({ step: null, step_at: null, page: 1 }); const old = uuid(); visit({ step: null, step_at: null, page: 1, visitor_id: old }); visit({ step: 'name', visitor_id: old }); s = stats(); assert.equal(s.stops.stopped, 7); assert.equal(s.stops.known, 5); assert.equal(s.stops.average.value, 2.8); assert.deepEqual(s.stop.map((p: any) => p.left), [4, 3])
})
test('a form nobody stopped on says so', () => { run('DELETE FROM form_opens'); const s = stats().stops; assert.equal(s.stopped, 0); assert.equal(s.average, null); assert.deepEqual(s.rows, []) })
