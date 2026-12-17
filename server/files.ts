// Stored files. Each one is kept once, named by its own fingerprint, and can only be opened by someone who may see the record it belongs to.
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { AppError, config, denied, notFound } from './config.ts'
import { insert, now, one, uuid } from './db.ts'
import { sha, type Actor } from './auth.ts'
const BAD = /\.(exe|dll|bat|cmd|ps1|vbs|js|mjs|jar|msi|scr|com|lnk|hta|reg|sh|apk|iso)$/i
const TYPES: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', aac: 'audio/aac', webm: 'audio/webm', mp4: 'video/mp4', mov: 'video/quicktime', flac: 'audio/flac', amr: 'audio/amr', mkv: 'video/x-matroska', '3gp': 'video/3gpp', txt: 'text/plain', md: 'text/plain', csv: 'text/csv', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }
export const pathOf = (h: string) => join(config.filesDir, h.slice(0, 2), h)
export function store(f: { name: string; data: Buffer }, o: { resource?: string; recordId?: string; by?: string | null }) {
  const ext = /\.([\w]{1,5})$/.exec(f.name)?.[1]?.toLowerCase() ?? ''; if (BAD.test(f.name) || !TYPES[ext]) throw new AppError(415, 'file_type', `"${f.name}" is not a kind of file that can be kept here. Use a document, picture, spreadsheet, audio or video file.`)
  const h = sha(f.data), p = pathOf(h); if (!existsSync(p)) { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, f.data) } const id = uuid(); insert('files', { id, name: f.name, type: TYPES[ext], size: f.data.length, sha: h, resource: o.resource ?? null, record_id: o.recordId ?? null, created_by: o.by ?? null, created_at: now() }); return { id, name: f.name, type: TYPES[ext]!, size: f.data.length }
}
/** Files that came in pieces: moved into place without reading all of it into memory. The temporary file is used up. */
export async function storeFrom(tmp: string, name: string, o: { resource: string; recordId: string; by?: string | null }) {
  const ext = /\.([\w]{1,5})$/.exec(name)?.[1]?.toLowerCase() ?? ''; if (BAD.test(name) || !TYPES[ext]) throw new AppError(415, 'file_type', `"${name}" is not a kind of file that can be kept here.`)
  const hash = createHash('sha256'); for await (const c of createReadStream(tmp)) hash.update(c as Buffer); const h = hash.digest('hex'), p = pathOf(h), size = statSync(tmp).size
  if (existsSync(p)) rmSync(tmp, { force: true }); else { mkdirSync(dirname(p), { recursive: true }); renameSync(tmp, p) } const id = uuid(); insert('files', { id, name, type: TYPES[ext], size, sha: h, resource: o.resource, record_id: o.recordId, created_by: o.by ?? null, created_at: now() }); return { id, name, type: TYPES[ext]!, size }
}
export const fileRow = (id: string) => { const f = one('SELECT * FROM files WHERE id=? AND deleted_at IS NULL', id); if (!f || !existsSync(pathOf(f.sha))) throw notFound('That file'); return f }
/** Sends a file, or the part of it a player asks for, so long recordings can be skipped through. */
export function stream(f: any, range: string | undefined): { body: NodeJS.ReadableStream; headers: Record<string, string>; status: number } { const p = pathOf(f.sha), size = statSync(p).size, m = /^bytes=(\d*)-(\d*)$/.exec(range ?? ''); if (m && (m[1] || m[2])) { const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), end = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1; if (start <= end && start < size) return { body: createReadStream(p, { start, end }), status: 206, headers: { 'content-range': `bytes ${start}-${end}/${size}`, 'accept-ranges': 'bytes', 'content-length': String(end - start + 1) } } } return { body: createReadStream(p), status: 200, headers: { 'accept-ranges': 'bytes', 'content-length': String(size) } } }
export const dropFile = (h: string) => { if (!one('SELECT 1 x FROM files WHERE sha=? AND deleted_at IS NULL', h)) rmSync(pathOf(h), { force: true }) }
void denied; export type { Actor }
