// Encrypted backups. One file holds the database and every stored file except interview recordings, which are kept once because they are so large, and it is opened again and checked before it counts.
// With R2 set up, R2 already keeps those files for good, so a backup holds the database and only the files R2 does not have yet, and each backup is copied to R2 as well.
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto'
import { appendFileSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isMainThread, Worker } from 'node:worker_threads'
import { gunzipSync, gzipSync } from 'node:zlib'
import { AppError, config, log, unseal } from './config.ts'
import { all, database, now, saveSetting, setting, uuid } from './db.ts'
import { fileKey, known, pushBackup, r2On } from './r2.ts'
import type { DateTime } from 'luxon'
import { local } from './time.ts'
const MAGIC = Buffer.from('OMIRA1\n')
const keyOf = (salt: Buffer, pass?: string) => scryptSync(pass || 'local:' + readFileSync(join(config.home, 'secret.key'), 'utf8').trim(), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 80 * 1024 * 1024 })
/** The passphrase the main admin chose, so a backup also opens on another server. Not read while a backup is being restored from the command line: there is no database yet then. */
const chosen = () => { if (!isMainThread || process.argv[1]?.endsWith('backup.ts')) return ''; try { const s = setting<string>('backup_pass', ''); return s ? unseal(s) : '' } catch { return '' } }
export const lockWith = () => chosen() || process.env.BACKUP_PASSPHRASE || ''
/** The ways a backup may be locked, tried in turn. */
const keysFor = (salt: Buffer, pass?: string) => (pass ? [pass] : [...new Set([chosen(), process.env.BACKUP_PASSPHRASE || '', ''])]).map((p) => () => keyOf(salt, p))
/** The database goes in pieces and packed, so it can grow past what fits in memory and the copy stays small. */
const PIECE = 48 * 1024 * 1024
const files = (d: string): string[] => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : [join(d, e.name)])) : [])
/** Interview recordings and intro videos, with the logo or without: far too big to pack into every daily copy. The ones with the logo can always be made again. */
const BIG = "(resource='interviews' OR (resource IN ('approved_vas','applicants','form_responses') AND type LIKE 'video/%'))"
/** The stored files a backup has to hold. */
const wanted = () => { const apart = new Set(all(`SELECT sha FROM files WHERE ${BIG} AND sha NOT IN (SELECT sha FROM files WHERE COALESCE(${BIG},0)=0) UNION SELECT marked FROM film_marks WHERE marked IS NOT NULL AND marked NOT IN (SELECT sha FROM files)`).map((x) => x.sha as string)); return files(config.filesDir).filter((f) => !apart.has(f.slice(-64)) && !(r2On() && known(fileKey(f.slice(-64))))) }
/** At once and in place. The app itself uses makeBackup, which does not hold anybody up. */
export const createBackup = (dir = config.backupsDir, pass?: string) => writeBackup({ dir, pass: pass || lockWith(), files: wanted(), keep: config.backupKeep, snapshot: (to) => database().exec(`VACUUM INTO '${to.replace(/'/g, "''")}'`) })
export function writeBackup(o: { dir: string; pass: string; files: string[]; keep: number; snapshot: (to: string) => void }) {
  const { dir, pass, files: list } = o; mkdirSync(dir, { recursive: true }); mkdirSync(config.tmpDir, { recursive: true }); const snap = join(config.tmpDir, uuid() + '.db'); o.snapshot(snap); const at = now(), out = join(dir, `omira-data-${at.slice(0, 19).replace(/[:T]/g, '-')}-${uuid().slice(0, 4)}.omirabackup`), tmp = out + '.part', salt = randomBytes(16), key = keyOf(salt, pass), fd = openSync(tmp, 'wx', 0o600); let n = 0
  const rec = (head: object, body: Buffer) => { const h = Buffer.from(JSON.stringify({ ...head, i: n++ })), len = Buffer.alloc(4); len.writeUInt32BE(h.length); const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv), b = Buffer.concat([c.update(Buffer.concat([len, h, body])), c.final()]), L = Buffer.alloc(4); L.writeUInt32BE(b.length); writeSync(fd, Buffer.concat([L, iv, c.getAuthTag()])); writeSync(fd, b) }
  try {
    writeSync(fd, MAGIC); writeSync(fd, salt); const total = statSync(snap).size, parts = Math.max(1, Math.ceil(total / PIECE)), db = openSync(snap, 'r')
    try { for (let p = 0; p < parts; p++) { const b = Buffer.alloc(Math.min(PIECE, total - p * PIECE)); let got = 0; while (got < b.length) { const r = readSync(db, b, got, b.length - got, p * PIECE + got); if (!r) throw new Error('short read'); got += r } rec({ name: 'omira.db', part: p, parts, z: 1 }, gzipSync(b, { level: 3 })) } } finally { closeSync(db) }
    for (const f of list) rec({ name: f.slice(-64) }, readFileSync(f)); rec({ end: true, count: list.length + parts }, Buffer.alloc(0)); closeSync(fd)
    if (verifyBackup(tmp, pass || undefined).files !== list.length) throw new Error('count'); renameSync(tmp, out); for (const b of listBackups(dir).slice(o.keep)) rmSync(join(dir, b.name), { force: true }); return { file: out, size: statSync(out).size, files: list.length, at }
  } catch (e) { try { closeSync(fd) } catch { /* already closed */ } rmSync(tmp, { force: true }); throw e } finally { rmSync(snap, { force: true }) }
}
function* records(file: string, pass?: string): Generator<{ head: any; body: Buffer }> { const bad = (m: string, c = 'backup') => new AppError(422, c, m), fd = openSync(file, 'r'), size = statSync(file).size; try { const m = Buffer.alloc(MAGIC.length + 16); readSync(fd, m, 0, m.length, 0); if (!m.subarray(0, MAGIC.length).equals(MAGIC)) throw bad('That is not an OMIRA DATA backup.'); const ways = keysFor(Buffer.from(m.subarray(MAGIC.length)), pass); let key: Buffer | null = null, at = m.length, n = 0, ended = false; while (at < size) { const h = Buffer.alloc(32); readSync(fd, h, 0, 32, at); const L = h.readUInt32BE(0); if (L > size - at) throw bad('The backup is incomplete.'); const b = Buffer.alloc(L); readSync(fd, b, 0, L, at + 32); at += 32 + L; let p: Buffer | null = null; for (const way of key ? [() => key as Buffer] : ways) try { const k: Buffer = way(), d = createDecipheriv('aes-256-gcm', k, h.subarray(4, 16)); d.setAuthTag(h.subarray(16, 32)); p = Buffer.concat([d.update(b), d.final()]); key = k; break } catch { /* the next way to open it */ } if (!p) throw bad(n ? 'The backup is damaged.' : 'This backup was made on another computer or with a different passphrase.', 'backup_key'); const hl = p.readUInt32BE(0), head = JSON.parse(p.subarray(4, 4 + hl).toString('utf8')); if (head.i !== n++) throw bad('The backup is damaged.'); if (head.end) { if (head.count !== n - 1) throw bad('The backup is incomplete.'); ended = true } yield { head, body: head.z ? gunzipSync(p.subarray(4 + hl)) : p.subarray(4 + hl) } } if (!ended) throw bad('The backup is incomplete.') } finally { closeSync(fd) } }
export function verifyBackup(file: string, pass?: string) { let n = 0, db = false; for (const { head, body } of records(file, pass)) { if (head.end) break; if (head.name === 'omira.db') { if (!head.part) db = body.subarray(0, 15).toString() === 'SQLite format 3'; continue } if (createHash('sha256').update(body).digest('hex') !== head.name) throw new AppError(422, 'backup', 'A file inside the backup is damaged.'); n++ } if (!db) throw new AppError(422, 'backup', 'The backup has no database.'); return { files: n } }
/** Refuses a folder that already holds data unless told to set the old one aside. Nothing is deleted. */
export function restoreBackup(file: string, target = config.storage, o: { pass?: string; replace?: boolean } = {}) {
  const v = verifyBackup(file, o.pass), db = join(target, 'omira.db'); let aside = ''; if (existsSync(db)) { if (!o.replace) throw new AppError(409, 'exists', 'That folder already holds data. Add --replace to set the current data aside first.'); aside = `${target}-before-restore-${Date.now()}`; renameSync(target, aside) } for (const d of ['files', 'tmp']) mkdirSync(join(target, d), { recursive: true })
  for (const { head, body } of records(file, o.pass)) { if (head.end) break; if (head.name === 'omira.db') { if (head.part) appendFileSync(db, body); else writeFileSync(db, body) } else { if (!/^[0-9a-f]{64}$/.test(head.name)) throw new AppError(422, 'backup', 'The backup is damaged.'); mkdirSync(join(target, 'files', head.name.slice(0, 2)), { recursive: true }); writeFileSync(join(target, 'files', head.name.slice(0, 2), head.name), body) } }
  // Interview recordings and intro videos are not in the backup. The ones that were set aside are put back.
  if (aside) { const b = new DatabaseSync(db, { readOnly: true }); try { for (const { sha } of b.prepare(`SELECT DISTINCT sha FROM files WHERE ${BIG} AND deleted_at IS NULL`).all() as any[]) { const from = join(aside, 'files', sha.slice(0, 2), sha), to = join(target, 'files', sha.slice(0, 2), sha); if (existsSync(from) && !existsSync(to)) { mkdirSync(join(target, 'files', sha.slice(0, 2)), { recursive: true }); copyFileSync(from, to) } } } finally { b.close() } }
  const d = new DatabaseSync(db), ok = (d.prepare('PRAGMA integrity_check').get() as any).integrity_check === 'ok', n = (t: string) => (d.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as any).n as number, r = ok ? { users: n('users'), clients: n('clients'), leads: n('leads'), files: v.files, aside } : null; d.close(); if (!r) throw new AppError(422, 'backup', 'The restored database failed its check.'); return r
}
export const listBackups = (dir = config.backupsDir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.omirabackup')).map((f) => ({ name: f, size: statSync(join(dir, f)).size, at: statSync(join(dir, f)).mtime.toISOString() })).sort((a, b) => b.at.localeCompare(a.at)) : [])
/** Due when we have reached the quiet hour in the business day and no backup has yet been made on that day. now is in the business zone; lastAt is the newest backup's time (UTC ISO), or null. */
export const backupDue = (now: DateTime, lastAt: string | null, atHour = config.backupAtHour) => now.hour >= atHour && (!lastAt || local(lastAt).toISODate() !== now.toISODate())
// One backup a day, at the quiet hour (BACKUP_AT_HOUR, default 1am US Eastern, which is early morning in Nigeria where the staff work), when nobody is using the platform. Checked every 30 minutes, so it runs at the first check at or after that hour; if the server was down then, it still catches up later the same day. BACKUP_EVERY_HOURS=0 turns daily backups off.
export async function backupIfDue() {
  if (!config.backupHours || making() || !backupDue(local(), listBackups()[0]?.at ?? null)) return
  const r = await makeBackup(); log('info', 'backup made', { size: r.size, files: r.files, seconds: r.seconds }); if (r2On()) void pushBackup(r.file).catch((e) => log('warn', 'r2: backup upload will be tried again later', { error: String((e as Error).message ?? e) })); await copyAway()
}
let current: Promise<unknown> | null = null, since: string | null = null
/** When the backup that is running now was started, or null. */
export const making = () => since
/** The same backup, made by a helper beside the app. One at a time. */
export async function makeBackup(dir = config.backupsDir, pass?: string): Promise<{ file: string; size: number; files: number; at: string; seconds: number }> {
  while (current) await current.catch(() => undefined); const t = Date.now(); since = now()
  const run = new Promise<any>((ok, no) => { const w = new Worker(new URL('./backup-worker.ts', import.meta.url), { workerData: { dir, pass: pass || lockWith(), files: wanted(), keep: config.backupKeep } }); let r: any = null; w.once('message', (m) => { r = m }); w.once('error', no); w.once('exit', () => (r ? ok(r) : no(new Error('The backup was not finished.')))) })
  current = run; try { return { ...(await run), seconds: Math.round((Date.now() - t) / 1000) } } finally { current = null; since = null }
}
/** Waits a little for something that may take minutes. Nobody's page has to stay open for a backup. */
export const forAWhile = async <T>(p: Promise<T>, ms = 20_000): Promise<T | null> => { let timer: NodeJS.Timeout; const r = await Promise.race([p, new Promise<null>((ok) => { timer = setTimeout(() => ok(null), ms) })]); clearTimeout(timer!); if (r === null) p.catch((e) => log('error', 'backup failed', { error: String((e as Error).message ?? e) })); return r }
/** A second, locked copy in a folder that a cloud service keeps in step, such as OneDrive. It opens with the main admin's passphrase on any computer. */
export type Away = { on: boolean; folder: string; pass: string; keep: number; at?: string; size?: number }
export async function copyAway() {
  const w = setting<Away | null>('backup_away', null); if (!w?.on) return null
  try {
    if (!existsSync(w.folder)) throw new AppError(422, 'folder', 'The folder for the second copy is not there any more.'); const dir = join(w.folder, 'OMIRA DATA backups'), r = await makeBackup(dir, unseal(w.pass)); for (const b of listBackups(dir).slice(w.keep)) rmSync(join(dir, b.name), { force: true }); saveSetting('backup_away', { ...setting<Away>('backup_away', w), at: r.at, size: r.size }); saveSetting('backup_away_error', null); return r
  } catch (e) { saveSetting('backup_away_error', { at: now(), error: String((e as Error).message ?? e).slice(0, 200) }); throw e }
}
if (process.argv[1]?.endsWith('backup.ts')) { const [, , what, file, ...rest] = process.argv; try { if (what === 'restore' && file) console.log(restoreBackup(file, config.storage, { replace: rest.includes('--replace') })); else if (what === 'check' && file) console.log(verifyBackup(file)); else console.log(createBackup()) } catch (e) { console.error((e as Error).message); process.exit(1) } }
