// Industry research: what the directories hold, how the estimate learns from our own sheets, and who may see it.
// Temporary folder and made-up businesses only.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-research-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'fatal' })
const { build } = await import('../server/main.ts'), { all, closeDb, insert, now, one, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts')
const { industryOf } = await import('../server/industries.ts'), { learn, researchBeat, scrapeAs } = await import('../server/research.ts'), { KINDS, typeOf } = await import('../server/kinds.ts'), { scraperFor, searchSheet } = await import('../server/labels.ts')
const app = await build(); after(async () => { await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string }
const user = (name: string, role: string, grants?: any): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET avatar='made-up' WHERE id=?", id); if (grants) run('UPDATE users SET grants=? WHERE id=?', JSON.stringify(grants), id); const s = openSession(id) as any; return { id, cookie: `omira_session=${s.token}`, csrf: one('SELECT csrf FROM sessions WHERE user_id=?', id)!.csrf as string } }
const req = async (me: Me, method: string, url: string, body?: any) => { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: me.cookie, 'x-csrf': me.csrf, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, payload: body === undefined ? undefined : JSON.stringify(body) }); return { s: r.statusCode, t: r.body, j: /json/.test(String(r.headers['content-type'])) ? JSON.parse(r.body) : null } }
const boss = user('Olive Owner', 'owner'), see = user('Sam Looker', 'member', { research: 2 }), none = user('Nora None', 'setter', { finder: 3, sheets: 3 })

const box = join(dir, 'finder'); mkdirSync(box, { recursive: true })
const { DuckDBInstance } = await import('@duckdb/node-api'), duck = await DuckDBInstance.create(':memory:'), c = await duck.connect(), F = (n: string) => join(box, n).replaceAll('\\', '/')
type M = [name: string, cat: string | null, phone: string | null, email: string | null, site: string | null, zip: string, brand?: string]; type S = [name: string, cat: string, tel: string | null, email: string | null, site: string | null, zip: string]
const v = (x: string | null | undefined) => (x ? `'${x.replaceAll("'", "''")}'` : 'NULL'), L = (x: string | null) => (x ? `[${v(x)}]` : 'NULL::VARCHAR[]')
async function files(st: string, m: M[], s: S[]) {
  await c.run(`COPY (SELECT * FROM (VALUES ${m.map((r) => `(${v(r[0])},${v(r[1])},NULL::VARCHAR[],0.9,'open',${L(r[4])},${L(r[2])},${L(r[3])},NULL::VARCHAR[],${v(r[6])}::VARCHAR,'1 Main St','Town',${v(r[5])},-74.1,40.7)`).join(',')}) t(name,cat,alt,sure,open,websites,phones,emails,socials,brand,address,town,zip,lon,lat)) TO '${F(`map_${st}.parquet`)}' (FORMAT parquet)`)
  await c.run(`COPY (SELECT * FROM (VALUES ${s.map((r) => `(${v(r[0])},[${v(r[1])}],${v(r[2])}::VARCHAR,${v(r[4])}::VARCHAR,${v(r[3])}::VARCHAR,NULL::VARCHAR,NULL::VARCHAR,'1 Main St','Town',${v(r[5])},-74.1,40.7,'2026-01-01')`).join(',')}) t(name,cats,tel,website,email,fb,ig,address,town,zip,lon,lat,seen)) TO '${F(`fsq_${st}.parquet`)}' (FORMAT parquet)`)
}
const jewel: M[] = Array.from({ length: 8 }, (_, i) => [`Gem ${i} Jewelers`, 'jewelry_store', `+1201555${1000 + i}`, i < 5 ? `gem${i}@shop${i}.test` : null, `gem${i}.test`, '0710' + (i % 3)])
await files('NJ', [...jewel, ['Oak Plumbing', 'plumbing', '+12015552001', 'oak@oak.test', 'oak.test', '07102'], ['Pine Plumbing', 'plumbing', '+12015552002', null, 'https://facebook.com/pine', '07102'],
  ['Big Chain Plumbing', 'plumbing', '+12015552003', 'big@chain.test', 'chain.test', '07102', 'Big Chain'], ['First Church', 'christian_place_of_worship', '+12015552004', 'a@church.test', null, '07102'], ['Town Hall', 'town_hall', '+12015552005', 'hall@gov.test', null, '07102'], ['Kiln Pottery Classes', null, '+12015552006', 'kiln@kiln.test', null, '07102'],
  ...Array.from({ length: 12 }, (_, i): M => ['Everywhere Jewelry', 'jewelry_store', `+1201555${3000 + i}`, `e${i}@every.test`, 'every.test', String(7200 + i).padStart(5, '0')])],
  [['OAK PLUMBING', 'Business and Professional Services > Home Improvement Service > Plumber', '(201) 555-2001', 'oak@oak.test', 'oak.test', '07102'], ['Elm Pipes', 'Business and Professional Services > Home Improvement Service > Plumber', '(201) 555-2010', 'elm@elm.test', 'elm.test', '07103'], ['Star Gems', 'Retail > Jewelry Store', '(201) 555-4000', 'star@star.test', null, '07104'], ['City Park', 'Landmarks and Outdoors > Park', null, 'park@city.test', null, '07104']])
