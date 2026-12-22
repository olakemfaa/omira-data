// Rating applications from 1 to 10 with a reason, finding them by rating, and the statistics. Temporary folder, made-up people.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-rating-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts'), { all, closeDb, insert, json, now, one, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { settle } = await import('../server/jobs.ts'), { today } = await import('../server/time.ts')
const { NOT_RATED, ratingFits, ratingText, wanted } = await import('../shared/rating.ts')
const app = await build(); after(async () => { await settle(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string }
async function req(me: Me, method: string, url: string, body?: any) { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: me.cookie, 'x-csrf': me.csrf, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, payload: body !== undefined ? JSON.stringify(body) : undefined }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const user = (name: string, role: string, grants: any = {}): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", JSON.stringify(grants), id); insert('staff', { id: uuid(), user_id: id, name, status: 'Working', kind: 'Omira staff', created_at: now(), updated_at: now() }); const s: any = openSession(id); return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id } }
const boss = user('Olive Owner', 'owner'), hr = user('Hana Helper', 'hr', { candidates: 3, forms: 3, stats: 1 }), looker = user('Vera Viewer', 'hr', { candidates: 2, forms: 2, stats: 1 }), noHiring = user('Ned Forms', 'manager', { candidates: 0, forms: 3 })
const A = '/api/r/applicants', person = (name: string, o: any = {}) => { const id = uuid(); insert('applicants', { id, name, stage: 'New', position: 'Virtual assistant', country: 'Nigeria', created_at: now(), updated_at: now(), ...o }); return id }, row = (id: string) => one('SELECT * FROM applicants WHERE id=?', id)!, names = async (q: string, me = boss) => ok(await req(me, 'GET', `${A}?sort=name&${q}`)).rows.map((r: any) => r.name).join()
const ada = person('Ada'), ben = person('Ben', { review: 0, review_why: 'Old reason', review_by: 'Old HR', review_on: '2026-10-02' }), chi = person('Chi', { review: 7.5, review_by: 'Old HR', review_on: '2026-10-05', stage: 'Hired', position: 'Bookkeeper' }), dee = person('Dee', { position: 'Bookkeeper' })

test('the words for a filter', () => {
  assert.equal(ratingText('10|9|8'), '8 to 10'); assert.equal(ratingText('3|9|7|NOPE'), '3, 7 or 9'); assert.equal(ratingText('5|4|Not rated'), '4, 5 or not rated'); assert.equal(ratingText('Not rated'), 'not rated'); assert.equal(ratingText('7'), '7'); assert.equal(ratingText(''), '')
  assert.deepEqual(wanted('8|8|11|-1| 3 |x'), ['8', '3']); assert.ok(ratingFits(7.5, '7') && !ratingFits(7.5, '8') && ratingFits(null, NOT_RATED) && !ratingFits(0, NOT_RATED) && ratingFits(0, '0') && ratingFits(null, ''))
})
test('HR rates from 1 to 10 with a reason, and the app writes down who and when', async () => {
  const r = ok(await req(hr, 'PATCH', `${A}/${ada}`, { review: 8, review_why: '  Clear answers and a good voice note.  ' })).row; assert.equal(r.review, 8); assert.equal(r.review_why, 'Clear answers and a good voice note.'); assert.equal(r.review_by, 'Hana Helper'); assert.equal(r.review_on, today())
  for (const bad of [0, 11, -3, 7.5, 'great', 100]) assert.equal((await req(hr, 'PATCH', `${A}/${ada}`, { review: bad })).s, 422, String(bad)); assert.equal(row(ada).review, 8)
  // Nobody can sign a rating with another name.
  ok(await req(hr, 'PATCH', `${A}/${ada}`, { review: 9, review_by: 'Someone Else', review_on: '2020-01-01' })); assert.equal(row(ada).review_by, 'Hana Helper'); ok(await req(boss, 'PATCH', `${A}/${ada}`, { review: 10, review_by: 'Someone Else' })); assert.equal(row(ada).review_by, 'Olive Owner'); assert.equal(row(ada).review_on, today())
  // Changing the reason alone counts as looking again. Saving the same thing does not.
  ok(await req(hr, 'PATCH', `${A}/${ada}`, { review: 10, review_why: 'Clear answers and a good voice note.' })); assert.equal(row(ada).review_by, 'Olive Owner'); ok(await req(hr, 'PATCH', `${A}/${ada}`, { review: 10, review_why: 'Even better on a second look.' })); assert.equal(row(ada).review_by, 'Hana Helper')
  const past = all("SELECT * FROM history WHERE resource='applicants' AND record_id=? AND kind='changed'", ada).map((h) => json<any>(h.changes, {}).review).filter(Boolean); assert.deepEqual(past, [[null, 8], [8, 9], [9, 10]])
})
test('old ratings stay as they are until somebody changes them', async () => {
  ok(await req(hr, 'PATCH', `${A}/${ben}`, { stage: 'Shortlisted', notes: 'Call them' })); ok(await req(hr, 'PATCH', `${A}/${ben}`, { review: 0, city: 'Ikeja' })); assert.equal(row(ben).review, 0); assert.equal(row(ben).review_by, 'Old HR'); assert.equal(row(ben).review_on, '2026-10-02'); assert.equal(row(ben).review_why, 'Old reason'); ok(await req(hr, 'PATCH', `${A}/${ben}`, { stage: 'New' }))
})
test('only people who may change applications can rate, and a rating can be taken off', async () => {
  assert.equal((await req(looker, 'PATCH', `${A}/${dee}`, { review: 5 })).s, 403); assert.ok([403, 404].includes((await req(noHiring, 'PATCH', `${A}/${dee}`, { review: 5 })).s)); assert.equal(row(dee).review, null)
  ok(await req(hr, 'PATCH', `${A}/${dee}`, { review: 3, review_why: 'Too short' })); ok(await req(hr, 'PATCH', `${A}/${dee}`, { review: null, review_why: null })); const d = row(dee); assert.deepEqual([d.review, d.review_why, d.review_by, d.review_on], [null, null, null, null])
})
test('the list can be filtered and sorted by rating', async () => {
  assert.equal(await names('f.review=10|9|8'), 'Ada'); assert.equal(await names('f.review=7'), 'Chi'); assert.equal(await names('f.review=0'), 'Ben'); assert.equal(await names('f.review=4|3|2|1|0'), 'Ben'); assert.equal(await names('f.review=Not rated'), 'Dee'); assert.equal(await names('f.review=10|Not rated'), 'Ada,Dee'); assert.equal(await names('f.review=nonsense'), ''); assert.equal(await names('f.review.gte=7'), 'Ada,Chi'); assert.equal(await names('f.review=(empty)'), 'Dee'); assert.equal(await names('f.review=0|7&f.position.has=Bookkeeper'), 'Chi'); assert.equal(await names('f.review_by.has=Old'), 'Ben,Chi')
  const sorted = ok(await req(looker, 'GET', `${A}?sort=-review`)).rows.map((r: any) => r.name); assert.deepEqual(sorted, ['Ada', 'Chi', 'Ben', 'Dee'])
})
test('statistics for ratings', async () => {
  const s = ok(await req(boss, 'GET', '/api/stats/applicants?period=all')), e = s.extra.ratings; assert.equal(e.rated, 3); assert.equal(e.left, 1); assert.equal(e.avg, 5.8); assert.equal(e.share, 75); assert.deepEqual([e.high, e.mid, e.low], [1, 1, 1]); assert.equal(e.spread.length, 11); assert.deepEqual(e.spread.filter((x: any) => x.n).map((x: any) => x.k), ['0', '7', '10'])
  assert.equal(e.after.find((x: any) => x.k === '5 to 7').hired, 1); assert.equal(e.positions.find((x: any) => x.name === 'Bookkeeper').avg, 7.5); assert.deepEqual(e.by.map((x: any) => [x.name, x.n]), [['Old HR', 2], ['Hana Helper', 1]]); assert.deepEqual(e.months.map((m: any) => m.month), ['2026-10', today().slice(0, 7)])
  const D = Object.fromEntries(s.dims.find((d: any) => d.key === 'review').rows.map((r: any) => [r.k, r.n])); assert.deepEqual(D, { 0: 1, 7: 1, 10: 1, [NOT_RATED]: 1 }); assert.equal(ok(await req(boss, 'GET', '/api/stats/applicants?period=all&f.review=10|9|8')).total, 1)
  assert.equal(ok(await req(boss, 'GET', '/api/stats/applicants?period=all&f.review=Not rated')).extra.ratings.avg, null)
})
test('the answers page of an application form shows, filters and downloads ratings, only for people who may see applications', async () => {
  const f = one("SELECT * FROM forms WHERE slug='apply'")!; for (const id of [ada, ben, dee]) insert('form_responses', { id: uuid(), form_id: f.id, applicant_id: id, answers: '{}', at: now(), updated_at: now() }); insert('form_responses', { id: uuid(), form_id: f.id, answers: '{}', at: now(), updated_at: now() })
  const get = async (me: Me, q = '') => ok(await req(me, 'GET', `/api/forms/${f.id}/responses${q}`)), who = (x: any) => x.rows.map((r: any) => r.person?.name ?? '-').sort().join()
  const x = await get(hr); assert.equal(x.rates, true); assert.equal(x.canRate, true); assert.equal(who(x), '-,Ada,Ben,Dee'); assert.equal(x.rows.find((r: any) => r.person?.name === 'Ada').person.review, 10); assert.equal(who(await get(hr, '?rate=10|9')), 'Ada'); assert.equal(who(await get(hr, '?rate=Not rated')), '-,Dee'); assert.equal((await get(looker)).canRate, false)
  const no = await get(noHiring, '?rate=10'); assert.equal(no.rates, false); assert.equal(no.total, 4); assert.ok(!/review|Even better/.test(JSON.stringify(no.rows)))
  const csv = String((await req(hr, 'GET', `/api/forms/${f.id}/responses.csv?rate=10`)).j); assert.match(csv, /Rating, out of 10/); assert.match(csv, /Even better on a second look/); assert.equal(csv.trim().split('\n').length, 2); assert.doesNotMatch(String((await req(noHiring, 'GET', `/api/forms/${f.id}/responses.csv`)).j), /Rating|Even better/)
  // The person who applied never sees it.
  const pub = JSON.stringify((await req({ cookie: '', csrf: '', id: '' }, 'GET', '/api/f/apply')).j); assert.doesNotMatch(pub, /review|Even better/)
})
