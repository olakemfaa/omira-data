// Checks that backups are made and restored in small pieces, that nothing is left behind when one fails, and that older backups still open.
import { createCipheriv, randomBytes, scryptSync } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-backup-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'error', R2_OFF: '1', BACKUP_PASSPHRASE: 'test only' })
const { database, one, saveSetting, setting, closeDb } = await import('../server/db.ts'); database()
const { config } = await import('../server/config.ts'), { createBackup, restoreBackup, verifyBackup } = await import('../server/backup.ts')
after(() => { closeDb(); rmSync(dir, { recursive: true, force: true }) })
mkdirSync(config.tmpDir, { recursive: true })
saveSetting('padding', randomBytes(6 * 1024 * 1024).toString('hex')) // larger than one piece
const left = () => readdirSync(config.tmpDir).filter((f) => f.includes('.db'))

test('a backup larger than one piece restores whole', () => {
  const b = createBackup(), to = join(dir, 'r1'), r = restoreBackup(b.file, to)
  assert.equal(r.users, one('SELECT COUNT(*) n FROM users')!.n); assert.deepEqual(left(), [])
})

test('a database over the size of one record is split and joined again', () => {
  process.env.BACKUP_PART = String(1_000_003)
  try {
    const b = createBackup(join(dir, 'split')); assert.equal(verifyBackup(b.file).files, 0)
    restoreBackup(b.file, join(dir, 'r2')); assert.ok(readFileSync(join(dir, 'r2', 'omira.db')).includes(setting('padding', '').slice(-2000)))
  } finally { delete process.env.BACKUP_PART }
})

test('a backup made by the earlier version still opens', () => {
  const salt = randomBytes(16), key = scryptSync('test only', salt, 32, { N: 32768, r: 8, p: 1, maxmem: 80 * 1024 * 1024 }), out = [Buffer.from('OMIRA1\n'), salt]
  const rec = (head: object, body: Buffer) => { const h = Buffer.from(JSON.stringify(head)), len = Buffer.alloc(4); len.writeUInt32BE(h.length); const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv), b = Buffer.concat([c.update(Buffer.concat([len, h, body])), c.final()]), L = Buffer.alloc(4); L.writeUInt32BE(b.length); out.push(L, iv, c.getAuthTag(), b) }
  rec({ name: 'omira.db', i: 0 }, readFileSync(join(dir, 'r1', 'omira.db'))); rec({ end: true, count: 1, i: 1 }, Buffer.alloc(0))
  const f = join(dir, 'old.omirabackup'); writeFileSync(f, Buffer.concat(out)); restoreBackup(f, join(dir, 'r3'))
  assert.deepEqual(readFileSync(join(dir, 'r3', 'omira.db')).subarray(0, 15).toString(), 'SQLite format 3')
})

test('damage, a cut-off file and a wrong passphrase are refused', () => {
  const b = createBackup(join(dir, 'bad')), whole = readFileSync(b.file), f = join(dir, 'bad.omirabackup')
  const hurt = Buffer.from(whole); hurt[hurt.length >> 1]! ^= 1; writeFileSync(f, hurt); assert.throws(() => verifyBackup(f))
  writeFileSync(f, whole.subarray(0, whole.length - 60)); assert.throws(() => verifyBackup(f))
  assert.throws(() => restoreBackup(f, join(dir, 'never'))); assert.equal(existsSync(join(dir, 'never')), false)
  assert.throws(() => verifyBackup(b.file, 'wrong'), (e: any) => e.code === 'backup_key')
})

test('copies left by a crash are cleared, and a failed backup leaves nothing', () => {
  writeFileSync(join(config.tmpDir, 'backup-crashed.db'), 'x'); writeFileSync(join(config.tmpDir, 'backup-crashed.db-journal'), 'x'); writeFileSync(join(config.backupsDir, 'omira-data-crashed.omirabackup.part'), 'x')
  createBackup(); assert.deepEqual(left(), []); assert.deepEqual(readdirSync(config.backupsDir).filter((f) => f.endsWith('.part')), [])
  const p = join(config.filesDir, 'ab', 'ab'.repeat(32)); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, 'not what its name says')
  const before = readdirSync(config.backupsDir); assert.throws(() => createBackup()); assert.deepEqual(left(), []); assert.deepEqual(readdirSync(config.backupsDir), before); rmSync(p)
})
