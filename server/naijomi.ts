// The Naijomi profile: signs an admin in to their own Naijomi account and passes on the requests in shared/naijomi.ts.
// The password goes straight to Naijomi and is never kept. The sign-in Naijomi hands back is kept locked, on this server only,
// and belongs to one OMIRA DATA sign-in: signing out of OMIRA DATA removes it.
import { z } from 'zod'
import { AppError, config, denied, log, seal, unseal } from './config.ts'
import { all, one, run, saveSetting, setting, tx } from './db.ts'
import type { Actor } from './auth.ts'
import { clearLimit, limit, sendFile, type Q, type Route } from './http.ts'
import { ruleFor, type NaijomiInfo, type NaijomiMe, type NaijomiSettings } from '../shared/naijomi.ts'

const key = 'workspace:naijomi', KEEP_DAYS = 7, RECHECK = 2 * 60_000
const settings = () => setting<NaijomiSettings>(key, { members: [], address: '', version: 0 })
export const hasNaijomi = (a: Actor) => a.role === 'owner' || settings().members.includes(a.userId)
const allowed = (a: Actor) => { if (!hasNaijomi(a)) throw denied('Only the main admin, and people they choose, can open the Naijomi profile.') }

/** Only a plain https address. While testing on one computer, that computer's own address also works. */
export function cleanAddress(raw: string): string {
  const bad = (m = 'Type the address Naijomi opens on, for example https://naijomi.com') => new AppError(422, 'address', m), s = raw.trim(); if (!s) return ''
  let u: URL; try { u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s) } catch { throw bad() }
  const here = /^(localhost|127\.0\.0\.1)$/.test(u.hostname)
  if (here ? config.hosted : u.protocol !== 'https:') throw bad(here ? 'That address only works on your own computer. Naijomi needs to be online first.' : 'The address must start with https://')
  if (!here && (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname) || /^[\d.]+$/.test(u.hostname) || /\.(local|internal|localhost)$/i.test(u.hostname) || u.port)) throw bad()
  if (u.username || u.password) throw bad(); return u.origin
}
type Row = { session_id: string; user_id: string; token: string; cookie: string; me: string; checked_at: number; created_at: number }
const rowOf = (a: Actor): Row | null => { const r = one('SELECT * FROM naijomi_logins WHERE session_id=? AND user_id=?', a.sessionId, a.userId) as Row | null; if (r && r.created_at < Date.now() - KEEP_DAYS * 864e5) { forget(a); return null } return r }
const forget = (a: Actor) => run('DELETE FROM naijomi_logins WHERE session_id=?', a.sessionId)
const again = () => new AppError(409, 'naijomi_sign_in', 'Sign in to Naijomi to carry on.')

async function ask(path: string, o: { method?: string; body?: BodyInit; json?: unknown; row?: Row | null; headers?: Record<string, string>; address?: string } = {}) {
  const address = o.address ?? settings().address; if (!address) throw new AppError(409, 'naijomi_address', 'Naijomi is not connected yet. The main admin adds its web address first.')
  try {
    return await fetch(address + '/api' + path, { method: o.method ?? 'GET', redirect: 'error', signal: AbortSignal.timeout(30_000), body: o.json !== undefined ? JSON.stringify(o.json) : o.body,
      headers: { accept: 'application/json', 'x-naijomi': '1', 'user-agent': 'OMIRA-DATA', ...(o.json !== undefined ? { 'content-type': 'application/json' } : {}), ...(o.row ? { cookie: `${o.row.cookie}=${unseal(o.row.token)}` } : {}), ...o.headers } })
  } catch (e) { log('warn', 'Naijomi did not answer', { path: path.split('?')[0], error: (e as Error).name }); throw new AppError(503, 'naijomi_down', 'Naijomi did not answer. It may be offline. Try again in a minute.') }
}
/** Naijomi's answer, or its own explanation of what is wrong. */
async function read(r: Response, a?: Actor) {
  const j: any = await r.json().catch(() => null); if (r.ok && j) return j
  if (r.status === 401 && a) { forget(a); throw again() }
  if (!j || r.status >= 500) throw new AppError(502, 'naijomi_error', j?.message ? `Naijomi: ${String(j.message).slice(0, 200)}` : 'Naijomi had a problem with that. Try again.')
  throw new AppError(r.status, 'naijomi_' + String(j.code ?? 'no').replace(/\W/g, '').slice(0, 30), String(j.message ?? 'Naijomi said no to that.').slice(0, 400))
}
const meOf = (b: any): NaijomiMe => ({ handle: String(b.user.handle ?? ''), name: String(b.user.name ?? ''), main: !!b.user.main, posts: !!b.user.posts, twoStep: !!b.user.mfa })
/** Normal members and lower staff roles are refused, even with the right password. */
const adminOnly = (b: any) => { if (!b?.user) throw again(); if (!Array.isArray(b.user.roles) || !b.user.roles.includes('admin') || (b.user.status ?? 'active') !== 'active') throw new AppError(403, 'naijomi_admins', 'That Naijomi account is not an admin account. This profile is for Naijomi admins only.') }
async function boot(a: Actor, row: Row) {
  const b = await read(await ask('/boot', { row }), a)
  try { adminOnly(b) } catch (e) { forget(a); throw e }
  run('UPDATE naijomi_logins SET me=?, checked_at=? WHERE session_id=?', JSON.stringify(meOf(b)), Date.now(), a.sessionId); return b
}
/** Somebody who stops being an admin on Naijomi loses this profile within two minutes, whatever screen they are on. */
async function login(a: Actor) { allowed(a); const row = rowOf(a); if (!row) throw again(); if (row.checked_at < Date.now() - RECHECK) await boot(a, row); return row }
/** Ends the sign-in on both sides. It never holds up signing out of OMIRA DATA. */
export const leaveNaijomi = async (a: Actor) => { const row = rowOf(a); if (!row) return; forget(a); await ask('/auth/logout', { method: 'POST', json: {}, row }).catch(() => undefined) }

