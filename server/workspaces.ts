import { z } from 'zod'
import { all, one, setting, saveSetting, tx } from './db.ts'
import type { Actor } from './auth.ts'
import type { Route } from './http.ts'
import { AppError } from './config.ts'
import { defaultTabs, type ProfileSettings, type ProfileInfo } from '../shared/workspaces.ts'
import { inIcl } from './workspace-db.ts'
import { hasNaijomi } from './naijomi.ts'

const key = 'workspace:icl'
const settings = () => setting<ProfileSettings>(key, { members: [], tabs: defaultTabs, version: 0 })
export const hasIcl = (id: string) => settings().members.includes(id) || !!one("SELECT 1 FROM users WHERE id=? AND role='owner'", id)
export function profileInfo(a: Actor): ProfileInfo {
  const s = settings(), access = a.role === 'owner' || s.members.includes(a.userId)
  return { access, active: inIcl() ? 'icl' : 'omira', tabs: access ? s.tabs : [], naijomi: hasNaijomi(a) }
}
export function workspaceRoutes(route: Route) {
  route('GET', '/api/workspaces/icl', { owner: true }, () => ({
    ...settings(), people: all("SELECT id,name,role,email,status FROM users WHERE role<>'owner' ORDER BY name COLLATE NOCASE")
  }))
  route('PUT', '/api/workspaces/icl', {
    owner: true, about: 'Updated icL Digital Services access and tabs',
    body: z.object({ version: z.number().int().nonnegative(), members: z.array(z.string().min(1).max(100)).max(10000), tabs: z.array(z.string().regex(/^\/[a-z0-9_/-]{1,80}$/)).max(200) })
  }, (_,q) => tx(() => {
    const s = settings()
    if (s.version !== q.body.version) throw new AppError(409,'stale','These settings changed. Reopen the profile settings to see the latest version.')
    const members = [...new Set(q.body.members)]
    if (members.some(id => !one("SELECT 1 FROM users WHERE id=? AND role<>'owner'",id))) throw new AppError(422,'member','Choose existing team members.')
    saveSetting(key, { members, tabs: [...new Set(q.body.tabs)], version: s.version + 1 })
    q.note({ target: 'icL Digital Services', detail: { members: members.length, tabs: q.body.tabs.length } })
    return { ok: true }
  }))
}
