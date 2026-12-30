// Run after the build. A script people read out loud on the last page of a form, next to the camera. Temporary database, made-up form.
import assert from 'node:assert/strict'
import { start } from './kit.ts'
const k = await start('script'), { page, shot, fits, url, insert, st } = k
try {
  const items = [{ id: 'name', type: 'text', label: 'Full Name', required: true, maps: 'name' }, { id: 'end', type: 'section', label: 'One last step: read a script on video', after: true, help: 'Record a clear video of yourself reading the script below.' },
    { id: 'loud', type: 'note', loud: true, label: 'Speak loud and clear', help: 'We must hear every word.' }, { id: 'tips', type: 'note', label: 'Tips', help: '- Do not rush.' },
    { id: 'sc', type: 'note', script: true, label: 'Read this out loud', help: 'The reason for my call is //\nWe provide trained virtual assistants to cleaning business owners like you,\nhelping you save time, generate more leads, and take all the daily administrative tasks off your plate\nwithout the high cost of hiring in-house.\nDo you have 10 minutes for a quick call so I can show you how?' }, { id: 'film', type: 'file', label: 'Attach your video', required: true, files: 1, mb: 100, secs: 60, kinds: ['video'] }]
  insert('forms', { id: 'st', slug: 'setter', title: 'Appointment Setter Application', intro: 'Made-up introduction.', kind: 'application', status: 'Open', items: JSON.stringify(items), settings: '{}', ...st })
  for (const [tag, view] of [['desk', { viewport: { width: 1280, height: 800 } }], ['phone', k.phone], ['small', { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }]] as [string, any][]) {
    const p = await page(null, view); await p.goto(url + '/f/setter'); await p.locator('.fl-go').click(); await p.locator('.q-body .in').fill('Adaeze Example'); await p.locator('.fl-go').click(); await p.locator('.fl-go').click(); const sc = p.locator('.sc'); await sc.waitFor()
    assert.equal(await sc.locator('p').count(), 5); assert.equal(await sc.locator('.sc-wait').count(), 1); assert.ok(!(await sc.innerText()).includes('//')); assert.ok(await sc.locator('p').first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize) >= 22), 'large letters')
    assert.equal(await p.locator('.fl-rules', { hasText: 'The reason' }).count(), 0); assert.ok(await p.evaluate(() => { const y = (s: string) => document.querySelector(s)!.getBoundingClientRect().top; return y('.fl-rules') < y('.fl-guide') && y('.fl-guide') < y('.sc') && y('.sc') < y('.fl-late .q') }), 'rules, tips, script, then the camera')
    await sc.evaluate((e) => e.scrollIntoView({ block: 'start' })); await fits(p, tag); await shot(p, tag + '-1-script')
    if (tag === 'desk' && !k.safari) {
      await p.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { const c = document.createElement('canvas'); c.width = 320; c.height = 180; const x = c.getContext('2d')!; setInterval(() => { x.fillStyle = '#456'; x.fillRect(0, 0, 320, 180) }, 60); return c.captureStream(15) } }); await p.getByRole('button', { name: /Record it now/ }).click(); const go = p.getByRole('button', { name: 'Start recording' }); await go.waitFor(); await p.waitForTimeout(400); await shot(p, 'desk-2-camera')
      assert.ok(await p.evaluate(() => { const a = document.querySelector('.sc p')!.getBoundingClientRect(), b = document.querySelector('.film-go')!.getBoundingClientRect(); return a.top >= 0 && b.bottom <= innerHeight }), 'the whole script, the camera and the button are on one screen'); await go.click(); await p.waitForTimeout(1500); await p.getByRole('button', { name: 'Stop' }).click(); await p.getByLabel('Your video').waitFor() }
    await p.context().close()
  }
  const b = await page(k.user('Olive Owner', 'owner').id, k.desk); await b.goto(url + '/forms/st'); await b.getByRole('button', { name: /^Read this out loud/ }).click(); const box = b.getByLabel('Make it a script that people read out loud'); assert.ok(await box.isChecked()); await shot(b, 'desk-3-editor')
  assert.deepEqual(k.errors, []); k.state.passed = true; console.log(`script (${k.safari ? 'Safari engine' : 'Edge'}): PASS`)
} finally { await k.stop() }
process.exit(0)
