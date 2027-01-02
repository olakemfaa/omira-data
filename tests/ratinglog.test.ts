// Who rated which application and when, and the numbers for each person by day, week and month. Temporary folder, made-up people.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-ratinglog-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts'), { all, closeDb, insert, now, one, run, saveSetting, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { settle } = await import('../server/jobs.ts'), { DateTime, today, zone } = await import('../server/time.ts'), { timeRatings } = await import('../server/ratings.ts')
const app = await build(); after(async () => { await settle(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string }
async function req(me: Me, method: string, url: string, body?: any) { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: me.cookie, 'x-csrf': me.csrf, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, payload: body !== undefined ? JSON.stringify(body) : undefined }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const user = (name: string, role: string, grants: any = {}): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", JSON.stringify(grants), id); insert('staff', { id: uuid(), user_id: id, name, status: 'Working', kind: 'Omira staff', created_at: now(), updated_at: now() }); const s: any = openSession(id); return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id } }
const boss = user('Olive Owner', 'owner'), hana = user('Hana Rater', 'staff', { candidates: 3, stats: 1 }), tobi = user('Tobi Rater', 'staff', { candidates: 3 }), other = user('Sam Setter', 'staff', { calls: 1 })
const person = (name: string, o: any = {}) => { const id = uuid(); insert('applicants', { id, name, stage: 'New', position: 'Virtual assistant', country: 'Nigeria', created_at: DateTime.utc().minus({ days: 60 }).toISO(), updated_at: now(), ...o }); return id }
const A = '/api/r/applicants', rateIt = async (me: Me, id: string, review: number | null, review_why: string | null = null) => ok(await req(me, 'PATCH', `${A}/${id}`, { review, review_why })), row = (id: string) => one('SELECT * FROM applicants WHERE id=?', id)!
/** Moves the newest rating of somebody to another day, at 10 in the morning where the business is. */
const shift = (id: string, day: string) => run("UPDATE history SET at=? WHERE id=(SELECT MAX(id) FROM history WHERE record_id=?)", DateTime.fromISO(day + 'T10:00', { zone: zone() }).toUTC().toISO()!, id)
const ago = (n: number) => DateTime.fromISO(today()).minus({ days: n }).toISODate()!
const ada = person('Ada Made Up'), ben = person('Ben Made Up', { position: 'Driver' }), cleo = person('Cleo Made Up'), dee = person('Dee Made Up'), old = person('Old Made Up', { review: 7.5, review_by: 'Hana Rater', review_on: ago(200) })

test('a rating keeps who gave it and the exact time', async () => {
  const from = now(); await rateIt(hana, ada, 8, 'Clear answers'); const r = row(ada); assert.equal(r.review_by, 'Hana Rater'); assert.equal(r.review_on, today()); assert.ok(r.review_at >= from && r.review_at <= now())
  const list = ok(await req(boss, 'GET', A)).rows.find((x: any) => x.id === ada); assert.equal(list.review_at, r.review_at)
})
test('each person gets their own numbers, and an application counts once however often it is changed', async () => {
  await rateIt(hana, ben, 4); shift(ben, ago(1)); await rateIt(hana, ada, 6); await rateIt(tobi, cleo, 9); await rateIt(tobi, ada, 7)
  const x = ok(await req(boss, 'GET', '/api/ratings?period=all')), P = Object.fromEntries(x.people.map((p: any) => [p.name, p])), H = P['Hana Rater'], T = P['Tobi Rater']
  assert.equal(H.when.today, 1); assert.equal(H.when.yesterday, 1); assert.equal(H.when.all, 3, 'the one from the old sheet counts for her too'); assert.equal(T.when.today, 2); assert.equal(H.changed, 1); assert.equal(T.changed, 1)
  assert.equal(x.when.today, 2, 'Ada was rated by two people and is one application'); assert.equal(x.total.n, 4); assert.equal(x.left, 1); assert.equal(x.untimed, 1); assert.equal(T.avg, 8); assert.equal(T.high, 1); assert.equal(H.reasons, 33.3)
  assert.equal(x.log.total, 6); assert.equal(x.log.rows[0].name, 'Tobi Rater'); assert.deepEqual([x.log.rows[0].from, x.log.rows[0].to, x.log.rows[0].kind], [6, 7, 'changed']); assert.equal(x.spread.find((s: any) => s.k === '7').n, 2)
})
test('by day, by week and by month', async () => {
  const d = ok(await req(boss, 'GET', '/api/ratings?period=7')); assert.equal(d.step, 'day'); assert.equal(d.time.length, 7); assert.equal(d.time.at(-1).k, today()); assert.equal(d.time.at(-1).who[tobi.id], 2); assert.equal(d.time.at(-2).n, 1); assert.equal(d.time[0].n, 0)
  const w = ok(await req(boss, 'GET', '/api/ratings?period=90&by=week')); assert.equal(w.step, 'week'); assert.ok(w.time.every((b: any) => DateTime.fromISO(b.k).weekday === 1)); assert.equal(w.time.reduce((n: number, b: any) => n + b.n, 0) >= 3, true)
  const m = ok(await req(boss, 'GET', '/api/ratings?period=all&by=month')); assert.ok(m.time.every((b: any) => /^\d{4}-\d\d$/.test(b.k))); assert.equal(m.time[0].k, ago(200).slice(0, 7)); assert.ok(m.heat.flat().reduce((a: number, b: number) => a + b, 0) === 5)
  const y = ok(await req(boss, 'GET', '/api/ratings?period=yesterday')); assert.equal(y.total.n, 1); assert.equal(y.people.find((p: any) => p.name === 'Hana Rater').n, 1); assert.equal(y.before, 0)
})
test('one person, one position, and the file', async () => {
  const x = ok(await req(boss, 'GET', `/api/ratings?period=all&who=${hana.id}`)); assert.deepEqual(x.people.map((p: any) => p.name), ['Hana Rater']); assert.ok(x.log.rows.every((r: any) => r.name === 'Hana Rater')); assert.equal(x.choices.who.length, 2)
  assert.equal(ok(await req(boss, 'GET', '/api/ratings?period=all&position=Driver')).total.n, 1)
  const f = await req(boss, 'GET', '/api/ratings/export.csv?period=all'); assert.equal(f.s, 200); assert.match(f.j, /Hana Rater,3/); assert.match(f.j, /Changed the rating,Ada Made Up,Virtual assistant,7,6/)
})
test('every rating of one application, newest first, and taking one off', async () => {
  const L = ok(await req(boss, 'GET', `/api/ratings/of/${ada}`)).rows; assert.deepEqual(L.map((r: any) => [r.name, r.from, r.to]), [['Tobi Rater', 6, 7], ['Hana Rater', 8, 6], ['Hana Rater', null, 8]]); assert.ok(L.every((r: any) => r.at))
  await rateIt(tobi, cleo, null); assert.equal(row(cleo).review_at, null); const x = ok(await req(boss, 'GET', '/api/ratings?period=all')); assert.equal(x.total.removed, 1); assert.equal(x.left, 2); assert.equal(x.people.find((p: any) => p.name === 'Tobi Rater').when.today, 2, 'the work still counts')
})
test('a rating from the old sheet that somebody changes still counts for whoever gave it first', async () => {
  await rateIt(tobi, old, 9); const L = ok(await req(boss, 'GET', `/api/ratings/of/${old}`)).rows; assert.deepEqual(L.map((r: any) => [r.name, r.from, r.to, r.day]), [['Tobi Rater', 7.5, 9, today()], ['Hana Rater', null, 7.5, ago(200)]])
})
test('people from a removed form and deleted applications are not counted', async () => {
  const f = uuid(); insert('forms', { id: f, slug: 'gone-form', title: 'Gone form', deleted_at: now(), created_at: now(), updated_at: now() }); const g = person('Gone Made Up', { form_id: f }); const n = ok(await req(boss, 'GET', '/api/ratings?period=all')).total.n
  await rateIt(hana, g, 5); assert.equal(ok(await req(boss, 'GET', '/api/ratings?period=all')).total.n, n); await rateIt(hana, dee, 5); run('UPDATE applicants SET deleted_at=? WHERE id=?', now(), dee); assert.equal(ok(await req(boss, 'GET', '/api/ratings?period=all')).total.n, n)
})
test('ratings from before the time was kept get it from the history, once', () => {
  run('UPDATE applicants SET review_at=NULL'); saveSetting('ratings_timed', false); assert.ok(timeRatings() >= 2); assert.equal(row(ada).review_at, all("SELECT at FROM history WHERE record_id=? ORDER BY id DESC LIMIT 1", ada)[0]!.at); run('UPDATE applicants SET review_at=NULL'); assert.equal(timeRatings(), 0)
})
test('only people who may see applications can open it', async () => {
  assert.equal((await req(other, 'GET', '/api/ratings')).s, 403); assert.ok([403, 404].includes((await req(other, 'GET', `/api/ratings/of/${ada}`)).s)); assert.equal((await req(other, 'GET', '/api/ratings/export.csv')).s, 403); assert.equal((await req(hana, 'GET', '/api/ratings')).s, 200)
})
