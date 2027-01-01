import { z } from 'zod'
import { PART_KEYS } from '../shared/access.ts'
import { AREAS } from '../shared/schema.ts'
import { grantsFor, type Actor } from './auth.ts'
import { AppError, denied } from './config.ts'
import { all, json, one, saveSetting, setting, tx, update } from './db.ts'
import type { Route } from './http.ts'

const key = 'executive_admin_id'
export const executiveId = () => setting<string | null>(key, null)

// Only the main admin can bind the role to an account ID. A matching name,
// an edited email address or a staff badge never confers this access.

const permissions = AREAS.filter(([area]) => area !== 'Admin').flatMap(([, modules]) => modules)
const allowed = new Set([...permissions.flatMap(k => [k, 'view:' + k]), ...[...PART_KEYS].map(k => 'part:' + k)])
const visible = (u: any) => Object.fromEntries(Object.entries(grantsFor(u)).filter(([k]) => allowed.has(k)))
const staff = () => all(`SELECT u.id, u.name, u.role, u.grants, s.tier, s.job_title, s.badge
  FROM users u JOIN staff s ON u.id=s.user_id AND s.deleted_at IS NULL
  WHERE u.status='active' AND u.role NOT IN ('owner','admin','executive')
  AND COALESCE(s.status,'')<>'Former' AND COALESCE(s.tier,'') IN ('Agent','Commander','')
  AND NOT EXISTS (SELECT 1 FROM staff peer WHERE peer.user_id=u.id AND peer.id<>s.id AND peer.deleted_at IS NULL)
  ORDER BY u.name`)
const authorize = (a: Actor) => {
  if (a.role !== 'owner' && a.userId !== executiveId()) throw denied('Only the main admin and the executive admin can manage staff permissions here.')
}
const lower = (a: Actor) => {
  authorize(a)
  const executive = executiveId()
  return staff().filter(u => u.id !== a.userId && u.id !== executive)
}

type Joining = { approve: boolean; invite: boolean }
export function joining(id: string, role: string): Joining {
  if (role === 'owner' || role === 'admin' || id === executiveId()) return { approve: true, invite: true }
  return setting<Joining>('joining_' + id, { approve: role === 'hr', invite: role === 'hr' })
}
export function leadershipRoutes(route: Route) {
  route('PUT', '/api/staff-permissions/joining/:id', { owner: true, about: 'Changed account approval and invitation access', kind: 'admin',
    body: z.object({ approve: z.boolean(), invite: z.boolean() }).strict() }, (_, q) => {
    const user = one("SELECT id, name FROM users WHERE status='active' AND role NOT IN ('owner','admin') AND id=?", q.params.id)
    if (!user || user.id === executiveId()) throw denied()
    saveSetting('joining_' + user.id, q.body)
    q.note({ target: user.name, detail: q.body })
    return { ok: true }
  })
  route('GET', '/api/staff-permissions', {}, a => ({
    rows: lower(a).map(u => ({ ...u, grants: visible(u), custom:Object.keys(json(u.grants,{})), joining:joining(u.id,u.role), assignedJoining:!!setting("joining_"+u.id,null) })),
    ...(a.role === 'owner' ? { executiveId: executiveId(), options: all("SELECT id, name, email, role FROM users WHERE status='active' AND role<>'owner' ORDER BY name").map(u => ({ ...u, ...joining(u.id, u.role) })) } : {})
  }))
  route('PUT', '/api/staff-permissions/executive', { owner: true, about: 'Changed the executive admin', kind: 'admin',
    body: z.object({ id: z.string().min(1).nullable() }).strict() }, (_a, q) => {
    const user = q.body.id && one("SELECT id, name FROM users WHERE id=? AND status='active' AND role<>'owner'", q.body.id)
    if (q.body.id && !user) throw denied('Choose an active team account.')
    saveSetting(key, user?.id ?? null)
    q.note({ target: user?.name ?? 'Unassigned' })
    return { ok: true }
  })
  // Only the visual switch is shared. Neither person can read or copy the other's personal settings.
  route('PUT', '/api/staff-permissions/executive-appearance', { owner: true, about: 'Enabled executive appearance for both accounts', kind: 'tools',
    body: z.object({ executiveId: z.string().min(1) }).strict() }, (a, q) => tx(() => {
    const id = q.body.executiveId
    if (id !== executiveId() || id === a.userId) throw denied('The Executive Admin has changed. Refresh and check the account.')
    const users = all("SELECT id, role, prefs FROM users WHERE status='active' AND id IN (?,?)", a.userId, id)
    if (users.length !== 2 || users.some(u => (u.id === a.userId) !== (u.role === 'owner'))) throw denied('Both accounts must be active.')
    for (const u of users) {
      const prefs = json<any>(u.prefs ?? '{}', null)
      if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) throw new AppError(409, 'prefs', 'Could not safely update the appearance.')
      const next = JSON.stringify({ ...prefs, personal: { ...prefs.personal, executive: true } })
      if (next.length > 40_000) throw new AppError(413, 'too_big', 'Too many preferences.')
      update('users', u.id, { prefs: next })
    }
    return { enabled: users.length }
  }))
  route('PATCH', '/api/staff-permissions/:id', { about: 'Changed staff permissions', kind: 'admin',
    body: z.object({ changes: z.record(z.string(), z.number().int().min(0).max(4)) }).strict() }, (a, q) => {
    const user = lower(a).find(u => u.id === q.params.id)
    if (!user) throw denied('Only lower-level staff accounts can be changed here.')
    const edits = q.body.changes, fields = Object.keys(edits)
    if ('view:tasks' in edits) { delete edits['view:tasks']; fields.splice(fields.indexOf('view:tasks'), 1) } // Tasks have no "only look" any more.
    if (!fields.length || fields.some(k => !allowed.has(k))) throw denied('Only staff tab permissions can be changed here.')
    const grants = json<Record<string, number>>(user.grants, {})
    for (const k of fields) grants[k] = edits[k]
    for (const k of permissions) {
      if (grants['view:' + k] !== 1 || grants[k] !== 1) delete grants['view:' + k]
      if (grants[k] === 0 && !['teamclock','calendar','tasks'].includes(k)) delete grants[k]
    }
    delete grants['view:tasks']; if (grants.tasks! > 1) grants.tasks = 4
    for (const k of Object.keys(grants)) if (k.startsWith('part:') && !grants[k]) delete grants[k]
    if (fields.some(k => k.startsWith('view:') && edits[k] && grants[k] !== 1 || k.startsWith('part:') && edits[k]! > 3))
      throw new AppError(422, 'access', 'Choose a valid level.')
    update('users', user.id, { grants })
    q.note({ target: user.name, detail: { changes: edits } })
    return { grants: visible({ ...user, grants: JSON.stringify(grants) }) }
  })
}
