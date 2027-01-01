// Run after npm run build. Clocking in and out in a real browser with a pretend camera. Temporary database, made-up people.
import { chromium } from 'playwright-core'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-clock-')), shots = process.env.SHOTS
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts')
const { closeDb, insert, one, run, uuid } = await import('../server/db.ts')
const { createUser, openSession } = await import('../server/auth.ts')
const { DateTime } = await import('../server/time.ts')
const { settle } = await import('./ready.ts')
const app = await build(), url = await app.listen({ host: '127.0.0.1', port: 0 })
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
try {
  const errors: string[] = [], at = (min: number) => DateTime.now().setZone('Africa/Lagos').plus({ minutes: min }).toFormat('HH:mm'), hours = { work_days: JSON.stringify(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']), work_start: at(-40), work_end: at(300), work_zone: 'Africa/Lagos', gender: 'Male' }
  const add = (name: string, role: any, x: any = {}) => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' }); insert('staff', { id: uuid(), user_id: id, name, status: 'Working', kind: 'Omira Staff', tier: 'Agent', job_title: role === 'setter' ? 'Appointment setter' : 'Virtual assistant', ...x }); return id }
  const vic = add('Vic Assistant', 'va', hours), cal = add('Cal Caller', 'setter', hours), may = add('May Mate', 'va'), sue = add('Sue Sees', 'va', { ...hours, work_start: at(90), work_end: at(400) }), boss = add('Olive Owner', 'owner'); settle(); run('UPDATE users SET grants=? WHERE id=?', JSON.stringify({ teamclock: 1, setterhub: 1 }), cal)
  const signin = async (id: string, width: number, height: number) => { const c = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, reducedMotion: 'reduce', permissions: ['camera'] }); await c.route('**/*', (r) => (r.request().url().startsWith(url) || /^(data|blob):/.test(r.request().url()) ? r.continue() : r.abort())); await c.addCookies([{ name: 'omira_session', value: openSession(id).token, url }]); const p = await c.newPage(); p.on('pageerror', (e) => errors.push(String(e))); return p }
  const shot = async (p: any, name: string) => { if (shots) { await p.waitForTimeout(400); await p.screenshot({ path: join(shots, name + '.png') }) } }, fits = async (p: any, what: string) => assert.ok(await p.evaluate(() => { const m = document.getElementById('main')!; return m.scrollWidth <= m.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1 }), what + ' scrolls sideways')
  const main = (p: any) => p.locator('#main'), into = async (p: any) => { await main(p).getByRole('button', { name: 'Clock in', exact: true }).first().click(); const d = p.locator('dialog'); await d.getByText('You are late.').waitFor(); await d.getByRole('button', { name: 'Take picture' }).click(); await d.getByAltText('The picture you took').waitFor(); await shot(p, 'clock-in-' + p.viewportSize()!.width); await d.getByRole('button', { name: 'Clock in', exact: true }).click(); await d.waitFor({ state: 'detached' }) }
  // An assistant on a phone, and a caller on a computer.
  const v = await signin(vic, 390, 844); await v.goto(url + '/team/clock'); await into(v); await main(v).getByText('You are clocked in').waitFor(); await fits(v, 'Team clock-in on a phone')
  await main(v).getByRole('button', { name: 'Take a break' }).click(); await main(v).getByText('On a break').first().waitFor(); await main(v).getByRole('button', { name: 'Back to work' }).click(); await main(v).getByText('You are clocked in').waitFor()
  const c = await signin(cal, 1440, 950); await c.goto(url + '/'); await into(c); await main(c).getByRole('button', { name: 'Clock out', exact: true }).waitFor(); await shot(c, 'clock-caller-dashboard')
  // Their day ends, and both leave half an hour after it.
  run('UPDATE clock SET started_at=?, due_at=?, late_min=0', new Date(Date.now() - 200 * 60_000).toISOString(), new Date(Date.now() - 200 * 60_000).toISOString()); run('UPDATE clock SET late_min=12 WHERE user_id=?', cal); run('UPDATE staff SET work_start=?, work_end=? WHERE user_id IN (?,?)', at(-200), at(-30), vic, cal)
  await v.reload(); await main(v).getByRole('button', { name: 'Clock out', exact: true }).click(); await v.locator('dialog').getByRole('button', { name: 'Clock out', exact: true }).click(); await main(v).getByText('You are clocked out').waitFor(); assert.ok(one('SELECT out_late_min n FROM clock WHERE user_id=?', vic)!.n >= 29)
  await c.reload(); await main(c).getByRole('button', { name: 'Clock out', exact: true }).click(); await c.locator('dialog').getByRole('button', { name: 'Clock out', exact: true }).click(); await c.locator('dialog').getByText('Your day is saved').waitFor()
  // Somebody else on the team, without any special permission, sees it on the page and on the dashboard.
  const m = await signin(sue, 1440, 950); await m.goto(url + '/team/clock'); await main(m).getByText(/^Late, 3\d min$/).first().waitFor(); assert.equal(await main(m).getByText('Late out', { exact: true }).count(), 2); assert.equal(await main(m).getByText('Late in', { exact: true }).count(), 1); assert.match(await main(m).innerText(), /Due to finish at/); await fits(m, 'Team clock-in'); await shot(m, 'clock-team')
  await main(m).getByRole('button', { name: 'Late only' }).click(); await m.waitForURL(/late=1/); await m.goto(url + '/'); await main(m).getByText('2 out late', { exact: false }).waitFor(); await shot(m, 'clock-dashboard')
  // The main admin is told who has no working hours yet, and sets them.
  const o = await signin(boss, 1440, 950); await o.goto(url + '/team/clock'); await main(o).getByText('No working hours yet for May Mate').waitFor(); assert.equal(await main(o).getByRole('button', { name: 'Clock in', exact: true }).count(), 0); await shot(o, 'clock-owner'); await main(o).getByRole('button', { name: 'Set them' }).click(); await o.getByLabel('May Mate starts at').fill('14:00'); await o.getByLabel('May Mate finishes at').fill('22:00'); await o.locator('dialog').getByRole('button', { name: 'Save' }).click(); await main(o).getByText('No working hours yet').waitFor({ state: 'detached' })
  await o.goto(url + '/team/clock?tab=numbers'); await main(o).getByText('Person by person').waitFor(); await fits(o, 'Statistics'); await o.goto(url + '/team/clock?who=' + vic); await o.locator('dialog').getByText(/3\d min late/).waitFor(); await shot(o, 'clock-person')
  assert.deepEqual(errors, []); console.log('The time clock works in the browser.')
} finally { await browser.close(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) }
