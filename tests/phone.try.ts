// Run after npm run build. Synthetic events only, no sign-in, audio or real calls.
import { chromium } from 'playwright-core'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { Settings } from 'luxon'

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
  await page.goto(url + '/r/staff?show=table')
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
  // The cards hide the same details as the table.
  await page.goto(url + '/r/staff')
  await page.locator('.member').first().waitFor()
  await page.getByText('Charts of the team').click()
  await page.waitForTimeout(350)
  for (const needle of ['300,001', '600,002', '07012345678', 'Ikeja', 'Demo address near library']) assert.ok(await masked(needle), 'Card exposed ' + needle)
  insert('staff_payments', { id: uuid(), paid_on: now().slice(0, 10), staff_id: exec.record, recipient: 'Demo Executive', category: 'Salary', amount_ngn: 300001, status: 'Sent', created_at: now(), updated_at: now() })
  await page.goto(url + '/r/staff_payments')
  await page.locator('main[data-private-page]').waitFor()
  await page.waitForTimeout(350)
  assert.ok(await masked('300,001'), 'Payment tracker exposed a payment')
  await page.goto(url + '/r/staff/' + exec.record)
  await page.locator('dialog.side .privacy-toggle').waitFor()
  assert.ok(await masked('Demo address near library'))
  assert.equal(await hide.getAttribute('aria-pressed'), 'true')
  await page.locator('dialog.side .privacy-toggle').click()
  await page.getByText('Demo address near library', { exact: true }).first().waitFor()
  await page.goto(url + '/team/permissions')
  await page.getByRole('button', { name: 'Permissions for Demo Lead', exact: true }).click()
  await page.locator('.perms > details').filter({ has: page.getByLabel('Auto dialer', { exact: true }) }).locator('summary').first().click()
  await page.getByLabel('Auto dialer', { exact: true }).selectOption('edit')
  const result = page.waitForResponse(r => r.request().method() === 'PATCH' && r.url().endsWith('/' + leadSetter.id))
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
  await frame.waitForFunction(() => (window as any).messages.length === 1, undefined, { polling: 50 })
  assert.deepEqual(await frame.evaluate(() => (window as any).messages[0]), { type: 'rc-adapter-new-call', phoneNumber: call.to, toCall: true })
  await emit('rc-call-init-notify', { call })
  await page.getByLabel('Minimize RingCentral').click()
  await emit('rc-call-ring-notify', { call: incoming })
  await page.getByRole('button', { name: 'Answer', exact: true }).waitFor()
  assert.equal(await phone.isVisible(), false)
  await page.getByRole('button', { name: 'Answer', exact: true }).click()
  await frame.waitForFunction(() => (window as any).messages.at(-1)?.callAction === 'answer', undefined, { polling: 50 })
  assert.equal(await frame.evaluate(() => (window as any).messages.at(-1).callId), incoming.id)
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
  await frame.waitForFunction(() => (window as any).messages.length === 3, undefined, { polling: 50 })
  assert.equal(await frame.evaluate(() => (window as any).messages[2].phoneNumber), '+12015550112')
  const second = { ...call, id: 'manual', to: '+12015550112' }
  await emit('rc-call-init-notify', { call: second })
  const missed = page.waitForResponse(r => r.url().endsWith('/missed'))
  await emit('rc-call-end-notify', { call: second })
  assert.equal((await missed).status(), 200)
  assert.equal(one('SELECT outcome FROM calls WHERE id<>?', saved.id).outcome, 'No answer')
  await page.setViewportSize({ width: 1360, height: 860 })
  Settings.now = () => Date.parse('2026-12-21T15:00:00Z')
  const sheet = uuid(), campaignId = uuid()
  insert('sheets', { id: sheet, name: 'Test list' })
  insert('campaigns', { id: campaignId, name: 'Test campaign', sheet_id: sheet, status: 'Running' })
  for (let i = 0; i < 9; i++) {
    const number = '201555013' + i
    insert('leads', { id: uuid(), sheet_id: sheet, business_name: 'Sample lead ' + i, state: 'NJ', phone: number, phone_norm: number, stage: 'New', attempts: 0, row_no: i })
  }
  insert('dial_sessions', { id: uuid(), campaign_id: campaignId, user_id: owner, lead_id: lead, state: 'ready', started_at: now(), state_at: now() })
  await page.goto(url + '/sales/dialer')
  await phone.waitFor({ state: 'attached' })
  const campaign = (await (await phone.elementHandle())!.contentFrame())!
  await campaign.waitForURL(origin + '/**')
  await campaign.evaluate(() => {
    parent.postMessage({ type: 'rc-login-status-notify', loggedIn: true }, '*')
    parent.postMessage({ type: 'rc-dialer-status-notify', ready: true }, '*')
  })
  await page.getByRole('button', { name: 'Call now' }).click()
  await campaign.waitForFunction(() => (window as any).messages.length === 1, undefined, { polling: 60 })
  assert.equal(await phone.isVisible(), false)
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  const settings = page.locator('dialog.dlg[open]'), enable = settings.getByRole('checkbox', { name: 'Auto-dial next lead' })
  // Everything a caller sets once is behind the gear.
  const inSettings = async (f: () => Promise<unknown>) => { await btn('Calling settings').click(); await settings.waitFor(); await f(); await page.locator('dialog .dial-delays:not([disabled])').waitFor(); await settings.getByRole('button', { name: 'Done' }).click(); await settings.waitFor({ state: 'hidden' }) }
  const pace = (label: string) => inSettings(() => settings.getByRole('button', { name: label, exact: true }).click())
  const send = (type: string, fields: any) => campaign.evaluate(data => parent.postMessage(data, '*'), { type, ...fields })
  const outbound = async (i: number) => {
    await campaign.waitForFunction(n => (window as any).messages.filter((m: any) => m.type === 'rc-adapter-new-call').length === n, i + 1, { timeout: 8000, polling: 60 }).catch(async err => {
      console.log('Missing dial', i, current().state, await campaign.evaluate(() => (window as any).messages), await page.locator('.toasts').allTextContents(), errors)
      throw err
    })
    const to = await campaign.evaluate(() => (window as any).messages.at(-1).phoneNumber)
    const c = { id: 'demo-' + i, to, direction: 'Outbound' }
    await send('rc-call-init-notify', { call: c })
    await send('rc-call-start-notify', { call: c })
    await btn('End call').waitFor()
    return c
  }
  const current = () => one('SELECT * FROM dial_sessions WHERE campaign_id=?', campaignId)
  const voice = page.getByRole('button', { name: /^Voicemail/ })
  const checkVisible = async (name: string, under = 0) => {
    const b = await btn(name).boundingBox()
    assert.ok(b && b.y >= 0 && b.y + b.height < page.viewportSize()!.height - under, name + ' ' + JSON.stringify(b))
  }
  page.on('response', async r => { if (r.url().includes('/api/dialer/') && !r.ok()) console.log(r.url(), r.status(), (await r.text()).slice(0, 160)) })
  const timings: number[] = []
  const options = ['3 seconds', '2 seconds', '1 second', 'Instant']
  let active = await outbound(0)
  await inSettings(async () => { assert.equal(await btn('Instant').getAttribute('aria-pressed'), 'true'); assert.ok(await enable.isChecked()); await btn(options[0]!).click() })
  await btn('Stop auto-dial').click()
  assert.equal(current().state,'talking')
  await btn('Resume auto-dial').click()
  await btn('Keypad').click()
  const keys = page.getByRole('group', { name: 'In-call keypad' })
  await keys.waitFor()
  if (process.env.PHONE_PREVIEWS) await page.screenshot({ path: join(process.env.PHONE_PREVIEWS, 'menu-tones.png') })
  await checkVisible('Voicemail')
  for (const key of '123456789*0#') await keys.getByRole('button', { name: key, exact: true }).click()
  await page.keyboard.press('1')
  const tones = await campaign.evaluate(() => (window as any).messages.filter((m: any) => m.callAction === 'dtmf'))
  assert.equal(tones.map((m: any) => m.options.dtmf).join(''), '123456789*0#1')
  assert.ok(tones.every((m: any) => m.callId === active.id))
  for (const [label, action, event] of [
    ['Mute', 'mute', 'rc-call-mute-notify'], ['Unmute', 'unmute', 'rc-call-mute-notify'],
    ['Hold', 'hold', 'rc-call-hold-notify'], ['Resume', 'unhold', 'rc-call-resume-notify']
  ] as const) {
    await btn(label).click()
    await campaign.waitForFunction(a => (window as any).messages.at(-1).callAction === a, action, { polling: 50 })
    await send(event, { call: { ...active, isOnMute: action === 'mute' } })
    if (action === 'hold') {
      await btn('Resume').waitFor()
      assert.ok(await keys.getByRole('button', { name: '1', exact: true }).isDisabled())
    }
  }
  await btn('Keypad').click()
  console.log('In-app answer, DTMF keypad, keyboard, mute and hold passed.')
  for (const [i, label] of options.entries()) {
    const delay = 3 - i
    if (i) {
      await pace(label)
      assert.equal(JSON.parse(one('SELECT prefs FROM users WHERE id=?', owner).prefs).dialDelay, delay)
    }
    const callId = current().call_id
    if (i === 1) {
      await send('rc-call-end-notify', { call: active })
      // They answered: the call waits for its result, then Log call goes on.
      await page.getByText('Call ended · log it').waitFor()
      await checkVisible('Log call, dial next')
      if (process.env.PHONE_PREVIEWS) await page.screenshot({ path: join(process.env.PHONE_PREVIEWS, 'wrap.png') })
      assert.ok(await btn('Log call, dial next').isDisabled())
      assert.equal(current().state, 'wrapping')
      await page.getByRole('button', { name: /^Gatekeeper/ }).click()
    } else {
      if (i===0) await page.getByLabel('Notes',{exact:true}).first().fill('Synthetic call note')
      await voice.click()
      if (i === 0 && process.env.PHONE_PREVIEWS) await page.screenshot({ path: join(process.env.PHONE_PREVIEWS, 'voicemail.png') })
      // A single outcome click ends the matching live line.
      await campaign.waitForFunction(() => (window as any).messages.at(-1).callAction === 'hangup', undefined, { polling: 60 })
      assert.deepEqual(await campaign.evaluate(() => (window as any).messages.at(-1)), { type: 'rc-adapter-control-call', callAction: 'hangup', callId: active.id })
      await send('rc-call-end-notify', { call: incoming })
      await page.waitForTimeout(150)
      assert.equal(current().state, 'talking')
      assert.equal(current().call_id, callId)
      if(i===2) await btn('Stop auto-dial').click()
    }
    const done = page.waitForResponse(r => r.url().endsWith('/dialer/wrap'))
    const dialSent = page.waitForRequest(r => r.url().endsWith('/dialer/dial'), { timeout: 8500 }).then(() => Date.now())
    if (i === 1) await btn('Log call, dial next').click()
    else {
      if (!delay) await send('rc-dialer-status-notify', { ready: false })
      await send('rc-call-end-notify', { call: active })
      await send('rc-call-end-notify', { call: active })
    }
    assert.equal((await done).status(), 200)
    if(i===2){
      await page.waitForTimeout(1200)
      assert.equal(current().state,'ready')
      await btn('Resume auto-dial').click()
    }
    const start = Date.now()
    assert.equal(one('SELECT outcome FROM calls WHERE id=?', callId).outcome, i === 1 ? 'Gatekeeper' : 'Voicemail')
    if(i===0) assert.equal(one('SELECT notes FROM calls WHERE id=?',callId).notes,'Synthetic call note')
    if (!delay) {
      await page.waitForTimeout(250)
      assert.equal(current().state, 'ready')
      await send('rc-dialer-status-notify', { ready: true })
    }
    const elapsed = (await dialSent) - start
    timings.push(elapsed)
    assert.ok(elapsed >= delay * 1000 - 120 && elapsed < delay * 1000 + 1500, label + ': ' + elapsed)
    active = await outbound(i + 1)
    assert.equal(await phone.isVisible(), false)
    assert.equal(await page.getByText('Calls to finish', { exact: true }).isVisible(), false)
  }
  console.log('Delays in ms (Instant includes a simulated 250ms phone reset)', timings)
  await pace('3 seconds')
  await send('rc-call-end-notify', { call: active })
  await page.setViewportSize({ width: 390, height: 844 })
  await voice.waitFor()
  await page.waitForTimeout(350)
  await checkVisible('Stop auto-dial', 82)
  await checkVisible('Log call, dial next', 82)
  if (process.env.PHONE_PREVIEWS) await page.screenshot({ path: join(process.env.PHONE_PREVIEWS, 'wrap-mobile.png') })
  await page.getByRole('button',{ name:/^Call back time/ }).click()
  await page.locator('input[type=datetime-local]').waitFor()
  await voice.click()
  await page.waitForTimeout(200)
  assert.equal(current().state,'wrapping', 'a ticked call back is never lost by a quick press')
  await page.getByRole('button',{ name:/^Call back time/ }).click()
  await voice.click()
  await btn('Wait').waitFor()
  await btn('Stop auto-dial').click()
  await page.waitForTimeout(3250)
  assert.equal(current().state, 'ready')
  assert.equal(count('SELECT count(*) FROM calls WHERE campaign_id=?', campaignId), 5)
  await page.setViewportSize({ width: 1360, height: 860 })
  await inSettings(async () => { await enable.uncheck(); await enable.check() })
  await btn('Wait').waitFor()
  await btn('Pause').click()
  await btn('Keep calling').waitFor()
  assert.equal(current().state, 'paused')
  await btn('Keep calling').click()
  await btn('Wait').waitFor()
  await page.reload()
  await btn('Call now').waitFor()
  await pace('Instant')
  await page.reload()
  await inSettings(async () => assert.equal(await btn('Instant').getAttribute('aria-pressed'), 'true'))
  assert.equal(current().state, 'ready')
  assert.equal(count('SELECT count(*) FROM calls WHERE campaign_id=?', campaignId), 5)
  assert.deepEqual(errors, [])
  console.log('Phone pilot, readiness, authenticated messages, call matching, navigation, manual dial, campaign and mobile passed.')
} finally { await browser.close(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) }
