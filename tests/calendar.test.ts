// The company calendar: who sees a post, colors people name themselves, days off, and reminders. Temporary folder, made-up people.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, mock, test } from 'node:test'
import assert from 'node:assert/strict'

// A Tuesday morning at 11:00 in New York, 16:00 in Nigeria.
mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-16T15:00:00Z') })
const dir = mkdtempSync(join(tmpdir(), 'omira-calendar-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'fatal', PUBLIC_URL: 'https://demo.example.test' })
const { build } = await import('../server/main.ts'), { all, closeDb, insert, now, one, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { calendarBeat } = await import('../server/calendar-remind.ts'), { slots } = await import('../server/calendar.ts'), { planned } = await import('../server/clocking.ts'), { holidaysOf } = await import('../server/offdays.ts'), { timesSay, repeatSay } = await import('../shared/calendar.ts')
const app = await build(); after(async () => { await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
type Me = { cookie: string; csrf: string; id: string }
const U = '/api/company-calendar'
async function req(me: Me, method: string, url: string, body?: any) { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: me.cookie, 'x-csrf': me.csrf, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { payload: JSON.stringify(body) } : {}) }); let j: any; try { j = r.json() } catch { j = r.body } return { s: r.statusCode, j } }
const ok = (x: { s: number; j: any }) => { assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400)); return x.j }
const user = (name: string, role: string, grants: any = {}): Me => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", JSON.stringify(grants), id); insert('staff', { id: uuid(), user_id: id, name, status: 'Working', kind: 'Omira Staff', created_at: now(), updated_at: now() }); const s: any = openSession(id); return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id } }
const boss = user('Olive Owner', 'owner'), ann = user('Ann Admin', 'member', { calendar: 3 }), ben = user('Ben Basic', 'member'), cat = user('Cat Caller', 'setter'), dan = user('Dan Off', 'member', { calendar: 0 })
run("UPDATE users SET timezone='Africa/Lagos' WHERE id=?", ben.id)
const post = (o: any = {}) => ({ title: 'Sales meeting', label: 'meeting', people: null, remind: null, startDate: '2027-03-18', time: '09:00', minutes: 30, pattern: 'Once', until: '', notes: '', series: false, ...o })
const events = async (me: Me, day = '2027-03-14') => (ok(await req(me, 'GET', `${U}?day=${day}`)) as any[]).filter((x) => x.category === 'event')
const told = (me: Me) => all('SELECT title, body, link, kind FROM notifications WHERE user_id=? ORDER BY rowid', me.id) as any[]
const quiet = () => run('DELETE FROM notifications')
beforeEach(() => { run('DELETE FROM company_events'); run('DELETE FROM company_series'); run('DELETE FROM company_off'); run('DELETE FROM reminders'); quiet(); mock.timers.setTime(Date.parse('2027-03-16T15:00:00Z')) })

