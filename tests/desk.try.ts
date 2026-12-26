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
  const { PDFDocument } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  doc.addPage().drawText('Local example')
  doc.addPage().drawText('Page two')
  const bytes = Buffer.from(await doc.save())
  await page.getByText('Add a reusable PDF template').click()
  await page.locator('input[type="file"]').first().setInputFiles({ name: 'example.pdf', mimeType: 'application/pdf', buffer: bytes })
  await button('Save template').click()
  await page.getByText('Template ready').waitFor()
  await button('New proposal').click()
  await page.getByLabel('Proposal template').selectOption({ label: 'example.pdf' })
  await page.getByText(/Client profile & schedule/).click()
  await page.getByLabel('Business phone').fill('555-0100')
  await button('Cancel').click()
  // Use a synthetic message but real page rendering and the normal reply composer.
  await page.route('**/api/letters?*', (r) =>
    r.fulfill({
      json: r.request().url().includes('&id=')
        ? { subject: 'Local example', from: 'Local', to: 'sample@example.test', text: 'Test', pdfs: [{ key: 'test', name: 'example.pdf' }] }
        : { rows: [{ id: 1, subject: 'Local example', from: 'Local', date: now() }], from: 'sample@example.test' }
    })
  )
  const { previewPage } = await import('../server/letters.ts')
  await page.route('**/api/letters/attachment/**', async (r) => {
    const n = Number(new URL(r.request().url()).searchParams.get('page'))
    await r.fulfill({ json: await previewPage(bytes, n) })
  })
  await visit('/sales/inbox', 'Compose')
  await page.getByText('Local example').first().click()
  await button('Open PDF · example.pdf').click()
  await page.getByAltText('Page 1 of example.pdf').waitFor()
  await button('Next').click()
  await page.getByAltText('Page 2 of example.pdf').waitFor()
  await page.getByRole('dialog').getByText('Close', { exact: true }).click()
  await button('Reply').click()
  assert.equal(await page.getByLabel('Subject', { exact: true }).inputValue(), 'Re: Local example')
  await button('Cancel').click()
  await button('Compose').click()
  await page.getByText('Email message', { exact: true }).waitFor()
  const date = now().slice(0, 7) + '-15T16:00:00.000Z'
  insert('meetings', { id: uuid(), title: 'Prospect discovery', mode: 'Phone', status: 'Scheduled', starts_at: date, setter_id: owner })
  insert('followups', { id: uuid(), reason: 'Client follow-up', due_at: date, owner_id: owner, kind: 'Callback', status: 'Open' })
  insert('company_events', {
    id: uuid(),
    title: 'Team huddle',
    workspace: 'omira',
    category: 'meetings',
    starts: date,
    ends: date.replace('16:00', '16:15'),
    creator: owner,
    color: '#4985d1'
  })
  await visit('/sales/calendar', 'Show open callbacks')
  await page.getByText('Call · Prospect discovery', { exact: false }).first().waitFor()
  const callback = page.getByText('Callback · Client follow-up', { exact: false }).first()
  await callback.waitFor()
  assert.equal(await page.getByText(/Team huddle/).count(), 0)
  await page.getByLabel('Show open callbacks').uncheck()
  await callback.waitFor({ state: 'hidden' })
  await page.getByLabel('Show open callbacks').check()
  await callback.waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await callback.waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2))
  await page.setViewportSize({ width: 1440, height: 900 })
  await visit('/company-calendar', 'Add event')
  await page
    .locator('.desk-month')
    .getByText(/Team huddle/)
    .waitFor()
  assert.equal(
    await page
      .locator('.desk-month')
      .getByText(/Prospect discovery|Client follow-up/)
      .count(),
    0
  )
  await button('Agenda').click()
  await page.getByText('Team huddle', { exact: true }).waitFor()
  // Sales reminders can still appear in the global dock outside the calendar.
  assert.equal(
    await page
      .locator('.desk-event')
      .filter({ hasText: /Prospect discovery|Client follow-up/ })
      .count(),
    0
  )
  await button('Team meetings').click()
  await page.getByText('Team huddle', { exact: true }).waitFor()
  await button('Month').click()
  await button('Birthdays').click()
  await button('Holidays').click()
  await button('Holidays').click()
  await button('Add event').click()
  await page.getByLabel('Title', { exact: true }).fill('Team time')
  const startDate = page.getByLabel('Start date (optional)', { exact: true })
  const time = page.getByLabel('Time · Eastern')
  const repeat = page.getByRole('combobox', { name: 'Repeats', exact: true })
  const weekday = page.getByRole('combobox', { name: 'Day of the week' })
  const indefinite = page.getByRole('checkbox', { name: 'No end date' })
  assert.deepEqual(await repeat.locator('option').allTextContents(), [
    'Does not repeat',
    'Daily',
    'Weekly',
    'Bi-weekly',
    'Monthly',
    'Weekdays (Mon - Fri)'
  ])
  await startDate.fill('2027-03-13')
  await time.fill('09:15')
  await repeat.selectOption('Weekdays')
  await page.getByText(/Starts Mon, Mar 15/).waitFor()
  assert.ok(await indefinite.isChecked())
  await indefinite.uncheck()
  await page.getByLabel('Repeat through').fill('2027-03-16')
  await button('Save event').click()
  const row = (title: string) => page.locator('.desk-event').filter({ hasText: title })
  const weekdayEvent = row('Team time')
  await weekdayEvent.getByText('Team time', { exact: true }).waitFor()
  assert.match(await weekdayEvent.innerText(), /Mon, Mar 15/)
  assert.ok((await weekdayEvent.innerText()).includes('Weekdays (Mon - Fri)'))
  const entire = page.getByLabel('Edit all occurrences from the original start date')
  await weekdayEvent.getByRole('button', { name: 'Edit' }).click()
  await entire.check()
  assert.equal(await repeat.inputValue(), 'Weekdays')
  assert.equal(await page.getByLabel('Repeat through').inputValue(), '2027-03-16')
  await page.keyboard.press('Escape')
  await button('Add event').click()
  await page.getByLabel('Title', { exact: true }).fill('Weekly planning')
  await repeat.selectOption('Weekly')
  await weekday.selectOption({ label: 'Tuesday' })
  await page.getByText(/Starts Tue, Mar 16/).waitFor()
  await repeat.selectOption('Biweekly')
  await page.getByText('Every other Tuesday').waitFor()
  await weekday.selectOption({ label: 'Monday' })
  await repeat.selectOption('Weekly')
  await button('Save event').click()
  const weeklyEvent = row('Weekly planning')
  await weeklyEvent.getByText(/Every Monday.*No end date/).waitFor()
  await weeklyEvent.getByRole('button', { name: 'Edit' }).click()
  await entire.check()
  assert.equal(await weekday.inputValue(), '1')
  assert.ok(await indefinite.isChecked())
  await page.keyboard.press('Escape')
  await button('Agenda').click()
  await page.getByLabel('Filter by repeat').selectOption('Weekly')
  assert.equal(await row('Team time').count(), 0)
  assert.equal(await weeklyEvent.count(), 3)
  await page.getByLabel('Filter by day').selectOption('2')
  assert.equal(await weeklyEvent.count(), 0)
  await page.getByLabel('Filter by day').selectOption('')
  await page.getByLabel('Filter by repeat').selectOption('')
  await button('Month').click()
  await button('Today').click()
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2))
  await button('Add event').click()
  await page.getByLabel('Title', { exact: true }).fill('Monthly review')
  assert.equal(await startDate.inputValue(), '')
  await repeat.selectOption('Monthly')
  const on = page.getByRole('combobox', { name: 'On', exact: true })
  await on.selectOption({ label: 'Second' })
  await weekday.selectOption({ label: 'Monday' })
  await page.getByText('Every second Monday of the month').waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2))
  await button('Save event').click()
  await row('Monthly review')
    .getByText(/Every second Monday of the month.*No end date/)
    .waitFor()
  await row('Monthly review').getByRole('button', { name: 'Edit' }).click()
  await entire.check()
  assert.equal(await on.inputValue(), '2')
  assert.equal(await weekday.inputValue(), '1')
  assert.ok(await indefinite.isChecked())
  await page.keyboard.press('Escape')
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
