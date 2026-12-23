// Time zones (each person's own and the one of whoever they call), and the scrape list. Temporary folder, made-up people and businesses, no internet.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, mock, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-zones-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'error', PUBLIC_URL: '', SETUP_CODE: '', LLAMA_SERVER: '', WHISPER_SERVER: '' })
const { build } = await import('../server/main.ts'), { all, closeDb, insert, now, one, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts')
const Z = await import('../shared/zones.ts'), geo = await import('../server/geo.ts'), work = await import('../server/call-work.ts'), { userZone, DateTime } = await import('../server/time.ts'), { Known } = await import('../server/samebusiness.ts'), { stopFinds } = await import('../server/finder.ts')
const app = await build(); await app.ready()
after(async () => { mock.timers.reset(); stopFinds(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { id: string; token: string; csrf: string }
const person = (name: string, role = 'owner', o: Record<string, any> = {}): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test', ...o } as any); return { id, ...openSession(id) } }
const req = async (me: Me, method: string, url: string, body?: any) => { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: 'omira_session=' + me.token, 'x-csrf': me.csrf, ...(body ? { 'content-type': 'application/json' } : {}) }, payload: body ? JSON.stringify(body) : undefined }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j } }
const ok = (r: { s: number; j: any }) => { assert.ok(r.s < 300, `${r.s} ${JSON.stringify(r.j).slice(0, 400)}`); return r.j }
const sheet = (name: string, state: string | null) => { const id = uuid(); insert('sheets', { id, name, state, industry: 'Printing', created_at: now(), updated_at: now() }); return id }
let n = 0; const lead = (sheet_id: string, o: Record<string, any>) => { const id = uuid(); n++; insert('leads', { id, business_name: 'Shop ' + n, phone: `(201) 555-${1000 + n}`, phone_norm: `201555${1000 + n}`, sheet_id, row_no: n, stage: 'New lead', attempts: 0, created_at: now(), updated_at: now(), ...o }); return id }
const { E, C, M, A, P } = Z

test('every business gets the time zone it really keeps, also in states with two', () => {
  for (const [state, zip, town, tz] of [['CA', '90001', '', P], ['NY', '10001', '', E], ['TN', '37402', 'Chattanooga', E], ['TN', '37201', 'Nashville', C], ['FL', '32501', 'Pensacola', C], ['FL', '33101', 'Miami', E], ['TX', '79901', 'El Paso', M], ['TX', '75201', 'Dallas', C], ['IN', '46402', 'Gary', C], ['IN', '46204', 'Indianapolis', E], ['KY', '42101', 'Bowling Green', C], ['ID', '83814', "Coeur d'Alene", P], ['AZ', '85001', 'Phoenix', A], ['NV', '89101', 'Las Vegas', P], ['HI', '96801', 'Honolulu', Z.HI], ['AK', '99501', 'Anchorage', Z.AK], ['TX', '', 'El Paso', M], ['FL', null, 'Pensacola', C], ['Tennessee', '37402', '', E], ['california', '', '', P], ['', '', '', E]] as [string, string | null, string, string][]) assert.equal(geo.zoneOf(state, zip, town), tz, `${town} ${state} ${zip}`)
  assert.equal(geo.rowZone({ state: 'CA', timezone: C }), C, 'a zone chosen by hand wins'); assert.equal(geo.rowZone(null), E)
})
test('a moment is said in both zones, with summer time and the day when it differs', () => {
  const jan = '2027-01-12T19:00:00Z', jul = '2027-07-13T18:00:00Z', late = '2027-01-13T04:30:00Z'
  assert.equal(Z.bothTimes(jan, E, P), '2:00 PM Eastern (11:00 AM Pacific for them)'); assert.equal(Z.bothTimes(jul, E, P), '2:00 PM Eastern (11:00 AM Pacific for them)'); assert.equal(Z.bothTimes(jan, E, E), '2:00 PM Eastern (the same time for them)')
  assert.equal(Z.timeIn(jan, A), Z.timeIn(jan, M)); assert.equal(Z.timeIn(jul, A), Z.timeIn(jul, P)); assert.notEqual(Z.timeIn(jul, A), Z.timeIn(jul, M))
  assert.equal(Z.bothTimes(late, Z.NIGERIA, P), '5:30 AM Nigeria (Tue 8:30 PM Pacific for them)')
  assert.deepEqual([Z.callMoment(P, Date.parse('2027-01-12T16:30:00Z')).ok, Z.callMoment(E, Date.parse('2027-01-12T16:30:00Z')).ok, Z.callMoment(E, Date.parse('2027-01-16T16:30:00Z')).say], [false, true, 'It is the weekend there'])
})
test('the sheets say their zones, and can be filtered by one', async () => {
  const boss = person('Olive Owner'), tn = sheet('Print Shop (TN)', 'TN'), ca = sheet('Print Shop (CA)', 'CA'), empty = sheet('Print Shop (NV)', 'NV'); for (let i = 0; i < 3; i++) lead(tn, { state: 'TN', zip_code: '37402', email: 'a@b.test' }); for (let i = 0; i < 5; i++) lead(tn, { state: 'TN', zip_code: '37201', attempts: i ? 0 : 1 }); for (let i = 0; i < 2; i++) lead(ca, { state: 'CA' })
  const L = ok(await req(boss, 'GET', '/api/sheets')).rows, T = L.find((x: any) => x.id === tn), K = L.find((x: any) => x.id === ca)
  assert.deepEqual(T.zones.map((z: any) => [z.tz, z.total, z.emails, z.called]), [[C, 5, 0, 1], [E, 3, 3, 0]]); assert.deepEqual([T.total, T.emails, T.called, T.phones], [8, 3, 1, 8]); assert.deepEqual(K.zones.map((z: any) => [z.tz, z.total]), [[P, 2]]); assert.deepEqual(L.find((x: any) => x.id === empty).zones, [{ tz: P, total: 0 }]); assert.equal(L.find((x: any) => x.id === empty).total, 0)
  const all8 = ok(await req(boss, 'GET', `/api/sheets/${tn}`)), east = ok(await req(boss, 'GET', `/api/sheets/${tn}?f.tz=${encodeURIComponent(E)}`)), none = ok(await req(boss, 'GET', `/api/sheets/${ca}?f.tz=${encodeURIComponent(E)}`))
  assert.deepEqual([all8.total, east.total, none.total], [8, 3, 0]); assert.ok(east.rows.every((r: any) => r.tz === E && r.zip_code === '37402')); assert.equal(east.zones.length, 2)
  const csv = (await req(boss, 'GET', `/api/sheets/${tn}/export.csv?f.tz=${encodeURIComponent(C)}`)).j as string; assert.match(csv.split('\n')[0]!, /time_zone/i); assert.equal(csv.trim().split('\n').length, 6); assert.match(csv, /Central/)
  const s = ok(await req(boss, 'GET', `/api/lead-search?q=Shop&tz=${encodeURIComponent(P)}`)).rows; assert.equal(s.length, 2); assert.ok(s.every((x: any) => x.timezone === P))
  assert.equal((await req(boss, 'GET', `/api/sheets/${tn}?f.tz=${encodeURIComponent("x' OR 1=1 --")}`)).j.total, 0)
})
test('each person sets their own zone, and is told times in it', async () => {
  const boss = person('Bola Boss'), a = person('Ada Agent', 'admin'), nyc = lead(sheet('S1', 'NY'), { state: 'NY' }), la = lead(sheet('S2', 'CA'), { state: 'CA' })
  assert.equal(userZone(a.id), userZone('nobody')); ok(await req(a, 'POST', '/api/beat', { page: 'Dashboard', opened: true, tz: 'Africa/Lagos' })); assert.equal(userZone(a.id), 'Africa/Lagos'); ok(await req(a, 'POST', '/api/beat', { page: 'Dashboard', opened: true, tz: 'Not/AZone' })); assert.equal(userZone(a.id), 'Africa/Lagos')
  ok(await req(a, 'PATCH', '/api/me', { timezone: C })); assert.equal(userZone(a.id), C); assert.equal((await req(a, 'PATCH', '/api/me', { timezone: 'Mars/Base' })).s, 422)
  const at = '2030-01-15T19:00:00.000Z', m = ok(await req(boss, 'POST', '/api/r/meetings', { title: 'Demo', starts_at: at, lead_id: la, closer_id: a.id })).row; assert.equal(m.timezone, P); assert.equal(m.tz, P)
  const note = one("SELECT body FROM notifications WHERE user_id=? AND title='Meeting booked' ORDER BY at DESC", a.id); assert.match(note!.body, /1:00 PM Central \(11:00 AM Pacific for them\)/)
  const f = ok(await req(boss, 'POST', '/api/r/followups', { lead_id: nyc, due_at: at, reason: 'Call back', owner_id: a.id })).row; assert.equal(f.tz, E)
  // The business turns out to be in El Paso: what is still to come moves along, the moment stays.
  ok(await req(boss, 'PATCH', `/api/r/leads/${la}`, { state: 'TX', zip_code: '79901' })); const moved = one('SELECT timezone, starts_at FROM meetings WHERE id=?', m.id)!; assert.deepEqual([moved.timezone, moved.starts_at], [M, at])
  const by = ok(await req(boss, 'POST', '/api/r/meetings', { title: 'By hand', starts_at: at, lead_id: nyc, timezone: C })).row; assert.equal(by.timezone, C, 'a zone chosen by hand is kept')
  const ck = ok(await req(boss, 'GET', `/api/booking-check?at=${at}&lead=${la}&closer=`)); assert.equal(ck.tz, M); const w = ok(await req(boss, 'POST', '/api/when', { text: 'tomorrow at 2 pm', leadId: la })); assert.equal(DateTime.fromISO(w.at).setZone(M).toFormat('h:mm a'), '2:00 PM')
})
test('the dialer only gives businesses whose own clock says it is calling time', async () => {
  // Wednesday 10:30 in New York, 9:30 in Nashville, 7:30 in Los Angeles.
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-13T15:30:00Z') })
  try {
    const boss = person('Dora Dialer', 'owner', { timezone: Z.NIGERIA }), s = sheet('Mixed (US)', null), east = lead(s, { state: 'TN', zip_code: '37402', quality: 10 }), west = [lead(s, { state: 'CA', quality: 99 }), lead(s, { state: 'CA', quality: 98 })], c = uuid(); run('UPDATE users SET timezone=? WHERE id=?', Z.NIGERIA, boss.id)
    insert('campaigns', { id: c, name: 'Mixed', sheet_id: s, status: 'Running', from_hour: '10:00', to_hour: '17:00', max_attempts: 5, setters: '[]', created_at: now(), updated_at: now() }); const camp = one('SELECT * FROM campaigns WHERE id=?', c)
    assert.deepEqual([work.openIn(camp, E), work.openIn(camp, C), work.openIn(camp, P), work.openNow(camp, { state: 'TN', zip_code: '37402' }), work.openNow(camp, { state: 'TN', zip_code: '37201' })], [true, false, false, true, false])
    const r = ok(await req(boss, 'GET', `/api/dialer/readiness/${c}`)); assert.equal(r.counts.Callable, 1); assert.equal(r.counts['Outside hours'], 2)
    ok(await req(boss, 'POST', '/api/dialer/start', { campaignId: c })); let x = ok(await req(boss, 'GET', '/api/dialer')); if (!x.lead) x = ok(await req(boss, 'POST', '/api/dialer/next', {})); assert.equal(x.lead.id, east, 'the better leads are asleep'); assert.equal(x.lead.timezone, E); assert.equal(x.lead.localTime, '10:30 AM')
    run("UPDATE leads SET next_call_at='2027-02-01T00:00:00.000Z', attempts=1 WHERE id=?", east); ok(await req(boss, 'POST', '/api/dialer/skip', { reason: 'test' })); x = ok(await req(boss, 'GET', '/api/dialer')); assert.equal(x.lead, null); assert.match(x.why, /2 waiting/); assert.match(x.why, /Calling opens today at 7:00 PM Nigeria, your time \(10:00 AM Pacific for them\)/)
    assert.deepEqual(west.length, 2); const list = x.campaigns ?? ok(await req(boss, 'GET', '/api/dialer')).campaigns; assert.deepEqual([...list.find((y: any) => y.id === c).zones].sort(), [E, P].sort())
  } finally { mock.timers.reset() }
})
test('before calling hours the dialer says why nobody can be called and when that changes', async () => {
  // Wednesday 7:46 in New York and 4:46 in Los Angeles: what Ola saw as "0 callable" on December 23, 2026.
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-13T12:46:00Z') })
  try {
    const boss = person('Early Bird', 'owner'), s = sheet('Early (CA)', 'CA'), c = uuid(); run('UPDATE users SET timezone=? WHERE id=?', E, boss.id); for (let i = 0; i < 3; i++) lead(s, { state: 'CA' })
    insert('campaigns', { id: c, name: 'Early', sheet_id: s, status: 'Running', from_hour: '09:00', to_hour: '17:00', max_attempts: 4, setters: '[]', created_at: now(), updated_at: now() }); const mine = async () => { const d = ok(await req(boss, 'GET', '/api/dialer')); return { due: d.due, ...d.campaigns.find((x: any) => x.id === c) } }
    const a = await mine(); assert.equal(a.open, false); assert.equal(a.due, 0); assert.equal(a.opens.at, '2027-01-13T17:00:00.000Z'); assert.match(a.opens.say, /Calling opens today at 12:00 PM Eastern, your time \(9:00 AM Pacific for them\)/); assert.equal(ok(await req(boss, 'GET', `/api/dialer/readiness/${c}`)).counts['Outside hours'], 3)
    mock.timers.setTime(Date.parse('2027-01-13T17:00:02Z')); const b = await mine(); assert.equal(b.open, true); assert.equal(b.opens, null); assert.equal(ok(await req(boss, 'GET', `/api/dialer/readiness/${c}`)).counts.Callable, 3); assert.ok(ok(await req(boss, 'POST', '/api/dialer/start', { campaignId: c })).lead, 'the first business comes up')
    mock.timers.setTime(Date.parse('2027-01-16T17:00:00Z')); assert.equal((await mine()).opens.at, '2027-01-18T17:00:00.000Z', 'a Saturday waits for Monday')
  } finally { mock.timers.reset() }
})
test('a new business marked "later" comes back when its time is up', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-13T18:00:00Z') })
  try {
    const boss = person('Later Lou', 'owner'), s = sheet('Later (CA)', 'CA'), l = lead(s, { state: 'CA', attempts: 0, next_call_at: '2027-01-14T18:00:00.000Z' }), c = uuid(); insert('campaigns', { id: c, name: 'Later', sheet_id: s, status: 'Running', from_hour: '09:00', to_hour: '17:00', max_attempts: 4, setters: '[]', created_at: now(), updated_at: now() })
    const count = async () => ok(await req(boss, 'GET', `/api/dialer/readiness/${c}`)).counts; assert.equal((await count())['Resting or excluded'], 1); assert.equal(ok(await req(boss, 'POST', '/api/dialer/start', { campaignId: c })).lead, null, 'it rests first')
    mock.timers.setTime(Date.parse('2027-01-14T18:00:01Z')); assert.equal((await count()).Callable, 1); const x = ok(await req(boss, 'POST', '/api/dialer/next', {})); assert.equal(x.lead?.id, l); assert.equal(x.why === undefined || typeof x.why === 'string', true)
  } finally { mock.timers.reset() }
})
test('a number shared by several branches does not make them one business', () => {
  const k = new Known<string>(); k.add({ business_name: 'Sunny Day North', phone_norm: '2155550101', town: 'Erie', phone_others: '(215) 555-0100 (Their website (shared by several listings))' }, 'north')
  assert.equal(k.find({ business_name: 'Sunny Day South', phone: '2155550100', town: 'Chester' }), undefined)
  k.add({ business_name: 'Moon Care', phone_norm: '2155550201', town: 'Erie', phone_others: '(215) 555-0200 (Map data + Their website (shared by several listings)); (215) 555-0300 (Map data)' }, 'moon'); assert.equal(k.find({ business_name: 'X', phone: '2155550200' }), 'moon'); assert.equal(k.find({ business_name: 'Y', phone: '2155550300' }), 'moon')
})
test('the scrape list: one press starts them all, each fills its own sheet, and nothing is added twice', async () => {
  const cache = join(dir, 'finder'), F = (f: string) => join(cache, f).replace(/\\/g, '/'); mkdirSync(cache, { recursive: true }); const { DuckDBInstance } = await import('@duckdb/node-api'), db = await DuckDBInstance.create(':memory:'), c = await db.connect(), line = (i: number, name: string) => `('${name}','plumbing',NULL,0.9,'open',['${name.toLowerCase().replace(/[^a-z]/g, '')}.test'],['+1201555${3100 + i}'],NULL,NULL,NULL,'${i} Main St','Newark','07102',-74.17,40.73)`
  await c.run(`COPY (SELECT * FROM (VALUES ${['Oak Plumbing', 'Elm Plumbing', 'Pine Plumbing'].map((x, i) => line(i, x)).join(',')}) t(name,cat,alt,sure,open,websites,phones,emails,socials,brand,address,town,zip,lon,lat)) TO '${F('map_NJ.parquet')}' (FORMAT parquet)`)
  await c.run(`COPY (SELECT * FROM (VALUES ('Oak Plumbing Inc',['Business and Professional Services > Home Improvement Service > Plumber'],'(201) 555-3100',NULL,NULL,NULL,'oakplumbing','0 Main Street','Newark','07102',-74.17,40.73,'2024-05-01')) t(name,cats,tel,website,email,fb,ig,address,town,zip,lon,lat,seen)) TO '${F('fsq_NJ.parquet')}' (FORMAT parquet)`); c.closeSync(); db.closeSync()
  const boss = person('Lara Lists'), plumb = ok(await req(boss, 'POST', '/api/finder/read', { text: 'plumbers in New Jersey' })), roof = ok(await req(boss, 'POST', '/api/finder/read', { text: 'print shops in New Jersey' })); assert.deepEqual([plumb.states, plumb.kinds.length, roof.kinds.length], [['NJ'], 1, 1])
  const item = (p: any, states: string[]) => ({ ask: 'x', kinds: p.kinds, states, miles: 12, big: false, need: [] }), wait = async (f: () => any, s = 60) => { for (let i = 0; i < s * 10 && !f(); i++) await new Promise((r) => setTimeout(r, 100)); assert.ok(f(), 'it took too long') }
  assert.equal((await req(boss, 'POST', '/api/finder/list', { items: [] })).s, 422)
  const r = ok(await req(boss, 'POST', '/api/finder/list', { auto: true, items: [item(plumb, ['NJ']), item(plumb, ['NJ']), item(roof, ['NJ'])] })); assert.deepEqual([r.queued, r.fresh, r.into, r.busy], [2, 2, [], []])
  assert.equal((await req(boss, 'POST', '/api/finder/list', { items: [item(plumb, ['NJ'])] })).s, 409, 'the same one twice')
  await wait(() => one('SELECT done_at FROM update_runs WHERE id=?', r.id)?.done_at)
  const S = all("SELECT * FROM sheets WHERE source='Lead scraper'"); assert.equal(S.length, 1, 'an empty search makes no empty sheet'); assert.match(S[0]!.name, /^Plumb.*\(NJ\)$/); assert.deepEqual([S[0]!.state, S[0]!.created_by], ['NJ', boss.id]); assert.equal(one('SELECT COUNT(*) n FROM leads WHERE sheet_id=?', S[0]!.id)!.n, 3)
  assert.equal(one("SELECT COUNT(*) n FROM notifications WHERE user_id=? AND title LIKE 'Scrape list%finished'", boss.id)!.n, 1)
  const l = ok(await req(boss, 'GET', '/api/finder')).lists.find((x: any) => x.id === r.id); assert.deepEqual([l.n, l.done + l.failed, l.left, l.added], [2, 2, 0, 3])
  // Again: the sheet is there now, so nothing is added a second time.
  const r2 = ok(await req(boss, 'POST', '/api/finder/list', { auto: true, items: [item(plumb, ['NJ'])] })); assert.deepEqual([r2.into, r2.fresh], [[S[0]!.name], 0]); await wait(() => one('SELECT done_at FROM update_runs WHERE id=?', r2.id)?.done_at); assert.equal(one('SELECT COUNT(*) n FROM leads WHERE sheet_id=?', S[0]!.id)!.n, 3)
  // Ten at once: the waiting ones can be stopped, and the list still closes.
  const r3 = ok(await req(boss, 'POST', '/api/finder/list', { auto: true, items: [item(roof, ['NY', 'PA', 'CT', 'DE', 'MD', 'VA', 'OH', 'MA', 'RI', 'VT'])] })); assert.equal(r3.queued, 10); const going = Number(one("SELECT COUNT(*) n FROM finds WHERE run_id=? AND state<>'Waiting'", r3.id)!.n); assert.ok(going <= 4); const st = ok(await req(boss, 'POST', `/api/finder/list/${r3.id}/stop`)); assert.ok(st.stopped >= 5); await wait(() => one('SELECT done_at FROM update_runs WHERE id=?', r3.id)?.done_at); assert.equal(one("SELECT COUNT(*) n FROM sheets WHERE source='Lead scraper'")!.n, 1)
  assert.equal((await req(boss, 'POST', '/api/finder/list', { items: [item(roof, ['ZZ'])] })).s, 422); const viewer = person('Vera Viewer', 'va'); assert.equal((await req(viewer, 'POST', '/api/finder/list', { items: [item(roof, ['NJ'])] })).s, 403)
})
