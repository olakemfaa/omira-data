// The bar of things that cannot wait: who can close what, and that a setter's callback stays until the call is made. Temporary database, made-up people, no calls.
import { after, test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-alerts-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts'), { closeDb, insert, now, one, run, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), { GRANTS } = await import('../shared/schema.ts')
const app = await build(); after(async () => { await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })
const make = async (name: string, role: string) => { const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any); run('UPDATE users SET grants=? WHERE id=?', JSON.stringify((GRANTS as any)[role]), id); const cookie = 'omira_session=' + openSession(id).token, s = await app.inject({ url: '/api/session', headers: { host: '127.0.0.1:4780', cookie } }); return { id, cookie, csrf: s.json().csrf } }
type Me = Awaited<ReturnType<typeof make>>
const req = async (me: Me, method: string, url: string, body?: any) => { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie: me.cookie, 'x-csrf': me.csrf }, ...(body ? { payload: body } : {}) }); return { s: r.statusCode, j: r.json() } }
const ok = (r: { s: number; j: any }) => { assert.equal(r.s, 200, JSON.stringify(r.j)); return r.j }
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
let n = 0; const lead = (name: string, x: any = {}) => { const id = uuid(), p = '20155501' + String(10 + n++); insert('leads', { id, business_name: name, phone: p, phone_norm: p, state: 'NJ', stage: 'New lead', attempts: 0, created_at: now(), updated_at: now(), ...x }); return id }
const promise = (who: string, l: string | null, min: number) => { const id = uuid(); insert('followups', { id, due_at: ago(min), lead_id: l, reason: 'Asked to call back', owner_id: who, status: 'Open', created_at: now(), updated_at: now() }); return id }
const boss = await make('Olive Owner', 'owner'), quinn = await make('Quinn Caller', 'setter'), sam = await make('Sam Caller', 'setter'), alerts = async (me: Me) => ok(await req(me, 'GET', '/api/alerts')), close = (me: Me, kind: string, ids: string[] = []) => req(me, 'POST', '/api/alerts/close', { kind, ids })

