// Accounts, sessions, two-step sign-in and who may do what.
import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { AppError, config, denied, seal, unseal } from './config.ts'
import { all, insert, json, now, one, run, update, uuid, setting } from './db.ts'
import { partAt } from '../shared/access.ts'
import { GRANTS, MODULES, type Level, type ModuleKey, type Role } from '../shared/schema.ts'

const derive = promisify(scrypt) as (p: string, s: Buffer, n: number, o: object) => Promise<Buffer>, COST = { N: 32768, r: 8, p: 1, maxmem: 80 * 1024 * 1024 }
export async function hashPassword(p: string) { const salt = randomBytes(16), h = await derive(p.normalize('NFKC'), salt, 32, COST); return `s1$${salt.toString('base64url')}$${h.toString('base64url')}` }
export async function checkPassword(p: string, stored: string) { const [v, s, h] = stored.split('$'); if (v !== 's1') return false; const want = Buffer.from(h!, 'base64url'), got = await derive(p.normalize('NFKC'), Buffer.from(s!, 'base64url'), 32, COST); return timingSafeEqual(want, got) }
export { passwordProblem } from '../shared/password.ts'
export const sha = (s: string | Uint8Array) => createHash('sha256').update(s).digest('hex')
export const randomToken = () => randomBytes(32).toString('base64url')

export type Actor = { userId: string; role: Role; name: string; email: string; grants: Record<ModuleKey, Level>; brainOff: ModuleKey[]; staffId: string | null; sessionId: string; csrf: string; ip: string; timezone: string }
const NOTHING = Object.fromEntries(Object.keys(MODULES).map((k) => [k, 0])) as Record<ModuleKey, Level>
/** What somebody may open. Whoever is on the team can always see the payments made to them, and only those, whatever was chosen for them. */
export function grantsFor(u: { role: Role; grants?: string | null; id?: string }): Record<ModuleKey, Level> { if (u.role === 'owner') return GRANTS.owner; const g = { ...startsWith(u), ...(u.id&&u.id===setting('executive_admin_id',null)?{closing:3,calendar:3}:{}), ...json<any>(u.grants, {}) }; g.watch = 0; if (u.role !== 'admin') g.team = 0; if (g.tasks > 1) g.tasks = 4; /* none, their own, or everybody's */ delete g['view:tasks']; if (!g.staff_payments && u.id && staffOf(u.id)) g.staff_payments = 1; return g }
/** A new account opens nothing until an admin turns it on, except the company calendar, which everybody has. Somebody on the Nigerian team has the team clock-in from the first day. Only an Admin, whom the main admin chooses by name, starts with everything. */
export const startsWith = (u: { role: Role; id?: string }): Record<ModuleKey, Level> => (u.role === 'admin' ? { ...GRANTS.admin } : ({ ...NOTHING, calendar: 2, tasks: 1, teamclock: u.id && staffOf(u.id) ? 1 : 0 } as Record<ModuleKey, Level>))
export const staffOf = (userId: string) => one('SELECT id FROM staff WHERE user_id=? AND deleted_at IS NULL', userId)?.id ?? null
export function asActor(u: any, ip = ''): Actor { return { userId: u.id, role: u.role, name: u.name, email: u.email, grants: grantsFor(u), brainOff: json(u.brain_off, []), staffId: staffOf(u.id), sessionId: '', csrf: '', ip, timezone: u.timezone ?? '' } }
export const level = (a: Actor, m: ModuleKey): Level => {
  // Read-only team access opens the public directory. Every private staff query
  // (including maps, reports, exports and search) remains scoped to self.
  const grant = a.grants[m] ?? 0
  return m === 'staff' && grant === 2 && !isAdmin(a) ? 1 : grant
}
/** Their own records, to look at but not change. */
export const viewOnly = (a: Actor, m: string) => (a.grants as any)[`view:${m}`] === 1 && a.grants[m as ModuleKey] === 1
/** One thing inside a page: 1 hidden, 2 the smaller choice, 3 everything. See PARTS in shared/access.ts. */
export const part = (a: Actor, key: string) => (a.role === 'owner' ? 3 : partAt(a.grants, key, isAdmin(a)))
/** The same, only when somebody chose it for this person: 0 when it just follows its page. */
export const partChosen = (a: Actor, key: string): number => (a.role === 'owner' ? 0 : (a.grants as Record<string, number>)[`part:${key}`] ?? 0)
export function need(a: Actor, m: ModuleKey, l: Level) { if (level(a, m) < l) throw denied(`Your account cannot do that in ${MODULES[m]}. Ask an admin.`) }
export const isAdmin = (a: Actor) => a.role === 'owner' || a.role === 'admin'

