// The report at the end of a setter's day, and the two open times to offer. Temporary folder, made-up people, and a pretend Claude on this computer.
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-day-')), asked: string[] = []; let down = false
const words = { best_why: 'You asked what takes up their time.', worst_why: 'You gave up after the first no.', worst_instead: 'Ask one question first.', overall: 'You rushed the close in 2 calls.', strengths: ['Clear opening'], work_on: [{ what: 'Objections', how: 'Use the script answer.' }], tomorrow: 'Slow down.' }
const ai = createServer((q, r) => { let b = ''; q.on('data', (x) => (b += x)); q.on('end', () => { asked.push(b); r.setHeader('content-type', 'application/json'); if (down) { r.statusCode = 400; return r.end('{"type":"error","error":{"type":"invalid_request_error","message":"made up"}}') } r.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: JSON.stringify(words) }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 } })) }) })
await new Promise<void>((y) => ai.listen(0, '127.0.0.1', y))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'fatal', CLAUDE_URL: `http://127.0.0.1:${(ai.address() as any).port}` })
Object.assign((await import('../server/config.ts')).config, { llama: '', llamaModel: '', bigModel: '' })
const { build } = await import('../server/main.ts'), { all, closeDb, insert, now, one, run, saveSetting, update, uuid } = await import('../server/db.ts'), { seal } = await import('../server/config.ts'), { createUser, openSession } = await import('../server/auth.ts'), { settle } = await import('../server/jobs.ts')
const { KPIS } = await import('../shared/kpis.ts'), { dayBeat, dayCatch, dayTouched } = await import('../server/dayreport.ts'), { offerTimes } = await import('../server/offertimes.ts'), { DateTime, local, period, today } = await import('../server/time.ts')
const app = await build(); saveSetting('claude_on', true); saveSetting('claude_key', seal('made-up'))
after(async () => { await settle(3000).catch(() => undefined); await app.close(); ai.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string }
const req = async (me: Me, method: string, url: string, body?: any) => { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: me.cookie, 'x-csrf': me.csrf, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, payload: body === undefined ? undefined : JSON.stringify(body) }); return { s: r.statusCode, j: r.body ? JSON.parse(r.body) : null } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const user = (name: string, role: string, grants?: any): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET avatar='made-up' WHERE id=?", id); if (grants) run('UPDATE users SET grants=? WHERE id=?', JSON.stringify(grants), id); const s = openSession(id), t = typeof s === 'string' ? s : (s as any).token ?? (s as any).id; return { id, cookie: `omira_session=${t}`, csrf: one('SELECT csrf FROM sessions WHERE user_id=?', id)!.csrf } }
const SET = { setterhub: 1, dialer: 3, leads: 3, meetings: 1, followups: 1, calls: 1 }
const boss = user('Olive Owner', 'owner'), sam = user('Sam Setter', 'setter', SET), pat = user('Pat Setter', 'setter', SET), vic = user('Vic Assistant', 'va', {})
const call = (who: Me, title: string, marks: (number | null)[] | null, o: any = {}) => { const id = uuid(), items = marks?.map((points, i) => ({ id: KPIS[i]!.id, name: KPIS[i]!.name, points, did: 'did ' + i, improve: 'improve ' + i, quote: points === null ? '' : 'my own words', at: 1 })), L = (marks ?? []).filter((x) => x !== null) as number[], total = L.reduce((n, x) => n + x, 0), of = L.length * 3
  insert('calls', { id, title, user_id: who.id, direction: 'Outbound', started_at: new Date(Date.now() - 60_000).toISOString(), ended_at: now(), seconds: 90, human: 1, outcome: 'Interested', confirmed_at: now(), created_at: now(), updated_at: now(), ai_state: 'done', ...(marks ? { transcript: `Prospect: hello from ${title}`, score: Math.round((total / of) * 1000) / 10, review: { kind: 'kpis', items, total, of, lesson: 'a lesson', keep: 'keep' } } : {}), ...o }); return id }
const bell = (who: Me) => all('SELECT title, body, link FROM notifications WHERE user_id=? ORDER BY at', who.id)

