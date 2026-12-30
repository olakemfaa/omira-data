// Clocking in and out late: what counts, what does not, and that everybody on the team sees it.
import { after, mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'omira-clockout-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts')
const { closeDb, insert, one, run, uuid } = await import('../server/db.ts')
const { createUser, openSession } = await import('../server/auth.ts')
const { judgeOut, closeLeft } = await import('../server/clocking.ts')
const { closeForgotten } = await import('../server/hub.ts')
const { DateTime } = await import('../server/time.ts')
const app = await build()
after(async () => { await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString(), lagos = (min: number) => DateTime.now().setZone('Africa/Lagos').minus({ minutes: min }).toFormat('HH:mm')
const add = (name: string, role: any, x: any = {}) => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' }), staff = uuid(); insert('staff', { id: staff, user_id: id, name, status: 'Working', kind: 'Omira Staff', ...x, ...(x.work_days ? { work_days: JSON.stringify(x.work_days) } : {}) }); return { id, staff, s: openSession(id) } }
const req = async (me: any, method: 'GET' | 'POST' | 'PUT', url: string, payload?: any) => { const r = await app.inject({ method, url, headers: { host: '127.0.0.1:4780', cookie: 'omira_session=' + me.s.token, 'x-csrf': me.s.csrf }, payload }); assert.equal(r.statusCode, 200, `${method} ${url} ${r.body.slice(0, 300)}`); return r.json() }
const shift = (who: any, started: string, more: any = {}) => { const id = uuid(); insert('clock', { id, staff_id: who.staff, user_id: who.id, started_at: started, break_seconds: 0, calling: 0, ...more }); return id }

test('a clock-out is judged against the finish time of the shift that was worked', () => {
  const day = add('Dee Day', 'va', { work_days: ['Mon'], work_start: '09:00', work_end: '17:00', work_zone: 'Africa/Lagos' }), night = add('Nel Night', 'va', { work_days: ['Mon'], work_start: '20:00', work_end: '04:00', work_zone: 'Africa/Lagos' }), open = add('Ona Open', 'va', { work_days: ['Mon'], work_start: '09:00', work_zone: 'Africa/Lagos' }), none = add('Noa None', 'va')
  // 4 January 2027 is a Monday. Nigeria is one hour ahead of UTC.
  const J = (w: any, from: string, at: string, forgot = false) => judgeOut({ staff_id: w.staff, started_at: from }, at, forgot).out_late_min
  assert.equal(J(day, '2027-01-04T08:00:00.000Z', '2027-01-04T16:05:00.000Z'), 0, 'five minutes are allowed'); assert.equal(J(day, '2027-01-04T08:00:00.000Z', '2027-01-04T16:25:00.000Z'), 25)
  assert.equal(J(day, '2027-01-04T08:00:00.000Z', '2027-01-04T12:00:00.000Z'), 0, 'lunch is not late'); assert.equal(J(night, '2027-01-04T19:00:00.000Z', '2027-01-05T03:30:00.000Z'), 30, 'past midnight')
  assert.equal(J(open, '2027-01-04T08:00:00.000Z', '2027-01-04T20:00:00.000Z'), null, 'no finish time'); assert.equal(J(none, '2027-01-04T08:00:00.000Z', '2027-01-04T20:00:00.000Z'), null, 'no hours'); assert.equal(J(day, '2027-01-05T08:00:00.000Z', '2027-01-05T20:00:00.000Z'), null, 'a day off'); assert.equal(J(day, '2027-01-04T08:00:00.000Z', '2027-01-04T20:00:00.000Z', true), null, 'they forgot')
})

test('everybody sees who clocked out late, for assistants and for callers, and a correction puts it right', async () => {
  const hours = { work_days: WEEK, work_start: lagos(200), work_end: lagos(30), work_zone: 'Africa/Lagos' }, va = add('Vic Assistant', 'va', hours), caller = add('Cal Caller', 'setter', hours), mate = add('May Mate', 'va'), hr = add('Hal HR', 'hr')
  run('UPDATE users SET grants=? WHERE id=?', JSON.stringify({ teamclock: 3 }), hr.id)
  run('UPDATE users SET grants=? WHERE id=?', JSON.stringify({ teamclock: 1, setterhub: 1 }), caller.id)
  shift(va, ago(200)); shift(caller, ago(200), { calling: 1 })
  const out = await req(va, 'POST', '/api/team-clock/out', {}); assert.ok(out.late >= 29 && out.late <= 31, String(out.late)); await req(caller, 'POST', '/api/hub/clock/out', {})
  const board = await req(mate, 'GET', '/api/team-clock'), row = (n: string) => board.team.find((x: any) => x.name === n); for (const n of ['Vic Assistant', 'Cal Caller']) { assert.ok(row(n).lateOut >= 29, n); assert.equal(row(n).late, 0) } assert.equal(board.today.lateOut, 2); assert.equal(row('May Mate').noHours, true); assert.equal(row('Vic Assistant').noHours, false)
  const L = (await req(mate, 'GET', '/api/team-clock/feed?late=1')).rows; assert.equal(L.length, 2); assert.ok(L.every((x: any) => x.what === 'out' && x.late >= 29 && x.due)); for (const n of ['Vic Assistant', 'Cal Caller']) assert.equal(one('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND title=?', hr.id, `${n} clocked out late`)!.n, 1)
  // Changing somebody's hours later does not change the past. Correcting the time does.
  run('UPDATE staff SET work_end=? WHERE id=?', lagos(-60), va.staff); const mine = (await req(va, 'GET', '/api/team-clock/person/' + va.id)); assert.equal(mine.total.lateOut, 1); const k = mine.rows[0]
  await req(hr, 'PUT', '/api/team-clock/shift/' + k.id, { started_at: k.in, ended_at: k.dueOut }); assert.equal((await req(mate, 'GET', '/api/team-clock')).team.find((x: any) => x.name === 'Vic Assistant').lateOut, 0)
  const c = (await req(hr, 'GET', '/api/team-clock/person/' + caller.id)).rows[0], boss = add('Bo Boss', 'admin'); await req(boss, 'PUT', '/api/hub/shift/' + c.id, { started_at: new Date(Date.parse(c.in) + 20 * 60_000).toISOString(), ended_at: c.dueOut, breakMinutes: 0 }); const d = (await req(hr, 'GET', '/api/team-clock/person/' + caller.id)).rows[0]; assert.equal(d.lateOut, 0); assert.ok(d.late >= 19 && d.late <= 21, 'the corrected start is late: ' + d.late)
  // A forgotten clock-out says forgot, not late.
  const f = add('Fay Forgot', 'va', hours), g = add('Gus Forgot', 'setter', hours), a = shift(f, ago(17 * 60)), b = shift(g, ago(17 * 60), { calling: 1 }); closeForgotten(); closeLeft(); for (const id of [a, b]) { const x = one('SELECT * FROM clock WHERE id=?', id)!; assert.equal(x.auto_out, 1); assert.equal(x.out_late_min, null) }
})

test('a night shift that ends late after midnight still shows for the team', async () => {
  const n = add('Nia Night', 'va', { work_days: WEEK, work_start: '18:00', work_end: '02:00', work_zone: 'Africa/Lagos' }), at = Date.parse(DateTime.now().setZone('Africa/Lagos').plus({ days: 1 }).toISODate() + 'T01:30:00.000Z'); shift(n, new Date(at - 8.5 * 36e5).toISOString()); mock.timers.enable({ apis: ['Date'], now: at })
  try { assert.equal((await req(n, 'POST', '/api/team-clock/out', {})).late, 30); const x = (await req(n, 'GET', '/api/team-clock')).team.find((p: any) => p.name === 'Nia Night'); assert.equal(x.state, 'Clocked out'); assert.equal(x.lateOut, 30); assert.ok(x.in && x.out) } finally { mock.timers.reset() }
})
