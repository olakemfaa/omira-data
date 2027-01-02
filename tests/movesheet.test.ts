import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'omira-move-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts')
const { all, closeDb, insert, one, update, uuid } = await import('../server/db.ts')
const app = await build()
after(async () => { await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
let cookie = '', csrf = ''
const req = async (method: string, url: string, body?: any) => { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Version/18.2 Mobile/15E148 Safari/604.1', ...(cookie ? { cookie, 'x-csrf': csrf } : {}) }, ...(body !== undefined ? { payload: body } : {}) }); return { r, s: r.statusCode, j: r.json() as any } }

test('Businesses move to another sheet with everything about them, and never twice', async () => {
  const s0 = await req('POST', '/api/setup', { name: 'Test Owner', email: 'owner@example.test', password: 'a long test password 1' }); assert.equal(s0.s, 200, JSON.stringify(s0.j)); csrf = s0.j.csrf; cookie = ([] as string[]).concat(s0.r.headers['set-cookie'] as any).map((c) => c.split(';')[0]).join('; ')
  const from = (await req('POST', '/api/sheets', { name: 'Commercial Cleaning Company', state: 'NJ', industry: 'Cleaning company' })).j.id, to = (await req('POST', '/api/sheets', { name: 'Residential Cleaning Company', state: 'NJ', industry: 'Residential cleaning' })).j.id, t = new Date().toISOString()
  const add = (sheet: string, name: string, phone: string, town: string, website: string | null, o: any = {}) => { const id = uuid(); insert('leads', { id, business_name: name, phone, phone_norm: phone, town, state: 'NJ', website, sheet_id: sheet, industry: sheet === from ? 'Cleaning company' : 'Residential cleaning', stage: 'New lead', attempts: 0, row_no: 1, created_at: t, updated_at: t, ...o }); return id }
  const a = add(from, 'Home Maids', '7325550101', 'Edison', 'https://homemaids.test', { attempts: 3, notes: 'Ask for Pat', stage: 'Contacted', lead_at: t, industry: 'My own word' }), b = add(from, 'Branch Maids', '7325550102', 'Newark', 'https://branch.test'), c = add(from, 'Branch Maids', '7325550103', 'Trenton', 'https://branch.test'), d = add(from, 'Twice Maids', '7325550104', 'Dayton', null), stays = add(from, 'Office Shine', '7325550105', 'Edison', null)
  add(to, 'Twice Maids LLC', '7325550104', 'Dayton', null); insert('calls', { id: uuid(), lead_id: a, started_at: t, created_at: t, updated_at: t, direction: 'Outbound' })
  const r = (await req('POST', `/api/sheets/${from}/move`, { ids: [a, b, c, d, 'nothing'], sheet: to })); assert.equal(r.s, 200, JSON.stringify(r.j)); assert.equal(r.j.moved, 3); assert.equal(r.j.same, 1)
  const A = one('SELECT * FROM leads WHERE id=?', a)!; assert.equal(A.sheet_id, to); assert.equal(A.attempts, 3); assert.equal(A.notes, 'Ask for Pat'); assert.equal(A.stage, 'Contacted'); assert.equal(A.lead_at, t); assert.equal(A.industry, 'My own word')
  assert.equal(one('SELECT industry i FROM leads WHERE id=?', b)!.i, 'Residential cleaning'); assert.equal(one('SELECT sheet_id s FROM leads WHERE id=?', c)!.s, to); assert.equal(one('SELECT sheet_id s FROM leads WHERE id=?', d)!.s, from); assert.equal(one('SELECT sheet_id s FROM leads WHERE id=?', stays)!.s, from)
  assert.equal(all('SELECT 1 x FROM calls WHERE lead_id=?', a).length, 1); assert.equal(new Set(all('SELECT row_no n FROM leads WHERE sheet_id=?', to).map((x) => x.n)).size, 4); assert.match(one('SELECT kind k FROM history WHERE record_id=? ORDER BY id DESC', a)!.k, /moved from Commercial Cleaning Company \(NJ\) to Residential/)
  const n = (await req('POST', `/api/sheets/${from}/move`, { ids: [stays], name: 'Office Cleaners' })).j, N = one('SELECT * FROM sheets WHERE id=?', n.sheet)!; assert.equal(n.moved, 1); assert.equal(N.state, 'NJ'); assert.match(N.name, /\(NJ\)$/)
  assert.equal((await req('POST', `/api/sheets/${from}/move`, { ids: [d], sheet: from })).s, 422); assert.equal((await req('POST', `/api/sheets/${from}/move`, { ids: [d] })).s, 422); assert.equal((await req('POST', `/api/sheets/${from}/move`, { ids: [d], sheet: 'gone' })).s, 404)
  update('sheets', from, { deleted_at: t }); assert.equal((await req('POST', `/api/sheets/${from}/move`, { ids: [d], sheet: to })).s, 404)
  // A few chosen numbers can be opened as one list.
  const L = (await req('GET', `/api/sheets/${to}?f.phone.in=${encodeURIComponent('7325550101|7325550103')}`)).j; assert.equal(L.total, 2)
})
