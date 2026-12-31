// A form is removed: the people who applied on it leave the list and every number, stay saved, and come back with the form. Temporary folder, made-up people.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-gone-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts'), { closeDb, insert, now, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { settle } = await import('../server/jobs.ts')
const app = await build(); after(async () => { await settle(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string }
async function req(me: Me, method: string, url: string, body?: any, o: any = {}) { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: me.cookie, 'x-csrf': me.csrf, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...o.headers }, payload: o.raw ?? (body !== undefined ? JSON.stringify(body) : undefined) }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j, r } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const user = (name: string, role: string, grants: any = {}): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", JSON.stringify(grants), id); insert('staff', { id: uuid(), user_id: id, name, status: 'Working', kind: 'Omira staff', created_at: now(), updated_at: now() }); const s: any = openSession(id); return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id } }
const boss = user('Test Owner', 'owner'), t = now()
for (const f of ['old', 'new']) insert('forms', { id: f, slug: f, title: f, kind: 'application', status: 'Open', items: '[]', settings: '{}', created_at: t, updated_at: t })
for (const [id, f, stage] of [['a', 'old', 'New'], ['b', 'old', 'Interviewed'], ['c', 'new', 'New'], ['d', null, 'New']]) insert('applicants', { id, name: 'Made-Up ' + id, email: id + '@example.test', stage, applied: 1, form_id: f, country: 'Nigeria', position: 'Virtual assistant', answers: '[]', created_at: t, updated_at: t })
const get = async (u: string) => ok(await req(boss, 'GET', u)), ids = async (q = '') => (await get('/api/r/applicants?size=50' + q)).rows.map((r: any) => r.id).sort().join('')
const all = async () => { const l = await get('/api/r/applicants?size=50'), s = await get('/api/stats/applicants?period=all'), d = await get('/api/dashboard'), p = await get('/api/va-path/steps'), o = await get('/api/stats'); return [l.total, l.counts.New, l.counts.Interviewed ?? 0, s.total, s.ever, s.extra.waiting, d.applicants.waiting, d.applicants.week, p.applications, o.sections.find((x: any) => x.key === 'applicants').total] }

test('people from a removed form are kept but not counted', async () => {
  assert.deepEqual(await all(), [4, 3, 1, 4, 4, 3, 3, 4, 3, 4]); assert.equal(await ids('&f.gone=yes'), '')
  ok(await req(boss, 'DELETE', '/api/forms/old')); assert.deepEqual(await all(), [2, 2, 0, 2, 2, 2, 2, 2, 2, 2]); assert.equal(await ids(), 'cd'); assert.equal(await ids('&f.gone=yes'), 'ab')
  assert.equal((await get('/api/r/applicants/a')).row.name, 'Made-Up a', 'one person still opens'); ok(await req(boss, 'POST', '/api/forms/old/restore')); assert.deepEqual(await all(), [4, 3, 1, 4, 4, 3, 3, 4, 3, 4])
})
