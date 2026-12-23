// Run after npm run build. Opens pop-ups in WebKit, the engine of Safari, at iPhone size, and checks that each one can be seen whole and pressed.
// Needs the free test browser once: npx playwright-core install webkit (PLAYWRIGHT_BROWSERS_PATH says where). ENGINE=edge runs the same in Edge.
// Temporary database, made-up people, no internet.
import { chromium, webkit } from 'playwright-core'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-safari-')), shots = process.env.SHOTS; if (shots) mkdirSync(shots, { recursive: true })
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'fatal' })
const { build } = await import('../server/main.ts'), { closeDb, insert, now, one, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { GRANTS } = await import('../shared/schema.ts')
const app = await build(), url = await app.listen({ host: '127.0.0.1', port: 0 }), browser = process.env.ENGINE === 'edge' ? await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' }) : await webkit.launch()
const bad: string[] = [], st = { created_at: now(), updated_at: now() }
try {
  const make = (name: string, role: string, job: string) => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any), sid = uuid(); run("UPDATE users SET avatar='made-up', timezone='America/New_York', grants=? WHERE id=?", JSON.stringify((GRANTS as any)[role]), id); insert('staff', { id: sid, user_id: id, name, job_title: job, pay_ngn: 150000, tier: 'Agent', status: 'Working', kind: 'Omira staff', ...st }); return [id, sid] as const }
  const [owner] = make('Olive Owner', 'owner', 'Founder'), [, sid] = make('Quinn Longname Caller', 'setter', 'Executive Assistant')
  const c = await browser.newContext({ viewport: { width: 393, height: 760 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: 'dark' }); await c.addCookies([{ name: 'omira_session', value: openSession(owner).token, url }])
  await c.route('**/*', (r) => (r.request().url().startsWith(url + '/') || /^(blob|data):/.test(r.request().url()) ? r.continue() : r.abort()))
  const p = await c.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => bad.push(e.message))
  const look = async (name: string) => {
    await p.waitForTimeout(450); if (shots) await p.screenshot({ path: join(shots, name + '.png') })
    const x = await p.evaluate(() => { const d = [...document.querySelectorAll('dialog[open]:not(.rc-layer)')].at(-1); if (!d) return null; const R = (e: Element | null) => { const b = e?.getBoundingClientRect(); return b && [b.left, b.top, b.width, b.height].map(Math.round) }, wrong: string[] = [], b = d.getBoundingClientRect(), body = d.querySelector('.lay > .body')!, foot = [...d.querySelectorAll('.lay > footer button')], x = d.querySelector('.lay > header [aria-label=Close]')
      const seen = (e: Element) => { const r = e.getBoundingClientRect(), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!h && (e.contains(h) || h.contains(e) && d.contains(h)) && r.bottom <= innerHeight + 1 && r.top >= -1 }
      if (b.height < 120) wrong.push('squashed'); if (Math.abs(b.height - d.querySelector('.lay')!.getBoundingClientRect().height) > 3) wrong.push('box and content differ in height'); if (body.clientHeight < Math.min(60, body.scrollHeight)) wrong.push('the middle is gone'); if (!x || !seen(x)) wrong.push('no close'); for (const f of foot) if (!seen(f)) wrong.push('cannot reach ' + (f as any).innerText); if (d.scrollWidth > d.clientWidth + 1) wrong.push('sideways'); const cs = getComputedStyle(d) as any, back = getComputedStyle(d, '::backdrop') as any; for (const [n, c] of [['box', cs], ['backdrop', back]] as const) if (![c.backdropFilter, c.webkitBackdropFilter].every((v: any) => !v || v === 'none')) wrong.push(n + ' still has blur'); if (/rgba\(.+, 0?\.\d+\)|transparent|rgba\(0, 0, 0, 0\)/.test(cs.backgroundColor) || cs.backgroundImage !== 'none') wrong.push('see-through ' + cs.backgroundColor)
      return { title: d.querySelector('h2')?.textContent, box: R(d), lay: R(d.querySelector('.lay')), head: R(d.querySelector('.lay > header')), body: R(body), foot: R(d.querySelector('.lay > footer')), wrong } })
    console.log(name, JSON.stringify(x)); if (!x) bad.push(name + ' did not open'); else if (x.wrong.length) bad.push(`${name}: ${x.wrong.join(', ')}`); return x
  }
  await p.goto(url + '/r/staff/' + sid); await p.locator('dialog.side').waitFor(); await look('person')
  await p.locator('dialog.side .card').filter({ hasText: 'Monthly salary' }).getByRole('button', { name: 'Change', exact: true }).tap(); await look('salary')
  const box = p.locator('dialog.dlg'); if (await box.count()) { await box.locator('input').first().fill('160000').catch((e) => bad.push('typing: ' + String(e).slice(0, 80))); await box.getByRole('button', { name: 'Save' }).tap().catch((e) => bad.push('Save: ' + String(e).slice(0, 80))); await p.waitForTimeout(500); if (one('SELECT pay_ngn FROM staff WHERE id=?', sid)!.pay_ngn !== 160000) bad.push('the salary was not saved') }
  for (const [name, path] of [['task', '/r/tasks'], ['lead', '/r/leads'], ['meeting', '/r/meetings'], ['proposal', '/r/proposals'], ['client', '/r/clients'], ['member', '/r/staff'], ['approved', '/r/approved_vas']] as const) {
    await p.goto(url + path); const b = p.locator('#main').getByRole('button', { name: /^Add / }).first(); await b.waitFor(); await b.tap(); await look('add-' + name)
  }
  for (const [name, path, button] of [['followup', '/r/followups', 'Change who, when and the messages'], ['permissions', '/r/staff/' + sid, 'Permissions'], ['personalize', '/me', 'Personalize'], ['rate', '/r/staff', 'Change rate'], ['customize', '/', 'Customize']] as const) try { await p.goto(url + path); if (path.includes(sid)) await p.locator('dialog.side').waitFor(); await p.locator(path.includes(sid) ? 'dialog.side' : 'body').getByRole('button', { name: button, exact: true }).first().tap(); await look(name) } catch (e) { bad.push(name + ' ' + String(e).slice(0, 120)) }
  console.log(bad.length ? 'WRONG\n  ' + bad.join('\n  ') : 'PASS every pop-up can be seen and pressed'); assert.equal(bad.length, 0)
} finally { await browser.close(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) }