await files('CT', jewel.slice(0, 6).map((r, i): M => [r[0], r[1], `+1203555${1000 + i}`, `ct${r[3] ?? 'x' + i + '@y.test'}`, r[4], '06101']), [['Elm Pipes CT', 'Business and Professional Services > Home Improvement Service > Plumber', '(203) 555-2010', null, 'elmct.test', '06101']])
c.closeSync(); duck.closeSync()
const counted = async () => { for (let i = 0; i < 1200; i++) { if (!one('SELECT 1 x FROM research_runs WHERE finished_at IS NULL') && one('SELECT 1 x FROM research_runs')) return; await new Promise((y) => setTimeout(y, 50)) } throw Error('The count did not finish') }

test('categories become industries, joined across the two directories, without places nobody would call', () => {
  assert.equal(industryOf('jewelry_store')!.key, industryOf('Jewelry Store')!.key); assert.equal(industryOf('coffee_shop')!.key, industryOf('Café')!.key); assert.equal(industryOf('jewelry_store')!.label, 'Jewelry stores')
  for (const x of ['town_hall', 'Church', 'Park', 'fire_station', 'Office', 'professional_service', 'elementary_school', 'ATM', 'bank', 'Non-Profit Organization', 'Structure', 'Residential Building']) assert.equal(industryOf(x), null, x)
  for (const x of ['amusement_park', 'RV Park', 'Garden Center', 'private_school', 'antique_store', 'Dance Studio', 'brewery', 'Art Gallery']) assert.ok(industryOf(x), x)
})
test('counting: a business in both directories counts once, and chains and public places are left out', async () => {
  assert.equal((await req(boss, 'POST', '/api/research/count')).s, 200); assert.equal((await req(boss, 'POST', '/api/research/count')).s, 409); await counted()
  const r = (await req(boss, 'GET', '/api/research?state=NJ')).j, get = (k: string) => r.rows.find((x: any) => x.key === k), one1 = (await req(boss, 'GET', '/api/research/one?key=plumbing')).j, nj = one1.by.find((x: any) => x.state === 'NJ')
  assert.deepEqual([nj.n, nj.emails, nj.sites], [3, 2, 2], 'Oak, Pine and Elm; no Big Chain; a Facebook page is not a website'); const j = get('cat:jewelry_stores'); assert.deepEqual([j.n, j.emails], [9, 6], 'eight shops and Star Gems, without the name that is in 12 ZIP codes')
  assert.equal(r.states, 2); assert.equal(r.running, null); assert.equal(r.missing.length, 49); const us = (await req(boss, 'GET', '/api/research')).j.rows.find((x: any) => x.key === 'cat:jewelry_stores'); assert.equal(us.n, 15); assert.equal(us.states, 2)
  assert.equal(all("SELECT 1 x FROM research WHERE label LIKE '%hall%' OR label LIKE '%park%'").length, 0)
})
test('an industry in somebody’s own words is counted in every state, and stays after the next full count', async () => {
  const a = (await req(boss, 'POST', '/api/research/look', { text: 'pottery classes' })).j; assert.equal(a.ready, false); assert.match(a.key, /^own:/); await counted()
  const b = (await req(boss, 'POST', '/api/research/look', { text: 'pottery classes' })).j; assert.equal(b.ready, true); assert.equal((await req(boss, 'GET', `/api/research/one?key=${encodeURIComponent(a.key)}`)).j.emails, 1)
  assert.equal((await req(boss, 'POST', '/api/research/look', { text: 'plumbers' })).j.key, 'plumbing'); await req(boss, 'POST', '/api/research/count'); await counted(); assert.ok(one('SELECT 1 x FROM research WHERE kind=? AND n=1', a.key))
})
test('a count that was cut off goes on where it stopped', async () => {
  run("INSERT INTO research_runs (id,at,total,left_states,failed) VALUES ('cut',?,2,'[\"CT\"]','[]')", now()); run("DELETE FROM research WHERE state='CT'"); researchBeat(); await counted(); assert.ok(one("SELECT 1 x FROM research WHERE state='CT'")); assert.ok(one("SELECT finished_at x FROM research_runs WHERE id='cut'")!.x)
})
test('the estimate learns from our sheets, and a scraped state shows what it really brought', async () => {
  const have = new Map([['gym', new Map([['NJ', { n: 500, emails: 800, dms: 100 }]])], ['dental', new Map([['NJ', { n: 500, emails: 1000, dms: 500 }]])], ['plumbing', new Map([['NJ', { n: 500, emails: 600, dms: 200 }]])], ['roofing', new Map([['NJ', { n: 500, emails: 700, dms: 150 }]])]]), rows = [...have.keys()].map((kind) => ({ kind, state: 'NJ', label: kind, n: 1500, phones: 1400, sites: 1000, emails: 1000, at: now() }))
  const T = learn(rows, have); assert.equal(T.from, 4); assert.ok(Math.abs(T.set(false).emails.mid - 0.75) < 1e-9); assert.ok(Math.abs(T.set(false).dms.mid - 0.15) < 1e-9, 'a medical type says nothing about the others'); assert.ok(T.off.emails! > 0)
  const one1 = T.own('plumbing').dms.mid; assert.ok(one1 > 0.15 && one1 < 0.2, 'its own state pulls the estimate towards what it brought'); assert.deepEqual(T.own('bakery'), T.set(false))
  const few = learn(rows, new Map([...have, ['gym', new Map([['NJ', { n: 40, emails: 1, dms: 1 }]])]])); assert.equal(few.from, 3, '40 of 1,500 businesses is not a scraped state')
  assert.equal(learn([], new Map()).off.emails, null); assert.ok(KINDS.some((k) => k.key === 'dental' && k.health?.length))
  const st = { created_at: now(), updated_at: now() }; insert('sheets', { id: 's1', name: 'Plumber (NJ)', state: 'NJ', ...st }); for (let i = 0; i < 25; i++) insert('leads', { id: 'l' + i, business_name: 'Shop ' + i, phone_norm: String(2015557000 + i), state: 'NJ', zip_code: '07102', email: i < 20 ? `s${i}@b.test` : null, dm_name: i < 7 ? 'Pat Doe' : null, sheet_id: 's1', row_no: i, stage: 'New lead', attempts: 0, ...st })
  const p = (await req(boss, 'GET', '/api/research')).j.rows.find((x: any) => x.key === 'plumbing') ?? (await req(boss, 'GET', '/api/research/one?key=plumbing')).j; assert.equal(p.done, 1); assert.deepEqual(p.have, { n: 25, emails: 20, dms: 7 }); assert.ok(p.likely[1] >= 20)
})
test('the page has its own permission', async () => {
  assert.equal((await req(none, 'GET', '/api/research')).s, 403); assert.equal((await req(none, 'GET', '/api/research/export.csv')).s, 403); assert.equal((await req(see, 'GET', '/api/research')).s, 200); assert.equal((await req(see, 'POST', '/api/research/count')).s, 403); assert.equal((await req(see, 'POST', '/api/research/look', { text: 'potters' })).s, 403)
  const f = await req(see, 'GET', '/api/research/export.csv'); assert.equal(f.s, 200); assert.match(f.t, /Jewelry stores/); assert.equal((await req(see, 'GET', '/api/research?state=ZZ')).s, 422); assert.equal((await req(see, 'GET', '/api/research/one?key=nothing')).s, 404)
})

