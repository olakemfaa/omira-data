// Checks storage in Cloudflare R2 against a stand-in on this computer: old files are copied, new ones go up by themselves,
// a file the server no longer holds comes back whole, a damaged copy is refused, and backups hold only the database.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

// A stand-in for R2 that keeps objects in memory. It answers PUT, GET and HEAD like S3 does.
const kept = new Map<string, Buffer>(), seen: string[] = []
const s3 = createServer((q, r) => {
  const key = decodeURIComponent((q.url ?? '').split('?')[0]!.replace(/^\/omira-test\//, '')); seen.push(`${q.method} ${key}`)
  if (!q.headers.authorization?.startsWith('AWS4-HMAC-SHA256 Credential=testkey/')) { r.writeHead(403); r.end(); return }
  if (q.method === 'PUT') { const parts: Buffer[] = []; q.on('data', (c) => parts.push(c)); q.on('end', () => { kept.set(key, Buffer.concat(parts)); r.writeHead(200); r.end() }); return }
  const b = kept.get(key); if (!b) { r.writeHead(404); r.end(); return }
  r.writeHead(200, { 'content-length': String(b.length) }); r.end(q.method === 'HEAD' ? undefined : b)
})
await new Promise<void>((ok) => s3.listen(0, '127.0.0.1', ok))
const dir = mkdtempSync(join(tmpdir(), 'omira-r2-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'error', R2_ENDPOINT: `http://127.0.0.1:${(s3.address() as any).port}`, R2_BUCKET: 'omira-test', R2_ACCESS_KEY_ID: 'testkey', R2_SECRET_ACCESS_KEY: 'testsecret' })
const { database, insert, now, one, uuid, closeDb } = await import('../server/db.ts'); database()
const files = await import('../server/files.ts'), r2 = await import('../server/r2.ts'), { createBackup, verifyBackup } = await import('../server/backup.ts')
after(() => { closeDb(); s3.close(); rmSync(dir, { recursive: true, force: true }) })
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const until = async (f: () => boolean) => { const t = Date.now(); while (!f()) { if (Date.now() - t > 5000) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 20)) } }

test('files from before R2 are copied, once', async () => {
  const old = [Buffer.from('old receipt ' + uuid()), Buffer.alloc(300_000, 7)]
  for (const b of old) { const p = files.pathOf(sha(b)); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, b); insert('files', { id: uuid(), name: 'old.pdf', type: 'application/pdf', size: b.length, sha: sha(b), created_at: now() }) }
  await r2.sweep()
  for (const b of old) assert.deepEqual(kept.get(r2.fileKey(sha(b))), b)
  const puts = seen.filter((s) => s.startsWith('PUT')).length; await r2.sweep(); assert.equal(seen.filter((s) => s.startsWith('PUT')).length, puts, 'nothing sent twice')
  assert.equal((r2.r2State() as any).waiting, 0)
})

test('a new file goes up, and comes back whole when the server copy is gone', async () => {
  const b = Buffer.from('%PDF signed agreement ' + uuid()), row = files.store({ name: 'agreement.pdf', data: b }, { resource: 'staff', recordId: 'x' })
  await until(() => r2.known(r2.fileKey(sha(b))))
  rmSync(files.pathOf(sha(b))); assert.equal(files.kept(sha(b)), true)
  const s = await files.stream(files.fileRow(row.id), 'bytes=0-3'); assert.equal(s.status, 206); assert.equal(s.headers['content-range'], `bytes 0-3/${b.length}`); for await (const _ of s.body) void _
  assert.deepEqual(readFileSync(files.pathOf(sha(b))), b)
})

test('two people opening a missing file share one download', async () => {
  const b = Buffer.from('shared ' + uuid()); files.store({ name: 'a.pdf', data: b }, { resource: 'staff', recordId: 'x' }); await until(() => r2.known(r2.fileKey(sha(b)))); rmSync(files.pathOf(sha(b)))
  const gets = seen.filter((s) => s === `GET ${r2.fileKey(sha(b))}`).length; await Promise.all([files.local(sha(b)), files.local(sha(b))])
  assert.equal(seen.filter((s) => s === `GET ${r2.fileKey(sha(b))}`).length, gets + 1)
})

test('a damaged copy is refused and a missing one is not found', async () => {
  const b = Buffer.from('to be damaged ' + uuid()), h = sha(b); files.store({ name: 'x.pdf', data: b }, { resource: 'staff', recordId: 'x' }); await until(() => r2.known(r2.fileKey(h)))
  kept.set(r2.fileKey(h), Buffer.from('tampered')); rmSync(files.pathOf(h))
  await assert.rejects(files.local(h), /damaged/); assert.equal(existsSync(files.pathOf(h)), false)
  await assert.rejects(files.local('0'.repeat(64)), (e: any) => e.status === 404)
})

test('backups hold only the database and go to R2', async () => {
  const k = createBackup(); assert.equal(k.files, 0); assert.equal(verifyBackup(k.file).files, 0)
  await r2.sweep(); assert.deepEqual(kept.get(`backups/${k.file.split(/[\\/]/).pop()}`), readFileSync(k.file))
  assert.equal(one("SELECT COUNT(*) n FROM r2_objects WHERE key LIKE 'backups/%'").n, 1)
})

test('while storage is paused, nothing is added and nothing is sent', async () => {
  process.env.STORAGE_PAUSED = '1'
  try {
    assert.throws(() => files.store({ name: 'late.pdf', data: Buffer.from('late ' + uuid()) }, { resource: 'staff', recordId: 'x' }), (e: any) => e.status === 503 && e.code === 'storage_paused')
    const tmp = join(dir, 'piece.part'); writeFileSync(tmp, 'piece'); await assert.rejects(files.storeFrom(tmp, 'talk.mp3', { resource: 'interviews', recordId: 'x' }), (e: any) => e.code === 'storage_paused'); assert.equal(existsSync(tmp), false)
    // A file that arrived on the server some other way stays put and is not sent.
    const b = Buffer.from('only here ' + uuid()), p = files.pathOf(sha(b)); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, b)
    const puts = seen.filter((s) => s.startsWith('PUT')).length; await r2.tend(); assert.equal(seen.filter((s) => s.startsWith('PUT')).length, puts)
    // Stored files still open from R2.
    const old = one("SELECT sha FROM files WHERE name='old.pdf' ORDER BY size LIMIT 1").sha; rmSync(files.pathOf(old), { force: true }); await files.local(old); assert.equal(existsSync(files.pathOf(old)), true)
    // The backup keeps the file R2 does not have.
    const k = createBackup(); assert.equal(k.files, 1)
    rmSync(p)
  } finally { delete process.env.STORAGE_PAUSED }
})

