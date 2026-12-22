// The scoreboard and setter statistics became one page: everybody keeps exactly what they could see.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'omira-board-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', LOG_LEVEL: 'error' })
const { closeDb, one, run } = await import('../server/db.ts'), { createUser } = await import('../server/auth.ts'), { countsAsSetter } = await import('../shared/schema.ts')
after(() => { closeDb(); rmSync(dir, { recursive: true, force: true }) })

test('one permission for the scoreboard: nobody sees more or less than before', () => {
  const make = (name: string, g: any) => { const id = createUser({ name, role: 'member', hash: 'x', email: name + '@example.test' }); run('UPDATE users SET grants=? WHERE id=?', JSON.stringify(g), id); return id }, now = (id: string) => JSON.parse(one('SELECT grants g FROM users WHERE id=?', id)!.g)
  const setter = make('setter', { tasks: 1, scoreboard: 2, setterstats: 1, setterreports: 1 }), lead = make('lead', { scoreboard: 3, setterstats: 2 }), ranks = make('ranks', { scoreboard: 2, setterstats: 0 }), stats = make('stats', { scoreboard: 0, setterstats: 2 }), closed = make('closed', { scoreboard: 0, setterstats: 0 }), never = make('never', { tasks: 1 })
  run("DELETE FROM settings WHERE key='grants_board_v1'"); closeDb()
  assert.deepEqual(now(setter), { tasks: 1, scoreboard: 1, setterreports: 1 }); assert.deepEqual(now(lead), { scoreboard: 2 }); assert.deepEqual(now(ranks), { scoreboard: 1 }); assert.deepEqual(now(stats), { scoreboard: 2 }); assert.deepEqual(now(closed), { scoreboard: 0 }); assert.deepEqual(now(never), { tasks: 1 })
  // It happens once: what an admin chooses afterwards stays.
  run('UPDATE users SET grants=? WHERE id=?', JSON.stringify({ scoreboard: 2 }), setter); closeDb(); assert.deepEqual(now(setter), { scoreboard: 2 })
})
test('only the job of appointment setter counts as a setter', () => {
  for (const job of ['Appointment setter', 'appointment setter ', 'Senior Appointment Setter', 'Setter']) assert.equal(countsAsSetter('member', job), true, job)
  for (const job of ['Appointment Setter Director', 'Lead appointment setter', 'Setter team lead', 'Appointment setter manager', 'Fixer', 'HR Manager', 'Virtual assistant']) assert.equal(countsAsSetter('setter', job), false, job)
  assert.equal(countsAsSetter('member', 'Appointment setter', 'Lead appointment setter'), false); assert.equal(countsAsSetter('setter', null), true); assert.equal(countsAsSetter('owner', ''), false)
})
