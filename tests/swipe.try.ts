// Run after npm run build. A phone swipe must scroll the pages where the whole document scrolls, such as finishing a profile.
// Chrome stops every swipe that starts inside an element that keeps scrolling to itself, even when that element does not scroll.
import { chromium, devices } from 'playwright-core'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const dir = mkdtempSync(join(tmpdir(), 'omira-swipe-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts'), { closeDb, run, insert, uuid, now } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { GRANTS } = await import('../shared/schema.ts')
const app = await build(), url = await app.listen({ host: '127.0.0.1', port: 0 })
const o = createUser({ name: 'Olive Owner', role: 'owner', hash: 'x', email: 'o@t.test' } as any); run("UPDATE users SET avatar='x' WHERE id=?", o)
const id = createUser({ name: 'Favour Member', role: 'setter', hash: 'x', email: 'f@t.test' } as any); run("UPDATE users SET timezone='Africa/Lagos', grants=? WHERE id=?", JSON.stringify((GRANTS as any).setter), id)
insert('staff', { id: uuid(), name: 'Favour Member', user_id: id, status: 'Active', created_at: now(), updated_at: now() } as any)
const s = openSession(id) as any, token = s.token ?? s
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] })
const c = await b.newContext({ ...devices['Pixel 7'] }); await c.addCookies([{ name: 'omira_session', value: token, url }]); const p = await c.newPage(); await p.goto(url + '/', { waitUntil: 'networkidle' })
const y = () => p.evaluate(() => Math.round(scrollY)), say = (good: boolean, m: string) => { console.log(good ? 'PASS' : 'FAIL', m); if (!good) process.exitCode = 1 }
await p.getByRole('heading', { name: /Finish your profile/ }).waitFor()
const cdp = await c.newCDPSession(p)
const swipe = async (d = 500) => { const t=(type:any,y?:number)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:y===undefined?[]:[{x:200,y}]}); await t('touchStart',700); for(let i=1;i<=20;i++){await t('touchMove',700-d*i/20);await p.waitForTimeout(16)} await t('touchEnd'); await p.waitForTimeout(400) }

await swipe(); const far = await y(); say(far > 300, `finishing a profile scrolls with a swipe (${far})`)
for (let i = 0; i < 6; i++) await swipe(600)
say(await p.getByRole('button', { name: /save|finish|go on|continue/i }).last().isVisible() && await p.evaluate(() => scrollY + innerHeight >= document.scrollingElement!.scrollHeight - 4), 'and reaches the end of the page')
await b.close(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }); process.exit()
