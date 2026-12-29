// The team clicks through a whole form without answering anything, and somebody halfway through meets a question that was added.
import assert from 'node:assert/strict'
import { start } from './kit.ts'
const k = await start('formpreview'), { url, page, shot, fits } = k, { insert, now, one, run } = await import('../server/db.ts')
const Q = (id: string, type: string, label: string, o: any = {}) => ({ id, type, label, required: true, ...o }), t = now()
const items = [Q('name', 'text', 'Full Name', { maps: 'name' }), Q('dob', 'date', 'Your date of birth?'), Q('job', 'select', 'Employment status', { options: ['Employed', 'Student', 'Unemployed'] }), Q('before', 'yesno', 'Have you done this before?'), Q('what', 'long', 'Tell us about it', { show: { q: 'before', op: 'is', v: 'Yes' } }), Q('tools', 'multi', 'Which tools do you know?', { options: ['Email', 'Chat'] }), Q('ok', 'consent', 'Client information', { options: ['I keep it private'] }), Q('cv', 'file', 'Attach your CV', { kinds: ['document'] }), { id: 'last', type: 'section', label: 'One last step: your intro video', after: true }, { id: 'tips', type: 'note', label: 'Tips', help: '- Smile' }, Q('film', 'file', 'Attach your intro video', { kinds: ['video'] })]
const form = (id: string, slug: string, items: any[], settings: any = {}) => insert('forms', { id, slug, title: 'Made-up assistant job', intro: 'Tell us about yourself.', kind: 'application', status: 'Open', items: JSON.stringify(items), settings: JSON.stringify(settings), created_at: t, updated_at: t })
form('va', 'assistant', items, { progress: true, thanks: 'Thank you. We will call you.' }); form('two', 'short', items.slice(0, 1)); form('one', 'onepage', [items[0], items[3], items[4]], { onePage: true })
const count = (q: string) => (one(q) as any).n
try {
  const boss = k.user('Olive Owner', 'owner')
  for (const [tag, view] of [['desk', k.desk], ['phone', k.phone]] as [string, any][]) {
    const p = await page(boss.id, view), head = (x: string) => p.locator('.fl-stage .q > .lab, .fl-stage h1').filter({ hasText: x }).first().waitFor(), next = () => p.locator('.fl-go').click()
    await p.goto(url + '/f/assistant?preview=1'); await head('Made-up assistant job'); await p.getByText('no need to answer').waitFor(); await fits(p, 'start'); await shot(p, tag + '-1-start'); await next()
    for (const q of ['Full Name', 'date of birth', 'Employment status', 'done this before', 'Tell us about it', 'Which tools', 'Client information', 'Attach your CV']) { await head(q); await fits(p, q); if (q === 'Full Name') await shot(p, tag + '-2-first'); if (q === 'Tell us about it') { await p.getByText('People only see this question if they answer "Yes" to "Have you done this before?".').waitFor(); await shot(p, tag + '-3-only-if') } assert.equal(await p.locator('.fl-wrong').count(), 0); await p.getByRole('button', { name: 'Close preview' }).waitFor(); await next() }
    await head('Confirm your answers'); await fits(p, 'check'); await shot(p, tag + '-4-check'); await p.goBack(); await head('Attach your CV'); await next(); await next(); await head('One last step'); await shot(p, tag + '-5-last'); await p.getByRole('button', { name: 'Send application' }).click(); await head('Sent'); await p.getByText('Thank you. We will call you.').waitFor(); await p.getByText('Nothing was sent.').waitFor(); await fits(p, 'end'); await shot(p, tag + '-6-end')
    await p.getByRole('button', { name: 'Go through it again' }).click(); await head('Made-up assistant job')
    // Answering still works in a preview, and the form follows the answer.
    await next(); await head('Full Name'); await p.locator('.q-body .in').fill('Test'); await next(); await next(); await next(); await head('done this before'); await p.getByText('No', { exact: true }).click(); await head('Which tools')
    await p.goto(url + '/f/onepage?preview=1'); await p.getByText('Tell us about it').waitFor(); await p.getByRole('button', { name: 'Send application' }).click(); await p.getByRole('heading', { name: 'Sent' }).waitFor(); await p.context().close()
  }
  assert.equal(count('SELECT COUNT(*) n FROM form_responses') + count('SELECT COUNT(*) n FROM form_opens') + count('SELECT COUNT(*) n FROM form_drafts'), 0, 'a preview leaves nothing behind')
  // A visitor who types ?preview=1 still has to answer.
  const v = await page(null, k.phone); await v.goto(url + '/f/assistant?preview=1'); await v.locator('.fl-go').click(); await v.locator('.q-body .in').waitFor(); await v.locator('.fl-go').click(); await v.locator('.fl-wrong').waitFor(); await v.context().close()
  // Somebody has the form open while a question is added: they are taken to it, then they can send.
  const a = await page(null, k.phone); await a.goto(url + '/f/short'); await a.locator('.fl-go').click(); await a.locator('.q-body .in').fill('Ada Example'); await a.locator('.fl-go').click(); await a.getByText('Confirm your answers').waitFor()
  run("UPDATE forms SET items=? WHERE id='two'", JSON.stringify([items[0], { ...items[2], since: now() }])); await a.getByRole('button', { name: 'Send application' }).click(); await a.locator('.q > .lab').filter({ hasText: 'Employment status' }).waitFor(); assert.equal(count('SELECT COUNT(*) n FROM form_responses'), 0); await shot(a, 'phone-7-added'); await a.getByText('Student', { exact: true }).click(); await a.getByText('Confirm your answers').waitFor(); await a.getByRole('button', { name: 'Send application' }).click(); await a.getByText('Sent', { exact: true }).waitFor()
  assert.equal(JSON.parse((one('SELECT answers FROM form_responses') as any).answers).job, 'Student'); assert.equal(count("SELECT COUNT(*) n FROM form_opens WHERE form_id='two'"), 1)
  // In the builder a new question starts compulsory, and one that is turned off says so.
  const b = await page(boss.id, k.desk); await b.goto(url + '/forms/two'); await b.getByText('Every question is compulsory unless you turn that off.').waitFor(); await b.getByRole('button', { name: 'Short answer', exact: true }).first().click(); const box = b.getByLabel('Compulsory: people cannot go on without answering'); await box.waitFor(); assert.ok(await box.isChecked()); await shot(b, 'desk-8-builder'); await box.uncheck(); await b.getByText('(optional)').first().waitFor(); await shot(b, 'desk-9-optional')
  assert.deepEqual(k.errors, []); k.state.passed = true; console.log(`form preview (${k.safari ? 'Safari engine' : 'Edge'}): PASS`)
} finally { await k.stop() }
process.exit(0)
