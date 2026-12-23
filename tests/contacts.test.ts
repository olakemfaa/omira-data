// Finding emails and owners for companies hiring remotely. Every website and list here is made up: nothing real is opened.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-contacts-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'fatal', PUBLIC_URL: 'https://demo.example.test' })
const { build } = await import('../server/main.ts'), { closeDb, count, insert, now, one, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { settle } = await import('../server/jobs.ts')
const { bestMail, contactsOf, lists, nextLook, rankTitle, readSite, staff } = await import('../server/contacts.ts'), { net } = await import('../server/hiring.ts')
const app = await build(); after(async () => { await settle(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string }
async function req(me: Me, method: string, url: string, body?: any) { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: me.cookie, 'x-csrf': me.csrf, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, payload: body !== undefined ? JSON.stringify(body) : undefined }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const user = (name: string, role: string, grants: any = {}): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", JSON.stringify(grants), id); const s: any = openSession(id); return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id } }
const boss = user('Olive Owner', 'owner'), una = user('Una Viewer', 'setter', { sheets: 2 })
const sites = new Map<string, string>(), opened: string[] = [], refuse = new Set<string>(), official = new Map<string, string>(); net.gap = 0
net.get = async (url) => { opened.push(url); if (refuse.has(new URL(url).hostname)) return { ok: false, status: 403, url, text: '' }; const t = sites.get(url.replace(/(.)\/$/, '$1')); return { ok: t !== undefined, status: t !== undefined ? 200 : 404, url, text: t ?? '' } }
lists.get = async (url) => { for (const [k, v] of official) if (url.includes(k)) return { status: 200, text: v }; return { status: 404, text: '' } }
const FILL = '<p>' + 'We help families keep good records of what they spend. '.repeat(8) + '</p>'

test('who decides, and which address to write to', () => {
  assert.deepEqual(['Founder & CEO', 'Owner', 'Office Manager', 'HR Manager', 'Marketing Director', 'Vice President of Sales', 'Bookkeeper', 'Relocating your people around the world', 'Former CEO'].map(rankTitle), [0, 0, 1, 1, 2, 2, 9, 9, 9])
  const L = ['compliance@demo.com', 'info@demo.com', 'jobs@demo.com', 'pat.jones@demo.com', 'x@other.com']; assert.equal(bestMail(L, 'demo.com', 'Pat Jones'), 'pat.jones@demo.com'); assert.equal(bestMail(L, 'demo.com', 'Kim Bell'), 'jobs@demo.com'); assert.equal(bestMail(['compliance@demo.com', 'info@demo.com'], 'demo.com', ''), 'info@demo.com'); assert.equal(bestMail(['compliance@demo.com', 'x@other.com'], 'demo.com', ''), '')
})
test('people on a team page, without reviews from other companies or words that are not names', () => {
  const T = '<h3>Pat Jones</h3><p>Founder &amp; CEO</p><h3>Dr. Kim Bell, CPA</h3><p>Office Manager</p><h3>Lee Park</h3><p>Bookkeeper</p><h3>Sam Stone</h3><p>CEO, Another Firm</p><h3>Shipping Options</h3><p>Operations Manager</p><h3>Vitreoretinal Surgeon</h3><p>CEO</p><h3>Olumide Demo</h3><p>President</p><p>see our shipping options</p>'
  assert.deepEqual(staff(T, 'Demo Ledger'), [{ name: 'Pat Jones', title: 'Founder & CEO' }, { name: 'Kim Bell', title: 'Office Manager' }, { name: 'Olumide Demo', title: 'President' }])
})
test('robots.txt is kept to, and a closed website is left alone', async () => {
  sites.set('https://noread.com/robots.txt', 'User-agent: *\nDisallow: /'); sites.set('https://noread.com', FILL); opened.length = 0; assert.equal(await readSite('https://noread.com', 'No Read'), 'closed'); assert.deepEqual(opened, ['https://noread.com/robots.txt'])
  sites.set('https://partly.com/robots.txt', 'User-agent: *\nDisallow: /team'); sites.set('https://partly.com', `${FILL}<a href="/team">Team</a><a href="/contact">Contact</a>`); sites.set('https://partly.com/team', '<h3>Pat Jones</h3><p>Owner</p>'); sites.set('https://partly.com/contact', 'hello@partly.com'); const r: any = await readSite('https://partly.com', 'Partly'); assert.deepEqual([r.mails, r.people], [['hello@partly.com'], []]); assert.ok(!opened.includes('https://partly.com/team'))
  refuse.add('guarded.com'); assert.equal(await readSite('https://guarded.com', 'Guarded'), 'closed')
})
test('a website found from the name, its email, owner, phone and place', async () => {
  sites.set('https://demoledger.com', `<title>Demo Ledger</title><h1>Demo Ledger</h1>${FILL}<a href="/our-team">Our team</a><a href="/contact">Contact</a>`); sites.set('https://demoledger.com/our-team', '<h3>Pat Jones</h3><p>Founder</p><h3>Kim Bell</h3><p>Office Manager</p>'); sites.set('https://demoledger.com/contact', '<p>12 Main St, Albany, NY 12207</p><a href="tel:5184349123">Call</a> pat@demoledger.com info@demoledger.com')
  const f = await contactsOf({ name: 'Demo Ledger LLC' }); assert.deepEqual([f.website, f.state, f.town, f.zip], ['https://demoledger.com', 'NY', 'Albany', '12207']); assert.match(f.phone, /5184349123/); assert.deepEqual([f.mails[0]!.v, f.mails[0]!.sure], ['pat@demoledger.com', true]); assert.deepEqual(f.people.map((p) => p.name), ['Pat Jones', 'Kim Bell']); assert.match(f.mails[0]!.from, /worked out from the name/)
  // The same single word on an unusual address could be anybody, so it is only a maybe.
  sites.set('https://savorix.io', `<title>Savorix</title>Savorix ${FILL} United States hello@savorix.io`); const g = await contactsOf({ name: 'Savorix' }); assert.deepEqual([g.mails[0]!.v, g.mails[0]!.sure, g.phone], ['hello@savorix.io', false, ''])
  // Words that follow CEO are not always somebody.
  sites.set('https://demoguard.com', `<title>Demo Guard</title>Demo Guard ${FILL}<a href="/about">About</a>`); sites.set('https://demoguard.com/about', '<p>Learn about CEO Fraud Ransomware today. CEO Zephyrine Quillfeather, 1 Main St, Albany, NY 12207</p>'); const h = await contactsOf({ name: 'Demo Guard' }); assert.ok(!h.people.some((p) => /Fraud/.test(p.name))); assert.ok(h.people.every((p) => !p.sure), 'a name nobody can confirm is only possible')
  sites.set('https://demobooks.com', `<title>Other</title>${FILL}`); assert.equal((await contactsOf({ name: 'Demo Books' })).website, '', 'a page that does not say the name')
})
test('public lists: a match needs the phone, the website or the state, or it is only a possible one', async () => {
  official.set('npiregistry', JSON.stringify({ results: [{ basic: { organization_name: 'DEMO DENTAL PC', authorized_official_first_name: 'JAMIE', authorized_official_last_name: 'FOX', authorized_official_title_or_position: 'OWNER' }, addresses: [{ address_purpose: 'LOCATION', state: 'NY', city: 'ALBANY', postal_code: '122070000', telephone_number: '518-555-0177' }] }] }))
  const a = await contactsOf({ name: 'Demo Dental', phone: '(518) 555-0177' }); assert.deepEqual([a.people[0]!.name, a.people[0]!.title, a.people[0]!.sure, a.state], ['Jamie Fox', 'Owner', true, 'NY']); const b = await contactsOf({ name: 'Demo Dental' }); assert.equal(b.people[0]!.sure, false); official.clear()
  official.set('certifications.sba.gov', JSON.stringify({ results: [{ legal_business_name: 'Demo Movers Inc', contact_person: 'ROBIN LAKE', email: 'robin@demomovers.com', phone: '2015550111', state: 'New Jersey', city: 'Newark', zipcode: '07102' }] })); const c = await contactsOf({ name: 'Demo Movers', state: 'NJ' }); assert.deepEqual([c.mails[0]!.v, c.mails[0]!.sure, c.people[0]!.name], ['robin@demomovers.com', true, 'Robin Lake']); official.clear()
  official.set('efts.sec.gov', JSON.stringify({ hits: { hits: [{ _id: '0001-22-000003:primary_doc.xml', _source: { display_names: ['Demo Robotics Inc  (CIK 0000123)'], ciks: ['0000000123'], file_date: '2025-01-02' } }] } })); official.set('Archives/edgar/data/123/000122000003/primary_doc.xml', '<primaryIssuer><issuerPhoneNumber>5125550100</issuerPhoneNumber><stateOrCountry>TX</stateOrCountry></primaryIssuer><relatedPersonInfo><firstName>Ash</firstName><lastName>Reed</lastName><relationship>Executive Officer</relationship><relationshipClarification>Chief Executive Officer</relationshipClarification></relatedPersonInfo>'); const d = await contactsOf({ name: 'Demo Robotics', state: 'TX' }); assert.deepEqual([d.people[0]!.name, d.people[0]!.title, d.people[0]!.sure], ['Ash Reed', 'Chief Executive Officer', true]); official.clear()
})
test('on the sheet: found, not found, a maybe, typed in by hand, and nothing written over', async () => {
  (await import('../server/webjobs.ts')).remoteSheet()
  const lead = (id: string, name: string, o: any = {}) => insert('leads', { id, business_name: name, sheet_id: 'hiring-remotely', stage: 'New lead', created_at: now(), updated_at: now(), ...o }); lead('a', 'Demo Ledger'); lead('b', 'Demo Nowhere'); lead('c', 'Savorix'); lead('d', 'Demo Ledger Two', { website: 'https://demoledger.com', email: 'typed@ours.com', dm_name: 'Typed Name' })
  const work = async () => { for (let i = 0; i < 80 && count("SELECT COUNT(*) n FROM contact_looks WHERE state='Looking'"); i++) { await nextLook(); await new Promise((r) => setTimeout(r, 25)) } }
  assert.equal((await req(una, 'POST', '/api/sheets/hiring-remotely/contacts', {})).s, 403); assert.equal(ok(await req(boss, 'POST', '/api/sheets/hiring-remotely/contacts', {})).n, 3, 'only those without an email'); assert.equal(ok(await req(boss, 'GET', '/api/sheets/hiring-remotely')).looks.now, 3); await work()
  const L = (id: string) => one('SELECT * FROM leads WHERE id=?', id)!; assert.deepEqual([L('a').email, L('a').dm_name, L('a').dm_title, L('a').state, L('a').town], ['pat@demoledger.com', 'Pat Jones', 'Founder', 'NY', 'Albany']); assert.match(L('a').dm_others, /Kim Bell, Office Manager/); assert.match(L('a').email_others, /info@demoledger\.com/); assert.equal(L('b').email, null); assert.equal(L('c').email, null)
  let x = ok(await req(boss, 'GET', '/api/sheets/hiring-remotely')).looks; assert.deepEqual([x.email, x.dm, x.missing, x.typed, x.now], [1, 1, 2, 0, 0]); assert.equal(x.rows.b.state, 'Not found'); assert.equal(x.rows.b.maybe, null); assert.equal(x.rows.b.tried[0].got, 'No website found'); assert.equal(x.rows.c.maybe, 'hello@savorix.io')
  // Typed in by a person, like on the other sheets.
  ok(await req(boss, 'PATCH', '/api/r/leads/b', { email: 'boss@nowhere.test' })); assert.equal(L('b').email_from, 'Added by hand'); x = ok(await req(boss, 'GET', '/api/sheets/hiring-remotely')).looks; assert.deepEqual([x.missing, x.typed], [1, 1])
  ok(await req(boss, 'POST', '/api/sheets/hiring-remotely/contacts', { ids: ['d'] })); await work(); assert.deepEqual([L('d').email, L('d').dm_name], ['typed@ours.com', 'Typed Name']); assert.match(L('d').email_others, /pat@demoledger\.com/)
})
test('sending a company to the sheet starts the search by itself', async () => {
  insert('web_jobs', { id: 'w1', guid: 'w1', source: 'Jobicy', company: 'Demo Freight', ckey: 'demofreight', title: 'Dispatcher', role: 'Office or admin', way: 'Remote', url: 'https://jobicy.com/1', state: 'New', found_at: now(), seen_at: now() }); const r = ok(await req(boss, 'POST', '/api/hiring-web/add', { keys: ['demofreight'] })); assert.deepEqual([r.added, r.looking], [1, 1]); assert.equal(one('SELECT state FROM contact_looks WHERE id=?', r.ids[0])!.state, 'Looking')
  run('DELETE FROM contact_looks')
})
