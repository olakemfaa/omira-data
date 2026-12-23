// Several scrapes, then one press that sends each to its right sheet. Nothing may go in twice. Made-up businesses, a temporary database, no internet.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-send-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error', LLAMA_SERVER: '', WHISPER_SERVER: '' })
const { build } = await import('../server/main.ts'), { all, closeDb, insert, now, one, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { markAll, stopFinds } = await import('../server/finder.ts')
const app = await build(); await app.ready()
after(async () => { stopFinds(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { id: string; token: string; csrf: string }
const person = (name: string, role = 'owner'): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); return { id, ...openSession(id) } }
const req = async (me: Me, method: string, url: string, body?: any) => { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: 'omira_session=' + me.token, 'x-csrf': me.csrf, ...(body ? { 'content-type': 'application/json' } : {}) }, payload: body ? JSON.stringify(body) : undefined }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j } }
const ok = (r: { s: number; j: any }) => { assert.ok(r.s < 300, `${r.s} ${JSON.stringify(r.j).slice(0, 400)}`); return r.j }
const wait = async (f: () => any, s = 60) => { for (let i = 0; i < s * 20 && !f(); i++) await new Promise((r) => setTimeout(r, 50)); assert.ok(f(), 'it took too long') }
const sheet = (name: string, state: string) => { const id = uuid(); insert('sheets', { id, name, state, industry: 'Gym', created_at: now(), updated_at: now() }); return id }
let n = 0; const lead = (sheet_id: string | null, o: Record<string, any>) => { const id = uuid(); n++; insert('leads', { id, business_name: 'Shop ' + n, phone: `(212) 555-${1000 + n}`, phone_norm: `212555${1000 + n}`, sheet_id, row_no: n, stage: 'New lead', attempts: 0, created_at: now(), updated_at: now(), ...o }); return id }
/** A search that is done, with what it found. */
const find = (by: string, title: string, kinds: string[], states: string[], rows: Record<string, any>[], o: Record<string, any> = {}) => { const id = uuid(); insert('finds', { id, title, kinds: JSON.stringify(kinds), states: JSON.stringify(states), need: '[]', big: 0, state: 'Done', deep: '{}', sources: '{}', created_by: by, created_at: now(), finished_at: now(), ...o }); rows.forEach((r, i) => insert('found', { find_id: id, k: i, business_name: 'Gym', phone: '', town: '', state: states[0], zip_code: '', address: '', email: '', person: '', website: '', facebook: '', instagram: '', linkedin: '', industry: 'Gym', level: 'Confirmed', why: 'Two sources agree', chain: '', sources: 'map', cands: '[]', ...r })); markAll(id); return id }
const names = (id: string) => all('SELECT business_name FROM leads WHERE sheet_id=? AND deleted_at IS NULL ORDER BY business_name', id).map((x) => x.business_name)

