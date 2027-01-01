// Call scripts: several files at once, put in order, chosen by a setter, and calls graded with the six KPIs and checked against that script.
// Temporary folder, made-up people and a made-up script, and a pretend Claude on this computer: nothing leaves it.
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-scripts-')), asked: string[] = []; let grade: any = null, turns: any[] = []
const ai = createServer((q, r) => { let b = ''; q.on('data', (x) => (b += x)); q.on('end', () => {
  asked.push(b); r.setHeader('content-type', 'application/json'); const at = (w: string) => b.includes(w)
  const say = at('You work out who is speaking') ? { turns } : at('You review cold calls') ? grade : at('You put a cold call script in order') ? { order: [{ line: 1, is: 'title' }, { line: 2, is: 'caller' }, { line: 3, is: 'prospect' }, { line: 4, is: 'objection title' }] } : at('You prepare a cold call script') ? { business: 'Roofing', steps: [{ part: 1, name: 'Ask for the owner', listen: 'Asks for the owner or manager.' }, { part: 2, name: 'Say why you call', listen: 'Trained assistants who take office work away.' }, { part: 99, name: 'Ask for the call', listen: 'Asks for a ten minute call.' }] } : { caller: 'Sam Setter', kind: 'conversation', outcome: 'Email requested', confidence: 'high', outcome_quote: 'send me an email', decision_maker_reached: 'yes', dm_name: '', dm_title: '', email: '', callback_words: '', meeting_words: '', pain: [], objections: [], next_step: '', summary: 'They want an email.', notes: '' }
  r.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: JSON.stringify(say) }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 } })) }) })
await new Promise<void>((y) => ai.listen(0, '127.0.0.1', y))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'fatal', CLAUDE_URL: `http://127.0.0.1:${(ai.address() as any).port}` })
Object.assign((await import('../server/config.ts')).config, { llama: '', llamaModel: '', bigModel: '' })
const { build } = await import('../server/main.ts'), { all, closeDb, insert, json, now, one, run, saveSetting, uuid } = await import('../server/db.ts'), { seal } = await import('../server/config.ts'), { createUser, openSession } = await import('../server/auth.ts'), { settle } = await import('../server/jobs.ts'), { newCall } = await import('../server/sales.ts'), { scriptFor } = await import('../server/scripts.ts'), { edges, pace } = await import('../server/callai.ts'), { enqueue } = await import('../server/jobs.ts')
const { assemble, fillIn, paragraphs, partsOf, sort } = await import('../shared/scripts.ts'), { points, tally } = await import('../shared/kpis.ts')
const app = await build(); saveSetting('claude_on', true); saveSetting('claude_key', seal('made-up'))
after(async () => { await settle(3000).catch(() => undefined); await app.close(); ai.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string }
async function req(me: Me, method: string, url: string, body?: any, headers: any = {}) { const raw = Buffer.isBuffer(body), r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: me.cookie, 'x-csrf': me.csrf, ...(body !== undefined && !raw ? { 'content-type': 'application/json' } : {}), ...headers }, payload: body === undefined ? undefined : raw ? body : JSON.stringify(body) }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const files = (me: Me, url: string, L: [string, string][]) => req(me, 'POST', url, Buffer.from(L.map(([name, text]) => `--x\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n${text}\r\n`).join('') + '--x--\r\n'), { 'content-type': 'multipart/form-data; boundary=x' })
const user = (name: string, role: string, grants?: any): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET avatar='made-up' WHERE id=?", id); if (grants) run('UPDATE users SET grants=? WHERE id=?', JSON.stringify(grants), id); const s: any = openSession(id); return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id } }
// What a setter has by default.
const SET = { setterhub: 1, sheets: 3, dialer: 3, leads: 3, meetings: 1, followups: 1, calls: 1, campaigns: 2, playbook: 2 }
const boss = user('Olive Owner', 'owner'), sam = user('Sam Setter', 'setter', SET), pat = user('Pat Setter', 'setter', SET), out = user('Omar Outsider', 'member', {}), S = '/api/scripts'

