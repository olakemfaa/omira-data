// The pricing page in a real browser, on a computer and a phone. Made-up people and a made-up naira rate.
import assert from 'node:assert/strict'
import { start } from './kit.ts'
const { user, page, shot, fits, stop, state, errors, url, desk, phone, run, saveSetting, setting } = await start('pricing')
try {
  saveSetting('fx_manual', 1480)
  const boss = user('Olive Owner', 'owner'),
    sam = user('Sam Setter', 'setter', { dialer: 3, leads: 2 })
  run("UPDATE staff SET gender='Female', work_days='[\"Mon\",\"Tue\",\"Wed\",\"Thu\",\"Fri\"]', work_start='08:00', work_end='16:00', work_zone='America/New_York', emergency_name='Kin Person', emergency_phone='2015550199', emergency_relation='Parent', address='1 Demo Road', city='Enugu', state='Enugu', lat=6.45, lon=7.5, pinned=1, birthday='2000-05-01', telegram='@demo', phone='2015550188'")
  for (const [kind, o, look] of [
    ['desk', desk, 'dark'],
    ['phone', phone, 'light']
  ] as const) {
    const p = await page(boss.id, o, look)
    await p.goto(url + '/sales/pricing')
    await p.getByText('₦888,000 / month').waitFor()
    const month = p.getByRole('row', { name: /^Month/ })
    if (kind === 'desk') {
      await month.getByText('$416.22').waitFor()
      await month.getByText('₦272,000').waitFor()
      // Another wage changes every amount at once, and is kept only when saved.
      await p.getByLabel('Hourly wage in naira').fill('2000')
      await p.getByText('That is $1.35 an hour').waitFor()
      await month.getByText('₦320,000').waitFor()
      assert.equal(setting('va_wage', null), null)
      await p.getByRole('button', { name: 'Save as usual full-time wage' }).click()
      await p.getByText('Saved as the usual full-time wage').waitFor()
      assert.deepEqual(setting('va_wage', null), { full: 2000, part: 2200 })
      await p.getByLabel('Hourly wage in naira').fill('9000')
      await p.getByText(/costs as much as the client pays/).waitFor()
      // Part time brings its own usual wage.
      await p.getByLabel('Hours per month').fill('80')
      await month.getByText('₦176,000').waitFor()
      assert.equal(await p.getByLabel('Hourly wage in naira').inputValue(), '2200')
      await p.getByLabel('Hours per month').fill('40')
      await p.getByText('Choose at least 80 hours per month to see the amounts.').waitFor()
      await p.getByLabel('Hours per month').fill('160')
      // The naira rate moves everything.
      await p.getByRole('button', { name: 'Change rate' }).click()
      await p.getByRole('dialog').getByLabel('Rate').fill('1600')
      await p.getByRole('button', { name: 'Use this rate' }).click()
      await p.getByText('₦960,000 / month').waitFor()
      saveSetting('fx_manual', 1480)
      await p.reload()
      await p.getByText('₦888,000 / month').waitFor()
    }
    await month.getByText('₦320,000').waitFor()
    await fits(p, kind)
    await shot(p, kind, true)
    await p.locator('.va-split').scrollIntoViewIfNeeded()
    await p.locator('.va-key').last().evaluate((e) => e.scrollIntoView({ block: 'center' }))
    await shot(p, kind + '-table')
    if (kind === 'desk') {
      const box = p.locator('.va-price [data-sensitive]'),
        look = () => box.evaluate((e) => JSON.stringify([getComputedStyle(e).filter, getComputedStyle(e).visibility, getComputedStyle(e).color]))
      const was = await look()
      await p.getByRole('button', { name: 'Hide sensitive information' }).first().click()
      await p.waitForTimeout(300)
      assert.notEqual(await look(), was, 'wage and margin are covered')
      await shot(p, 'desk-hidden')
    }
    await p.context().close()
  }
  // A setter sees the price in both currencies, but no pay and no margin. A proposal never shows naira.
  const s = await page(sam.id, desk)
  await s.goto(url + '/sales/pricing')
  await s.getByText('₦888,000 / month').waitFor()
  assert.equal(await s.getByText('What the assistant earns').count(), 0)
  assert.equal(await s.getByText('Omira keeps').count(), 0)
  assert.equal(await s.getByRole('button', { name: 'Change rate' }).count(), 0)
  await shot(s, 'setter')
  const b = await page(boss.id, desk)
  await b.goto(url + '/sales/pricing')
  await b.getByRole('button', { name: 'Use in proposal' }).click()
  await b.getByRole('dialog').getByText('$600.00 / month').waitFor()
  assert.equal(await b.getByRole('dialog').getByText('₦').count(), 0)
  assert.deepEqual(errors, [])
  state.passed = true
  console.log('PASS pricing')
} finally {
  await stop()
}
