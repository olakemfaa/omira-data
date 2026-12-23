// Run after npm run build. The real "Finish your profile" photo step, in a real browser, under the real CSP.
// It proves the bug (a data: URL fetch is blocked by connect-src, so "Save and go on" failed with "Failed to fetch")
// is gone, and that the photo really reaches the server. Temporary database, a made-up new team member, no internet.
import { chromium, type Page } from 'playwright-core'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-face-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts'), { closeDb, insert, now, run, uuid, one } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { GRANTS } = await import('../shared/schema.ts'), { settle } = await import('./ready.ts')
const real = globalThis.fetch; globalThis.fetch = ((u: any, o: any) => (/^https?:\/\/(127\.0\.0\.1|localhost)/.test(String(u?.url ?? u)) ? real(u, o) : Promise.reject(new Error('no internet in this test')))) as any
const app = await build(), url = await app.listen({ host: '127.0.0.1', port: 0 })
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium', headless: true, args: ['--no-sandbox'] })

const ok: string[] = [], fail: string[] = []
const check = (good: boolean, msg: string) => { (good ? ok : fail).push(msg) }
try {
  // An owner so the one-time "create the main admin" setup screen is behind us.
  const owner = createUser({ name: 'Olive Owner', role: 'owner', hash: 'unused', email: 'olive@face.test' } as any)
  run("UPDATE users SET avatar='x', timezone='America/New_York', grants=? WHERE id=?", JSON.stringify((GRANTS as any).owner), owner)
  // A newly approved appointment setter with a staff record and no photo. Country is not Nigeria, so the only thing missing is the picture.
  const id = createUser({ name: 'Favour Test', role: 'setter', hash: 'unused', email: 'favour@face.test' } as any)
  run("UPDATE users SET avatar=NULL, timezone='Africa/Lagos', grants=? WHERE id=?", JSON.stringify((GRANTS as any).setter), id)
  insert('staff' as any, { id: uuid(), user_id: id, name: 'Favour Test', job_title: 'Appointment setter', status: 'Working', kind: 'Omira staff', country: 'United States', pay_ngn: 150000, created_at: now(), updated_at: now() } as any)
  settle()
  run('UPDATE staff SET photo=NULL WHERE user_id=?', id) // after settle(), which backfills a placeholder; a brand-new member has no picture yet
  check(!one<any>('SELECT photo FROM staff WHERE user_id=?', id)?.photo, 'the test member starts with no photo')

  // The server really is sending the strict policy that caused the bug.
  const head = await real(url + '/', { redirect: 'manual' } as any), csp = head.headers.get('content-security-policy') ?? ''
  check(/connect-src 'self'/.test(csp) && !/connect-src[^;]*data:/.test(csp), 'the page is served with the strict connect-src that blocks a data: URL fetch')

  const c = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, colorScheme: 'dark', timezoneId: 'America/New_York' })
  await c.route('**/*', (r) => (r.request().url().startsWith(url + '/') || /^(blob|data):/.test(r.request().url()) ? r.continue() : r.abort()))
  await c.addCookies([{ name: 'omira_session', value: openSession(id).token, url }])
  const page: Page = await c.newPage()
  const errors: string[] = [], toasts: string[] = []; let avatarStatus = 0
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|data:image/.test(m.text())) errors.push('console: ' + m.text().slice(0, 160)) }) // the data:image CSP error below is our own deliberate probe
  page.on('response', (r) => { if (new URL(r.url()).pathname === '/api/me/avatar') avatarStatus = r.status() })

  await page.goto(url + '/', { waitUntil: 'networkidle' })
  await page.waitForSelector('text=Finish your profile', { timeout: 15_000 })
  check(await page.locator('text=Finish your profile').first().isVisible(), 'a new team member is sent to "Finish your profile"')
  check(await page.getByText('One thing is missing').isVisible(), 'only the profile picture is being asked for')

  // What the old code did: fetch the data: URL. Under this page\'s CSP the browser blocks it, which is exactly the "Failed to fetch" users saw.
  const madeUp = 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
  const oldWay = await page.evaluate(async (d) => { try { await fetch(d); return 'allowed' } catch (e: any) { return String(e?.message || e) } }, madeUp)
  check(/Failed to fetch/i.test(oldWay), `the old fetch(data:) is blocked by CSP here (${oldWay})`)

  // A real picture, made in the browser so it passes the "shows your face" checks (big enough, not blank, not dark).
  const shot = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 300; const x = c.getContext('2d')!; const g = x.createLinearGradient(0, 0, 300, 300); g.addColorStop(0, '#3a6'); g.addColorStop(1, '#eee'); x.fillStyle = g; x.fillRect(0, 0, 300, 300); x.fillStyle = '#222'; x.beginPath(); x.arc(150, 130, 55, 0, 7); x.fill(); return c.toDataURL('image/jpeg', 0.9).split(',')[1] })
  await page.setInputFiles('input[aria-label="Choose a picture of your face"]', { name: 'me.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(shot, 'base64') })
  await page.waitForSelector('.face-pic.has img', { timeout: 10_000 })
  check(true, 'the chosen picture is accepted and shown as a preview')

  await page.getByRole('button', { name: 'Save and go on' }).click()
  // Success: the gate goes away (the app re-reads the session and there is nothing left to do).
  await page.waitForFunction(() => !document.body.textContent?.includes('Finish your profile'), { timeout: 15_000 }).catch(() => {})

  check(!toasts.some((t) => /Failed to fetch/i.test(t)) && !errors.some((e) => /Failed to fetch/i.test(e)), 'no "Failed to fetch" anywhere after saving')
  check(avatarStatus === 200, `the photo was accepted by the server (POST /api/me/avatar -> ${avatarStatus || 'no request seen'})`)
  check(!(await page.getByText('Finish your profile').isVisible().catch(() => false)), 'the team member is let into the app after saving')
  const u = one<any>('SELECT avatar FROM users WHERE id=?', id), st = one<any>('SELECT photo FROM staff WHERE user_id=?', id)
  check(!!u?.avatar, 'the picture is saved on the account')
  check(!!st?.photo && st.photo === u?.avatar, 'the staff record points at the same picture')
  check(errors.length === 0, errors.length ? 'page errors: ' + errors.join(' | ') : 'no page errors during the whole flow')
} finally {
  await browser.close(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true })
}
console.log('\nPASS:\n  ' + ok.join('\n  '))
if (fail.length) { console.log('\nFAIL:\n  ' + fail.join('\n  ')); process.exit(1) }
console.log('\nAll ' + ok.length + ' checks passed.')