export function naijomiRoutes(route: Route) {
  route('GET', '/api/naijomi', {}, async (a): Promise<NaijomiInfo> => {
    allowed(a); const s = settings(), row = rowOf(a), base = { access: true, manage: a.role === 'owner', address: s.address, sample: false, me: null, lists: { skills: [], topics: [], states: [] } }
    if (!s.address || !row) return base
    try { const b = await boot(a, row); return { ...base, sample: b.mode === 'demo', me: meOf(b), lists: { skills: (b.skills ?? []).map((x: any) => ({ id: x.id, name: x.name })), topics: b.topics ?? [], states: b.states ?? [] } } }
    catch (e) { if (e instanceof AppError && e.code === 'naijomi_sign_in') return base; throw e }
  })
  route('GET', '/api/naijomi/settings', { owner: true }, () => ({ ...settings(), people: all("SELECT id,name,role,email,status FROM users WHERE role<>'owner' ORDER BY name COLLATE NOCASE") }))
  route('PUT', '/api/naijomi/settings', { owner: true, about: 'Changed who can use the Naijomi profile', body: z.object({ version: z.number().int().nonnegative(), members: z.array(z.string().min(1).max(100)).max(1000), address: z.string().max(200) }) }, async (_a, q) => {
    const was = settings(), address = cleanAddress(q.body.address), stale = () => new AppError(409, 'stale', 'These settings changed. Reopen them to see the latest version.')
    if (was.version !== q.body.version) throw stale()
    if (address && address !== was.address) { // Nobody should type a password into the wrong place, so the address must really be Naijomi.
      const b: any = await (await ask('/boot', { address })).json().catch(() => null)
      if (!b || !['demo', 'live'].includes(b.mode) || !Array.isArray(b.nav) || !Array.isArray(b.topics)) throw new AppError(422, 'address', 'That address opened, but it is not the Naijomi app. Check the spelling.')
    }
    return tx(() => {
      if (settings().version !== q.body.version) throw stale(); const members = [...new Set(q.body.members)]
      if (members.some((id) => !one("SELECT 1 FROM users WHERE id=? AND role<>'owner'", id))) throw new AppError(422, 'member', 'Choose existing team members.')
      saveSetting(key, { members, address, version: was.version + 1 })
      for (const l of all('SELECT session_id,user_id FROM naijomi_logins')) if (address !== was.address || (was.members.includes(l.user_id) && !members.includes(l.user_id))) run('DELETE FROM naijomi_logins WHERE session_id=?', l.session_id)
      q.note({ target: 'Naijomi', detail: { people: members.length, address } }); return { ok: true }
    })
  })
  route('POST', '/api/naijomi/login', { limit: 20, about: 'Signed in to Naijomi', kind: 'signin', body: z.object({ login: z.string().trim().min(2).max(160), password: z.string().min(1).max(200), code: z.string().trim().max(12).optional() }) }, async (a, q) => {
    q.note({ detail: {} }); allowed(a); limit(`naijomi:${a.userId}`, 10, 15)
    const r = await ask('/auth/login', { method: 'POST', json: { login: q.body.login, password: q.body.password, ...(q.body.code ? { totp: q.body.code } : {}) } })
    if (!r.ok) { const j: any = await r.json().catch(() => ({})); if (j.code === 'totp') return { code: true }; if (j.code === 'wrong') throw new AppError(422, 'naijomi_wrong', 'That Naijomi email, username or password is not right.'); if (j.code === 'totp_wrong') throw new AppError(422, 'naijomi_code', 'That code is not right. Codes change every 30 seconds.'); await read(new Response(JSON.stringify(j), { status: r.status })) }
    const c = r.headers.getSetCookie().map((x) => /^(nj\w*)=([\w-]{20,200})(;|$)/.exec(x)).find(Boolean); if (!c) throw new AppError(502, 'naijomi_error', 'Naijomi did not complete the sign-in. Try again.')
    const row: Row = { session_id: a.sessionId, user_id: a.userId, token: seal(c[2]!), cookie: c[1]!, me: '', checked_at: Date.now(), created_at: Date.now() }, b = await read(await ask('/boot', { row }))
    try { adminOnly(b) } catch (e) { await ask('/auth/logout', { method: 'POST', json: {}, row }).catch(() => undefined); throw e }
    await leaveNaijomi(a); run('INSERT INTO naijomi_logins (session_id,user_id,token,cookie,me,checked_at,created_at) VALUES (?,?,?,?,?,?,?)', row.session_id, row.user_id, row.token, row.cookie, JSON.stringify(meOf(b)), row.checked_at, row.created_at)
    clearLimit(`naijomi:${a.userId}`); q.note({ target: '@' + meOf(b).handle, detail: {} }); return { ok: true }
  })
  route('POST', '/api/naijomi/logout', { about: 'Signed out of Naijomi', kind: 'signin' }, async (a) => { await leaveNaijomi(a); return { ok: true } })

  // ---------- the requests that are passed on ----------
  const pass = (method: 'GET' | 'POST' | 'PUT') => async (a: Actor, q: Q) => {
    const path = q.params['*'] ?? '', rule = ruleFor(method, path); if (!rule) throw new AppError(404, 'naijomi_closed', 'That is done inside Naijomi itself.')
    if (method !== 'GET') q.note({ action: rule[2], target: 'Naijomi', detail: {} })
    const row = await login(a), n = new URLSearchParams(); if (method === 'GET') for (const k of ['days', 'q', 'filter']) if (typeof q.query[k] === 'string') n.set(k, q.query[k]!.slice(0, 600))
    return read(await ask('/staff/' + path + (n.size ? '?' + n : ''), { method, row, ...(method === 'GET' ? {} : { json: q.body && typeof q.body === 'object' ? q.body : {} }) }), a)
  }
  route('GET', '/api/naijomi/do/*', {}, pass('GET'))
  route('POST', '/api/naijomi/do/*', { limit: 120, about: 'Changed something on Naijomi' }, pass('POST'))
  route('PUT', '/api/naijomi/do/*', { limit: 120, about: 'Changed something on Naijomi' }, pass('PUT'))
  route('POST', '/api/naijomi/upload', { limit: 30, about: 'Naijomi: added a file' }, async (a, q) => {
    const row = await login(a), f = (await q.files()).files[0]; if (!f) throw new AppError(422, 'file', 'Choose a file first.'); if (f.data.length > 25 * 1048576) throw new AppError(413, 'too_big', 'Naijomi takes files up to 25 MB.')
    const form = new FormData(); form.append('file', new Blob([new Uint8Array(f.data)], { type: f.type }), f.name); return read(await ask('/files', { method: 'POST', row, body: form }), a)
  })
  route('GET', '/api/naijomi/files/:id', {}, async (a, q) => {
    const row = await login(a); if (!/^\w{4,40}$/.test(q.params.id!)) throw new AppError(404, 'file', 'That file is not available.')
    const range = q.req.headers.range, r = await ask('/files/' + q.params.id, { row, headers: { accept: '*/*', ...(range && /^bytes=\d+-\d*$/.test(range) ? { range } : {}) } }); if (!r.ok) await read(r, a)
    const type = r.headers.get('content-type') ?? '', open = /^(image\/(png|jpeg|webp)|audio\/[\w.+-]+|video\/(mp4|webm)|application\/pdf)$/.test(type), h: Record<string, string> = {}
    for (const k of ['content-range', 'accept-ranges']) if (r.headers.get(k)) h[k] = r.headers.get(k)!
    return sendFile(q.reply, Buffer.from(await r.arrayBuffer()), open ? type : 'application/octet-stream', { status: r.status, headers: h, ...(open ? {} : { download: 'naijomi-file' }) })
  })
}
