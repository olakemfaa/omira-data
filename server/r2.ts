// Cloudflare R2: where stored files and backups are kept once it is set up (R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY).
// The server's own disk is then only a cache: a file that is not there is fetched back from R2 the moment somebody needs it.
// Nothing is ever deleted from R2, so every backup can always find its files. Without the settings, nothing here runs.
// STORAGE_PAUSED=1 stops every new file: nothing can be added to the app and nothing is sent to R2, while stored files still open from R2.
// R2_OFF=1 turns R2 off even while the keys are set: files are kept only on this server's own disk. Run restoreAll first so nothing is left only in R2.
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { AwsClient } from 'aws4fetch'
import { AppError, config, log, seal, unseal } from './config.ts'
import { all, database, now, one, run, saveSetting, setting, uuid } from './db.ts'

const env = process.env
type Conf = { bucket: string; id: string; secret: string; endpoint: string }
const ENV: Conf = { bucket: env.R2_BUCKET ?? '', id: env.R2_ACCESS_KEY_ID ?? '', secret: env.R2_SECRET_ACCESS_KEY ?? '', endpoint: (env.R2_ENDPOINT || (env.R2_ACCOUNT_ID ? `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : '')).replace(/\/$/, '') }
const complete = (c: Conf) => !!(c.endpoint && c.bucket && c.id && c.secret)
/** Set up on the server itself: then R2 is where the files live. */
export const r2Env = () => env.R2_OFF !== '1' && complete(ENV)
/** Set up by the main admin in Settings: then R2 only holds a second copy, and everything also stays on this server. */
export type Outside = { on: boolean; account: string; bucket: string; id: string; secret: string; since: string; endpoint?: string }
let typed: Conf | null | undefined, typedSince = ''
const mine = (): Conf | null => { if (typed !== undefined) return typed; const o = setting<Outside | null>('r2_copy', null); typedSince = o?.since ?? ''; return (typed = o?.on ? { bucket: o.bucket, id: o.id, secret: unseal(o.secret), endpoint: o.endpoint || `https://${o.account}.r2.cloudflarestorage.com` } : null) }
export const copyOnly = () => !r2Env() && !!mine()
const S: Conf = { get bucket() { return (r2Env() ? ENV : mine() ?? ENV).bucket }, get id() { return (r2Env() ? ENV : mine() ?? ENV).id }, get secret() { return (r2Env() ? ENV : mine() ?? ENV).secret }, get endpoint() { return (r2Env() ? ENV : mine() ?? ENV).endpoint } }
export const r2On = () => r2Env() || copyOnly()
export const storagePaused = () => env.STORAGE_PAUSED === '1'
export const pausedError = () => new AppError(503, 'storage_paused', 'Adding files is turned off for now. Stored files can still be opened, but new ones cannot be added until an admin turns storage back on.')
let client: AwsClient | null = null
const aws = () => (client ??= new AwsClient({ accessKeyId: S.id, secretAccessKey: S.secret, service: 's3', region: 'auto', retries: 1 }))
// A second client that does not retry on its own: a stream can only be read once, so a streamed upload is retried here, reopening the file each time.
let bigClient: AwsClient | null = null
const awsBig = () => (bigClient ??= new AwsClient({ accessKeyId: S.id, secretAccessKey: S.secret, service: 's3', region: 'auto', retries: 0 }))
/** A file at or below this many bytes is sent in one piece held in memory; a larger one is streamed from disk, so a big backup never has to sit in memory all at once. */
const streamOver = () => Number(env.R2_STREAM_OVER) || 8 * 1024 * 1024
const url = (key: string) => `${S.endpoint}/${S.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`
export const fileKey = (h: string) => `files/${h.slice(0, 2)}/${h}`
const localPath = (h: string) => join(config.filesDir, h.slice(0, 2), h)
const HASH = /^[0-9a-f]{64}$/

/** What is known to be safely in R2, so nothing is sent twice. */
let madeFor: unknown = null
const ready = () => { const d = database(); if (madeFor !== d) { d.exec('CREATE TABLE IF NOT EXISTS r2_objects (key TEXT PRIMARY KEY, size INTEGER NOT NULL, at TEXT NOT NULL)'); madeFor = d } }
const remember = (key: string, size: number) => { ready(); run('INSERT INTO r2_objects (key, size, at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET size=excluded.size, at=excluded.at', key, size, now()) }
export const known = (key: string) => { ready(); return !!one('SELECT 1 x FROM r2_objects WHERE key=?', key) }
export const inR2 = (h: string) => r2On() && known(fileKey(h))

/** The pause before another try. */
const rest = (i: number) => new Promise((ok) => setTimeout(ok, (config.test ? 30 : 1000) * 2 ** i))
/** One request, tried again a few times when the network or R2 has a bad moment. */
async function send(method: string, key: string, init: { body?: BodyInit; headers?: Record<string, string> } = {}) {
  let last: unknown
  for (let i = 0; i < 4; i++) {
    try { const r = await aws().fetch(url(key), { method, ...init }); if (r.status < 500) return r; last = new Error(`R2 answered ${r.status}`); await r.body?.cancel() } catch (e) { last = e }
    await rest(i)
  }
  throw last
}

/** Sends a copy, then asks R2 for it back to be sure it arrived whole. R2 also refuses a body that does not match its signed fingerprint. */
async function putObject(key: string, body: Buffer, type = 'application/octet-stream') {
  const r = await send('PUT', key, { body: new Uint8Array(body), headers: { 'content-type': type } }); if (!r.ok) throw new Error(`R2 refused ${key}: ${r.status} ${(await r.text()).slice(0, 200)}`); await r.body?.cancel()
  const h = await send('HEAD', key); if (!h.ok || Number(h.headers.get('content-length')) !== body.length) throw new Error(`The R2 copy of ${key} does not match`)
  remember(key, body.length)
}

/** Streams a file on disk up to R2 without ever holding it all in memory, then asks R2 for it back to be sure it arrived whole.
 * A fresh read of the file each try, because a stream, once read, cannot be read again. */
async function putStream(key: string, path: string, size: number, type = 'application/octet-stream') {
  let last: unknown
  for (let i = 0; i < 4; i++) {
    try {
      const body = Readable.toWeb(createReadStream(path)) as unknown as ReadableStream
      const r = await awsBig().fetch(url(key), { method: 'PUT', body, duplex: 'half', headers: { 'content-type': type, 'content-length': String(size) } } as RequestInit)
      if (r.status < 500) {
        if (!r.ok) throw new Error(`R2 refused ${key}: ${r.status} ${(await r.text()).slice(0, 200)}`)
        await r.body?.cancel()
        const h = await send('HEAD', key); if (!h.ok || Number(h.headers.get('content-length')) !== size) throw new Error(`The R2 copy of ${key} does not match`)
        remember(key, size); return
      }
      last = new Error(`R2 answered ${r.status}`); await r.body?.cancel()
    } catch (e) { last = e }
    await rest(i)
  }
  throw last
}

/** Puts one stored file in R2, unless it is there already. A small file is checked against its own name first, so a damaged copy is never sent;
 * a large file is streamed up without that check (it was checked when it was stored, and it is checked again whole on the way back down). */
export async function pushFile(h: string) {
  if (!r2On() || storagePaused() || !HASH.test(h) || known(fileKey(h))) return false
  const p = localPath(h); if (!existsSync(p)) return false
  const size = statSync(p).size
  if (size > streamOver()) { await putStream(fileKey(h), p, size); return true }
  const data = readFileSync(p); if (createHash('sha256').update(data).digest('hex') !== h) { log('warn', 'r2: a stored file does not match its name, so it was not sent', { file: h }); return false }
  await putObject(fileKey(h), data); return true
}
export const pushSoon = (h: string) => { void pushFile(h).catch((e) => log('warn', 'r2: upload will be tried again later', { file: h, error: String((e as Error).message ?? e) })) }

/** Brings a file back from R2 into the cache. Several people asking at once share one download. */
const pulling = new Map<string, Promise<void>>()
export function pullFile(h: string) {
  let p = pulling.get(h)
  if (!p) {
    p = (async () => {
      const to = localPath(h); if (existsSync(to)) return
      const r = await send('GET', fileKey(h)); if (r.status === 404) throw new AppError(404, 'not_found', 'That file was not found.'); if (!r.ok || !r.body) throw new AppError(502, 'storage', 'The file could not be fetched from storage. Try again in a minute.')
      mkdirSync(config.tmpDir, { recursive: true }); const tmp = join(config.tmpDir, uuid()), hash = createHash('sha256')
      try {
        await pipeline(Readable.fromWeb(r.body as any), async function* (src) { for await (const c of src) { hash.update(c as Buffer); yield c } }, createWriteStream(tmp))
        if (hash.digest('hex') !== h) throw new AppError(502, 'storage', 'The file came back from storage damaged. Try again.')
        mkdirSync(dirname(to), { recursive: true }); renameSync(tmp, to); remember(fileKey(h), statSync(to).size)
      } finally { rmSync(tmp, { force: true }) }
    })().finally(() => pulling.delete(h))
    pulling.set(h, p)
  }
  return p
}

/** The main admin's own R2 storage. It is tried before it is saved: a small file goes up and is asked for again. */
export async function setOutside(o: { account: string; bucket: string; id: string; secret?: string }) {
  if (r2Env()) throw new AppError(409, 'r2', 'R2 is already set up on the server itself.')
  const old = setting<Outside | null>('r2_copy', null), secret = o.secret || (old?.secret ? unseal(old.secret) : ''); if (!secret) throw new AppError(422, 'secret', 'Paste the secret access key.')
  const endpoint = config.test && env.R2_TEST_ENDPOINT ? env.R2_TEST_ENDPOINT : `https://${o.account}.r2.cloudflarestorage.com`, c = new AwsClient({ accessKeyId: o.id, secretAccessKey: secret, service: 's3', region: 'auto', retries: 1 }), at = `${endpoint}/${o.bucket}/omira-check.txt`; let s = 0
  try { const r = await c.fetch(at, { method: 'PUT', body: 'OMIRA DATA', headers: { 'content-type': 'text/plain' } }); s = r.status; await r.body?.cancel(); if (r.ok) { const h = await c.fetch(at, { method: 'HEAD' }); s = h.status } } catch { s = 0 }
  if (s !== 200) throw new AppError(422, 'r2', s === 401 || s === 403 ? 'Cloudflare did not accept those keys. Check that the token may read and write this bucket.' : s === 404 ? 'Cloudflare has no bucket with that name in this account.' : 'Cloudflare could not be reached with those details. Check the account ID.')
  const where = `${endpoint}/${o.bucket}`; ready(); if (setting('r2_where', '') !== where) { run('DELETE FROM r2_objects'); saveSetting('r2_where', where) }
  saveSetting('r2_copy', { on: true, account: o.account, bucket: o.bucket, id: o.id, secret: seal(secret), since: old?.on ? old.since : now(), ...(config.test && env.R2_TEST_ENDPOINT ? { endpoint } : {}) } satisfies Outside); typed = undefined; client = null; bigClient = null
}
export function stopOutside() { const o = setting<Outside | null>('r2_copy', null); if (o) saveSetting('r2_copy', { ...o, on: false }); typed = undefined; client = null; bigClient = null }
/** The newest backup outside this server, for the settings page and the alarm. */
export const lastOutside = () => (r2On() ? (ready(), one<{ key: string; size: number; at: string }>("SELECT key, size, at FROM r2_objects WHERE key LIKE 'backups/%' ORDER BY key DESC LIMIT 1") ?? null) : null)
/** Free storage at Cloudflare ends at 10 GB, so the oldest backups there make room. At least the newest two always stay. */
async function pruneOutside() {
  if (!copyOnly()) return; const cap = (Number(env.R2_KEEP_GB) || 8) * 1e9; let used = Number(one("SELECT COALESCE(SUM(size),0) n FROM r2_objects WHERE key LIKE 'files/%'")!.n), i = 0
  for (const b of all<{ key: string; size: number }>("SELECT key, size FROM r2_objects WHERE key LIKE 'backups/%' ORDER BY key DESC")) { used += b.size; if (++i <= 2 || (used <= cap && i <= 30)) continue; const r = await send('DELETE', b.key); await r.body?.cancel(); if (r.ok || r.status === 404) run('DELETE FROM r2_objects WHERE key=?', b.key) }
}
export async function pushBackup(file: string) {
  const key = `backups/${basename(file)}`; if (!r2On() || storagePaused() || known(key) || !existsSync(file)) return false
  const size = statSync(file).size
  if (size > streamOver()) await putStream(key, file, size)
  else await putObject(key, readFileSync(file))
  await pruneOutside(); return true
}

const stored = () => { const d = config.filesDir; return existsSync(d) ? readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).flatMap((e) => readdirSync(join(d, e.name)).filter((n) => HASH.test(n))) : [] }
const backups = () => (existsSync(config.backupsDir) ? readdirSync(config.backupsDir).filter((f) => f.endsWith('.omirabackup')).map((f) => join(config.backupsDir, f)) : [])

/** Sends everything that is on this server and not yet in R2: the files that were here before R2, any upload that failed, and the backups. */
let sweeping = false
export async function sweep() {
  if (!r2On() || storagePaused() || sweeping) return; sweeping = true; let wrong = ''
  try {
    const waiting = stored().filter((h) => !known(fileKey(h))), /* Backups from before the second copy was turned on open only on this server, so they are of no use elsewhere. */ extra = backups().filter((f) => !known(`backups/${basename(f)}`) && (!copyOnly() || statSync(f).mtime.toISOString() >= typedSince)); if (!waiting.length && !extra.length) return
    log('info', 'r2: copying to R2', { files: waiting.length, backups: extra.length }); let sent = 0, failed = 0
    for (const h of waiting) { try { if (await pushFile(h)) sent++ } catch (e) { failed++; wrong = String((e as Error).message ?? e); log('warn', 'r2: upload failed, will try again', { file: h, error: wrong }) } if ((sent + failed) % 100 === 0 && sent + failed) log('info', 'r2: progress', { sent, failed, of: waiting.length }) }
    for (const f of extra) { try { await pushBackup(f) } catch (e) { failed++; wrong = String((e as Error).message ?? e); log('warn', 'r2: backup upload failed, will try again', { file: basename(f), error: wrong }) } }
    log(failed ? 'warn' : 'info', 'r2: copy finished', { sent, failed, backups: extra.length }); return wrong
  } finally { sweeping = false }
}

/** Removes this server's copy of files R2 holds, once they have sat unused for an hour. R2 is asked first, each time. */
let evicting = false
export async function evict(age = 3_600_000) {
  if (!r2On() || copyOnly() || evicting || env.STORAGE_RESTORE === '1') return; evicting = true
  try {
    let removed = 0
    for (const h of stored()) {
      const p = localPath(h); if (!known(fileKey(h)) || Date.now() - statSync(p).mtimeMs < age) continue
      const r = await send('HEAD', fileKey(h)); if (r.ok && Number(r.headers.get('content-length')) === statSync(p).size) { rmSync(p, { force: true }); removed++ } else if (r.status === 404) run('DELETE FROM r2_objects WHERE key=?', fileKey(h))
    }
    if (removed) log('info', 'r2: server copies removed', { removed })
  } finally { evicting = false }
}
/** Every 10 minutes: send what is waiting, then clear the server copies R2 holds. */
export async function tend() { const wrong = await sweep(); await evict(); /* Counted as a failure, so the alarm goes off when it keeps happening. */ if (wrong) throw new Error(wrong) }

/** Brings every file the app still uses back from R2 onto this server's own disk, so storage can move off R2.
 * Safe to run again: files that are already here are left alone. Set STORAGE_RESTORE=1 to run it once at startup. */
export async function restoreAll() {
  if (!r2On()) { log('info', 'restore: R2 is not set up, nothing to bring back'); return { on: false, total: 0, alreadyHere: 0, broughtBack: 0, failed: 0, missingFromR2: 0 } }
  database()
  const shas = all<{ sha: string }>('SELECT DISTINCT sha FROM files WHERE deleted_at IS NULL').map((r) => r.sha).filter((h) => HASH.test(h))
  log('info', 'restore: bringing files back from R2', { files: shas.length })
  let alreadyHere = 0, broughtBack = 0, failed = 0, missingFromR2 = 0
  for (const h of shas) {
    if (existsSync(localPath(h))) { alreadyHere++; continue }
    try { await pullFile(h); if (existsSync(localPath(h))) broughtBack++; else { failed++; log('warn', 'restore: a file did not land', { sha: h }) } }
    catch (e) { if (e instanceof AppError && e.status === 404) { missingFromR2++; log('warn', 'restore: a file is not in R2', { sha: h }) } else { failed++; log('warn', 'restore: a file could not be fetched, it will be tried again on the next run', { sha: h, error: String((e as Error).message ?? e) }) } }
    const done = alreadyHere + broughtBack + failed + missingFromR2; if (done % 100 === 0) log('info', 'restore: progress', { done, of: shas.length, broughtBack, failed, missingFromR2 })
  }
  const out = { on: true, total: shas.length, alreadyHere, broughtBack, failed, missingFromR2 }
  log(failed || missingFromR2 ? 'warn' : 'info', 'restore: finished', out); return out
}

/** Counts for the status command and the settings page. */
export function r2State() { if (!r2On()) return { on: false }; ready(); const local = stored(), inside = new Set(all<{ key: string }>("SELECT key FROM r2_objects WHERE key LIKE 'files/%'").map((r) => r.key.slice(-64))); return { on: true, paused: storagePaused(), bucket: S.bucket, files: inside.size, waiting: local.filter((h) => !inside.has(h)).length, cached: local.length, backups: Number(one("SELECT COUNT(*) n FROM r2_objects WHERE key LIKE 'backups/%'")?.n ?? 0) } }

/** Asks R2 for every file it should hold, and only then may a cached copy on this server be removed. */
async function check(prune: boolean) {
  const local = stored(); let ok = 0, missing = 0, removed = 0
  for (const h of local) {
    const h2 = await send('HEAD', fileKey(h)), good = h2.ok && Number(h2.headers.get('content-length')) === statSync(localPath(h)).size
    if (!good) { missing++; run('DELETE FROM r2_objects WHERE key=?', fileKey(h)); continue }
    ok++; if (prune) { rmSync(localPath(h), { force: true }); removed++ }
  }
  return { checked: local.length, inR2: ok, notYetInR2: missing, removedFromServer: removed }
}

if (process.argv[1]?.endsWith('r2.ts')) {
  const what = process.argv[2]
  try {
    if (!r2On()) throw new Error('R2 is not set up: R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY are needed.')
    if (what === 'copy') { await sweep(); console.log(r2State()) }
    else if (what === 'restore') console.log(await restoreAll())
    else if (what === 'verify') console.log(await check(false))
    else if (what === 'prune') { if (!process.argv.includes('--yes')) throw new Error('This removes the server copies of files that R2 holds. Add --yes to go ahead.'); await sweep(); console.log(await check(true)) }
    else console.log(r2State())
  } catch (e) { console.error((e as Error).message); process.exit(1) }
}
