// Everything on an application follows the person by itself: to Approved VAs, shortlists, their interviews, their team record and their client. Temporary folder, made-up people.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { strToU8, zipSync } from 'fflate'

const dir = mkdtempSync(join(tmpdir(), 'omira-follow-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts'), { all, closeDb, insert, now, one, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { settle } = await import('../server/jobs.ts'), { store } = await import('../server/files.ts'), { carryAll, carryFrom } = await import('../server/fromapplication.ts')
const app = await build(); after(async () => { await settle(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string }
async function req(me: Me | null, method: string, url: string, body?: any) { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', ...(me ? { cookie: me.cookie, 'x-csrf': me.csrf } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, payload: body !== undefined ? JSON.stringify(body) : undefined }); let j: any; try { j = r.json() } catch { j = r.rawPayload } return { s: r.statusCode, j, type: String(r.headers['content-type']) } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const user = (name: string, role: string, grants: any = {}): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", JSON.stringify(grants), id); const s: any = openSession(id); return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id } }
const boss = user('Test Owner', 'owner'), nobody = user('Test Nobody', 'viewer', { calls: 1 })
const p = (t: string, o = '') => `<w:p><w:pPr>${o}</w:pPr><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`
export const word = (parts: string) => Buffer.from(zipSync({ 'word/document.xml': strToU8(`<?xml version="1.0"?><w:document><w:body>${parts}</w:body></w:document>`) }))
const CV = word(p('Ada Made Up', '<w:pStyle w:val="Title"/>') + p('Experience', '<w:pStyle w:val="Heading1"/>') + p('Answered phones &amp; booked jobs', '<w:numPr/>') + '<w:p/>' + p('Long line '.repeat(600)) + '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' + p('Second part'))
const Q: any[] = [{ id: 'tg', type: 'text', label: 'Telegram # or handle' }, { id: 'yrs', type: 'text', label: 'How many years of experience do you have?' }, { id: 'why', type: 'long', label: 'Give a brief explanation why you should be selected for this position' }, { id: 'cv', type: 'file', label: 'Attach your CV', kinds: ['document'] }, { id: 'face', type: 'file', label: 'Attach a CLEAR picture of your FULL face', kinds: ['picture'] }]
insert('forms', { id: 'va', slug: 'va', title: 'Made up', kind: 'application', status: 'Open', items: JSON.stringify(Q), settings: '{}', created_at: now(), updated_at: now() })
const SAID: any = { tg: '@made_up', yrs: '4 years', why: 'I answer every call by the second ring. My salary should be $900 a month. Clients trust me with their calendar.' }
const answers = (o: any = {}) => JSON.stringify(Q.filter((i) => i.type !== 'file').map((i) => ({ id: i.id, label: i.label, type: i.type, value: { ...SAID, ...o }[i.id] })))
const attach = (id: string, name: string, data: Buffer | string) => store({ name, data: Buffer.from(data as any) }, { resource: 'applicants', recordId: id })
const person = (id: string, name: string, n: number) => { insert('applicants', { id, name, stage: 'New', applied: 1, form_id: 'va', country: 'Nigeria', state: 'Lagos', gender: 'Female', birthday: '2001-04-05', email: id + '@example.test', whatsapp: '080300011' + n, answers: answers(), created_at: now(), updated_at: now() }); const f = { cv: [attach(id, 'my file.docx', CV)], face: [attach(id, 'me.jpg', id + ' face')] }; insert('form_responses', { id: 'r-' + id, form_id: 'va', applicant_id: id, answers: JSON.stringify({ ...SAID, ...f }), at: now(), updated_at: now() }) }
const va = (applicant: string) => one('SELECT * FROM approved_vas WHERE applicant_id=? AND deleted_at IS NULL', applicant)!, sha = (id: string) => one('SELECT sha FROM files WHERE id=? AND deleted_at IS NULL', id)?.sha

test('their own words introduce them, without the pay, and a Word CV opens as pages', async () => {
  person('ada', 'Ada Made Up', 10); const { id } = ok(await req(boss, 'POST', '/api/applicants/ada/approve')), x = va('ada'); assert.equal(x.intro, 'I answer every call by the second ring. Clients trust me with their calendar.'); assert.equal(x.has_cv, 1)
  const d = ok(await req(boss, 'GET', `/api/approved-vas/${id}`)); assert.equal(d.cv.pages, 3); const pic = await req(boss, 'GET', `/api/approved-vas/${id}/cv/1`); assert.equal(pic.type, 'image/png'); assert.equal((await req(boss, 'GET', `/api/approved-vas/${id}/cv/4`)).s, 404); assert.equal(ok(await req(boss, 'GET', `/api/files/${x.cv_id}/pages`)).pages, 3)
  const bad = store({ name: 'broken.docx', data: Buffer.from('not a word file') }, { resource: 'applicants', recordId: 'ada' }); assert.equal(ok(await req(boss, 'GET', `/api/files/${bad.id}/pages`)).pages, 0)
})
test('later answers come through, and what the team changed or emptied stays', async () => {
  const { id } = va('ada'); ok(await req(boss, 'PATCH', `/api/r/approved_vas/${id}`, { telegram: '@by_the_team', intro: null })); carryAll(); let x = va('ada'); assert.deepEqual([x.telegram, x.intro], ['@by_the_team', null])
  ok(await req(boss, 'PATCH', '/api/r/applicants/ada', { state: 'Oyo', computer: 'HP laptop' })); x = va('ada'); assert.deepEqual([x.state, x.computer], ['Oyo', 'HP laptop'])
  run('UPDATE applicants SET answers=? WHERE id=?', answers({ yrs: '1 year', tg: '@new' }), 'ada'); carryFrom('ada'); x = va('ada'); assert.equal(x.experience, '1 to 2 years'); assert.equal(x.telegram, '@by_the_team')
  const past = all("SELECT who FROM history WHERE resource='approved_vas' AND record_id=?", id); assert.ok(past.some((h) => h.who === 'OMIRA DATA'))
})
test('a video added, changed or taken off the application goes with them', async () => {
  attach('ada', 'intro.mp4', 'one'); carryFrom('ada'); const first = va('ada').video_id; assert.ok(first); run("UPDATE files SET deleted_at=? WHERE resource='applicants' AND name='intro.mp4'", now()); const two = store({ name: 'better.mp4', data: Buffer.from('two') }, { resource: 'applicants', recordId: 'ada', by: boss.id }); carryFrom('ada'); let x = va('ada'); assert.notEqual(x.video_id, first); assert.equal(sha(x.video_id), sha(two.id)); assert.equal(sha(first), undefined)
  ok(await req(boss, 'DELETE', '/api/applicants/ada/video')); x = va('ada'); assert.deepEqual([x.video_id, x.has_video], [null, 0])
  attach('ada', 'last.mp4', 'three'); carryFrom('ada'); ok(await req(boss, 'DELETE', `/api/approved-vas/${x.id}/video`)); carryAll(); assert.equal(va('ada').video_id, null, 'taken off the profile by the team'); attach('ada', 'really last.mp4', 'three, much longer'); carryFrom('ada'); assert.ok(va('ada').video_id)
})
test('somebody added by hand is matched with what they sent', async () => {
  person('bola', 'Bola Made Up', 20); const r = ok(await req(boss, 'POST', '/api/r/approved_vas', { first_name: 'Bola', last_name: 'By Hand', status: 'Ready to assign', whatsapp: '+234 803 000 1120' })).row, x = va('bola'); assert.equal(x.id, r.id); assert.deepEqual([x.last_name, x.telegram, x.has_cv, x.has_photo, x.whatsapp], ['By Hand', '@made_up', 1, 1, '+234 803 000 1120']); assert.equal(one("SELECT stage FROM applicants WHERE id='bola'")!.stage, 'Approved')
  person('chi', 'Chi Made Up', 30); insert('approved_vas', { id: 'old', first_name: 'Chi', last_name: 'Old', name: 'Chi Old', status: 'Ready to assign', country: 'Nigeria', email: 'CHI@example.test', skills: '[]', created_at: now(), updated_at: now() }); const s = ok(await req(boss, 'POST', '/api/shortlists', { contact_name: 'Pat Example', business: 'Demo Cleaning', vas: [{ id: 'old' }] })); assert.deepEqual([s.vas[0].cv, va('chi').id], [true, 'old'])
  ok(await req(boss, 'PATCH', '/api/r/approved_vas/old', { applicant_id: null })); carryAll(); assert.equal(one("SELECT applicant_id FROM approved_vas WHERE id='old'")!.applicant_id, null, 'unlinked by the team')
})
test('the video and CV show at every step, for whoever may open the record', async () => {
  const { id } = va('ada'), made = ok(await req(boss, 'POST', '/api/shortlists', { contact_name: 'Pat Example', business: 'Demo Print', vas: [{ id }] })), t = made.link.split('/').at(-1); const page = ok(await req(null, 'GET', `/api/shortlist/${t}`)).vas[0]; assert.ok(page.video); assert.equal(page.cv.pages, 3); assert.equal((await req(null, 'GET', `/api/shortlist/${t}/cv/0/1`)).type, 'image/png'); assert.equal((await req(null, 'GET', `/api/shortlist/${t}/video/0`)).s, 200); assert.equal((await req(boss, 'GET', `/api/shortlists/${made.id}/video/0`)).s, 200); assert.equal((await req(nobody, 'GET', `/api/shortlists/${made.id}/video/0`)).s, 403)
  const talk = ok(await req(boss, 'POST', '/api/r/interviews', { applicant_id: 'ada', held_at: now(), result: 'Moving forward' })).row; ok(await req(boss, 'POST', `/api/approved-vas/${id}/assign`, { status: 'Active', shortlist_id: made.id })); const staff = one('SELECT staff_id FROM approved_vas WHERE id=?', id)!.staff_id, job = one('SELECT id FROM placements WHERE staff_id=?', staff)!.id
  for (const [kind, x] of [['staff', staff], ['placements', job], ['interviews', talk.id]]) { const u = `/api/their-film/${kind}/${x}`, f = ok(await req(boss, 'GET', u)); assert.ok(f.video, kind); assert.equal(f.cv.pages, 3, kind); assert.equal((await req(boss, 'GET', u + '/video')).s, 200); assert.equal((await req(boss, 'GET', u + '/cv/2')).type, 'image/png'); for (const w of ['', '/video', '/cv/1']) assert.ok([403, 404].includes((await req(nobody, 'GET', u + w)).s), kind) }
  assert.equal((await req(boss, 'GET', '/api/their-film/users/' + boss.id)).s, 404); run('UPDATE approved_vas SET deleted_at=? WHERE id=?', now(), id); assert.ok(ok(await req(boss, 'GET', `/api/their-film/staff/${staff}`)).video, 'their application still has it')
})
