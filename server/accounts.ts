// Signing in, the main admin account, requests for an account, invitations, and each person's access.
import { personal } from '../shared/personal.ts'
import QRCode from 'qrcode'
import { executiveId, joining, leadershipRoutes } from './leadership.ts'
import { workspaceRoutes, profileInfo } from './workspaces.ts'
import { leaveNaijomi } from './naijomi.ts'
import { z } from 'zod'
import { AppError, config, denied, log, notFound, same } from './config.ts'
import { all, count, insert, json, now, one, run, saveSetting, setting, tx, update, uuid } from './db.ts'
import { part, asActor, checkPassword, checkTotp, closeAll, closeSession, createUser, grantsFor, hashPassword, hasOwner, isAdmin, makeToken, mfaUri, newMfa, normalEmail, openSession, passwordProblem, readToken, sha, secondStep, turnOnMfa, useToken, type Actor } from './auth.ts'
import { PART_KEYS } from '../shared/access.ts'
import { NEWS } from '../shared/whatsnew.ts'
import { level } from './auth.ts'
import { clearLimit, COOKIE, cookieOpts, limit, type Q, type Route } from './http.ts'
import { admins, notify, pushDiag, pushKey, subscribe, testPush } from './notify.ts'
import { freshTasks } from './tasks.ts'
import { store } from './files.ts'
import { paper } from './paper.ts'
import { device, nameVisitor } from './watch.ts'
import { homeProblem, nearTown, placeOf, townsIn } from './geo.ts'
import { anyQuote } from './quotes.ts'
import { rate } from './rules.ts'
import { daysSay, hoursProblem, hoursSay } from '../shared/hours.ts'
import { ENGLISH, GENDERS, kindFor, POWER, SKILLS, STAFF_KINDS, VA_FIELDS, VA_KIND, isSetterJob } from '../shared/schema.ts'
import { ageOf, canField } from './crud.ts'
import { sees, tierOf } from './levels.ts'
import { DateTime } from './time.ts'
import { today } from './time.ts'
import { save } from './crud.ts'
import { forgetMailbox } from './senders.ts'
import { BADGES, byKey, DEPARTMENTS, GRANTS, RELATIONS, MODULES, ROLES, TIMEZONES, type Role } from '../shared/schema.ts'