test('a list waits when it is done, then one press sends it, and a second press sends nothing', async () => {
  const cache = join(dir, 'finder'), F = (f: string) => join(cache, f).replace(/\\/g, '/'); mkdirSync(cache, { recursive: true }); const { DuckDBInstance } = await import('@duckdb/node-api'), db = await DuckDBInstance.create(':memory:'), c = await db.connect(), line = (i: number, name: string) => `('${name}','plumbing',NULL,0.9,'open',['${name.toLowerCase().replace(/[^a-z]/g, '')}.test'],['+1201555${3100 + i}'],NULL,NULL,NULL,'${i + 1} Main St','Newark','07102',-74.17,40.73)`
  await c.run(`COPY (SELECT * FROM (VALUES ${['Oak Plumbing', 'Elm Plumbing', 'Pine Plumbing', 'Birch Plumbing'].map((x, i) => line(i, x)).join(',')}) t(name,cat,alt,sure,open,websites,phones,emails,socials,brand,address,town,zip,lon,lat)) TO '${F('map_NJ.parquet')}' (FORMAT parquet)`)
  await c.run(`COPY (SELECT * FROM (VALUES ('Oak Plumbing Inc',['Business and Professional Services > Home Improvement Service > Plumber'],'(201) 555-3100',NULL,NULL,NULL,'oakplumbing','1 Main Street','Newark','07102',-74.17,40.73,'2024-05-01')) t(name,cats,tel,website,email,fb,ig,address,town,zip,lon,lat,seen)) TO '${F('fsq_NJ.parquet')}' (FORMAT parquet)`); c.closeSync(); db.closeSync()
  // Elm is in another sheet already, under another phone number but with the same website.
  const boss = person('Lara Lists'), other = sheet('Heating Company (NJ)', 'NJ'); lead(other, { business_name: 'Elm Heating and Plumbing', website: 'https://elmplumbing.test', town: 'Newark', state: 'NJ' })
  const plumb = ok(await req(boss, 'POST', '/api/finder/read', { text: 'plumbers in New Jersey' })), print = ok(await req(boss, 'POST', '/api/finder/read', { text: 'print shops in New Jersey' })), item = (p: any) => ({ ask: 'x', kinds: p.kinds, states: ['NJ'], miles: 12, big: false, need: [] }), had = Number(one('SELECT COUNT(*) n FROM leads')!.n)
  const r = ok(await req(boss, 'POST', '/api/finder/list', { items: [item(plumb), item(print)] })); assert.equal((await req(boss, 'POST', '/api/finder/list', { items: [item(plumb)] })).s, 409, 'it is running already')
  await wait(() => one('SELECT done_at FROM update_runs WHERE id=?', r.id)?.done_at)
  assert.equal(one('SELECT COUNT(*) n FROM leads')!.n, had, 'nothing goes in before somebody says so'); assert.equal(one("SELECT COUNT(*) n FROM sheets WHERE source='Lead scraper'")!.n, 0)
  const note = one("SELECT body, link FROM notifications WHERE user_id=? AND title LIKE 'Scrape list%finished'", boss.id)!; assert.match(note.body, /^3 businesses are ready/); assert.equal(note.link, '/data/finder')
  let g = ok(await req(boss, 'GET', '/api/finder')), l = g.lists.find((x: any) => x.id === r.id); assert.deepEqual([l.kind, l.held, l.left, l.added], ['list', true, 0, 0]); assert.equal(g.unsent.length, 1); const u = g.unsent[0]; assert.deepEqual([u.run, u.ready, u.found, u.to], [r.id, 3, 4, null]); assert.match(u.name, /^Plumb.*\(NJ\)$/)
  assert.equal(ok(await req(boss, 'GET', '/api/sheet-updates')).rows.some((x: any) => x.id === r.id), false, 'a list that waits is no report yet')
  const viewer = person('Vera Viewer', 'va'); assert.equal((await req(viewer, 'POST', '/api/finder/send', { ids: [u.id] })).s, 403)
  // Two people press at the same moment.
  const two = await Promise.all([req(boss, 'POST', '/api/finder/send', { ids: [u.id] }), req(boss, 'POST', '/api/finder/send', { ids: [u.id] })]); assert.deepEqual(two.map((x) => x.s).sort(), [200, 409]); const run1 = two.find((x) => x.s === 200)!.j.id
  await wait(() => one('SELECT done_at FROM update_runs WHERE id=?', run1)?.done_at); const S = all("SELECT * FROM sheets WHERE source='Lead scraper'"); assert.equal(S.length, 1); assert.equal(names(S[0]!.id).length, 3); assert.ok(!names(S[0]!.id).some((x) => /Elm/.test(x)), 'it is in another sheet')
  assert.equal(one('SELECT 1 x FROM update_runs WHERE id=?', r.id), undefined, 'the list became the report'); g = ok(await req(boss, 'GET', '/api/finder')); l = g.lists.find((x: any) => x.id === run1); assert.deepEqual([l.kind, l.n, l.done, l.added, l.elsewhere, l.held], ['send', 2, 2, 3, 1, false]); assert.equal(g.unsent.length, 0)
  assert.equal((await req(boss, 'POST', '/api/finder/send', { ids: [u.id] })).s, 409); assert.match(one("SELECT body FROM notifications WHERE user_id=? AND title LIKE 'Sending%finished'", boss.id)!.body, /^3 new businesses/)
  // Scraped again: everything is known now, so there is nothing to send.
  const r2 = ok(await req(boss, 'POST', '/api/finder/list', { items: [item(plumb)] })); await wait(() => one('SELECT done_at FROM update_runs WHERE id=?', r2.id)?.done_at); assert.equal(ok(await req(boss, 'GET', '/api/finder')).unsent.length, 0); assert.equal(names(S[0]!.id).length, 3)
})