test('an industry that joins several categories is searched by all of them, and its sheet is known again', () => {
  for (const l of ['Furniture and home stores', 'Bars and nightclubs', 'Fast food, breakfast and food trucks', 'Farms and ranches', 'Investment and financial planners', 'Coffee shops and cafes']) {
    const k = scrapeAs('cat:x', l)!; assert.equal(k.label, l); assert.equal(typeOf(`own:${l}`)?.cat, k.cat); assert.ok(k.cat)
    assert.deepEqual(scraperFor({ name: searchSheet([{ key: `own:${l}`, label: l }], ['NJ']), state: 'NJ' }), { kind: `own:${l}`, state: 'NJ' })
  }
  const is = (l: string, c: string) => new RegExp(scrapeAs('cat:x', l)!.cat!, 'i').test(c), named = (l: string, n: string) => new RegExp(`(?<![a-z0-9])(?:${scrapeAs('cat:x', l)!.name})(?![a-z0-9])`, 'i').test(n)
  for (const c of ['donut shop', 'food truck', 'Diner', 'Burger Joint']) assert.ok(is('Fast food, breakfast and food trucks', c), c); assert.ok(is('Bars and nightclubs', 'Sports Bar')); assert.ok(!is('Bars and nightclubs', 'nail bar'))
  assert.ok(named('Coffee shops and cafes', 'Blue Door Cafe')); assert.ok(!named('Farms and ranches', 'Dan Smith State Farm')); assert.ok(!named('Bars and nightclubs', 'The Lash Bar')); assert.ok(!named('Investment and financial planners', 'Elm Investment Holdings'))
  for (const k of KINDS) assert.equal(scraperFor({ name: searchSheet([k], ['NJ']), state: 'NJ' })?.kind, k.key)
})
test('the scrape box knows what to look for, lists every state, and needs the lead scraper', async () => {
  assert.equal(scrapeAs('gym', 'Gyms and fitness studios')?.key, 'gym'); assert.equal(scrapeAs('own:potters', 'potters')?.label, 'Potters')
  assert.equal((await req(see, 'GET', '/api/research/plan?key=gym')).s, 403)
  insert('finds', { id: uuid(), title: 'Gyms, Ohio', kinds: '["gym"]', states: '["OH"]', miles: 12, big: 0, need: '[]', state: 'Searching', sources: '{}', created_at: '2099-01-01T00:00:00.000Z' })
  const p = (await req(boss, 'GET', '/api/research/plan?key=gym')).j; assert.equal(p.kind, 'gym'); assert.equal(p.states.length, 51); assert.ok(p.pace >= 1); assert.deepEqual(p.states.filter((s: any) => s.going).map((s: any) => s.state), ['OH'])
  assert.equal((await req(boss, 'GET', '/api/research/plan?key=')).s, 404); run("DELETE FROM finds WHERE title='Gyms, Ohio'")
})
