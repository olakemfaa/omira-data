// Reminders before a meeting. Temporary folder, made-up businesses, and a pretend mail server on this computer: nothing leaves it.
import { createServer, type Socket } from 'node:net'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, mock, test } from 'node:test'
import assert from 'node:assert/strict'

// A Tuesday morning at 11:00 in New York.
mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-16T15:00:00Z') })
const dir = mkdtempSync(join(tmpdir(), 'omira-remind-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'fatal', PUBLIC_URL: 'https://demo.example.test' })
const { build } = await import('../server/main.ts'), { all, closeDb, count, insert, now, one, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { settle } = await import('../server/jobs.ts'), { sendReminders, fateOf } = await import('../server/meetremind.ts'), { agoWords, stepsSay, unitOf } = await import('../shared/reminders.ts')
const app = await build(), got: { from: string; to: string; data: string }[] = []; let down = false
const smtp = createServer((s: Socket) => { let mail: any = {}, body = false, buf = ''; s.on('error', () => undefined); if (down) return void s.destroy(); s.write('220 pretend ready\r\n'); s.on('data', (d) => { buf += d.toString('utf8'); for (;;) { if (body) { const e = buf.indexOf('\r\n.\r\n'); if (e < 0) return; mail.data = buf.slice(0, e).replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))); buf = buf.slice(e + 5); body = false; got.push(mail); mail = {}; s.write('250 kept\r\n'); continue } const i = buf.indexOf('\r\n'); if (i < 0) return; const l = buf.slice(0, i); buf = buf.slice(i + 2)
  if (/^EHLO/i.test(l)) s.write('250-pretend\r\n250 AUTH PLAIN\r\n'); else if (/^AUTH PLAIN/i.test(l)) s.write('235 in\r\n'); else if (/^MAIL FROM/i.test(l)) { mail.from = l; s.write('250 ok\r\n') } else if (/^RCPT TO/i.test(l)) { mail.to = l.match(/<(.*)>/)?.[1]; s.write('250 ok\r\n') } else if (/^DATA/i.test(l)) { body = true; s.write('354 go\r\n') } else if (/^QUIT/i.test(l)) { s.end('221 bye\r\n') } else s.write('250 ok\r\n') } }) })