test('server copies go once R2 confirms it holds them, and never before', async () => {
  const b = Buffer.from('young ' + uuid()), y = files.store({ name: 'y.pdf', data: b }, { resource: 'staff', recordId: 'x' }); await until(() => r2.known(r2.fileKey(sha(b))))
  const lost = Buffer.from('lost in R2 ' + uuid()); files.store({ name: 'l.pdf', data: lost }, { resource: 'staff', recordId: 'x' }); await until(() => r2.known(r2.fileKey(sha(lost)))); kept.delete(r2.fileKey(sha(lost)))
  await r2.evict(0)
  assert.equal(existsSync(files.pathOf(sha(lost))), true, 'kept: R2 no longer has it')
  assert.equal(r2.known(r2.fileKey(sha(lost))), false)
  assert.equal(existsSync(files.pathOf(sha(b))), false, 'removed: R2 has it')
  const s = await files.stream(files.fileRow(y.id), undefined); assert.equal(s.status, 200); for await (const _ of s.body) void _
  await r2.evict(); assert.equal(existsSync(files.pathOf(sha(b))), true, 'a file just opened stays for the hour')
})

test('restore brings a file back from R2, and eviction stands down while it runs', async () => {
  const b = Buffer.from('restore me ' + uuid()), h = sha(b); files.store({ name: 'r.pdf', data: b }, { resource: 'staff', recordId: 'x' })
  await until(() => r2.known(r2.fileKey(h))); rmSync(files.pathOf(h)) // now only in R2
  const out = (await r2.restoreAll()) as any
  assert.equal(out.on, true); assert.ok(out.broughtBack >= 1); assert.equal(existsSync(files.pathOf(h)), true, 'the file is back on the server')
  process.env.STORAGE_RESTORE = '1'
  try { await r2.evict(0); assert.equal(existsSync(files.pathOf(h)), true, 'eviction does not remove what a restore just brought back') } finally { delete process.env.STORAGE_RESTORE }
})

