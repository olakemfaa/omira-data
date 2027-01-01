// Tasks: none, their own, or everybody's. And alerts about days that turn out to be days off. Made-up people only.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DateTime } from 'luxon'
process.env.OMIRA_DATA = mkdtempSync(join(tmpdir(), 'omira-tasks-')); process.env.NODE_ENV = 'test'; process.env.LOG_LEVEL = 'error'; process.env.PUBLIC_URL = ''
const { build } = await import('../server/main.ts'), { settle } = await import('./ready.ts'), { closeDb, all, insert, now, one, run, uuid, json } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { clearOff, workdaysBefore } = await import('../server/offclear.ts'), { shiftsOn } = await import('../server/tools.ts'), { today } = await import('../server/time.ts')
const app = await build(); after(async () => { settle(); await app.close(); closeDb() })
const person = (name: string, role = 'member', grants: any = null) => { const t = now(), id = createUser({ name, role: role as any, hash: 'unused', email: uuid() + '@tasks.test' }); if (grants) run('UPDATE users SET grants=? WHERE id=?', JSON.stringify(grants), id); const staff = uuid(); insert('staff', { id: staff, name, user_id: id, status: 'Working', kind: 'Office staff', created_at: t, updated_at: t }); return { id, staff, name, s: openSession(id) as any } }
let owner: any, lead: any, amy: any, ben: any, off: any
const call = async (p: any, method: string, url: string, payload?: any) => { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: `omira_session=${p.s.token}`, 'x-csrf': p.s.csrf, ...(payload ? { 'content-type': 'application/json' } : {}) }, ...(payload ? { payload: JSON.stringify(payload) } : {}) }); return { code: r.statusCode, ...(r.body ? r.json() : {}) } as any }
const good = (r: any) => { assert.equal(r.code, 200, JSON.stringify(r).slice(0, 300)); return r }, bell = (p: any) => all('SELECT title, body, link FROM notifications WHERE user_id=? ORDER BY at', p.id)

test('setting up', () => { owner = person('Olive Owner', 'owner'); lead = person('Lena Lead', 'member', { tasks: 4 }); amy = person('Amy Agent'); ben = person('Ben Agent', 'member', {}); off = person('Otto Off', 'member', { tasks: 0 }); assert.ok(owner.s.token) })

