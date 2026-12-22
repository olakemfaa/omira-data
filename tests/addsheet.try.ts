// Run after npm run build. Searching for something there is a sheet for adds what is new to that sheet. Temporary database, made-up businesses, no internet.
import { chromium } from 'playwright-core'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-add-')), shots = process.env.SHOTS
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts')
const { all, closeDb, insert, now, one, uuid } = await import('../server/db.ts')
const { createUser, openSession } = await import('../server/auth.ts')
{ const cache = join(dir, 'finder'), P = (f: string) => join(cache, f).replace(/\\/g, '/'); mkdirSync(cache, { recursive: true }); const { DuckDBInstance } = await import('@duckdb/node-api'), db = await DuckDBInstance.create(':memory:'), c = await db.connect()
  const line = (i: number, name: string) => `('${name}','plumbing',NULL,0.9,'open',['${name.toLowerCase().replace(/[^a-z]/g, '')}.test'],['+1201555${2100 + i}'],['info@${name.toLowerCase().replace(/[^a-z]/g, '')}.test'],NULL,NULL,'${i} Main St','${['Newark', 'Trenton', 'Camden', 'Paterson'][i % 4]}','07102',-74.17,40.73)`
  await c.run(`COPY (SELECT * FROM (VALUES ${['Oak Plumbing', 'Elm Plumbing', 'Pine Plumbing', 'Birch Plumbing', 'Cedar Plumbing', 'Maple Plumbing', 'Willow Plumbing', 'Aspen Plumbing'].map((n, i) => line(i, n)).join(',')}) t(name,cat,alt,sure,open,websites,phones,emails,socials,brand,address,town,zip,lon,lat)) TO '${P('map_NJ.parquet')}' (FORMAT parquet)`)
  await c.run(`COPY (SELECT * FROM (VALUES ('Oak Plumbing Inc',['Business and Professional Services > Home Improvement Service > Plumber'],'(201) 555-2100',NULL,NULL,NULL,'oakplumbing','1 Main Street','Newark','07102',-74.17,40.73,'2024-05-01')) t(name,cats,tel,website,email,fb,ig,address,town,zip,lon,lat,seen)) TO '${P('fsq_NJ.parquet')}' (FORMAT parquet)`); c.closeSync(); db.closeSync() }
