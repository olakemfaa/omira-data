// The Omira logo on intro videos: which ones get it, what is shown, and that what was sent is never touched. A made-up stamper, so no video tool is needed.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-filmmark-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts'), { all, closeDb, insert, now, one, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { settle } = await import('../server/jobs.ts'), { carry } = await import('../server/fromapplication.ts'), { SKILLS } = await import('../shared/schema.ts')
const app = await build(); after(async () => { await settle(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string }
async function req(me: Me, method: string, url: string, body?: any) { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: me.cookie, 'x-csrf': me.csrf, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, payload: body !== undefined ? JSON.stringify(body) : undefined }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const user = (name: string, role: string, grants: any = {}): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", JSON.stringify(grants), id); insert('staff', { id: uuid(), user_id: id, name, status: 'Working', kind: 'Omira staff', created_at: now(), updated_at: now() }); const s: any = openSession(id); return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id } }
const boss = user('Test Owner', 'owner'), hr = user('Test Recruiter', 'viewer', { candidates: 3, approved_vas: 3, shortlists: 3 }), see = user('Test Reader', 'viewer', { candidates: 2, approved_vas: 2, shortlists: 2 })
const { markFilms, stamper } = await import('../server/filmmark.ts'), { store, pathOf, dropFile, shownFilm } = await import('../server/files.ts'), { readFileSync, writeFileSync, existsSync } = await import('node:fs')
let ran = 0; stamper.ready = () => true; stamper.run = async (from, to) => { ran++; const b = readFileSync(from); if (b.includes('broken')) return { error: 'That file has no picture in it.' }; writeFileSync(to, 'LOGO ' + b); return { seconds: 1 } }
const st = () => ({ created_at: now(), updated_at: now() }), film = (resource: string, recordId: string, text: string, name = 'IMG_1.MOV') => store({ name, data: Buffer.from(text) }, { resource, recordId }), get = (id: string, h: any = {}, q = '') => app.inject({ method: 'GET', url: `/api/files/${id}${q}`, headers: { host: '127.0.0.1:4780', cookie: boss.cookie, ...h } }), mark = (id: string) => one('SELECT m.* FROM film_marks m JOIN files f ON f.sha=m.sha WHERE f.id=?', id)
const person = (id: string) => insert('applicants', { id, name: 'Ada Example', stage: 'New', applied: 1, country: 'Nigeria', email: id + '@example.test', answers: '[]', ...st() })
const go = async () => { const n = markFilms(); await settle(); return n }

test('intro videos and the example get the logo by themselves, other videos do not', async () => {
  person('ada'); insert('forms', { id: 'va', slug: 'va', title: 'Made up', kind: 'application', status: 'Open', items: '[]', settings: '{}', ...st() }); insert('forms', { id: 'other', slug: 'other', title: 'Made up', kind: 'form', status: 'Open', items: '[]', settings: '{}', ...st() })
  const a = film('applicants', 'ada', 'ada film'), ex = film('forms', 'va', 'example film'), no = film('forms', 'other', 'client film'), pic = film('applicants', 'ada', 'a face', 'face.jpg'); assert.equal((await get(a.id)).body, 'ada film', 'it plays before the logo is there')
  assert.equal(await go(), 2); assert.equal(await go(), 0, 'once is enough'); assert.equal(ran, 2); assert.equal(mark(no.id), undefined); assert.equal(mark(pic.id), undefined); assert.equal(mark(ex.id)!.state, 'done')
  const r = await get(a.id); assert.deepEqual([r.body, r.headers['content-type']], ['LOGO ada film', 'video/mp4']); const part = await get(a.id, { range: 'bytes=0-3' }); assert.deepEqual([part.statusCode, part.body, part.headers['content-range']], [206, 'LOGO', 'bytes 0-3/13']); assert.match(String((await get(a.id, {}, '?download=1')).headers['content-disposition']), /IMG_1\.mp4/)
  const f = one('SELECT * FROM files WHERE id=?', a.id)!; assert.equal(readFileSync(pathOf(f.sha), 'utf8'), 'ada film', 'what they sent is still there'); assert.equal(f.name, 'IMG_1.MOV')
})
test('it follows them to their profile, and the page says how far it is', async () => {
  person('bea'); const b = film('applicants', 'bea', 'bea film'); let x = ok(await req(boss, 'GET', '/api/applicants/bea/application')); assert.equal(x.film.logo, 'waiting'); const before = ran; await go(); assert.equal(ran, before + 1); x = ok(await req(boss, 'GET', '/api/applicants/bea/application')); assert.deepEqual([x.film.logo, x.answers[x.film.item][0].size, x.answers[x.film.item][0].name], ['done', 13, 'IMG_1.mp4'])
  const v = ok(await req(boss, 'POST', '/api/applicants/bea/approve')), id = one('SELECT video_id FROM approved_vas WHERE id=?', v.id)!.video_id; assert.notEqual(id, b.id); assert.equal((await get(id)).body, 'LOGO bea film', 'at once, not made twice'); assert.equal(await go(), 0)
  const s = ok(await req(boss, 'POST', '/api/shortlists', { contact_name: 'Pat Example', business: 'Demo', vas: [{ id: v.id }] })), r = await app.inject({ method: 'GET', url: `/api/shortlists/${s.id}/video/0`, headers: { host: '127.0.0.1:4780', cookie: boss.cookie } }); assert.deepEqual([r.body, r.headers['content-type']], ['LOGO bea film', 'video/mp4'], 'the client sees it too')
})
test('a video that cannot be done still plays, one saved from the app is not stamped twice, and a removed one takes its copy along', async () => {
  person('cy'); const c = film('applicants', 'cy', 'broken'); await go(); assert.deepEqual([mark(c.id)!.state, (await get(c.id)).body], ['failed', 'broken']); assert.equal(await go(), 0); assert.equal(ok(await req(boss, 'GET', '/api/applicants/cy/application')).film.logo, 'failed')
  person('dan'); const before = ran, d = film('applicants', 'dan', 'LOGO ada film', 'saved.mp4'); await go(); assert.equal(ran, before); assert.equal((await get(d.id)).body, 'LOGO ada film')
  person('eve'); const e = film('applicants', 'eve', 'eve film'); await go(); const f = one('SELECT * FROM files WHERE id=?', e.id) as any, m = mark(e.id)!; assert.ok(existsSync(pathOf(m.marked))); run('UPDATE files SET deleted_at=? WHERE id=?', now(), e.id); dropFile(f.sha); assert.deepEqual([existsSync(pathOf(f.sha)), existsSync(pathOf(m.marked)), one('SELECT 1 x FROM film_marks WHERE sha=?', f.sha)], [false, false, undefined]); assert.equal(shownFilm(f), f)
})
test('a new logo goes on every video again, from the one that was sent, and the old copies go away', async () => {
  person('gus'); const g = film('applicants', 'gus', 'gus film'); await go(); const f = one('SELECT * FROM files WHERE id=?', g.id) as any
  // As it was before: a copy with the Naijomi logo, no name of a logo in the row, and one of those copies saved and added again.
  const old = film('applicants', 'gus', 'NAIJOMI gus film', 'saved.mp4'), was = (one('SELECT sha FROM files WHERE id=?', old.id) as any).sha; run("UPDATE film_marks SET logo=NULL, marked=? WHERE sha=?", was, f.sha); run('INSERT INTO film_copies (copy, src) VALUES (?,?)', was, f.sha); assert.equal((await get(g.id)).body, 'NAIJOMI gus film')
  const gone = store({ name: 'x.mp4', data: Buffer.from('NAIJOMI ada film') }, { resource: 'none', recordId: 'x' }), goneSha = (one('SELECT sha FROM files WHERE id=?', gone.id) as any).sha, ada = one("SELECT sha FROM files WHERE record_id='ada' AND name LIKE '%.MOV'") as any; run('DELETE FROM files WHERE id=?', gone.id); run('UPDATE film_marks SET logo=NULL, marked=? WHERE sha=?', goneSha, ada.sha); assert.ok(existsSync(pathOf(goneSha)))
  assert.equal(markFilms(), 3); await settle(); assert.deepEqual([(await get(g.id)).body, (await get(old.id)).body], ['LOGO gus film', 'LOGO gus film'], 'both made from what was sent, never two logos'); assert.equal(await go(), 0)
  assert.equal(shownFilm(one('SELECT * FROM files WHERE sha=?', ada.sha) as any).size, 13); assert.equal(existsSync(pathOf(goneSha)), false, 'the old copy is gone'); assert.ok(existsSync(pathOf(f.sha)) && existsSync(pathOf(ada.sha)), 'what was sent is not'); assert.ok(existsSync(pathOf(was)), 'a file somebody added is never removed')
  assert.equal((one("SELECT COUNT(*) n FROM film_marks WHERE COALESCE(logo,'')<>'omira'") as any).n, 0)
  stamper.ready = () => false; person('flo'); film('applicants', 'flo', 'flo film'); assert.equal(markFilms(), 0, 'nothing waits on a computer without the video tool')
})