test('signing out sends the average, the best and the worst call and the feedback, once', async () => {
  const good = call(sam, 'Good Cleaners', [3, 3, 3, 2, null, 3]), bad = call(sam, 'Bad Prints', [1, 1, 0, 1, 1, 0]); call(sam, 'Middle Co', [2, 2, 2, 2, 2, 2]); call(pat, 'Somebody else', [3, 3, 3, 3, 3, 3]); call(sam, 'No answer Inc', null, { human: 0, outcome: 'No answer', seconds: 5 })
  const r = ok(await req(sam, 'POST', '/api/day-report', {})).report; assert.equal(r.graded, 3); assert.equal(r.best.id, good); assert.equal(r.worst.id, bad); assert.deepEqual([r.best.total, r.best.of, r.worst.total, r.worst.of], [14, 15, 4, 18]); assert.equal(r.average, 10.9); assert.match(r.best.why, /did/); assert.match(r.worst.why, /improve/); assert.equal(r.numbers.dials, 4); assert.equal(r.writing, true)
  await settle(5000); assert.equal(asked.length, 1); assert.match(asked[0]!, /BEST CALL/); assert.ok(!asked[0]!.includes('Somebody else')); assert.match(asked[0]!, /did 0 improve 0/)
  const f = ok(await req(sam, 'GET', '/api/day-report')); assert.equal(f.best.why, words.best_why); assert.equal(f.worst.instead, words.worst_instead); assert.equal(f.words.overall, words.overall); assert.equal(f.writing, false); assert.equal(f.kpis.find((k: any) => k.id === KPIS[4]!.id).calls, 2)
  const b = bell(sam); assert.equal(b.length, 1); assert.match(b[0]!.title, /10\.9 out of 18/); assert.match(b[0]!.body, /Good Cleaners.*Bad Prints/); assert.equal(b[0]!.link, `/sales/day?day=${today()}`)
  // Clocking out and then signing out is one report, one note and one AI call.
  ok(await req(sam, 'POST', '/api/day-report', {})); await settle(5000); assert.equal(asked.length, 1); assert.equal(bell(sam).length, 1)
  // A call graded afterwards is added without another note.
  call(sam, 'Late Grade', [3, 3, 3, 3, 3, 3]); dayTouched(sam.id, now()); run('UPDATE day_reports SET made_at=?', new Date(Date.now() - 11 * 60_000).toISOString()); dayBeat(); await settle(5000)
  const g = ok(await req(sam, 'GET', '/api/day-report')); assert.equal(g.best.title, 'Late Grade'); assert.equal(g.best.why, words.best_why); assert.equal(asked.length, 2); assert.equal(bell(sam).length, 1)
})
test('somebody who asked not to be called again is never the best call', async () => {
  const ray = user('Ray Setter', 'setter', SET), get = async () => ok(await req(ray, 'GET', '/api/day-report')), no = { outcome: 'Do not call' }
  call(ray, 'Stop List A', [3, 3, 3, 3, 3, 3], no); const low = call(ray, 'Stop List B', [1, 1, 1, 1, 1, 1], no)
  let r = await get(); assert.equal(r.graded, 2); assert.equal(r.best, null); assert.equal(r.worst.id, low)
  const mid = call(ray, 'Kept Talking', [2, 2, 2, 2, 2, 2]); r = await get(); assert.equal(r.best.id, mid); assert.equal(r.worst.id, low); assert.equal(r.average, 12)
  // Another best call means the words are out of date.
  ok(await req(ray, 'POST', '/api/day-report', {})); await settle(5000); r = await get(); assert.equal(r.best.why, words.best_why); assert.equal(r.canWrite, false); assert.match(bell(ray)[0]!.body, /Best call: Kept Talking/)
  update('calls', mid, no); r = await get(); assert.equal(r.best, null); assert.equal(r.canWrite, true)
})
test('who gets one, and who may read it', async () => {
  for (const x of [boss, vic]) assert.equal(ok(await req(x, 'POST', '/api/day-report', {})).report, null)
  const lee = user('Lee Setter', 'setter', SET); assert.equal(ok(await req(lee, 'POST', '/api/day-report', {})).report, null)
  assert.equal((await req(pat, 'GET', `/api/day-report?user=${sam.id}`)).s, 403); assert.equal((await req(pat, 'POST', '/api/day-report', { user: sam.id, day: today() })).s, 403)
  const o = ok(await req(boss, 'GET', `/api/day-report?user=${sam.id}&day=${today()}`)); assert.equal(o.name, 'Sam Setter'); assert.equal(o.own, false); assert.ok(o.people.some((p: any) => p.id === pat.id)); assert.ok(!o.people.some((p: any) => p.id === vic.id))
  assert.equal((await req(sam, 'GET', '/api/day-report?day=nonsense')).s, 422)
})
test('it waits for recordings, and works without the AI', async () => {
  const one1 = user('Kim Setter', 'setter', SET), n = asked.length, a = call(one1, 'Slow Recording', null, { ai_state: 'waiting' })
  assert.equal(ok(await req(one1, 'POST', '/api/day-report', {})).report.pending, 1); await settle(5000); assert.equal(asked.length, n); assert.equal(bell(one1).length, 0)
  const src = one('SELECT transcript, score, review FROM calls WHERE title=?', 'Middle Co')!; update('calls', a, { ...src, ai_state: 'done' }); down = true; dayBeat(); await settle(8000); down = false
  const r = ok(await req(one1, 'GET', '/api/day-report')); assert.equal(r.average, 12); assert.equal(r.worst, null); assert.equal(r.words, null); assert.match(r.best.why, /did/); assert.equal(r.writing, false); assert.equal(bell(one1).length, 1)
  saveSetting('claude_trouble', null); assert.equal(ok(await req(one1, 'GET', '/api/day-report')).canWrite, true); ok(await req(one1, 'POST', '/api/day-report', { day: today() })); await settle(5000); assert.equal(ok(await req(one1, 'GET', '/api/day-report')).words.overall, words.overall); assert.equal(bell(one1).length, 1)
})
test('every report goes to the setter leader and the owner, who can open any day', async () => {
  const lead = user('Lou Leader', 'member', { setterdays: 2, calls: 2 }), noor = user('Noor Setter', 'setter', { ...SET, setterdays: 1 }), st = { created_at: now(), updated_at: now() }; insert('staff', { id: uuid(), name: 'Lou Leader', user_id: lead.id, badge: 'Lead appointment setter', status: 'Active', ...st })
  call(noor, 'Top Shop', [3, 3, 3, 3, 3, 3]); call(noor, 'Low Shop', [1, 1, 1, 1, 1, 1]); const was = bell(boss).length, mine = bell(vic).length
  ok(await req(noor, 'POST', '/api/day-report', {})); await settle(5000)
  for (const x of [lead, boss]) { const b = bell(x).at(-1)!; assert.equal(b.title, "Noor Setter's day: 12 out of 18"); assert.match(b.body, /2 calls, 2 graded calls, 0 meetings booked\. Best call: Top Shop, 18\. Worst call: Low Shop, 6\./); assert.equal(b.link, `/sales/day?user=${noor.id}&day=${today()}`) }
  assert.equal(bell(lead).length, 1); assert.equal(bell(boss).length, was + 1); assert.equal(bell(noor).length, 1); assert.equal(bell(vic).length, mine)
  // Signing out again sends nothing new.
  ok(await req(noor, 'POST', '/api/day-report', {})); await settle(5000); assert.equal(bell(lead).length, 1)
  // An older day, and who may look.
  const old = local().minus({ days: 40 }).toISODate()!; call(noor, 'Long Ago', [2, 2, 2, 2, 2, 2], { started_at: new Date(Date.parse(period('day', old).from) + 36e6).toISOString() })
  const t = ok(await req(lead, 'GET', '/api/day-reports')), r = t.rows.find((x: any) => x.user === noor.id); assert.equal(t.all, true); assert.equal(r.average, 12); assert.equal(r.best.title, 'Top Shop'); assert.equal(r.written, true); assert.equal(t.prev, old); assert.equal(t.next, null); assert.ok(t.rows.length > 2); assert.ok(!t.rows.some((x: any) => x.user === vic.id))
  const o = ok(await req(lead, 'GET', '/api/day-reports?day=' + old)); assert.deepEqual(o.rows.map((x: any) => x.best.title), ['Long Ago']); assert.equal(o.next, today()); assert.equal(o.first, old); assert.ok(o.quiet.includes('Sam Setter')); assert.deepEqual(o.days.map((x: any) => x.day), [old])
  assert.equal(ok(await req(lead, 'GET', `/api/day-report?user=${noor.id}&day=${old}`)).name, 'Noor Setter')
  const own = ok(await req(noor, 'GET', '/api/day-reports')); assert.equal(own.all, false); assert.deepEqual(own.rows.map((x: any) => x.user), [noor.id]); assert.deepEqual(own.quiet, [])
  assert.equal((await req(vic, 'GET', '/api/day-reports')).s, 403); assert.equal((await req(noor, 'GET', `/api/day-report?user=${sam.id}`)).s, 403); assert.equal((await req(lead, 'GET', '/api/day-reports?day=soon')).s, 422)
})
test('somebody who never signs out still gets a report', async () => {
  const zed = user('Zed Setter', 'setter', SET), t = local().set({ hour: 22, minute: 30 }), y = t.minus({ days: 1 }), at = (d: any) => ({ started_at: d.toUTC().toISO() }), n = asked.length
  call(zed, 'Afternoon Co', [2, 2, 2, 2, 2, 2], at(t.set({ hour: 15 }))); dayCatch(t.set({ hour: 20 })); await settle(3000); assert.equal(bell(zed).length, 0)
  call(zed, 'Just Now Co', [1, 1, 1, 1, 1, 1], at(t.minus({ minutes: 20 }))); dayCatch(t); await settle(3000); assert.equal(bell(zed).length, 0)
  run("DELETE FROM calls WHERE title='Just Now Co'"); dayCatch(t); await settle(5000); assert.equal(bell(zed).length, 1); assert.ok(asked.length > n); const k = asked.length
  dayCatch(t); await settle(3000); assert.equal(bell(zed).length, 1); assert.equal(asked.length, k)
  call(zed, 'Yesterday Co', [3, 3, 3, 3, 3, 3], at(y.set({ hour: 11 }))); dayCatch(t.set({ hour: 9 })); await settle(5000); assert.equal(bell(zed).length, 2); assert.match(bell(zed).at(-1)!.link, new RegExp(y.toISODate()!))
})
test('two open times: a morning and an afternoon on two business days, in their time', async () => {
  const tz = 'America/Chicago', t = DateTime.fromISO('2027-03-02T10:00', { zone: 'America/New_York' }), say = (L: string[]) => L.map((x) => DateTime.fromISO(x).setZone(tz).toFormat('ccc d h:mm a'))
  assert.deepEqual(say(offerTimes(tz, boss.id, 0, t)), ['Wed 3 10:00 AM', 'Thu 4 2:00 PM'])
  insert('meetings', { id: uuid(), title: 'Taken', closer_id: boss.id, status: 'Scheduled', minutes: 30, starts_at: DateTime.fromISO('2027-03-03T10:00', { zone: tz }).toUTC().toISO(), created_at: now(), updated_at: now() })
  assert.deepEqual(say(offerTimes(tz, boss.id, 0, t)), ['Wed 3 10:30 AM', 'Thu 4 2:00 PM']); assert.deepEqual(say(offerTimes(tz, boss.id, 2, t)), ['Fri 5 10:00 AM', 'Mon 8 2:00 PM'])
  // A U.S. holiday and a weekend are never offered.
  assert.deepEqual(say(offerTimes(tz, boss.id, 0, DateTime.fromISO('2027-07-02T10:00', { zone: 'America/New_York' }))), ['Tue 6 10:00 AM', 'Wed 7 2:00 PM'])
  const r = ok(await req(sam, 'GET', `/api/offer-times?closer=${boss.id}`)); assert.equal(r.times.length, 2); assert.equal(r.assumed, true); for (const x of r.times) assert.equal(ok(await req(sam, 'GET', `/api/booking-check?closer=${boss.id}&at=${encodeURIComponent(x)}`)).conflict, false)
  assert.equal((await req(vic, 'GET', '/api/offer-times')).s, 403); assert.equal((await req(sam, 'GET', `/api/offer-times?closer=${pat.id}`)).s, 403); assert.equal((await req(sam, 'GET', '/api/offer-times?skip=99')).s, 422)
})
