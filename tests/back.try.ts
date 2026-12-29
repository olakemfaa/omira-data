// Run after npm run build. The Back button on every page, and closing the update message. Isolated browser profile and temporary database.
import { chromium } from 'playwright-core'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-back-')), shots = process.env.SHOTS
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'error', PUBLIC_URL: '', SETUP_CODE: '' })
const { build } = await import('../server/main.ts')
const { closeDb, insert, now, run, uuid } = await import('../server/db.ts')
const { stopFinds } = await import('../server/finder.ts')
const app = await build(), url = await app.listen({ host: '127.0.0.1', port: 0 })
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
try {
  const account = { email: 'owner@example.test', password: 'test password for fake data 284' }
  const open = async (width: number, height: number) => { const c = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height } }); await c.route('**/*', (r) => (r.request().url().startsWith(url + '/') ? r.continue() : r.abort())); return c }
  const desk = await open(1440, 900); assert.equal((await desk.request.post(url + '/api/setup', { data: { name: 'Demo Owner', ...account } })).status(), 200)
  const errors: string[] = [], tab = async (c: typeof desk) => { const p = await c.newPage(); p.setDefaultTimeout(10_000); p.on('pageerror', (e) => errors.push(p.url() + ' ' + e.message)); p.on('response', (r) => { if (r.status() >= 500) errors.push(r.status() + ' ' + r.url()) }); return p }
  for (let i = 0; i < 60; i++) insert('sheets', { id: 's' + i, name: `Sample ${String(i).padStart(2, '0')} (RI)`, industry: 'Sample', state: 'RI', created_at: now(), updated_at: now() })
  const report = (id: string, title: string, at: string, done: string | null) => insert('update_runs', { id, title, scope: 'one', created_by: null, created_at: at, done_at: done, totals: done ? JSON.stringify({ added: 68, emails: 58, names: 12, phones: 68 }) : null })
  report('old', 'Update of Sample 01 (RI)', new Date(Date.now() - 9e6).toISOString(), new Date(Date.now() - 8e6).toISOString()); report('new', 'Update of Sample 02 (RI)', new Date(Date.now() - 6e6).toISOString(), new Date(Date.now() - 5e6).toISOString())

  const p = await tab(desk), back = p.getByRole('button', { name: 'Back to the previous screen' }), x = p.locator('.alert').filter({ hasText: 'Update of Sample' }).getByRole('button', { name: 'Close this message' }), at = async (path: string) => { await p.waitForURL(url + path); await p.locator('#main').waitFor() }
  const top = () => p.evaluate(() => document.getElementById('main')!.scrollTop)

  // Back: hidden on a dashboard opened first, then one screen at a time, with the scroll position kept.
  await p.goto(url + '/'); await p.locator('.top').waitFor(); assert.equal(await back.count(), 0, 'nothing to go back to')
  const inside = (to: string) => p.evaluate((t) => { const a = document.querySelector<HTMLAnchorElement>(`a[href="${t}"]`); if (!a) throw new Error('No link to ' + t); a.click() }, to)
  await p.locator('.rail').getByRole('button', { name: 'Data' }).click(); await inside('/data'); await at('/data'); await p.getByText('Sample 59 (RI)').waitFor()
  if (shots) await p.screenshot({ path: join(shots, 'desk-before.png') })
  await p.evaluate(() => { document.getElementById('main')!.scrollTop = 900 }); await p.waitForTimeout(100); const was = await top(); assert.ok(was > 300, 'the page scrolls')
  await inside('/data/s59'); await at('/data/s59'); await p.waitForTimeout(200); assert.equal(await top(), 0)
  await p.reload(); await back.click(); await at('/data'); await p.waitForFunction((y) => Math.abs(document.getElementById('main')!.scrollTop - y) < 5, was)
  await back.click(); await at('/'); assert.equal(await back.count(), 0)
  // Opened straight from a link: Back goes to the page above, and never leaves the app or loops.
  const q = await tab(desk), qb = q.getByRole('button', { name: 'Back to the previous screen' })
  await q.goto(url + '/data/updates/new'); for (const to of ['/data/updates', '/data', '/']) { await qb.click(); await q.waitForURL(url + to) } assert.equal(await qb.count(), 0); await q.close()

  // Closing the message: gone here, after a reload and on another device. The reports are still in the menu.
  await p.goto(url + '/data'); await p.getByText('Update of Sample 02 (RI) finished').waitFor(); const saved = p.waitForResponse((r) => r.url().endsWith('/api/me') && r.request().method() === 'PATCH'); await x.click(); assert.equal((await saved).status(), 200); assert.equal(await x.count(), 0)
  await p.reload(); await p.getByText('Sample 59 (RI)').waitFor(); await p.waitForTimeout(300); assert.equal(await p.getByText('Update of Sample').count(), 0, 'stays closed, and the older one does not take its place')
  await p.getByRole('button', { name: 'More', exact: true }).first().click(); await p.getByRole('button', { name: 'Update reports' }).or(p.getByRole('menuitem', { name: 'Update reports' })).first().click(); await at('/data/updates'); await p.getByText('Update of Sample 01 (RI)').waitFor()
  const phone = await open(390, 844); assert.equal((await phone.request.post(url + '/api/login', { data: { email: account.email, username: account.email, login: account.email, password: account.password } })).status(), 200)
  const m = await tab(phone); await m.goto(url + '/data'); await m.getByText('Sample 59 (RI)').waitFor(); await m.waitForTimeout(300); assert.equal(await m.getByText('Update of Sample').count(), 0, 'closed on the phone too')
  // A new update shows, can be closed while it runs, and shows once more when it is finished.
  report('live', 'Update of Sample 03 (RI)', now(), null); await m.reload(); const mx = m.locator('.alert').filter({ hasText: 'Update of Sample' }).getByRole('button', { name: 'Close this message' }); await mx.click(); await m.waitForTimeout(400); await m.reload(); await m.getByText('Sample 59 (RI)').waitFor(); assert.equal(await mx.count(), 0)
  run("UPDATE update_runs SET done_at=?, totals='{\"added\":3}' WHERE id='live'", now()); await m.reload(); await m.getByText('Update of Sample 03 (RI) finished').waitFor(); if (shots) await m.screenshot({ path: join(shots, 'phone.png') })

  // Every page in the menu has the button in view, and the top bar fits, on a computer and on phones.
  const menu = readFileSync(new URL('../web/src/shell.tsx', import.meta.url), 'utf8').split('export const NAV')[1]!.split('export const onPage')[0]!
  const pages = [...new Set([...menu.matchAll(/to: '(\/[^']+)'/g)].map((y) => y[1]!)), '/me', '/notifications', '/brain/library', '/data/s1', '/data/updates/new'], bad: string[] = [], queue = [...pages], widths = [1440, 1280, 1100, 390, 360]
  // Moving inside the app instead of loading each page again keeps this quick. Each page is measured at every size.
  await Promise.all([1, 2, 3].map(async () => { const t = await tab(desk); await t.goto(url + '/data'); const b = t.getByRole('button', { name: 'Back to the previous screen' }); await b.waitFor(); for (let to = queue.shift(); to; to = queue.shift()) { await t.evaluate((x) => { history.pushState({ n: 1 }, '', x); dispatchEvent(new PopStateEvent('popstate')) }, to); await t.waitForTimeout(150); await t.locator('.top-back').waitFor() // Going in or out of the Naijomi profile loads the app again.
    for (const w of widths) { await t.setViewportSize({ width: w, height: 844 }); await t.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      const r = await t.evaluate(() => { const h = document.querySelector('.top'), k = h ? [...h.children].map((c) => c.getBoundingClientRect()).filter((c) => c.width > 0) : [], y = document.querySelector('.top-back')?.getBoundingClientRect(); return { shown: !!y && y.width >= 34 && y.height >= 34, over: Math.round(Math.max(...k.map((c) => c.right)) - innerWidth), left: Math.round(Math.min(...k.map((c) => c.left))) } }); if (!r.shown || r.over > 0 || r.left < 0) bad.push(`${to} ${w}: ${JSON.stringify(r)}`)
      if (shots && to === '/data' ) await t.screenshot({ path: join(shots, `data-${w}.png`) }) } } await t.close() }))
  assert.deepEqual(bad, []); assert.deepEqual(errors, []); console.log(`Back works on ${pages.length} pages at 5 sizes, and update messages close`)
} finally { await browser.close(); stopFinds(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) }
// A connection kept open by the browser can hold the process for minutes after everything is closed.
process.exit(process.exitCode ?? 0)
