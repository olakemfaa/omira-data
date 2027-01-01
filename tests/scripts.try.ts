// Run after npm run build. Call scripts on a computer and a phone: upload, read, choose one before calling, and the review of a call.
// Made-up people and calls. SCRIPT=<file> tries a real script file from this computer; nothing leaves it.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { start } from './kit.ts'
import { KPIS } from '../shared/kpis.ts'

const k = await start('scripts'), { insert, uuid, now, one, run, url, st, fits, shot } = k
const TEXT = `GATEKEEPER
Prospect: Hi, good (morning/afternoon), how can I help?
You (If you have DM name): Hi, could you pass me to (DM NAME)?
You: This is (NAME), it is about supporting your business
DECISION MAKER
You: My name is (NAME). We provide trained assistants who take office work away. Would you be opposed to a quick 10-minute call?
OBJECTION HANDLING
"We already have staff for that."
You: That is good, I am not calling to replace anybody.
"We have no budget"
You: I understand. Did you look into it before?`
try {
  const boss = k.user('Olive Owner', 'owner'), sam = k.user('Sam Setter', 'setter', { setterhub: 1, calls: 1, dialer: 3, meetings: 1, followups: 1, leads: 2, playbook: 2 }), sheet = uuid(), lead = uuid(), camp = uuid()
  insert('sheets', { id: sheet, name: 'Cleaning (NJ)', industry: 'Commercial cleaning', ...st }); insert('campaigns', { id: camp, name: 'Cleaners in New Jersey', sheet_id: sheet, status: 'Running', max_attempts: 5, daily_goal: 160, booking_goal: 1, setters: '[]', ...st })
  for (let i = 0; i < 6; i++) insert('leads', { id: i ? uuid() : lead, sheet_id: sheet, business_name: `Demo Cleaning ${i}`, dm_name: 'Dana Jones', state: 'NJ', town: 'Edison', industry: 'Commercial cleaning', phone: `(201) 555-010${i}`, phone_norm: `201555010${i}`, stage: 'New', attempts: 0, row_no: i, ...st })
  insert('playbook', { id: uuid(), kind: 'Rules', name: 'Words we never use', status: 'Approved', body: 'Never promise a start date.', ...st })
  k.settle(); const file = process.env.SCRIPT ? { name: 'VA Cold Call Script (Commercial Cleaning Company).pdf', mimeType: 'application/pdf', buffer: readFileSync(process.env.SCRIPT) } : { name: 'Cleaning script.txt', mimeType: 'text/plain', buffer: Buffer.from(TEXT) }

  // Upload two at once, then read one.
  const p = await k.page(boss.id, k.desk, 'light'); await p.goto(url + '/sales/playbook'); await p.getByText('No scripts yet').waitFor(); await shot(p, 'list-empty')
  await p.locator('input[type=file]').setInputFiles([file, { name: 'Print shop script.txt', mimeType: 'text/plain', buffer: Buffer.from(TEXT.replace('supporting your business', 'your print orders')) }]); await p.getByText('2 scripts uploaded').waitFor(); await p.locator('.doc-line').nth(1).waitFor(); await fits(p, 'list')
  const main = one("SELECT id FROM playbook WHERE kind='Script' ORDER BY length(body) DESC")!.id, parts = JSON.parse(one('SELECT parts FROM playbook WHERE id=?', main)!.parts); const steps = [{ id: 's1', part: parts.parts[0].title, name: 'Ask for the owner', listen: 'Asks for the owner or manager by name.' }, { id: 's2', part: parts.parts[1].title, name: 'Say why you call', listen: 'Trained assistants who take office work away.' }, { id: 's3', part: parts.parts[1].title, name: 'Ask for the quick call', listen: 'Asks for a quick call with the manager.' }]
  run("UPDATE playbook SET ai_state='done', parts=? WHERE id=?", JSON.stringify({ ...parts, steps }), main)
  const SEGS = [['Sam Setter', 'Hi, good morning, could you pass me to Dana please?', 0, 4], ['Customer', 'This is Dana.', 4, 6], ['Sam Setter', 'Great, my name is Sam. We provide trained assistants who take office work away.', 6, 20], ['Customer', 'It is too busy now, maybe after the year in January.', 20, 24], ['Sam Setter', 'No problem. What is a good email, and is January fifteenth good for a call back?', 24, 31], ['Customer', 'Yes, that is fine. Thank you.', 31, 34]].map(([speaker, text, a, b]) => ({ speaker, text, start: a, end: b }))
  const items = KPIS.map((x, i) => ({ id: x.id, name: x.name, points: i === 1 ? 2 : 3, did: 'You greeted them and quickly reached the owner. You moved into the pitch without delay.', improve: i === 1 ? 'Your opening did not give a reason to keep listening. Say in the first line that you take office work off the owner.' : 'Nothing major here. Keep doing this.', quote: i === 1 ? 'could you pass me to Dana please' : '', at: i === 1 ? 0 : null }))
  const review = { kind: 'kpis', items, total: 17, of: 18, score: 94.4, keep: 'You stayed calm when they said it was too busy.', lesson: 'Give a stronger reason to keep listening in your first line.', pace: { wpm: 148, fillers: 1, share: 71 }, by: 'Claude', script: { id: main, name: one('SELECT name FROM playbook WHERE id=?', main)!.name, steps: [{ ...steps[0], result: 'said', quote: 'could you pass me to Dana please', at: 0, tip: '' }, { ...steps[1], result: 'partly', quote: 'We provide trained assistants', at: 6, tip: 'Add that it gives the owner time back.' }, { ...steps[2], result: 'missed', quote: '', at: null, tip: 'Ask: would you be opposed to a quick call?' }], answers: [{ quote: 'It is too busy now', at: 20, to: 'No time right now', answered: 'in their own words', tip: '' }] } }
  const call = uuid(); insert('calls', { id: call, lead_id: lead, user_id: sam.id, title: 'Demo Cleaning 0', direction: 'Outbound', started_at: now(), ended_at: now(), confirmed_at: now(), seconds: 34, outcome: 'Callback requested', segments: JSON.stringify(SEGS), transcript: 'x', score: 94.4, review: JSON.stringify(review), script_id: main, ai_state: 'done', ...st })
  await p.goto(`${url}/sales/playbook/${main}`); await p.getByText('What the AI listens for').waitFor(); await p.getByText('Ask for the owner').first().waitFor(); await fits(p, 'script'); await shot(p, 'script', true); await p.locator('.script-ob summary').first().click(); await shot(p, 'script-objection')
  await p.locator('#main').getByRole('button', { name: 'Change', exact: true }).last().click(); let b = p.locator('dialog[open]').last(); await b.getByLabel('Step 1', { exact: true }).fill('Ask for the owner by name'); await shot(p, 'steps'); await b.getByRole('button', { name: 'Save' }).click(); await b.waitFor({ state: 'hidden' }); await p.getByText('Ask for the owner by name').waitFor()
  await p.locator('#main').getByRole('button', { name: 'Change', exact: true }).first().click(); b = p.locator('dialog[open]').last(); await b.getByLabel('The script').waitFor(); await shot(p, 'words'); await b.getByRole('button', { name: 'Cancel' }).click()
  await p.goto(url + '/sales/playbook'); await p.getByText('1 calls, average').or(p.getByText('average 17')).first().waitFor(); await shot(p, 'list')
  await p.goto(url + '/sales/playbook/grading'); await p.getByText('Acknowledges the concern before responding').waitFor(); await fits(p, 'grading'); await shot(p, 'grading', true); await p.locator('#main').getByRole('button', { name: 'Change', exact: true }).click(); await p.getByLabel('What to look for in Tonality').waitFor()
  await p.goto(url + '/sales/playbook/notes'); await p.getByText('Words we never use').first().waitFor(); assert.equal(await p.getByText('Print shop script').count(), 0, 'scripts are not in the other list'); await fits(p, 'notes'); await shot(p, 'notes')

  // The same call where nobody objected and they hung up: out of 15, and the page says why.
  const short = uuid(), less = items.map((x, i) => (i === 4 ? { ...x, points: null, improve: '', did: 'They hung up before you could answer.' } : i === 5 ? { ...x, points: 0, improve: 'Ask for the email earlier.', did: 'The call ended before you could close.' } : x)); insert('calls', { id: short, lead_id: lead, user_id: sam.id, title: 'Demo Cleaning 1', direction: 'Outbound', started_at: now(), ended_at: now(), confirmed_at: now(), seconds: 34, outcome: 'Not interested', segments: JSON.stringify(SEGS), transcript: 'x', score: 73.3, review: JSON.stringify({ ...review, items: less, total: 11, of: 15, score: 73.3 }), script_id: main, ai_state: 'done', ...st })

  // The setter, on both: chooses before calling, sees it during the call, and reads the review.
  for (const [name, o, look] of [['desk', k.desk, 'light'], ['phone', k.phone, 'dark']] as const) if (!process.env.ONLY || process.env.ONLY === name) {
    run('UPDATE dial_sessions SET ended_at=? WHERE ended_at IS NULL', now()); run('DELETE FROM lead_leases'); run("DELETE FROM settings WHERE key LIKE '%script%'")
    const q = await k.page(sam.id, o, look); await q.goto(url + '/sales/playbook'); await q.locator('.doc-line').first().waitFor(); assert.equal(await q.locator('input[type=file]').count(), 0, 'a setter cannot upload'); await fits(q, name + ' list'); await shot(q, name + '-list'); await q.goto(`${url}/sales/playbook/${main}`); await q.getByText('What the AI listens for').waitFor(); await fits(q, name + ' script'); await shot(q, name + '-script')
    await q.goto(url + '/sales/dialer'); await q.getByLabel('Which script are you using?').selectOption(main); await q.getByText('The AI checks your calls against this script').waitFor(); await fits(q, name + ' start'); await shot(q, name + '-start')
    await q.getByRole('button', { name: 'Start calling' }).click(); await q.getByText(/^Calling in/).first().waitFor(); await q.locator('.script .say-you').first().waitFor({ state: 'attached' }); assert.equal(await q.locator('.script').getByText('(NAME)').count(), 0, 'the names are filled in'); await q.waitForTimeout(400); await fits(q, name + ' call'); await shot(q, name + '-call'); if (name === 'phone') { await q.locator('.script').scrollIntoViewIfNeeded(); await shot(q, 'phone-call-script') }
    await q.getByRole('button', { name: /^Objections \(/ }).click(); await q.waitForTimeout(300); await shot(q, name + '-objections')
    await q.goto(`${url}/sales/calls/${call}`); await q.getByText('Against the script').waitFor(); await q.getByText('Used the script').or(q.getByText('Own words')).first().waitFor(); await fits(q, name + ' review'); assert.deepEqual(await q.locator('.call-words .said-by').evaluateAll((L) => L.map((e) => e.firstChild!.textContent)), ['Appointment setter', 'Prospect', 'Appointment setter', 'Prospect', 'Appointment setter', 'Prospect']); await q.getByText('What was said').scrollIntoViewIfNeeded(); await shot(q, name + '-said'); await shot(q, name + '-review', true); await q.getByText('How the call was graded').scrollIntoViewIfNeeded(); await shot(q, name + '-review-kpis'); await q.getByText('Against the script').scrollIntoViewIfNeeded(); await shot(q, name + '-review-script'); assert.equal(await q.locator('.kpi-why').count(), 0, 'nothing to explain when it is out of 18')
    await q.goto(`${url}/sales/calls/${short}`); await q.getByText('Why out of 15, not 18?').waitFor(); await q.getByText('11 out of 15 is the same as 13.2 out of 18').waitFor(); await q.getByText('How the call was graded').scrollIntoViewIfNeeded(); await fits(q, name + ' why'); await shot(q, name + '-why')
    await q.goto(url + '/sales/calls'); await q.getByText('17/18').first().waitFor(); await q.getByText('Objection Handling did not come up').first().waitFor(); await fits(q, name + ' calls'); await shot(q, name + '-calls'); await q.goto(url + '/sales/manual'); await q.getByLabel('Which script are you using?').waitFor(); await fits(q, name + ' manual'); await shot(q, name + '-manual', true)
  }
  assert.deepEqual(k.errors, []); k.state.passed = true; console.log('scripts: PASS')
} finally { await k.stop() }
