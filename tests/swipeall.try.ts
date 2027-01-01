// Run after npm run build. On a phone, one finger must scroll every page, from wherever it is put down.
import { chromium, devices } from 'playwright-core'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const dir = mkdtempSync(join(tmpdir(), 'omira-swipeall-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'fatal' })
const { build } = await import('../server/main.ts'), { closeDb, insert, now, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts')
const app = await build(), url = await app.listen({ host: '127.0.0.1', port: 0 }), o = createUser({ name: 'Olive Owner', role: 'owner', hash: 'x', email: 'o@t.test' } as any); run("UPDATE users SET avatar='x' WHERE id=?", o)
for (let i = 0; i < 30; i++) { const staff = uuid(), t = now(), d = t.slice(0, 10); insert('staff', { id: staff, name: 'Demo Person ' + i, status: 'Working', kind: 'Omira Staff', created_at: t, updated_at: t }); insert('staff_payments', { id: uuid(), paid_on: d, staff_id: staff, recipient: 'Demo Person ' + i, category: 'Salary', amount_ngn: 1000 * i, rate: 1500, amount_usd: i, status: 'Sent', created_at: t, updated_at: t }); insert('tasks', { id: uuid(), title: 'Demo task ' + i, status: 'To do', assignee_id: o, created_by: o, due_on: d, created_at: t, updated_at: t }); insert('leads', { id: uuid(), business_name: 'Demo Shop ' + i, lead_at: t, created_at: t, updated_at: t }); insert('clients', { id: uuid(), name: 'Demo Client ' + i, status: 'Active', created_at: t, updated_at: t }) }
const paths = process.env.PATHS?.split(',') ?? [...new Set(['/', '/me', ...[...readFileSync('web/src/shell.tsx', 'utf8').matchAll(/to: ?'(\/[^']+)'/g)].map((m) => m[1]!)])], bad: string[] = [], still: string[] = []
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] }), token = openSession(o).token
const one = async () => {
  const c = await b.newContext({ ...devices['Pixel 7'], viewport: { width: 412, height: 620 }, reducedMotion: 'reduce', serviceWorkers: 'block' }); await c.route('**/*', (r) => (r.request().url().startsWith(url) ? r.continue() : r.abort())); await c.addCookies([{ name: 'omira_session', value: token, url }]); const p = await c.newPage(), cdp = await c.newCDPSession(p), touch = (type: any, y?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x: 190, y }] })
  const where = () => p.evaluate(() => { const m = document.getElementById('main'), d = document.scrollingElement!; return { at: Math.round([d, ...document.querySelectorAll('#main, #main *')].reduce((n, e) => n + e.scrollTop, 0)), room: Math.max(m ? m.scrollHeight - m.clientHeight : 0, d.scrollHeight - d.clientHeight) } })
  for (let path; (path = paths.shift()); ) {
    await p.goto(url + path); await p.locator('#main').waitFor({ timeout: 8000 }).catch(() => undefined); await p.waitForTimeout(700); if ((await where()).room < 60) { still.push(path); continue }
    for (const from of [150, 210, 270, 330, 400, 470, 520]) {
      await p.evaluate(() => { document.getElementById('main')?.scrollTo(0, 0); scrollTo(0, 0); for (const e of document.querySelectorAll('#main *')) if (e.scrollTop) e.scrollTop = 0 }); const hit = await p.evaluate((y) => { let e = document.elementFromPoint(190, y), s = ''; for (let n = 0; e && n < 7; n++, e = e.parentElement) s += `${e.tagName.toLowerCase()}.${String((e as any).className?.baseVal ?? e.className).trim().split(/\s+/).join('.')} < `; return s }, from)
      const was = (await where()).at; await touch('touchStart', from); for (let i = 1; i <= 8; i++) { await touch('touchMove', from - 20 * i); await p.waitForTimeout(12) } await touch('touchEnd'); await p.waitForTimeout(150); if ((await where()).at - was < 20) bad.push(`${path} from ${from}: ${hit}`)
    }
  }
  await c.close()
}
await Promise.all([one(), one(), one(), one()])
console.log('Too short to scroll:', still.join(' ')); console.log(bad.length ? 'FAIL\n' + bad.sort().join('\n') : 'PASS every page scrolls with one finger'); if (bad.length) process.exitCode = 1
await b.close(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }); process.exit()