test('everybody has their own tasks without anybody turning it on, and it can be turned off', async () => {
  for (const p of [amy, ben]) { const g = good(await call(p, 'GET', '/api/session')).user.grants; assert.equal(g.tasks, 1); const x = good(await call(p, 'GET', '/api/tasks')); assert.equal(x.boss, false); assert.equal(x.people, undefined); assert.equal(x.all, undefined) }
  for (const u of ['/api/tasks', '/api/tasks/done', '/api/tasks/numbers', '/api/r/tasks']) assert.equal((await call(off, 'GET', u)).code, 403, u)
  for (const p of [owner, lead]) assert.equal(good(await call(p, 'GET', '/api/tasks')).boss, true)
})
test('one task for two people is one each, and each sees only their own', async () => {
  const { ids } = good(await call(lead, 'POST', '/api/tasks', { title: 'Call the three leads', people: [amy.id, ben.id, amy.id], due_on: today(), priority: 'High' })); assert.equal(ids.length, 2)
  assert.equal(bell(amy).filter((n) => n.title === 'New task').length, 1); assert.equal(bell(ben).length, 1)
  const a = good(await call(amy, 'GET', '/api/tasks')), t = a.open[0]; assert.equal(a.open.length, 1); assert.deepEqual([t.title, t.by, t.fresh, t.today, t.mine, a.me.open, a.me.fresh], ['Call the three leads', 'Lena Lead', true, true, true, 1, 1]); assert.equal(good(await call(amy, 'GET', '/api/session')).tasks, 1)
  const his = one('SELECT id FROM tasks WHERE assignee_id=?', ben.id)!.id
  assert.equal((await call(amy, 'GET', '/api/r/tasks/' + his)).code, 404); assert.equal((await call(amy, 'POST', `/api/tasks/${his}/seen`)).code, 404); assert.equal((await call(amy, 'PATCH', '/api/r/tasks/' + his, { status: 'Done' })).code, 404); assert.equal(good(await call(amy, 'GET', '/api/r/tasks')).rows.length, 1)
  assert.equal(good(await call(amy, 'GET', `/api/tasks/done?who=${ben.id}`)).total, 0)
})
test('their own means: say it was seen, and mark it completed. Nothing else about it', async () => {
  const id = one('SELECT id FROM tasks WHERE assignee_id=?', amy.id)!.id, u = '/api/r/tasks/' + id
  for (const b of [{ title: 'Easier' }, { due_on: '2030-01-01' }, { priority: 'Low' }]) assert.ok([403, 422].includes((await call(amy, 'PATCH', u, b)).code), JSON.stringify(b))
  await call(amy, 'PATCH', u, { assignee_id: ben.id }); assert.equal(one('SELECT assignee_id a FROM tasks WHERE id=?', id)!.a, amy.id, 'it cannot be passed on')
  assert.equal((await call(amy, 'DELETE', u)).code, 403); assert.equal(one('SELECT title FROM tasks WHERE id=?', id)!.title, 'Call the three leads')
  assert.equal((await call(lead, 'POST', `/api/tasks/${id}/seen`)).code, 403, 'nobody can say it for them')
  good(await call(amy, 'POST', `/api/tasks/${id}/seen`)); const seen = one('SELECT seen_at FROM tasks WHERE id=?', id)!.seen_at; assert.ok(seen); good(await call(amy, 'POST', `/api/tasks/${id}/seen`)); assert.equal(one('SELECT seen_at FROM tasks WHERE id=?', id)!.seen_at, seen, 'the first time counts')
  assert.equal(good(await call(amy, 'GET', '/api/session')).tasks, 0)
  good(await call(amy, 'PATCH', u, { status: 'Done' })); assert.ok(one('SELECT done_at FROM tasks WHERE id=?', id)!.done_at); assert.ok(bell(lead).some((n) => n.title === 'Task finished' && /Amy Agent/.test(n.body)))
  const h = good(await call(amy, 'GET', '/api/tasks/done')); assert.equal(h.total, 1); assert.equal(h.rows[0].onTime, true); assert.equal(good(await call(amy, 'GET', '/api/tasks')).open.length, 0)
  good(await call(amy, 'PATCH', u, { status: 'To do' })); const back = one('SELECT seen_at, done_at FROM tasks WHERE id=?', id)!; assert.equal(back.done_at, null); assert.equal(back.seen_at, seen); good(await call(amy, 'PATCH', u, { status: 'Done' }))
})
test('people can add a task for themselves, but never for somebody else', async () => {
  assert.equal((await call(amy, 'POST', '/api/tasks', { title: 'Do my work', people: [ben.id] })).code, 403); assert.equal((await call(amy, 'POST', '/api/r/tasks', { title: 'Do my work', assignee_id: ben.id })).code, 403)
  const { ids } = good(await call(amy, 'POST', '/api/tasks', { title: 'My own reminder' })), t = good(await call(amy, 'GET', '/api/tasks')).open[0]; assert.deepEqual([t.fresh, t.own, t.by], [false, true, null])
  good(await call(amy, 'PATCH', '/api/r/tasks/' + ids[0], { title: 'My own reminder, later' })); await call(amy, 'PATCH', '/api/r/tasks/' + ids[0], { assignee_id: ben.id }); assert.equal(one('SELECT assignee_id a FROM tasks WHERE id=?', ids[0])!.a, amy.id); good(await call(amy, 'DELETE', '/api/r/tasks/' + ids[0]))
})
test('the dashboard asks only for their own, also for whoever runs tasks', async () => {
  const id = good(await call(lead, 'POST', '/api/tasks', { title: 'For Lena', people: [lead.id] })).ids[0], x = good(await call(lead, 'GET', '/api/tasks?mine=1')); assert.deepEqual(x.open.map((t: any) => t.title), ['For Lena']); assert.equal(x.people, undefined); good(await call(lead, 'DELETE', '/api/r/tasks/' + id)); assert.equal(good(await call(lead, 'GET', '/api/tasks?mine=1')).open.length, 0)
})
test('whoever runs tasks sees the whole team and everything pending', async () => {
  assert.equal((await call(lead, 'POST', '/api/tasks', { title: 'For Otto', people: [off.id] })).code, 403); assert.equal((await call(lead, 'POST', '/api/tasks', { title: ' ', people: [ben.id] })).code, 422)
  good(await call(owner, 'POST', '/api/tasks', { title: 'Late one', people: [ben.id], due_on: DateTime.fromISO(today()).minus({ days: 2 }).toISODate() }))
  const x = good(await call(lead, 'GET', '/api/tasks')), b = x.people.find((p: any) => p.id === ben.id); assert.deepEqual([b.open, b.late, b.fresh], [2, 1, 2]); assert.equal(x.people.find((p: any) => p.id === off.id).off, true); assert.equal(x.people.find((p: any) => p.id === amy.id).week, 1); assert.deepEqual([x.all.open, x.all.late, x.all.fresh, x.all.week], [2, 1, 2, 1]); assert.equal(x.open.length, 2)
  const move = one("SELECT id FROM tasks WHERE title='Late one'")!.id; good(await call(ben, 'POST', `/api/tasks/${move}/seen`)); good(await call(lead, 'PATCH', '/api/r/tasks/' + move, { assignee_id: amy.id })); assert.equal(one('SELECT seen_at s FROM tasks WHERE id=?', move)!.s, null, 'the next person has not seen it'); assert.ok(bell(amy).some((n) => n.title === 'A task was passed to you'))
  const n = good(await call(lead, 'GET', '/api/tasks/numbers?days=30')); assert.equal(n.done, 1); assert.equal(n.line.length, 30); assert.equal(n.onTime, 100); assert.equal(n.line.at(-1).done, 1); assert.ok(n.people.length >= 2); const own = good(await call(amy, 'GET', `/api/tasks/numbers?days=30&who=${ben.id}`)); assert.equal(own.done, 1, 'their own, whoever they ask for'); assert.deepEqual(own.people, [])
})
test('a repeating task makes the next one, and undo takes it away again', async () => {
  const id = good(await call(lead, 'POST', '/api/tasks', { title: 'Every day', people: [ben.id], due_on: today(), repeat: 'Every day' })).ids[0], open = () => all("SELECT * FROM tasks WHERE title='Every day' AND status<>'Done' AND deleted_at IS NULL")
  good(await call(ben, 'PATCH', '/api/r/tasks/' + id, { status: 'Done' })); let L = open(); assert.equal(L.length, 1); assert.notEqual(L[0]!.id, id); assert.ok(L[0]!.due_on > today()); assert.equal(L[0]!.done_at, null)
  good(await call(ben, 'PATCH', '/api/r/tasks/' + id, { status: 'To do' })); L = open(); assert.deepEqual(L.map((t) => t.id), [id])
})
test('alerts about a day that turns out to be a day off go away, and come back to normal when it is removed', async () => {
  const d = (n: number) => DateTime.fromISO(today()).minus({ days: n }).toISODate()!, at = (n: number) => d(n) + 'T13:00:00.000Z', note = (title: string, n: number, link = '/team/clock') => { const id = uuid(); insert('notifications', { id, user_id: owner.id, title, body: '', link, kind: 'team', at: at(n) }); return id }, there = (id: string) => !!one('SELECT 1 x FROM notifications WHERE id=?', id)
  const gone = [note('Not clocked in yet', 5), note('Amy Agent is late', 4), note('Send your daily report', 4, '/reports')], stay = [note('Not clocked in yet', 8), note('Payment logged', 4, '/r/staff_payments')]
  const shift = uuid(); insert('clock', { id: shift, user_id: amy.id, started_at: at(4), ended_at: d(4) + 'T20:00:00.000Z', due_at: d(4) + 'T12:00:00.000Z', late_min: 60 })
  const list = good(await call(owner, 'POST', '/api/company-calendar/off', { year: Number(d(5).slice(0, 4)), title: 'Break', first: d(5), last: d(3), yearly: false }))
  assert.deepEqual(gone.map(there), [false, false, false]); assert.deepEqual(stay.map(there), [true, true]); let c = one('SELECT due_at, late_min, off_was FROM clock WHERE id=?', shift)!; assert.deepEqual([c.due_at, c.late_min], [null, null]); assert.equal(json<any>(c.off_was, null).late_min, 60)
  assert.ok(!workdaysBefore(5).some((x) => x >= d(5) && x <= d(3))); assert.deepEqual(clearOff(), { notes: 0, shifts: 0 }, 'nothing is done twice')
  assert.deepEqual(shiftsOn(d(4)), [])
  const id = (list.rows ?? list).find?.((x: any) => x.title === 'Break')?.id ?? one("SELECT id FROM company_off WHERE title='Break'")!.id; good(await call(owner, 'POST', '/api/company-calendar/off/remove', { id, year: Number(d(5).slice(0, 4)), all: true })); c = one('SELECT due_at, late_min, off_was FROM clock WHERE id=?', shift)!; assert.deepEqual([c.late_min, c.off_was], [60, null])
})
test('on a day off the dashboard waits for nobody’s report', async () => {
  run('UPDATE users SET grants=? WHERE id=?', JSON.stringify({ reports: 2 }), ben.id); const r = async () => good(await call(owner, 'GET', '/api/dashboard')).reports; assert.ok((await r()).missing.includes('Ben Agent'))
  good(await call(owner, 'POST', '/api/company-calendar/off', { year: Number(today().slice(0, 4)), title: 'Closed today', first: today(), last: today(), yearly: false })); assert.deepEqual(await r(), { sent: 0, total: 0, missing: [] }); run("DELETE FROM company_off WHERE title='Closed today'")
})
test('a break over New Year is on the list of both years', async () => {
  const at = (r: any) => r.days.filter((x: any) => x.title === 'Long break').length; good(await call(owner, 'POST', '/api/company-calendar/off', { year: 2030, title: 'Long break', first: '2030-12-22', last: '2031-01-03', yearly: false }))
  for (const [y, n] of [[2029, 0], [2030, 1], [2031, 1], [2032, 0]] as const) assert.equal(at(good(await call(owner, 'GET', '/api/company-calendar/off?year=' + y))), n, String(y))
  run("DELETE FROM company_off WHERE title='Long break'")
})
test('the move to three permissions: changing everybody’s stays, looking at everybody’s becomes their own, and it runs once', async () => {
  const { DatabaseSync } = await import('node:sqlite'), { taskGrants } = await import('../server/db.ts'), d = new DatabaseSync(':memory:'), set = (id: string, role: string, g: any) => d.prepare('INSERT INTO users VALUES (?,?,?)').run(id, role, g === null ? null : JSON.stringify(g)), of = (id: string) => JSON.parse((d.prepare('SELECT grants FROM users WHERE id=?').get(id) as any).grants)
  d.exec("CREATE TABLE users (id TEXT, role TEXT, grants TEXT); CREATE TABLE settings (key TEXT, value TEXT); CREATE TABLE tasks (id TEXT, status TEXT); INSERT INTO tasks VALUES ('a','Doing'),('b','Done')")
  set('look', 'member', { tasks: 2, calls: 3 }); set('change', 'member', { tasks: 3 }); set('own', 'member', { tasks: 1, 'view:tasks': 1 }); set('closed', 'member', { tasks: 0 }); set('none', 'member', null); taskGrants(d)
  assert.deepEqual(of('look'), { calls: 3 }); assert.deepEqual(of('change'), { tasks: 4 }); assert.deepEqual(of('own'), {}); assert.deepEqual(of('closed'), {}); assert.deepEqual((d.prepare('SELECT status FROM tasks ORDER BY id').all() as any[]).map((t) => t.status), ['To do', 'Done'])
  d.prepare("UPDATE users SET grants='{\"tasks\":0}' WHERE id='own'").run(); taskGrants(d); assert.deepEqual(of('own'), { tasks: 0 }, 'turned off later stays off'); d.close()
})
