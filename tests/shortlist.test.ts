// VA shortlists: the private page, what is never on it, opens, picks and sending. Temporary folder, made-up people.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-shortlist-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'fatal', PUBLIC_URL: 'https://demo.example.test' })
const { build } = await import('../server/main.ts'), { all, closeDb, count, insert, now, one, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { settle } = await import('../server/jobs.ts')
const app = await build(); after(async () => { await settle(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string }
async function req(me: Me | null, method: string, url: string, body?: any, o: any = {}) { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', ...(me ? { cookie: me.cookie, 'x-csrf': me.csrf } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...o.headers }, payload: o.raw ?? (body !== undefined ? JSON.stringify(body) : undefined) }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j, r } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const user = (name: string, role: string, grants: any = {}): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", JSON.stringify(grants), id); const s: any = openSession(id); return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id } }
const form = (name: string, data: Buffer) => { const b = 'xxBOUNDxx'; return { raw: Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`), data, Buffer.from(`\r\n--${b}--\r\n`)]), headers: { 'content-type': `multipart/form-data; boundary=${b}` } } }
/** A real two-page PDF, written by hand. */
const pdf = (pages: string[]) => { const o = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']; for (const [i, t] of pages.entries()) { const c = `BT /F1 24 Tf 60 700 Td (${t}) Tj ET`; o.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`, `<< /Length ${c.length} >>\nstream\n${c}\nendstream`) } let s = '%PDF-1.4\n'; const at: number[] = []; o.forEach((x, i) => { at.push(s.length); s += `${i + 1} 0 obj\n${x}\nendobj\n` }); const x = s.length; return Buffer.from(s + `xref\n0 ${o.length + 1}\n0000000000 65535 f \n${at.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${o.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`) }
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9])
const boss = user('Olive Owner', 'owner'), sam = user('Sam Seller', 'setter', { shortlists: 3, leads: 2, followups: 1 }), tia = user('Tia Setter', 'setter', { leads: 2 })
const secret = { phone: '08031234567', whatsapp: '08031234568', email: 'ada.private@example.test', address: '12 Hidden Close', pay_wanted: 250000, emergency_name: 'Mama Hidden', emergency_phone: '08039998888', notes: 'Our hidden note', linkedin: 'https://linkedin.example.test/ada', interview_score: 41 }
const add = async (o: any) => ok(await req(boss, 'POST', '/api/r/approved_vas', o)).row
let ada: any, ben: any, list: any, token = ''

test('the CV: a PDF or picture, shown as pictures, replaced and removed', async () => {
  ada = await add({ first_name: 'Ada', last_name: 'Okafor', birthday: '2000-02-02', gender: 'Female', city: 'Ikeja', state: 'Lagos', skills: ['Cold calling', 'Live chat'], english: 'Excellent', experience: '3 to 5 years', work_history: 'Answered phones for two years. Call me on 0803 123 4567 or write ada.private@example.test', intro: 'Ada is calm on the phone.', ...secret }); ben = await add({ first_name: 'Ben', last_name: 'Eze', phone: '08030000001', skills: ['Bookkeeping'] })
  const U = `/api/approved-vas/${ada.id}`; assert.equal((await req(boss, 'POST', U + '/cv', undefined, form('cv.docx', Buffer.from('x')))).s, 415); assert.equal((await req(boss, 'POST', U + '/cv', undefined, form('cv.pdf', Buffer.from('not one')))).s, 415); assert.equal((await req(boss, 'POST', U + '/cv', undefined, form('cv.pdf', Buffer.from('%PDF-1.4 broken')))).s, 422); assert.equal((await req(tia, 'POST', U + '/cv', undefined, form('cv.pdf', pdf(['x'])))).s, 404)
  ok(await req(boss, 'POST', U + '/cv', undefined, form('Ada CV.pdf', pdf(['Ada Okafor', 'Second page'])))); const x = ok(await req(boss, 'GET', U)); assert.equal(x.cv.pages, 2); assert.equal(x.cv.name, 'Ada CV.pdf'); const r = ok(await req(boss, 'GET', `/api/r/approved_vas/${ada.id}`)); assert.equal(r.row.has_cv, true); assert.equal(r.files.length, 0, 'not listed again under Files')
  const p = await req(boss, 'GET', U + '/cv/2'); assert.equal(p.s, 200); assert.equal(p.r.headers['content-type'], 'image/png'); assert.ok(p.r.rawPayload.length > 2000); assert.equal((await req(boss, 'GET', U + '/cv/3')).s, 404); assert.equal((await req(tia, 'GET', U + '/cv/1')).s, 403)
  ok(await req(boss, 'POST', `/api/approved-vas/${ben.id}/cv`, undefined, form('ben.jpg', JPG))); ok(await req(boss, 'DELETE', `/api/approved-vas/${ben.id}/cv`)); assert.equal(one('SELECT cv_id, has_cv FROM approved_vas WHERE id=?', ben.id)!.cv_id, null)
  ok(await req(boss, 'POST', `/api/r/approved_vas/${ben.id}/files`, undefined, form('ben resume.pdf', pdf(['Ben'])))); const f = ok(await req(boss, 'GET', `/api/approved-vas/${ben.id}`)).papers[0]; assert.equal(f.name, 'ben resume.pdf'); ok(await req(boss, 'POST', `/api/approved-vas/${ben.id}/cv/use`, { file: f.id })); assert.equal(ok(await req(boss, 'GET', `/api/approved-vas/${ben.id}`)).cv.pages, 1)
  ok(await req(boss, 'POST', U + '/photo', undefined, form('ada.jpg', JPG)))
})
test('making one, and who may', async () => {
  const lead = uuid(); insert('leads', { id: lead, business_name: 'Demo Cleaning', dm_name: 'Pat Jones', state: 'NY', phone: '(212) 555-0101', stage: 'New', created_at: now(), updated_at: now() }); const body = { contact_name: 'Pat Jones', business: 'Demo Cleaning', email: 'pat@demo.test', phone: '(212) 555-0101', lead_id: lead, message: 'You said the phones ring all day.', days: 14, vas: [{ id: ada.id, note: 'She did this for a cleaner.' }, { id: ben.id, note: '' }] }
  assert.equal((await req(tia, 'POST', '/api/shortlists', body)).s, 403); assert.equal((await req(tia, 'GET', '/api/shortlists')).s, 403); assert.equal((await req(sam, 'POST', '/api/shortlists', { ...body, vas: [] })).s, 422); assert.equal((await req(sam, 'POST', '/api/shortlists', { ...body, vas: [body.vas[0], body.vas[0]] })).s, 422); assert.equal((await req(sam, 'POST', '/api/shortlists', { ...body, vas: [{ id: 'nobody' }] })).s, 422)
  list = ok(await req(sam, 'POST', '/api/shortlists', body)); assert.match(list.link, /^https:\/\/demo\.example\.test\/shortlist\/[\w-]{40,}$/); token = list.link.split('/').pop(); assert.equal(list.state, 'Not opened yet'); assert.equal(ok(await req(sam, 'GET', '/api/shortlists/vas')).length, 2)
})
test('the page shows the full profile and nothing private', async () => {
  const x = ok(await req(null, 'GET', `/api/shortlist/${token}`)), t = JSON.stringify(x); assert.equal(x.vas.length, 2); assert.equal(x.vas[0].name, 'Ada Okafor'); assert.deepEqual(x.vas[0].skills, ['Cold calling', 'Live chat']); assert.equal(x.vas[0].cv.pages, 2); assert.equal(x.vas[0].note, 'She did this for a cleaner.'); assert.match(x.vas[0].work_history, /Answered phones for two years/)
  for (const v of [...Object.values(secret), '0803 123 4567', ada.id, ben.id, 'Female', '2000-02-02']) assert.ok(typeof v === 'number' ? !new RegExp(`(?<![\\w.-])${v}(?![\\w.-])`).test(t.replace(/"\d{4}-\d\d-\d\d[^"]*"/g, '""')) : !t.includes(String(v)), `"${v}" must not be on the page`); assert.equal(x.vas[0].age, undefined); assert.ok(!/interview_score|rating|pay_wanted|emergency/.test(t))
  assert.equal((await req(null, 'GET', `/api/shortlist/${token}/photo/0`)).s, 200); assert.equal((await req(null, 'GET', `/api/shortlist/${token}/photo/1`)).s, 404); assert.equal((await req(null, 'GET', `/api/shortlist/${token}/cv/0/2`)).r.headers['content-type'], 'image/png'); assert.equal((await req(null, 'GET', `/api/shortlist/${token}/cv/0/9`)).s, 404); assert.equal((await req(null, 'GET', `/api/shortlist/${token}/cv/7/1`)).s, 404); assert.equal((await req(null, 'GET', '/api/shortlist/wrong')).s, 404)
  ok(await req(sam, 'PATCH', `/api/shortlists/${list.id}`, { contact_name: 'Pat Jones', business: 'Demo Cleaning', lead_id: list.lead_id, email: 'pat@demo.test', age: true, vas: list.vas.map((v: any) => ({ id: v.id, note: v.note })) })); assert.equal(ok(await req(null, 'GET', `/api/shortlist/${token}`)).vas[0].gender, 'Female')
})
test('opened, looked at, and chosen', async () => {
  assert.equal(ok(await req(sam, 'POST', `/api/shortlist/${token}/open`, {})).id, null, 'our own visit does not count'); assert.equal(ok(await req(sam, 'GET', `/api/shortlists/${list.id}`)).opens, 0)
  const v = ok(await req(null, 'POST', `/api/shortlist/${token}/open`, {})).id; assert.ok(v); ok(await req(null, 'POST', `/api/shortlist/${token}/seen`, { id: v, seconds: 95, saw: ['cv:0', 'video:1'] })); ok(await req(null, 'POST', `/api/shortlist/${token}/seen`, { id: v, seconds: 40, saw: ['cv:0'] }))
  const x = ok(await req(sam, 'GET', `/api/shortlists/${list.id}`)); assert.equal(x.state, 'Opened'); assert.equal(x.visits[0].seconds, 95); assert.deepEqual(x.visits[0].saw, ['Ada Okafor: CV', 'Ben Eze: intro video']); assert.ok(one("SELECT 1 x FROM notifications WHERE user_id=? AND title LIKE 'Pat Jones opened%'", sam.id))
  assert.equal((await req(null, 'POST', `/api/shortlist/${token}/pick`, { picks: [] })).s, 422); assert.equal((await req(sam, 'POST', `/api/shortlist/${token}/pick`, { picks: [0] })).s, 409); assert.deepEqual(ok(await req(null, 'POST', `/api/shortlist/${token}/pick`, { picks: [0], note: 'Tuesday works' })).names, ['Ada Okafor'])
  const y = ok(await req(sam, 'GET', `/api/shortlists/${list.id}`)); assert.deepEqual(y.picked, ['Ada Okafor']); assert.equal(y.picked_note, 'Tuesday works'); const f = one("SELECT * FROM followups WHERE lead_id=? AND kind='Next step'", list.lead_id)!; assert.match(f.reason, /Ada Okafor/); assert.equal(f.owner_id, sam.id); ok(await req(null, 'POST', `/api/shortlist/${token}/pick`, { picks: [1] })); assert.equal(count("SELECT COUNT(*) n FROM followups WHERE lead_id=?", list.lead_id), 1, 'one follow-up only')
})
test('a prospect books selected assistants together and the slot closes',async()=>{
 const base='/api/shortlist/'+token,day=new Date(Date.now()+86400000*2).toISOString().slice(0,10)
 const slots=ok(await req(null,'GET',base+'/slots?day='+day))
 assert.equal(slots.length,24)
 const b={picks:[0,1],slot:slots[0].at,note:'Test interview'}
 const booked=ok(await req(null,'POST',base+'/pick',b))
 assert.equal(booked.names.length,2);assert.match(booked.meeting,/8:00 AM/)
 assert.equal((await req(null,'POST',base+'/pick',b)).s,409)
 assert.equal(ok(await req(null,'GET',base+'/slots?day='+day)).length,23)
 assert.equal(count('SELECT count(*) n FROM company_events WHERE shortlist=?',list.id),1)
})
test('sending, and the numbers', async () => {
  const x = ok(await req(sam, 'GET', `/api/shortlists/${list.id}`)); assert.match(x.message_ready.subject, /^Two virtual assistants we picked for Demo Cleaning$/); assert.match(x.message_ready.text, /^Hi Pat,/); assert.ok(x.message_ready.text.includes(list.link)); assert.match(x.message_ready.text, /and CV/); assert.doesNotMatch(x.message_ready.text, /video/); assert.doesNotMatch(x.message_ready.text, /\{\w+\}/)
  ok(await req(sam, 'POST', `/api/shortlists/${list.id}/send`, { email: true, to: 'pat@demo.test', subject: 'Hi', text: list.link, by_text: true, sms_to: '2125550101', sms: list.link })); assert.equal(all("SELECT 1 FROM outbox WHERE shortlist_id=? AND state='opened'", list.id).length, 2)
  const n = ok(await req(sam, 'GET', '/api/shortlists?period=30')).numbers; assert.equal(n.made, 1); assert.equal(n.opened, 1); assert.equal(n.picked, 1); assert.equal(n.seconds, 95); assert.equal(n.sent.length, 2)
})
test('turned off, closed by date, somebody no longer available, and deleted', async () => {
  run("UPDATE approved_vas SET status='No longer available' WHERE id=?", ben.id); const one1 = ok(await req(null, 'GET', `/api/shortlist/${token}`)); assert.deepEqual(one1.vas.map((v: any) => v.n), [0]); assert.equal((await req(null, 'GET', `/api/shortlist/${token}/cv/1/1`)).s, 404)
  ok(await req(sam, 'POST', `/api/shortlists/${list.id}/off`, { off: true })); assert.equal((await req(null, 'GET', `/api/shortlist/${token}`)).s, 410); assert.equal((await req(null, 'GET', `/api/shortlist/${token}/photo/0`)).s, 410); assert.equal((await req(sam, 'POST', `/api/shortlists/${list.id}/send`, { email: true, to: 'pat@demo.test', by_text: false })).s, 409); ok(await req(sam, 'POST', `/api/shortlists/${list.id}/off`, { off: false }))
  run("UPDATE shortlists SET expires_at='2020-01-01' WHERE id=?", list.id); assert.equal((await req(null, 'GET', `/api/shortlist/${token}`)).s, 410); ok(await req(sam, 'POST', `/api/shortlists/${list.id}/off`, { off: false })); assert.equal((await req(null, 'GET', `/api/shortlist/${token}`)).s, 200)
  ok(await req(sam, 'DELETE', `/api/shortlists/${list.id}`)); assert.equal((await req(null, 'GET', `/api/shortlist/${token}`)).s, 404)
})
