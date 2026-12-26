// Local-only browser verification with isolated sessions and synthetic records.
import { chromium } from 'playwright-core'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const dir = mkdtempSync(join(tmpdir(), 'omira-style-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts')
const { closeDb, saveSetting, insert, uuid, now, update } = await import('../server/db.ts')
const { createUser, openSession } = await import('../server/auth.ts')
const { settle } = await import('./ready.ts')
const app = await build()
const url = await app.listen({ host: '127.0.0.1', port: 0 })
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true
})
try {
  const errors: string[] = []
  const owner = createUser({ role: 'owner', name: 'Demo Owner', email: uuid() + '@example.test', hash: 'unused' })
  const staff = createUser({ role: 'member', name: 'Demo Staff', email: uuid() + '@example.test', hash: 'unused' })
  insert('staff', {
    id: uuid(),
    user_id: staff,
    name: 'Demo staff',
    tier: 'Agent',
    status: 'Working',
    pay_usd: 25,
    created_at: now(),
    updated_at: now()
  })
  const sheet = uuid()
  insert('sheets', { id: sheet, name: 'Example', created_at: now() })
  const lead = uuid(),
    call = uuid(),
    sess = uuid()
  insert('leads', {
    id: lead,
    phone: '2125550189',
    updated_at: now(),
    business_name: 'Sample business',
    created_at: now(),
    lead_at: now(),
    sheet_id: sheet
  })
  settle()
  const session = openSession(owner)
  saveSetting('fx_manual', 1500)
  const context = await browser.newContext({
    serviceWorkers: 'block',
    viewport: { width: 1440, height: 940 },
    reducedMotion: 'no-preference'
  })
  await context.route('**/*', (r) =>
    r
      .request()
      .url()
      .startsWith(url + '/')
      ? r.continue()
      : r.abort()
  )
  await context.addCookies([{ name: 'omira_session', value: session.token, url }])
  const page = await context.newPage()
  await page.addInitScript(() => {
    const start = OscillatorNode.prototype.start
    OscillatorNode.prototype.start = function (when?: number) {
      document.documentElement.dataset.tone = 'played'
      start.call(this, when)
    }
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(5000)

  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  const visit = async (path: string, label: string) => {
    await page.goto(url + path)
    try {
      await page.getByText(label, { exact: true }).first().waitFor()
    } catch (e) {
      console.log(errors, (await page.locator('body').innerText()).slice(-560))
      throw e
    }
    console.log('Opened', path)
  }
  page.on('response', (r) => {
    if (r.status() >= 500) errors.push(r.url())
  })
  await visit('/sales/pricing', '$600.00 / month')
  await page.getByLabel('Hours per month').fill('80')
  await page.getByText('$380.00 / month').waitFor()
  await button('Use in proposal').click()
  await page.getByText('Scope of work').first().waitFor()
  await button('Cancel').click()
  await visit('/sales/desk', 'No matching prospects.')
  await page.locator('.desk').getByText('All', { exact: true }).first().click()
  await page.getByText('Sample business').first().waitFor()
  await visit('/sales/closing', '0 / 40 active paying clients')
  await visit('/sales/coach', 'Log calls to see patterns.')
  await visit('/sales/pitch', 'Add a reusable PDF template')
  await visit('/sales/inbox', 'Compose')
  await button('Compose').click()
  await page.getByText('Email message', { exact: true }).waitFor()
  await visit('/company-calendar', 'Add event')
  await button('Add event').click()
  await page.getByLabel('Title', { exact: true }).fill('Team time')
  await button('Save event').click()
  await page.getByText('Team time', { exact: true }).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2))
  await page.setViewportSize({ width: 1440, height: 900 })
  insert('dial_sessions', { id: sess, user_id: owner, lead_id: lead, call_id: call, started_at: now(), state: 'talking', state_at: now() })
  insert('calls', { id: call, user_id: owner, lead_id: lead, session_id: sess, number: '2125550189', started_at: now(), created_at: now() })
  insert('playbook', {
    id: uuid(),
    kind: 'Objections',
    status: 'Approved',
    name: 'Demo objection',
    body: 'Demo approved response',
    created_at: now()
  })
  await visit('/sales/dialer', 'Qualify')
  await button('Qualify').click()
  await button('Urgent').click()
  await button('Qualify · 1').click()
  await button('Edit contact').click()
  await page.getByLabel('Decision maker', { exact: true }).first().fill('Sample director')
  await button('Update sheet').click()
  await page.getByText('Saved to the data sheet').first().waitFor()
  await page.getByText('Objections', { exact: true }).first().click()
  await page.getByText('Demo approved response', { exact: true }).first().waitFor()
  console.log('Browser checks complete', errors)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await app.close()
  closeDb()
  rmSync(dir, { recursive: true, force: true })
}