const Email = z.string().trim().max(200).regex(/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/, 'Enter a complete email address.'), Name = z.string().trim().min(2, 'Enter a full name.').max(120), Pass = z.string().max(400), RoleIn = z.enum(Object.keys(ROLES).filter((r) => r !== 'owner') as [Role, ...Role[]]), User = z.string().trim().regex(/^[\w.-]{3,30}$/, 'A username needs 3 to 30 letters or numbers.').optional().or(z.literal(''))
const strong = (p: string, e = '') => { const m = passwordProblem(p, e); if (m) throw new AppError(422, 'weak_password', m) }
export const baseUrl = (q: Q) => config.publicUrl || `${q.req.protocol}://${q.req.headers.host}`
// Tell the owner and admins when someone signs in from a device we have not seen for that person before, so an unexpected sign-in is noticed quickly.
function newLoginAlert(userId: string, ip: string, agent: string, prior: { agent: string }[]) {
  if (!prior.length) return // their very first sign-in — nothing to compare against
  const sig = device(agent).text; if (prior.some((p) => device(p.agent ?? '').text === sig)) return // a device this person has used before
  const u = one('SELECT name FROM users WHERE id=?', userId); if (!u) return; const place = placeOf(ip).text
  notify(admins(), { title: 'New sign-in from a new device', body: `${u.name} signed in on ${sig}${place ? ` from ${place}` : ''}. If this was not expected, review it.`, link: '/admin/watch', kind: 'system', except: userId, once: `newdev:${userId}:${sig}` })
}
const begin = (q: Q, userId: string) => { const prior = all('SELECT agent FROM sessions WHERE user_id=?', userId) as { agent: string }[]; const s = openSession(userId, q.req.ip, q.agent); q.reply.setCookie(COOKIE, s.token, cookieOpts()); update('users', userId, { last_login_at: now() }); nameVisitor(q.visitorId, { userId }); newLoginAlert(userId, q.req.ip, q.agent, prior); return { ok: true, csrf: s.csrf } }
let decoy = ''
const who = (id: string) => { const u = one('SELECT * FROM users WHERE id=?', id); if (!u) throw notFound('That person'); return u }
export const tidyGrants = (role: Role, g: Record<string, number> | null | undefined) => (g ? JSON.stringify(Object.fromEntries(Object.entries(g).filter(([k, v]) => (k.startsWith('part:') ? PART_KEYS.has(k.slice(5)) && v >= 1 && v <= 3 : k.startsWith('view:') ? k.slice(5) in MODULES && v === 1 && g[k.slice(5)] === 1 : k in MODULES) && k !== 'watch' && (k !== 'team' || role === 'admin') && k !== 'view:tasks' && (role === 'admin' ? v !== GRANTS.admin[k as keyof typeof MODULES] : v > 0 || ['teamclock','calendar','tasks'].includes(k))).map(([k, v]) => [k, k === 'tasks' && v > 1 ? 4 : v]))) : null)
/** Everybody who joins gets a staff record, so they appear in staff, hours, schedule, reports, check-ins and statistics straight away. */
function addToStaff(userId: string, by: string, s: { birthday?: string | null; whatsapp?: string | null; telegram?: string | null; emergency2_name?: string | null; emergency2_phone?: string | null; emergency2_relation?: string | null; address?: string | null; state?: string | null; lat?: any; lon?: any; badge?: string | null; kind?: string; photo?: string | null; gender?: string | null; work_days?: string | null; work_start?: string | null; work_end?: string | null; work_zone?: string | null; job_title?: string | null; department?: string | null; city?: string | null; emergency_name?: string | null; emergency_phone?: string | null; emergency_relation?: string | null }) {
  const u = who(userId), old = one('SELECT * FROM staff WHERE user_id=? AND deleted_at IS NULL', userId), set: any = { gender: s.gender, work_days: s.work_days, work_start: s.work_start, work_end: s.work_end, work_zone: s.work_start ? s.work_zone : null, photo: s.photo ?? u.avatar, badge: s.badge || (u.role === 'hr' ? 'HR' : null), kind: s.kind, job_title: s.job_title, department: s.department, city: s.city, emergency_name: s.emergency_name, emergency_phone: s.emergency_phone, emergency_relation: s.emergency_relation, phone: u.phone, whatsapp: s.whatsapp || u.phone, telegram: s.telegram, birthday: s.birthday, emergency2_name: s.emergency2_name, emergency2_phone: s.emergency2_phone, emergency2_relation: s.emergency2_relation, email: u.email, address: s.address, state: s.state, ...(s.lat !== null && s.lat !== undefined && s.lon !== null && s.lon !== undefined ? { lat: Number(s.lat), lon: Number(s.lon), pinned: 1 } : {}) }
  if (old) { const add = Object.fromEntries(Object.entries(set).filter(([k, v]) => v && (!old[k] || (k === 'work_zone' && !old.work_start)) && !(HOURS.includes(k) && old.work_start) && !(['lat', 'lon', 'pinned'].includes(k) && old.pinned))); update('staff', old.id, { ...add, updated_at: now() } as any); return old.id as string }
  const id = uuid(), kind = s.kind && STAFF_KINDS.includes(s.kind) ? s.kind : u.role === 'va' ? 'Virtual assistant' : 'Omira Staff', va = kind === 'Virtual assistant'; insert('staff', { id, name: u.name, ...set, kind, tier: 'Agent', job_title: s.job_title || ROLES[u.role as Role], status: va ? 'Available' : 'Working', country: 'Nigeria', pay_period: 'Monthly', start_date: today(), user_id: userId, created_at: now(), updated_at: now(), created_by: by }); return id
}
/** What a new person may fill in about themselves. Pay, status and notes stay with the admins. */
const HOURS = ['work_days', 'work_start', 'work_end', 'work_zone'], ABOUT_ME = [...HOURS, 'whatsapp', 'telegram', 'emergency2_name', 'emergency2_phone', 'emergency2_relation', 'gender', 'birthday', 'address', 'city', 'state', 'bank_name', 'account_name', 'account_number', 'skills', 'english', 'internet', 'power', 'computer', 'emergency_name', 'emergency_phone', 'emergency_relation']
// Delegates may never attach a new login to an existing private record by email.
function checkNewStaff(email: string) {
  if (one('SELECT id FROM staff WHERE lower(email)=? AND deleted_at IS NULL', normalEmail(email)))
    throw denied('An admin needs to review this existing staff record.')
}
const digits = (v: any) => String(v ?? '').replace(/\D/g, '').slice(-10)
/** Somebody to call in an emergency: a name, who they are and a number that is not the person's own. */
function emergencyProblem(s: any, own?: any) { if (String(s.emergency_name ?? '').trim().length < 2) return 'Write the name of your emergency contact.'; if (digits(s.emergency_phone).length < 7) return 'Write the phone number of your emergency contact.'; if (own && digits(own) === digits(s.emergency_phone)) return 'Your emergency contact needs a different number from yours.'; return RELATIONS.includes(s.emergency_relation) ? null : 'Choose who your emergency contact is to you.' }
/** Phone, birthday, WhatsApp and Telegram are needed from everybody on the team. */
function aboutProblem(x: any): string | null {
  const b = String(x.birthday ?? ''), age = /^\d{4}-\d\d-\d\d$/.test(b) ? ageOf(b) : -1
  if (digits(x.phone).length < 7) return 'Type your phone number.'; if (age < 15 || age > 80) return 'Choose your birthday.'; if (digits(x.whatsapp || x.phone).length < 7) return 'Type your WhatsApp number.'; if (String(x.telegram ?? '').trim().length < 3) return 'Type your Telegram username or number.'; return kin2Problem(x)
}
/** A second emergency contact is a choice, but if any of it is filled in, all of it is needed. */
function kin2Problem(x: any): string | null {
  if (![x.emergency2_name, x.emergency2_phone, x.emergency2_relation].some((v) => String(v ?? '').trim())) return null
  if (String(x.emergency2_name ?? '').trim().length < 2) return 'Write the name of your second emergency contact, or leave all of it empty.'; if (digits(x.emergency2_phone).length < 7) return 'Write the phone number of your second emergency contact.'; if (digits(x.emergency2_phone) === digits(x.phone)) return 'Your second emergency contact needs a different number from yours.'; return RELATIONS.includes(x.emergency2_relation) ? null : 'Choose who your second emergency contact is to you.'
}
/** Hours of their own, or the hours of the client they work for. */
const hasHours = (s: any) => !hoursProblem({ ...s, work_zone: s.work_zone || 'Africa/Lagos' }) || !!one("SELECT 1 x FROM placements WHERE staff_id=? AND status IN ('Active','Trial') AND deleted_at IS NULL AND COALESCE(shift_start,'')<>'' LIMIT 1", s.id)
const genderProblem = (x: any) => (GENDERS.includes(x.gender) ? null : 'Choose your gender.')
/** An assistant's work details. Only assistants are asked. */
function workProblem(x: any): string | null {
  const skills = Array.isArray(x.skills) ? x.skills : json<any[]>(x.skills, []), t = (k: string) => String(x[k] ?? '').trim()
  if (!skills.length || skills.some((s: any) => !SKILLS.includes(s))) return 'Choose what you can do.'; if (!ENGLISH.includes(t('english'))) return 'Choose how good your English is.'; if (t('computer').length < 2) return 'Write which computer you use.'; if (t('internet').length < 2) return 'Write which internet you use.'; return POWER.includes(t('power')) ? null : 'Choose your backup power.'
}
/** A picture that arrives inside a sign-up form. It is checked by what it holds, not by what it is called. */
function facePhoto(v: unknown): { name: string; data: Buffer } {
  const m = /^data:image\/(?:jpeg|png|webp);base64,/.exec(String(v ?? '').slice(0, 40)), bad = (t: string) => new AppError(422, 'photo', t); if (!m) throw bad('Add a clear picture that shows your face.')
  const data = Buffer.from(String(v).slice(m[0].length), 'base64'), head = data.subarray(0, 12).toString('latin1'), ext = head.startsWith('\xff\xd8\xff') ? 'jpg' : head.startsWith('\x89PNG') ? 'png' : head.startsWith('RIFF') && head.endsWith('WEBP') ? 'webp' : ''
  if (!ext) throw bad('That picture could not be read. Choose a JPG, PNG or WebP picture of your face.'); if (data.length > 6e6) throw bad('Choose a picture under 6 MB.'); return { name: `face.${ext}`, data }
}
/** What is still missing about somebody on the team. They are asked for it before they can go on. Everybody has a picture of their face, people in Nigeria have a full record, and assistants say what they work with. */
const leftToDo = (u: any) => {
  if (u.role === 'owner' || u.role === 'admin') return []; const s = one('SELECT * FROM staff WHERE user_id=? AND deleted_at IS NULL', u.id), pic = !(s?.photo || (u.avatar !== undefined ? u.avatar : one('SELECT avatar FROM users WHERE id=?', u.id)?.avatar)); if (s?.status === 'Former') return []
  if (!s || (s.country && !/nigeria/i.test(s.country))) return pic ? ['photo'] : []
  return [pic ? 'photo' : '', !s.emergency_name || !s.emergency_phone || !s.emergency_relation ? 'emergency' : '', !s.address || !s.pinned || !s.lat || !s.city || !s.state ? 'address' : '', !s.birthday || !s.telegram || !s.gender || !(s.whatsapp || s.phone) ? 'about' : '', !hasHours(s) ? 'hours' : '', s.kind === VA_KIND && workProblem(s) ? 'work' : ''].filter(Boolean)
}
const ownStaff = (a: Actor, id: string) => { const row = one('SELECT * FROM staff WHERE id=? AND deleted_at IS NULL', id); if (!row || (level(a, 'staff') < 2 && a.staffId !== id)) throw notFound('That staff member'); if (level(a, 'staff') < 3 && a.staffId !== id) throw denied(); return row }
const PICTURE = /\.(png|jpe?g|webp)$/i, PAPER = /\.(pdf|docx?|png|jpe?g|webp|heic)$/i
export const guard = (a: Actor, u: any) => {
  if (a.role !== 'owner' && a.userId !== u.id) {
    const executive = executiveId()
    if (u.id === executive) throw denied('Only the main admin can change the executive admin account.')
    if (a.userId === executive && (u.role === 'executive' || one("SELECT 1 FROM staff WHERE user_id=? AND tier='Executive' AND deleted_at IS NULL", u.id)))
      throw denied('Only the main admin can change another executive.')
  }
  if (u.role === 'owner' && a.role !== 'owner') throw denied('Only the main admin can change that account.'); if (u.role === 'admin' && a.role !== 'owner' && u.id !== a.userId) throw denied('Only the main admin can change another admin.') }
export const publicUser = (u: any) => ({ id: u.id, name: u.name, email: u.email, username: u.username, role: u.role, status: u.status, phone: u.phone, avatar: u.avatar, mfa: !!u.mfa_on, created_at: u.created_at, last_login_at: u.last_login_at, zoom_email: u.zoom_email, grants: grantsFor(u), brainOff: json(u.brain_off, []), docs: json(u.docs, null), badge: one('SELECT badge FROM staff WHERE user_id=? AND deleted_at IS NULL', u.id)?.badge ?? (u.role === 'hr' ? 'HR' : null), staff: one('SELECT id, name FROM staff WHERE user_id=? AND deleted_at IS NULL', u.id) ?? null })