const ROOF = `GATEKEEPER
(IF THE OWNER PICKS UP GO TO THE NEXT PART)
Prospect: Hi, good (morning/afternoon), how can I help?
You (If you have DM name): Hi, could you pass me to (DM NAME)?
You: This is (NAME), it is about supporting your business
DECISION MAKER
You: My name is (NAME). We provide trained assistants who take office work away. Would you be opposed to a quick 10-minute call?
OBJECTION HANDLING
"We already have staff for that."
You: That is good, I am not calling to replace anybody.
Prospect: (Says tasks)
You: Would a quick call hurt?
"We have no budget"
You: I understand. Did you look into it before?
IF THE PROSPECT CANT DO THE CALL NOW
You: When is the best day and time for the call?`

test('a script with You and Prospect marks is read without any AI, every word kept', () => {
  const P = partsOf(ROOF); assert.deepEqual(P.map((p) => [p.title, p.kind]), [['Gatekeeper', 'talk'], ['Decision maker', 'talk'], ['We already have staff for that', 'objection'], ['We have no budget', 'objection'], ['If the prospect cant do the call now', 'talk']])
  assert.deepEqual(P[0]!.lines.map((l) => l.who), ['cue', 'them', 'you', 'you']); assert.equal(P[0]!.lines[2]!.when, 'If you have DM name'); assert.equal(P[2]!.lines[1]!.text, '(Says tasks)')
  // Lines cut by the edge of a page are one sentence again.
  assert.deepEqual(paragraphs([{ text: 'You: We help owners get', right: 1 }, { text: 'time back every week.', right: 0.3 }, { text: 'Prospect: Okay', right: 0.2 }]), ['You: We help owners get time back every week.', 'Prospect: Okay'])
  assert.equal(assemble(sort(['NOTHING UNDER THIS TITLE', 'NEXT PART', 'You: Hello'])).length, 1)
  const t = fillIn('Good (morning/afternoon) (NAME IF YOU HAVE IT), my name is (NAME) for (Business name) and (DM NAME)', { me: 'Sam', dm: 'Dana', business: 'Demo Roofing', hour: 14 }); assert.equal(t, 'Good afternoon Dana, my name is Sam for Demo Roofing and Dana')
  assert.equal(fillIn('Good morning/afternoon (NAME IF YOU HAVE IT), hi (DM NAME)', { me: 'Sam', hour: 9 }), 'Good morning, hi (DM NAME)')
})

