// Run after npm run build. The company ID card on a team member's profile, on a laptop and on a phone. Made-up people only.
import assert from 'node:assert/strict'
import { PDFDocument, rgb } from 'pdf-lib'
import { start } from './kit.ts'
const k = await start('idcard'), { page, shot, fits, url, one } = k
const card = async (label: string) => { const d = await PDFDocument.create(), p = d.addPage([340, 215]); p.drawRectangle({ x: 0, y: 165, width: 340, height: 50, color: rgb(0.86, 0.02, 0.02) }); p.drawText('OMIRA STAFFING', { x: 18, y: 182, size: 18, color: rgb(1, 1, 1) }); p.drawText(label, { x: 18, y: 110, size: 20 }); return Buffer.from(await d.save()) }
const file = (name: string, buffer: Buffer) => ({ name, mimeType: 'application/pdf', buffer })
try {
  const boss = k.user('Olive Owner', 'owner'), ada = k.user('Ada Example', 'member'), staff = one('SELECT id FROM staff WHERE user_id=?', ada.id)!.id
  k.run("UPDATE staff SET gender='Female', work_days='[\"Mon\"]', work_start='08:00', work_end='16:00', work_zone='America/New_York', emergency_name='K', emergency_phone='2015550199', emergency_relation='Parent', address='1', city='Enugu', state='Enugu', lat=6.45, lon=7.5, pinned=1, birthday='2000-05-01', telegram='@demo', phone='2015550188'")
  for (const [tag, view] of [['desk', k.desk], ['phone', k.phone]] as any) {
    const p = await page(boss.id, view), row = p.locator('dialog[open] .row').filter({ hasText: 'Company ID card' }).first(), b = (n: string) => row.getByRole('button', { name: n, exact: true })
    await p.goto(url + '/r/staff/' + staff); await b('Upload ID card').waitFor(); await b('Upload ID card').scrollIntoViewIfNeeded(); await shot(p, tag + '-empty')
    const [pick] = await Promise.all([p.waitForEvent('filechooser'), b('Upload ID card').click()]); await pick.setFiles(file('ada-id-card.pdf', await card('Ada Example'))); await row.getByText('ada-id-card.pdf').waitFor(); await row.getByText(/added .* by Olive Owner/).waitFor(); await fits(p, tag); await shot(p, tag + '-added')
    await row.locator('input[type=file]').setInputFiles(file('a-much-longer-file-name-for-the-new-company-id-card-of-ada-example-2027.pdf', await card('New card'))); await row.getByText(/a-much-longer/).waitFor(); await fits(p, tag + ' long name')
    if (tag === 'phone') { await row.getByRole('link').click(); await p.locator('.cv-pages img').first().waitFor(); await shot(p, 'phone-open'); await p.locator('dialog[open]').last().getByRole('button', { name: /Back|Close/ }).first().click(); await row.waitFor() }
    // Their own profile shows it, with nothing to change.
    const me = await page(ada.id, view); await me.goto(url + '/me'); const mine = me.locator('.row').filter({ hasText: 'Company ID card' }).last(); await mine.getByRole('link', { name: /a-much-longer/ }).waitFor(); assert.equal(await mine.getByRole('button').count(), 0); await mine.scrollIntoViewIfNeeded(); await shot(me, tag + '-own'); await fits(me, tag + ' own'); await me.context().close()
    await b('Remove').click(); await p.getByText('Remove the ID card of Ada Example?').waitFor(); await shot(p, tag + '-remove'); await p.locator('dialog[open]').last().getByRole('button', { name: 'Remove', exact: true }).click(); await b('Upload ID card').waitFor(); await p.context().close()
  }
  assert.deepEqual(k.errors, []); k.state.passed = true; console.log('ID card browser check complete')
} finally { await k.stop() }
process.exit(0)
