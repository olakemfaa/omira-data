// Run after the build. A picture or PDF opens inside the app with a Back button, so an installed app on a phone has no dead ends.
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { PDFDocument } from 'pdf-lib'
import { start } from './kit.ts'
const k = await start('peek'), { page, shot, fits, url, insert, st } = k, { store } = await import('../server/files.ts')
try {
  const items = [{ id: 'name', type: 'text', label: 'Full Name', maps: 'name' }, { id: 'cv', type: 'file', label: 'Attach your CV' }, { id: 'face', type: 'file', label: 'Attach a CLEAR picture of your FULL face' }, { id: 'odd', type: 'file', label: 'Attach your certificate' }]
  insert('forms', { id: 'va', slug: 'assistant', title: 'Made-up job', intro: '', kind: 'application', status: 'Open', items: JSON.stringify(items), settings: '{}', ...st })
  const pdf = await PDFDocument.create(); for (const t of ['Page one', 'Page two']) pdf.addPage([400, 560]).drawText(t, { x: 60, y: 460, size: 30 })
  const add = (name: string, data: Buffer) => { const f = store({ name, data } as any, { resource: 'applicants', recordId: 'p1' } as any); return { id: f.id, name, size: data.length } }
  const face = add('me.jpg', await sharp({ create: { width: 900, height: 1200, channels: 3, background: '#c98b5e' } }).jpeg().toBuffer()), cv = add('cv.pdf', Buffer.from(await pdf.save())), odd = add('certificate.docx', Buffer.from('made up'))
  const answers = { name: 'Adaeze Example', cv: [cv], face: [face], odd: [odd] }
  insert('applicants', { id: 'p1', name: 'Adaeze Example', stage: 'New', form_id: 'va', answers: JSON.stringify(answers), ...st }); insert('form_responses', { id: 'r1', form_id: 'va', answers: JSON.stringify(answers), applicant_id: 'p1', at: st.created_at } as any)
  const boss = k.user('Olive Owner', 'owner'), tiny = await sharp({ create: { width: 90, height: 90, channels: 3, background: '#c98b5e' } }).png().toBuffer()
  for (const [tag, view] of [['phone', k.phone], ['desk', k.desk]] as [string, any][]) {
    const p = await page(boss.id, view), top = () => p.locator('dialog.full-page').last(), back = () => top().getByRole('button', { name: 'Back', exact: true }), at = url + '/r/applicants/p1'
    await p.goto(url + '/r/applicants'); await p.goto(at); const link = (id: string) => p.locator(`a[href="/api/files/${id}"]`).first(), n = () => p.locator('dialog[open]').count(); await link(face.id).waitFor(); const had = await n()
    await link(face.id).click(); await p.locator('.peek img').waitFor(); await back().waitFor(); assert.equal(await n(), had + 1); await fits(p, 'picture'); await shot(p, tag + '-1-picture'); await p.locator('.peek button').click(); await p.locator('.peek.big').waitFor(); await shot(p, tag + '-2-bigger')
    await back().click(); await p.locator('.peek').waitFor({ state: 'detached' }); assert.equal(await n(), had, 'the application is still open'); assert.equal(p.url(), at)
    // The phone's own back closes the picture and nothing else.
    await link(face.id).click(); await p.locator('.peek img').waitFor(); await p.goBack(); await p.locator('.peek').waitFor({ state: 'detached' }); assert.equal(await n(), had); assert.equal(p.url(), at); await p.goForward(); await p.waitForTimeout(200); assert.equal(await p.locator('.peek').count(), 0); await p.goBack()
    if (tag === 'phone') {
      await link(cv.id).click(); await p.locator('.cv-pages img').nth(1).waitFor(); await p.waitForFunction(() => { const i = document.querySelector<HTMLImageElement>('.peek img, .cv-pages img'); return !!i?.naturalWidth }); assert.equal(await p.locator('.cv-pages img').count(), 2); await fits(p, 'pdf'); await shot(p, 'phone-3-pdf'); await back().click(); await p.locator('.cv-pages').waitFor({ state: 'detached' })
      await link(odd.id).click(); await p.getByText('cannot be shown here').waitFor(); await shot(p, 'phone-4-other'); await back().click(); assert.equal(p.url(), at)
    }
    // A picture in the client handbook opens the same way.
    if (tag === 'phone') { await p.route('**/api/handbook/picture/**', (r) => r.fulfill({ contentType: 'image/png', body: tiny })); await p.evaluate(() => { const a = document.createElement('a'); a.id = 'hb'; a.href = '/api/handbook/picture/x'; a.target = '_blank'; a.innerHTML = '<img src="/api/handbook/picture/x" alt="Step 1">'; document.body.append(a); a.click() }); await p.locator('.peek img').waitFor(); await back().click(); await p.locator('.peek').waitFor({ state: 'detached' }); assert.equal(p.url(), at) }
    await p.context().close()
  }
  // The preview of a form has a way out too, also when it was opened in the same window.
  const p = await page(boss.id, k.phone); await p.goto(url + '/forms/va'); await p.evaluate(() => { history.pushState({ n: 1 }, '', '/f/assistant?preview=1'); dispatchEvent(new PopStateEvent('popstate')) }); await p.getByRole('button', { name: 'Close preview' }).waitFor(); await fits(p, 'preview'); await shot(p, 'phone-5-preview'); await p.getByRole('button', { name: 'Close preview' }).click(); await p.getByRole('heading', { name: 'Made-up job' }).or(p.getByLabel('Title')).first().waitFor(); assert.equal(p.url(), url + '/forms/va')
  // Somebody without access gets nothing from the page pictures either.
  const other = k.user('Sam Setter', 'agent'), q = await page(other.id, k.phone); await q.goto(url); for (const path of ['pages', 'pages/1']) assert.ok([403, 404].includes(await q.evaluate(async (u) => (await fetch(u)).status, `/api/files/${cv.id}/${path}`)))
  assert.deepEqual(k.errors.filter((e) => !/403|404/.test(e)), []); k.state.passed = true; console.log(`picture viewer (${k.safari ? 'Safari engine' : 'Edge'}): PASS`)
} finally { await k.stop() }
process.exit(0)
