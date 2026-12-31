// Run after npm run build. Pop-up (web push) notifications set up on a device, in a real browser.
// The browser's push service is stubbed (only Google/Apple can really deliver), but everything else is real:
// the service worker, the nudge, the quiet auto-sign-up on open, the settings button, and the server storing the device.
import { chromium, type BrowserContext } from 'playwright-core'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'omira-push-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts'), { closeDb, insert, now, run, uuid, all } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { GRANTS } = await import('../shared/schema.ts'), { settle } = await import('./ready.ts'), { subscribe } = await import('../server/notify.ts')
const real = globalThis.fetch; globalThis.fetch = ((u: any, o: any) => (/^https?:\/\/(127\.0\.0\.1|localhost)/.test(String(u?.url ?? u)) ? real(u, o) : Promise.reject(new Error('no internet in this test')))) as any
const app = await build(), url = await app.listen({ host: '127.0.0.1', port: 0 })
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/pw-browsers/chromium', headless: true, args: ['--no-sandbox'] })

const ok: string[] = [], fail: string[] = []
const check = (good: boolean, msg: string) => { (good ? ok : fail).push(msg) }
const subsFor = (id: string) => all('SELECT endpoint, device FROM push_subs WHERE user_id=?', id)
// Stand in for the browser's push service, which only Google/Apple can run (and which Chromium disables in a test's private window). A real FCM-style endpoint the server accepts.
const STUB = () => { let sub: any = null
  ;(PushManager.prototype as any).getSubscription = async () => sub
  ;(PushManager.prototype as any).subscribe = async () => { const ep = 'https://fcm.googleapis.com/fcm/send/TEST-' + Math.random().toString(36).slice(2)
    sub = { endpoint: ep, toJSON: () => ({ endpoint: ep, keys: { p256dh: 'BPtestp256dhkeyvalue0000000000000000000000000000000000', auth: 'authsecret0000000000' } }), unsubscribe: async () => true }; return sub } }

