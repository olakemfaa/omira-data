// Every request passes through here: who is asking, what they may do, what they may send, and a line in Omira Watch.
import { workspace } from './workspace-db.ts'
import { hasIcl } from './workspaces.ts'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { AppError, config, denied, same } from './config.ts'
import { now, one, run } from './db.ts'
import { actorFor, isAdmin, need, type Actor } from './auth.ts'
import { nameOf, record, type KINDS } from './watch.ts'
import { byKey, type Level, type ModuleKey } from '../shared/schema.ts'
import { pausedError, storagePaused } from './r2.ts'


export type Q<B = any> = { params: Record<string, string>; query: Record<string, string>; body: B; req: FastifyRequest; reply: FastifyReply; visitorId?: string; agent: string; note: (n: { action?: string; target?: string; link?: string; detail?: unknown }) => void; files: () => Promise<{ files: { name: string; data: Buffer; type: string; field: string }[]; fields: Record<string, string> }> }
type Opts<S extends z.ZodType> = { open?: boolean; owner?: boolean; admin?: boolean; needs?: [ModuleKey, Level]; body?: S; about?: string; kind?: keyof typeof KINDS; limit?: number; quiet?: boolean; /** Other websites that may use this route. Everything else is for this app only. */ from?: readonly string[] }
export const COOKIE = 'omira_session', VISITOR = 'omira_visitor'
export const cookieOpts = () => ({ path: '/', httpOnly: true, sameSite: 'lax' as const, secure: config.secure, maxAge: config.sessionDays * 86400 })
export function limit(key: string, max: number, minutes: number, message = 'Too many attempts. Wait a few minutes and try again.') { const r = one('SELECT * FROM usage_limits WHERE key=?', key); if (!r || r.reset_at < now()) { run('INSERT INTO usage_limits (key,count,reset_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=1, reset_at=excluded.reset_at', key, new Date(Date.now() + minutes * 60_000).toISOString()); return } if (r.count >= max) throw new AppError(429, 'too_many', message); run('UPDATE usage_limits SET count=count+1 WHERE key=?', key) }
export const clearLimit = (key: string) => run('DELETE FROM usage_limits WHERE key=?', key)
export const localName = (h: string) => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(h)
const sameOrigin = (o: string, req: FastifyRequest) => { try { const u = new URL(o); return o === config.publicUrl || (u.host === req.headers.host && localName(u.hostname)) } catch { return false } }
const explain = (e: z.ZodError) => { const i = e.issues[0]!, f = i.path.join(' '); return f ? `Check "${f.replace(/_/g, ' ')}": ${i.message}` : i.message }