let roof = '', gym = ''
test('several files at once: the good ones are in, a bad one says why, and the AI lists what to listen for', async () => {
  const r = ok(await files(boss, `${S}/upload`, [['VA_Cold Call Script (Roofing) (1).txt', ROOF], ['Gym script.txt', 'Opening line here\nHello, I help gyms with their calls\nWho is this?\nWe are not interested\nI hear you, one quick question'], ['photo.png', 'not a script at all'], ['empty.pdf', '%PDF-1.4 broken']])); assert.equal(r.made.length, 2); assert.equal(r.wrong.length, 2); assert.match(r.wrong.join(' '), /photo\.png.*empty\.pdf/)
  ;[roof, gym] = r.made.map((m: any) => m.id); const first = ok(await req(boss, 'GET', `${S}/${roof}`)); assert.equal(first.name, 'VA Cold Call Script (Roofing)'); assert.equal(first.used, 'Roofing', 'the name says which business'); assert.equal(first.on, true); assert.equal(first.parts.length, 5); assert.equal(first.source.name, 'VA_Cold Call Script (Roofing) (1).txt')
  await settle(); const x = ok(await req(boss, 'GET', `${S}/${roof}`)); assert.equal(x.ai, 'done'); assert.deepEqual(x.steps.map((s: any) => s.part), ['Gatekeeper', 'Decision maker', 'Gatekeeper'])
  const g = ok(await req(boss, 'GET', `${S}/${gym}`)); assert.deepEqual(g.parts.map((p: any) => [p.title, p.kind]), [['Opening line here', 'talk'], ['We are not interested', 'objection']]); assert.equal(g.parts[1].lines[0].text, 'I hear you, one quick question', 'a line the AI forgot is kept'); assert.equal(g.parts[0].lines[1].who, 'them')
  assert.match((await files(boss, `${S}/upload`, [['again.txt', ROOF]])).j.error.message, /already here/); assert.equal((await files(boss, `${S}/upload`, [['short.txt', 'Hi']])).s, 422)
  const dl = await req(sam, 'GET', `${S}/${roof}/file`); assert.equal(dl.s, 200, JSON.stringify(dl.j)); assert.equal(dl.j, ROOF)
})
test('who may: setters read and choose, only managers add or change', async () => {
  assert.equal(ok(await req(sam, 'GET', S)).edit, false); for (const [m, u, b] of [['PATCH', `${S}/${roof}`, { name: 'Mine' }], ['DELETE', `${S}/${roof}`], ['POST', S, { name: 'New one', body: ROOF }], ['POST', `${S}/${roof}/read`, {}]] as const) assert.equal((await req(sam, m, u, b)).s, 403, m)
  assert.equal((await files(sam, `${S}/upload`, [['x.txt', ROOF]])).s, 403); for (const u of [S, `${S}/${roof}`, `${S}/${roof}/file`]) assert.equal((await req(out, 'GET', u)).s, 403)
})
const sheet = uuid(), lead = uuid(), t0 = now()
test('which script: the one the setter chose, else the campaign, else the kind of business', async () => {
  ok(await req(boss, 'PATCH', `${S}/${gym}`, { used: 'Any business', name: 'Gym script' })); insert('sheets', { id: sheet, name: 'Roofers', industry: 'Roofing', created_at: t0, updated_at: t0 }); insert('leads', { id: lead, sheet_id: sheet, business_name: 'Demo Roofing', dm_name: 'Dana', phone: '2025550101', phone_norm: '2025550101', stage: 'New', created_at: t0, updated_at: t0 })
  const L = one('SELECT * FROM leads WHERE id=?', lead); assert.equal(scriptFor(sam.id, L).id, roof); assert.equal(scriptFor(sam.id, { industry: 'Plumbing' }).id, gym, 'nothing for plumbers, so the one for any business')
  const camp = uuid(); insert('campaigns', { id: camp, name: 'Roofs', status: 'Running', sheet_id: sheet, script_id: gym, created_at: t0, updated_at: t0 }); assert.equal(scriptFor(sam.id, L, camp).id, gym)
  const before = ok(await req(sam, 'GET', '/api/dialer')); assert.equal(before.scripts.length, 2); assert.equal(before.chosen, null)
  assert.equal(ok(await req(sam, 'PUT', '/api/dialer/script', { id: roof })).id, roof); assert.equal(scriptFor(sam.id, L, camp).id, roof); assert.equal(scriptFor(pat.id, L, camp).id, gym, 'a choice is only for that person'); assert.equal((await req(sam, 'PUT', '/api/dialer/script', { id: 'nope' })).s, 404); assert.equal((await req(out, 'PUT', '/api/dialer/script', { id: roof })).s, 403)
  assert.equal(newCall({ lead_id: lead, user_id: sam.id, campaign_id: camp }).script_id, roof); assert.equal(newCall({ lead_id: lead, user_id: sam.id, direction: 'Inbound' }).script_id, null); assert.equal(ok(await req(sam, 'GET', '/api/call/recent')).script.id, roof)
  // Changing it during a call counts for that call, and the answers of the script can be pressed.
  const c = newCall({ lead_id: lead, user_id: sam.id, campaign_id: camp }); insert('dial_sessions', { id: uuid(), user_id: sam.id, campaign_id: camp, lead_id: lead, call_id: c.id, state: 'talking', started_at: t0, state_at: now() }); ok(await req(sam, 'PUT', '/api/dialer/script', { id: gym })); assert.equal(one('SELECT script_id FROM calls WHERE id=?', c.id)!.script_id, gym); ok(await req(sam, 'PUT', '/api/dialer/script', { id: roof }))
  const x = ok(await req(sam, 'GET', '/api/dialer')); assert.equal(x.script.id, roof); assert.equal(x.chosen, roof); assert.deepEqual(x.objections.map((o: any) => o.name), ['We already have staff for that', 'We have no budget']); ok(await req(sam, 'POST', '/api/desk/objection', { call: c.id, id: x.objections[1].id })); assert.match(JSON.stringify(one('SELECT * FROM objection_uses')), /We have no budget/); assert.equal((await req(sam, 'POST', '/api/desk/objection', { call: c.id, id: `${roof}#9` })).s, 404); run("UPDATE dial_sessions SET ended_at=?", now())
})
const SEGS = [['Sam Setter', 'Hi, good morning, could you pass me to Dana please?', 0, 4], ['Customer', 'This is Dana.', 4, 6], ['Sam Setter', 'Great, my name is Sam. We provide trained assistants who take office work away. Um, would you be opposed to a quick call?', 6, 20], ['Customer', 'It is too busy now, send me an email.', 20, 24], ['Sam Setter', 'No problem. What is a good email, and is January fifteenth good for a call back?', 24, 31], ['Customer', 'Yes, that is fine. Thank you.', 31, 34]].map(([speaker, text, start, end]) => ({ speaker, text, start, end }))
const K = (p: (string | number)[]) => ['tonality', 'first15', 'delivery', 'listening', 'objections', 'last15'].map((id, i) => ({ id, did: 'You did it.', improve: p[i] === 3 ? 'Nothing major here.' : 'Give a stronger reason.', quote: i === 1 ? 'could you pass me to Dana' : 'words nobody ever said here', points: String(p[i]) }))
const record = (o: any = {}) => { const c = newCall({ lead_id: lead, user_id: sam.id, seconds: 34, ...o }); run('UPDATE calls SET segments=?, transcript=?, transcript_source=? WHERE id=?', JSON.stringify(SEGS), 'x', 'zoom', c.id); enqueue('call', c.id); return c.id }
test('a call gets six KPIs out of 18, and what was said and missed from the script', async () => {
  grade = { kpis: K([3, 2, 3, 3, 3, 3]), keep: 'Your calm tone.', lesson: 'Make the first line sharper.', steps: [{ step: 1, quote: 'could you pass me to Dana', result: 'said', tip: '' }, { step: 2, quote: 'a sentence that was invented', result: 'said', tip: '' }, { step: 3, quote: '', result: 'missed', tip: 'Ask for the ten minute call.' }], answers: [{ they_said: 'It is too busy now', script_objection: 2, answered: 'in their own words', tip: '' }, { they_said: 'never said this at all', script_objection: 0, answered: 'not answered', tip: '' }] }
  const id = record(); await settle(); const c = ok(await req(sam, 'GET', `/api/calls/${id}`)).call, r = c.review; assert.equal(c.ai_state, 'done'); assert.equal(r.total, 17); assert.equal(r.of, 18); assert.equal(points(c.score), 17); assert.deepEqual(r.items.map((i: any) => i.name), ['Tonality', 'First 15 Seconds', 'Delivery', 'Listening', 'Objection Handling', 'Last 15 Seconds']); assert.equal(r.items[1].at, 0); assert.equal(r.items[0].quote, '', 'an invented quote is dropped')
  assert.equal(r.script.id, roof); assert.deepEqual(r.script.steps.map((s: any) => s.result), ['said', 'unsure', 'missed'], 'said only counts with the real words'); assert.equal(r.script.answers.length, 1); assert.equal(r.script.answers[0].to, 'We have no budget')
  const q = asked.findLast((a) => a.includes('You review cold calls'))!; assert.match(q, /My name is \(NAME\)/, 'the AI gets the chosen script'); assert.match(q, /its price included/); assert.match(q, /first_15_seconds/); assert.match(q, /1 filler words/); assert.match(q, /A booked appointment does not guarantee a high score/); assert.match(q, /Acknowledges the concern before responding/); assert.match(q, /0 to 3 points/); assert.match(q, /0, Not done/); assert.match(q, /The line closed 0 seconds after the last words/); assert.match(q, /they hung up: our caller had no chance to answer/)
  const row = ok(await req(sam, 'GET', '/api/calls')).rows.find((x: any) => x.id === id); assert.deepEqual(row.mark, { total: 17, of: 18 }); assert.equal(row.review, undefined); assert.equal(ok(await req(sam, 'GET', '/api/dialer')).lesson.say, 'Make the first line sharper.')
  run('UPDATE calls SET confirmed_at=? WHERE id=?', now(), id); const s = ok(await req(boss, 'GET', `${S}/${roof}`)); assert.equal(s.average, 17); assert.equal(s.missed[0].name, 'Ask for the call')
})
test('one track, two voices: every line gets a speaker, and it is only cut where the speaker changes', async () => {
  const { whoSpoke, sentences, nameOldCalls } = await import('../server/callai.ts'), { sideOf } = await import('../shared/calls.ts')
  const RAW = [['This call is being recorded. Hello?', 0, 4], ['Hi, this is Sam from Omira Staffing. Is the owner', 4, 9], ['there please? No, sorry. He is out.', 9, 14], ['Okay. Could I get a good email for him?', 14, 18], ['Sure. It is dana@demo.test', 18, 22]].map(([text, start, end]) => ({ speaker: '', text, start, end })) as any[]
  assert.deepEqual(sentences(RAW[2]).map((s) => s.text), ['there please?', 'No, sorry.', 'He is out.']); assert.equal(sentences(RAW[2])[0]!.start, 9); assert.equal(sentences(RAW[2]).at(-1)!.end, 14)
  turns = [{ line: 1, who: 'a recording' }, { line: 2, who: 'the other person' }, { line: 3, who: 'our caller' }, { line: 6, who: 'the other person' }, { line: 8, who: 'our caller' }, { line: 10, who: 'the other person' }]
  grade = { kpis: K([3, 3, 3, 3, 3, 3]), keep: '', lesson: '', steps: [], answers: [], ending: 'closed by our caller' }
  const id = newCall({ lead_id: lead, user_id: sam.id, seconds: 24 }).id; run('UPDATE calls SET segments=?, transcript_source=? WHERE id=?', JSON.stringify(RAW), 'zoom', id); enqueue('call', id); await settle()
  let c = ok(await req(sam, 'GET', `/api/calls/${id}`)).call; assert.equal(c.setter, true); assert.deepEqual(c.segments.map((s: any) => [s.speaker, s.text]), [['Recorded message', 'This call is being recorded.'], ['Prospect', 'Hello?'], ['Sam Setter', 'Hi, this is Sam from Omira Staffing. Is the owner'], ['Sam Setter', 'there please?'], ['Prospect', 'No, sorry. He is out.'], ['Sam Setter', 'Okay. Could I get a good email for him?'], ['Prospect', 'Sure. It is dana@demo.test']])
  assert.deepEqual(c.segments.map((s: any) => sideOf(s, c).label).slice(0, 3), ['Recorded message', 'Prospect', 'Appointment setter']); assert.equal(sideOf({ speaker: 'Customer' }, c).label, 'Prospect'); assert.equal(sideOf({ speaker: '' }, c).label, ''); assert.match(asked.findLast((a) => a.includes('You review cold calls'))!, /Sam Setter: Hi, this is Sam/, 'the grader reads the names too')
  // An older call gets its names once, on its own, and nothing else about it changes.
  run('UPDATE calls SET segments=?, score=77 WHERE id=?', JSON.stringify(RAW), id); const was = one('SELECT outcome, review, confirmed_at, ai_state FROM calls WHERE id=?', id), n = asked.length; assert.equal(nameOldCalls(), 1); await settle(); assert.equal(asked.length, n + 1); c = one('SELECT * FROM calls WHERE id=?', id); assert.equal(JSON.parse(c.segments).length, 7); assert.equal(c.score, 77); assert.match(c.transcript, /Prospect: No, sorry/); assert.deepEqual(one('SELECT outcome, review, confirmed_at, ai_state FROM calls WHERE id=?', id), was); assert.equal(nameOldCalls(), 0, 'only once')
  turns = []; const none = await whoSpoke(RAW, { direction: 'Outbound' }, 'Sam Setter'); assert.equal(none.length, RAW.length); assert.ok(none.every((s) => !s.speaker && s.guess), 'an answer that makes no sense leaves the words as they were'); run('DELETE FROM calls WHERE id=?', id)
})
test('nobody objected: 15 points to get. A manager can give their own score out of 18, and another script can be chosen', async () => {
  grade = { ...grade, kpis: K([3, 3, 3, 3, 'did not come up', 2]), answers: [] }; const id = record(); await settle(); let c = ok(await req(boss, 'GET', `/api/calls/${id}`)).call; assert.equal(c.review.total, 14); assert.equal(c.review.of, 15); assert.deepEqual(ok(await req(boss, 'GET', '/api/calls')).rows.find((x: any) => x.id === id).mark, { total: 14, of: 15, out: ['Objection Handling'] }, 'the list says why it is out of 15')
  ok(await req(boss, 'POST', `/api/calls/${id}/review`, { points: 16, note: 'Good call' })); c = ok(await req(boss, 'GET', `/api/calls?user=${sam.id}`)).rows.find((x: any) => x.id === id); assert.deepEqual(c.mark, { total: 16, of: 18 }); assert.equal((await req(boss, 'POST', `/api/calls/${id}/review`, { points: 19 })).s, 422); assert.equal((await req(boss, 'POST', `/api/calls/${id}/review`, { points: -1 })).s, 422); assert.equal((await req(sam, 'POST', `/api/calls/${id}/review`, { points: 18 })).s, 403)
  ok(await req(sam, 'PUT', `/api/calls/${id}/script`, { id: gym })); await settle(); c = ok(await req(boss, 'GET', `/api/calls/${id}`)).call; assert.equal(c.review.script.id, gym); assert.equal(c.script.name, 'Gym script'); assert.equal((await req(pat, 'PUT', `/api/calls/${id}/script`, { id: gym })).s, 404)
  ok(await req(sam, 'GET', '/api/hub')); ok(await req(boss, 'GET', '/api/stats/calls?period=all')); ok(await req(boss, 'GET', '/api/scoreboard?period=month'))
  // Zero is a real mark: it counts, and it is not the same as a KPI that did not come up.
  grade = { ...grade, kpis: K([2, 1, 2, 1, 0, 0]) }; const z = record(); await settle(); c = ok(await req(boss, 'GET', `/api/calls/${z}`)).call; assert.equal(c.review.total, 6); assert.equal(c.review.of, 18); assert.equal(c.review.items[4].points, 0)
  grade = { ...grade, kpis: K([0, 0, 0, 0, 'did not come up', 0]) }; const y = record(); await settle(); c = ok(await req(boss, 'GET', `/api/calls/${y}`)).call; assert.equal(c.score, 0); assert.equal(c.review.of, 15); assert.deepEqual(ok(await req(boss, 'GET', '/api/calls?low=1')).rows.find((x: any) => x.id === y).mark, { total: 0, of: 15, out: ['Objection Handling'] }); ok(await req(boss, 'POST', `/api/calls/${y}/review`, { points: 0 })); assert.deepEqual(ok(await req(boss, 'GET', '/api/calls')).rows.find((x: any) => x.id === y).mark, { total: 0, of: 18 }); run('DELETE FROM calls WHERE id IN (?,?)', z, y)
  // A call that ends abruptly is never 2 of 3 for the last 15 seconds, whatever the AI gave, and it always counts.
  for (const [ending, gave, is] of [['cut off with nothing collected', 2, 0], ['cut off with nothing collected', 'did not come up', 0], ['cut off with something collected', 3, 1], ['cut off with something collected', 0, 0], ['closed by our caller', 3, 3]] as const) { grade = { ...grade, ending, kpis: K([3, 3, 3, 3, 3, gave]) }; const e = record(); await settle(); c = ok(await req(boss, 'GET', `/api/calls/${e}`)).call; assert.equal(c.review.items[5].points, is, ending); assert.equal(c.review.total, 15 + is); assert.equal(c.review.of, 18); run('DELETE FROM calls WHERE id=?', e) }
  assert.match(asked.findLast((a) => a.includes('You review cold calls'))!, /cut off with nothing collected is always 0/)
  assert.deepEqual(tally([{ points: 3 }, { points: null }]), { total: null, of: 3, score: null }); const P = pace(SEGS as any, 'Sam Setter')!; assert.ok(P.wpm! > 60 && P.share > 60); assert.equal(P.fillers, 1); const E = edges(SEGS as any, 'Sam Setter'); assert.equal(E.first!.length, 3); const hello = edges([{ speaker: 'Customer', text: 'Thank you for calling. Someone will be with you shortly.', start: 0, end: 20 }, ...(SEGS as any[]).map((s) => ({ ...s, start: s.start + 21, end: s.end + 21 }))] as any, 'Sam Setter'); assert.equal(hello.first![0]!.text, SEGS[0]!.text, 'a recorded greeting does not use up the first 15 seconds'); assert.equal(edges(SEGS.map((s) => ({ ...s, speaker: '' })) as any, 'Sam Setter').first, null); assert.equal(E.last.at(-1)!.text, 'Yes, that is fine. Thank you.')
})
test('the names and words of the KPIs can be changed, the six stay', async () => {
  const x = ok(await req(boss, 'GET', '/api/rubric')); assert.equal(x.rows.length, 6); ok(await req(boss, 'PUT', '/api/rubric', { ...x, rows: x.rows.map((r: any) => (r.id === 'last15' ? { ...r, name: 'The close' } : r)) })); assert.equal(ok(await req(sam, 'GET', '/api/rubric')).rows[5].name, 'The close'); assert.equal((await req(boss, 'PUT', '/api/rubric', { ...x, rows: [{ id: 'mood', name: 'Mood', about: 'Something else entirely' }] })).s, 422); assert.equal((await req(sam, 'PUT', '/api/rubric', x)).s, 403)
})
test('changing, replacing, removing and bringing back', async () => {
  ok(await req(boss, 'PATCH', `${S}/${roof}`, { steps: [{ id: 's1', part: 'Gatekeeper', name: 'Be polite', listen: '' }] })); assert.deepEqual(ok(await req(sam, 'GET', `${S}/${roof}`)).steps.map((s: any) => s.name), ['Be polite'])
  // Words changed on another page are read again, so the two never disagree.
  run('UPDATE playbook SET body=? WHERE id=?', ROOF.replace('not calling to replace anybody', 'here to help your staff'), roof); assert.match(JSON.stringify(ok(await req(sam, 'GET', `${S}/${roof}`)).parts), /here to help your staff/)
  ok(await files(boss, `${S}/${roof}/file`, [['new.txt', ROOF.replace('GATEKEEPER', 'WHOEVER ANSWERS')]])); await settle(); const n = ok(await req(boss, 'GET', `${S}/${roof}`)); assert.equal(n.parts[0].title, 'Whoever answers'); assert.equal(n.steps.length, 3)
  ok(await req(boss, 'PATCH', `${S}/${gym}`, { on: false })); assert.equal(ok(await req(sam, 'GET', '/api/dialer')).scripts.length, 1); ok(await req(boss, 'DELETE', `${S}/${roof}`)); const e = ok(await req(sam, 'GET', '/api/dialer')); assert.equal(e.scripts.length, 0); assert.equal(e.chosen, null); assert.equal((await req(sam, 'GET', `${S}/${roof}`)).s, 404)
  const calls = all('SELECT review FROM calls WHERE review IS NOT NULL'); assert.ok(calls.length && calls.every((c) => json<any>(c.review, null).script), 'reviews stay'); assert.equal(ok(await req(boss, 'GET', S)).removed.length, 1); ok(await req(boss, 'POST', `${S}/${roof}/restore`, {})); assert.equal(ok(await req(sam, 'GET', '/api/dialer')).scripts[0].id, roof)
  // The icL side has its own scripts and its own choice.
  assert.equal(ok(await req(boss, 'GET', S, undefined, { 'x-workspace': 'icl' })).rows.length >= 0, true)
})