test('names get a last look before sending: what is not a gym, and franchises, stay out of the sheet', async () => {
  const boss = person('Gina Gyms'), row = (business_name: string, i: number, o: any = {}) => ({ business_name, phone: '907555' + (2200 + i), town: 'Juneau', state: 'AK', level: 'Confirmed', why: 'Their website shows this work and this phone', chain: '', ...o })
  const id = find(boss.id, 'Gyms in Alaska', ['gym'], ['AK'], [row('Iron House Gym', 1), row('Juneau Aquatic Center', 2), row('Eagle River YMCA', 3), row('Glacier Horse Stables', 4), row('Tundra Yoga', 5), row('The Zone', 6)])
  ok(await req(boss, 'POST', '/api/finder/send', { ids: [id] })); await wait(() => one('SELECT merged FROM finds WHERE id=?', id)?.merged); const s = one('SELECT sheet_id FROM finds WHERE id=?', id)!.sheet_id
  assert.deepEqual(names(s), ['Iron House Gym', 'The Zone', 'Tundra Yoga']); assert.deepEqual(all("SELECT business_name n, level, chain FROM found WHERE find_id=? AND moved IS NULL ORDER BY k", id).map((x) => [x.n, x.level, x.chain]), [['Juneau Aquatic Center', 'Check', ''], ['Eagle River YMCA', 'Confirmed', 'Franchise or national company'], ['Glacier Horse Stables', 'Check', '']])
})

test('searches started one by one can be sent together: each goes to its right sheet, and what two of them found goes in once', async () => {
  const boss = person('Gina Gyms'), fl = sheet('Gym (FL)', 'FL'), have = lead(fl, { business_name: 'Iron House', state: 'FL', town: 'Tampa', address: '9 Bay St', zip_code: '33601' })
  const a = find(boss.id, 'Gym in Florida', ['gym'], ['FL'], [{ business_name: 'Iron House Gym', town: 'Tampa', address: '9 Bay Street', zip_code: '33601', phone: '8135550001', email: 'hi@iron.test', email_score: 95 }, { business_name: 'Lift Lab', town: 'Miami', phone: '3055550002' }, { business_name: 'Lift Lab LLC', town: 'Miami', phone: '3055550003' }, { business_name: 'Big Chain', town: 'Miami', phone: '3055550004', chain: 'Franchise' }, { business_name: 'Maybe Gym', town: 'Miami', level: 'Check' }])
  const b = find(boss.id, 'Med spas in Florida', ['medspa'], ['FL'], [{ business_name: 'Lift Lab', town: 'Miami', phone: '3055550099', website: 'liftlab.test' }, { business_name: 'Calm Room', town: 'Ocala', phone: '3525550005' }])
  const c = find(boss.id, 'Gym in Ohio', ['gym'], ['OH'], [{ business_name: 'Lift Lab', town: 'Miami', phone: '5135550006' }]), moved = find(boss.id, 'Gym in Utah', ['gym'], ['UT'], [{ business_name: 'Done Before', phone: '8015550007' }, { business_name: 'Left Out', phone: '8015550008' }]); run("UPDATE found SET moved='x' WHERE find_id=? AND k=0", moved)
  const U = ok(await req(boss, 'GET', '/api/finder')).unsent, of = (id: string) => U.find((x: any) => x.id === id); assert.equal(of(moved), undefined, 'somebody moved part of it by hand'); assert.deepEqual([of(a).ready, of(a).to.name, of(a).to.total, of(b).to, of(c).to], [2, 'Gym (FL)', 1, null, null])
  const r = ok(await req(boss, 'POST', '/api/finder/send', { ids: [a, b, c, a] })); assert.equal(r.sent, 3); await wait(() => one('SELECT done_at FROM update_runs WHERE id=?', r.id)?.done_at)
  assert.deepEqual(names(fl), ['Iron House', 'Lift Lab'], 'two listings of one business are one row'); assert.equal(one('SELECT email FROM leads WHERE id=?', have)!.email, 'hi@iron.test', 'a blank is filled in')
  const S = (n: string) => one('SELECT id FROM sheets WHERE name=? AND deleted_at IS NULL', n)?.id as string; assert.ok(S('Gym (OH)')); assert.deepEqual(names(S('Gym (OH)')), ['Lift Lab'], 'the same name in another state is another business'); const yoga = one("SELECT id FROM sheets WHERE name LIKE '%Spa%(FL)'")!.id; assert.deepEqual(names(yoga), ['Calm Room'], 'Lift Lab went into the gym sheet a moment before')
  assert.equal(all('SELECT id FROM sheets WHERE name LIKE ?', 'Gym (FL)%').length, 1, 'no second sheet')
  assert.equal((await req(boss, 'POST', '/api/finder/send', { ids: [] })).s, 422); assert.equal((await req(boss, 'POST', '/api/finder/send', { ids: ['nope'] })).s, 409)
})