export function router(app: FastifyInstance) {
  return function route<S extends z.ZodType = z.ZodAny>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS', url: string, o: Opts<S>, handler: (a: Actor, q: Q<z.infer<S>>) => unknown) {
    app.route({ method, url, ...(o.limit ? { config: { rateLimit: { max: config.test ? 100_000 : o.limit, timeWindow: '1 minute' } } } : {}), handler: async (req, reply) => {
      if (o.from) { reply.header('vary', 'Origin'); if (o.from.includes(req.headers.origin ?? '')) reply.header('access-control-allow-origin', req.headers.origin!) }
      const t0 = performance.now(), cookies = (req as any).cookies ?? {}, agent = String(req.headers['user-agent'] ?? ''), params = req.params as any, a = actorFor(cookies[COOKIE], req.ip); let bad: any = null, body: any = req.body; const note: any = {}, names: string[] = []
      const requested = req.headers['x-workspace'] ?? (method === 'GET' ? (req.query as any)?.workspace : undefined)
      if (requested !== undefined && requested !== 'omira' && requested !== 'icl') throw new AppError(400,'workspace','Unknown business profile.')
      const icl = requested === 'icl'
      if (icl && (!a || (a.role !== 'owner' && !hasIcl(a.userId)))) throw new AppError(403,'workspace_access','You no longer have access to icL Digital Services.')
      return workspace.run(icl ? 'icl' : 'omira', async () => {
      const resource = params.resource as string | undefined, seen = resource && params.id && byKey[resource] ? nameOf(resource, params.id) : null
      try {
        if (!o.open && !a) throw new AppError(401, 'signed_out', 'Please sign in.')
        if (method !== 'GET') { const origin = req.headers.origin; if (origin && !sameOrigin(origin, req) && !o.from?.includes(origin)) throw new AppError(403, 'origin', 'That request came from another website, so it was blocked.'); if (!o.open && !same(String(req.headers['x-csrf'] ?? ''), a!.csrf)) throw new AppError(403, 'csrf', 'Your session changed. Reload the page and try again.') }
        if (o.owner && a!.role !== 'owner') throw denied('Only the main admin can open that.'); if (o.admin && !isAdmin(a!)) throw denied('Only an admin can do that.'); if (o.needs) need(a!, ...o.needs)
        if (o.body) { const r = o.body.safeParse(body ?? {}); if (!r.success) throw new AppError(422, 'invalid', explain(r.error)); body = r.data }
        const q: Q = { params, query: req.query as any, body, req, reply, visitorId: cookies[VISITOR], agent, note: (n) => Object.assign(note, n), files: async () => { if (!(req as any).isMultipart?.()) throw new AppError(415, 'upload', 'Choose a file to upload.'); const files: any[] = [], fields: Record<string, string> = {}; for await (const p of (req as any).parts()) { if (p.type === 'file') { if (storagePaused()) throw pausedError(); const data = await p.toBuffer(); if (p.file.truncated) throw new AppError(413, 'too_big', `"${p.filename}" is larger than ${config.uploadMb} MB.`); if (data.length) { files.push({ name: String(p.filename).replace(/[\\/\0]/g, '_').slice(-160), data, type: p.mimetype, field: p.fieldname }); names.push(String(p.filename).slice(-100)) } } else fields[p.fieldname] = String(p.value).slice(0, 60_000) } return { files, fields } } }
        const r = await handler(a as Actor, q); if (reply.sent) return; return r === undefined ? { ok: true } : r
      } catch (e) { bad = e; throw e } finally {
        const write = method !== 'GET' && !o.quiet, look = o.about && !o.quiet, refused = bad && [401, 403].includes(bad.status) && bad.code !== 'signed_out'
        if ((write || look || refused) && (o.about || resource || refused)) { const R = resource ? byKey[resource] : null, words = note.action ?? o.about ?? `${method} ${url}`, module = (o.needs?.[0] ?? R?.module) as ModuleKey | undefined, b = body && typeof body === 'object' && !Buffer.isBuffer(body) ? (body.pdf ? { ...body, pdf:'PDF attachment' } : typeof body.photo === 'string' ? { ...body, photo: 'a picture' } : body) : null
          record({ a, action: bad && !refused ? `Tried: ${words}` : refused ? `Was refused: ${words}` : words, module, kind: o.kind ?? (o.open && !a ? 'public' : undefined), target: note.target ?? seen?.name, link: note.link ?? seen?.link, detail: note.detail ?? (b || names.length ? { ...(b ?? {}), ...(names.length ? { files: names } : {}) } : null), ok: !bad, status: bad ? bad.status ?? bad.statusCode ?? 500 : 200, reason: bad ? (bad instanceof AppError ? bad.message : 'Something went wrong') : undefined, ms: performance.now() - t0, ip: req.ip, agent, visitorId: cookies[VISITOR], who: !a && b?.name ? String(b.name).slice(0, 80) : undefined, email: !a && b?.email ? String(b.email).slice(0, 120) : undefined }) }
      }
      })
    } })
  }
}
export type Route = ReturnType<typeof router>
export function sendFile(reply: FastifyReply, data: Uint8Array | NodeJS.ReadableStream, type: string, o: { download?: string; headers?: Record<string, string>; status?: number } = {}) { if (o.status) reply.status(o.status); for (const [k, v] of Object.entries(o.headers ?? {})) reply.header(k, v); reply.header('content-type', o.headers?.['content-type'] ?? type).header('x-content-type-options', 'nosniff').header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src 'self'; sandbox").header('cache-control', 'private, no-store'); if (o.download) reply.header('content-disposition', `attachment; filename="${o.download.replace(/[^\w. -]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(o.download)}`); return reply.send(data instanceof Uint8Array ? Buffer.from(data) : data) }
export const csv = (rows: any[][]) => Buffer.from('\ufeff' + rows.map((r) => r.map((v) => { let s = v === null || v === undefined ? '' : String(v); if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d().\s-]+$/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }).join(',')).join('\r\n'))
