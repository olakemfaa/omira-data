// Opens a fresh local copy in an isolated Edge profile. Never open the installed database.
import { chromium } from 'playwright-core'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

const check = process.argv.includes('--check')
const dir = mkdtempSync(join(tmpdir(), 'omira-phone-preview-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts')
const { closeDb, insert, now, saveSetting, uuid } = await import('../server/db.ts')
const app = await build()
const url = await app.listen({ host: '127.0.0.1', port: 0 })
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: check, chromiumSandbox: true
})
try {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: check ? { width: 1360, height: 920 } : null })
  const setup = await context.request.post(url + '/api/setup', { data: {
    name: 'Phone preview', email: 'preview@example.test', password: 'Trial-' + randomUUID()
  } })
  if (!setup.ok()) throw new Error('Could not start the temporary Omira Data preview.')
  const headers = { 'x-csrf': (await setup.json()).csrf }
  const access = await (await context.request.get(url + '/api/ringcentral/phone')).json()
  const settings = await context.request.put(url + '/api/ringcentral/phone', {
    headers, data: { enabled: true, users: [access.callers[0].id], clientId: '' }
  })
  if (!settings.ok()) throw new Error('Could not enable the preview phone.')
  // Two fictional staff records make the badges and privacy button easy to try.
  const { createUser } = await import('../server/auth.ts')
  for (const [name, tier] of [['Sample Executive', 'Executive'], ['Sample Lead', 'Commander']] as const) {
    const id = createUser({ name, email: tier.toLowerCase() + '@example.test', role: 'member', hash: 'unused' })
    insert('staff', { id: uuid(), user_id: id, name, tier, job_title: 'Preview staff', kind: 'Virtual assistant', status: 'Working',
      badge: tier === 'Commander' ? 'Lead appointment setter' : null, pay_ngn: tier === 'Executive' ? 300000 : 200000,
      address: 'Sample address', city: 'Ikeja', state: 'Lagos', created_at: now(), updated_at: now() })
    if (tier === 'Executive') saveSetting('executive_admin_id', id)
  }
  const page = await context.newPage()
  if (check) {
    page.on('pageerror', e => console.log(e.message.slice(0, 160)))
    page.on('response', r => { if (r.url().startsWith('https://apps.ringcentral.com')) console.log(r.status(), new URL(r.url()).pathname.slice(-60)) })
    page.on('requestfailed', r => console.log(r.failure()?.errorText, new URL(r.url()).hostname))
  }
  await page.goto(url + '/sales/manual', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Open RingCentral' }).waitFor()
  if (check) {
    await page.getByRole('button', { name: 'Open RingCentral' }).click()
    const phone = page.frameLocator('iframe[title="RingCentral"]')
    await phone.getByText(/sign in|log in|login/i).first().waitFor({ timeout: 24000 }).catch(async err => {
      console.log(await phone.locator('body').innerText({ timeout: 1500 }))
      throw err
    })
    console.log('The public RingCentral sign-in screen loaded inside the Omira phone dock.')
  } else {
    await page.evaluate(() => {
      const note = document.createElement('p')
      note.className = 'soft'
      note.textContent = 'Temporary preview. Calls are real if you sign in. This copy does not import or score recordings. Preview data clears when you close this window.'
      document.querySelector('.manual-dial')?.before(note)
    })
    await page.waitForEvent('close', { timeout: 0 }).catch(() => {})
  }
} finally {
  await browser.close()
  await app.close()
  closeDb()
  rmSync(dir, { recursive: true, force: true })
}
