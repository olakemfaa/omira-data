// Big recordings and videos are sent in small pieces, so a weak connection does not lose what already arrived.
// Interviews and the intro videos of approved VAs both use this. The table still calls the record interview_id.
import { createHash } from 'node:crypto'
import { createWriteStream, existsSync, readdirSync, rmSync, statSync, statfsSync } from 'node:fs'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { z } from 'zod'
import { AppError, config } from './config.ts'
import { now, one, run, update, uuid } from './db.ts'
import type { Actor } from './auth.ts'
import type { Route } from './http.ts'

export const PART = 4 * 1024 * 1024
export type Up = { id: string; record: string; user: string; name: string; size: number; got: number; at: number; busy: boolean }
const ups = new Map<string, Up>()
export const partFile = (id: string) => join(config.tmpDir, `interview-${id}.part`)
const tidy = () => {
  run('DELETE FROM interview_parts WHERE created_at<?', new Date(Date.now() - 864e5).toISOString())
  for (const u of ups.values()) if (Date.now() - u.at > 864e5) { ups.delete(u.id); rmSync(partFile(u.id), { force: true }) }
  try { for (const f of readdirSync(config.tmpDir)) if (/^interview-.*\.part$/.test(f) && Date.now() - statSync(join(config.tmpDir, f)).mtimeMs > 864e5) rmSync(join(config.tmpDir, f), { force: true }) } catch { /* nothing to tidy */ }
}
/** What this person had already sent for a record, so it can carry on from there. */
export function unfinished(record: string, user: string) {
  const p = one('SELECT id,name,size FROM interview_parts WHERE interview_id=? AND user_id=? AND created_at>? ORDER BY created_at DESC LIMIT 1', record, user, new Date(Date.now() - 864e5).toISOString())
  return p && existsSync(partFile(p.id)) ? { name: p.name, size: p.size, got: statSync(partFile(p.id)).size } : null
}

type Kind = {
  /** The address of one record, for example /api/interviews/:id. */ base: string
  kinds: RegExp; largest: number; /** recording or video */ word: string; wrongKind: (name: string) => string; tooBig: string
  /** Refuses whoever may not change this record. */ may: (a: Actor, id: string) => any
  /** Everything has arrived in partFile(u.id): keep it, and say what to answer. */ finish: (a: Actor, u: Up) => Promise<Record<string, any>>
}
export function pieceRoutes(route: Route, k: Kind) {
  route('POST', `${k.base}/upload`, { body: z.object({ name: z.string().trim().min(3).max(200), size: z.number().int().min(1), hashes: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(512).optional() }), quiet: true }, (a, q) => {
    const row = k.may(a, q.params.id!), name = q.body.name.replace(/[\\/\0]/g, '_').slice(-160); if (!k.kinds.test(name)) throw new AppError(415, 'file_type', k.wrongKind(name)); if (q.body.size > k.largest) throw new AppError(413, 'too_big', k.tooBig)
    tidy()
    const { size, hashes } = q.body
    if (hashes && hashes.length !== Math.ceil(size / PART)) throw new AppError(422, 'parts', `Verify all parts of this ${k.word}.`)
    const fingerprint = JSON.stringify(hashes || [])
    const prior = hashes && one('SELECT * FROM interview_parts WHERE interview_id=? AND user_id=? AND name=? AND size=? ORDER BY created_at DESC LIMIT 1', row.id, a.userId, name, size)
    if (prior && prior.fingerprint !== fingerprint) throw new AppError(409, 'different', 'This file has different contents. Choose the original file to resume or rename the replacement.')
    const id = prior?.id || uuid()
    if (ups.get(id)?.busy) throw new AppError(409, 'busy', 'A piece is still being saved.')
    // A crash may leave an incomplete last chunk. Replay it at the verified boundary.
    const got = prior && existsSync(partFile(id)) ? Math.max(0, Math.floor(Math.min(size - 1, statSync(partFile(id)).size) / PART) * PART) : 0
    const d = statfsSync(config.tmpDir)
    if (d.bavail * d.bsize < size - got + 3e9) throw new AppError(507, 'disk', `Free space before uploading this ${k.word}.`)
    if (hashes && !prior) run('INSERT INTO interview_parts (id,interview_id,user_id,fingerprint,name,size,created_at) VALUES (?,?,?,?,?,?,?)', id, row.id, a.userId, fingerprint, name, size, now())
    ups.set(id, { id, record: row.id, user: a.userId, name, size, got, at: Date.now(), busy: false })
    return { upload: id, part: PART, got }
  })
  // The answer always says how much has arrived, so a piece that was sent twice or got lost puts itself right.
  route('POST', `${k.base}/upload/:upload`, { quiet: true }, async (a, q) => {
    const u = ups.get(q.params.upload!); if (!u || u.user !== a.userId || u.record !== q.params.id) throw new AppError(410, 'upload_gone', `The upload was interrupted. Choose the ${k.word} again.`); k.may(a, u.record)
    if (u.busy) throw new AppError(409, 'busy', 'That piece is still being saved.'); u.busy = true
    try {
      const { files } = await q.files(), b = files[0]?.data as Buffer | undefined; u.at = Date.now(); if (Number(q.query.at) !== u.got || !b?.length) return { got: u.got, done: false }; if (u.got + b.length > u.size) throw new AppError(422, 'size', `The ${k.word} changed while it was being sent. Choose it again.`)
      const checkpoint = one('SELECT fingerprint FROM interview_parts WHERE id=?', u.id)
      if (checkpoint) {
        const hash = JSON.parse(checkpoint.fingerprint)[u.got / PART]
        if (b.length !== Math.min(PART, u.size - u.got) || createHash('sha256').update(b).digest('hex') !== hash) throw new AppError(422, 'different', `This part does not match the selected ${k.word}.`)
        update('interview_parts', u.id, { created_at: now() })
      }
      await pipeline(Readable.from([b]), createWriteStream(partFile(u.id), { flags: u.got ? 'r+' : 'w', start: u.got })); u.got += b.length; if (u.got < u.size) return { got: u.got, done: false }
      const said = await k.finish(a, u); ups.delete(u.id); run('DELETE FROM interview_parts WHERE id=?', u.id); return { got: u.size, done: true, ...said }
    } finally { u.busy = false }
  })
}