test('a big search goes in in steps, every business once, and the page says the total of the whole sheet', async () => {
  const boss = person('Bea Big'), rows = Array.from({ length: 2600 }, (_, i) => ({ business_name: `Gym number ${i % 2500}`, town: 'Dallas', phone: `214${String(5550000 + i)}`, email: i % 2 ? `a${i}@g.test` : '' })), id = find(boss.id, 'Gym in Texas', ['gym'], ['TX'], rows)
  const p = req(boss, 'POST', '/api/finder/send', { ids: [id] }); const r = ok(await p); await wait(() => one('SELECT done_at FROM update_runs WHERE id=?', r.id)?.done_at); const s = one("SELECT id FROM sheets WHERE name='Gym (TX)'")!.id as string; assert.equal(names(s).length, 2500)
  const x = ok(await req(boss, 'GET', `/api/sheets/${s}?q=${encodeURIComponent('number 12')}`)); assert.equal(x.whole.total, 2500); assert.ok(x.total < 2500 && x.total > 0); assert.equal(x.whole.phones, 2500); assert.equal(x.whole.emails, Number(one("SELECT COUNT(*) n FROM leads WHERE sheet_id=? AND email<>''", s)!.n))
  // What an old search does not know is not marked as gone.
  const old = find(boss.id, 'Gym in Texas', ['gym'], ['TX'], [{ business_name: 'Brand New Gym', town: 'Waco', phone: '2545550001' }], { finished_at: '2026-01-01T00:00:00.000Z', created_at: '2026-01-01T00:00:00.000Z' }); const o = ok(await req(boss, 'POST', '/api/finder/send', { ids: [old] })); await wait(() => one('SELECT done_at FROM update_runs WHERE id=?', o.id)?.done_at); assert.equal(names(s).length, 2501); assert.equal(one("SELECT COUNT(*) n FROM leads WHERE sheet_id=? AND flag IS NOT NULL", s)!.n, 0)
})