const jobTitles = () => { const m = new Map<string, string>(); for (const t of [...setting<string[]>('job_titles', []), ...all("SELECT DISTINCT job_title t FROM staff WHERE deleted_at IS NULL AND job_title IS NOT NULL AND TRIM(job_title)<>''").map((x) => String(x.t).trim())]) if (!m.has(t.toLowerCase())) m.set(t.toLowerCase(), t); return [...m.values()].sort((a, b) => a.localeCompare(b)) }
export function accountRoutes(route: Route) {
  { const R = rate().rate; if (R) run('UPDATE staff SET pay_ngn=ROUND(pay_usd*?) WHERE pay_ngn IS NULL AND pay_usd>0', R) } // salaries saved in dollars before naira became the salary
  route('GET', '/api/login-quote', { open: true }, () => anyQuote())
  workspaceRoutes(route)
  leadershipRoutes(route)
  route('GET', '/api/session', { open: true }, (a) => {
    const site = { company: setting('company', 'Omira Staffing'), setup: !hasOwner(), needsCode: config.hosted, requests: setting('allow_requests', true) }; if (!a) return { user: null, site }
    const u = who(a.userId), access = joining(a.userId, a.role), prefs = json<any>(u.prefs, {})
    if (prefs.personal) prefs.personal = personal(prefs.personal, a.role === 'owner' || a.userId === executiveId())
    const personalDates = a.staffId && (prefs.personal?.birthday || prefs.personal?.anniversary)
      ? one('SELECT substr(birthday,6,5) birthday, start_date FROM staff WHERE id=? AND user_id=? AND deleted_at IS NULL', a.staffId, a.userId) : undefined
    return { site, joining: access, executiveId: executiveId(), workspace: profileInfo(a), csrf: a.csrf, pushKey: pushKey(), user: { ...publicUser(u), staffId: a.staffId, timezone: u.timezone, prefs, personalDates, todo: leftToDo(u) }, unread: count('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read_at IS NULL', a.userId), tasks: freshTasks(a), requests: access.approve ? count("SELECT COUNT(*) n FROM account_requests WHERE status='pending'") : 0, chat: count('SELECT COUNT(*) n FROM chat_messages m JOIN chat_members b ON b.room_id=m.room_id AND b.user_id=? WHERE m.at>COALESCE(b.read_at,\'\') AND m.user_id<>? AND m.deleted_at IS NULL', a.userId, a.userId) }
  })
  route('POST', '/api/setup', { open: true, limit: 10, about: 'Created the main admin account', kind: 'signin', body: z.object({ name: Name, email: Email, password: Pass, code: z.string().max(200).optional() }) }, async (_a, q) => {
    if (hasOwner()) throw new AppError(409, 'done', 'The main admin account already exists. Sign in instead.'); if (config.hosted && (!config.setupCode || !same(q.body.code ?? '', config.setupCode))) throw new AppError(403, 'setup_code', 'That setup code is not correct.')
    strong(q.body.password, q.body.email); const hash = await hashPassword(q.body.password), id = tx(() => { if (hasOwner()) throw new AppError(409, 'done', 'The main admin account already exists.'); return createUser({ ...q.body, hash, role: 'owner' }) }); return begin(q, id)
  })
  route('POST', '/api/login', { open: true, limit: 30, quiet: false, about: 'Signed in', kind: 'signin', body: z.object({ email: z.string().trim().min(1).max(200), password: Pass, code: z.string().max(40).optional() }) }, async (_a, q) => {
    const id = normalEmail(q.body.email), k = `login:${id}`, kip = `login-ip:${q.req.ip}`; limit(k, 8, 15); limit(kip, 40, 15); const u = one('SELECT * FROM users WHERE email=? OR username=?', id, id); decoy ||= await hashPassword('not-a-real-password'); const ok = await checkPassword(q.body.password, u?.password_hash ?? decoy)
    const bad = (m = 'That email or password is not correct.', code = 'wrong') => { q.note({ action: 'Could not sign in', target: u?.name ?? id, detail: { email: id, reason: m } }); return new AppError(401, code, m) }; if (!u) { const r = one("SELECT name, password_hash FROM account_requests WHERE (email=? OR username=? COLLATE NOCASE) AND status='pending'", id, id); if (r?.password_hash && (await checkPassword(q.body.password, r.password_hash))) { q.note({ target: r.name }); throw bad('Your request is waiting for an admin to accept it. You can sign in as soon as they do.', 'waiting') } } if (!u || !ok) throw bad(); if (u.status !== 'active') throw bad('This account is turned off. Ask an admin.', 'off')
    if (u.mfa_on) { if (!q.body.code) throw new AppError(401, 'mfa', 'Enter the 6-digit code from your authenticator app.'); if (!secondStep(u, q.body.code)) throw bad('That code is not correct.', 'mfa') }
    clearLimit(k); const r = begin(q, u.id); q.note({ target: u.name, detail: { email: u.email, place: placeOf(q.req.ip).text } }); run("UPDATE watch_events SET user_id=user_id WHERE id=0"); return { ...r, userId: u.id }
  })
  route('POST', '/api/logout', { about: 'Signed out', kind: 'signin' }, (a, q) => { void leaveNaijomi(a); closeSession(a.sessionId); q.reply.clearCookie(COOKIE, { path: '/' }) })

  // Requests for an account
  route('POST', '/api/request-account', { open: true, limit: 8, about: 'Asked for an account', kind: 'public', body: z.object({ gender: z.string().max(40).optional(), work_days: z.array(z.string().max(3)).max(7).optional(), work_start: z.string().max(5).optional(), work_end: z.string().max(5).optional(), work_zone: z.string().max(40).optional(), name: Name, email: Email, username: z.string().trim().regex(/^[\w.-]{3,30}$/, 'A username needs 3 to 30 letters or numbers, with no spaces.'), phone: z.string().trim().max(40).optional(), job_title: z.string().trim().max(80).optional(), city: z.string().trim().max(80).optional(), state: z.string().trim().max(80).optional(), address: z.string().trim().max(300).optional(), pin: z.object({ lat: z.number().nullable(), lon: z.number().nullable() }).nullish(), emergency_name: z.string().trim().max(120).optional(), emergency_phone: z.string().trim().max(40).optional(), emergency_relation: z.string().max(40).optional(), birthday: z.string().max(10).optional(), whatsapp: z.string().trim().max(40).optional(), telegram: z.string().trim().max(80).optional(), emergency2_name: z.string().trim().max(120).optional(), emergency2_phone: z.string().trim().max(40).optional(), emergency2_relation: z.string().max(40).optional(), note: z.string().trim().max(1000).optional(), password: Pass, photo: z.string().max(8_500_000).optional(), website: z.string().max(0).optional() }) }, async (_a, q) => {
    if (!setting('allow_requests', true)) throw new AppError(403, 'closed', 'Account requests are closed right now.'); { const about = aboutProblem(q.body), home = homeProblem({ address: q.body.address, city: q.body.city, state: q.body.state, lat: q.body.pin?.lat, lon: q.body.pin?.lon }), kin = emergencyProblem(q.body, q.body.phone); const job = !q.body.job_title ? 'Choose your job at Omira.' : hoursProblem(q.body), sex = genderProblem(q.body); const p = about && !/emergency/i.test(about) ? ['about', about] : sex ? ['about', sex] : job ? ['work', job] : home ? ['home', home] : kin ? ['emergency', kin] : about ? ['emergency', about] : null; if (p) throw new AppError(422, p[0]!, p[1]!) } limit(`req:${q.req.ip}`, 5, 60); strong(q.body.password, q.body.email); const pic = facePhoto(q.body.photo), email = normalEmail(q.body.email); if (one('SELECT 1 x FROM users WHERE username=? AND email<>?', q.body.username, email) || one("SELECT 1 x FROM account_requests WHERE username=? COLLATE NOCASE AND email<>? AND status='pending'", q.body.username, email)) throw new AppError(409, 'username_used', 'That username is taken. Try another.')
    if (!one('SELECT 1 x FROM users WHERE email=?', email) && !one("SELECT 1 x FROM account_requests WHERE email=? AND status='pending'", email)) { const id = uuid(); insert('account_requests', { id, gender: q.body.gender, work_days: q.body.work_days, work_start: q.body.work_start, work_end: q.body.work_end, work_zone: q.body.work_zone, photo: store(pic, { resource: 'avatar', recordId: id }).id, name: q.body.name, email, username: q.body.username, phone: q.body.phone, job_title: q.body.job_title, city: q.body.city, state: q.body.state, address: q.body.address, lat: q.body.pin?.lat, lon: q.body.pin?.lon, birthday: q.body.birthday, whatsapp: q.body.whatsapp || q.body.phone, telegram: q.body.telegram, emergency2_name: q.body.emergency2_name || null, emergency2_phone: q.body.emergency2_phone || null, emergency2_relation: q.body.emergency2_relation || null, emergency_name: q.body.emergency_name, emergency_phone: q.body.emergency_phone, emergency_relation: q.body.emergency_relation, note: q.body.note, password_hash: await hashPassword(q.body.password), ip: q.req.ip, device: device(q.agent).text, visitor_id: q.visitorId, created_at: now() }); nameVisitor(q.visitorId, { name: q.body.name, email }); notify(all("SELECT id, role FROM users WHERE status='active'").filter(u => joining(u.id,u.role).approve).map(u => u.id), { title: 'Someone asked for an account', body: `${q.body.name} (${email})`, link: '/team/join', kind: 'system' }) }
    return { ok: true } // The same answer either way, so nobody can test which addresses have accounts.
  })
  route('GET','/api/onboarding',{},a=>{
    const access=joining(a.userId,a.role)
    if(!access.invite && !access.approve) throw denied()
    const admin=isAdmin(a)
    const pending=access.approve?all(`SELECT r.id,r.name,EXISTS(SELECT 1 FROM staff WHERE lower(email)=lower(r.email) AND deleted_at IS NULL) possible
      FROM account_requests r WHERE r.status='pending'`).map(r=>({...r,kind:'Request'})):[]
    const invites=access.invite?all(`SELECT id,name,expires_at FROM tokens WHERE kind='invite' AND used_at IS NULL
      ${admin?(a.role==='owner'?'':"AND role<>'admin'"):"AND created_by=? AND kind_of IS NOT NULL AND role IN ('member','setter','va')"}
      ORDER BY created_at DESC`,...(admin?[]:[a.userId])).map(r=>({id:r.id,name:r.name||'Invitation',kind:'Invited',expired:r.expires_at<now()})):[]
    const users=all(`SELECT u.id,u.name,u.role,u.grants,s.id staff,
      EXISTS(SELECT 1 FROM clock WHERE staff_id=s.id AND started_at IS NOT NULL) clocked,
      (SELECT created_by FROM tokens WHERE user_id=u.id AND kind='invite' AND used_at IS NOT NULL LIMIT 1) issuer
      FROM users u LEFT JOIN staff s ON s.user_id=u.id AND s.deleted_at IS NULL
      WHERE u.status='active' AND u.role NOT IN ('admin','owner') AND COALESCE(s.status,'')<>'Former' ORDER BY u.created_at DESC`)
      .filter(u=>admin || (['member','va','setter'].includes(u.role) && (access.approve || u.issuer===a.userId)))
      .map(u=>({id:u.id,name:u.name,kind:'Accepted',invited:!!u.issuer,linked:!!u.staff,
        assigned:Object.entries(grantsFor(u)).some(([k,v])=>!['teamclock','calendar','tasks'].includes(k) && !(k==='staff_payments' && v===1) && !k.startsWith('view:') && v>0),
        complete:!!u.staff && !leftToDo(u).length,clocked:!!u.clocked}))
    return {rows:[...pending,...invites,...users]}
  })
  route('POST','/api/onboarding/:id/renew',{about:'Replaced expired invitation'},(a,q)=>tx(()=>{
    if(!joining(a.userId,a.role).invite) throw denied()
    const r=one("SELECT * FROM tokens WHERE id=? AND kind='invite' AND used_at IS NULL AND expires_at<=?",q.params.id,now())
    if(!r || r.role==='owner' || (r.role==='admin' && a.role!=='owner') ||
       (!isAdmin(a) && (!r.kind_of || r.created_by!==a.userId || !['member','setter','va'].includes(r.role)))) throw denied()
    if(r.email && one('SELECT 1 FROM users WHERE lower(email)=lower(?)',r.email)) throw new AppError(409,'joined','This person has already joined.')
    if(r.staff_id && !one('SELECT 1 FROM staff WHERE id=? AND user_id IS NULL AND deleted_at IS NULL',r.staff_id)) throw denied()
    update('tokens',r.id,{used_at:now()})
    const token=makeToken('invite',{by:a.userId,hours:168,role:r.role,name:r.name,email:r.email,staffId:r.staff_id})
    run('UPDATE tokens SET kind_of=?,job_title=?,department=? WHERE token_hash=?',r.kind_of,r.job_title,r.department,sha(token))
    return {link:baseUrl(q)+'/invite/'+token}
  }))
  route('POST','/api/onboarding/:id/review',{about:'Requested a staff match review'},(a,q)=>{
    if(!joining(a.userId,a.role).approve) throw denied()
    const r=one("SELECT id,name FROM account_requests WHERE id=? AND status='pending'",q.params.id)
    if(!r) throw notFound('Request')
    notify(admins(),{title:'Check staff match',body:'Review the account request for '+r.name,kind:'system',once:'check-staff:'+r.id,link:'/r/staff'})
    return {ok:true}
  })
  route('GET', '/api/requests', {}, a => {
    if (!joining(a.userId, a.role).approve) throw denied()
    if (!isAdmin(a)) return { rows: all("SELECT id, name, email, job_title, photo, created_at FROM account_requests WHERE status='pending' ORDER BY created_at DESC") }
    return ({ rows: all("SELECT id, name, email, username, phone, photo, job_title, gender, work_days, work_start, work_end, work_zone, city, state, address, birthday, whatsapp, telegram, emergency2_name, emergency2_phone, emergency2_relation, emergency_name, emergency_phone, emergency_relation, note, ip, device, created_at, status FROM account_requests ORDER BY status='pending' DESC, created_at DESC LIMIT 100").map((r) => ({ ...r, place: placeOf(r.ip ?? '').text })) })
  })
  route('POST', '/api/requests/:id', { about: 'Answered an account request', kind: 'admin', body: z.object({ approve: z.boolean(), role: RoleIn.optional(), staffId: z.string().optional(), grants: z.record(z.string(), z.number().int().min(0).max(4)).nullish(), staff: z.object({ kind: z.enum(STAFF_KINDS as [string, ...string[]]).optional(), job_title: z.string().trim().max(80).optional(), department: z.enum(DEPARTMENTS as [string, ...string[]]).optional(), badge: z.enum(BADGES as [string, ...string[]]).optional() }).nullish() }) }, (a, q) => { if (!joining(a.userId, a.role).approve) throw denied()
    if (!isAdmin(a) && (!q.body.approve || q.body.staff !== undefined || q.body.staffId !== undefined || q.body.grants !== undefined || (q.body.role && q.body.role !== 'member'))) throw denied('You can accept new team members only.')
    const r = one("SELECT * FROM account_requests WHERE id=? AND status='pending'", q.params.id); if (!r) throw notFound('That request')
    if (!isAdmin(a)) checkNewStaff(r.email)
     if (q.body.role === 'admin' && a.role !== 'owner') throw denied('Only the main admin can add another admin.'); let made: any = null; tx(() => { if (q.body.approve) { const job = q.body.staff?.job_title || r.job_title, role: Role = (!q.body.role || q.body.role === 'member' || q.body.role === 'va') && isSetterJob(job) ? 'setter' : q.body.role ?? 'member', userId = createUser({ email: r.email, name: r.name, hash: r.password_hash, role, username: r.username && !one('SELECT 1 x FROM users WHERE username=?', r.username) ? r.username : null, phone: r.phone, staffId: q.body.staffId }); if (q.body.grants) update('users', userId, { grants: tidyGrants(role, q.body.grants) }); if (r.photo) { update('users', userId, { avatar: r.photo }); update('files', r.photo, { record_id: userId, created_by: userId }) } made = { userId, staffId: q.body.staff === null ? null : addToStaff(userId, a.userId, { photo: r.photo, kind: role === 'va' ? VA_KIND : r.job_title ? kindFor(r.job_title) : undefined, city: r.city, state: r.state, address: r.address, lat: r.lat, lon: r.lon, gender: r.gender, work_days: r.work_days, work_start: r.work_start, work_end: r.work_end, work_zone: r.work_zone, birthday: r.birthday, whatsapp: r.whatsapp, telegram: r.telegram, emergency2_name: r.emergency2_name, emergency2_phone: r.emergency2_phone, emergency2_relation: r.emergency2_relation, emergency_name: r.emergency_name, emergency_phone: r.emergency_phone, emergency_relation: r.emergency_relation, ...(q.body.staff ?? {}), job_title: q.body.staff?.job_title || r.job_title }) } } if (!q.body.approve && r.photo) update('files', r.photo, { deleted_at: now() }); update('account_requests', r.id, { status: q.body.approve ? 'approved' : 'declined', decided_by: a.userId, decided_at: now(), password_hash: null }) }); q.note({ action: q.body.approve ? 'Approved an account' : 'Declined an account', target: r.name }); if (made?.userId) notify([made.userId], { title: 'Welcome to OMIRA DATA', body: 'Your account is ready. Start with the team clock-in.', link: '/team/clock', kind: 'system' }); return made ?? { ok: true } })
  /** For somebody who has an account but is not in the staff list yet. */
  route('POST', '/api/team/:id/staff', { admin: true, about: 'Added a person to staff', kind: 'people' }, (a, q) => { const u = who(q.params.id!); guard(a, u); q.note({ target: u.name }); return { staffId: tx(() => addToStaff(u.id, a.userId, {})) } })

  // Invitations and password links
  route('POST', '/api/invites', { admin: true, about: 'Made an invitation link', kind: 'admin', body: z.object({ name: z.string().trim().max(120).optional(), email: Email, role: RoleIn, staffId: z.string().optional() }) }, (a, q) => { if (q.body.role === 'admin' && a.role !== 'owner') throw denied('Only the main admin can invite another admin.'); if (one('SELECT 1 x FROM users WHERE email=?', normalEmail(q.body.email))) throw new AppError(409, 'email_used', 'That person already has an account.'); const t = makeToken('invite', { ...q.body, by: a.userId, hours: 24 * 7 }); q.note({ target: q.body.email }); return { link: `${baseUrl(q)}/invite/${t}`, expires: '7 days' } })
  route('POST', '/api/invites/staff', { about: 'Made a staff invitation link', kind: 'admin', body: z.object({ name: z.string().trim().max(120).optional(), role: RoleIn, kind: z.enum(STAFF_KINDS as [string, ...string[]]), job_title: z.string().trim().max(80).optional(), department: z.enum(DEPARTMENTS as [string, ...string[]]).nullish() }) }, (a, q) => { const b = q.body
    if (!joining(a.userId, a.role).invite || (!isAdmin(a) && !['member','va','setter'].includes(b.role))) throw denied('Only team member invitations are allowed.')
    if (b.role === 'admin' && a.role !== 'owner') throw denied('Only the main admin can invite another admin.'); const t = makeToken('invite', { name: b.name, role: b.role, by: a.userId, hours: 24 * 7 }); run('UPDATE tokens SET kind_of=?, job_title=?, department=? WHERE token_hash=?', b.kind, b.job_title ?? null, b.department ?? null, sha(t)); q.note({ target: b.name || b.kind }); return { link: `${baseUrl(q)}/invite/${t}`, expires: '7 days' } })
  route('GET', '/api/invites', { admin: true }, () => ({ rows: all("SELECT id, email, name, role, kind_of, created_at, expires_at FROM tokens WHERE kind='invite' AND used_at IS NULL AND expires_at>? ORDER BY created_at DESC", now()) }))
  route('DELETE', '/api/invites/:id', { admin: true, about: 'Canceled an invitation', kind: 'admin' }, (_a, q) => { run("UPDATE tokens SET used_at=? WHERE id=? AND kind='invite'", now(), q.params.id) })
  route('GET', '/api/link/:kind/:token', { open: true, limit: 30 }, (_a, q) => { const r = readToken(q.params.kind === 'reset' ? 'reset' : 'invite', q.params.token!); return { email: r.email, name: r.name, role: ROLES[r.role as Role], staff: r.kind_of ? { kind: r.kind_of, job_title: r.job_title, department: r.department } : null } })
  route('POST', '/api/invite/:token', { open: true, limit: 10, about: 'Joined from an invitation', kind: 'signin', body: z.object({ name: Name, username: User, password: Pass, email: Email.optional(), phone: z.string().trim().max(40).optional(), photo: z.string().max(8_500_000).optional(), staff: z.record(z.string(), z.any()).optional() }) }, async (_a, q) => {
    const r = readToken('invite', q.params.token!), b = q.body, email = normalEmail(r.email || b.email || ''), about = Object.fromEntries(Object.entries(b.staff ?? {}).filter(([k, v]) => ABOUT_ME.includes(k) && (r.kind_of === VA_KIND || !VA_FIELDS.includes(k)) && v !== '' && v !== null && !(Array.isArray(v) && !v.length)))
    if (!email) throw new AppError(422, 'email', 'Type your email address.'); if (r.kind_of) { if (!b.username) throw new AppError(422, 'username', 'Choose a username.'); if (!b.phone) throw new AppError(422, 'phone', 'Type your phone number.'); const pin = b.staff?.pin, home = homeProblem({ ...about, lat: pin?.lat, lon: pin?.lon }) ?? emergencyProblem(about, b.phone) ?? aboutProblem({ ...about, birthday: b.staff?.birthday, phone: b.phone }) ?? genderProblem(about) ?? hoursProblem(about) ?? (r.kind_of === VA_KIND ? workProblem(about) : null); if (home) throw new AppError(422, 'details', home) } if (one('SELECT 1 x FROM users WHERE email=?', email)) throw new AppError(409, 'email_used', 'That email already has an account. Sign in instead.'); strong(b.password, email)
    const pic = r.kind_of || b.photo ? facePhoto(b.photo) : null, hash = await hashPassword(b.password), id = tx(() => { if (r.kind_of) {
      const issuer = one("SELECT role FROM users WHERE id=? AND status='active'", r.created_by)
      if (!issuer || !joining(r.created_by, issuer.role).invite) throw denied('Ask for a new invitation.')
      if (!['admin','owner'].includes(issuer.role)) {
        if (!['member','va','setter'].includes(r.role)) throw denied()
        checkNewStaff(email)
      }
    }
    useToken(r.id); const u = createUser({ email, name: b.name, username: b.username, phone: b.phone, hash, role: r.role, staffId: r.staff_id }); update('tokens',r.id,{user_id:u}); if (pic) update('users', u, { avatar: store(pic, { resource: 'avatar', recordId: u, by: u }).id }); if (r.kind_of) { const sid = addToStaff(u, r.created_by, { kind: r.kind_of, job_title: r.job_title, department: r.department }); save(asActor(one("SELECT * FROM users WHERE role='owner' AND status='active' LIMIT 1")), byKey.staff!, { ...about, pin: b.staff?.pin }, sid) } return u }); notify(admins(), { title: 'Invitation accepted', body: `${q.body.name} joined as ${ROLES[r.role as Role]}.${r.role === 'admin' ? '' : ' Turn on what they can open.'}`, link: `/r/staff?account=${id}&part=access`, kind: 'system' }); q.note({ target: q.body.name }); return begin(q, id) })
  route('POST', '/api/reset/:token', { open: true, limit: 10, about: 'Set a new password from a link', kind: 'signin', body: z.object({ password: Pass }) }, async (_a, q) => { const r = readToken('reset', q.params.token!), u = who(r.user_id); strong(q.body.password, u.email); const hash = await hashPassword(q.body.password); tx(() => { useToken(r.id); update('users', u.id, { password_hash: hash }); closeAll(u.id) }); q.note({ target: u.name }); return { ok: true } })

  // The team
  route('GET', '/api/team', { needs: ['team', 2] }, () => ({ rows: all('SELECT * FROM users ORDER BY status, name').map(publicUser), roles: ROLES, presets: GRANTS, modules: MODULES }))
  // A closed list of public fields keeps future staff fields private by default.
  // Somebody who may edit staff records also gets contacts here, and the salaries and homes that record would show them.
  route('GET', '/api/team-directory', {}, (a, q) => {
    if (!level(a, 'teamclock') && !level(a, 'staff')) throw denied()
    const r = rate().rate, boss = isAdmin(a) || level(a, 'staff') >= 3, gone = q.query.former === '1', mine = tierOf(a), payField = byKey.staff!.fields.find(f => f.k === 'pay_ngn')!
    if (gone && !boss) throw denied()
    const rows = all(`SELECT s.id, s.user_id, s.name, COALESCE(s.photo,u.avatar) photo, s.job_title,
      s.department, s.badge, s.tier, s.status FROM staff s LEFT JOIN users u ON u.id=s.user_id
      WHERE s.deleted_at IS NULL AND COALESCE(s.status,'')${gone ? '=' : '<>'}'Former'
      ORDER BY CASE s.tier WHEN 'Executive' THEN 0 WHEN 'Commander' THEN 1 WHEN 'Agent' THEN 2 ELSE 3 END, s.name`)
    for (const row of rows) {
      const own = row.id === a.staffId
      if (!boss && !own) continue
      const s = one('SELECT email, phone, whatsapp, city, state, substr(birthday,6,5) birthday, start_date, end_date, address, pay_ngn, pay_usd FROM staff WHERE id=?', row.id)!
      Object.assign(row, s, { pay_usd: s.pay_ngn && r ? Math.round(s.pay_ngn / r * 100) / 100 : s.pay_usd,
        pay_ngn: s.pay_ngn ?? (s.pay_usd && r ? Math.round(s.pay_usd * r) : null) })
      if (boss) row.account = row.user_id ? one('SELECT status FROM users WHERE id=?', row.user_id)?.status ?? null : null
      const see = sees(a, row, mine)
      if (!isAdmin(a) && !own && !(see.pay && canField(a, payField))) { delete row.pay_ngn; delete row.pay_usd }
      if (!isAdmin(a) && !own && !see.home) { delete row.address; delete row.city }
    }
    // The one figure for everybody's pay. It says whether anybody's is left out.
    const paid = rows.filter(x => x.pay_ngn !== undefined), others = paid.some(x => x.id !== a.staffId), ngn = paid.reduce((n, x) => n + Number(x.pay_ngn ?? 0), 0)
    return { admin: isAdmin(a), rate: r, rows, former: boss ? count("SELECT COUNT(*) n FROM staff WHERE deleted_at IS NULL AND status='Former'") : 0,
      total: others && !gone ? { ngn, usd: r ? Math.round(ngn / r) : null, all: paid.length === rows.length, unset: paid.filter(x => !x.pay_ngn).length } : null,
      can: { edit: level(a, 'staff') >= 3, remove: level(a, 'staff') >= 4, fire: isAdmin(a), rate: level(a, 'staff_payments') >= 3 } }
  })
  /** Job titles to pick from: the ones added with "Add new role" and every one already given to somebody. */
  route('GET', '/api/job-titles', {}, () => ({ rows: jobTitles() }))
  route('POST', '/api/job-titles', { needs: ['staff', 3], about: 'Added a job title', kind: 'people', body: z.object({ name: z.string().trim().min(2, 'Write the name of the role.').max(80) }) }, (_a, q) => { const n = q.body.name.replace(/\s+/g, ' '); if (!jobTitles().some((x) => x.toLowerCase() === n.toLowerCase())) saveSetting('job_titles', [...setting<string[]>('job_titles', []), n]); q.note({ target: n }); return { rows: jobTitles(), name: jobTitles().find((x) => x.toLowerCase() === n.toLowerCase()) } })
  /** Whose birthday it is today in Nigeria, with their picture, and who is next. Everybody signed in sees it. */
  route('GET', '/api/birthdays', {}, (a) => {
    const d = DateTime.now().setZone('Africa/Lagos'), md = d.toISODate()!.slice(5), leap = d.isInLeapYear, L = all("SELECT s.id, s.name, s.job_title, s.photo, s.whatsapp, s.phone, s.user_id, s.birthday, u.avatar FROM staff s LEFT JOIN users u ON u.id=s.user_id WHERE s.deleted_at IS NULL AND COALESCE(s.status,'')<>'Former' AND s.birthday IS NOT NULL AND LENGTH(s.birthday)>=10")
    const daysTo = (b: string) => { let k = b.slice(5, 10); if (k === '02-29' && !leap) k = '02-28'; let n = DateTime.fromISO(`${d.year}-${k}`, { zone: 'Africa/Lagos' }); if (!n.isValid) return 999; if (n.toISODate()! < d.toISODate()!) n = n.plus({ years: 1 }); return Math.round(n.startOf('day').diff(d.startOf('day'), 'days').days) }
    const show = (s: any) => ({ id: s.id, name: s.name, first: String(s.name).split(' ')[0], job_title: s.job_title, photo: s.photo ?? s.avatar ?? null, whatsapp: isAdmin(a) || s.id === a.staffId ? s.whatsapp || s.phone || null : null, user_id: s.user_id, me: !!a.staffId && a.staffId === s.id })
    void md; return { today: L.filter((s) => daysTo(s.birthday) === 0).map(show), soon: L.map((s) => ({ ...show(s), in: daysTo(s.birthday) })).filter((s) => s.in > 0 && s.in <= 7).sort((x, y) => x.in - y.in) }
  })
  /** How many of the people who have a page saw the note about it. */
  route('GET', '/api/whats-new', { needs: ['team', 2] }, () => { const U = all("SELECT * FROM users WHERE status='active'").map((u) => ({ g: grantsFor(u), had: json<any>(u.prefs, {}).seenNew ?? [], since: String(u.created_at).slice(0, 10) })); return Object.fromEntries(NEWS.map((n) => { const L = U.filter((u) => (u.g[n.needs[0]] ?? 0) >= n.needs[1] && u.since < n.on); return [n.id, { of: L.length, seen: L.filter((u) => u.had.includes(n.id)).length }] })) })
  route('GET', '/api/people', {}, () => ({ rows: all("SELECT u.id, u.name, u.role, u.avatar, COALESCE(s.badge, CASE WHEN u.role='hr' THEN 'HR' END) badge FROM users u LEFT JOIN staff s ON s.user_id=u.id AND s.deleted_at IS NULL WHERE u.status='active' ORDER BY u.name") }))
  route('PATCH', '/api/team/:id', { admin: true, about: 'Changed a person\'s access', kind: 'admin', body: z.object({ name: Name.optional(), role: RoleIn.optional(), status: z.enum(['active', 'off']).optional(), phone: z.string().max(40).nullish(), zoom_email: z.string().max(200).nullish(), grants: z.record(z.string(), z.number().int().min(0).max(4)).nullish(), brainOff: z.array(z.string()).optional(), /** Which documents they see: null is every one, a list is only those. */ docs: z.array(z.string().max(60)).max(5000).nullish(), staffId: z.string().nullish() }) }, (a, q) => {
    const u = who(q.params.id!), b = q.body; guard(a, u); if (u.role === 'owner' && (b.role || b.status === 'off' || b.grants || b.docs)) throw denied('The main admin always has full access.'); if (b.role === 'admin' && a.role !== 'owner') throw denied('Only the main admin can make someone an admin.'); if (u.id === a.userId && (b.status === 'off' || b.role || b.grants || b.docs !== undefined)) throw denied('You cannot change your own access.')
    const set: any = {}; for (const k of ['name', 'role', 'status', 'phone', 'zoom_email'] as const) if (b[k] !== undefined) set[k] = b[k]; if (b.role && b.role !== u.role && (b.role === 'admin' || u.role === 'admin')) { set.grants = null; set.docs = null } if (b.grants !== undefined) set.grants = tidyGrants((b.role ?? u.role) as Role, b.grants); if (b.brainOff) set.brain_off = b.brainOff.filter((k: string) => k in MODULES); if (b.docs !== undefined) set.docs = b.docs && JSON.stringify([...new Set(b.docs)])
    tx(() => { update('users', u.id, set); if (b.staffId !== undefined) { run('UPDATE staff SET user_id=NULL WHERE user_id=?', u.id); if (b.staffId) update('staff', b.staffId, { user_id: u.id, updated_at: now() }) } if (b.role === 'hr') run("UPDATE staff SET badge='HR' WHERE user_id=? AND badge IS NULL", u.id); if (b.status === 'off') { closeAll(u.id); forgetMailbox(u.id); run('DELETE FROM push_subs WHERE user_id=?', u.id) } }); q.note({ target: u.name }); return publicUser(who(u.id))
  })
  route('POST', '/api/team/:id/reset-link', { admin: true, about: 'Made a new password link', kind: 'admin' }, (a, q) => { const u = who(q.params.id!); guard(a, u); q.note({ target: u.name }); return { link: `${baseUrl(q)}/reset/${makeToken('reset', { userId: u.id, email: u.email, by: a.userId, hours: 24 })}` } })
  route('POST', '/api/team/:id/sign-out', { admin: true, about: 'Signed a person out everywhere', kind: 'admin' }, (a, q) => { const u = who(q.params.id!); guard(a, u); closeAll(u.id); q.note({ target: u.name }) })
  route('POST', '/api/team/:id/clear-two-step', { owner: true, about: 'Turned off two-step sign-in for a person', kind: 'admin' }, (_a, q) => { const u = who(q.params.id!); update('users', u.id, { mfa_on: 0, mfa_secret: null, recovery: null }); q.note({ target: u.name }) })

  // Me
  route('PATCH', '/api/me', { about: 'Changed their profile', kind: 'tools', body: z.object({ name: Name.optional(), username: User, phone: z.string().max(40).nullish(), timezone: z.enum(TIMEZONES as [string, ...string[]]).nullish(), prefs: z.record(z.string(), z.any()).optional() }) }, (a, q) => { const b = q.body, set: any = {}; for (const k of ['name', 'phone', 'timezone'] as const) if (b[k] !== undefined) set[k] = b[k]; if (b.username !== undefined) { if (b.username && one('SELECT 1 x FROM users WHERE username=? AND id<>?', b.username, a.userId)) throw new AppError(409, 'username_used', 'That username is taken.'); set.username = b.username || null } if (b.prefs) {
      if ('personal' in b.prefs) b.prefs.personal = personal(b.prefs.personal, a.role === 'owner' || a.userId === executiveId())
      const p = JSON.stringify({ ...json(who(a.userId).prefs, {}), ...b.prefs }); if (p.length > 40_000) throw new AppError(413, 'too_big', 'Too many preferences.'); set.prefs = p } update('users', a.userId, set) })
  route('POST', '/api/me/avatar', { about: 'Changed their photo', kind: 'tools' }, async (a, q) => { const f = (await q.files()).files[0]; if (!f || !/\.(png|jpe?g|webp)$/i.test(f.name) || f.data.length > 6e6) throw new AppError(415, 'photo', 'Choose a photo under 6 MB.'); const r = store(f, { resource: 'avatar', recordId: a.userId, by: a.userId }); update('users', a.userId, { avatar: r.id }); if (a.staffId) update('staff', a.staffId, { photo: r.id }); return { id: r.id } })

  const cardOf = (s: any) => (s.id_card ? one('SELECT f.id, f.name, f.size, f.created_at, u.name who FROM files f LEFT JOIN users u ON u.id=f.created_by WHERE f.id=? AND f.deleted_at IS NULL', s.id_card) ?? null : null)
  const cardFor = (a: Actor, id: string) => { if (!isAdmin(a)) throw denied('Only admins can change company ID cards.'); const s = one('SELECT * FROM staff WHERE id=? AND deleted_at IS NULL', id); if (!s) throw notFound('That staff member'); return s }
  // Staff profiles: the picture, the signed agreement, the emergency contact and the home on the map
  route('GET', '/api/places/ng', { open: true, limit: 120 }, (_a, q) => ({ rows: townsIn(q.query.state) }))
  route('GET', '/api/places/ng/near', { open: true, limit: 60 }, (_a, q) => { const lat = Number(q.query.lat), lon = Number(q.query.lon); return { place: Number.isFinite(lat) && Number.isFinite(lon) ? nearTown(lat, lon) : null } })
  route('GET', '/api/staff/complete', { needs: ['staff', 2] }, (a) => { const L = all("SELECT id, name, user_id, photo, id_card, agreement_id, emergency_name, emergency_phone, address, lat, pinned FROM staff WHERE deleted_at IS NULL AND status<>'Former' ORDER BY name"), no = (f: (s: any) => any) => L.filter((s) => !f(s)).map((s) => ({ id: s.id, name: s.name })); return { total: L.length, missing: { photo: no((s) => s.photo), emergency: no((s) => s.emergency_name && s.emergency_phone), address: no((s) => s.address && s.lat && s.pinned), account: no((s) => s.user_id), agreement: no((s) => s.agreement_id), ...(isAdmin(a) ? { card: no((s) => s.id_card || !s.user_id) } : {}) } } })
  route('GET', '/api/staff/:id/papers', {}, (a, q) => { const s = one('SELECT * FROM staff WHERE id=? AND deleted_at IS NULL', q.params.id); if (!s || (level(a, 'staff') < 2 && a.staffId !== s.id)) throw notFound('That staff member'); const mine = a.staffId === s.id, boss = level(a, 'staff') >= 3, f = s.agreement_id ? one('SELECT f.id, f.name, f.type, f.size, f.created_at, u.name who FROM files f LEFT JOIN users u ON u.id=f.created_by WHERE f.id=? AND f.deleted_at IS NULL', s.agreement_id) : null; return { photo: s.photo, signed: !!f, agreement: (boss && part(a, 'staff.papers') !== 1) || mine ? f : null, canPhoto: boss || mine, canAgreement: boss || (mine && !f),
    // The company ID card: only admins and the person themselves know about it, and only admins change it.
    ...(isAdmin(a) || mine ? { card: cardOf(s), canCard: isAdmin(a) && !!s.user_id, account: !!s.user_id } : {}) } })
  route('POST', '/api/staff/:id/idcard', { about: 'Added a company ID card', kind: 'people', limit: 60 }, async (a, q) => {
    const s = cardFor(a, q.params.id!); if (!s.user_id) throw new AppError(409, 'no_account', 'Create their account first, then add their ID card.')
    const { file } = await paper(q), had = cardFor(a, s.id).id_card
    const id = tx(() => { const f = store(file, { resource: 'idcard', recordId: s.id, by: a.userId }); update('staff', s.id, { id_card: f.id, updated_at: now() }); if (had) update('files', had, { deleted_at: now() }); return f.id }); q.note({ action: had ? 'Replaced a company ID card' : 'Added a company ID card', target: s.name, link: `/r/staff/${s.id}` }); return { id }
  })
  route('DELETE', '/api/staff/:id/idcard', { about: 'Removed a company ID card', kind: 'people' }, (a, q) => { const s = cardFor(a, q.params.id!); if (!s.id_card) throw notFound('That ID card'); tx(() => { update('files', s.id_card, { deleted_at: now() }); update('staff', s.id, { id_card: null, updated_at: now() }) }); q.note({ target: s.name, link: `/r/staff/${s.id}` }) })
  // Letting somebody go does everything at once, so nobody is left able to sign in. Their record and payments stay.
  const linked = (a: Actor, id: string) => { const s = one('SELECT * FROM staff WHERE id=? AND deleted_at IS NULL', id); if (!s) throw notFound('That staff member'); const u = s.user_id ? one('SELECT * FROM users WHERE id=?', s.user_id) : null; if (u) { if (u.id === a.userId) throw denied('You cannot do this to yourself.'); if (u.role === 'owner') throw denied('The main admin cannot be let go.'); guard(a, u) } return { s, u } }
  route('POST', '/api/staff/:id/fire', { admin: true, about: 'Let a team member go', kind: 'people', body: z.object({ reason: z.string().trim().max(2000).optional(), end_date: z.string().regex(/^\d{4}-\d\d-\d\d$/).optional() }) }, (a, q) => {
    const { s, u } = linked(a, q.params.id!), b = q.body, on = b.end_date ?? today(); if (s.status === 'Former') throw new AppError(409, 'former', `${s.name} is already a former member.`)
    tx(() => { save(a, byKey.staff!, { status: 'Former', end_date: on, ...(b.reason ? { notes: [s.notes, `Let go on ${on}: ${b.reason}`].filter(Boolean).join('\n\n') } : {}) }, s.id); if (u) { update('users', u.id, { status: 'off' }); closeAll(u.id); forgetMailbox(u.id); run('DELETE FROM push_subs WHERE user_id=?', u.id) } })
    q.note({ target: s.name }); return { ok: true, clients: count("SELECT COUNT(*) n FROM placements WHERE staff_id=? AND status IN ('Active','Trial') AND deleted_at IS NULL", s.id) }
  })
  route('POST', '/api/staff/:id/rehire', { admin: true, about: 'Brought a former team member back', kind: 'people', body: z.object({ account: z.boolean() }) }, (a, q) => {
    const { s, u } = linked(a, q.params.id!); if (s.status !== 'Former') throw new AppError(409, 'member', `${s.name} is already on the team.`)
    tx(() => { save(a, byKey.staff!, { status: 'Available', end_date: null }, s.id); if (u && q.body.account) update('users', u.id, { status: 'active' }) }); q.note({ target: s.name }); return { ok: true }
  })
  route('POST', '/api/staff/:id/photo', { about: 'Changed a staff photo', kind: 'people' }, async (a, q) => { const s = ownStaff(a, q.params.id!), f = (await q.files()).files[0]; if (!f || !PICTURE.test(f.name) || f.data.length > 6e6) throw new AppError(415, 'photo', 'Choose a photo under 6 MB.'); const r = store(f, { resource: 'avatar', recordId: s.user_id ?? s.id, by: a.userId }); tx(() => { update('staff', s.id, { photo: r.id, updated_at: now() }); if (s.user_id) update('users', s.user_id, { avatar: r.id }) }); q.note({ target: s.name }); return { id: r.id } })
  route('POST', '/api/staff/:id/agreement', { about: 'Added a signed team member agreement', kind: 'people' }, async (a, q) => { const s = ownStaff(a, q.params.id!), have = s.agreement_id && one('SELECT 1 x FROM files WHERE id=? AND deleted_at IS NULL', s.agreement_id); if (have && level(a, 'staff') < 3) throw new AppError(409, 'signed', 'Your signed agreement is already in. Ask an admin if it needs to change.'); const f = (await q.files()).files[0]; if (!f || !PAPER.test(f.name) || f.data.length > 20e6) throw new AppError(415, 'agreement', 'Choose a PDF, Word file or photo under 20 MB.'); const r = store(f, { resource: 'staff', recordId: s.id, by: a.userId }); update('staff', s.id, { agreement_id: r.id, agreement_at: now(), updated_at: now() }); q.note({ target: s.name }); if (level(a, 'staff') < 3) notify(admins(), { title: 'Signed agreement added', body: s.name, link: `/r/staff/${s.id}`, kind: 'people', except: a.userId }); return { id: r.id } })
  route('GET', '/api/me/staff', {}, (a) => { const s = a.staffId ? one('SELECT id, kind, photo, address, city, state, country, lat, lon, pinned, emergency_name, emergency_phone, emergency_relation, emergency2_name, emergency2_phone, emergency2_relation, birthday, gender, work_days, work_start, work_end, work_zone, phone, whatsapp, telegram, skills, english, internet, power, computer FROM staff WHERE id=? AND deleted_at IS NULL', a.staffId) : null; if (s) { s.skills = json(s.skills, []); s.work_days = json(s.work_days, []) } return { staff: s ?? null } })
  route('PATCH', '/api/me/staff', { about: 'Changed their staff details', kind: 'people', body: z.object({ gender: z.string().max(40).optional(), work_days: z.array(z.string().max(3)).max(7).optional(), work_start: z.string().max(5).optional(), work_end: z.string().max(5).optional(), work_zone: z.string().max(40).optional(), address: z.string().max(300).optional(), city: z.string().max(80).optional(), state: z.string().max(40).optional(), pin: z.object({ lat: z.number(), lon: z.number() }).optional(), emergency_name: z.string().max(120).optional(), emergency_phone: z.string().max(40).optional(), emergency_relation: z.string().max(40).optional(), phone: z.string().trim().max(40).optional(), birthday: z.string().max(10).optional(), whatsapp: z.string().trim().max(40).optional(), telegram: z.string().trim().max(80).optional(), emergency2_name: z.string().trim().max(120).optional(), emergency2_phone: z.string().trim().max(40).optional(), emergency2_relation: z.string().max(40).optional(), skills: z.array(z.string().max(60)).max(60).optional(), english: z.string().max(20).optional(), internet: z.string().trim().max(120).optional(), power: z.string().max(40).optional(), computer: z.string().trim().max(120).optional() }) }, (a, q) => { if (!a.staffId) throw new AppError(409, 'no_staff', 'Your account is not linked to a staff record yet. Ask an admin to link it.'); const b = q.body, u = who(a.userId); if ('emergency_name' in b || 'emergency_phone' in b) { const p = emergencyProblem(b, u.phone); if (p) throw new AppError(422, 'emergency', p) } if ('birthday' in b || 'telegram' in b || 'whatsapp' in b || 'emergency2_name' in b) { const s = one('SELECT * FROM staff WHERE id=?', a.staffId) ?? {}, p = aboutProblem({ ...s, phone: s.phone || u.phone, ...b }); if (p) throw new AppError(422, 'about', p) } if ('gender' in b) { const p = genderProblem(b); if (p) throw new AppError(422, 'about', p) }
    // Hours decide who is late, so somebody fills in their own only while they are missing. After that an admin changes them.
    const first = HOURS.some((k) => k in b); if (first) { const s = one('SELECT * FROM staff WHERE id=?', a.staffId)!; if (hasHours(s)) throw denied('Your working hours are already saved. Ask an admin to change them.'); const p = hoursProblem(b); if (p) throw new AppError(422, 'hours', p) }
    if (VA_FIELDS.some((k) => k in b)) { const s = one('SELECT * FROM staff WHERE id=?', a.staffId) ?? {}; if (s.kind !== VA_KIND) for (const k of VA_FIELDS) delete (b as any)[k]; else { const p = workProblem({ ...s, ...b }); if (p) throw new AppError(422, 'work', p) } } const boss = asActor(one("SELECT * FROM users WHERE role='owner' AND status='active' LIMIT 1")); save({ ...boss, userId: a.userId, name: a.name }, byKey.staff!, b, a.staffId); q.note({ target: a.name })
    if (first) notify(admins(), { title: `${a.name} filled in their working hours`, body: `${daysSay(b.work_days)}, ${hoursSay(b)}. Change them on the staff record if they are not right.`, link: '/r/staff/' + a.staffId, kind: 'system', except: a.userId }) })
  route('POST', '/api/me/password', { limit: 10, about: 'Changed their password', kind: 'signin', body: z.object({ old: Pass, password: Pass }) }, async (a, q) => { limit(`pw:${a.userId}`, 8, 15); const u = who(a.userId); if (!(await checkPassword(q.body.old, u.password_hash))) throw new AppError(422, 'wrong', 'Your current password is not correct.'); strong(q.body.password, u.email); update('users', u.id, { password_hash: await hashPassword(q.body.password) }); closeAll(u.id, a.sessionId) })
  route('POST', '/api/me/two-step', { body: z.object({ step: z.enum(['start', 'confirm', 'off']), secret: z.string().max(80).optional(), code: z.string().max(40).optional(), password: Pass.optional() }), about: 'Changed two-step sign-in', kind: 'signin' }, async (a, q) => { const u = who(a.userId), b = q.body; if (b.step === 'start') { const secret = newMfa(), uri = mfaUri(secret, u.email); return { secret, uri, qr: await QRCode.toString(uri, { type: 'svg', margin: 1 }) } } if (b.step === 'confirm') { if (!/^[A-Z2-7]{32}$/.test(b.secret ?? '') || !checkTotp(b.secret!, b.code ?? '')) throw new AppError(422, 'code', 'That code is not correct. Try the newest one.'); return { codes: turnOnMfa(u.id, b.secret!) } } if (!(await checkPassword(b.password ?? '', u.password_hash))) throw new AppError(422, 'wrong', 'Your password is not correct.'); update('users', u.id, { mfa_on: 0, mfa_secret: null, recovery: null }); return { ok: true } })
  route('GET', '/api/me/sessions', {}, (a) => ({ rows: all('SELECT id, created_at, last_seen, ip, agent FROM sessions WHERE user_id=? ORDER BY last_seen DESC', a.userId).map((s) => ({ id: s.id, created_at: s.created_at, last_seen: s.last_seen, ip: s.ip, place: placeOf(s.ip ?? '').text, device: device(s.agent ?? '').text, here: s.id === a.sessionId })) }))
  route('DELETE', '/api/me/sessions', { about: 'Signed out other devices', kind: 'signin' }, (a) => { closeAll(a.userId, a.sessionId) })

  // Notifications
  route('GET', '/api/notifications', {}, (a, q) => ({ rows: all(`SELECT * FROM notifications WHERE user_id=? ${q.query.unread ? 'AND read_at IS NULL' : ''} ORDER BY at DESC LIMIT 100`, a.userId), unread: count('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read_at IS NULL', a.userId), devices: all('SELECT id, device, created_at, last_ok, off, substr(endpoint,-24) tail FROM push_subs WHERE user_id=? ORDER BY created_at DESC', a.userId).map((x) => ({ ...x, off: !!x.off })) }))
  route('POST', '/api/notifications/read', { quiet: true, body: z.object({ id: z.string().optional() }) }, (a, q) => { if (q.body.id) run('UPDATE notifications SET read_at=? WHERE id=? AND user_id=?', now(), q.body.id, a.userId); else run('UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL', now(), a.userId) })
  route('POST', '/api/push/subscribe', { about: 'Turned on phone notifications', kind: 'tools', body: z.object({ endpoint: z.string().url().max(1000), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }), asked: z.boolean().optional(), was: z.string().url().max(1000).optional() }) }, (a, q) => { if (!subscribe(a.userId, q.body, device(q.agent).text, q.body.asked)) throw new AppError(422, 'push', 'This browser uses a notification service that is not supported.') })
  route('POST', '/api/push/test', { limit: 6, about: 'Sent themselves a test notification', kind: 'tools', body: z.object({ test: z.string().max(60).optional() }) }, async (a, q) => await testPush(a.userId, q.body.test))
  route('GET', '/api/push/diag', { limit: 20 }, (a) => { if (!isAdmin(a)) throw new AppError(403, 'push', 'Not allowed.'); return pushDiag(a.userId) })
  route('PATCH', '/api/push/:id', { about: 'Changed notifications on a device', kind: 'tools', body: z.object({ on: z.boolean() }) }, (a, q) => { run('UPDATE push_subs SET off=? WHERE id=? AND user_id=?', q.body.on ? 0 : 1, q.params.id, a.userId) })
  route('DELETE', '/api/push/:id', { about: 'Turned off notifications on a device', kind: 'tools' }, (a, q) => { run('DELETE FROM push_subs WHERE id=? AND user_id=?', q.params.id, a.userId) })
  route('PUT', '/api/settings/access', { owner: true, about: 'Changed sign-up settings', kind: 'admin', body: z.object({ allow_requests: z.boolean() }) }, (_a, q) => saveSetting('allow_requests', q.body.allow_requests))
}
void log; void asActor