const app = await build(), url = await app.listen({ host: '127.0.0.1', port: 0 })
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
try {
  const errors: string[] = [], owner = createUser({ name: 'Olive Owner', role: 'owner', hash: 'unused', email: uuid() + '@example.test' }), sheet = uuid()
  insert('sheets', { id: sheet, name: 'Plumber (NJ)', state: 'NJ', industry: 'Plumbing', created_by: owner, created_at: now(), updated_at: now() })
  // Two are there already: one with the same phone under another name, one with the same name and town but another phone.
  for (const [i, x] of [{ business_name: 'Oak Drains and More', phone: '(201) 555-2100', phone_norm: '2015552100', town: 'East Orange' }, { business_name: 'Elm Plumbing LLC', phone: '(201) 555-9999', phone_norm: '2015559999', town: 'Trenton' }].entries()) insert('leads', { id: uuid(), ...x, state: 'NJ', sheet_id: sheet, row_no: i + 1, stage: 'New lead', attempts: 0, created_at: now(), updated_at: now() })
  const context = async (width: number, height: number) => { const c = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, reducedMotion: 'reduce' }); await c.route('**/*', (r) => (r.request().url().startsWith(url + '/') || /^(blob|data):/.test(r.request().url()) ? r.continue() : r.abort())); await c.addCookies([{ name: 'omira_session', value: openSession(owner).token, url }]); const p = await c.newPage(); p.setDefaultTimeout(15_000); p.on('pageerror', (e) => errors.push(p.url() + ' ' + e.message)); p.on('response', (r) => { if (r.status() >= 500) errors.push(r.status() + ' ' + r.url()) }); return p }
  const shot = async (p: any, name: string) => { if (shots) { await p.waitForTimeout(400); await p.screenshot({ path: join(shots, name + '.png') }) } }, fits = async (p: any, what: string) => assert.ok(await p.evaluate(() => { const m = document.getElementById('main')!; return m.scrollWidth <= m.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1 }), what + ' scrolls sideways')
  const ask = async (p: any) => { await p.goto(url + '/data/finder'); await p.getByLabel('What should it find?').fill('plumbers in New Jersey'); await p.getByText('You already have a sheet for this.').waitFor(); await p.getByRole('button', { name: 'Find them' }).click(); const d = p.locator('dialog'); await d.getByText('You already have this sheet').waitFor(); return d }

  const p = await context(1440, 950), d = await ask(p); await shot(p, 'add-ask-desk'); assert.equal(await d.getByRole('button', { name: 'Make a separate list' }).count(), 1); await d.getByRole('button', { name: 'Search and add to this sheet' }).click(); await d.waitFor({ state: 'hidden' })
  for (let i = 0; i < 160 && !one('SELECT 1 x FROM finds WHERE merged IS NOT NULL'); i++) await p.waitForTimeout(250)
  const f = one('SELECT * FROM finds')!, L = all('SELECT business_name, phone_norm FROM leads WHERE sheet_id=? AND deleted_at IS NULL ORDER BY row_no', sheet); assert.equal(f.sheet_id, sheet); assert.equal(L.length, 8, JSON.stringify(L)); assert.equal(new Set(L.map((x) => x.phone_norm)).size, 8); assert.ok(!L.some((x) => /^(Oak Plumbing|Elm Plumbing)$/.test(x.business_name)), 'the two already there are not added again'); assert.equal(one('SELECT COUNT(*) n FROM sheets')!.n, 1)
  await p.goto(url + '/data/finder/' + f.id); await p.getByText('6 new businesses added to').waitFor(); await p.getByText('2 were already there, so they were not added again.').waitFor(); await fits(p, 'The search'); await shot(p, 'add-done-desk')
  await p.goto(url + '/data/' + sheet); await p.getByText('Already in this sheet').waitFor(); await p.getByText('Franchises and big companies').waitFor(); await fits(p, 'The sheet'); await shot(p, 'add-sheet-desk'); await p.getByRole('button', { name: 'See everything it found' }).click(); await p.waitForURL(/data\/finder\/.*show=all/)

  // The same on a phone, twice in a row: nothing is added again.
  const m = await context(390, 844), dm = await ask(m); await shot(m, 'add-ask-phone'); assert.ok(await dm.evaluate((x: any) => x.scrollWidth <= x.clientWidth + 1), 'the pop-up fits a phone'); await dm.getByRole('button', { name: 'Search and add to this sheet' }).click(); await dm.waitFor({ state: 'hidden' })
  for (let i = 0; i < 160 && Number(one('SELECT COUNT(*) n FROM finds WHERE merged IS NOT NULL')!.n) < 2; i++) await m.waitForTimeout(250); assert.equal(one('SELECT COUNT(*) n FROM leads WHERE sheet_id=? AND deleted_at IS NULL', sheet)!.n, 8); const f2 = one('SELECT id FROM finds ORDER BY created_at DESC LIMIT 1')!
  await m.goto(url + '/data/finder/' + f2.id); await m.getByText('0 new businesses added to').waitFor(); await fits(m, 'The search on a phone'); await shot(m, 'add-done-phone'); await m.goto(url + '/data/' + sheet); await m.getByText('Already in this sheet').waitFor(); await fits(m, 'The sheet on a phone'); await shot(m, 'add-sheet-phone')
  // Run again asks the same question, and a separate list can still be made. Moving it starts on the sheet that is there.
  await p.goto(url + '/data/finder/' + f.id); await p.getByRole('button', { name: 'More', exact: true }).click(); await p.getByText('Run again').click(); await p.getByText('You already have a sheet for this').waitFor(); await shot(p, 'add-again-desk'); await p.getByRole('button', { name: 'Make a separate list' }).click(); await p.waitForURL((u: URL) => !u.pathname.endsWith(f.id))
  assert.deepEqual(errors, []); console.log('adding to a sheet passed')
} finally { await browser.close(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) }
