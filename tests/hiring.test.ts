// Hiring now: reading job ads, keeping to robots.txt, the list to call and its numbers. No real website is opened.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-hiring-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'fatal', PUBLIC_URL: 'https://demo.example.test' })
const { build } = await import('../server/main.ts'), { closeDb, count, insert, now, one, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { settle } = await import('../server/jobs.ts')
const { careerLinks, checkSite, hiringStep, jobsOn, net, robots } = await import('../server/hiring.ts')
const app = await build(); after(async () => { await settle(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string }
async function req(me: Me, method: string, url: string, body?: any) { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: me.cookie, 'x-csrf': me.csrf, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, payload: body !== undefined ? JSON.stringify(body) : undefined }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const user = (name: string, role: string, grants: any = {}): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", JSON.stringify(grants), id); const s: any = openSession(id); return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id } }
const boss = user('Olive Owner', 'owner'), tia = user('Tia Setter', 'setter', { hiring_now: 2, leads: 2, followups: 1 }), una = user('Una Nothing', 'setter', { leads: 1 })
const U = 'https://demo.test/careers'

/** A pretend internet. */
const web = new Map<string, { status?: number; text?: string }>(), asked: string[] = []; net.gap = 0; net.get = async (url: string) => { asked.push(url); const x = web.get(url); return { ok: !!x && !x.status, status: x ? x.status ?? 200 : 404, url, text: x?.text ?? '' } }

test('job ads are read from the search-engine form, a list of jobs, or one plain sentence', () => {
  const ld = (o: any) => `<html><script type="application/ld+json">${JSON.stringify(o)}</script></html>`, one1 = (o: any) => jobsOn(ld({ '@type': 'JobPosting', ...o }), U, true, '2026-12-23')
  const a = one1({ title: 'Front Desk Receptionist', datePosted: '2026-12-01', description: '&lt;p&gt;Answer phones&lt;/p&gt;' })[0]!; assert.equal(a.role, 'Receptionist or front desk'); assert.equal(a.posted, '2026-12-01'); assert.equal(a.snippet, 'Answer phones')
  assert.equal(one1({ title: 'Office Manager', datePosted: '2025-01-01' }).length, 0, 'an old ad'); assert.equal(one1({ title: 'Office Manager', validThrough: '2026-12-01' }).length, 0, 'closed'); assert.equal(one1({ title: 'Night Cleaner' }).length, 0, 'not office work')
  const l = jobsOn('<h1>Careers</h1><h3>Office Administrator</h3><p>Full-time. $20 per hour. Apply today.</p><h3>Cleaning Technician</h3><p>Apply today</p><h3>Bookkeeper</h3><p>Part-time position</p>', U, true); assert.deepEqual(l.map((x) => x.title), ['Office Administrator', 'Bookkeeper'])
  assert.equal(jobsOn('<p>We are hiring a receptionist for our Newark office.</p>', U, false)[0]!.title, 'Receptionist')
})
test('things that only look like a job ad are left alone', () => {
  for (const [h, career] of [['<p>Our receptionist Ann will greet you.</p>', false], ['<h2>Office cleaning</h2><p>Apply for a quote. Full-time crews.</p>', true], ['<h1>Careers</h1><p>No current openings.</p><h3>Receptionist</h3><p>Full-time</p>', true], ['<p>Are you hiring a bookkeeper? We help companies looking for a virtual assistant.</p>', false], ['<p>If you are looking for a receptionist, call us.</p>', false], ['<p>Contact our office manager</p><p>experience</p>', true], ['<p>We are hiring cleaners and drivers now.</p>', true], ['<h1>Careers</h1><li>Administrative Support (2)</li><li>Engineering (1)</li><p>Apply now</p>', true]] as [string, boolean][]) assert.deepEqual(jobsOn(h, U, career), [], h)
  assert.deepEqual(careerLinks('<a href="/about">About</a><a href="/join-our-team">Join</a><a href="https://other.test/careers">Careers</a><a href="/x?y=1">Now hiring</a><a href="/careers.pdf">Careers</a>', 'https://demo.test/'), ['https://demo.test/join-our-team', 'https://demo.test/x?y=1'])
})
test('robots.txt is kept to', async () => {
  const r = robots('User-agent: *\nDisallow: /private\nAllow: /private/jobs\nDisallow: /*.php$\nCrawl-delay: 5'); assert.ok(r.may('/')); assert.ok(!r.may('/private/x')); assert.ok(r.may('/private/jobs')); assert.ok(!r.may('/a.php')); assert.ok(r.may('/a.php?x')); assert.equal(r.wait, 5); assert.ok(robots('').may('/x')); assert.ok(!robots('User-agent: Googlebot\nUser-agent: *\nDisallow: /').may('/')); assert.ok(robots('User-agent: Googlebot\nDisallow: /').may('/'))
  web.set('https://closed.test/robots.txt', { text: 'User-agent: *\nDisallow: /' }); assert.equal((await checkSite('https://closed.test')).state, 'Asked not to look'); assert.ok(!asked.includes('https://closed.test/')); web.set('https://down.test/robots.txt', { status: 503 }); assert.equal((await checkSite('down.test')).state, 'Did not open'); assert.ok(!asked.includes('https://down.test/')); web.set('https://no.test/robots.txt', { status: 403 }); assert.equal((await checkSite('no.test')).state, 'Asked not to look')
  web.set('https://part.test/robots.txt', { text: 'User-agent: *\nDisallow: /careers' }); web.set('https://part.test/', { text: '<a href="/careers">Careers</a>' }); assert.equal((await checkSite('part.test')).state, 'Nothing found'); assert.ok(!asked.includes('https://part.test/careers'))
})
const sheet = uuid(), other = uuid(), lead: Record<string, string> = {}
test('it goes through cleaning and print sheets by itself and remembers where it was', async () => {
  for (const [id, name, industry] of [[sheet, 'Commercial Cleaning (NJ)', 'Commercial cleaning'], [other, 'Dentists (NJ)', 'Dental office']]) insert('sheets', { id, name, industry, created_at: now(), updated_at: now() })
  const add = (k: string, website: string, sheet_id = sheet, o: any = {}) => { lead[k] = uuid(); insert('leads', { id: lead[k], business_name: `Demo ${k}`, website, sheet_id, state: 'NJ', town: 'Newark', phone: '(201) 555-01' + String(10 + Object.keys(lead).length), industry: 'Commercial cleaning', stage: 'New lead', created_at: now(), updated_at: now(), ...o }) }
  add('Hiring', 'https://hiring.test'); add('Quiet', 'quiet.test'); add('Dentist', 'dentist.test', other); add('Stop', 'stop.test', sheet, { do_not_call: 1 }); add('Twin', 'http://www.hiring.test/contact')
  for (const s of ['hiring', 'dentist', 'stop']) { web.set(`https://${s}.test/`, { text: '<a href="/careers">Careers</a>' }); web.set(`https://${s}.test/careers`, { text: '<h3>Receptionist</h3><p>Full-time, apply now</p><h3>Dispatcher</h3><p>Part-time, apply now</p>' }) } web.set('https://quiet.test/', { text: '<p>Hello</p>' })
  await hiringStep(4000); assert.equal(count("SELECT COUNT(DISTINCT lead_id) n FROM job_ads"), 1, 'the same website counts once'); assert.equal(count('SELECT COUNT(*) n FROM job_ads'), 2); assert.ok(!asked.some((x) => /dentist|stop\.test/.test(x))); const n = asked.length; await hiringStep(1500); assert.equal(asked.length, n, 'not opened again')
})
test('who sees it, the list, and putting a business on a call list', async () => {
  assert.equal((await req(una, 'GET', '/api/hiring-now')).s, 403); const x = ok(await req(tia, 'GET', '/api/hiring-now')); assert.equal(x.total, 1); assert.equal(x.edit, false); const id = x.rows[0].id; assert.deepEqual(x.rows[0].ads.map((y: any) => y.title).sort(), ['Dispatcher', 'Receptionist']); assert.equal(x.numbers.hiring, 1); assert.equal(x.numbers.ads, 2); assert.equal(ok(await req(tia, 'GET', '/api/hiring-now?role=Bookkeeping+or+billing')).total, 0)
  assert.equal((await req(tia, 'POST', '/api/hiring-now/list', { ids: [id], user_id: boss.id })).s, 403); assert.deepEqual(ok(await req(tia, 'POST', '/api/hiring-now/list', { ids: [id] })), { added: 1, skipped: 0 }); assert.deepEqual(ok(await req(tia, 'POST', '/api/hiring-now/list', { ids: [id] })), { added: 0, skipped: 1 }); const f = one("SELECT * FROM followups WHERE lead_id=?", id)!; assert.equal(f.kind, 'Hiring now'); assert.equal(f.owner_id, tia.id); assert.match(f.reason, /Receptionist/)
  assert.equal(ok(await req(tia, 'GET', `/api/leads/${id}/hiring`)).ads.length, 2); assert.equal((await req(tia, 'PATCH', '/api/hiring-now/rules', { on: false })).s, 403); assert.equal((await req(tia, 'GET', '/api/hiring-now/export.csv')).s, 403); assert.match(String((await req(boss, 'GET', '/api/hiring-now/export.csv')).j), /Receptionist/)
  ok(await req(tia, 'POST', `/api/hiring-now/${id}/mark`, { fit: false })); assert.equal(ok(await req(tia, 'GET', '/api/hiring-now')).total, 0); assert.equal(ok(await req(tia, 'GET', '/api/hiring-now?show=no')).total, 1); ok(await req(tia, 'POST', `/api/hiring-now/${id}/mark`, { fit: true }))
})
test('calls count, an ad that is taken down goes away, and the search can be pointed elsewhere or stopped', async () => {
  const id = one('SELECT lead_id id FROM job_ads LIMIT 1')!.id, t = new Date(Date.now() + 1000).toISOString(); insert('calls', { id: uuid(), lead_id: id, user_id: tia.id, started_at: t, confirmed_at: t, outcome: 'Meeting booked', created_at: t, updated_at: t }); let x = ok(await req(tia, 'GET', '/api/hiring-now')); assert.equal(x.total, 0); assert.equal(x.numbers.called, 1); assert.equal(x.numbers.booked, 1); assert.equal(ok(await req(tia, 'GET', '/api/hiring-now?show=called')).total, 1)
  const old = new Date(Date.now() - 8 * 864e5).toISOString(); run('UPDATE job_ads SET seen_at=?', old); run('UPDATE hiring_checks SET at=?', old); web.set('https://hiring.test/careers', { text: '<h3>Dispatcher</h3><p>Part-time, apply now</p>' }); await hiringStep(3000); assert.deepEqual([one("SELECT state FROM job_ads WHERE title='Receptionist'")!.state, one("SELECT state FROM job_ads WHERE title='Dispatcher'")!.state], ['Gone', 'New'])
  ok(await req(boss, 'PATCH', '/api/hiring-now/rules', { sheets: [other] })); await hiringStep(3000); assert.ok(asked.some((y) => /dentist/.test(y))); ok(await req(boss, 'PATCH', '/api/hiring-now/rules', { on: false })); assert.equal(await hiringStep(500), 0); x = ok(await req(boss, 'GET', '/api/hiring-now')); assert.equal(x.line.on, false); assert.deepEqual(ok(await req(boss, 'GET', '/api/hiring-now/sheets')).filter((s: any) => s.on).map((s: any) => s.name), ['Dentists (NJ)'])
})