test('a business that was taken out of a sheet stays out, and one that is only in Leads is known', async () => {
  const boss = person('Dee Deleted'), s = sheet('Gym (VT)', 'VT'), l = lead(s, { business_name: 'Maple Gym', town: 'Barre', state: 'VT' }); lead(null, { business_name: 'Loose Gym', town: 'Barre', state: 'VT' })
  const id = find(boss.id, 'Gym in Vermont', ['gym'], ['VT'], [{ business_name: 'Maple Gym', town: 'Barre', phone: '8025550001' }, { business_name: 'Loose Gym', town: 'Barre', phone: '8025550002' }]); assert.deepEqual(all('SELECT have FROM found WHERE find_id=? ORDER BY k', id).map((x) => x.have), [s, '-']); assert.equal((await req(boss, 'POST', `/api/finder/${id}/move`, { name: 'Gym (VT)' })).s, 422, 'nothing new')
  run('UPDATE leads SET deleted_at=? WHERE id=?', now(), l); markAll(id); assert.deepEqual(all('SELECT have FROM found WHERE find_id=? ORDER BY k', id).map((x) => x.have), ['x', '-']); assert.equal((await req(boss, 'POST', `/api/finder/${id}/move`, { sheet: s })).s, 422, 'it was taken out'); assert.equal(ok(await req(boss, 'GET', '/api/finder')).unsent.some((x: any) => x.id === id), false)
  // Found again under another phone number, next to a new one: a send and an update both leave it out.
  const two = find(boss.id, 'Gym in Vermont', ['gym'], ['VT'], [{ business_name: 'Maple Gym LLC', town: 'Barre', phone: '8025550077' }, { business_name: 'Birch Gym', town: 'Barre', phone: '8025550003' }]), r = ok(await req(boss, 'POST', '/api/finder/send', { ids: [two] })); await wait(() => one('SELECT done_at FROM update_runs WHERE id=?', r.id)?.done_at); assert.deepEqual(names(s), ['Birch Gym']); const L = ok(await req(boss, 'GET', '/api/finder')).lists.find((x: any) => x.id === r.id); assert.deepEqual([L.added, L.removed, L.elsewhere], [1, 1, 0])
  const rid = uuid(), up = find(boss.id, 'Update of Gym (VT)', ['gym'], ['VT'], [{ business_name: 'Maple Gym', town: 'Barre', phone: '8025550001' }, { business_name: 'Cedar Gym', town: 'Barre', phone: '8025550004' }], { sheet_id: s, run_id: rid }); insert('update_runs', { id: rid, title: 'Update', created_by: boss.id, created_at: now() }); const { finderRoutes } = await import('../server/finder.ts'); finderRoutes((() => {}) as any); await wait(() => one('SELECT merged FROM finds WHERE id=?', up)?.merged); assert.deepEqual(names(s), ['Birch Gym', 'Cedar Gym'])
  // It still goes in when somebody picks it by hand, and in a state where nobody took it out it is new.
  const m = ok(await req(boss, 'POST', `/api/finder/${id}/move`, { sheet: s, ks: [0] })); assert.equal(m.added, 1); assert.deepEqual(names(s), ['Birch Gym', 'Cedar Gym', 'Maple Gym'])
})

test('a search that was done again later is not offered twice', async () => {
  const boss = person('Nia Newer'), rows = [{ business_name: 'Cliff Gym', town: 'Hilo', phone: '8085550001' }], old = find(boss.id, 'Gym in Hawaii', ['gym'], ['HI'], rows, { miles: 12, created_at: '2026-01-01T00:00:00.000Z' }), now2 = find(boss.id, 'Gym in Hawaii', ['gym'], ['HI'], rows, { miles: 12 }), ids = ok(await req(boss, 'GET', '/api/finder')).unsent.map((x: any) => x.id); assert.ok(ids.includes(now2)); assert.ok(!ids.includes(old))
})

test('a send that the app was closed in the middle of finishes later without adding anything twice', async () => {
  const boss = person('Rita Restart'), id = find(boss.id, 'Gym in Maine', ['gym'], ['ME'], [{ business_name: 'Pine Gym', town: 'Bath', phone: '2075550001' }, { business_name: 'Harbor Gym', town: 'Bath', phone: '2075550002' }]), s = sheet('Gym (ME)', 'ME'), rid = uuid()
  lead(s, { business_name: 'Pine Gym', town: 'Bath', phone: '(207) 555-0001', phone_norm: '2075550001', state: 'ME' }); insert('update_runs', { id: rid, title: 'Sending', kind: 'send', created_by: boss.id, created_at: now() }); run("UPDATE finds SET auto=1, sheet_id=?, run_id=? WHERE id=?", s, rid, id)
  const { finderRoutes } = await import('../server/finder.ts'); finderRoutes((() => {}) as any); await wait(() => one('SELECT done_at FROM update_runs WHERE id=?', rid)?.done_at); assert.deepEqual(names(s), ['Harbor Gym', 'Pine Gym'])
})
