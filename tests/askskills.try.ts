// Run after the build. Earlier applicants pick their skills: the shared link, a private link, and the box where our team sends them. ENGINE=webkit uses the engine of Safari.
import assert from 'node:assert/strict'
import { start } from './kit.ts'
const k = await start('askskills'), { page, shot, fits, url, insert, one, st } = k
try {
  const put = (id: string, name: string, o: any = {}) => insert('applicants', { id, name, stage: 'New', applied: 1, country: 'Nigeria', email: id + '@example.test', whatsapp: '0803 111 2' + String(100 + id.charCodeAt(0)), answers: '[]', ...st, ...o })
  put('ada', 'Ada Example', { whatsapp: '0803 111 2222' }); put('bea', 'Bea Example-With-A-Very-Long-Family-Name', { stage: 'Shortlisted' }); put('cy', 'Cy Example'); const boss = k.user('Olive Owner', 'owner')
  const small = { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }, go = (p: any, n: string) => p.getByRole('button', { name: n }).click()
  for (const [t, view, who] of [['desk', k.desk, 'ada'], ['phone', k.phone, 'bea'], ['small', small, 'cy']] as [string, any, string][]) {
    const p = await page(null, view); await p.goto(url + '/skills'); await p.getByRole('heading', { name: 'Tell us your skills' }).waitFor(); assert.equal(await p.locator('.way-out').count(), 0); await fits(p, 'who'); await shot(p, t + '-1-who'); await go(p, 'Continue'); await p.getByText('Enter your email address and').waitFor()
    const a = one('SELECT * FROM applicants WHERE id=?', who)!; await p.getByLabel('Email address').fill(a.email); await p.getByLabel('WhatsApp number').fill('08030000000'); await go(p, 'Continue'); await p.getByText('We could not find an application').waitFor(); await shot(p, t + '-2-wrong'); await p.getByLabel('WhatsApp number').fill(a.whatsapp.replace(/^0/, '+234 ')); await go(p, 'Continue')
    await p.getByText('Which skills do you have?').waitFor(); await fits(p, 'choose'); await shot(p, t + '-3-choose', true); await go(p, 'Save my skills'); await p.getByText('Tap at least one skill.').waitFor(); await p.getByRole('button', { name: 'Data entry' }).click(); await p.getByRole('button', { name: 'Appointment setting' }).click(); await p.getByLabel('Anything else you are good at?').fill('Sign language'); await p.getByText('2 chosen').waitFor(); await go(p, 'Save my skills')
    await p.getByRole('heading', { name: 'Thank you' }).waitFor(); await fits(p, 'thanks'); await shot(p, t + '-4-thanks'); assert.deepEqual(JSON.parse(one('SELECT skills FROM applicants WHERE id=?', who)!.skills), ['Data entry', 'Appointment setting', 'Sign language']); await go(p, 'Change my skills'); await p.getByText('2 chosen').waitFor(); await p.goto(url + '/skills/nothing'); await p.getByText('This link does not work').waitFor(); await p.context().close(); k.run("UPDATE applicants SET skills=NULL WHERE id=?", who)
    // Our team.
    const m = await page(boss.id, view); await m.goto(url + '/r/applicants'); await m.getByRole('button', { name: /Ask for skills/ }).click(); const d = m.locator('dialog[open]').last(); await d.getByText('One link for everybody').waitFor(); await fits(m, 'ask'); await shot(m, t + '-5-ask'); const w = d.getByRole('link', { name: 'Ask Ada Example on WhatsApp' }), href = decodeURIComponent((await w.getAttribute('href'))!); assert.match(href, /^https:\/\/wa\.me\/2348031112222\?text=Hello Ada,/); assert.match(href, /\/skills\/[\w-]{30,}/)
    await w.evaluate((x: HTMLAnchorElement) => { x.addEventListener('click', (e) => e.preventDefault()) }); await w.scrollIntoViewIfNeeded(); await w.click(); await d.getByText(/^(Asked|Opened the link) /).first().waitFor(); await shot(m, t + '-6-asked'); await d.getByRole('button', { name: 'Done' }).click()
    await m.goto(url + '/r/applicants/bea'); await m.getByText('No skills chosen yet.').waitFor(); await fits(m, 'one'); await shot(m, t + '-7-one')
    if (t !== 'desk') { await m.goto(url + '/skills'); await m.locator('.way-out').getByRole('button', { name: 'Back' }).waitFor() } await m.context().close()
  }
  assert.deepEqual(k.errors, []); k.state.passed = true; console.log(`skills asked later (${k.safari ? 'Safari engine' : 'Edge'}): PASS`)
} finally { await k.stop() }
process.exit(0)