test('a large file and a large backup are streamed up whole, not held in memory', async () => {
  process.env.R2_STREAM_OVER = '100' // anything over 100 bytes takes the streaming path, so a small test file exercises it
  try {
    const b = Buffer.from('%PDF streamed ' + uuid() + ' ' + 'x'.repeat(1000))
    files.store({ name: 'streamed.pdf', data: b }, { resource: 'staff', recordId: 'x' })
    await until(() => r2.known(r2.fileKey(sha(b))))
    assert.deepEqual(kept.get(r2.fileKey(sha(b))), b, 'the streamed file in R2 matches byte for byte')
    rmSync(files.pathOf(sha(b))); await files.local(sha(b)); assert.deepEqual(readFileSync(files.pathOf(sha(b))), b, 'and it comes back whole')
    const k = createBackup(); await r2.sweep()
    assert.deepEqual(kept.get(`backups/${k.file.split(/[\\/]/).pop()}`), readFileSync(k.file), 'the streamed backup in R2 matches byte for byte')
  } finally { delete process.env.R2_STREAM_OVER }
})

test('R2_OFF turns storage off even when the keys are set', () => {
  process.env.R2_OFF = '1'; try { assert.equal(r2.r2On(), false) } finally { delete process.env.R2_OFF }
  assert.equal(r2.r2On(), true)
})

test('storage set up on the server still needs a passphrase from the main admin, and then a copy opens anywhere', async () => {
  const { build } = await import('../server/main.ts'), { createUser, openSession } = await import('../server/auth.ts'), { listBackups, lockWith } = await import('../server/backup.ts'), { findProblems } = await import('../server/alerts.ts'), { config } = await import('../server/config.ts'), app = await build()
  try {
    const id = createUser({ name: 'Olive Owner', role: 'owner', hash: 'unused', email: 'olive@example.test' } as any), cookie = 'omira_session=' + openSession(id).token, h = { host: '127.0.0.1:4780', cookie }, csrf = (await app.inject({ url: '/api/session', headers: h })).json().csrf
    const put = (payload: any) => app.inject({ method: 'PUT', url: '/api/settings/outside', headers: { ...h, 'x-csrf': csrf }, payload }), health = async () => (await app.inject({ url: '/api/settings', headers: h })).json().health.r2
    database().exec("UPDATE users SET created_at='2026-01-01T00:00:00.000Z'"); assert.equal((await health()).pass, false); assert.equal((await health()).server, true); assert.ok(findProblems().some((p) => p.key === 'nopass'))
    assert.equal((await put({ on: true, password: 'short' })).statusCode, 422); assert.equal((await put({ on: false })).statusCode, 422, 'it cannot be turned off from here'); const r = await put({ on: true, password: 'a long made-up phrase' }); assert.equal(r.statusCode, 200, r.body)
    assert.equal((await health()).pass, true); assert.equal(lockWith(), 'a long made-up phrase'); assert.ok(!findProblems().some((p) => p.key === 'nopass')); assert.ok(!JSON.stringify((await app.inject({ url: '/api/settings', headers: h })).json()).includes('made-up phrase'))
    const last = join(config.backupsDir, listBackups()[0]!.name); assert.ok(verifyBackup(last, 'a long made-up phrase')); assert.throws(() => verifyBackup(last, 'another long phrase')); await until(() => [...kept.keys()].some((k) => k.endsWith(listBackups()[0]!.name)))
  } finally { await app.close() }
})
