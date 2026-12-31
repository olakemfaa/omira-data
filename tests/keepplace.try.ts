// Run after npm run build. Next and Previous on an application keep the reader at the same question. ENGINE=webkit uses the engine of Safari. Temporary database, made-up people.
import { chromium, webkit } from 'playwright-core'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-place-')), shots = process.env.SHOTS, safari = process.env.ENGINE === 'webkit'; if (shots) mkdirSync(shots, { recursive: true })
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts'), { closeDb, insert, now, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts')
const app = await build(), url = await app.listen({ host: '127.0.0.1', port: 0 }), browser = safari ? await webkit.launch() : await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
try {
  const errors: string[] = [], owner = createUser({ name: 'Olive Owner', role: 'owner', hash: 'unused', email: 'o@example.test' } as any); run("UPDATE users SET avatar='made-up', timezone='America/New_York' WHERE id=?", owner)
  const form = uuid(), items = [...Array.from({ length: 6 }, (_, i) => ({ id: 's' + i, type: 'text', label: `Short question ${i + 1}` })), ...Array.from({ length: 6 }, (_, i) => ({ id: 'w' + i, type: 'long', label: `Tell us about number ${i + 1}` })), ...Array.from({ length: 5 }, (_, i) => ({ id: 'z' + i, type: 'text', label: `Last question ${i + 1}` }))]
  insert('forms', { id: form, slug: 'place-test', title: 'Made-up application', kind: 'application', status: 'Open', items: JSON.stringify(items), settings: '{}', created_at: now(), updated_at: now() } as any)
  // Everybody writes a different amount, so the same question sits at a different height each time.
  for (let i = 0; i < 6; i++) { const id = uuid(), at = new Date(Date.now() - i * 36e5).toISOString(), A = Object.fromEntries(items.map((q, n) => [q.id, q.type === 'long' ? `Answer of person ${i}. `.repeat(1 + ((i * 7 + n * 3) % 5) * 14) : `Person ${i}`])); insert('applicants', { id, name: `Demo Person ${i}`, stage: 'New', country: 'Nigeria', form_id: form, answers: JSON.stringify(A), created_at: at, updated_at: at } as any); insert('form_responses', { id: uuid(), form_id: form, applicant_id: id, answers: JSON.stringify(A), at, updated_at: at } as any) }
  for (const phone of [false, true]) {
    const c = await browser.newContext({ serviceWorkers: 'block', ...(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 800 } }) }), tag = (safari ? 'safari-' : '') + (phone ? 'phone' : 'desk'); await c.addCookies([{ name: 'omira_session', value: openSession(owner).token, url }]); const p = await c.newPage(); p.setDefaultTimeout(9000); p.on('pageerror', (e) => errors.push(e.message))
    // A slow connection: the page is empty for a moment between two people.
    await p.route('**/api/{r/applicants/*,applicants/*/application}', async (r) => { await new Promise((ok) => setTimeout(ok, 350)); await r.continue() })
    const box = p.locator('.full-page > .lay > .body'), name = (n: number) => p.getByRole('heading', { name: `Demo Person ${n}`, exact: true }), step = async (b: string, n: number) => { await p.locator('.full-page').getByRole('button', { name: b, exact: true }).click(); await name(n).waitFor(); await p.locator('.sheet-read').waitFor(); await p.waitForTimeout(250) }
    const top = (q: string) => p.evaluate((k) => Math.round(document.querySelector(`[data-q="${k}"]`)!.getBoundingClientRect().top - document.querySelector('.full-page > .lay > .body')!.getBoundingClientRect().top), q), at = () => box.evaluate((e) => Math.round(e.scrollTop))
    const put = async (q: string, y: number) => { await p.evaluate(([k, d]: any) => { const b = document.querySelector('.full-page > .lay > .body')!; b.scrollTop += document.querySelector(`[data-q="${k}"]`)!.getBoundingClientRect().top - b.getBoundingClientRect().top - d }, [q, y]); await p.waitForTimeout(60) }
    await p.goto(url + '/r/applicants'); await p.getByText('Demo Person 0').first().click(); if (phone && !(await p.locator('.full-page').count())) await p.getByRole('button', { name: 'Open', exact: true }).first().click(); await name(0).waitFor(); await p.locator('.sheet-read').waitFor(); await p.waitForTimeout(300)
    await step('Next', 1); assert.equal(await at(), 0, 'from the top, the next one opens at the top'); await step('Previous', 0)
    // One written answer in the middle of the screen: it stays there through everybody, and back again.
    const mid = Math.round((await box.evaluate((e) => e.clientHeight)) / 2) - 20; await put('w3', mid); await p.waitForTimeout(100); const y0 = await top('w3'); assert.ok(Math.abs(y0 - mid) <= 2, `could not scroll there: ${y0}`); const seen: number[] = []; await shotOf(tag + '-before')
    for (let n = 1; n < 6; n++) { await step('Next', n); seen.push(await top('w3')) } await shotOf(tag + '-after'); for (let n = 4; n >= 0; n--) { await step('Previous', n); seen.push(await top('w3')) }
    assert.ok(seen.every((y) => Math.abs(y - y0) <= 2), `${tag}: the question moved: ${y0} -> ${seen}`)
    // Three quick presses while the next one is still loading.
    for (let k = 0; k < 3; k++) await p.locator('.full-page').getByRole('button', { name: 'Next', exact: true }).click(); await name(3).waitFor(); await p.locator('.sheet-read').waitFor(); await p.waitForTimeout(250); assert.ok(Math.abs((await top('w3')) - y0) <= 2, 'quick presses lose the place')
    // Scrolling to another question makes that the new place, and nothing pulls the page back.
    await put('w1', mid); const y1 = await top('w1'); await p.waitForTimeout(500); assert.ok(Math.abs((await top('w1')) - y1) <= 2, 'it was pulled back'); await step('Next', 4); assert.ok(Math.abs((await top('w1')) - y1) <= 2, 'the new place is kept')
    // At the very end it stays at the very end.
    await box.evaluate((e) => { e.scrollTop = e.scrollHeight }); await step('Previous', 3); assert.ok(await box.evaluate((e) => e.scrollHeight - e.clientHeight - e.scrollTop <= 3), 'the end stays the end'); await c.close()
    async function shotOf(n: string) { if (shots) await p.screenshot({ path: join(shots, n + '.png') }) }
  }
  assert.deepEqual(errors, []); console.log(`keeping the place (${safari ? 'Safari engine' : 'Edge'}): PASS`)
} finally { await browser.close(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) }