export function openSession(userId: string, ip = '', agent = '') { const token = randomToken(), csrf = randomToken(); insert('sessions', { id: sha(token), user_id: userId, csrf, created_at: now(), expires_at: new Date(Date.now() + config.sessionDays * 864e5).toISOString(), last_seen: now(), ip, agent: agent.slice(0, 300) }); return { token, csrf } }
export function actorFor(token: string | undefined, ip: string): Actor | null {
  if (!token) return null; const id = sha(token), s = one('SELECT s.id sid, s.csrf, s.expires_at, s.last_seen, u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=?', id)
  if (!s || s.expires_at < now() || s.status !== 'active') return null; if (Date.parse(s.last_seen) < Date.now() - 300_000) update('sessions', id, { last_seen: now(), ip }); return { ...asActor(s, ip), sessionId: id, csrf: s.csrf }
}
export const closeSession = (id: string) => run('DELETE FROM sessions WHERE id=?', id)
export const closeAll = (userId: string, except = '') => run('DELETE FROM sessions WHERE user_id=? AND id<>?', userId, except)

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', b32 = (b: Buffer) => { let bits = '', o = ''; for (const x of b) bits += x.toString(2).padStart(8, '0'); for (let i = 0; i < bits.length; i += 5) o += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]; return o }, unb32 = (s: string) => { let bits = ''; for (const c of s) bits += B32.indexOf(c).toString(2).padStart(5, '0'); return Buffer.from((bits.match(/.{8}/g) ?? []).map((x) => parseInt(x, 2))) }
export const newMfa = () => b32(randomBytes(20))
export const mfaUri = (secret: string, email: string) => `otpauth://totp/${encodeURIComponent('OMIRA DATA:' + email)}?secret=${secret}&issuer=${encodeURIComponent('OMIRA DATA')}&digits=6&period=30`
export function totp(secret: string, at = Date.now()) { const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(at / 30_000))); const h = createHmac('sha1', unb32(secret)).update(c).digest(), o = h[19]! & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0') }
export const checkTotp = (secret: string, code: string) => [-1, 0, 1].some((i) => totp(secret, Date.now() + i * 30_000) === code.replace(/\s/g, ''))
export function secondStep(u: any, code: string) { if (checkTotp(unseal(u.mfa_secret), code)) return true; const l = json<string[]>(u.recovery, []), h = sha(code.trim().toLowerCase()); if (!l.includes(h)) return false; update('users', u.id, { recovery: l.filter((x) => x !== h) }); return true }
export function turnOnMfa(id: string, secret: string) { const c = Array.from({ length: 8 }, () => randomBytes(5).toString('hex')); update('users', id, { mfa_secret: seal(secret), mfa_on: 1, recovery: c.map((x) => sha(x)) }); return c }

export const normalEmail = (e: string) => e.trim().toLowerCase()
export const hasOwner = () => !!one("SELECT 1 x FROM users WHERE role='owner'")
export function createUser(u: { email: string; name: string; hash: string; role: Role; username?: string | null; phone?: string | null; staffId?: string | null }) {
  const email = normalEmail(u.email); if (one('SELECT 1 x FROM users WHERE email=?', email)) throw new AppError(409, 'email_used', 'An account with that email address already exists.'); if (u.username && one('SELECT 1 x FROM users WHERE username=?', u.username)) throw new AppError(409, 'username_used', 'That username is taken. Try another.')
  const id = uuid(); insert('users', { id, email, username: u.username || null, name: u.name.trim().slice(0, 120), password_hash: u.hash, role: u.role, phone: u.phone, created_at: now() })
  const s = u.staffId ?? one('SELECT id FROM staff WHERE LOWER(email)=? AND user_id IS NULL AND deleted_at IS NULL', email)?.id; if (s) update('staff', s, { user_id: id, updated_at: now() }); return id
}
export function makeToken(kind: 'invite' | 'reset', d: { email?: string; name?: string; role?: string; userId?: string; staffId?: string; by: string; hours: number }) { const t = randomToken(); insert('tokens', { id: uuid(), kind, token_hash: sha(t), email: d.email ? normalEmail(d.email) : null, name: d.name, role: d.role, user_id: d.userId, staff_id: d.staffId, created_by: d.by, created_at: now(), expires_at: new Date(Date.now() + d.hours * 36e5).toISOString() }); return t }
export function readToken(kind: string, t: string) { const r = one('SELECT * FROM tokens WHERE kind=? AND token_hash=?', kind, sha(t)); if (!r || r.used_at || r.expires_at < now()) throw new AppError(410, 'link_expired', 'This link has expired or has already been used. Ask for a new one.'); return r }
export const useToken = (id: string) => { if (!run('UPDATE tokens SET used_at=? WHERE id=? AND used_at IS NULL', now(), id)) throw new AppError(410, 'link_expired', 'This link has already been used.') }
/** Everyone active who may use a section, for choosing who to tell. */
export const peopleWith = (m: ModuleKey, l: Level) => all('SELECT * FROM users WHERE status=?', 'active').filter((u) => (grantsFor(u)[m] ?? 0) >= l).map((u) => u.id as string)