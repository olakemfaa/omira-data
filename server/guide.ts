// The first-day guide for appointment setters: the words, the checklist each person ticks off, and the notes the team adds.
// Also puts the first scripts and objection answers into Scripts and rules when that page is still empty.
import { z } from 'zod'
import { AppError } from './config.ts'
import { all, insert, now, one, saveSetting, setting, uuid } from './db.ts'
import { grantsFor, level } from './auth.ts'
import type { Route } from './http.ts'
import { company } from './chase.ts'
import { payRules } from './setters.ts'
import { setterIds } from './sales.ts'
import { DateTime } from './time.ts'
import { GUIDE, GUIDE_CHECKS } from '../shared/guide.ts'
import { SETTER_DIALS } from '../shared/schema.ts'
import { STARTERS } from './starters.ts'

const naira = (n: number) => `₦${n.toLocaleString('en-US')}`
/** 9 AM to 5 PM in each American time zone, on the clock in Nigeria today. */
export const callHours = (at = DateTime.now()) => ['| Where they are | Offices open | Offices close (Nigerian time) |', ...([['Eastern: New York, New Jersey, Florida, Georgia', 'America/New_York'], ['Central: Texas, Illinois, Tennessee', 'America/Chicago'], ['Mountain: Colorado, Utah, Arizona', 'America/Denver'], ['Pacific: California, Washington, Nevada', 'America/Los_Angeles']] as const).map(([n, tz]) => { const d = at.setZone(tz).startOf('day'), t = (h: number) => d.set({ hour: h }).setZone('Africa/Lagos').toFormat('h a'); return `| ${n} | ${t(9)} | ${t(17)} |` })].join('\n')
type Ticks = Record<string, Record<string, string>>
const own = () => setting<Record<string, { title: string; body: string; at: string; by: string }>>('guide_parts', {}), ticks = () => setting<Ticks>('guide_done', {})
export function guideRoutes(route: Route) {
  const view = (a: any) => {
    const p = payRules(), can = level(a, 'guide'), mine = own(), T = ticks(), fill = (s: string) => s.replaceAll('{dials}', String(SETTER_DIALS)).replaceAll('{setter_pay}', naira(p.setter)).replaceAll('{leader_pay}', naira(p.leader)).replaceAll('{company}', company()).replaceAll('{me}', String(a.name).split(' ')[0]!).replaceAll('{hours}', callHours()).replaceAll('{name}', 'Mike')
    const people = can >= 3 ? all("SELECT id, name, role, avatar, grants FROM users WHERE status='active'").filter((u) => setterIds().has(u.id) || (u.role === 'setter' && Number(grantsFor(u).guide ?? 0) >= 1)).map((u) => { const d = Object.entries(T[u.id] ?? {}).filter(([k]) => GUIDE_CHECKS.some((c) => c[0] === k)); return { id: u.id, name: u.name, avatar: u.avatar, done: d.length, of: GUIDE_CHECKS.length, last: d.map(([, at]) => at).sort().at(-1) ?? null, left: GUIDE_CHECKS.filter((c) => !T[u.id]?.[c[0]]).map((c) => c[1]) } }).sort((x, y) => y.done - x.done || x.name.localeCompare(y.name)) : []
    return { parts: GUIDE.map((g) => { const m = mine[g.id]; return { id: g.id, group: g.group, text: g.text, title: m?.title ?? g.title, body: fill(m?.body ?? g.body), ...(can >= 4 ? { raw: m?.body ?? g.body } : {}), changed: m ? { at: m.at, by: m.by } : null } }), checks: GUIDE_CHECKS.map(([id, text, to]) => ({ id, text, to, done: T[a.userId]?.[id] ?? null })), notes: setting('guide_notes', { body: '', at: null, by: null }), canNote: can >= 3, canEdit: can >= 4, people }
  }
  route('GET', '/api/guide', { needs: ['guide', 1] }, (a) => view(a))
  route('PUT', '/api/guide/done', { needs: ['guide', 1], body: z.object({ id: z.string(), on: z.boolean() }) }, (a, q) => { if (!GUIDE_CHECKS.some((c) => c[0] === q.body.id)) throw new AppError(422, 'check', 'That is not on the list.'); const T = ticks(), m = { ...(T[a.userId] ?? {}) }; if (q.body.on) m[q.body.id] = now(); else delete m[q.body.id]; saveSetting('guide_done', { ...T, [a.userId]: m }); return view(a) })
  route('PUT', '/api/guide/notes', { needs: ['guide', 3], about: 'Changed the notes in the first-day guide', kind: 'sales', body: z.object({ body: z.string().trim().max(20_000) }) }, (a, q) => { saveSetting('guide_notes', { body: q.body.body, at: now(), by: a.name }); return view(a) })
  route('PUT', '/api/guide/part', { needs: ['guide', 4], about: 'Changed the first-day guide', kind: 'sales', body: z.object({ id: z.string(), title: z.string().trim().min(1).max(120).optional(), body: z.string().trim().min(1).max(30_000).optional(), usual: z.boolean().optional() }) }, (a, q) => {
    const g = GUIDE.find((x) => x.id === q.body.id); if (!g) throw new AppError(404, 'part', 'That part of the guide does not exist.'); const m = own(); if (q.body.usual) delete m[g.id]; else m[g.id] = { title: q.body.title ?? m[g.id]?.title ?? g.title, body: q.body.body ?? m[g.id]?.body ?? g.body, at: now(), by: a.name }; saveSetting('guide_parts', m); q.note({ target: g.title }); return view(a)
  })
}
/** Once, and only while Scripts and rules is empty: Omira's first scripts, answers to objections and rules. Everything can be changed there. */
export function firstScripts() {
  if (setting('playbook_v1', false)) return 0; saveSetting('playbook_v1', true); if (one('SELECT 1 x FROM playbook LIMIT 1')) return 0
  const t = Date.now(); STARTERS.forEach((s, i) => { const at = new Date(t + i * 1000).toISOString(); insert('playbook', { id: uuid(), name: s.name, kind: s.kind, status: 'Approved', campaign_note: s.used ?? null, body: s.body, created_at: at, updated_at: at }) }); return STARTERS.length
}