test('everybody can open it, only some can post, and it can be turned off', async () => {
  for (const me of [boss, ann, ben, cat]) ok(await req(me, 'GET', U + '?day=2027-03-14'))
  assert.equal((await req(dan, 'GET', U + '?day=2027-03-14')).s, 403); assert.equal((await req(dan, 'GET', U + '/setup')).s, 403)
  assert.equal((await req(ben, 'POST', U, post())).s, 403); ok(await req(ann, 'POST', U, post())); ok(await req(boss, 'POST', U, post({ time: '11:00' })))
  const s = ok(await req(ben, 'GET', U + '/setup')); assert.equal(s.post, false); assert.deepEqual(s.people, []); assert.deepEqual(s.labels.map((l: any) => l.name), ['Team meeting', 'Interview', 'Client meeting'])
  assert.deepEqual(ok(await req(ann, 'GET', U + '/setup')).people.map((p: any) => p.name), ['Ann Admin', 'Ben Basic', 'Cat Caller', 'Olive Owner'], 'somebody whose calendar is off is not in the list')
})
test('a post is for everybody or for the people chosen, and nobody else learns of it', async () => {
  ok(await req(ann, 'POST', U, post({ title: 'For all' }))); ok(await req(ann, 'POST', U, post({ title: 'Just Cat', people: [cat.id], time: '10:00' }))); ok(await req(boss, 'POST', U, post({ title: 'Boss and Ben', people: [ben.id], time: '12:00' })))
  const see = async (me: Me) => (await events(me)).map((x) => x.title)
  assert.deepEqual(await see(boss), ['For all', 'Just Cat', 'Boss and Ben']); assert.deepEqual(await see(ann), ['For all', 'Just Cat']); assert.deepEqual(await see(ben), ['For all', 'Boss and Ben']); assert.deepEqual(await see(cat), ['For all', 'Just Cat'])
  const mine = (await events(cat)).find((x) => x.title === 'Just Cat'); assert.equal(mine.edit, false); assert.equal(mine.people, undefined); assert.equal(mine.only, 1); assert.equal(mine.creator, undefined)
  assert.deepEqual(told(cat).map((x) => x.title).sort(), ['New on the calendar: For all', 'New on the calendar: Just Cat']); assert.equal(told(dan).length, 0); assert.equal(told(ben).filter((x) => /Just Cat/.test(x.title)).length, 0)
  assert.equal((await req(ann, 'POST', U, post({ people: [] }))).s, 422); assert.equal((await req(ann, 'POST', U, post({ people: [dan.id] }))).s, 422); const { people: _p, ...older } = post(); assert.equal((await req(ann, 'POST', U, older)).s, 422)
  // Somebody who may post changes their own, never what a main admin posted.
  const theirs = (await events(boss)).find((x) => x.title === 'Boss and Ben'), own = (await events(ann)).find((x) => x.title === 'For all'); run("UPDATE company_events SET people=NULL WHERE id=?", theirs.id)
  assert.equal((await req(ann, 'POST', U, post({ id: theirs.id }))).s, 403); assert.equal((await req(ann, 'POST', U + '/delete', { id: theirs.id, series: false })).s, 403); ok(await req(boss, 'POST', U, post({ id: own.id, title: 'For all, corrected' }))); assert.equal(one('SELECT creator FROM company_events WHERE id=?', own.id)!.creator, ann.id)
})
test('colors have any name the admins want', async () => {
  const L = ok(await req(boss, 'GET', U + '/setup')).labels; assert.equal((await req(ann, 'PATCH', U + '/setup', { labels: L })).s, 403)
  const next = ok(await req(boss, 'PATCH', U + '/setup', { labels: [{ ...L[0], name: 'Huddle', color: '#112233' }, L[1], L[2], { name: 'Training', color: '#445566' }] })).labels, tag = next[3].id
  ok(await req(ann, 'POST', U, post())); ok(await req(ann, 'POST', U, post({ label: tag, time: '10:00' }))); assert.deepEqual((await events(ben)).map((x) => x.color), ['#112233', '#445566'])
  assert.equal((await req(boss, 'PATCH', U + '/setup', { labels: [...next, { name: 'training', color: '#445566' }] })).s, 422)
  ok(await req(boss, 'PATCH', U + '/setup', { labels: L })); const x = (await events(ben))[1]; assert.equal(x.label, null); assert.equal(x.color, '#445566', 'a removed color stays on what already had it'); assert.equal((await req(ann, 'POST', U, post({ label: tag }))).s, 422)
})
test('phones are reminded once at each time, in the words of the reader’s own clock', async () => {
  ok(await req(ann, 'POST', U, post({ startDate: '2027-03-16', time: '14:00', people: [ben.id], notes: 'https://meet.example.test/abc' }))); assert.match(told(ben)[0].body, /^Tue, Mar 16, 2:00 PM Eastern \(7:00 PM Nigeria\)$/); quiet()
  const at = (t: string) => { mock.timers.setTime(Date.parse(`2027-03-16T${t}Z`)); calendarBeat() }
  at('16:59:30'); assert.equal(told(ben).length, 0); at('17:00:10'); at('17:01:10'); at('17:04:00'); assert.deepEqual(told(ben).map((x) => x.title), ['Sales meeting starts in 1 hour']); assert.match(told(ben)[0].body, /meet\.example/); assert.equal(told(ben)[0].link, '/company-calendar?day=2027-03-16')
  assert.deepEqual([ann, ben, cat, boss].map((m) => told(m).length), [1, 1, 0, 0], 'whoever posted it is reminded, others are not')
  // A changed title keeps the reminders that already went.
  const id = (await events(ann))[0].id; ok(await req(ann, 'POST', U, post({ id, title: 'Sales talk', startDate: '2027-03-16', time: '14:00', people: [ben.id] }))); at('17:06:00'); assert.equal(told(ben).length, 1, 'no second reminder, and no message for a small correction')
  // Moved to a new time: it is said, and reminders start again.
  ok(await req(ann, 'POST', U, post({ id, title: 'Sales talk', startDate: '2027-03-16', time: '15:30', people: [ben.id] }))); assert.equal(told(ben).at(-1).title, 'New time: Sales talk'); at('18:00:00'); assert.equal(told(ben).length, 2); at('18:31:00'); assert.equal(told(ben).at(-1).title, 'Sales talk starts in 1 hour')
  // The app was off at ten minutes before, and comes back at seven: it says how long is really left.
  at('19:23:00'); assert.equal(told(ben).at(-1).title, 'Sales talk starts in 7 minutes'); at('19:31:00'); assert.equal(told(ben).length, 4)
  ok(await req(ann, 'POST', U + '/delete', { id, series: false })); assert.equal(told(ben).length, 4, 'something that already started is removed quietly')
})
test('each event can have its own reminder times, or none, and the usual ones can change', async () => {
  ok(await req(ann, 'POST', U, post({ title: 'None', startDate: '2027-03-16', time: '12:00', remind: [] }))); ok(await req(ann, 'POST', U, post({ title: 'Day before', startDate: '2027-03-17', time: '12:00', remind: [1440, 0] }))); quiet()
  mock.timers.setTime(Date.parse('2027-03-16T15:50:30Z')); calendarBeat(); assert.equal(told(cat).length, 0); mock.timers.setTime(Date.parse('2027-03-16T16:00:30Z')); calendarBeat(); assert.deepEqual(told(cat).map((x) => x.title), ['Day before starts in 1 day'])
  mock.timers.setTime(Date.parse('2027-03-17T16:00:20Z')); calendarBeat(); assert.equal(told(cat).at(-1).title, 'Day before is starting now')
  assert.equal((await req(ann, 'PATCH', U + '/setup', { usual: [5] })).s, 403); assert.deepEqual(ok(await req(boss, 'PATCH', U + '/setup', { usual: [5, 120] })).usual, [120, 5]); ok(await req(ann, 'POST', U, post({ title: 'Later', startDate: '2027-03-17', time: '15:00' }))); quiet()
  mock.timers.setTime(Date.parse('2027-03-17T17:00:20Z')); calendarBeat(); assert.equal(told(cat)[0].title, 'Later starts in 2 hours'); ok(await req(boss, 'PATCH', U + '/setup', { usual: [60, 10] }))
  assert.equal(timesSay([10, 60, 0]), '1 hour and 10 minutes before, and when it starts'); assert.equal(timesSay([]), 'No reminders'); assert.equal(repeatSay({ pattern: 'Monthly', ordinal: 2, weekday: 1, day: '2027-03-08' }), 'Every second Monday of the month')
})
test('a repeating meeting reminds every time, and one changed day keeps its own', async () => {
  ok(await req(ann, 'POST', U, post({ pattern: 'Weekdays', startDate: '2027-03-16', time: '08:00' }))); assert.match(told(cat)[0].body, /^Every weekday \(Mon to Fri\) at 8:00 AM Eastern\. Next: Wed, Mar 17/); quiet()
  for (const d of ['17', '18']) { mock.timers.setTime(Date.parse(`2027-03-${d}T11:00:30Z`)); calendarBeat(); calendarBeat() } assert.equal(told(cat).filter((x) => /in 1 hour/.test(x.title)).length, 2)
  // The title of one day is changed after its reminder went: it does not go again.
  const x = (await events(ann)).find((y) => y.local.startsWith('2027-03-18')); ok(await req(ann, 'POST', U, post({ id: x.id, title: 'With guests', startDate: '2027-03-18', time: '08:00' }))); mock.timers.setTime(Date.parse('2027-03-18T11:02:00Z')); calendarBeat(); assert.equal(told(cat).length, 2)
  ok(await req(ann, 'POST', U + '/delete', { id: (await events(ann)).find((y) => y.series).id, series: true })); assert.match(told(cat).at(-1).title, /^Called off/); assert.equal((await events(ann)).length, 0, 'all of it goes at once, with the day that was changed on its own')
})
test('days off: a holiday once or every year, own days, and what stops on them', async () => {
  assert.deepEqual(holidaysOf(2027).get('Thanksgiving · US')!.days, ['2027-11-25']); assert.deepEqual(holidaysOf(2028).get('Thanksgiving · US')!.days, ['2028-11-23']); assert.equal(holidaysOf(2027).get('Christmas Day · US & Nigeria')!.days.length, 1)
  assert.equal((await req(ann, 'POST', U + '/off', { year: 2027, holiday: 'Thanksgiving · US', yearly: false })).s, 403, 'only the main admins close the company')
  const list = async (y: number) => ok(await req(ben, 'GET', `${U}/off?year=${y}`)).days as any[]
  ok(await req(boss, 'POST', U + '/off', { year: 2027, holiday: 'Thanksgiving · US', yearly: false })); ok(await req(boss, 'POST', U + '/off', { year: 2027, holiday: 'Thanksgiving · US', yearly: false })); assert.equal((await list(2027)).length, 1); assert.equal((await list(2028)).length, 0)
  const id = (await list(2027))[0].id; ok(await req(boss, 'POST', U + '/off', { id, year: 2027, yearly: true })); assert.deepEqual((await list(2028))[0].days, ['2028-11-23'])
  ok(await req(boss, 'POST', U + '/off/remove', { id, year: 2028, all: false })); assert.equal((await list(2028)).length, 0); assert.equal((await list(2029)).length, 1); ok(await req(boss, 'POST', U + '/off/remove', { id, year: 2029, all: true })); assert.equal((await list(2030)).length, 0); assert.equal((await list(2027)).length, 1, 'the past stays')
  // A break over the new year, the same dates every year.
  ok(await req(boss, 'POST', U + '/off', { year: 2027, title: 'Year-end break', first: '2027-12-24', last: '2028-01-02', yearly: true })); const rows = ok(await req(ben, 'GET', U + '?day=2028-12-17')) as any[]
  assert.equal(rows.filter((x) => x.category === 'off').length, 10); assert.equal((await req(boss, 'POST', U + '/off', { year: 2027, title: 'Wrong', first: '2027-05-02', last: '2027-05-01', yearly: false })).s, 422)
  // The holiday shows once, as a day off.
  const nov = (ok(await req(ben, 'GET', U + '?day=2027-11-21')) as any[]).filter((x) => /Thanksgiving/.test(x.title)); assert.deepEqual(nov.map((x) => x.category), ['off'])
})
test('on a closed day nobody is late, repeating meetings rest, clients cannot book, and the team hears the day before', async () => {
  const sid = one('SELECT id FROM staff WHERE user_id=?', cat.id)!.id; run("UPDATE staff SET work_start='09:00', work_end='17:00', work_days=?, work_zone='America/New_York' WHERE id=?", JSON.stringify(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']), sid)
  ok(await req(ann, 'POST', U, post({ pattern: 'Daily', startDate: '2027-03-17' }))); ok(await req(ann, 'POST', U, post({ title: 'On purpose', startDate: '2027-03-19', time: '13:00' }))); quiet()
  assert.ok(planned(sid as string, '2027-03-19T14:00:00.000Z')); assert.ok(slots('2027-03-19').length)
  ok(await req(boss, 'POST', U + '/off', { year: 2027, title: 'Team rest', first: '2027-03-19', last: '2027-03-20', yearly: false }))
  assert.equal(ok(await req(ann, 'POST', U, post({ title: 'Private', people: [boss.id], pattern: 'Daily', startDate: '2027-03-19', time: '18:00' }))).firstDay, '2027-03-21', 'the page opens on the first day it takes place'); run("DELETE FROM company_series WHERE title='Private'"); run('DELETE FROM notifications')
  assert.equal(planned(sid as string, '2027-03-19T14:00:00.000Z'), null); assert.ok(planned(sid as string, '2027-03-18T14:00:00.000Z')); assert.equal(slots('2027-03-19').length, 0)
  assert.deepEqual((await events(ben)).filter((x) => /-03-(18|19|20|21)T/.test(x.local)).map((x) => x.title + x.local.slice(8, 10)), ['Sales meeting18', 'On purpose19', 'Sales meeting21'])
  const off = () => told(ben).filter((x) => /^No work/.test(x.title)); mock.timers.setTime(Date.parse('2027-03-18T12:59:00Z')); calendarBeat(); assert.equal(off().length, 0); mock.timers.setTime(Date.parse('2027-03-18T13:00:30Z')); calendarBeat(); calendarBeat()
  assert.deepEqual(off().map((x) => [x.title, x.body]), [['No work tomorrow: Team rest', 'The company is closed from Fri, Mar 19 to Sat, Mar 20.']]); assert.equal(told(dan).length, 0)
  // Closing tomorrow at the last minute is still said, a few minutes later.
  run('DELETE FROM reminders'); run('DELETE FROM company_off'); quiet(); mock.timers.setTime(Date.parse('2027-03-18T22:00:00Z')); ok(await req(boss, 'POST', U + '/off', { year: 2027, title: 'Power cut', first: '2027-03-19', yearly: false })); calendarBeat(); assert.equal(off().length, 0); mock.timers.setTime(Date.parse('2027-03-18T22:06:00Z')); calendarBeat(); assert.equal(off()[0].title, 'No work tomorrow: Power cut')
})
test('every birthday of the team shows for everybody, without the year', async () => {
  run("UPDATE staff SET birthday='1990-03-20' WHERE user_id=?", ben.id); run("UPDATE staff SET birthday='1991-03-22' WHERE user_id=?", dan.id)
  for (const me of [boss, ann, cat]) { const L = (ok(await req(me, 'GET', U + '?day=2027-03-14')) as any[]).filter((x) => x.category === 'birthdays'); assert.deepEqual(L.map((x) => x.title), ['Ben Basic’s birthday', 'Dan Off’s birthday']); assert.doesNotMatch(JSON.stringify(L), /199\d/) }
})
test('what was private stays private when the five old permissions become one', async () => {
  run("DELETE FROM settings WHERE key='grants_calendar_v1'"); run('UPDATE users SET grants=? WHERE id=?', JSON.stringify({ cal_meetings: 3, cal_general: 2, clients: 2 }), ann.id); run('UPDATE users SET grants=? WHERE id=?', JSON.stringify({ cal_general: 2, cal_meetings: 0 }), ben.id); run('UPDATE users SET grants=? WHERE id=?', JSON.stringify({ cal_holidays: 0 }), cat.id)
  const row = (id: string, category: string) => insert('company_events', { id, workspace: 'omira', category, title: category, color: '#cc5e32', starts: '2027-03-18T13:00:00.000Z', ends: '2027-03-18T13:30:00.000Z', pattern: 'Once', creator: boss.id, notes: '' }); row('a', 'general'); row('b', 'meetings'); row('c', 'interviews')
  closeDb(); const see = async (me: Me) => (await events(me)).map((x) => x.title).sort()
  assert.deepEqual(await see(boss), ['general', 'interviews', 'meetings']); assert.deepEqual(await see(ann), ['general', 'meetings']); assert.deepEqual(await see(ben), ['general']); assert.deepEqual(await see(cat), [])
  assert.deepEqual(JSON.parse(String(one('SELECT grants FROM users WHERE id=?', ann.id)!.grants)), { clients: 2, calendar: 3 }); assert.deepEqual(JSON.parse(String(one('SELECT grants FROM users WHERE id=?', cat.id)!.grants)), {}); ok(await req(cat, 'GET', U + '?day=2027-03-14')); assert.equal((await events(boss)).find((x) => x.title === 'meetings').label, 'meeting')
  closeDb(); assert.deepEqual(await see(ann), ['general', 'meetings'], 'only once')
})
