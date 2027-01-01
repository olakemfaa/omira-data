// Run after npm run build. One call's page lines up on a computer and fits a phone, and the top bar stays short. Temporary database, made-up people.
import { chromium } from 'playwright-core'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-callpage-')), shots = process.env.SHOTS
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts')
const { closeDb, insert, now, run, uuid } = await import('../server/db.ts')
const { createUser, openSession } = await import('../server/auth.ts')
const { GRANTS } = await import('../shared/schema.ts')
const { store } = await import('../server/files.ts')
const app = await build(), url = await app.listen({ host: '127.0.0.1', port: 0 })
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
try {
  const person = (name: string, role: any) => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' }); insert('staff', { id: uuid(), user_id: id, name, status: 'Working', kind: 'Omira Staff', tier: 'Agent', created_at: now(), updated_at: now() }); return id }
  const owner = person('Olive Owner', 'owner'), ada = person('Ada Okafor', 'setter'); (await import('./ready.ts')).settle(); run("UPDATE staff SET gender='Male', work_days='[\"Mon\"]', work_start='08:00', work_end='16:00', work_zone='Africa/Lagos'"); run('UPDATE users SET grants=? WHERE id=?', JSON.stringify(GRANTS.setter), ada)
  const wav = Buffer.alloc(44 + 8000); wav.write('RIFF', 0); wav.writeUInt32LE(8036, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write('data', 36); wav.writeUInt32LE(8000, 40); wav.fill(128, 44)
  const say = 'You gave your name and the company, but only after asking to be passed through to the owner.', list = ['You stated your name and the company clearly.', 'You got the name of the manager and an email.', 'You stayed friendly and closed politely.']
  const call = (title: string, lines: number, graded: boolean, x: any = {}) => { const id = uuid(); const f = store({ name: 'demo.wav', data: wav }, { resource: 'calls', recordId: id }); insert('calls', { id, title, user_id: ada, number: '2015550123', direction: 'Outbound', provider: 'upload', started_at: now(), ended_at: now(), seconds: 67, file_id: f.id, ai_state: 'done', outcome: 'Decision maker unavailable', confirmed_at: now(),
    segments: JSON.stringify(Array.from({ length: lines }, (_, i) => ({ start: i * 4, end: i * 4 + 3, text: i % 2 ? 'Could you pass me through to the owner or the manager, please?' : 'They are not here right now. Can I take a message?' }))),
    proposal: JSON.stringify({ outcome: 'Decision maker unavailable', summary: 'Reception said the owner was not in and gave an email so information could be sent.', nextStep: 'Send the email and call back in the week.', by: 'Claude' }),
    ...(graded ? { score: 65, review: JSON.stringify({ by: 'Claude', items: ['Opening', 'Following the script', 'Asking questions', 'Handling objections', 'Asking for the meeting', 'Professional manner'].map((name, i) => ({ id: 'i' + i, name, weight: 15, rating: ['good', 'weak', 'good', 'na', 'missing', 'great'][i], why: say, quote: 'What would be the best time to call back?', at: 32 })), didWell: say, improve: say, betterLine: 'Is Chuck more likely to be in on Tuesday or Thursday?', strengths: list, weaknesses: list, steps: list, nextTime: list }) } : {}), created_at: now(), updated_at: now(), ...x }); return id }
  const full = call('Demo Commercial Cleaning', 16, true), long = call('Demo Long Call', 160, true), plain = call('Demo Voicemail', 4, false), bare = call('Demo No Recording', 0, false, { file_id: null, segments: null, proposal: null, outcome: null, confirmed_at: null })
  const errors: string[] = []
  const context = async (id: string, width: number, height: number, hasTouch = false) => { const c = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, hasTouch, reducedMotion: 'reduce', colorScheme: 'dark' }); await c.route('**/*', (r) => (/^(blob|data):/.test(r.request().url()) || r.request().url().startsWith(url + '/') ? r.continue() : r.abort())); await c.addCookies([{ name: 'omira_session', value: openSession(id).token, url }]); const p = await c.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => errors.push(e.message)); return p }
  const shot = async (p: any, name: string) => { if (!shots) return; const v = p.viewportSize()!, h = await p.evaluate(() => document.getElementById('main')!.scrollHeight); await p.setViewportSize({ width: v.width, height: Math.min(7000, h + 110) }); await p.waitForTimeout(500); await p.screenshot({ path: join(shots, name + '.png') }); await p.setViewportSize(v) }
  const fits = async (p: any, what: string) => assert.ok(await p.evaluate(() => { const m = document.getElementById('main')!; return m.scrollWidth <= m.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1 }), what + ' scrolls sideways')
  const p = await context(owner, 1440, 900)
  for (const [id, name] of [[full, 'full'], [long, 'long'], [plain, 'plain'], [bare, 'bare']] as const) for (const w of [1200, 1440, 1760]) {
    await p.setViewportSize({ width: w, height: 900 }); await p.goto(url + '/sales/calls/' + id); await p.locator('.call-top').waitFor(); await p.waitForTimeout(250)
    // Both sides of the first row end together, and so do the two review cards.
    const gap = await p.evaluate(() => { const end = (e: Element) => e.lastElementChild!.getBoundingClientRect().bottom, [a, b] = [...document.querySelector('.call-top')!.children]; const k = [...(document.querySelector('.call-pair')?.children ?? [])].map((x) => x.getBoundingClientRect()); return [Math.abs(end(a!) - end(b!)), k.length > 1 && k[0]!.top === k[1]!.top ? Math.abs(k[0]!.bottom - k[1]!.bottom) : 0] })
    assert.ok(gap.every((g) => g <= 1), `${name} at ${w} is uneven: ${gap}`); await fits(p, name + ' at ' + w); if (w === 1440) await shot(p, 'call-' + name)
  }
  // The top bar holds a few buttons, and the rest are in the menu under your name.
  await p.setViewportSize({ width: 1440, height: 900 }); await p.goto(url + '/sales/calls/' + full); await p.locator('.top').waitFor()
  const bar = await p.evaluate(() => [...document.querySelectorAll('.top button, .top a')].filter((e) => (e as HTMLElement).offsetWidth > 0).length); assert.ok(bar <= 8, bar + ' buttons in the top bar')
  await p.locator('.me-pill').click(); const menu = p.getByRole('dialog', { name: 'Your menu' }); for (const t of ['Your profile', 'Refresh', 'Install app', 'Report a problem', 'Sign out']) await menu.getByRole('button', { name: t }).waitFor(); if (shots) await p.screenshot({ path: join(shots, 'call-menu.png') })
  await menu.getByRole('button', { name: 'Refresh' }).click(); await p.getByText('Up to date').waitFor(); await p.locator('.me-pill').click(); await menu.getByRole('button', { name: 'Install app' }).click(); await p.getByText('Got it').click(); await p.locator('.me-pill').click(); await menu.getByRole('button', { name: 'Report a problem' }).click(); await p.locator('dialog[open]:not(.rc-layer)').first().waitFor(); await p.keyboard.press('Escape')
  await p.locator('.crumb .my-clock').click(); await p.getByRole('listbox', { name: 'Your time zone' }).waitFor(); await p.keyboard.press('Escape')
  // Pressing a line still marks it for coaching.
  await p.locator('.call-words button').nth(3).click(); await p.getByRole('button', { name: /Request acknowledgment at 0:12/ }).waitFor()
  const g = await context(owner, 390, 844, true); await g.goto(url + '/sales/calls/' + full); await g.locator('.call-top').waitFor(); await fits(g, 'A call on a phone'); assert.equal(await g.locator('.crumb .my-clock').isVisible(), false); await shot(g, 'call-phone')
  const s = await context(ada, 1440, 900); await s.goto(url + '/sales/calls/' + full); await s.locator('.call-top').waitFor(); await fits(s, 'The call for its caller'); await shot(s, 'call-caller')
  await p.goto(url + '/'); await p.locator('.top').waitFor(); await p.waitForTimeout(600); if (shots) await p.screenshot({ path: join(shots, 'dash.png') })
  assert.deepEqual(errors, []); console.log('the call page and the top bar passed')
} finally { await browser.close(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) }
