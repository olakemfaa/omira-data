// What the two newest browser tests share: a temporary app, a browser, sign-in, pictures and "does it fit". Made-up people only.
import { chromium, webkit, type Page } from 'playwright-core'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

export async function start(name: string) {
  const dir = mkdtempSync(join(tmpdir(), `omira-${name}-`)), shots = process.env.SHOTS, safari = process.env.ENGINE === 'webkit'; if (shots) mkdirSync(shots, { recursive: true })
  Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
  const { build } = await import('../server/main.ts'), { settle } = await import('./ready.ts'), db = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts')
  const app = await build(), url = await app.listen({ host: '127.0.0.1', port: 0 }), browser = safari ? await webkit.launch() : await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
  const errors: string[] = [], st = { created_at: db.now(), updated_at: db.now() }, old = '2026-01-05T15:00:00.000Z'
  const user = (n: string, role: string, grants: any = {}) => { const id = createUser({ name: n, role, hash: 'unused', email: n.split(' ')[0]!.toLowerCase() + '@example.test' } as any), staff = db.uuid(); db.run("UPDATE users SET avatar='made-up', timezone='America/New_York', created_at=?, grants=? WHERE id=?", old, JSON.stringify(grants), id); db.insert('staff', { id: staff, user_id: id, name: n, status: 'Working', kind: 'Omira staff', ...st }); return { id, staff } }
  const context = async (o: any) => { const c = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', ...o }); await c.route('**/*', (r) => (r.request().url().startsWith(url + '/') || /^(blob|data):/.test(r.request().url()) ? r.continue() : r.abort()))
    // A pretend phone: the plain one would open the phone app of this computer, which then blocks the page.
    await c.route('**/api/dialer/dial', async (r) => { const a = await r.fetch(), j = await a.json(); await r.fulfill({ response: a, json: a.ok() ? { ...j, provider: 'zoom' } : j }) }); return c }
  const page = async (id: string | null, o: any, look = 'dark') => { const c = await context(o); if (id) await c.addCookies([{ name: 'omira_session', value: (openSession(id) as any).token, url }]); await c.addInitScript((l: string) => localStorage.setItem('look', l), look); const p = await c.newPage(); p.setDefaultTimeout(9000); p.on('pageerror', (e) => errors.push(p.url() + ' ' + e.message)); p.on('response', (r) => { if (r.status() >= 500) errors.push(r.status() + ' ' + r.url()) }); return p }
  const shot = async (p: Page, n: string, full = false) => { if (shots) { await p.waitForTimeout(300); await p.screenshot({ path: join(shots, n + '.png'), fullPage: full }) } }
  const fits = async (p: Page, what: string) => assert.deepEqual(await p.evaluate(() => { const m = document.getElementById('main') ?? document.body, d = [...document.querySelectorAll('dialog[open]')].at(-1), out: string[] = []; if (m.scrollWidth > m.clientWidth + 1) out.push('page ' + m.scrollWidth + ' > ' + m.clientWidth); if (document.documentElement.scrollWidth > innerWidth + 1) out.push('document'); if (d && d.scrollWidth > d.clientWidth + 1) out.push('box'); return out }), [], what + ' scrolls sideways')
  const state = { passed: false }, stop = async () => { if (!state.passed && shots) for (const [i, p] of browser.contexts().flatMap((c) => c.pages()).entries()) { console.error('left open:', p.url()); await p.screenshot({ path: join(shots, `fail-${i}.png`) }).catch(() => undefined) } await browser.close(); settle(); await app.close(); db.closeDb(); rmSync(dir, { recursive: true, force: true }) }
  return { ...db, dir, url, app, errors, st, user, page, shot, fits, stop, state, safari, settle, desk: { viewport: { width: 1440, height: 950 } }, phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } }
}
