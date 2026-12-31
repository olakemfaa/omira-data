// The path of a person: applied, approved, on a shortlist, with a client. Every page shows the same four steps, from here.
import { level, need, type Actor } from './auth.ts'
import { notFound } from './config.ts'
import { getRow } from './crud.ts'
import { all, json, now, one } from './db.ts'
import type { Route } from './http.ts'
import { CURRENT } from './current.ts'
import { byKey } from '../shared/schema.ts'

const count = (sql: string, ...p: any[]) => one(sql, ...p)!.n as number, OPEN = 'deleted_at IS NULL AND off=0'
/** The client this shortlist was made for, once that business is one. */
export const clientOf = (s: any) => (s.client_id && one('SELECT id, name FROM clients WHERE id=? AND deleted_at IS NULL', s.client_id)) || (s.lead_id && one('SELECT id, name FROM clients WHERE lead_id=? AND deleted_at IS NULL', s.lead_id)) || one('SELECT id, name FROM clients WHERE LOWER(TRIM(name))=LOWER(TRIM(?)) AND deleted_at IS NULL', s.business || s.contact_name) || null
/** Which pages each person is on: VA to their shortlists, newest first. The ones that are turned off are left out. */
export function listsByVa(only?: string) {
  const out: Record<string, any[]> = {}
  for (const s of all(`SELECT * FROM shortlists WHERE ${OPEN} ORDER BY created_at DESC LIMIT 500`)) {
    const P = json<{ id: string }[]>(s.vas, []), said = json<number[]>(s.picked, []); if (!P.length || (only && !P.some((p) => p.id === only))) continue; const c = clientOf(s), sent = !!one("SELECT 1 x FROM outbox WHERE shortlist_id=? AND state IN ('sent','opened')", s.id)
    P.forEach((p, n) => { if (only && p.id !== only) return; const picked = said.includes(n); (out[p.id] ??= []).push({ id: s.id, business: s.business || s.contact_name, client_id: c?.id ?? null, client_name: c?.name ?? null, picked, step: picked ? 'Chosen for an interview' : s.expires_at && s.expires_at < now() ? 'Page closed' : s.opens ? 'Opened by them' : sent ? 'Sent' : 'Not sent yet' }) })
  } return out
}

export function vaPathRoutes(route: Route) {
  route('GET', '/api/va-path', {}, (a: Actor, q) => {
    let p: any = null, v: any = null; const see = level(a, 'approved_vas') >= 1
    if (q.query.applicant) { need(a, 'candidates', 1); p = getRow(a, byKey.applicants!, q.query.applicant); if (see) v = one('SELECT * FROM approved_vas WHERE applicant_id=? AND deleted_at IS NULL', p.id) ?? null }
    else { need(a, 'approved_vas', 1); v = getRow(a, byKey.approved_vas!, String(q.query.va ?? '')); if (v.deleted_at) throw notFound('That person'); p = v.applicant_id && level(a, 'candidates') >= 1 ? one('SELECT id, name, stage, created_at FROM applicants WHERE id=? AND deleted_at IS NULL', v.applicant_id) ?? null : null }
    const c = v?.client_id ? one('SELECT id, name FROM clients WHERE id=?', v.client_id) : null
    return { applied: p && { id: p.id, on: p.created_at, stage: p.stage }, va: v && { id: v.id, name: v.name, first_name: v.first_name, status: v.status, days: json(v.days, []), staff_id: v.staff_id, on: v.created_at }, lists: v && level(a, 'shortlists') >= 2 ? listsByVa(v.id)[v.id] ?? [] : null, client: c && { id: c.id, name: c.name, on: v.assigned_on } }
  })
  route('GET', '/api/va-path/lists', { needs: ['shortlists', 2] }, () => listsByVa())
  // How many are at each step, for the bar on top of the four pages. A step somebody may not open is left out.
  route('GET', '/api/va-path/steps', {}, (a: Actor) => ({
    applications: level(a, 'candidates') >= 2 ? count("SELECT COUNT(*) n FROM applicants WHERE deleted_at IS NULL AND stage='New' AND " + CURRENT()) : null,
    approved: level(a, 'approved_vas') >= 2 ? count("SELECT COUNT(*) n FROM approved_vas WHERE deleted_at IS NULL AND status='Ready to assign'") : null,
    shortlists: level(a, 'shortlists') >= 2 ? count(`SELECT COUNT(*) n FROM shortlists WHERE ${OPEN} AND (expires_at IS NULL OR expires_at>=?)`, now()) : null,
    client: level(a, 'approved_vas') >= 2 ? count("SELECT COUNT(*) n FROM approved_vas WHERE deleted_at IS NULL AND status='With a client'") : null,
  }))
}
