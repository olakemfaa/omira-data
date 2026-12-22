// Run after npm run build. The bar on every page: closing it, and calling with one press. Temporary database, made-up people, no internet and no real calls.
import { chromium } from 'playwright-core'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-bar-')), shots = process.env.SHOTS
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts'), { closeDb, insert, now, one, uuid, run } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { GRANTS } = await import('../shared/schema.ts')
const app = await build(), url = await app.listen({ host: '127.0.0.1', port: 0 }), browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
const errors: string[] = [], ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
async function open(id: string, width: number, height: number, scheme: 'dark' | 'light') {
  const c = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, reducedMotion: 'reduce', colorScheme: scheme, timezoneId: 'America/New_York' })
  await c.route('**/*', (r) => (r.request().url().startsWith(url + '/') || /^(blob|data):/.test(r.request().url()) ? r.continue() : r.abort()))
  // The page is told a phone window takes the call, so nothing on this computer dials.
  await c.route('**/api/call/start', async (r) => { const a = await r.fetch(), j = await a.json(); await r.fulfill({ response: a, json: a.ok() ? { ...j, provider: 'zoom' } : j }) })
  await c.addCookies([{ name: 'omira_session', value: openSession(id).token, url }]); const p = await c.newPage(); p.setDefaultTimeout(15_000); p.on('pageerror', (e) => errors.push(e.message)); p.on('response', (r) => { if (r.status() >= 500) errors.push(r.status() + ' ' + r.url()) }); return p
}
const shot = async (p: any, name: string) => { if (shots) { await p.waitForTimeout(400); await p.screenshot({ path: join(shots, `bar-${name}.png`) }) } }
const fits = async (p: any, what: string) => assert.deepEqual(await p.evaluate(() => { const bad: string[] = []; for (const r of document.querySelectorAll('.must-row')) { const b = r.getBoundingClientRect(); for (const x of r.querySelectorAll('b, small, .btn, .alert-x, .link')) { const e = x.getBoundingClientRect(); if (e.right > b.right + 1 || e.bottom > b.bottom + 1 || e.top < b.top - 1) bad.push(x.textContent || 'the X') } const X = r.querySelector('.alert-x')?.getBoundingClientRect(); if (X) for (const x of r.querySelectorAll('b, small, .btn, .link')) { const e = x.getBoundingClientRect(); if (e.right > X.left + 1 && e.left < X.right - 1 && e.bottom > X.top + 1 && e.top < X.bottom - 1) bad.push('the X covers ' + x.textContent) } } if (document.documentElement.scrollWidth > innerWidth + 1) bad.push('the page'); return bad }), [], what)
try {
  const make = (name: string, role: string) => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET timezone='America/New_York', avatar='made-up', grants=? WHERE id=?", JSON.stringify((GRANTS as any)[role]), id); return id }
  let n = 0; const lead = (name: string, x: any = {}) => { const id = uuid(), p = '20155502' + String(10 + n++); insert('leads', { id, business_name: name, phone: p, phone_norm: p, state: 'CA', stage: 'New lead', attempts: 0, created_at: now(), updated_at: now(), ...x }); return id }
  const promise = (who: string, l: string, min: number) => { const id = uuid(); insert('followups', { id, due_at: ago(min), lead_id: l, reason: 'Asked to call back about pricing', owner_id: who, status: 'Open', timezone: 'America/Los_Angeles', created_at: now(), updated_at: now() }); return id }
  make('First Owner', 'owner')
  await Promise.all(([['desk', 1440, 950, 'dark'], ['phone', 390, 844, 'light']] as const).map(async ([kind, w, h, scheme]) => {
    // Admins see each other's setters here, so each run looks only for its own names.
    const boss = make('Olive ' + kind, 'admin'), quinn = make(`Quinn ${kind} Longname Caller`, 'setter'), a = lead(`${kind} Oak Print and Sign`), b = lead(`${kind} Elm Print`), fa = promise(quinn, a, 200), fb = promise(quinn, b, 90)
    const p = await open(boss, w, h, scheme), bar = p.getByRole('region', { name: 'Needs doing now' }), late = bar.getByText(`Quinn ${kind} Longname Caller has`), row = bar.locator('.must-row').filter({ hasText: `Quinn ${kind}` })
    // On a phone several messages fold into one line, and pressing it shows them all.
    const unfold = async () => { const line = p.locator('.must-fold'); await late.or(line).first().waitFor(); if (await line.count()) await line.click() }
    await p.goto(url + '/'); await unfold(); await late.waitFor(); await fits(p, 'The admin bar, ' + kind); await shot(p, 'admin-' + kind)
    await row.getByRole('button', { name: 'Close this message' }).click(); await late.waitFor({ state: 'detached' }); await p.goto(url + '/r/leads'); await p.getByRole('heading').first().waitFor(); await p.waitForTimeout(700); if (await p.locator('.must-fold').count()) await p.locator('.must-fold').click(); assert.equal(await late.count(), 0, 'it stays closed'); assert.equal(one('SELECT status FROM followups WHERE id=?', fa)!.status, 'Open')
    const extra = promise(quinn, lead(`${kind} Fir Print`), 45); await p.reload(); await unfold(); await late.waitFor(); run('UPDATE followups SET deleted_at=? WHERE id=?', now(), extra)
    // The setter: no X, and pressing the message calls the business that has waited longest.
    const s = await open(quinn, w, h, scheme), own = s.getByRole('region', { name: 'Needs doing now' }), call = own.getByRole('button', { name: /^Call .* now/ }); await s.goto(url + '/'); await call.waitFor(); assert.match(await own.innerText(), new RegExp(`2 callbacks are late. Call ${kind} Oak Print and Sign first`)); assert.equal(await own.getByRole('button', { name: 'Close this message' }).count(), 0); await fits(s, 'The setter bar, ' + kind); await shot(s, 'setter-' + kind)
    const box = (await own.locator('.must-row.press').first().boundingBox())!; await s.mouse.click(box.x + 6, box.y + 6) // the very corner of the message, not the button
    const dock = s.getByRole('region', { name: 'Phone' }); await dock.getByText('Calling').first().waitFor(); assert.match(await dock.innerText(), new RegExp(`${kind} Oak Print and Sign`)); assert.equal(one('SELECT COUNT(*) n FROM calls WHERE user_id=? AND lead_id=?', quinn, a)!.n, 1)
    await own.getByText(`You called ${kind} Oak Print and Sign. What happened?`).waitFor(); await call.filter({ hasText: `${kind} Elm Print` }).waitFor(); assert.equal(await own.getByRole('button', { name: 'Close this message' }).count(), 0); await fits(s, 'During the call, ' + kind); await shot(s, 'calling-' + kind)
    await dock.getByRole('button', { name: 'They answered' }).click(); await dock.getByRole('button', { name: 'Call ended' }).click(); await dock.getByRole('button', { name: 'Result' }).waitFor(); await s.reload(); await own.getByText('What happened?').waitFor(); await shot(s, 'result-' + kind)
    await dock.waitFor(); await dock.getByRole('button', { name: 'Make the phone small' }).click(); await own.getByRole('button', { name: /Finish the call/ }).click(); await dock.getByRole('button', { name: 'Result' }).click(); await s.getByRole('dialog').last().getByText('Not interested', { exact: true }).click(); await s.getByRole('button', { name: 'Save the result' }).click()
    await own.getByText('What happened?').waitFor({ state: 'detached' }); assert.equal(one('SELECT status FROM followups WHERE id=?', fa)!.status, 'Done'); await own.getByText(`Callback late: ${kind} Elm Print`).waitFor()
    // With the keyboard, and nobody answers: it stays open for later, and the bar is gone until then.
    await call.focus(); await s.keyboard.press('Enter'); await dock.getByRole('button', { name: 'Nobody answered' }).click(); await own.waitFor({ state: 'detached' }); { const x = one('SELECT status, due_at FROM followups WHERE id=?', fb)! as any; assert.equal(x.status, 'Open'); assert.ok(new Date(x.due_at) > new Date(), 'it stays open and comes back later') } await shot(s, 'done-' + kind)
    // One without a number opens instead of calling.
    promise(quinn, lead(`${kind} No Phone`, { phone: null, phone_norm: '' }), 30); await s.reload(); await own.getByText(`Callback late: ${kind} No Phone`).waitFor(); await own.getByRole('link', { name: 'Open' }).click(); await s.waitForURL(/followups/); await fits(s, 'Without a number, ' + kind); await shot(s, 'nophone-' + kind)
    await p.context().close(); await s.context().close()
  }))
  assert.deepEqual(errors, []); console.log('PASS alertbar')
} finally { await browser.close(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) }