try {
  // An owner (so setup is done) and a team member with a finished profile (so they are let straight into the app).
  const owner = createUser({ name: 'Olive Owner', role: 'owner', hash: 'unused', email: 'olive@push.test' } as any)
  run("UPDATE users SET avatar='x', timezone='America/New_York', grants=? WHERE id=?", JSON.stringify((GRANTS as any).owner), owner)
  const id = createUser({ name: 'Favour Member', role: 'setter', hash: 'unused', email: 'favour@push.test' } as any)
  run("UPDATE users SET avatar='pic', timezone='Africa/Lagos', grants=? WHERE id=?", JSON.stringify((GRANTS as any).setter), id)
  insert('staff' as any, { id: uuid(), user_id: id, name: 'Favour Member', job_title: 'Appointment setter', status: 'Working', kind: 'Omira staff', photo: 'pic', pay_ngn: 150000, created_at: now(), updated_at: now() } as any)
  run("UPDATE staff SET gender='Female', work_days='[\"Mon\",\"Tue\",\"Wed\",\"Thu\",\"Fri\"]', work_start='08:00', work_end='16:00', work_zone='America/New_York', emergency_name='Kin Person', emergency_phone='2015550199', emergency_relation='Parent', address='1 Demo Road', city='Enugu', state='Enugu', lat=6.45, lon=7.5, pinned=1, birthday='2000-05-01', telegram='@demo', phone='2015550188'")
  settle()
  const token = openSession(id).token
  const openApp = async (grant: boolean): Promise<BrowserContext> => {
    const c = await browser.newContext({ serviceWorkers: 'allow', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: 'dark', timezoneId: 'America/New_York' })
    if (grant) await c.grantPermissions(['notifications'], { origin: url })
    await c.route('**/*', (r) => (r.request().url().startsWith(url + '/') || /^(blob|data):/.test(r.request().url()) ? r.continue() : r.abort()))
    await c.addCookies([{ name: 'omira_session', value: token, url }]); await c.addInitScript(STUB)
    return c
  }

  // 1) A person who has not decided yet is nudged to turn notifications on — on every page.
  const c1 = await openApp(false), p1 = await c1.newPage()
  await p1.goto(url + '/', { waitUntil: 'networkidle' }); await p1.waitForTimeout(1500)
  check(await p1.getByText('Turn on notifications on this device').isVisible().catch(() => false), 'a person who has not decided is nudged to turn notifications on')
  await c1.close()

  // 2) On a device where notifications are allowed, just opening the app signs this device up — no trip to settings.
  check(subsFor(id).length === 0, 'the device is not signed up before opening the app')
  const c2 = await openApp(true), p2 = await c2.newPage()
  await p2.goto(url + '/', { waitUntil: 'networkidle' })
  await p2.waitForFunction(() => true); let tries = 0; while (subsFor(id).length === 0 && tries++ < 40) await p2.waitForTimeout(250)
  check(subsFor(id).length === 1, `opening the app on an allowed device signs it up by itself (${subsFor(id).length} device)`)
  check(/fcm\.googleapis\.com/.test(subsFor(id)[0]?.endpoint ?? ''), 'the sign-up the server stored is a real push endpoint')
  check(!(await p2.getByText('Turn on notifications on this device').isVisible().catch(() => false)), 'the nudge is gone once notifications are allowed')
  // the device shows in the person's own settings list
  const list = await (await real(url + '/api/notifications', { headers: { cookie: 'omira_session=' + token } })).json() as any
  check((list.devices?.length ?? 0) === 1, 'the signed-up device shows in the person\'s notification settings')

  // 3) Everything is in the bell: this device off and on, one kind off, and a device that was turned off stays off.
  const state = () => all('SELECT off FROM push_subs WHERE user_id=?', id)[0]?.off, prefs = () => JSON.parse((all('SELECT prefs FROM users WHERE id=?', id)[0] as any).prefs || '{}').push ?? {}, until = async (f: () => boolean) => { let t = 0; while (!f() && t++ < 40) await p2.waitForTimeout(150); return f() }
  // The stand-in for the push service makes a new address after a reload, so the old one is cleared first.
  run('DELETE FROM push_subs WHERE user_id=?', id); await p2.reload({ waitUntil: 'networkidle' }); await until(() => subsFor(id).length === 1); await p2.getByRole('button', { name: /^Notifications/ }).first().tap(); const box = p2.locator('dialog[open]').last(); await box.getByRole('button', { name: 'Settings' }).tap(); const me = box.getByRole('switch', { name: /^This device/ }); await me.waitFor()
  check(await until(() => true) && (await me.isChecked()), 'the bell shows that this device is on'); if (process.env.SHOTS) await p2.screenshot({ path: process.env.SHOTS + '/bell-phone.png' })
  await me.tap(); check(await until(() => state() === 1), 'the bell turns this device off'); await p2.waitForTimeout(500); await me.tap(); check(await until(() => state() === 0), 'and on again')
  await box.getByRole('switch', { name: /^Payments/ }).tap(); check(await until(() => prefs().money === false), 'one kind of notification can be turned off'); await box.getByRole('button', { name: 'Turn all on' }).tap(); check(await until(() => prefs().money === true), 'and all of them on again')
  check(!(await box.getByRole('switch', { name: /^Client shortlists/ }).isVisible().catch(() => false)), 'a setter does not see the shortlist switch'); await p2.waitForTimeout(500); await me.tap(); await until(() => state() === 1)
  check(subscribe(id, { endpoint: subsFor(id)[0]!.endpoint, keys: {} }, 'x') && state() === 1, 'opening the app does not turn a device back on by itself'); check(subscribe(id, { endpoint: subsFor(id)[0]!.endpoint, keys: {} }, 'x', true) && state() === 0, 'the switch does')
  // The checks above changed the row by hand, so the panel is opened again on a clean sign-up.
  const old = subsFor(id)[0]!.endpoint; if (await me.isChecked()) await me.tap(); await until(() => state() === 1); await p2.waitForTimeout(400); await me.tap(); check(await until(() => subsFor(id).length === 1 && subsFor(id)[0]!.endpoint !== old && state() === 0), 'turning this device on replaces an old sign-up with a fresh one'); await p2.waitForTimeout(500)

  // 4) The test says how far it got. Google's answer is stood in for; the message itself is really delivered to the service worker.
  const cdp = await c2.newCDPSession(p2); let reg = ''; cdp.on('ServiceWorker.workerRegistrationUpdated', (e: any) => { reg = e.registrations.at(-1)?.registrationId ?? reg }); await cdp.send('ServiceWorker.enable')
  const send = box.getByRole('button', { name: 'Send me a test' }); let mode = 'arrive'
  await p2.route('**/api/push/test', async (r) => {
    const tail = subsFor(id)[0].endpoint.slice(-24), test = r.request().postDataJSON().test
    if (mode === 'arrive') await cdp.send('ServiceWorker.deliverPushMessage', { origin: url, registrationId: reg, data: JSON.stringify({ title: 'OMIRA DATA', body: 'test', test }) })
    await r.fulfill({ json: { results: mode === 'other' ? [{ host: 'x', tail: 'another-one1', ok: true }] : [{ host: 'fcm.googleapis.com', tail, ok: mode !== 'refuse', status: mode === 'refuse' ? 403 : undefined }] } })
  })
  for (const [m, words] of [['arrive', 'The test reached this device'], ['refuse', 'The notification service did not accept the test'], ['other', 'This device is not signed up yet'], ['lose', 'it did not arrive in 15 seconds']] as const) {
    mode = m; await send.tap(); check(await p2.getByText(words).waitFor({ timeout: 22_000 }).then(() => true, () => false), `a test that ends as "${m}" says: ${words}`)
    if (m === 'arrive') { const n = await p2.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((x: any) => x.badge)); check(n.some((b) => b.endsWith('/badge-96.png')), 'the pop-up is really shown, with the see-through icon'); if (process.env.SHOT) await p2.screenshot({ path: process.env.SHOT }) }
  }
  await c2.close()
} finally {
  await browser.close(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true })
}
console.log('\nPASS:\n  ' + ok.join('\n  '))
if (fail.length) { console.log('\nFAIL:\n  ' + fail.join('\n  ')); process.exit(1) }
console.log('\nAll ' + ok.length + ' checks passed.')
