// Run after npm run build. Setter statistics and the weekly, monthly and quarterly reports in a real browser. Temporary database, made-up people.
import { chromium } from 'playwright-core'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-setters-')), shots = process.env.SHOTS
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts')
const { closeDb, insert, now, run, tx, uuid } = await import('../server/db.ts')
const { createUser, openSession } = await import('../server/auth.ts')
const { local } = await import('../server/time.ts')
const app = await build(), url = await app.listen({ host: '127.0.0.1', port: 0 })
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
try {
  const errors: string[] = [], add = (name: string, role: any) => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' }); insert('staff', { id: uuid(), user_id: id, name, status: 'Working', kind: 'Omira Staff', tier: 'Agent', created_at: now(), updated_at: now() }); return id }
  const owner = add('Olive Owner', 'owner'), team = ['Ada Okafor', 'Ben Adeyemi', 'Chidi Nwosu Oluwaseun', 'Dami Bello'].map((n) => add(n, 'setter')); run('UPDATE users SET grants=? WHERE id=?', JSON.stringify({ setterhub: 1, setterstats: 1, setterreports: 1, appointments: 1 }), team[0])
  const sheets = ['Commercial cleaning', 'Print shop', 'Bookkeeper'].map((industry) => { const id = uuid(); insert('sheets', { id, name: industry + ' list', industry, created_at: now() }); return { id, lead: Array.from({ length: 4 }, () => { const l = uuid(); insert('leads', { id: l, sheet_id: id, business_name: 'Made up ' + industry, created_at: now(), updated_at: now() }); return l }) } })
  // Five months of made-up calls, always the same ones.
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  tx(() => { for (let d = 150; d >= 0; d--) { const day = local().startOf('day').minus({ days: d }); if (day.weekday > 5 && d) continue; for (const [i, u] of team.entries()) { if (i === 3 && d > 60) continue; const n = Math.round((d ? 18 : 6) + rnd() * 26 - i * 3); for (let k = 0; k < n; k++) { const t = day.plus({ hours: d ? 9 + Math.floor(rnd() * 8) : 0, minutes: d ? Math.floor(rnd() * 59) : 1 }).toUTC().toISO()!, r = rnd(), sh = sheets[Math.floor(rnd() * 3)]!, o = r < 0.02 ? 'Meeting booked' : r < 0.06 ? 'Callback requested' : r < 0.12 ? 'Interested' : r < 0.22 ? 'Not interested' : r < 0.3 ? 'Gatekeeper' : r < 0.55 ? 'Voicemail' : 'No answer', human = r < 0.3 ? 1 : 0; insert('calls', { id: uuid(), user_id: u, lead_id: sh.lead[k % 4], direction: 'Outbound', started_at: t, confirmed_at: t, outcome: o, human, dm_reached: r < 0.18 ? 1 : 0, dm_name_got: r < 0.1 ? 1 : 0, email_got: r < 0.07 ? 1 : 0, seconds: human ? 40 + Math.round(rnd() * 200) : 0, score: human ? 60 + Math.round(rnd() * 35) : null, created_at: t, updated_at: t }); if (r < 0.02) { const m = day.plus({ days: 2, hours: 11 }); insert('meetings', { id: uuid(), title: 'Made up meeting', setter_id: u, lead_id: sh.lead[0], starts_at: m.toUTC().toISO()!, status: m > local() ? 'Scheduled' : rnd() < 0.7 ? 'Held' : 'Not held', created_at: t, updated_at: t }) } } if (d) insert('clock', { id: uuid(), user_id: u, calling: 1, started_at: day.plus({ hours: 9 }).toUTC().toISO()!, ended_at: day.plus({ hours: 13 + i }).toUTC().toISO()!, break_seconds: 1200 }) } } })
  const { settle } = await import('./ready.ts'); settle()
  const context = async (id: string, width: number, height: number, dark = false) => { const c = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, reducedMotion: 'reduce', colorScheme: dark ? 'dark' : 'light' }); await c.route('**/*', (r) => (/^(blob|data):/.test(r.request().url()) || r.request().url().startsWith(url + '/') ? r.continue() : r.abort())); await c.addCookies([{ name: 'omira_session', value: openSession(id).token, url }]); const p = await c.newPage(); p.setDefaultTimeout(9000); p.on('pageerror', (e) => errors.push(p.url() + ' ' + e.message)); p.on('console', (m) => { if (m.type() === 'error' && /key|React/.test(m.text())) errors.push(m.text().slice(0, 200)) }); p.on('response', (r) => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()) }); return p }
  const shot = async (p: any, name: string, full = false) => { if (!shots) return; await p.waitForTimeout(350); if (full) { const h = await p.evaluate(() => document.getElementById('main')!.scrollHeight), v = p.viewportSize()!; await p.setViewportSize({ width: v.width, height: Math.min(9000, h + 140) }); await p.waitForTimeout(400); await p.screenshot({ path: join(shots, name + '.png') }); await p.setViewportSize(v) } else await p.screenshot({ path: join(shots, name + '.png') }) }
  const fits = async (p: any, what: string) => assert.ok(await p.evaluate(() => { const m = document.getElementById('main')!; return m.scrollWidth <= m.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1 }), what + ' scrolls sideways')
  const dials = (p: any) => p.locator('.fig').first().locator('b').innerText()

  // Statistics: every time and filter, the charts, one setter, and what happens on a phone.
  // PART=1 tries the statistics, PART=2 the reports, so both can run at the same time.
  const part = process.env.PART, p = await context(owner, 1440, 950)
  if (part !== '2') {
  await p.goto(url + '/'); await p.locator('.rail-group > button').filter({ hasText: 'Sales' }).click(); await p.getByRole('link', { name: 'Setter statistics' }).first().waitFor({ state: 'attached' })
  await p.goto(url + '/sales/stats?period=month'); await p.getByText('Every setter', { exact: true }).last().waitFor(); await fits(p, 'Setter statistics'); await shot(p, 'st-top'); await shot(p, 'st-desk', true)
  for (const v of ['today', 'yesterday', 'week', 'last_week', 'month', 'last_month', 'quarter', 'last_quarter', '7', '30', '90', 'year', 'last_year', 'all']) { await p.goto(url + '/sales/stats?period=' + v); await p.locator('.fig').first().waitFor(); await fits(p, 'Setter statistics, ' + v) }
  await p.goto(url + '/sales/stats?period=quarter'); await p.locator('.fig').first().waitFor(); for (const v of ['dials', 'bookings', 'spoken', 'dms', 'dm_names', 'emails', 'callbacks']) { await p.getByLabel('Show', { exact: true }).selectOption(v); await p.waitForURL(new RegExp('m=' + v)) } for (const v of ['day', 'month', 'quarter', 'week']) { await p.getByLabel('Group the chart').selectOption(v); await p.waitForURL(new RegExp('by=' + v)); await p.locator('.fig').first().waitFor() }
  const team0 = await dials(p); await p.locator('table.score').getByRole('button', { name: 'Ben Adeyemi' }).click(); await p.waitForURL(/user=/); await p.getByText('All the numbers').waitFor(); await p.waitForFunction((t: string) => document.querySelector('.fig b')!.textContent !== t, team0); await shot(p, 'st-one', true); await p.goBack(); await p.waitForFunction((t: string) => document.querySelector('.fig b')?.textContent === t, team0)
  await p.locator('table.score').getByRole('button', { name: 'Deliverables', exact: true }).click(); const got = p.waitForEvent('download'); await p.getByRole('button', { name: 'Download' }).click(); assert.match((await got).suggestedFilename(), /Setter statistics/)
  }
  if (part !== '1') {

  // Reports: the list, then a weekly, a monthly and a quarterly one.
  await p.goto(url + '/sales/reports'); await p.getByText('Calls in each report').waitFor(); await fits(p, 'Setter reports'); await shot(p, 'rp-list'); await p.locator('table.tap tbody tr').nth(1).click(); await p.getByText('What went well').waitFor(); await fits(p, 'A weekly report'); assert.match(await p.locator('h1').innerText(), /^Weekly report: /); await shot(p, 'rp-week', true)
  const first = await p.locator('h1').innerText(); await p.getByRole('button', { name: 'The week before' }).click(); await p.waitForFunction((t: string) => document.querySelector('h1')!.textContent !== t && document.querySelector('.fig'), first); await p.getByRole('button', { name: 'The next week' }).click(); await p.waitForFunction((t: string) => document.querySelector('h1')!.textContent === t, first)
  const file = p.waitForEvent('download'); await p.getByRole('button', { name: 'Download' }).click(); assert.match((await file).suggestedFilename(), /Setter report/)
  for (const [k, name] of [['Monthly', 'rp-month'], ['Quarterly', 'rp-quarter']] as const) { await p.goto(url + '/sales/reports'); await p.getByRole('button', { name: k, exact: true }).click(); await p.locator('table.tap tbody tr').nth(name === 'rp-month' ? 1 : 0).click(); await p.getByText('What went well').waitFor(); await fits(p, k); await shot(p, name, true) }
  await p.evaluate(() => { document.documentElement.dataset.theme = 'light' }); await p.emulateMedia({ media: 'print' }); await p.setViewportSize({ width: 1055, height: 800 }); await p.waitForFunction(() => { const e = document.querySelector('table.score')!, c = e.closest('.card')!; return e.scrollWidth <= c.clientWidth + 1 && e.getBoundingClientRect().right <= c.getBoundingClientRect().right + 1 }, undefined, { timeout: 5000 }).catch(() => assert.fail('every column fits on paper')); if (shots) await p.pdf({ path: join(shots, 'report.pdf'), preferCSSPageSize: true, printBackground: true }); await p.emulateMedia({ media: 'screen' })
  }

  // The other sales charts name the people, not only the amounts.
  await p.goto(url + '/sales/scoreboard?period=month'); await p.locator('.bars').first().waitFor(); for (const what of [/\d+ booked, \d+ held/, /\d+ emails, \d+ names/]) assert.match(await p.locator('.bars').filter({ hasText: what }).first().innerText(), /Ada Okafor/); await shot(p, 'scoreboard', true)

  // A setter sees only their own numbers.
  const a = await context(team[0]!, 1280, 900); for (const path of ['/sales/stats?period=month', '/sales/reports?kind=month&at=' + local().toFormat('yyyy-MM')]) { await a.goto(url + path); await a.locator('.fig').first().waitFor(); assert.doesNotMatch(await a.locator('#main').innerText(), /Ben Adeyemi|Chidi|Dami/) } await shot(a, 'st-own')
  const m = await context(owner, 390, 844, true); await m.goto(url + '/sales/stats?period=month'); await m.locator('.fig').first().waitFor(); await fits(m, 'Setter statistics on a phone'); await shot(m, 'st-phone', true); await m.goto(url + '/sales/reports'); await m.getByText('Calls in each report').waitFor(); await fits(m, 'Setter reports on a phone'); await shot(m, 'rp-phone-list'); await m.locator('.list.pad button').nth(1).click(); await m.getByText('What went well').waitFor(); await fits(m, 'A report on a phone'); await shot(m, 'rp-phone', true)
  assert.deepEqual(errors, []); console.log('Setter statistics and reports passed.')
} finally { await browser.close(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) }
