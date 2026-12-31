// Run after npm run build. Team members, permissions and the payment tracker in a real browser. Temporary database, made-up people.
import { chromium } from 'playwright-core'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-team-')), shots = process.env.SHOTS
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts')
const { closeDb, insert, now, one, run, saveSetting, update, uuid } = await import('../server/db.ts')
const { createUser, openSession } = await import('../server/auth.ts')
const { settle } = await import('./ready.ts')
const app = await build(), url = await app.listen({ host: '127.0.0.1', port: 0 })
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
try {
  const errors: string[] = []
  const add = (name: string, role: 'owner' | 'admin' | 'member' | 'setter', x: any = {}, account = true) => { const id = account ? createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' }) : null, staff = uuid(); insert('staff', { id: staff, user_id: id, name, status: 'Working', created_at: now(), updated_at: now(), ...x }); return { id: id!, staff } }
  const owner = add('Olive Owner', 'owner', { tier: 'Executive', job_title: 'Founder', department: 'Leadership', pay_ngn: 900000, start_date: '2025-01-06' })
  const ada = add('Ada Okafor', 'setter', { tier: 'Agent', job_title: 'Appointment setter', department: 'Sales', badge: 'Lead appointment setter', pay_ngn: 296000, phone: '08031234567', email: 'ada@example.test', address: '12 Demo Close', city: 'Ikeja', state: 'Lagos', start_date: '2026-02-10', bank_name: 'Demo Bank' })
  const ben = add('Ben Adeyemi', 'member', { tier: 'Commander', job_title: 'Operations manager', department: 'Operations', pay_ngn: 450000, phone: '08039876543', email: 'a.very.long.address.for.ben.adeyemi@example.test', city: 'Ibadan', state: 'Oyo', start_date: '2025-09-01' })
  add('Chi Nwosu', 'member', { job_title: 'Virtual assistant', status: 'Training' }, false)
  // Everything the account rule asks for, so nobody stops at "Finish your profile". What a person already has stays.
  run(`UPDATE staff SET gender='Female', work_days='["Mon"]', work_start='08:00', work_end='16:00', work_zone='America/New_York', emergency_name='Kin', emergency_phone='2015550199', emergency_relation='Parent', address=COALESCE(address,'1 Demo Road'), city=COALESCE(city,'Enugu'), state=COALESCE(state,'Enugu'), lat=COALESCE(lat,6.45), lon=COALESCE(lon,7.5), pinned=1, birthday=COALESCE(birthday,'2000-05-01'), telegram='@demo', phone=COALESCE(phone,'2015550188')`); run("UPDATE users SET avatar=COALESCE(avatar,'made-up')")
  saveSetting('rate_manual', null); void ben; settle()
  const signin = async (who: { id: string }, width: number, height: number, light = false) => { const c = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, reducedMotion: 'reduce' }); await c.route('**/*', (r) => (r.request().url().startsWith(url + '/') ? r.continue() : r.abort())); await c.addCookies([{ name: 'omira_session', value: openSession(who.id).token, url }]); const p = await c.newPage(); await p.addInitScript((l: boolean) => { if (l) localStorage.setItem('look', 'light') }, light); if (light) await p.clock.setFixedTime(new Date('2026-11-12T12:00:00Z')); p.setDefaultTimeout(8000); p.on('pageerror', (e) => errors.push(p.url() + ' ' + e.message)); p.on('response', (r) => { if (r.status() >= 500) errors.push(r.status() + ' ' + r.url()) }); return p }
  const shot = async (p: any, name: string, full = false) => { if (shots) { await p.waitForTimeout(350); await p.screenshot({ path: join(shots, name + '.png'), fullPage: full }) } }
  const fits = async (p: any, what: string) => assert.ok(await p.evaluate(() => { const m = document.getElementById('main')!; return m.scrollWidth <= m.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1 }), what + ' scrolls sideways')

  const p = await signin(owner, 1440, 950), button = (name: string, at: any = p) => at.getByRole('button', { name, exact: true }), card = (name: string) => p.locator('.member').filter({ hasText: name })
  // The rate is typed first, so nothing here depends on the internet.
  await p.goto(url + '/r/staff'); await card('Ada Okafor').waitFor()
  await button('Change rate').click(); await p.locator('dialog input').first().fill('1480'); await p.locator('dialog').getByRole('button', { name: /Save|Use this rate|Set/ }).first().click(); await p.locator('.pay-usd').filter({ hasText: '$' }).waitFor()
  assert.match(await p.locator('.pay-big').innerText(), /₦1,646,000/); assert.match(await p.locator('.pay-usd').innerText(), /\$1,112/)
  // Dollars show on the total and nowhere else on the page.
  assert.deepEqual(((await p.locator('#main').innerText()).match(/\$\d[\d,]*\d|\$\d/g) ?? []).filter((x) => x !== '$1'), ['$1,112'])
  await fits(p, 'Team members'); await shot(p, 'team-desk'); await p.locator('.members').scrollIntoViewIfNeeded(); await shot(p, 'team-cards')

  // The salary is on the same form as everything else.
  for (const n of ['Fire', 'Delete']) assert.equal(await button(n, card('Olive Owner')).count(), 0, 'nobody can do this to themselves'); assert.ok(parseFloat(await p.locator('.pay-big').evaluate((e: any) => getComputedStyle(e).fontSize)) > 30)
  await button('Edit', card('Ada Okafor')).click(); const form = p.locator('dialog'); await form.getByLabel(/^Monthly salary/).first().waitFor(); assert.equal(await form.getByText('Monthly salary in dollars').count(), 0); await shot(p, 'team-edit')
  await form.getByLabel(/^Monthly salary/).first().fill('310000'); await form.getByRole('button', { name: /^Save/ }).first().click(); await card('Ada Okafor').getByText('₦310,000').waitFor(); await p.locator('.pay-big').filter({ hasText: '₦1,660,000' }).waitFor()

  // Permissions, straight from the card: one choice a page, and the map opened layer by layer.
  await button('Permissions', card('Ada Okafor')).click(); const perms = p.locator('dialog'); await perms.getByText('Permissions for Ada Okafor').first().waitFor()
  const groupOf = async (label: string) => { const s = perms.locator('.perms > details').filter({ has: p.getByLabel(label, { exact: true }) }); if ((await s.getAttribute('open')) === null) await s.locator('summary').first().click() }
  const mapLabel = 'Omira Map'; await groupOf(mapLabel); await perms.getByLabel(mapLabel, { exact: true }).selectOption('see')
  await perms.getByLabel(mapLabel + ', Clients', { exact: true }).selectOption('3'); await perms.getByLabel(mapLabel + ', Leads', { exact: true }).selectOption('1').catch(() => {}); await shot(p, 'perms-desk')
  await perms.getByLabel(mapLabel + ', Clients', { exact: true }).scrollIntoViewIfNeeded(); await shot(p, 'perms-map')
  await button('Save permissions', perms).click(); await perms.waitFor({ state: 'hidden' })
  const g = JSON.parse(one('SELECT grants FROM users WHERE id=?', ada.id)!.grants); assert.ok(g.map >= 1); assert.equal(g['part:map.clients'], 3)

  // Profile and documents opens the full record.
  await button('Profile & documents', card('Ada Okafor')).click(); await p.locator('dialog.side').getByText('Salary and level').waitFor(); await shot(p, 'team-profile'); await p.keyboard.press('Escape'); await p.locator('dialog.side').waitFor({ state: 'hidden' })

  // Fire, find them under Former members, bring them back.
  await button('Fire', card('Ada Okafor')).click(); await shot(p, 'team-fire'); await p.locator('dialog').getByRole('button', { name: 'Fire Ada' }).click(); await card('Ada Okafor').waitFor({ state: 'detached' })
  await p.getByRole('button', { name: 'Former members (1)' }).click(); await card('Ada Okafor').waitFor(); await shot(p, 'team-former'); await button('Bring back', card('Ada Okafor')).click(); await p.locator('dialog').getByRole('button', { name: 'Bring back' }).click(); await p.getByText('No former members').waitFor()
  assert.equal(one('SELECT status FROM users WHERE id=?', ada.id)!.status, 'active')
  // Delete asks first, and can be undone.
  await p.goto(url + '/r/staff'); await button('Delete', card('Chi Nwosu')).click(); await p.locator('dialog').getByRole('button', { name: 'Delete' }).click(); await card('Chi Nwosu').waitFor({ state: 'detached' }); await p.getByRole('button', { name: 'Undo' }).click(); await card('Chi Nwosu').waitFor()
  await button('Table').click(); await p.locator('table').getByText('Ada Okafor').first().waitFor(); await shot(p, 'team-table'); await button('Cards').click(); await card('Ada Okafor').waitFor()

  // Payroll is gone from the menu, and an old link lands on the payment tracker: a plain list, and nothing waiting to be paid.
  await p.goto(url + '/money/payroll?month=2026-12'); await p.waitForURL((u) => u.pathname === '/r/staff_payments'); await p.getByRole('heading', { name: 'Payment tracker' }).waitFor(); assert.equal(await p.getByRole('link', { name: 'Payroll', exact: true }).count(), 0)
  assert.doesNotMatch(await p.locator('#main').innerText(), /Not sent yet|Left to send|Still to send|Record salaries|Salaries by month/)

  // The page of everybody's permissions.
  await p.goto(url + '/team/permissions'); await p.locator('.perm-people li').first().waitFor(); await fits(p, 'Staff permissions'); await shot(p, 'perms-people')

  // Somebody without private access: public cards, no pay, no buttons.
  update('users', ben.id, { grants: JSON.stringify({ teamclock: 1, staff: 1 }) }); const v = await signin(ben, 1280, 850)
  await v.goto(url + '/r/staff'); await v.locator('.member').first().waitFor(); const seen = await v.locator('#main').innerText(); assert.doesNotMatch(seen, /08031234567|12 Demo Close|₦310,000|Total monthly pay/); for (const n of ['Fire', 'Edit', 'Delete', 'Permissions']) assert.equal(await v.getByRole('button', { name: n, exact: true }).count(), 0, n); await shot(v, 'team-member')

  // On a phone, in the dark and the light look. The light one is on a day without holiday colours.
  for (const light of [false, true]) { const m = await signin(owner, 390, 844, light), n = light ? 'light' : 'phone'
    await m.goto(url + '/r/staff'); await m.locator('.member').first().waitFor(); await fits(m, 'Team members on a phone'); await shot(m, n + '-team'); await m.locator('.member').nth(1).scrollIntoViewIfNeeded(); await shot(m, n + '-card')
    await m.locator('.member').filter({ hasText: 'Ada Okafor' }).getByRole('button', { name: 'Permissions', exact: true }).click(); await m.locator('.perms').waitFor(); assert.ok(await m.evaluate(() => { const d = document.querySelector('dialog')!; return d.scrollWidth <= d.clientWidth + 1 }), 'Permissions scroll sideways'); await shot(m, n + '-perms')
    await m.goto(url + '/r/staff_payments'); await m.getByRole('heading', { name: 'Payment tracker' }).waitFor(); await fits(m, 'Payment tracker on a phone'); await shot(m, n + '-pay'); await m.context().close() }
  const l = await signin(owner, 1440, 950, true); await l.goto(url + '/r/staff'); await l.locator('.member').first().waitFor(); await l.getByText('Charts of the team').click(); await shot(l, 'light-desk'); await l.locator('.members').scrollIntoViewIfNeeded(); await shot(l, 'light-cards')
  assert.deepEqual(errors, [])
  console.log('Team members, permissions and the payment tracker passed.')
} finally { await browser.close(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) }
