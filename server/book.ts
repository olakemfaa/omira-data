// The numbers above the client and proposal lists: one service at a time (website, ads, virtual assistants), or all of them.
// Inside the icL profile these read icL's own clients and proposals; in Omira, Omira's.
import { all, one } from './db.ts'
import type { Route } from './http.ts'
import { level } from './auth.ts'
import { SERVICES } from '../shared/schema.ts'

const which = (s?: string) => (s && (SERVICES as readonly string[]).includes(s) ? s : null)
const by = (sql: string, ...p: any[]) => all<{ k: string; n: number; total: number }>(sql, ...p).map((r) => ({ k: r.k ?? 'Not set', n: Number(r.n), total: Number(r.total ?? 0) }))
export function bookRoutes(route: Route) {
  route('GET', '/api/book/clients', { needs: ['clients', 2] }, (_a, q) => {
    const s = which(q.query.service), w = `deleted_at IS NULL${s ? ' AND service=?' : ''}`, p = s ? [s] : []
    const x = one(`SELECT COUNT(*) n, SUM(status='Active') active, SUM(status='Ended') ended, COALESCE(SUM(total_paid),0) paid, COALESCE(SUM(CASE WHEN status='Active' THEN monthly_fee END),0) monthly, COALESCE(SUM(project_fee),0) projects, MIN(start_date) first FROM clients WHERE ${w}`, ...p)!
    return {
      service: s, n: Number(x.n), active: Number(x.active ?? 0), ended: Number(x.ended ?? 0), paid: Number(x.paid), monthly: Number(x.monthly), projects: Number(x.projects), first: x.first, avg: Number(x.n) ? Number(x.paid) / Number(x.n) : 0,
      statuses: by(`SELECT status k, COUNT(*) n, COALESCE(SUM(total_paid),0) total FROM clients WHERE ${w} GROUP BY status ORDER BY n DESC`, ...p),
      industries: by(`SELECT industry k, COUNT(*) n, COALESCE(SUM(total_paid),0) total FROM clients WHERE ${w} GROUP BY industry ORDER BY total DESC, n DESC LIMIT 12`, ...p),
      years: by(`SELECT SUBSTR(start_date,1,4) k, COUNT(*) n, COALESCE(SUM(total_paid),0) total FROM clients WHERE ${w} AND start_date IS NOT NULL GROUP BY 1 ORDER BY 1`, ...p),
      top: all(`SELECT id, name, total_paid FROM clients WHERE ${w} AND total_paid>0 ORDER BY total_paid DESC LIMIT 8`, ...p),
      services: s ? [] : by(`SELECT service k, COUNT(*) n, COALESCE(SUM(total_paid),0) total FROM clients WHERE deleted_at IS NULL GROUP BY service ORDER BY n DESC`),
    }
  })
  // The newest PDF on each proposal, for the PDF column. Setters with "their own" access see only their own proposals.
  route('GET', '/api/book/proposal-pdfs', { needs: ['proposals', 1], quiet: true }, (a) => {
    const mine = level(a, 'proposals') < 2
    const rows = all<{ record_id: string; id: string; name: string }>(`SELECT f.record_id, f.id, f.name FROM files f JOIN proposals p ON p.id=f.record_id WHERE f.resource='proposals' AND f.deleted_at IS NULL AND p.deleted_at IS NULL AND LOWER(f.name) LIKE '%.pdf'${mine ? ' AND p.owner_id=?' : ''} ORDER BY f.created_at`, ...(mine ? [a.userId] : []))
    const out: Record<string, { id: string; name: string; count: number }> = {}
    for (const r of rows) out[r.record_id] = { id: r.id, name: r.name, count: (out[r.record_id]?.count ?? 0) + 1 }
    return out
  })
  route('GET', '/api/book/proposals',{ needs: ['proposals', 2] }, (_a, q) => {
    const s = which(q.query.service), w = `deleted_at IS NULL${s ? ' AND service=?' : ''}`, p = s ? [s] : []
    const x = one(`SELECT COUNT(*) n, SUM(status='Waiting on decision') waiting, SUM(status IN ('Sent','Waiting on decision')) open, SUM(status='Won') won, SUM(status='Lost') lost, COALESCE(SUM(CASE WHEN status IN ('Sent','Waiting on decision') THEN monthly END),0) open_monthly, COALESCE(SUM(CASE WHEN status IN ('Sent','Waiting on decision') THEN one_time END),0) open_once, COALESCE(SUM(CASE WHEN status='Won' THEN monthly END),0) won_monthly, COALESCE(SUM(CASE WHEN status='Won' THEN one_time END),0) won_once, SUM(status IN ('Sent','Waiting on decision') AND decision_by IS NOT NULL AND decision_by<DATE('now')) late FROM proposals WHERE ${w}`, ...p)!
    const won = Number(x.won ?? 0), lost = Number(x.lost ?? 0)
    return {
      service: s, n: Number(x.n), waiting: Number(x.waiting ?? 0), open: Number(x.open ?? 0), won, lost, rate: won + lost ? Math.round((won / (won + lost)) * 100) : null, late: Number(x.late ?? 0),
      open_monthly: Number(x.open_monthly), open_once: Number(x.open_once), won_monthly: Number(x.won_monthly), won_once: Number(x.won_once),
      statuses: by(`SELECT status k, COUNT(*) n, COALESCE(SUM(COALESCE(monthly,0)+COALESCE(one_time,0)),0) total FROM proposals WHERE ${w} GROUP BY status ORDER BY n DESC`, ...p),
      months: by(`SELECT SUBSTR(COALESCE(met_on, sent_on, created_at),1,7) k, COUNT(*) n, SUM(status='Won') total FROM proposals WHERE ${w} GROUP BY 1 ORDER BY 1 DESC LIMIT 12`, ...p).reverse(),
      services: s ? [] : by(`SELECT service k, COUNT(*) n, SUM(status='Won') total FROM proposals WHERE deleted_at IS NULL GROUP BY service ORDER BY n DESC`),
    }
  })
}
