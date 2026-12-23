// Emails and texts after calls and meetings. Temporary folder, made-up businesses, and a pretend mail server on this computer: nothing leaves it.
import { createServer, type Socket } from 'node:net'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, mock, test } from 'node:test'
import assert from 'node:assert/strict'

// A Tuesday morning at 11:00 in New York, so working hours do not depend on when the test runs.
mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-16T15:00:00Z') })
const dir = mkdtempSync(join(tmpdir(), 'omira-outbox-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'fatal', PUBLIC_URL: 'https://demo.example.test' })
const { build } = await import('../server/main.ts'), { all, closeDb, count, insert, now, one, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { settle } = await import('../server/jobs.ts'), { sendWaiting, calledSay } = await import('../server/outbox.ts')
const app = await build(), got: { from: string; to: string; data: string }[] = []; let refuse = false
const smtp = createServer((s: Socket) => { let mail: any = {}, body = false, buf = ''; s.on('error', () => undefined); s.write('220 pretend ready\r\n'); s.on('data', (d) => { buf += d.toString('utf8'); for (;;) { if (body) { const e = buf.indexOf('\r\n.\r\n'); if (e < 0) return; mail.data = buf.slice(0, e).replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))); buf = buf.slice(e + 5); body = false; got.push(mail); mail = {}; s.write('250 kept\r\n'); continue } const i = buf.indexOf('\r\n'); if (i < 0) return; const l = buf.slice(0, i); buf = buf.slice(i + 2)
  if (/^EHLO/i.test(l)) s.write('250-pretend\r\n250 AUTH PLAIN\r\n'); else if (/^AUTH PLAIN/i.test(l)) s.write(Buffer.from(l.split(' ')[2] ?? '', 'base64').toString().endsWith('\0right-one') ? '235 in\r\n' : '535 wrong\r\n'); else if (/^MAIL FROM/i.test(l)) { mail.from = l; s.write('250 ok\r\n') } else if (/^RCPT TO/i.test(l)) { mail.to = l.match(/<(.*)>/)?.[1]; s.write(refuse ? '550 no such person\r\n' : '250 ok\r\n') } else if (/^DATA/i.test(l)) { body = true; s.write('354 go\r\n') } else if (/^QUIT/i.test(l)) { s.end('221 bye\r\n') } else s.write('250 ok\r\n') } }) })