test('a leader closes the message about somebody late, and only a new late callback brings it back', async () => {
  const f = promise(quinn.id, lead('Oak Print'), 90); let x = await alerts(boss); assert.equal(x.hold, false); assert.deepEqual(x.team.map((t: any) => [t.id, t.n]), [[quinn.id, 1]])
  assert.deepEqual(ok(await close(boss, 'team', [quinn.id])).team, []); assert.deepEqual((await alerts(boss)).team, []); assert.equal(one('SELECT status FROM followups WHERE id=?', f)!.status, 'Open', 'the callback itself stays')
  promise(sam.id, lead('Elm Print'), 45); x = await alerts(boss); assert.deepEqual(x.team.map((t: any) => t.id), [sam.id])
  promise(quinn.id, lead('Fir Print'), 60); x = await alerts(boss); assert.deepEqual(x.team.map((t: any) => [t.id, t.n]), [[quinn.id, 2], [sam.id, 1]])
  // One closing for each person: an admin still sees it.
  await close(boss, 'team', [quinn.id, sam.id]); const admin = await make('Ada Admin', 'admin'); assert.equal((await alerts(admin)).team.length, 2); assert.equal((await alerts(boss)).team.length, 0)
})
test('an owner can close their own callback, a setter cannot', async () => {
  const mine = promise(boss.id, lead('Ash Print'), 20); assert.equal((await alerts(boss)).late, 1); const x = ok(await close(boss, 'callbacks')); assert.equal(x.late, 0); assert.equal(x.callbacks.length, 0)
  run('UPDATE followups SET due_at=? WHERE id=?', ago(2), mine); assert.equal((await alerts(boss)).late, 1, 'a new time is a new message'); assert.equal(ok(await close(boss, 'callbacks', [mine])).late, 0)
  const y = await alerts(quinn); assert.equal(y.hold, true); assert.equal(y.late, 2); for (const kind of ['callbacks', 'meeting', 'unsure']) { const r = await close(quinn, kind, y.callbacks.map((c: any) => c.id)); assert.equal(r.s, 409); assert.equal(r.j.code ?? r.j.error?.code, 'call_first', JSON.stringify(r.j)) } assert.equal((await alerts(quinn)).late, 2)
})
test('a setter cannot finish, postpone, give away or delete a due callback without the call', async () => {
  const l = lead('Yew Print'), f = promise(sam.id, l, 30), at = `/api/r/followups/${f}`
  for (const set of [{ status: 'Done' }, { status: 'Canceled' }, { due_at: new Date(Date.now() + 864e5).toISOString() }]) assert.equal((await req(sam, 'PATCH', at, set)).s, 409, JSON.stringify(set))
  assert.notEqual((await req(sam, 'DELETE', at)).s, 200); assert.equal(one('SELECT status, deleted_at FROM followups WHERE id=?', f)!.status, 'Open'); ok(await req(sam, 'PATCH', at, { reason: 'Wants a price' })); await req(sam, 'PATCH', at, { owner_id: quinn.id }); assert.equal(one('SELECT owner_id FROM followups WHERE id=?', f)!.owner_id, sam.id, 'it cannot be given away')
  // The oldest that can be called is what the bar offers. During the call it says so; the result finishes it.
  const c = ok(await req(sam, 'POST', '/api/call/start', { leadId: l })).live.id; assert.equal((await alerts(sam)).callbacks.find((x: any) => x.id === f).call, 'phone')
  ok(await req(sam, 'POST', `/api/call/${c}/connected`, {})); ok(await req(sam, 'POST', `/api/call/${c}/ended`, {})); assert.ok((await alerts(sam)).callbacks.some((x: any) => x.id === f), 'it waits for the result')
  ok(await req(sam, 'POST', `/api/calls/${c}/result`, { outcome: 'Gatekeeper' })); assert.ok(!(await alerts(sam)).callbacks.some((x: any) => x.id === f)); assert.equal(one('SELECT status FROM followups WHERE id=?', f)!.status, 'Done')
  // Not a real call: it comes back.
  const l2 = lead('Bay Print'), f2 = promise(sam.id, l2, 15), c2 = ok(await req(sam, 'POST', '/api/call/start', { leadId: l2 })).live.id; ok(await req(sam, 'POST', `/api/call/${c2}/cancel`, {})); assert.equal((await alerts(sam)).callbacks.find((x: any) => x.id === f2).call, null); assert.equal((await req(sam, 'PATCH', `/api/r/followups/${f2}`, { status: 'Done' })).s, 409)
  // One that cannot be called can be finished by hand, and so can one that is not due yet. An admin can always change it.
  const none = promise(sam.id, lead('No Phone', { phone: null, phone_norm: '' }), 10), later = promise(sam.id, lead('Later Print'), -600); ok(await req(sam, 'PATCH', `/api/r/followups/${none}`, { status: 'Done' })); ok(await req(sam, 'PATCH', `/api/r/followups/${later}`, { status: 'Canceled' })); ok(await req(boss, 'PATCH', `/api/r/followups/${f2}`, { status: 'Done' }))
})
test('meetings on the bar can be closed too, and show again at a new time', async () => {
  const m = uuid(), at = (min: number) => new Date(Date.now() + min * 60_000).toISOString(); insert('meetings', { id: m, title: 'Soon Co', starts_at: at(20), closer_id: boss.id, status: 'Scheduled', created_at: now(), updated_at: now() }); const has = async () => (await alerts(boss)).meetings.some((x: any) => x.id === m)
  assert.ok(await has()); ok(await close(boss, 'meeting', [m])); assert.ok(!(await has())); run('UPDATE meetings SET starts_at=? WHERE id=?', at(30), m); assert.ok(await has()); run('UPDATE meetings SET starts_at=? WHERE id=?', at(-300), m); assert.ok((await alerts(boss)).unsure.some((x: any) => x.id === m)); ok(await close(boss, 'unsure', [m])); assert.ok(!(await alerts(boss)).unsure.some((x: any) => x.id === m))
})
