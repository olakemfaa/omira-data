// Stored files. Each one is kept once, named by its own fingerprint, and can only be opened by someone who may see the record it belongs to.
// With R2 set up (r2.ts), R2 holds every file and this folder is a cache that fills itself again when a file is opened.
import { createHash } from 'node:crypto'
import { copyFileSync, createReadStream, existsSync, linkSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { AppError, config, denied, notFound } from './config.ts'
import { insert, now, one, run, uuid } from './db.ts'
import { sha, type Actor } from './auth.ts'
import { inR2, pausedError, pullFile, pushSoon, r2On, storagePaused } from './r2.ts'
const BAD = /\.(exe|dll|bat|cmd|ps1|vbs|js|mjs|jar|msi|scr|com|lnk|hta|reg|sh|apk|iso)$/i
const TYPES: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', aac: 'audio/aac', webm: 'audio/webm', mp4: 'video/mp4', mov: 'video/quicktime', flac: 'audio/flac', amr: 'audio/amr', mkv: 'video/x-matroska', '3gp': 'video/3gpp', txt: 'text/plain', md: 'text/plain', csv: 'text/csv', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }
/** What happens when somebody attaches a file to a record. recordings.ts fills this in. */
export const onAttach = { file: (_resource: string, _f: { id: string; type: string }): void => undefined }
export const pathOf = (h: string) => join(config.filesDir, h.slice(0, 2), h)
export function store(f: { name: string; data: Buffer }, o: { resource?: string; recordId?: string; by?: string | null; /** Already checked by whoever calls this, such as a web page in Documents. */ type?: string }) {
  if (storagePaused()) throw pausedError()
  const ext = /\.([\w]{1,5})$/.exec(f.name)?.[1]?.toLowerCase() ?? '', type = o.type ?? TYPES[ext]; if (BAD.test(f.name) || !type) throw new AppError(415, 'file_type', `"${f.name}" is not a kind of file that can be kept here. Use a document, picture, spreadsheet, audio or video file.`)
  const h = sha(f.data), p = pathOf(h); if (!existsSync(p)) { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, f.data) } if (r2On()) pushSoon(h); const id = uuid(); insert('files', { id, name: f.name, type, size: f.data.length, sha: h, resource: o.resource ?? null, record_id: o.recordId ?? null, created_by: o.by ?? null, created_at: now() }); return { id, name: f.name, type, size: f.data.length }
}
/** The kind of a file by its name. Refuses what cannot be kept here. */
export function typeOf(name: string) { const ext = /\.([\w]{1,5})$/.exec(name)?.[1]?.toLowerCase() ?? ''; if (BAD.test(name) || !TYPES[ext]) throw new AppError(415, 'file_type', `"${name}" is not a kind of file that can be kept here.`); return TYPES[ext]! }
/** A file that already waits on this disk, with its fingerprint: linked into place, so nothing is lost if saving the record fails. */
export function adopt(f: { path: string; name: string; sha: string; size: number }, o: { resource: string; recordId: string; type?: string }) {
  if (storagePaused()) throw pausedError(); const type = o.type ?? typeOf(f.name), p = pathOf(f.sha); if (!existsSync(p)) { mkdirSync(dirname(p), { recursive: true }); try { linkSync(f.path, p) } catch { copyFileSync(f.path, p) } } if (r2On()) pushSoon(f.sha); const id = uuid(); insert('files', { id, name: f.name, type, size: f.size, sha: f.sha, resource: o.resource, record_id: o.recordId, created_by: null, created_at: now() }); return { id, name: f.name, type, size: f.size }
}
/** Files that came in pieces: moved into place without reading all of it into memory. The temporary file is used up. */
export async function storeFrom(tmp: string, name: string, o: { resource: string; recordId: string; by?: string | null; type?: string }) {
  if (storagePaused()) { rmSync(tmp, { force: true }); throw pausedError() }
  const ext = /\.([\w]{1,5})$/.exec(name)?.[1]?.toLowerCase() ?? ''; if (BAD.test(name) || !TYPES[ext]) throw new AppError(415, 'file_type', `"${name}" is not a kind of file that can be kept here.`)
  const hash = createHash('sha256'); for await (const c of createReadStream(tmp)) hash.update(c as Buffer); const h = hash.digest('hex'), p = pathOf(h), size = statSync(tmp).size
  if (existsSync(p)) rmSync(tmp, { force: true }); else { mkdirSync(dirname(p), { recursive: true }); renameSync(tmp, p) } if (r2On()) pushSoon(h); const id = uuid(), type = o.type ?? TYPES[ext]!; insert('files', { id, name, type, size, sha: h, resource: o.resource, record_id: o.recordId, created_by: o.by ?? null, created_at: now() }); return { id, name, type, size }
}
/** Whether a file can be opened: on this server, or in R2. */
export const kept = (h: string) => existsSync(pathOf(h)) || inR2(h)
/** The file on this server's disk, fetched back from R2 first when the cache no longer has it. */
export async function local(h: string) { const p = pathOf(h); if (existsSync(p)) return p; if (r2On()) { await pullFile(h); return p } throw notFound('That file') }
export const fileRow = (id: string) => { const f = one('SELECT * FROM files WHERE id=? AND deleted_at IS NULL', id); if (!f || !kept(f.sha)) throw notFound('That file'); return f }
/** An intro video as people see it: the copy with the Omira logo once that is made (filmmark.ts), and until then the one that was sent. */
export function shownFilm<T extends { sha: string; type: string; name: string; size: number }>(f: T): T { const m = /^video\//.test(f.type) ? one("SELECT marked, size FROM film_marks WHERE sha=? AND state='done'", f.sha) : null; return m?.marked && kept(m.marked) ? { ...f, sha: m.marked, size: m.size, type: 'video/mp4', name: f.name.replace(/\.\w{1,5}$/, '') + '.mp4' } : f }
/** Sends a file, or the part of it a player asks for, so long recordings can be skipped through. */
export async function stream(f: any, range: string | undefined): Promise<{ body: NodeJS.ReadableStream; headers: Record<string, string>; status: number }> { const x = shownFilm(f), s = streamPath(await local(x.sha), range); return x === f ? s : { ...s, headers: { ...s.headers, 'content-type': x.type } } }
export function streamPath(p: string, range: string | undefined): { body: NodeJS.ReadableStream; headers: Record<string, string>; status: number } { const size = statSync(p).size, m = /^bytes=(\d*)-(\d*)$/.exec(range ?? ''); if (m && (m[1] || m[2])) { const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), end = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1; if (start <= end && start < size) return { body: createReadStream(p, { start, end }), status: 206, headers: { 'content-range': `bytes ${start}-${end}/${size}`, 'accept-ranges': 'bytes', 'content-length': String(end - start + 1) } } } return { body: createReadStream(p), status: 200, headers: { 'accept-ranges': 'bytes', 'content-length': String(size) } } }
/** Removes this server's copy once no record uses it. The R2 copy stays, so older backups can still find it. */
export const dropFile = (h: string) => { if (one('SELECT 1 x FROM files WHERE sha=? AND deleted_at IS NULL', h)) return; rmSync(pathOf(h), { force: true }); const m = one('SELECT marked FROM film_marks WHERE sha=?', h); if (!m) return; run('DELETE FROM film_marks WHERE sha=?', h); if (m.marked && m.marked !== h) dropCopy(m.marked) }
/** Removes a copy we made with a logo, unless a video still shows it. */
export const dropCopy = (h: string) => { if (!one('SELECT 1 x FROM film_marks WHERE marked=?', h)) dropFile(h) }
void denied; export type { Actor }
