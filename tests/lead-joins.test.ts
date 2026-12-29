import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'omira-joins-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts')
const { all, closeDb, insert, uuid } = await import('../server/db.ts')
const { createUser } = await import('../server/auth.ts')
const { workspace } = await import('../server/workspace-db.ts')
const { remindSales } = await import('../server/setters.ts')
const app = await build()
after(async () => { await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) })

// In icL, leads is a view of two tables. SQLite cannot look a row up in it from a LEFT JOIN, so it
// copies every lead first. That froze the live server for five seconds a minute (2026-12-29).
test('No query left-joins the leads view', () => {
  for (const f of readdirSync('server').filter(f => f.endsWith('.ts')))
    assert.doesNotMatch(readFileSync('server/' + f, 'utf8'), /LEFT JOIN leads\b/, f + ': join main.leads for contact fields, or look up icL progress fields by id')
})
test('An icL callback reminder still names the business and finds its lead by id', () => {
  workspace.run('icl', () => {
    const user = createUser({ name: 'Caller', email: 'caller@test.invalid', hash: 'unused', role: 'owner' }), lead = uuid()
    insert('leads', { id: lead, business_name: 'Reminder Shop', state: 'NJ', town: 'Dayton', stage: 'Contacted' })
    insert('followups', { id: uuid(), lead_id: lead, owner_id: user, status: 'Open', reason: 'pricing', due_at: new Date(Date.now() - 60_000).toISOString() })
    remindSales()
    assert.ok(all('SELECT body FROM notifications WHERE user_id=?', user).some(n => /Reminder Shop: pricing/.test(n.body)))
    const plan = all("EXPLAIN QUERY PLAN SELECT f.id, l.business_name FROM followups f LEFT JOIN main.leads l ON l.id=f.lead_id WHERE f.status='Open'").map(r => r.detail).join('\n')
    assert.doesNotMatch(plan, /MATERIALIZE|SCAN l\b/)
  })
})
