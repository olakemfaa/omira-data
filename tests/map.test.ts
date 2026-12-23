// The Omira map: what it counts, who may see it, how it reads a question, and a campaign that stays inside its circle. Temporary folder, made-up businesses.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-map-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'fatal', PUBLIC_URL: 'https://demo.example.test' })
const { build } = await import('../server/main.ts'), { closeDb, insert, now, one, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { settle } = await import('../server/jobs.ts'), { readMap } = await import('../server/map.ts'), { areaSql } = await import('../server/call-work.ts')
const app = await build(); after(async () => { await settle(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string }
async function req(me: Me, method: string, url: string, body?: any, more: any = {}) { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: me.cookie, 'x-csrf': me.csrf, ...more, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, payload: body !== undefined ? JSON.stringify(body) : undefined }); let j: any; try { j = r.json() } catch { j = r.payload } return { s: r.statusCode, j } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const user = (name: string, role: string, grants: any = {}): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", JSON.stringify(grants), id); insert('staff', { id: uuid(), user_id: id, name, status: 'Working', kind: 'Omira staff', created_at: now(), updated_at: now() }); const s: any = openSession(id); return { id, cookie: 'omira_session=' + s.token, csrf: s.csrf } }
const boss = user('Olive Owner', 'owner'), sam = user('Sam Setter', 'setter', { dialer: 3, calls: 1, followups: 1, map: 2, sheets: 2, leads: 0, campaigns: 2 }), nobody = user('Nia New', 'setter', { map: 1, sheets: 0, leads: 0 })
const sheet = (name: string, industry: string, state: string) => { const id = uuid(); insert('sheets', { id, name, industry, state, created_at: now(), updated_at: now() }); return id }
let n = 0
const biz = (sheet_id: string, town: string, state: string, lat: number, lon: number, o: any = {}) => { const id = uuid(); n++; insert('leads', { id, sheet_id, business_name: `Made-up ${o.industry ?? 'Print shop'} ${n}`, town, state, lat, lon, phone: `(212) 555-01${String(n).padStart(2, '0')}`, phone_norm: `21255501${String(n).padStart(2, '0')}`, industry: 'Print shop', stage: 'New lead', row_no: n, created_at: now(), updated_at: now(), ...o }); return id }
const nj = sheet('Print shops (NJ)', 'Print shop', 'NJ'), tx = sheet('Gyms (TX)', 'Gym', 'TX')
const newark = biz(nj, 'Newark', 'NJ', 40.735, -74.172, { email: 'a@demo.test' }), hoboken = biz(nj, 'Hoboken', 'NJ', 40.744, -74.032), capeMay = biz(nj, 'Cape May', 'NJ', 38.935, -74.906), called = biz(nj, 'Newark', 'NJ', 40.73, -74.18, { attempts: 1, last_outcome: 'Interested', last_called_at: now(), lead_at: now(), stage: 'Interested' }), stop = biz(nj, 'Newark', 'NJ', 40.74, -74.17, { do_not_call: 1 }), gym = biz(tx, 'Austin', 'TX', 30.267, -97.743, { industry: 'Gym', phone: null, phone_norm: '' }); biz(tx, 'Nowhere', 'TX', null as any, null as any, { industry: 'Gym' })
const see = (q = '', who = boss) => req(who, 'GET', '/api/map/biz?layers=leads,data&zoom=3.5' + q)

test('it counts what is on the screen and says how far we are', async () => {
  const x = ok(await see('&group=state')); assert.deepEqual([x.total.n, x.total.phone, x.total.email, x.total.ready, x.off], [6, 5, 1, 3, 1]); assert.deepEqual(x.progress.map((p: any) => p.n), [4, 0, 1, 0, 1]); assert.deepEqual(x.cells.map((c: any) => [c[7], c[2]]).sort(), [['NJ', 5], ['TX', 1]])
  assert.deepEqual(x.states.map((s: any) => [s.k, s.n, s.fresh, s.called, s.yes]), [['NJ', 5, 3, 1, 1], ['TX', 1, 0, 0, 0]]); assert.deepEqual(x.towns[0], { k: 'Newark, NJ', n: 3, x: 1 })
  const close = ok(await req(boss, 'GET', '/api/map/biz?layers=leads,data&zoom=11&box=-74.3,40.6,-74,40.9')); assert.equal(close.single, true); assert.equal(close.pins.length, 4); assert.deepEqual(close.cells, []); assert.ok(close.pins.some((p: any) => p[0] === hoboken && p[3] === 0)); assert.ok(close.pins.some((p: any) => p[0] === called && p[3] === 2)); assert.ok(close.pins.some((p: any) => p[0] === stop && p[3] === 4))
})
test('every filter keeps only what it says', async () => {
  const many = async (q: string) => ok(await see(q)).total.n
  assert.equal(await many('&industry=Gym'), 1); assert.equal(await many('&industry=gym|Print shop'), 6); assert.equal(await many('&state=TX'), 1); assert.equal(await many('&has=email'), 1); assert.equal(await many('&has=noemail,phone'), 4); assert.equal(await many('&call=new'), 4); assert.equal(await many('&call=yes'), 1); assert.equal(await many('&call=called'), 1); assert.equal(await many('&town=Newark, NJ'), 3); assert.equal(await many('&tz=America/Chicago'), 1); assert.equal(await many(`&sheet=${nj}`), 5); assert.equal(await many('&circle=40.735,-74.172,3'), 3); assert.equal(await many('&circle=40.735,-74.172,10'), 4); assert.equal(await many('&circle=40.735,-74.172,200'), 5)
  assert.deepEqual(ok(await see('&industry=Gym')).none.length, 50); const l = ok(await req(boss, 'GET', '/api/map/list?layers=leads,data')); assert.equal(l.total, 6); assert.equal(l.rows[0].id, newark, 'the most complete business nobody called comes first'); assert.equal(l.rows.at(-1).id, stop); assert.equal(l.rows[0].tz, 'America/New_York')
})
test('everybody sees only the layers they may see', async () => {
  assert.equal(ok(await see('', sam)).total.n, 5, 'data sheets, without the lead'); assert.equal((await req(sam, 'GET', `/api/map/card/${called}`)).s, 404); assert.equal(ok(await req(sam, 'GET', `/api/map/card/${newark}`)).email, 'a@demo.test')
  assert.equal((await see('', nobody)).s, 403); assert.equal((await req(nobody, 'GET', '/api/map/list')).s, 403); assert.deepEqual(ok(await req(nobody, 'GET', '/api/map/ask?q=made-up')).rows, []); assert.equal(ok(await req(sam, 'GET', '/api/map/ask?q=interested')).rows.length, 0)
  assert.equal((await req(sam, 'GET', '/api/map/export.csv')).s, 403); assert.match(ok(await req(boss, 'GET', '/api/map/export.csv?state=TX&layers=data')), /Made-up Gym 6/); assert.equal((await req(sam, 'POST', '/api/map/campaign', { name: 'Mine', show: {} })).s, 403)
})
test('a question in plain words becomes filters and a place', async () => {
  const r = (t: string) => readMap(t, ['Print shop', 'Commercial cleaning', 'Gym', 'Daycare'])
  let x = r('print shops in Texas not called yet'); assert.deepEqual(x.set, { call: 'new', industry: 'Print shop', state: 'TX' }); assert.equal(x.said, 'Print shop, not called yet, in Texas'); assert.ok(x.place!.box); assert.equal(x.unsure, '')
  x = r('commercial cleaning within 25 miles of Newark NJ'); assert.equal(x.set.industry, 'Commercial cleaning'); assert.match(x.circle!, /^40\.7\d*,-74\.\d+,25$/); assert.equal(x.set.state, undefined)
  x = r('30301'); assert.equal(x.place!.name, 'Atlanta, GA 30301'); x = r('Newark'); assert.equal(x.place!.name, 'Newark, NJ'); x = r('Austin, TX'); assert.match(x.place!.name, /^Austin, TX$/); assert.equal(x.set.state, undefined)
  x = r('gyms in Florida with email open now'); assert.deepEqual([x.set.has, x.set.now, x.set.state], ['email', '1', 'FL']); x = r('daycares in New Jersey without a website'); assert.equal(x.set.has, 'nosite'); x = r('booked in Georgia'); assert.equal(x.set.call, 'booked')
  const a = ok(await req(boss, 'GET', '/api/map/ask?q=' + encodeURIComponent('made-up gym'))); assert.equal(a.rows.length, 1); assert.equal(a.rows[0].id, gym); assert.equal(ok(await req(boss, 'GET', '/api/map/ask?q=qqzzxx')).read, null)
})
test('a campaign from a circle calls only the businesses inside it', async () => {
  const c = ok(await req(boss, 'POST', '/api/map/campaign', { name: 'Around Newark', show: { layers: 'leads,data', industry: 'Print shop', circle: '40.735,-74.172,10', where: '10 miles around Newark, NJ' } })), row = one('SELECT * FROM campaigns WHERE id=?', c.id); assert.deepEqual([c.n, c.sheets, row.status, row.sheet_id, row.area_name], [3, 1, 'Running', nj, '10 miles around Newark, NJ'])
  assert.match(areaSql(row), /l\.lat/); assert.equal(areaSql({ area: null }), ''); assert.equal(areaSql({ area: '{"states":["N\'J"]}' }), " AND (UPPER(TRIM(l.state)) IN ('N''J'))")
  const d = ok(await req(boss, 'GET', `/api/dialer/readiness/${c.id}`)); assert.equal(Object.values(d.counts as Record<string, number>).reduce((x, y) => x + y, 0), 4, 'Cape May is not counted')
  assert.equal(ok(await req(sam, 'GET', '/api/dialer')).campaigns.find((x: any) => x.id === c.id).sheet, '10 miles around Newark, NJ'); const seen = new Set<string>(); ok(await req(sam, 'POST', '/api/dialer/start', { campaignId: c.id }))
  const { nextLead } = await import('../server/sales.ts'), actor: any = { userId: sam.id, role: 'setter', grants: {}, name: 'Sam' }; for (let i = 0; i < 4; i++) { const { lead } = nextLead(actor, row); if (!lead) break; seen.add(lead.id); run('UPDATE leads SET attempts=1, next_call_at=? WHERE id=?', '2099-01-01T00:00:00.000Z', lead.id) } assert.ok(!seen.has(capeMay) && !seen.has(gym) && !seen.has(stop)); assert.deepEqual([...seen].sort(), [newark, hoboken].sort())
  // Every filter on the map stays on when the campaign is dialed.
  const base = { layers: 'leads,data', industry: 'Print shop' }, inside = async (show: any) => { const r = ok(await req(boss, 'POST', '/api/map/campaign', { name: 'Check', start: false, show })); return [r.n, one(`SELECT COUNT(*) n FROM leads l WHERE l.deleted_at IS NULL AND COALESCE(l.do_not_call,0)=0 AND l.phone_norm<>''${areaSql(one('SELECT area FROM campaigns WHERE id=?', r.id))}`)!.n] }
  for (const [show, n] of [[{ ...base, town: 'newark, NJ' }, 2], [{ ...base, stage: 'Interested' }, 1], [{ ...base, has: 'noemail,nosite' }, 3], [{ ...base, tz: 'America/New_York' }, 4]] as [any, number][]) assert.deepEqual(await inside(show), [n, n], JSON.stringify(show)); assert.equal((await req(boss, 'POST', '/api/map/campaign', { name: 'Check', start: false, show: { ...base, tz: 'America/Chicago' } })).s, 422)
  assert.equal((await req(boss, 'POST', '/api/map/campaign', { name: 'Empty', show: { circle: '0,0,5' } })).s, 422)
})
test('fifty state bubbles fit beside each other and stay near their states', async () => {
  const { apart, sizeOf, tiny } = await import('../web/src/spread.ts'), { boxOf, STATES } = await import('../server/kinds.ts'), L = Object.keys(STATES).filter((s) => s !== 'AK' && s !== 'HI').map((s, i) => { const b = boxOf(s), lat = (b[0] + b[1]) / 2, lon = (b[2] + b[3]) / 2, w = 512 * 2 ** 2.95, q = Math.sin((lat * Math.PI) / 180), x = ((lon + 180) / 360) * w, y = (0.5 - Math.log((1 + q) / (1 - q)) / (4 * Math.PI)) * w; return { s, x, y, hx: x, hy: y, r: sizeOf(1500 + ((i * 7919) % 60_000), true) } })
  apart(L); let touch = 0; for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) if (Math.hypot(L[i]!.x - L[j]!.x, L[i]!.y - L[j]!.y) < L[i]!.r + L[j]!.r - 0.5) touch++; const far = L.map((s) => [s.s, Math.round(Math.hypot(s.x - s.hx, s.y - s.hy))] as [string, number]).sort((a, b) => b[1] - a[1]); assert.equal(touch, 0); assert.ok(far[0]![1] < 75, JSON.stringify(far.slice(0, 12))); assert.ok(far.filter((f) => f[1] < 30).length >= 34, JSON.stringify(far)); if (process.env.TELL) console.log(JSON.stringify(far)); assert.deepEqual([953, 4912, 14_700, 78_400].map(tiny), ['953', '4.9K', '15K', '78K'])
})
test('the icL side counts the same contacts with its own calls', async () => {
  const x = ok(await req(boss, 'GET', '/api/map/biz?layers=leads,data&zoom=3.5', undefined, { 'x-workspace': 'icl' })); assert.equal(x.total.n, 6)
})
