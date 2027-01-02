// What somebody has filled in so far. It is kept for 12 hours after their last answer, with the files they added, and then deleted.
// Files wait in storage/drafts and come in small pieces, so a weak connection loses nothing. Nothing unfinished reaches R2 or the kept files.
import { createHash, randomBytes } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, readdirSync, rmSync, statSync, statfsSync } from 'node:fs'
import { open as openFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { sha } from './auth.ts'
import { AppError, config, notFound } from './config.ts'
import { all, insert, json, now, one, run, update, uuid } from './db.ts'
import { streamPath, typeOf } from './files.ts'
import { limit, sendFile, type Route } from './http.ts'
import { FILES, KEPT_HOURS, KIND_EXT, type Item } from '../shared/forms.ts'

const PART = 1024 * 1024, ROOM = 3e9
export type Waiting = { id: string; q: string; name: string; size: number; secs?: number; done?: boolean; sha?: string }
const dir = () => join(config.storage, 'drafts'), folder = (id: string) => join(dir(), id), fileAt = (d: string, f: string) => join(folder(d), f)
const until = () => new Date(Date.now() + KEPT_HOURS * 36e5).toISOString(), busy = new Set<string>()
const GONE = `Your answers were kept for ${KEPT_HOURS} hours and have now been deleted. Please start again.`

/** Refuses a file this question does not take. */
export function fileFits(i: Item, name: string, size: number, secs?: number) {
  const mb = i.mb ?? 25, ok = i.type === 'sign' ? ['png'] : i.type === 'voice' ? [...KIND_EXT.audio!, 'mp4'] : (i.kinds ?? []).includes('any') || !i.kinds?.length ? null : i.kinds.flatMap((k) => KIND_EXT[k] ?? [])
  if (size > mb * 1048576) throw new AppError(413, 'too_big', `Files for "${i.label}" can be up to ${mb} MB.`); if (ok && !ok.includes(/\.(\w+)$/.exec(name)?.[1]?.toLowerCase() ?? '')) throw new AppError(415, 'file_type', `"${name}" is not the right kind of file for "${i.label}".`)
  if (i.secs && secs && secs > i.secs + 2) throw new AppError(422, 'too_long', `The video for "${i.label}" can be up to ${i.secs} seconds long.`)
  if (i.least && secs && secs < i.least - 1) throw new AppError(422, 'too_short', `The video for "${i.label}" must be at least ${i.least} seconds long.`)
}
/** A .webm file can hold sound or a picture. In a question that only takes videos it is a video. */
export const typeFor = (i: Item, name: string) => (/\.webm$/i.test(name) && i.kinds?.length === 1 && i.kinds[0] === 'video' ? 'video/webm' : undefined)

export function draftOf(formId: string, key: string) { const d = key ? one('SELECT * FROM form_drafts WHERE form_id=? AND secret=?', formId, sha(key)) : null; if (!d || d.expires_at <= now()) throw new AppError(410, 'draft_gone', GONE); return d }
const filesOf = (d: any): Waiting[] => json(d.files, []), again = (id: string) => one('SELECT * FROM form_drafts WHERE id=?', id)
/** The files of a draft that have arrived in full, ready to be kept with the answers. */
export const ready = (d: any) => filesOf(d).filter((f) => f.done && existsSync(fileAt(d.id, f.id))).map((f) => ({ field: f.q, name: f.name, size: f.size, secs: f.secs, sha: f.sha!, path: fileAt(d.id, f.id) }))
/** Sent: the answers and files leave the draft. What was said back stays until it runs out, so pressing Send twice gives one application. */
export function draftSent(d: any, said: any) { update('form_drafts', d.id, { sent: JSON.stringify(said), answers: '{}', email: null, files: '[]', updated_at: now() }); rmSync(folder(d.id), { recursive: true, force: true }) }
export function clearDrafts() {
  for (const d of all('SELECT id FROM form_drafts WHERE expires_at<=?', now())) { rmSync(folder(d.id), { recursive: true, force: true }); run('DELETE FROM form_drafts WHERE id=?', d.id) }
  if (existsSync(dir())) for (const f of readdirSync(dir())) if (!one('SELECT 1 x FROM form_drafts WHERE id=?', f)) rmSync(folder(f), { recursive: true, force: true })
}

/** find gives back the form when it is taking answers, and refuses otherwise. */
export function draftRoutes(route: Route, find: (a: any, q: any) => { id: string; items: Item[] }) {
  const B = '/api/f/:slug/draft', O = { open: true, quiet: true } as const, live = (a: any, q: any) => { const f = find(a, q), d = draftOf(f.id, q.params.key); if (d.sent) throw new AppError(409, 'draft_sent', 'These answers have already been sent.'); return { f, d } }
  const keep = (d: any, files: Waiting[]) => update('form_drafts', d.id, { files: JSON.stringify(files), updated_at: now(), expires_at: until() })
  route('POST', B, { ...O, limit: 240, body: z.object({ key: z.string().max(80).optional(), answers: z.record(z.string().max(60), z.any()), email: z.string().max(200).nullish() }) }, (a, q) => {
    const f = find(a, q), b = q.body, ask = new Map(f.items.map((i) => [i.id, i])), answers = JSON.stringify(Object.fromEntries(Object.entries(b.answers).filter(([k]) => ask.has(k) && !FILES.includes(ask.get(k)!.type)))); if (answers.length > 300_000) throw new AppError(413, 'too_big', 'These answers are too long to save.')
    if (b.key) { const { d } = live(a, { ...q, params: { ...q.params, key: b.key } }), e = until(); update('form_drafts', d.id, { answers, email: b.email ?? null, rev: d.rev + 1, updated_at: now(), expires_at: e }); return { key: b.key, rev: d.rev + 1, until: e } }
    limit(`draft:${q.req.ip}`, 200, 60); const key = randomBytes(24).toString('base64url'), e = until(); insert('form_drafts', { id: uuid(), form_id: f.id, secret: sha(key), answers, email: b.email ?? null, files: '[]', rev: 1, ip: q.req.ip, created_at: now(), updated_at: now(), expires_at: e }); return { key, rev: 1, until: e }
  })
  route('GET', `${B}/:key`, { ...O, limit: 60 }, (a, q) => { const { d } = live(a, q); return { rev: d.rev, until: d.expires_at, answers: json(d.answers, {}), email: d.email, files: filesOf(d).filter((x) => x.done).map(({ id, q: at, name, size, secs }) => ({ id, q: at, name, size, secs, type: typeOf(name) })) } })
  route('DELETE', `${B}/:key`, { ...O, limit: 60 }, (a, q) => { const { d } = live(a, q); rmSync(folder(d.id), { recursive: true, force: true }); run('DELETE FROM form_drafts WHERE id=?', d.id) })

  route('POST', `${B}/:key/file`, { ...O, limit: 90, body: z.object({ q: z.string().max(60), name: z.string().trim().min(1).max(300), size: z.number().int().min(1), secs: z.number().min(0).max(1e5).optional() }) }, (a, q) => {
    const { f, d } = live(a, q), i = f.items.find((x) => x.id === q.body.q && FILES.includes(x.type)); if (!i) throw notFound('That question'); const name = q.body.name.replace(/[\\/\0]/g, '_').slice(-160), { size, secs } = q.body; fileFits(i, name, size, secs); typeOf(name)
    let L = filesOf(d); const same = L.find((x) => x.q === i.id && x.name === name && x.size === size && !x.done), max = i.files ?? 1
    if (same) { const p = fileAt(d.id, same.id), have = existsSync(p) ? statSync(p).size : 0; return { id: same.id, part: PART, got: Math.min(Math.floor(have / PART) * PART, Math.floor((size - 1) / PART) * PART) } }
    // One file per question: the new one takes the place of the old one. Otherwise unfinished ones make room.
    const own = L.filter((x) => x.q === i.id), out = max === 1 ? own : own.length >= max ? own.filter((x) => !x.done) : []; if (own.length - out.length >= max) throw new AppError(422, 'files', `"${i.label}" takes up to ${max} files.`)
    mkdirSync(folder(d.id), { recursive: true }); const s = statfsSync(folder(d.id)); if (s.bavail * s.bsize < size + ROOM) throw new AppError(507, 'disk', 'Files cannot be added right now. Please try again later.')
    for (const x of out) rmSync(fileAt(d.id, x.id), { force: true }); L = L.filter((x) => !out.includes(x)); const id = uuid(); keep(d, [...L, { id, q: i.id, name, size, ...(secs ? { secs } : {}) }]); return { id, part: PART, got: 0 }
  })
  // The answer always says how much has arrived, so a piece that was sent twice or got lost puts itself right.
  route('POST', `${B}/:key/file/:file`, { ...O, limit: 600 }, async (a, q) => {
    const { d } = live(a, q), id = q.params.file!, mine = (r: any) => { const x = r && filesOf(r).find((y) => y.id === id); if (!x) throw new AppError(410, 'upload_gone', 'That file was removed.'); return x }, x = mine(d); if (x.done) return { got: x.size, done: true }
    if (busy.has(id)) throw new AppError(409, 'busy', 'That piece is still being saved.'); busy.add(id)
    try {
      const { files } = await q.files(), b = files[0]?.data as Buffer | undefined, p = fileAt(d.id, id), have = existsSync(p) ? statSync(p).size : 0, at = Number(q.query.at); mine(again(d.id))
      if (!b?.length || at % PART || at > have || (b.length !== PART && at + b.length !== x.size)) return { got: Math.floor(have / PART) * PART, done: false }
      const h = await openFile(p, have ? 'r+' : 'w'); try { await h.write(b, 0, b.length, at) } finally { await h.close() } const got = at + b.length; if (got < x.size) { const r = again(d.id); mine(r); keep(r, filesOf(r)); return { got, done: false } }
      const hash = createHash('sha256'); for await (const c of createReadStream(p)) hash.update(c as Buffer); const s = hash.digest('hex'), r = again(d.id); mine(r); keep(r, filesOf(r).map((y) => (y.id === id ? { ...y, done: true, sha: s } : y))); return { got: x.size, done: true }
    } finally { busy.delete(id) }
  })
  route('DELETE', `${B}/:key/file/:file`, { ...O, limit: 120 }, (a, q) => { const { d } = live(a, q); keep(d, filesOf(d).filter((x) => x.id !== q.params.file)); rmSync(fileAt(d.id, q.params.file!.replace(/[^\w-]/g, '')), { force: true }) })
  route('GET', `${B}/:key/file/:file`, { ...O, limit: 240 }, (a, q) => { const { f, d } = live(a, q), x = filesOf(d).find((y) => y.id === q.params.file && y.done); if (!x) throw notFound('That file'); const i = f.items.find((y) => y.id === x.q), type = (i && typeFor(i, x.name)) ?? typeOf(x.name); if (!/^(image|video|audio)\//.test(type)) throw notFound('That file'); const s = streamPath(fileAt(d.id, x.id), q.req.headers.range); return sendFile(q.reply, s.body, type, { headers: s.headers, status: s.status }) })
}
