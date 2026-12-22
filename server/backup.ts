// Encrypted backups. One file holds the database and every stored file except interview recordings, which are kept once because they are so large, and it is opened again and checked before it counts.
// With R2 set up, R2 already keeps those files for good, so a backup holds the database and only the files R2 does not have yet, and each backup is copied to R2 as well.
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto'
import { appendFileSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { AppError, config, log, unseal } from './config.ts'
import { all, database, now, saveSetting, setting, uuid } from './db.ts'
import { fileKey, known, pushBackup, r2On } from './r2.ts'
const MAGIC = Buffer.from('OMIRA1\n')
const keyOf = (salt: Buffer, pass?: string) => scryptSync(pass || process.env.BACKUP_PASSPHRASE || 'local:' + readFileSync(join(config.home, 'secret.key'), 'utf8').trim(), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 80 * 1024 * 1024 })
const files = (d: string): string[] => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : [join(d, e.name)])) : [])
/** Everything is read and written in pieces this size, so memory use stays small however large the database is. */
const PIECE = 4 * 1024 * 1024
/** One record can hold just under 4 GB, so a larger database is spread over several. */
const partSize = () => Number(process.env.BACKUP_PART) || 3 * 1024 ** 3
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b }
/** Clears what a backup leaves behind when the app is stopped part-way through one. */
function clearLeftovers(dir: string) {
  for (const [d, mine] of [[config.tmpDir, /^backup-.*\.db(-journal)?$/], [dir, /^omira-data-.*\.omirabackup\.part$/]] as const) {
    if (existsSync(d)) for (const f of readdirSync(d)) if (mine.test(f)) try { rmSync(join(d, f), { force: true }) } catch { /* still open somewhere: the next backup clears it */ }
  }
}
export function createBackup(dir = config.backupsDir, pass?: string) {
  mkdirSync(dir, { recursive: true }); mkdirSync(config.tmpDir, { recursive: true }); clearLeftovers(dir)
  const snap = join(config.tmpDir, `backup-${uuid()}.db`); let fd = -1, tmp = ''
  try {
    database().exec(`VACUUM INTO '${snap.replace(/'/g, "''")}'`)
    const at = now(), out = join(dir, `omira-data-${at.slice(0, 19).replace(/[:T]/g, '-')}-${uuid().slice(0, 4)}.omirabackup`), salt = randomBytes(16), key = keyOf(salt, pass); let n = 0, pos = 0
    tmp = out + '.part'; fd = openSync(tmp, 'wx', 0o600)
    const put = (b: Buffer) => { let o = 0; while (o < b.length) o += writeSync(fd, b, o, b.length - o, pos + o); pos += b.length }
    // The seal of a record sits before its contents but is only known after them, so its place is kept and filled in at the end.
    const rec = (head: object, path = '', from = 0, size = path ? statSync(path).size : 0) => {
      const h = Buffer.from(JSON.stringify({ ...head, i: n++ })), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv), seal = pos + 16, sha = createHash('sha256')
      put(Buffer.concat([u32(4 + h.length + size), iv, Buffer.alloc(16)])); put(c.update(Buffer.concat([u32(h.length), h])))
      if (path) { const src = openSync(path, 'r'), buf = Buffer.allocUnsafe(PIECE); try { for (let o = 0; o < size;) { const got = readSync(src, buf, 0, Math.min(PIECE, size - o), from + o); if (!got) throw new Error('A file became shorter while it was backed up.'); const b = buf.subarray(0, got); sha.update(b); put(c.update(b)); o += got } } finally { closeSync(src) } }
      put(c.final()); writeSync(fd, c.getAuthTag(), 0, 16, seal); return sha.digest('hex')
    }
    put(MAGIC); put(salt)
    const size = statSync(snap).size, part = partSize(), parts = Math.ceil(size / part)
    for (let k = 0; k < parts; k++) rec({ name: 'omira.db', ...(parts > 1 ? { part: k, parts } : {}) }, snap, k * part, Math.min(part, size - k * part))
    rmSync(snap, { force: true })
    const apart = new Set(all("SELECT sha FROM files WHERE resource='interviews' AND sha NOT IN (SELECT sha FROM files WHERE COALESCE(resource,'')<>'interviews')").map((x) => x.sha as string)), list = files(config.filesDir).filter((f) => !apart.has(f.slice(-64)) && !(r2On() && known(fileKey(f.slice(-64)))))
    for (const f of list) if (rec({ name: f.slice(-64) }, f) !== f.slice(-64)) throw new AppError(422, 'backup', 'A stored file is damaged.')
    rec({ end: true, count: n }); closeSync(fd); fd = -1
    if (verifyBackup(tmp, pass).files !== list.length) throw new Error('count')
    renameSync(tmp, out); for (const b of listBackups(dir).slice(config.backupKeep)) rmSync(join(dir, b.name), { force: true })
    return { file: out, size: statSync(out).size, files: list.length, at }
  } finally { if (fd >= 0) closeSync(fd); for (const f of [tmp, snap, snap + '-journal']) if (f) rmSync(f, { force: true }) }
}
type Take = { piece: (b: Buffer) => void; done: () => void }
/** Reads a backup from start to end, handing each record's contents over a piece at a time. A record is only proven whole when `done` is called. */
function readBackup(file: string, pass: string | undefined, open: (head: any) => Take) {
  const bad = (m: string, c = 'backup') => new AppError(422, c, m), fd = openSync(file, 'r')
  try {
    const size = statSync(file).size, m = Buffer.alloc(MAGIC.length + 16); readSync(fd, m, 0, m.length, 0); if (!m.subarray(0, MAGIC.length).equals(MAGIC)) throw bad('That is not an OMIRA DATA backup.')
    const key = keyOf(Buffer.from(m.subarray(MAGIC.length)), pass), buf = Buffer.allocUnsafe(PIECE); let at = m.length, n = 0, ended = false, part = 0, parts = 0
    while (at < size) {
      if (ended || size - at < 32) throw bad('The backup is incomplete.')
      const h = Buffer.alloc(32); readSync(fd, h, 0, 32, at); const L = h.readUInt32BE(0); if (L > size - at - 32) throw bad('The backup is incomplete.')
      const d = createDecipheriv('aes-256-gcm', key, h.subarray(4, 16)), broken = () => bad(n ? 'The backup is damaged.' : 'This backup was made on another computer or with a different passphrase.', 'backup_key'); d.setAuthTag(h.subarray(16, 32))
      let head: any, take: Take | null = null
      for (let o = 0; o < L;) {
        const got = readSync(fd, buf, 0, Math.min(PIECE, L - o), at + 32 + o); if (!got) throw bad('The backup is incomplete.'); let p: Buffer = d.update(buf.subarray(0, got)); o += got
        if (!take) {
          try { const hl = p.readUInt32BE(0); head = JSON.parse(p.subarray(4, 4 + hl).toString('utf8')); p = p.subarray(4 + hl) } catch { throw broken() }
          if (head.i !== n) throw bad('The backup is damaged.')
          if (head.name === 'omira.db') { if ((head.part ?? 0) !== part || (part && head.parts !== parts)) throw bad('The backup is damaged.'); parts = head.parts ?? 1; part++ }
          take = head.end ? { piece() {}, done() {} } : open(head)
        }
        if (p.length) take.piece(p)
      }
      try { d.final() } catch { throw broken() }
      if (!take) throw bad('The backup is damaged.')
      take.done(); n++; at += 32 + L
      if (head.end) { if (head.count !== n - 1) throw bad('The backup is incomplete.'); ended = true }
    }
    if (!ended || part !== parts) throw bad('The backup is incomplete.')
  } finally { closeSync(fd) }
}
export function verifyBackup(file: string, pass?: string) {
  let n = 0, db = false
  readBackup(file, pass, (head) => {
    if (head.name === 'omira.db') return { piece(b) { if (!db && !head.part) { if (b.subarray(0, 15).toString() !== 'SQLite format 3') throw new AppError(422, 'backup', 'The backup has no database.'); db = true } }, done() {} }
    const sha = createHash('sha256'); return { piece(b) { sha.update(b) }, done() { if (sha.digest('hex') !== head.name) throw new AppError(422, 'backup', 'A file inside the backup is damaged.'); n++ } }
  })
  if (!db) throw new AppError(422, 'backup', 'The backup has no database.'); return { files: n }
}
/** Refuses a folder that already holds data unless told to set the old one aside. Nothing is deleted. */
export function restoreBackup(file: string, target = config.storage, o: { pass?: string; replace?: boolean } = {}) {
  const v = verifyBackup(file, o.pass), db = join(target, 'omira.db'); let aside = ''; if (existsSync(db)) { if (!o.replace) throw new AppError(409, 'exists', 'That folder already holds data. Add --replace to set the current data aside first.'); aside = `${target}-before-restore-${Date.now()}`; renameSync(target, aside) } for (const d of ['files', 'tmp']) mkdirSync(join(target, d), { recursive: true })
  readBackup(file, o.pass, (head) => {
    let to = db; if (head.name !== 'omira.db') { if (!/^[0-9a-f]{64}$/.test(head.name)) throw new AppError(422, 'backup', 'The backup is damaged.'); mkdirSync(join(target, 'files', head.name.slice(0, 2)), { recursive: true }); to = join(target, 'files', head.name.slice(0, 2), head.name) }
    writeFileSync(to, '', { flag: head.part ? 'a' : 'w' }); return { piece(b) { appendFileSync(to, b) }, done() {} }
  })
  // Interview recordings are not in the backup. The ones that were set aside are put back.
  if (aside) { const b = new DatabaseSync(db, { readOnly: true }); try { for (const { sha } of b.prepare("SELECT DISTINCT sha FROM files WHERE resource='interviews' AND deleted_at IS NULL").all() as any[]) { const from = join(aside, 'files', sha.slice(0, 2), sha), to = join(target, 'files', sha.slice(0, 2), sha); if (existsSync(from) && !existsSync(to)) { mkdirSync(join(target, 'files', sha.slice(0, 2)), { recursive: true }); copyFileSync(from, to) } } } finally { b.close() } }
  const d = new DatabaseSync(db), ok = (d.prepare('PRAGMA integrity_check').get() as any).integrity_check === 'ok', n = (t: string) => (d.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as any).n as number, r = ok ? { users: n('users'), clients: n('clients'), leads: n('leads'), files: v.files, aside } : null; d.close(); if (!r) throw new AppError(422, 'backup', 'The restored database failed its check.'); return r
}
export const listBackups = (dir = config.backupsDir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.omirabackup')).map((f) => ({ name: f, size: statSync(join(dir, f)).size, at: statSync(join(dir, f)).mtime.toISOString() })).sort((a, b) => b.at.localeCompare(a.at)) : [])
export function backupIfDue() { if (!config.backupHours) return; const last = listBackups()[0]; if (last && Date.now() - Date.parse(last.at) < config.backupHours * 36e5) return; const r = createBackup(); log('info', 'backup made', { size: r.size, files: r.files }); if (r2On()) void pushBackup(r.file).catch((e) => log('warn', 'r2: backup upload will be tried again later', { error: String((e as Error).message ?? e) })); copyAway() }
/** A second, locked copy in a folder that a cloud service keeps in step, such as OneDrive. It opens with the main admin's passphrase on any computer. */
export type Away = { on: boolean; folder: string; pass: string; keep: number; at?: string; size?: number }
export function copyAway() { const w = setting<Away | null>('backup_away', null); if (!w?.on) return null; if (!existsSync(w.folder)) throw new AppError(422, 'folder', 'The folder for the second copy is not there any more.'); const dir = join(w.folder, 'OMIRA DATA backups'), r = createBackup(dir, unseal(w.pass)); for (const b of listBackups(dir).slice(w.keep)) rmSync(join(dir, b.name), { force: true }); saveSetting('backup_away', { ...w, at: r.at, size: r.size }); return r }
if (process.argv[1]?.endsWith('backup.ts')) { const [, , what, file, ...rest] = process.argv; try { if (what === 'restore' && file) console.log(restoreBackup(file, config.storage, { replace: rest.includes('--replace') })); else if (what === 'check' && file) console.log(verifyBackup(file)); else console.log(createBackup()) } catch (e) { console.error((e as Error).message); process.exit(1) } }
