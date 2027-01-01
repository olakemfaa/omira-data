// Exercise the actual profile switches against a Christmas-week calendar.
import { chromium, webkit } from 'playwright-core'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-holidays-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts')
const { closeDb } = await import('../server/db.ts')
const app = await build()
const url = await app.listen({ host: '127.0.0.1', port: 0 })
const browser = process.env.ENGINE === 'webkit' ? await webkit.launch() : await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
try {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1440, height: 940 }, reducedMotion: 'no-preference' })
  await context.route('**/*', r => r.request().url().startsWith(url + '/') ? r.continue() : r.abort())
  const setup = await context.request.post(url + '/api/setup', { data: { name: 'Demo Owner', email: 'pilot@example.test', password: 'example password 24' } })
  assert.equal(setup.status(), 200)
  const page = await context.newPage(), errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(5500)
  await page.clock.setFixedTime(new Date('2026-12-22T12:00:00Z'))
  const capture = async (name: string) => {
    if (process.env.THEME_PREVIEWS) await page.screenshot({ path: join(process.env.THEME_PREVIEWS, name + '.png') })
  }
  const profile = async () => {
    await page.locator('.me-pill').click()
    await page.getByRole('dialog', { name: 'Your menu' }).getByRole('button', { name: 'Your profile' }).click()
    await page.locator('.holiday-settings').waitFor()
  }
  const theme = async (label: string, value: string) => page.getByRole('group', { name: label, exact: true }).getByRole('button', { name: value, exact: true }).click()
  const check = async (key: string, effect: string) => {
    const active = page.locator('.festive[data-effect="' + key + '"].' + effect)
    await active.waitFor()
    assert.equal(await page.locator('.festive').count(), 1)
    assert.equal(await page.locator('.festive .flake').count() > 0, key === 'christmas')
    const special: Record<string, string> = { boxingday: '.lucide-gift', workersday: '.lucide-hard-hat', democracy: '.lucide-vote', nigeria: '.ng-flag', eidadha: '.lucide-lamp', maulud: '.lucide-flower-2', easter: 'ellipse', eidfitr: 'svg:not(.festive-icon)', newyear: '.bit' }
    if (special[key]) assert.ok(await active.locator(special[key]!).count(), key)
    await page.waitForTimeout(500)
    const result = await active.evaluate(root => {
      const visible = Array.from(root.querySelectorAll('span')).filter(p => {
        const rect = p.getBoundingClientRect()
        return rect.width && rect.height && rect.y > 0 && rect.bottom < innerHeight && getComputedStyle(p).opacity !== '0'
      })
      const frame = root.getBoundingClientRect()
      return { full: frame.width === innerWidth && frame.height === innerHeight, pieces: visible.length, animations: root.getAnimations({ subtree: true }).length, palette: document.documentElement.dataset.holiday }
    })
    assert.ok(result.full && result.pieces >= 4 && result.animations > 0, key + JSON.stringify(result))
    assert.equal(result.palette, effect)
  }
  await page.goto(url)
  await check('christmas', 'snow')
  // X hides the greeting and the snow only until the page is left. One closed for good by an older version is back too.
  await page.evaluate(() => localStorage.setItem('omira.holiday.christmas.2026', 'hidden'))
  await page.reload()
  await check('christmas', 'snow')
  for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 940 }]) {
    await page.setViewportSize(size)
    const x = page.getByRole('button', { name: 'Hide the Christmas decorations for now' })
    await x.click()
    await page.locator('.festive').waitFor({ state: 'detached' })
    assert.equal(await page.locator('.festive-note').count(), 0)
    await page.locator('a[href="/r/tasks"]:visible').first().click()
    await page.waitForURL(url + '/r/tasks**')
    await page.locator('a[href="/"]:visible').first().click()
    await page.getByText('Merry Christmas from all of us.').waitFor()
    await check('christmas', 'snow')
    await capture('back-' + size.width)
    await x.click()
    await page.locator('.festive').waitFor({ state: 'detached' })
    await page.reload()
    await check('christmas', 'snow')
  }
  console.log('closed and back passed')
  await profile()
  await theme('Theme', 'Nigerian (green and white)')
  const green = async (mode: string) => {
    await page.waitForTimeout(320)
    const colors = await page.evaluate(() => {
      const color = (s: string) => document.querySelector(s) ? getComputedStyle(document.querySelector(s)!).backgroundColor : s + ' missing'
      return [color('.rail-link[aria-current]'), color('.page-tabs .tabs [aria-current]'), color('.top .btn.main'), color('.manual-dial .btn.main')]
    })
    assert.deepEqual(colors, mode === 'dark' ? ['rgb(0, 122, 78)', 'rgb(14, 45, 32)', 'rgb(0, 122, 78)', 'rgb(0, 122, 78)'] :
      ['rgb(0, 115, 74)', 'rgb(224, 243, 234)', 'rgb(0, 115, 74)', 'rgb(0, 115, 74)'])
  }
  for (const mode of ['Dark', 'Light']) {
    await theme('Colors', mode)
    await page.goto(url + '/sales/manual')
    await page.locator('.manual-dial').waitFor()
    if (!await page.locator('.rail-link[aria-current]').count()) await page.locator('.rail-group > button').filter({ hasText: 'Sales' }).first().click()
    await green(mode.toLowerCase())
    await capture('nigeria-' + mode)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(400)
    const mobile = await page.evaluate(() => ['.phonebar [aria-current]', '.page-tabs .tabs [aria-current]'].map(sel => getComputedStyle(document.querySelector(sel)!).backgroundColor))
    assert.deepEqual(mobile, mode === 'Dark' ? ['rgb(0, 122, 78)', 'rgb(14, 45, 32)'] : ['rgb(0, 115, 74)', 'rgb(224, 243, 234)'])
    await page.setViewportSize({ width: 1440, height: 940 })
    await profile()
  }
  await theme('Colors', 'Dark')
  const looks: Record<string, [string,string]> = {
    christmas: ['Christmas','snow'], boxingday: ['Boxing Day','stars'], newyear: ['New Year','confetti'],
    valentine: ["Valentine's Day",'hearts'], stpatrick: ["St. Patrick's Day",'shamrocks'],
    childrensday: ["Children's Day",'stars'], july4: ['Independence Day (US)','flag'],
    halloween: ['Halloween','bats'], eidfitr: ['Eid al-Fitr','moons'], eidadha: ['Eid al-Adha','moons'],
    maulud: ['Id el Maulud','moons'], easter: ['Easter','eggs'], workersday: ["Workers' Day",'green'],
    democracy: ['Democracy Day','green'], nigeria: ['Nigerian Independence Day','green'], thanksgiving: ['Thanksgiving','leaves']
  }
  for (const [key, [name, effect]] of Object.entries(looks)) {
    await page.locator('.holiday-settings summary').click()
    assert.equal(await page.locator('.holiday-settings details button.link').count(), Object.keys(looks).length)
    await page.getByRole('button', { name: 'Preview ' + name, exact: true }).click()
    await page.waitForURL(url + '/')
    await check(key, effect)
    if (['nigeria','easter','halloween'].includes(key)) await capture('holiday-' + key)
    if (key === 'easter') {
      await profile()
      await page.locator('a.rail-link[href="/"]').first().click()
      await check(key, effect)
      await page.reload()
      await check(key, effect)
    }
    console.log(key, effect, 'passed')
    if (key !== 'thanksgiving') await profile()
  }
  await page.getByRole('button', { name: 'End preview' }).click()
  await page.locator('.festive.snow').waitFor()
  assert.equal(await page.locator('html').getAttribute('data-holiday'), null)
  await profile()
  await theme('Theme', 'Standard (red and black)')
  await theme('Holiday themes', 'Off')
  await page.goto(url)
  await page.locator('.me-pill').waitFor()
  assert.equal(await page.locator('.festive').count(), 0)
  assert.deepEqual(errors, [])
  console.log('Nigerian colors, 16 effects, navigation, reload, end preview and off passed.')
} finally { await browser.close(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) }
