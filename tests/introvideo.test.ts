// The team adds an intro video to an application that was sent before the form asked for one. Temporary folder, made-up people.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-intro-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts'), { closeDb, insert, now, one, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { settle } = await import('../server/jobs.ts'), { store } = await import('../server/files.ts')
const app = await build(); after(async () => { await settle(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string }
async function req(me: Me, method: string, url: string, body?: any, o: any = {}) { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: me.cookie, 'x-csrf': me.csrf, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...o.headers }, payload: o.raw ?? (body !== undefined ? JSON.stringify(body) : undefined) }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j, r } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const user = (name: string, role: string, grants: any = {}): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", JSON.stringify(grants), id); insert('staff', { id: uuid(), user_id: id, name, status: 'Working', kind: 'Omira staff', created_at: now(), updated_at: now() }); const s: any = openSession(id); return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id } }
const part = (data: Buffer) => { const b = 'xxBOUNDxx'; return { raw: Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="part.bin"\r\nContent-Type: application/octet-stream\r\n\r\n`), data, Buffer.from(`\r\n--${b}--\r\n`)]), headers: { 'content-type': `multipart/form-data; boundary=${b}` } } }
const boss = user('Test Owner', 'owner'), hr = user('Test Recruiter', 'viewer', { candidates: 3 }), see = user('Test Reader', 'viewer', { candidates: 2 }), out = user('Test Outsider', 'viewer', { candidates: 0 })
const send = async (me: Me, id: string, name: string, data: Buffer) => { const s = await req(me, 'POST', `/api/applicants/${id}/video/upload`, { name, size: data.length }); return s.s === 200 ? req(me, 'POST', `/api/applicants/${id}/video/upload/${s.j.upload}?at=0`, undefined, part(data)) : s }
const Q = [{ id: 'name', type: 'text', label: 'Full name', required: true, maps: 'name' }], ASK = [...Q, { id: 'end', type: 'section', label: 'One last step', after: true }, { id: 'intro', type: 'file', label: 'Your intro video', required: true, files: 1, kinds: ['video'] }]
const form = (id: string, items: any[]) => insert('forms', { id, slug: id, title: id, kind: 'application', status: 'Open', items: JSON.stringify(items), settings: '{}', created_at: now(), updated_at: now() })
const person = (id: string, f: string | null, name: string) => { insert('applicants', { id, name, stage: 'New', applied: 1, form_id: f, country: 'Nigeria', answers: JSON.stringify([{ id: 'name', label: 'Full name', type: 'text', value: name }]), created_at: now(), updated_at: now() }); if (f) insert('form_responses', { id: 'r-' + id, form_id: f, applicant_id: id, answers: JSON.stringify({ name }), at: now(), updated_at: now() }) }
form('full', ASK); form('short', Q); person('ada', 'full', 'Ada Made-Up'); person('ben', 'full', 'Ben Made-Up'); person('chi', 'short', 'Chi Made-Up'); person('dan', null, 'Dan Made-Up')
const sent = store({ name: 'mine.mp4', data: Buffer.from('ben sent this') }, { resource: 'applicants', recordId: 'ben' }); run('UPDATE form_responses SET answers=? WHERE id=?', JSON.stringify({ name: 'Ben Made-Up', intro: [sent] }), 'r-ben')
const read = async (id: string, me = boss) => ok(await req(me, 'GET', `/api/applicants/${id}/application`)), left = async () => ok(await req(boss, 'GET', '/api/r/applicants?f.film=none&counts=0')).rows.map((r: any) => r.id).join()

test('the list shows who has no video, only for forms that ask for one', async () => { assert.equal(await left(), 'ada') })
test('adding, playing, replacing and removing', async () => {
  let x = await read('ada', hr); assert.equal(x.film.item, 'intro'); assert.equal(x.film.asked, true); assert.equal(x.film.edit, true); assert.ok(x.items.some((i: any) => i.id === 'intro')); assert.equal(x.answers.intro, undefined)
  assert.equal((await send(hr, 'ada', 'intro.pdf', Buffer.from('no'))).s, 415); const one1 = ok(await send(hr, 'ada', 'ada.mp4', Buffer.from('first video'))); assert.equal(one1.approved, false)
  x = await read('ada'); assert.equal(x.answers.intro[0].id, one1.file); assert.equal(x.film.team, true); assert.equal(x.film.who, 'Test Recruiter'); assert.equal(x.items.filter((i: any) => i.id === 'intro').length, 1); assert.equal(await left(), '')
  const f = await req(see, 'GET', '/api/files/' + one1.file, undefined, { headers: { range: 'bytes=0-4' } }); assert.equal(f.s, 206); assert.equal(f.r.headers['content-type'], 'video/mp4')
  // Forms agrees, and the rest of the application is as it was.
  assert.deepEqual(JSON.parse(one("SELECT answers FROM form_responses WHERE id='r-ada'")!.answers), { name: 'Ada Made-Up', intro: [{ id: one1.file, name: 'ada.mp4', type: 'video/mp4', size: 11 }] }); const L = JSON.parse(one("SELECT answers FROM applicants WHERE id='ada'")!.answers); assert.deepEqual(L.map((y: any) => y.value), ['Ada Made-Up', ['ada.mp4']])
  const two = ok(await send(hr, 'ada', 'ada2.webm', Buffer.from('second video'))); assert.equal((await req(boss, 'GET', '/api/files/' + one1.file)).s, 404); x = await read('ada'); assert.equal(x.answers.intro.length, 1); assert.equal(x.answers.intro[0].id, two.file); assert.equal(x.answers.intro[0].type, 'video/webm')
  const h = ok(await req(boss, 'GET', '/api/r/applicants/ada')).history.map((y: any) => y.kind); assert.ok(h.includes('added the intro video') && h.includes('replaced the intro video'))
  ok(await req(hr, 'DELETE', '/api/applicants/ada/video')); x = await read('ada'); assert.equal(x.answers.intro, undefined); assert.equal(await left(), 'ada'); assert.equal(JSON.parse(one("SELECT answers FROM applicants WHERE id='ada'")!.answers).length, 1); assert.equal((await req(hr, 'DELETE', '/api/applicants/ada/video')).s, 404)
})
test('a video somebody sent themselves can be changed, is kept, and can be put back', async () => {
  assert.equal((await req(boss, 'DELETE', '/api/applicants/ben/video')).s, 409, 'their own is never removed'); let x = await read('ben'); assert.deepEqual([x.answers.intro[0].id, x.film.team, x.film.sent], [sent.id, false, false])
  const v = ok(await req(boss, 'POST', '/api/r/approved_vas', { first_name: 'Ben', last_name: 'Made-Up', applicant_id: 'ben' })).row, at = () => one('SELECT f.sha, f.name FROM approved_vas v JOIN files f ON f.id=v.video_id WHERE v.id=?', v.id)!.name; assert.equal(at(), 'mine.mp4')
  assert.equal((await send(see, 'ben', 'x.mp4', Buffer.from('x'))).s, 403)
  // Shorter than the one they sent: the newest choice of the team counts, not the largest file.
  const n = ok(await send(boss, 'ben', 'new.mp4', Buffer.from('new'))); assert.equal(n.approved, true); x = await read('ben'); assert.deepEqual([x.answers.intro.length, x.answers.intro[0].id, x.film.team, x.film.sent], [1, n.file, true, true]); assert.equal(at(), 'new.mp4', 'their profile has it too'); assert.equal((await req(boss, 'GET', '/api/files/' + sent.id)).s, 200, 'the one they sent is kept')
  // Changed on the profile: the application follows, and the one they sent is still there.
  const up = async (name: string, data: Buffer) => { const U = `/api/approved-vas/${v.id}/upload`, s = ok(await req(boss, 'POST', U, { name, size: data.length })); return ok(await req(boss, 'POST', `${U}/${s.upload}?at=0`, undefined, part(data))) }
  await up('prof.mp4', Buffer.from('from the profile')); assert.equal(at(), 'prof.mp4'); x = await read('ben'); assert.deepEqual([x.answers.intro[0].name, x.film.team, x.film.sent], ['prof.mp4', true, true]); assert.equal((await req(boss, 'GET', '/api/files/' + n.file)).s, 404)
  ok(await send(boss, 'ben', 'again.mp4', Buffer.from('changed again'))); assert.equal(at(), 'again.mp4')
  ok(await req(boss, 'DELETE', '/api/applicants/ben/video')); x = await read('ben'); assert.deepEqual([x.answers.intro[0].id, x.film.team], [sent.id, false], 'back to the one they sent'); assert.equal(at(), 'mine.mp4', 'on the profile too'); assert.equal(JSON.parse(one("SELECT answers FROM form_responses WHERE id='r-ben'")!.answers).intro[0].id, sent.id)
  // A profile whose video was put there by hand before: a change on the application still reaches it.
  run("UPDATE approved_vas SET carried='{}' WHERE id=?", v.id); ok(await send(boss, 'ben', 'last.mp4', Buffer.from('last one'))); assert.equal(at(), 'last.mp4')
  const h = ok(await req(boss, 'GET', '/api/r/applicants/ben')).history.map((y: any) => y.kind); assert.ok(h.includes('replaced the intro video') && h.includes('put back the intro video they sent'))
})
test('it also works for a form without the question and for people with no form', async () => {
  for (const id of ['chi', 'dan']) { let x = await read(id); assert.equal(x.film.asked, false); assert.equal((await read(id, see)).film, undefined); const v = ok(await send(boss, id, id + '.mov', Buffer.from('video of ' + id))); x = await read(id, see); assert.equal(x.answers[x.film.item][0].id, v.file); assert.equal(x.film.extra.id, x.film.item); assert.equal(x.items.length, 1, 'their own answers are not counted differently'); assert.equal(x.answers.name, one('SELECT name FROM applicants WHERE id=?', id)!.name) }
})
test('only people who may change applications can do it', async () => {
  assert.equal((await send(see, 'ada', 'a.mp4', Buffer.from('x'))).s, 403); assert.equal((await req(see, 'DELETE', '/api/applicants/chi/video')).s, 403); assert.ok((await send(out, 'ada', 'a.mp4', Buffer.from('x'))).s >= 403); assert.equal((await read('ada', see)).film.edit, false); assert.equal((await send(boss, 'nobody', 'a.mp4', Buffer.from('x'))).s, 404)
})
test('somebody already in Approved VAs gets it there too, and new ones bring it along', async () => {
  const v = ok(await req(boss, 'POST', '/api/r/approved_vas', { first_name: 'Ada', last_name: 'Made-Up', applicant_id: 'ada' })).row; assert.equal(v.has_video, false); assert.equal(ok(await send(boss, 'ada', 'ada3.mp4', Buffer.from('third video'))).approved, true)
  const r = one('SELECT video_id, has_video FROM approved_vas WHERE id=?', v.id)!; assert.equal(r.has_video, 1); ok(await req(boss, 'DELETE', '/api/applicants/ada/video')); assert.equal(one('SELECT has_video FROM approved_vas WHERE id=?', v.id)!.has_video, 0, 'it goes from their profile too')
  const c = ok(await req(boss, 'POST', '/api/r/approved_vas', { first_name: 'Chi', last_name: 'Made-Up', applicant_id: 'chi' })).row; assert.equal(one('SELECT has_video FROM approved_vas WHERE id=?', c.id)!.has_video, 1)
})
