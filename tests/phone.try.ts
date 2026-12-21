// Run after npm run build. Synthetic events only, no sign-in, audio or real calls.
import { chromium } from 'playwright-core'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-browser-phone-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts')
const { closeDb, one, count, insert, now, uuid, saveSetting } = await import('../server/db.ts')
const app = await build()
const url = await app.listen({ host: '127.0.0.1', port: 0 })
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
try {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1360, height: 860 } })
  const origin = 'https://apps.ringcentral.com'
  await context.route('**/*', route => {
    const src = route.request().url()
    if (src.startsWith(url + '/')) return route.continue()
    if (!src.startsWith(origin + '/integration/ringcentral-embeddable/3.0.0/app.html?')) return route.abort()
    return route.fulfill({ contentType: 'text/html', body: `<body>Test phone<script>
      window.messages = []
      onmessage = e => window.messages.push(e.data)
    </script></body>` })
  })
  const setup = await context.request.post(url + '/api/setup', { data: { name: 'Pilot Owner', email: 'pilot@example.test', password: 'example password 24' } })
  const owner = one("SELECT id FROM users WHERE role='owner'").id
  const created = await context.request.post(url + '/api/r/leads', { headers: { 'x-csrf': (await setup.json()).csrf }, data: { business_name: 'Pilot Shop', phone: '201-555-0111' } })
  const lead = (await created.json()).row.id
  const page = await context.newPage(), errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(6000)
  const { createUser } = await import('../server/auth.ts')
  function staff(name: string, tier: string, badge?: string) {
    const id = createUser({ role: 'member', email: uuid() + '@example.test', name, hash: 'unused' })
    const record = uuid()
    insert('staff', { id: record, user_id: id, name, tier, badge: badge ?? null, status: 'Working', kind: 'Virtual assistant',
      job_title: 'Test role', pay_ngn: 300001, state: 'Lagos', city: 'Ikeja', address: 'Demo address near library', phone: '07012345678', created_at: now(), updated_at: now() })
    return { id, record }
  }
  const exec = staff('Demo Executive', 'Executive'), leadSetter = staff('Demo Lead', 'Commander', 'Lead appointment setter')
  saveSetting('executive_admin_id', exec.id)
  await page.addInitScript(() => { if (location.hostname === '127.0.0.1') localStorage.setItem('omira.palette', 'ng') })
  await page.goto(url + '/r/staff')
  await page.locator('tbody .role-badge.executive-admin').first().waitFor()
  await page.locator('tbody .role-badge.lead-setter').first().waitFor()
  for (const sel of ['.page-tabs .tabs [aria-current]', '.seg [aria-pressed=true]', '.chip[aria-pressed=true]']) {
    const bg = await page.locator(sel).first().evaluate(el => getComputedStyle(el).backgroundColor)
    assert.equal(bg, 'rgb(14, 45, 32)', sel)
  }
  const hide = page.locator('.top .privacy-toggle')
  await hide.click()
  const masked = async (needle: string) => page.evaluate(needle => {
    const tree = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = tree.nextNode(); n; n = tree.nextNode()) {
      if (!n.textContent?.includes(needle)) continue
      for (let el = n.parentElement; el; el = el.parentElement) {
        const style = getComputedStyle(el)
        if (style.color === 'rgba(0, 0, 0, 0)' || style.visibility === 'hidden' || style.display === 'none' || style.filter.includes('brightness(0)')) break
        if (el === document.body) return false
      }
    }
    return true
  }, needle)
  await page.waitForTimeout(600)
  for (const needle of ['300,001', '600,002', '07012345678', 'Ikeja', 'Lagos']) assert.ok(await masked(needle), 'Exposed ' + needle)
  if (process.env.PHONE_PREVIEWS) {
    await page.setViewportSize({ width: 1720, height: 1090 })
    await page.locator('tbody .role-badge.executive-admin').first().scrollIntoViewIfNeeded()
    await page.waitForTimeout(450)
    await page.screenshot({ path: join(process.env.PHONE_PREVIEWS, 'private.png') })
    await page.setViewportSize({ width: 1360, height: 860 })
  }
  await page.goto(url + '/money/payroll')
  await page.locator('main[data-private-page]').waitFor()
  await page.waitForTimeout(350)
  for (const needle of ['300,001', '600,002']) assert.ok(await masked(needle), 'Payroll exposed ' + needle)
  await page.goto(url + '/r/staff/' + exec.record)
  await page.locator('dialog.side .privacy-toggle').waitFor()
  assert.ok(await masked('Demo address near library'))
  assert.equal(await hide.getAttribute('aria-pressed'), 'true')
  await page.locator('dialog.side .privacy-toggle').click()
  await page.getByText('Demo address near library', { exact: true }).first().waitFor()
  await page.goto(url + '/team/permissions')
  await page.getByLabel('Team member', { exact: true }).selectOption(leadSetter.id)
  await page.locator('.perms summary').filter({ hasText: 'Sales' }).click()
  await page.getByRole('switch', { name: 'Auto dialer', exact: true }).click({ force: true })
  const result = page.waitForResponse(r => r.url().endsWith('/api/staff-permissions/' + leadSetter.id))
  await page.getByRole('button', { name: 'Save permissions' }).click()
  assert.equal((await result).status(), 200)
  assert.equal(JSON.parse(one('SELECT grants FROM users WHERE id=?', leadSetter.id).grants).dialer, 3)
  await page.goto(url + '/admin/connections')
  const toggle = page.getByRole('switch', { name: 'Show the RingCentral phone in the dialer' })
  assert.equal(await toggle.isChecked(), false)
  await toggle.click({ force: true })
  await page.getByLabel('Embeddable client ID').fill('pilot-phone')
  await page.getByRole('checkbox', { name: /Pilot Owner/ }).check()
  await page.getByRole('button', { name: 'Save phone settings' }).click()
  const phone = page.locator('iframe[title="RingCentral"]')
  await phone.waitFor({ state: 'attached' })
  assert.match((await phone.getAttribute('src'))!, /clientId=pilot-phone/)
  await page.goto(url + '/r/leads/' + lead)
  const button = page.locator('dialog.side').getByRole('button', { name: 'Call Pilot Shop' }).first()
  await phone.waitFor({ state: 'attached' })
  await button.click()
  await phone.waitFor()
  assert.equal(count('SELECT COUNT(*) FROM calls'), 0)
  const frame = page.frames().find(f => f.url().startsWith(origin))!
  const emit = async (type: string, fields: any = {}) => frame.evaluate(data => parent.postMessage(data, '*'), { type, ...fields })
  const call = { id: 'session-one', direction: 'Outbound', to: '+12015550111' }
  const incoming = { id: 'incoming', direction: 'Inbound', from: '+12015550111' }
  await emit('rc-login-status-notify', { loggedIn: true })
  await emit('rc-dialer-status-notify', { ready: true })
  await page.locator('.rc-phone small', { hasText: 'Ready' }).waitFor()
  await page.getByLabel('Minimize RingCentral').click()
  await button.click()
  await frame.waitForFunction(() => (window as any).messages.length === 1)
  assert.deepEqual(await frame.evaluate(() => (window as any).messages[0]), { type: 'rc-adapter-new-call', phoneNumber: call.to, toCall: true })
  await emit('rc-call-init-notify', { call })
  await page.getByLabel('Minimize RingCentral').click()
  await emit('rc-call-ring-notify', { call: incoming })
  await phone.waitFor()
  await emit('rc-call-start-notify', { call: incoming })
  await emit('rc-call-end-notify', { call: incoming })
  await page.evaluate(data => window.postMessage(data, '*'), { type: 'rc-call-end-notify', call })
  await page.getByLabel('Minimize RingCentral').click()
  await page.locator('dialog.side').getByLabel('Close', { exact: true }).click()
  const dialer = page.locator('a.rail-link[href="/sales/dialer"]')
  if (!await dialer.isVisible()) await page.locator('.rail-group > button').filter({ hasText: 'Sales' }).first().click()
  await dialer.click()
  await page.waitForURL('**/sales/dialer')
  assert.equal(frame.isDetached(), false)
  assert.equal(one('SELECT ended_at,connected_at FROM calls').ended_at, null)
  assert.equal(one('SELECT connected_at FROM calls').connected_at, null)
  const ended = page.waitForResponse(r => r.url().endsWith('/ended'))
  await emit('rc-call-start-notify', { call })
  await emit('rc-call-end-notify', { call })
  await emit('rc-call-end-notify', { call })
  assert.equal((await ended).status(), 200)
  const saved = one('SELECT * FROM calls')
  assert.ok(saved.connected_at && saved.ended_at && !saved.confirmed_at)
  assert.equal(saved.provider, 'ringcentral')
  assert.equal(saved.lead_id, lead)
  assert.equal(saved.provider_id, null)
  await page.getByLabel('Make the phone small').click()
  await page.getByRole('link', { name: 'Manual dial', exact: true }).click()
  await page.locator('.manual-dial .list button').first().click()
  const input = page.getByRole('textbox', { name: 'Phone number' })
  assert.equal((await input.inputValue()).replace(/\D/g, ''), '2015550111')
  assert.equal(count('SELECT COUNT(*) FROM calls'), 1)
  await page.getByRole('button', { name: 'Clear', exact: true }).click()
  for (const n of '2015550112') await page.locator('.manual-keys').getByRole('button', { name: n, exact: true }).click()
  await page.getByRole('button', { name: 'Delete last digit' }).click()
  assert.equal(await input.inputValue(), '201555011')
  const manualCall = page.locator('.manual-dial button[type="submit"]')
  assert.ok(await manualCall.isDisabled())
  await input.fill('(201) 555-0112')
  if (process.env.PHONE_PREVIEWS) {
    await page.getByText(/Open RingCentral, sign in/).waitFor({ state: 'hidden', timeout: 10000 })
    await page.screenshot({ path: join(process.env.PHONE_PREVIEWS, 'manual.png') })
  }
  await page.setViewportSize({ width: 390, height: 844 })
  if (process.env.PHONE_PREVIEWS) {
    await page.waitForTimeout(300)
    await page.screenshot({ path: join(process.env.PHONE_PREVIEWS, 'mobile.png') })
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  const openPhone = page.getByRole('button', { name: 'Open RingCentral', exact: true })
  const launch = await openPhone.boundingBox(), callButton = await manualCall.boundingBox(), floating = await page.locator('.dock-pill').boundingBox()
  assert.ok(launch && callButton && floating && Math.max(launch.y + launch.height, callButton.y + callButton.height) <= floating.y)
  await manualCall.click()
  await frame.waitForFunction(() => (window as any).messages.length === 2)
  assert.equal(await frame.evaluate(() => (window as any).messages[1].phoneNumber), '+12015550112')
  const second = { ...call, id: 'manual', to: '+12015550112' }
  await emit('rc-call-init-notify', { call: second })
  const missed = page.waitForResponse(r => r.url().endsWith('/missed'))
  await emit('rc-call-end-notify', { call: second })
  assert.equal((await missed).status(), 200)
  assert.equal(one('SELECT outcome FROM calls WHERE id<>?', saved.id).outcome, 'No answer')
  await page.setViewportSize({ width: 1360, height: 860 })
  insert('dial_sessions', { id: uuid(), user_id: owner, lead_id: lead, state: 'ready', started_at: now(), state_at: now() })
  await page.goto(url + '/sales/dialer')
  await phone.waitFor({ state: 'attached' })
  const campaign = (await (await phone.elementHandle())!.contentFrame())!
  await campaign.waitForURL(origin + '/**')
  await campaign.evaluate(() => {
    parent.postMessage({ type: 'rc-login-status-notify', loggedIn: true }, '*')
    parent.postMessage({ type: 'rc-dialer-status-notify', ready: true }, '*')
  })
  await page.getByRole('button', { name: 'Call now' }).click()
  await campaign.waitForFunction(() => (window as any).messages.length === 1)
  await phone.waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  const box = (await phone.boundingBox())!
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844)
  assert.deepEqual(errors, [])
  console.log('Phone pilot, readiness, authenticated messages, call matching, navigation, manual dial, campaign and mobile passed.')
} finally { await browser.close(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) }
