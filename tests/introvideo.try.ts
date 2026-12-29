// Run after the build. Adding an intro video to an older application, on a laptop and on phones. ENGINE=webkit uses the engine of Safari.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { start } from './kit.ts'
const k = await start('introvideo'), { page, shot, fits, url, insert, one, st } = k, clip = (n: string) => ({ name: n + '.mp4', mimeType: 'video/mp4', buffer: readFileSync(new URL(`./fixtures/${n}.mp4`, import.meta.url)) })
// Safari's engine for Windows hands a video to a Windows player that leaves out the sign-in, so there it only checks the page around it.
const film = 'video-short'
try {
  const items = [{ id: 'name', type: 'text', label: 'Full name', maps: 'name' }, { id: 'why', type: 'long', label: 'Why should we choose you?' }, { id: 'cv', type: 'file', label: 'Attach your CV', kinds: ['document'] }, { id: 'end', type: 'section', label: 'One last step', after: true }, { id: 'intro', type: 'file', label: 'Your intro video', required: true, files: 1, kinds: ['video'] }]
  insert('forms', { id: 'va', slug: 'va', title: 'Full-time application', kind: 'application', status: 'Open', items: JSON.stringify(items), settings: '{}', ...st }); const boss = k.user('Olive Owner', 'owner'), hr = k.user('Hanna Recruiter', 'viewer', { candidates: 3 }), see = k.user('Rita Reader', 'viewer', { candidates: 2 })
  k.run("UPDATE staff SET emergency_name='Kin Person', emergency_phone='2015550199', emergency_relation='Parent', address='1 Demo Road', city='Enugu', state='Enugu', lat=6.45, lon=7.5, pinned=1, birthday='2000-05-01', telegram='@demo', phone='2015550188'")
  const V = [['desk', k.desk, boss, 'dark'], ['phone', k.phone, hr, 'light'], ['small', { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }, hr, 'dark']] as [string, any, any, string][]
  for (const [t] of V) { const a = { name: `Ada ${t} Example`, why: 'A made-up reason.' }; insert('applicants', { id: t, name: a.name, stage: 'New', applied: 1, form_id: 'va', country: 'Nigeria', answers: '[]', ...st }); insert('form_responses', { id: 'r' + t, form_id: 'va', applicant_id: t, answers: JSON.stringify(a), at: st.created_at, updated_at: st.updated_at }) }
  for (const [t, view, who, look] of V) {
    const p = await page(who.id, view, look), left = V.length - V.findIndex((v) => v[0] === t), slot = p.locator('#intro-video'); await p.goto(url + '/r/applicants'); await p.getByText('No intro video yet').first().waitFor(); await fits(p, 'list'); await shot(p, t + '-1-list'); await p.getByRole('link', { name: /No intro video yet/ }).first().click(); await p.waitForURL(/f\.film=none/); await p.waitForTimeout(700); await fits(p, 'filtered'); await shot(p, t + '-2-left'); assert.equal((await (await p.request.get(url + '/api/r/applicants?f.film=none')).json()).total, left)
    await p.goto(url + '/r/applicants/' + t); await p.getByRole('button', { name: 'Add intro video' }).click(); await p.waitForTimeout(500); assert.ok(await slot.evaluate((e) => { const r = e.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0 }), 'the button leads to the place'); await fits(p, 'empty'); await shot(p, t + '-3-empty')
    await slot.locator('input[type=file]').setInputFiles({ name: 'cv.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') }); await slot.getByText('Use an MP4 or MOV file').waitFor(); await slot.getByRole('button', { name: 'Close' }).click()
    await slot.locator('input[type=file]').setInputFiles(clip(film)); await slot.locator('video').waitFor(); await slot.getByText('Added by ' + (who === boss ? 'Olive Owner' : 'Hanna Recruiter')).waitFor(); if (!k.safari) await p.waitForFunction(() => (document.querySelector('#intro-video video') as HTMLVideoElement).readyState > 0); assert.equal(await p.getByRole('button', { name: 'Add intro video' }).count(), 0); await slot.scrollIntoViewIfNeeded(); await fits(p, 'added'); await shot(p, t + '-4-added')
    await p.getByRole('radio', { name: 'In form order' }).or(p.getByRole('button', { name: 'In form order' })).first().click(); await slot.locator('video').waitFor(); await slot.scrollIntoViewIfNeeded(); await fits(p, 'form order'); await shot(p, t + '-5-order')
    if (t === 'desk') { await slot.getByRole('button', { name: 'Remove' }).click(); await p.getByRole('dialog', { name: 'Remove this intro video?' }).getByRole('button', { name: 'Remove' }).click(); await slot.getByText('Not added yet').waitFor(); await slot.locator('input[type=file]').setInputFiles(clip(film)); await slot.locator('video').waitFor() }
    assert.match(one('SELECT answers FROM form_responses WHERE id=?', 'r' + t)!.answers, new RegExp(film)); await p.context().close()
  }
  const r = await page(see.id, k.desk); await r.goto(url + '/r/applicants/desk'); await r.locator('#intro-video video').waitFor(); assert.equal(await r.locator('#intro-video input[type=file]').count(), 0); assert.equal(await r.locator('#intro-video').getByRole('button', { name: 'Remove' }).count(), 0)
  assert.deepEqual(k.errors, []); k.state.passed = true; console.log(`intro video on an application (${k.safari ? 'Safari engine' : 'Edge'}): PASS`)
} finally { await k.stop() }
process.exit(0)
