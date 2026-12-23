// Run after npm run build. Uses local Edge or CHROME_PATH, an isolated profile and a temporary database.
import { chromium } from 'playwright-core'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-screens-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'error', PUBLIC_URL: '', SETUP_CODE: '' })
const { config } = await import('../server/config.ts')
config.llama = ''
const { build } = await import('../server/main.ts')
const { closeDb, insert, now, uuid } = await import('../server/db.ts')
const { stopFinds } = await import('../server/finder.ts')
const { today } = await import('../server/time.ts')
const app = await build()
const url = await app.listen({ host: '127.0.0.1', port: 0 })
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
try {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  await context.route('**/*', r => r.request().url().startsWith(url + '/') ? r.continue() : r.abort())
  const setup = await context.request.post(url + '/api/setup', { data: { name: 'Demo Owner', email: 'owner@example.test', password: 'test password for fake data 284' } })
  assert.equal(setup.status(), 200)
  const page = await context.newPage(), errors: string[] = []
  page.setDefaultTimeout(8000)
  page.on('pageerror', e => errors.push(page.url() + ' ' + e.message))
  page.on('response', r => { if (r.status() >= 500) errors.push(r.status() + ' ' + r.url()) })
  const menu = readFileSync(new URL('../web/src/shell.tsx', import.meta.url), 'utf8').split('export const NAV')[1]!.split('export const onPage')[0]!
  const pages = new Set([...menu.matchAll(/to: '(\/[^']*)'/g)].map(m => m[1]!))
  for (const path of ['/brain/library', '/brain/memory', '/stats/business']) pages.add(path)
  // PART=1/4 checks a quarter of the pages, so four runs can go side by side.
  const [part, parts] = (process.env.PART ?? '1/1').split('/').map(Number) as [number, number], mine = [...pages].filter((_x, i) => i % parts === part - 1 || _x === '/sales/setting')
  for (const sample of [false, true]) {
    if (sample) {
      const id = uuid()
      insert('users', { id, name: 'Dana Sample', email: 'dana@example.test', password_hash: 'x', role: 'setter', status: 'active', created_at: now() })
      insert('setter_days', { user_id: id, day: today(), dials: 22, spoken: 6, bookings: 1, at: now() })
      insert('clients', { id: uuid(), name: 'Example client', status: 'Active', monthly_fee: 1000, created_at: now(), updated_at: now() })
    }
    for (const path of mine) {
      await page.goto(url + path)
      await page.locator('#main').waitFor()
      await page.waitForLoadState('networkidle')
      const body = await page.locator('#main').innerText()
      assert.ok(body.trim() && !/something went wrong|could not open this page|render error/i.test(body), path + ' ' + body.slice(0, 140))
      if (path === '/sales/setting' && sample) assert.match(body, /Goal met.*Meeting booked/)
    }
    console.log(mine.length, sample ? 'seeded pages checked' : 'empty pages checked')
  }
  await page.goto(url + '/admin/connections')
  await page.getByLabel('OpenAI API key').fill('fake-key-never-sent')
  await page.getByRole('button', { name: 'Save key', exact: true }).click()
  await page.getByRole('button', { name: 'Replace key', exact: true }).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(url + '/brain')
  const question = page.getByLabel('Message to Omira Brain')
  await question.fill('Who met their dial goal today?')
  await page.getByRole('button', { name: 'Ask OpenAI', exact: true }).click()
  await page.getByText('Send to OpenAI', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await question.press('Enter')
  await page.getByText(/1 of 1 setters met the goal today/).first().waitFor()
  assert.deepEqual(errors, [])
  console.log('Owner connection, cancellation and mobile local answer passed')
} finally {
  await browser.close()
  stopFinds()
  await app.close()
  closeDb()
  rmSync(dir, { recursive: true, force: true })
}