await new Promise<void>((yes) => smtp.listen(0, '127.0.0.1', yes)); const port = (smtp.address() as any).port
after(async () => { await settle(); await app.close(); smtp.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string }
async function req(me: Me | null, method: string, url: string, body?: any) { mock.timers.tick(1000); const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', ...(me ? { cookie: me.cookie, 'x-csrf': me.csrf } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, payload: body !== undefined ? JSON.stringify(body) : undefined }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const user = (name: string, role: string, grants: any = {}): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", JSON.stringify(grants), id); insert('staff', { id: uuid(), user_id: id, name, status: 'Working', kind: 'Omira staff', created_at: now(), updated_at: now() }); const s: any = openSession(id); return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id } }
const calls = { calls: 1, dialer: 3, meetings: 1, followups: 1, leads: 2 }, boss = user('Olive Owner', 'owner'), sam = user('Sam Setter', 'setter', { ...calls, outbox: 1 }), tia = user('Tia Setter', 'setter', calls)
let n = 0
const lead = (o: any = {}) => { const id = uuid(); n++; insert('leads', { id, business_name: `Demo Cleaning ${n}`, phone: `(212) 555-01${String(n).padStart(2, '0')}`, phone_norm: `21255501${String(n).padStart(2, '0')}`, email: `office${n}@demo${n}.test`, state: 'NY', industry: 'Commercial cleaning', stage: 'New', created_at: now(), updated_at: now(), ...o }); return id }
const call = (who: Me, leadId: string, o: any = {}) => { const id = uuid(); insert('calls', { id, user_id: who.id, lead_id: leadId, title: 'A call', direction: 'Outbound', started_at: now(), created_at: now(), updated_at: now(), provider: 'manual', ...o }); return id }
const result = async (who: Me, id: string, o: any) => ok(await req(who, 'POST', `/api/calls/${id}/result`, o)), ready = async (who: Me) => ok(await req(who, 'GET', '/api/outbox/ready'))
const later = (days: number) => new Date(Date.now() + days * 864e5).toISOString()

test('what the calls are called in the email', () => {
  const t = '2027-03-16T15:00:00Z', at = (await_: string, outcome = 'No answer') => ({ started_at: await_, outcome }), say = (L: any[]) => calledSay(L, 'America/New_York')
  assert.equal(say([at('2027-03-16T14:15:00Z')]), 'We called today at 10:15 AM, and nobody was able to pick up.'); assert.equal(say([at('2027-03-11T18:40:00Z'), at('2027-03-15T14:05:00Z'), at(t)]), 'We called on Thursday at 1:40 PM, yesterday at 10:05 AM and today at 11:00 AM, and nobody was able to pick up.')
  assert.equal(say([at('2027-03-02T15:05:00Z', 'Busy')]), 'We called on March 2 at 10:05 AM, and the line was busy.')
})
test('a booked meeting: the box, the words, sending through their own app, and never twice', async () => {
  const l = lead({ email: null, dm_name: null }), c = call(sam, l); await result(sam, c, { outcome: 'Meeting booked', dmName: 'Pat Jones', email: 'pat@demo.test', meeting: { starts_at: later(2) } })
  const d = (await ready(sam)).booked; assert.ok(d); assert.equal(d.to, 'pat@demo.test'); assert.match(d.phone, /555-01/); assert.match(d.subject, /Thank you, Pat\. Our meeting is on Thursday, March 18 at 11:00 AM/)
  assert.match(d.text, /^Hi Pat,/); assert.match(d.text, /\{topics\}/); assert.match(d.text, /Sam\nOmira Staffing$/); assert.doesNotMatch(d.text, /\{(first|date|time|where|me|company)\}/); assert.match(d.sms, /Thursday, March 18 at 11:00 AM/); assert.equal(d.may.email, false); assert.equal(d.may.text, false)
  assert.equal((await ready(tia)).booked, null, 'only the person who booked it is asked'); assert.equal((await req(tia, 'POST', `/api/outbox/${d.id}/send`, { to: 'x@y.test' })).s, 404); assert.equal((await req(sam, 'POST', `/api/outbox/${d.id}/send`, { to: 'not an address' })).s, 422)
  ok(await req(sam, 'POST', `/api/outbox/${d.id}/send`, { to: 'pat@demo.test', subject: 'Hello', text: 'My own words', by_text: true, sms_to: '(212) 555-0101', sms: 'A text' })); assert.deepEqual(all("SELECT channel, state FROM outbox WHERE meeting_id IS NOT NULL ORDER BY channel").map((x) => ({ ...x })), [{ channel: 'email', state: 'opened' }, { channel: 'text', state: 'opened' }])
  assert.equal((await req(sam, 'POST', `/api/outbox/${d.id}/send`, { to: 'pat@demo.test' })).s, 409); assert.equal((await ready(sam)).booked, null); assert.equal(got.length, 0)
})
test('the account: a wrong password is refused, the password never comes back, and only an admin may change it', async () => {
  const acc = { host: '127.0.0.1', port, user: 'hello@demo.test', password: 'wrong-one', from: 'hello@demo.test', name: 'Omira Staffing', address: '1 Demo Street, New York, NY 10001' }
  assert.equal((await req(sam, 'PUT', '/api/mail-account', acc)).s, 403); assert.match((await req(boss, 'PUT', '/api/mail-account', acc)).j.error?.message ?? '', /did not accept/); assert.equal(ok(await req(boss, 'GET', '/api/mail-account')).connected, false)
  const v = ok(await req(boss, 'PUT', '/api/mail-account', { ...acc, password: 'right-one' })); assert.equal(v.connected, true); assert.doesNotMatch(JSON.stringify(v), /right-one|pass"/); assert.doesNotMatch(one("SELECT value FROM settings WHERE key='mail_account'")!.value, /right-one/)
  ok(await req(boss, 'POST', '/api/mail-account/test')); assert.equal(got.length, 1); got.length = 0
})
test('a booked meeting with an account: the email really goes, a moved time is right, a canceled meeting asks nothing', async () => {
  const l = lead({ dm_name: 'Lee Park' }), c = call(sam, l); await result(sam, c, { outcome: 'Meeting booked', meeting: { starts_at: later(1) } }); const d = (await ready(sam)).booked; assert.equal(d.may.email, true); assert.match(d.subject, /tomorrow/)
  run('UPDATE meetings SET starts_at=? WHERE id=?', later(3), d.meeting); assert.match((await ready(sam)).booked.text, /Friday, March 19/)
  ok(await req(sam, 'POST', `/api/outbox/${d.id}/send`, { to: d.to, subject: d.subject, text: d.text.replace('{topics}', 'the phones').replace('{extra}', 'Bring your questions.') })); assert.equal(got.length, 1); assert.equal(got[0]!.to, d.to); assert.match(got[0]!.data, /the phones/); assert.match(got[0]!.data, /From: "?Sam, Omira Staffing"? <hello@demo.test>/); assert.equal(one('SELECT state FROM outbox WHERE id=?', d.id)!.state, 'sent'); got.length = 0
  const again = ok(await req(sam, 'POST', `/api/outbox/meeting/${d.meeting}`)); assert.equal(again.sent.length, 1); ok(await req(sam, 'POST', `/api/outbox/${again.id}/skip`)); assert.equal((await req(tia, 'POST', `/api/outbox/meeting/${d.meeting}`)).s, 404)
  const c2 = call(sam, lead()); await result(sam, c2, { outcome: 'Meeting booked', meeting: { starts_at: later(2) } }); run("UPDATE meetings SET status='Canceled' WHERE lead_id=(SELECT lead_id FROM calls WHERE id=?)", c2); assert.equal((await ready(sam)).booked, null)
})
test('a missed call: offered once, in working hours, to somebody who may be written to', async () => {
  const l = lead({ dm_name: 'Kim Bell' }), c = call(sam, l); await result(sam, c, { outcome: 'No answer' }); const d = (await ready(sam)).missed; assert.ok(d); assert.match(d.text, /We called today at 11:0\d AM, and nobody was able to pick up\./); assert.match(d.text, /1 Demo Street/); assert.match(d.text, new RegExp(`https://demo.example.test/stop/${d.id}`)); assert.doesNotMatch(d.text, /\$|price/i)
  ok(await req(sam, 'POST', `/api/outbox/${d.id}/send`, { to: d.to, subject: d.subject, text: 'Changed by hand' })); assert.equal(got.length, 1); assert.match(got[0]!.data, /Changed by hand/); assert.match(got[0]!.data, /\/stop\//, 'the way to stop is always in it'); assert.match(got[0]!.data, /List-Unsubscribe/); got.length = 0
  await result(sam, call(sam, l), { outcome: 'Voicemail' }); assert.equal((await ready(sam)).missed, null, 'not again within two weeks')
  for (const o of [{ email: null }, { email_status: 'Bounced' }, { email_status: 'Mailbox does not exist' }, { last_outcome: 'Not interested' }]) { await result(sam, call(sam, lead(o)), { outcome: 'No answer' }); assert.equal((await ready(sam)).missed, null, JSON.stringify(o)) }
  await result(sam, call(sam, lead(), { started_at: '2027-03-16T03:30:00Z' }), { outcome: 'No answer' }); assert.equal((await ready(sam)).missed, null, 'late in the evening'); await result(sam, call(sam, lead(), { direction: 'Inbound' }), { outcome: 'No answer' }); assert.equal((await ready(sam)).missed, null, 'they called us')
  const c3 = call(sam, lead()); await result(sam, c3, { outcome: 'No answer' }); assert.ok((await ready(sam)).missed); await result(sam, c3, { outcome: 'Interested' }); assert.equal((await ready(sam)).missed, null, 'the result was corrected')
  const l4 = lead(); await result(sam, call(sam, l4), { outcome: 'Busy' }); const d4 = (await ready(sam)).missed; assert.match(d4.text, /the line was busy/); refuse = true; const r = await req(sam, 'POST', `/api/outbox/${d4.id}/send`, { to: d4.to }); refuse = false; assert.equal(r.s, 502); assert.equal(one('SELECT state FROM outbox WHERE id=?', d4.id)!.state, 'failed'); ok(await req(sam, 'POST', `/api/outbox/${d4.id}/send`, { to: d4.to })); got.length = 0
})
test('by itself: only when an admin says so, five minutes later, and stopped when things change', async () => {
  assert.equal((await req(sam, 'PATCH', '/api/outbox/rules', { missed_auto: true })).s, 403); ok(await req(boss, 'PATCH', '/api/outbox/rules', { missed_auto: true }))
  const l = lead(), l2 = lead(), c2 = call(sam, l2), l3 = lead(), l5 = lead(); await result(sam, call(sam, l), { outcome: 'No answer' }); const r = await ready(sam); assert.equal(r.missed, null, 'nobody is asked'); assert.ok(r.soon); await result(sam, c2, { outcome: 'No answer' }); await result(sam, c2, { outcome: 'Gatekeeper' }); await result(sam, call(sam, l3), { outcome: 'No answer' }); ok(await req(sam, 'POST', `/api/outbox/${(await ready(sam)).soon.id}/skip`)); await result(sam, call(sam, l5), { outcome: 'No answer' }); run('UPDATE leads SET do_not_call=1 WHERE id=?', l5)
  await sendWaiting(); assert.equal(got.length, 1); assert.equal(got[0]!.to, one('SELECT email FROM leads WHERE id=?', l)!.email); await sendWaiting(); assert.equal(got.length, 1, 'once'); assert.deepEqual([l, l2, l3, l5].map((x) => one("SELECT state FROM outbox WHERE lead_id=? AND kind='missed'", x)!.state), ['sent', 'skipped', 'skipped', 'skipped']); got.length = 0
  ok(await req(boss, 'PATCH', '/api/outbox/rules', { missed_limit: 1 })); await result(sam, call(sam, lead()), { outcome: 'No answer' }); assert.ok((await ready(sam)).missed, 'past the limit somebody is asked'); ok(await req(boss, 'PATCH', '/api/outbox/rules', { missed_auto: false, missed_limit: 40 }))
  await result(sam, call(sam, lead()), { outcome: 'No answer' }); assert.equal((await ready(sam)).more, 2); assert.deepEqual(ok(await req(sam, 'POST', '/api/outbox/missed/all')), { sent: 2, failed: 0 }); assert.equal(got.length, 2); got.length = 0
})
test('stop means stop', async () => {
  const d = one("SELECT * FROM outbox WHERE kind='missed' AND state='sent' ORDER BY sent_at DESC")!; const v = ok(await req(null, 'GET', `/api/stop/${d.id}`)); assert.equal(v.done, false); assert.doesNotMatch(v.email, /office/); assert.equal((await req(null, 'GET', '/api/stop/nope')).s, 404); ok(await req(null, 'POST', `/api/stop/${d.id}`)); assert.equal(ok(await req(null, 'GET', `/api/stop/${d.id}`)).done, true)
  run("UPDATE outbox SET sent_at='2026-01-01', created_at='2026-01-01' WHERE id=?", d.id); await result(sam, call(sam, d.lead_id), { outcome: 'No answer' }); assert.equal((await ready(sam)).missed, null)
})
test('the page: own messages, everybody\'s, the numbers, and who may open it', async () => {
  assert.equal((await req(tia, 'GET', '/api/outbox')).s, 403); const mine = ok(await req(sam, 'GET', '/api/outbox?period=all')), every = ok(await req(boss, 'GET', '/api/outbox?period=all')); assert.equal(mine.edit, false); assert.equal(every.edit, true); assert.ok(mine.total > 0); assert.equal(mine.total, count("SELECT COUNT(*) n FROM outbox WHERE user_id=? AND state NOT IN ('draft','waiting')", sam.id))
  const N = every.numbers; assert.equal(N.sent, count("SELECT COUNT(*) n FROM outbox WHERE state IN ('sent','opened')")); assert.equal(N.emails + N.texts, N.sent); assert.equal(N.auto, 1); assert.equal(N.days.reduce((t: number, x: any) => t + x.booked + x.missed + x.shortlist, 0) <= N.sent, true)
  await result(tia, call(tia, lead()), { outcome: 'No answer' }); const d = (await ready(tia)).missed; assert.ok(d, 'the box works without the page'); ok(await req(tia, 'POST', `/api/outbox/${d.id}/skip`)); ok(await req(boss, 'DELETE', '/api/mail-account')); assert.equal(ok(await req(boss, 'GET', '/api/outbox/rules')).connected, false)
})
