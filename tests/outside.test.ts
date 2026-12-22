// Backups: made next to the app without stopping it, copied to storage outside the server, and an alarm when that stops working.
// The storage is a stand-in on this computer. Temporary database, nothing real.
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const kept = new Map<string, Buffer>(); let down = false
const s3 = createServer((q, r) => {
  const key = decodeURIComponent((q.url ?? '').split('?')[0]!.replace(/^\/omira-copy\//, ''))
  if (down || !q.headers.authorization?.startsWith('AWS4-HMAC-SHA256 Credential=copykey12/')) { q.resume(); r.writeHead(down ? 503 : 403); r.end(); return }
  if (q.method === 'PUT') { const parts: Buffer[] = []; q.on('data', (c) => parts.push(c)); q.on('end', () => { kept.set(key, Buffer.concat(parts)); r.writeHead(200); r.end() }); return }
  if (q.method === 'DELETE') { kept.delete(key); r.writeHead(204); r.end(); return }
  const b = kept.get(key); if (!b) { r.writeHead(404); r.end(); return } r.writeHead(200, { 'content-length': String(b.length) }); r.end(q.method === 'HEAD' ? undefined : b)
})
await new Promise<void>((ok) => s3.listen(0, '127.0.0.1', ok))
const dir = mkdtempSync(join(tmpdir(), 'omira-outside-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error', R2_TEST_ENDPOINT: `http://127.0.0.1:${(s3.address() as any).port}` })
for (const k of ['R2_ENDPOINT', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'BACKUP_PASSPHRASE']) delete process.env[k]
const { build } = await import('../server/main.ts'), { closeDb, insert, now, one, run, saveSetting, setting, uuid } = await import('../server/db.ts'), { createUser, openSession } = await import('../server/auth.ts'), backup = await import('../server/backup.ts'), r2 = await import('../server/r2.ts'), alerts = await import('../server/alerts.ts')
const app = await build(); after(async () => { await app.close(); closeDb(); s3.close(); rmSync(dir, { recursive: true, force: true }) })
const id = createUser({ name: 'Olive Owner', role: 'owner', hash: 'unused', email: 'olive@example.test' } as any), cookie = 'omira_session=' + openSession(id).token, csrf = (await app.inject({ url: '/api/session', headers: { host: '127.0.0.1:4780', cookie } })).json().csrf
const req = async (method: string, url: string, body?: any) => { const r = await app.inject({ method: method as any, url, headers: { host: '127.0.0.1:4780', cookie, 'x-csrf': csrf }, ...(body ? { payload: body } : {}) }); return { s: r.statusCode, j: r.json() } }
const body = { on: true, account: 'a'.repeat(32), bucket: 'omira-copy', id: 'copykey12', secret: 'copysecret', password: 'a long made-up phrase' }

test('F1: the app keeps answering while a backup is being made', async () => {
  run('BEGIN'); for (let i = 0; i < 60_000; i++) insert('watch_events', { at: now(), kind: 'test', action: 'x', detail: 'y'.repeat(200) + i, ok: 1, status: 200 } as any); run('COMMIT')
  let worst = 0, beats = 0, last = performance.now(); const t = setInterval(() => { const n = performance.now(); worst = Math.max(worst, n - last); last = n; beats++ }, 5); const made = backup.makeBackup(); saveSetting('written_meanwhile', 1); const x = await made; clearInterval(t)
  assert.ok(beats > 3, 'the timer kept running'); assert.ok(worst < 1500, `longest pause ${Math.round(worst)} ms`); assert.ok(x.size > 0); assert.ok(backup.listBackups().some((b) => x.file.endsWith(b.name)))
  const [p, q] = await Promise.all([backup.makeBackup(), backup.makeBackup()]); assert.ok(p.at <= q.at && p.file !== q.file, 'one after the other'); assert.equal(backup.making(), null)
})
test('F2: the outside copy is checked before it is switched on, and every backup goes there', async () => {
  assert.ok(alerts.findProblems().every((p) => p.key !== 'nocopy')); run("UPDATE users SET created_at='2026-01-01T00:00:00.000Z'"); assert.ok(alerts.findProblems().some((p) => p.key === 'nocopy'), 'says that everything is in one place')
  const bad = await req('PUT', '/api/settings/outside', { ...body, id: 'wrongkey1' }); assert.notEqual(bad.s, 200); assert.equal((await req('PUT', '/api/settings/outside', { ...body, password: 'short' })).s, 422)
  const r = await req('PUT', '/api/settings/outside', body); assert.equal(r.s, 200, JSON.stringify(r.j)); const stored = JSON.stringify(setting('r2_copy', null)); assert.ok(!stored.includes('copysecret'), 'the key is kept sealed'); const h = (await req('GET', '/api/settings')).j; assert.ok(!JSON.stringify(h).includes('copysecret')); assert.equal(h.health.r2.on, true)
  await backup.makeBackup(); await r2.tend(); const names = [...kept.keys()].filter((k) => k.startsWith('backups/')); assert.ok(names.length >= 1, [...kept.keys()].join()); const l = r2.lastOutside(); assert.ok(l); assert.ok(alerts.outsideCopy().at); assert.ok(!alerts.findProblems().some((p) => ['nocopy', 'outside'].includes(p.key)))
  assert.ok(!kept.get(names[0]!)!.includes(Buffer.from('Olive Owner')), 'what leaves the server is locked')
})
test('F2: when copies stop arriving, admins are told, and again when it works', async () => {
  const c = setting<any>('r2_copy', null); saveSetting('r2_copy', { ...c, since: '2026-01-01T00:00:00.000Z' }); down = true; await backup.makeBackup(); run("DELETE FROM r2_objects WHERE key LIKE 'backups/%'"); for (let i = 0; i < 3; i++) { try { await r2.tend(); alerts.taskOk('R2 storage') } catch (e) { alerts.taskFailed('R2 storage', String((e as Error).message)) } }
  assert.ok(alerts.findProblems().some((p) => p.key === 'outside' || p.key === 'task:R2 storage')); alerts.checkAlerts(); assert.ok(one("SELECT 1 x FROM notifications WHERE user_id=? AND (title LIKE '%outside the server%' OR title LIKE '%R2 storage%')", id)); down = false; await r2.tend(); alerts.taskOk('R2 storage'); assert.ok(!alerts.findProblems().some((p) => ['outside', 'task:R2 storage'].includes(p.key)))
  assert.equal((await req('PUT', '/api/settings/outside', { on: false })).s, 200); assert.equal(alerts.outsideCopy().on, false)
})
