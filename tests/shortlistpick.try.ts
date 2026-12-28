// Run after the build. Making a shortlist: choosing from proposals or searching, and saving one before there are VAs.
// ENGINE=webkit uses the engine of Safari. Temporary database, made-up people.
import assert from 'node:assert/strict'
import { start } from './kit.ts'
const k = await start('shortlistpick'), { page, shot, fits, url, insert, one, uuid, st } = k
try {
  const boss = k.user('Olive Owner', 'owner'), lead = (business_name: string, o: any) => { const id = uuid(); insert('leads', { id, business_name, stage: 'New', state: 'AZ', ...o, ...st }); return id }
  const a = lead('Demo Shine Cleaning', { dm_name: 'Pat Jones', email: 'pat@demo.test', phone: '(212) 555-0101' }); lead('Zebra Demo Prints', { dm_name: 'Zoe Print', email: 'zoe@demo.test', phone: '(212) 555-0103' })
  insert('proposals', { id: uuid(), name: 'Demo Shine Cleaning', lead_id: a, status: 'Waiting on decision', town: 'Phoenix', state: 'AZ', owner_id: boss.id, ...st }); insert('proposals', { id: uuid(), name: 'Demo Bright Offices', contact_name: 'Bea Bright', status: 'Sent', owner_id: boss.id, ...st })
  for (const [tag, view] of [['desk', k.desk], ['phone', k.phone], ['small', { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }]] as [string, any][]) for (const look of tag === 'small' ? ['dark'] : ['dark', 'light']) {
    const p = await page(boss.id, view, look), box = p.locator('dialog[open]').last(), who = box.getByRole('combobox', { name: 'Who is it for?' }), val = (l: string) => box.getByLabel(l, { exact: true }).inputValue(); await p.goto(url + '/team/shortlists'); await p.getByRole('button', { name: /New shortlist|Make the first one/ }).first().click()
    // Opens as a list of the people with a proposal.
    await who.click(); await box.getByRole('option', { name: /Demo Shine Cleaning/ }).waitFor(); assert.equal(await box.getByRole('option').count(), 2); await fits(p, 'list'); await shot(p, `${tag}-${look}-1-list`); await box.getByRole('option', { name: /Demo Shine Cleaning/ }).click(); assert.deepEqual([await val('Their name'), await val('Business'), await val('Email'), await val('Mobile phone')], ['Pat Jones', 'Demo Shine Cleaning', 'pat@demo.test', '(212) 555-0101'])
    // Searching reaches the leads too, and another choice leaves nothing of the first one behind.
    await who.click(); await who.fill('zebra'); await box.getByRole('option', { name: /Zebra Demo Prints/ }).waitFor(); await shot(p, `${tag}-${look}-2-search`); await who.press('Enter'); await p.waitForFunction(() => [...document.querySelectorAll('dialog[open] input')].some((x) => (x as HTMLInputElement).value === 'zoe@demo.test')); assert.equal(await val('Their name'), 'Zoe Print')
    await box.getByLabel('Their name', { exact: true }).fill('Typed By Me'); await who.click(); await who.fill('bright'); await box.getByRole('option', { name: /Demo Bright Offices/ }).click(); assert.deepEqual([await val('Their name'), await val('Business'), await val('Email'), await val('Mobile phone')], ['Typed By Me', 'Demo Bright Offices', '', '']); await fits(p, 'filled'); await shot(p, `${tag}-${look}-3-filled`)
    await box.getByRole('button', { name: 'Save without VAs' }).click(); await p.getByText('Nobody is on this page yet.').waitFor(); await p.getByRole('button', { name: 'Choose the VAs' }).waitFor(); assert.equal(await p.getByRole('button', { name: 'Send it' }).count(), 0); await fits(p, 'waiting'); await shot(p, `${tag}-${look}-4-waiting`, true)
    const s = one('SELECT * FROM shortlists ORDER BY rowid DESC LIMIT 1')!; assert.equal(s.vas, '[]'); assert.equal(s.lead_id, null); const v = await page(null, view); await v.goto(`${url}/shortlist/${s.token}`); await v.getByText('We are still choosing').waitFor(); assert.ok(!/\b0\b/.test(await v.locator('h1').innerText())); await fits(v, 'prospect'); await shot(v, `${tag}-${look}-5-prospect`)
    await p.goto(url + '/team/shortlists'); await p.getByText('Still need VAs').first().waitFor(); await fits(p, 'all'); await shot(p, `${tag}-${look}-6-all`, true); await p.context().close()
  }
  assert.deepEqual(k.errors, []); k.state.passed = true; console.log(`choosing who a shortlist is for (${k.safari ? 'Safari engine' : 'Edge'}): PASS`)
} finally { await k.stop() }
process.exit(0)
