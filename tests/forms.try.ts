// Run after npm run build. Sending and deleting a form, on a computer and a phone. The QR code picture is read back from the screen.
// ENGINE=webkit uses the engine of Safari. Temporary database, made-up people.
import { chromium, webkit } from 'playwright-core'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { readQr } from './qrread.ts'

const dir = mkdtempSync(join(tmpdir(), 'omira-forms-')), shots = process.env.SHOTS, safari = process.env.ENGINE === 'webkit'; if (shots) mkdirSync(shots, { recursive: true })
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts'), { closeDb, insert, now, one, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts')
const app = await build(), url = await app.listen({ host: '127.0.0.1', port: 0 }), browser = safari ? await webkit.launch() : await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
try {
  const errors: string[] = [], person = (name: string, role: string, grants?: any) => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET avatar='made-up', timezone='America/New_York' WHERE id=?", id); if (grants) run('UPDATE users SET grants=? WHERE id=?', JSON.stringify(grants), id); insert('staff', { id: uuid(), user_id: id, name, status: 'Working', kind: 'Omira staff', created_at: now(), updated_at: now() }); return id }
  const owner = person('Olive Owner', 'owner'), hr = person('Hana Helper', 'hr', { forms: 3, candidates: 3, teamclock: 1 })
  const T = one("SELECT * FROM forms WHERE slug='apply'")!; insert('forms', { ...T, id: 'other', slug: 'virtual-assistant', title: 'DEMO ENTERPRISES, FULL TIME VIRTUAL ASSISTANT Application (FULLY REMOTE)', status: 'Open', updated_at: now() }); run("UPDATE forms SET status='Closed' WHERE slug='apply'"); for (let i = 0; i < 3; i++) insert('form_responses', { id: uuid(), form_id: 'other', answers: '{}', at: now(), updated_at: now() })
  const signin = async (who: string, o: any) => { const c = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', acceptDownloads: true, ...o }); await c.route('**/*', (r) => (r.request().url().startsWith(url + '/') || /^(blob|data):/.test(r.request().url()) ? r.continue() : r.abort())); await c.addCookies([{ name: 'omira_session', value: openSession(who).token, url }]); const p = await c.newPage(); p.setDefaultTimeout(9000); p.on('pageerror', (e) => errors.push(e.message)); p.on('response', (r) => { if (r.status() >= 500) errors.push(r.status() + ' ' + r.url()) }); return p }
  const shot = async (p: any, name: string) => { if (shots) { await p.waitForTimeout(400); await p.screenshot({ path: join(shots, (safari ? 'safari-' : '') + name + '.png') }) } }, fits = async (p: any, what: string) => assert.ok(await p.evaluate(() => { const d = [...document.querySelectorAll('dialog[open]')].at(-1)!; return document.documentElement.scrollWidth <= innerWidth + 1 && d.scrollWidth <= d.clientWidth + 1 }), what + ' scrolls sideways')
  const scan = async (b: Buffer) => { const { data, info } = await sharp(b).removeAlpha().raw().toBuffer({ resolveWithObject: true }), g = new Uint8Array(info.width * info.height); for (let i = 0; i < g.length; i++) g[i] = 0.299 * data[i * 3]! + 0.587 * data[i * 3 + 1]! + 0.114 * data[i * 3 + 2]!; return readQr(g, info.width, info.height).text }
  const more = async (p: any, title: string, item: string) => { await p.getByRole('button', { name: `More for ${title}` }).click(); await p.getByRole('button', { name: item, exact: true }).click() }, main = 'Work with Omira Staffing', big = 'DEMO ENTERPRISES, FULL TIME VIRTUAL ASSISTANT Application (FULLY REMOTE)'

  for (const phone of [false, true]) for (const colorScheme of ['dark', 'light'] as const) {
    if (!phone && colorScheme === 'light' && safari) continue
    const p = await signin(owner, { colorScheme, ...(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 950 } }) }), tag = `${phone ? 'phone' : 'desk'}-${colorScheme}`; await p.addInitScript((l: string) => localStorage.setItem('look', l), colorScheme)
    await p.goto(url + '/forms'); await p.getByRole('button', { name: `More for ${main}` }).click(); assert.deepEqual((await p.locator('button.item').allInnerTexts()).map((s: string) => s.trim()), ['Send or QR code', 'Copy link', 'Answers', 'Statistics', 'Make a copy', 'Delete']); await shot(p, tag + '-menu'); await p.keyboard.press('Escape')
    // Send: the link and the code open the same form.
    await more(p, big, 'Send or QR code'); const d = p.locator('dialog[open]').last(), img = d.locator('.form-qr img'); await img.waitFor(); const link = await d.getByLabel('Link', { exact: true }).inputValue(); assert.equal(link, url.replace(/:\d+$/, '') + (link.match(/:\d+/)?.[0] ?? '') + '/f/virtual-assistant'); await fits(p, 'send box')
    const png = Buffer.from(await img.evaluate(async (i: HTMLImageElement) => { await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d')!.drawImage(i, 0, 0); return c.toDataURL('image/png').split(',')[1]! }), 'base64'); assert.equal(await scan(png), link, 'the picture opens the form'); if (shots && !phone) await sharp(png).toFile(join(shots, (safari ? 'safari-' : '') + 'qr-picture.png'))
    await img.scrollIntoViewIfNeeded(); assert.equal(await scan(await img.screenshot()), link, 'and it scans straight off the screen'); await shot(p, tag + '-send')
    const [get] = await Promise.all([p.waitForEvent('download'), d.getByRole('button', { name: 'Download picture' }).click()]); assert.equal(get.suggestedFilename(), 'virtual-assistant-qr-code.png'); assert.equal(await scan(readFileSync(await get.path())), link)
    if (!phone && colorScheme === 'dark') { const [svg] = await Promise.all([p.waitForEvent('download'), d.getByRole('button', { name: /for a printer/ }).click()]); assert.equal(await scan(await sharp(readFileSync(await svg.path())).flatten({ background: '#fff' }).png().toBuffer()), link) }
    await p.keyboard.press('Escape'); await more(p, main, 'Send or QR code'); await p.getByText('This form is closed.').waitFor(); await p.locator('.form-qr img').waitFor(); await p.keyboard.press('Escape')
    // Delete, change your mind, delete again, and bring it back from Deleted forms.
    await more(p, big, 'Delete'); await p.getByText(/It is open now.*with its 3 answers, and the people who applied stay in Hiring/).waitFor(); await fits(p, 'delete box'); await shot(p, tag + '-delete'); await p.getByRole('button', { name: 'Keep it' }).click(); assert.equal(one("SELECT deleted_at FROM forms WHERE id='other'")!.deleted_at, null)
    await more(p, main, 'Delete'); await p.locator('dialog[open]').last().getByRole('button', { name: 'Delete', exact: true }).click(); await p.getByText('Form deleted').waitFor(); await p.getByRole('button', { name: `More for ${main}` }).waitFor({ state: 'detached' }); assert.ok(one("SELECT deleted_at FROM forms WHERE slug='apply'")!.deleted_at)
    if (colorScheme === 'dark') { await p.getByRole('button', { name: 'Undo' }).click() } else { await p.getByRole('button', { name: 'Deleted forms' }).click(); await p.getByRole('button', { name: 'Bring back' }).click(); await p.waitForTimeout(400); await p.goto(url + '/forms') }
    await p.getByRole('button', { name: `More for ${main}` }).waitFor(); assert.equal(one("SELECT deleted_at FROM forms WHERE slug='apply'")!.deleted_at, null)
    // The same from inside the form.
    await p.goto(url + '/forms/other'); await p.getByRole('button', { name: 'Send', exact: true }).click(); await p.locator('.form-qr img').waitFor(); await p.context().close()
  }
  const h = await signin(hr, { viewport: { width: 1440, height: 950 } }); await h.goto(url + '/forms'); await h.getByRole('button', { name: `More for ${main}` }).click(); assert.ok(!(await h.locator('button.item').allInnerTexts()).some((s) => /Delete/.test(s)), 'only somebody who may delete sees Delete'); await h.context().close()
  assert.deepEqual(errors, []); console.log(`forms (${safari ? 'Safari engine' : 'Edge'}): PASS`)
} finally { await browser.close(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) }
process.exit(0)
