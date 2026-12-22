// The counts kept in memory must always say what the database says. Temporary folder, made-up businesses, no internet.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-counts-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'error', PUBLIC_URL: '', SETUP_CODE: '', LLAMA_SERVER: '', WHISPER_SERVER: '' })
const { build } = await import('../server/main.ts'), { all, closeDb, insert, now, one, run, tx } = await import('../server/db.ts'), { workspace } = await import('../server/workspace-db.ts')
const { countsOf, countsOfAll } = await import('../server/foundcount.ts'), { countZones, sheetZones } = await import('../server/sheets.ts'), { stopFinds } = await import('../server/finder.ts')
const app = await build(); await app.ready()
after(async () => { stopFinds(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })

const pick = <T>(l: T[]) => l[Math.floor(Math.random() * l.length)]!, S = ['a', 'b', 'c', 'd'], F = ['x', 'y', 'z']; let n = 0
for (const id of S) insert('sheets', { id, name: `Sheet ${id}`, state: 'TN', created_at: now(), updated_at: now() }); for (const id of F) insert('finds', { id, title: id, kinds: '[]', states: '["TN"]', state: 'Done', big: 0, created_at: now() })
const lead = () => insert('leads', { id: 'l' + ++n, business_name: 'Shop ' + n, phone_norm: String(2015550000 + n), state: pick(['TN', 'CA', 'TX']), zip_code: pick(['37402', '37201', '79901', '75201']), email: pick([null, 'a@b.test']), sheet_id: pick(S), row_no: n, stage: 'New lead', attempts: 0, created_at: now(), updated_at: now() })
const found = () => run("INSERT INTO found (find_id,k,business_name,phone,email,person,state,industry,level,why,chain,web) VALUES (?,?,?,?,?,'',?,?,?,'','','open')", pick(F), ++n, 'Biz ' + n, pick(['', '2015550000']), pick(['', 'a@b.test']), pick(['TN', 'CA']), pick(['Printing', 'Plumbing']), pick(['Confirmed', 'Likely', 'Check']))
const plain = (m: Map<string, any[]>) => [...m].map(([k, z]) => [k, [...z].sort((a, b) => (a.tz < b.tz ? -1 : 1))]).sort((a: any, b: any) => (a[0] < b[0] ? -1 : 1))
const same = (what: string) => {
  assert.deepEqual(plain(sheetZones()), plain(countZones()), `sheets after: ${what}`); for (const id of S) assert.deepEqual(plain(sheetZones(id)), plain(countZones(id)), `one sheet after: ${what}`)
  for (const id of F) { const t = one("SELECT COUNT(*) total, COALESCE(SUM(moved IS NOT NULL),0) moved, COALESCE(SUM(level='Confirmed'),0) confirmed, COALESCE(SUM(level<>'Check' AND have IS NULL AND moved IS NULL AND chain=''),0) ready FROM found WHERE find_id=?", id); assert.deepEqual(countsOf(id), { ...t }, `search after: ${what}`) }
  const t = one("SELECT COUNT(*) n, COALESCE(SUM(phone<>''),0) phone, COALESCE(SUM(email<>''),0) email, COALESCE(SUM(moved IS NOT NULL),0) moved FROM found"), f = countsOfAll().found; assert.deepEqual([f.n, f.phone, f.email, f.moved], [t.n, t.phone, t.email, t.moved], `all searches after: ${what}`)
}
const L = () => pick(all('SELECT id FROM leads'))?.id, K = () => pick(all('SELECT find_id, k FROM found'))
const CHANGES: Record<string, () => void> = {
  'a business added': lead, 'a business moved to another sheet': () => run('UPDATE leads SET sheet_id=? WHERE id=?', pick(S), L()), 'a business deleted': () => run('UPDATE leads SET deleted_at=? WHERE id=?', now(), L()), 'a business restored': () => run('UPDATE leads SET deleted_at=NULL WHERE id=?', L()), 'a business removed for good': () => run('DELETE FROM leads WHERE id=?', L()),
  'a business called': () => run("UPDATE leads SET attempts=attempts+1, stage='Meeting booked', lead_at=? WHERE id=?", now(), L()), 'a zip corrected': () => run("UPDATE leads SET state='TN', zip_code='37402' WHERE id=?", L()), 'an email found': () => run("UPDATE leads SET email='c@d.test', dm_name='Pat' WHERE id=?", L()), 'a phone cleared and flagged': () => run("UPDATE leads SET phone_norm='', flag='Check the phone' WHERE id=?", L()),
  'a scraped row added': found, 'a scraped row moved': () => { const r = K(); run("UPDATE found SET moved='a' WHERE find_id=? AND k=?", r.find_id, r.k) }, 'a scraped row known': () => { const r = K(); run("UPDATE found SET have='a', email='e@f.test' WHERE find_id=? AND k=?", r.find_id, r.k) }, 'a scraped row removed': () => { const r = K(); run('DELETE FROM found WHERE find_id=? AND k=?', r.find_id, r.k) }
}
for (let i = 0; i < 60; i++) { lead(); found() }

test('the remembered counts match the database after every kind of change', () => {
  same('the start'); for (const [what, change] of Object.entries(CHANGES)) for (let i = 0; i < 4; i++) { change(); same(what) }
  for (let i = 0; i < 80; i++) { const l = Array.from({ length: 1 + (i % 4) }, () => pick(Object.entries(CHANGES))); for (const [, c] of l) c(); same(l.map((x) => x[0]).join(', ')) }
})
test('a change made from the icL workspace is seen too, and icL counts its own calls', () => {
  same('before icL'); workspace.run('icl', () => { lead(); found(); run("UPDATE leads SET email='icl@b.test' WHERE id=?", L()); assert.deepEqual(plain(sheetZones()), plain(countZones())) }); same('icL added and changed businesses')
})
test('a change that is undone leaves the right counts behind', () => {
  same('before'); assert.throws(() => tx(() => { for (let i = 0; i < 5; i++) { lead(); found() } sheetZones(); sheetZones('a'); countsOfAll(); throw new Error('undo') }), /undo/); same('an undone change')
})
test('many sheets changed at once, and a sheet emptied', () => {
  for (let i = 0; i < 60; i++) { insert('sheets', { id: 'm' + i, name: 'Many ' + i, created_at: now(), updated_at: now() }); run('UPDATE leads SET sheet_id=? WHERE id=?', 'm' + i, L()) } same('60 sheets changed')
  run("DELETE FROM leads WHERE sheet_id='a'"); same('sheet a emptied'); assert.equal(sheetZones('a').size, 0); run("DELETE FROM found WHERE find_id='x'"); same('search x emptied'); assert.equal(countsOf('x').total, 0)
})