await new Promise<void>((yes) => smtp.listen(0, '127.0.0.1', yes)); const port = (smtp.address() as any).port
after(async () => { await settle(); await app.close(); smtp.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string }
async function req(me: Me, method: string, url: string, body?: any) { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: me.cookie, 'x-csrf': me.csrf, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, payload: body !== undefined ? JSON.stringify(body) : undefined }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const user = (name: string, role: string, grants: any = {}): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", JSON.stringify(grants), id); insert('staff', { id: uuid(), user_id: id, name, status: 'Working', kind: 'Omira staff', created_at: now(), updated_at: now() }); const s: any = openSession(id); return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id } }
const boss = user('Olive Owner', 'owner'), sam = user('Sam Setter', 'setter', { meetings: 1, outbox: 1, dialer: 3, calls: 1, leads: 2 }), tia = user('Tia Setter', 'setter', { meetings: 1, dialer: 3 })
const H = 36e5, meet = (hours: number, o: any = {}) => { const id = uuid(); insert('meetings', { id, title: 'Demo Cleaning', contact_name: 'Pat Jones', email: 'pat@demo.test', phone: '(212) 555-0101', starts_at: new Date(Date.now() + hours * H).toISOString(), minutes: 30, timezone: 'America/New_York', status: 'Scheduled', mode: 'Zoom', link: 'https://zoom.us/j/123', setter_id: sam.id, closer_id: boss.id, created_at: now(), updated_at: now(), ...o }); return id }
const step = (minutes: number, email = true, text = false) => ({ minutes, email, text }), rules = (o: any) => req(boss, 'PATCH', '/api/meeting-reminders', o), rows = (id: string) => all("SELECT channel, state, step, error FROM outbox WHERE kind='reminder' AND meeting_id=? ORDER BY created_at, channel", id) as any[]
const go = async (hours: number) => { mock.timers.tick(hours * H); return sendReminders() }

test('the times in words, and when one is due', () => {
  assert.equal(agoWords(1440), '1 day'); assert.equal(agoWords(90), '90 minutes'); assert.equal(agoWords(2880), '2 days'); assert.deepEqual(unitOf(120), [2, 'h']); assert.equal(stepsSay([step(60), step(1440), step(10)]), '1 day, 1 hour and 10 minutes before')
  const m = { starts_at: '2027-03-17T15:00:00.000Z', created_at: '2027-03-15T15:00:00.000Z' }, at = (s: string) => Date.parse(s)
  assert.equal(fateOf(m, 60, at('2027-03-17T13:59:00Z')), 'later'); assert.equal(fateOf(m, 60, at('2027-03-17T14:00:00Z')), 'now'); assert.equal(fateOf(m, 60, at('2027-03-17T14:29:00Z')), 'now'); assert.equal(fateOf(m, 60, at('2027-03-17T14:31:00Z')), 'missed')
  assert.equal(fateOf(m, 1440, at('2027-03-16T17:59:00Z')), 'now'); assert.equal(fateOf(m, 1440, at('2027-03-16T18:01:00Z')), 'missed'); assert.equal(fateOf({ ...m, created_at: '2027-03-17T10:00:00.000Z' }, 1440, at('2027-03-17T10:01:00Z')), 'booked after')
})
test('off until it is turned on, and only somebody who may can change it', async () => {
  const m = meet(24.5); assert.equal(await go(1), 0); assert.equal(rows(m).length, 0); const v = ok(await req(sam, 'GET', '/api/meeting-reminders')); assert.equal(v.rules.on, false); assert.equal(v.edit, false); assert.equal(v.rules.steps.length, 2)
  assert.equal((await req(sam, 'PATCH', '/api/meeting-reminders', { on: true })).s, 403); assert.equal((await rules({ steps: [] })).s, 422); assert.equal((await rules({ steps: [step(1)] })).s, 422); assert.equal((await rules({ steps: [step(60, false, false)] })).s, 422); assert.equal((await rules({ steps: [step(60), step(60)] })).s, 422); assert.equal((await rules({ link: 'http://x.test' })).s, 422)
  assert.deepEqual(ok(await rules({ on: true, steps: [step(60), step(1440)] })).rules.steps.map((s: any) => s.minutes), [1440, 60]); run('DELETE FROM meetings')
})
test('without a mailbox nothing is lost: it is written down and the people of the meeting are told once', async () => {
  const m = meet(25); assert.equal(await go(1), 0); assert.deepEqual(rows(m).map((r) => r.state), ['skipped']); assert.match(rows(m)[0].error, /No email is connected/); await go(0.02); assert.equal(rows(m).length, 1); assert.equal(count("SELECT COUNT(*) n FROM notifications WHERE title='A meeting reminder did not go'"), 2); run('DELETE FROM meetings')
})
test('each reminder goes once, at its time, with their own clock and the link', async () => {
  ok(await req(boss, 'PUT', '/api/my-email', { email: 'olive@demo.test', password: 'right-one', name: 'Olive, Omira Staffing', host: '127.0.0.1', port }))
  const m = meet(25, { timezone: 'America/Los_Angeles' }); assert.equal(await go(0.9), 0); assert.equal(await go(0.2), 1); assert.equal(await go(0.02), 0); assert.equal(got.length, 1); const g = got[0]!; assert.equal(g.to, 'pat@demo.test'); assert.match(g.from, /olive@demo\.test/)
  assert.match(g.data, /Subject: Reminder: our meeting is tomorrow at \d+:\d\d AM Pacific/); assert.match(g.data, /Hi Pat,/); assert.match(g.data, /Join here: https:\/\/zoom\.us\/j\/123/); assert.match(g.data, /Olive\r?\nOmira Staffing/); assert.doesNotMatch(g.data, /\{\w+\}/)
  const p = ok(await req(sam, 'GET', `/api/meetings/${m}/reminders`)); assert.deepEqual(p.plan.map((x: any) => [x.before, x.channel, x.state]), [['1 day', 'email', 'sent'], ['1 hour', 'email', 'later']]); assert.equal((await req(tia, 'GET', `/api/meetings/${m}/reminders`)).s, 404)
  assert.equal(await go(22.9), 1); assert.match(got[1]!.data, /our meeting is today at/); assert.equal(await go(0.5), 0); assert.equal(got.length, 2)
  run("UPDATE meetings SET status='Held' WHERE id=?", m); assert.deepEqual(ok(await req(boss, 'GET', '/api/meeting-reminders')).held, { reminded: { total: 1, held: 1 }, not: { total: 0, held: 0 } })
  const n = ok(await req(boss, 'GET', '/api/outbox')).numbers; assert.equal(n.reminders, 2); assert.equal(n.auto, 0); assert.equal(n.days.reduce((s: number, d: any) => s + d.reminder, 0), 2); assert.equal(ok(await req(boss, 'GET', '/api/outbox?show=reminder')).rows.length, 3, 'the two that went and the one that could not')
  const id = one("SELECT id FROM outbox WHERE kind='reminder' AND state='sent'")!.id; assert.equal(ok(await req(boss, 'GET', `/api/outbox/${id}`)).done, true); assert.equal((await req(boss, 'POST', `/api/outbox/${id}/send`, { to: 'x@y.test' })).s, 409)
})
test('a meeting that moves is reminded again; one that is called off, switched off or not to be contacted is not', async () => {
  got.length = 0; const m = meet(25), off = meet(25), gone = meet(25), lead = uuid(), dnc = (insert('leads', { id: lead, business_name: 'Quiet Cleaning', do_not_call: 1, stage: 'New', created_at: now(), updated_at: now() }), meet(25, { lead_id: lead }))
  assert.equal((await req(tia, 'POST', `/api/meetings/${off}/reminders`, { off: true })).s, 404); assert.equal(ok(await req(sam, 'POST', `/api/meetings/${off}/reminders`, { off: true })).off, true); run("UPDATE meetings SET status='Canceled' WHERE id=?", gone)
  assert.equal(await go(1.1), 1); assert.equal(rows(off).length, 0); assert.equal(rows(gone).length, 0); assert.match(rows(dnc)[0].error, /Do not call/)
  run('UPDATE meetings SET starts_at=? WHERE id=?', new Date(Date.now() + 48 * H).toISOString(), m); assert.equal(await go(1), 0); assert.equal(await go(23.1), 1); assert.equal(rows(m).filter((r) => r.state === 'sent').length, 2); run('DELETE FROM meetings')
})
test('booked late, the app was off, two at once, and a mail server that is down for a moment', async () => {
  got.length = 0; const late = meet(5); assert.equal(await go(0.02), 0); assert.equal(rows(late).length, 0); assert.equal(await go(4.1), 1); run('DELETE FROM meetings')
  const slept = meet(30); assert.equal(await go(20), 0, 'four hours late is too late'); assert.equal(rows(slept).length, 0); run('DELETE FROM meetings')
  ok(await rules({ steps: [step(120), step(90)] })); const two = meet(3); assert.equal(await go(1.6), 1); assert.match(rows(two)[0].step, /\|90$/); await go(0.02); assert.equal(rows(two).length, 1); run('DELETE FROM meetings')
  ok(await rules({ steps: [step(1440)] })); const m = meet(25); down = true; assert.equal(await go(1.1), 0); assert.equal(rows(m)[0].state, 'failed'); down = false; assert.equal(await go(0.02), 1); assert.deepEqual(rows(m).map((r) => r.state), ['sent']); run('DELETE FROM meetings')
})
test('texts say so when they are not connected, somebody who asked to stop is left alone, and a missing link is asked for', async () => {
  got.length = 0; ok(await rules({ steps: [step(60, true, true)] })); insert('mail_stop', { email: 'no@demo.test', at: now(), how: 'test' })
  const a = meet(2, { link: null }), b = meet(2, { email: 'no@demo.test' }); await go(1.05); assert.deepEqual(rows(a).map((r) => [r.channel, r.state]), [['email', 'sent'], ['text', 'skipped']]); assert.match(rows(a)[1].error, /Texts are not connected/); assert.match(got[0]!.data, /If you do not have the link yet, just reply/); assert.equal(count("SELECT COUNT(*) n FROM notifications WHERE title='This meeting has no link yet'"), 2); assert.match(rows(b)[0].error, /asked us to stop/)
  assert.match(ok(await req(sam, 'POST', '/api/meeting-reminders/preview', { link: 'https://zoom.us/my/ola', text: 'Hi {first}, see you {day}.\n{where}' })).text, /^Hi Pat, see you tomorrow\.\nJoin here: https:\/\/zoom\.us\/my\/ola$/)
  ok(await rules({ link: 'https://zoom.us/my/ola' })); assert.equal(ok(await req(sam, 'GET', `/api/meetings/${a}/reminders`)).link, 'https://zoom.us/my/ola'); ok(await req(boss, 'POST', '/api/meeting-reminders/test')); assert.match(got.at(-1)!.data, /Subject: Sample: Reminder/)
})
