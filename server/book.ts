// The numbers above the client and proposal lists: one service at a time (website, ads, virtual assistants), or all of them.
// Inside the icL profile these read icL's own clients and proposals; in Omira, Omira's.
import { all, one } from './db.ts'
import type { Route } from './http.ts'
import { level } from './auth.ts'
import { SERVICES, US_STATES } from '../shared/schema.ts'
import { AppError } from './config.ts'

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
  // Address search for proposals: OpenStreetMap through Photon, free and open source. Only the words typed are sent, nothing about the client.
  const ABBR = Object.fromEntries(Object.entries(US_STATES).map(([k, v]) => [v.toLowerCase(), k])), seen = new Map<string, { at: number; rows: any[] }>()
  route('GET', '/api/places/search', { needs: ['proposals', 1], quiet: true }, async (_a, q) => {
    const text = String(q.query.q ?? '').trim().slice(0, 160); if (text.length < 3) return { rows: [] }
    const near = /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(q.query.near ?? '') ? q.query.near!.split(',') : null, key = `${text.toLowerCase()}|${near ?? ''}`, hit = seen.get(key); if (hit && Date.now() - hit.at < 3_600_000) return { rows: hit.rows }
    const ask = async (words: string, at?: string[] | null, close?: boolean) => { const u = new URL('https://photon.komoot.io/api/'); u.searchParams.set('q', words); u.searchParams.set('limit', '10'); u.searchParams.set('lang', 'en'); u.searchParams.set('bbox', '-170,17,-64,72'); if (at) { u.searchParams.set('lat', at[0]!); u.searchParams.set('lon', at[1]!) } if (close) { u.searchParams.set('zoom', '12'); u.searchParams.set('location_bias_scale', '0.1') }
      const r = await fetch(u, { headers: { 'user-agent': 'OMIRA DATA proposals (omiradata.com)' }, signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error(String(r.status)); return ((await r.json()).features ?? []).filter((f: any) => f.properties?.countrycode === 'US') }
    let found: any[]; try { found = await ask(text, near)
      // A business name and a town ("McDonald's Monmouth Junction"): the best match first, then the same business nearby.
      const top = found[0]?.properties; if (top?.name && !['place', 'highway', 'boundary'].includes(top.osm_key) && found.length < 6) { const c = found[0].geometry.coordinates, more = await ask(top.name, [String(c[1]), String(c[0])], true).catch(() => []), has = new Set(found.map((f: any) => f.geometry.coordinates.join())); for (const f of more) if (!has.has(f.geometry.coordinates.join())) found.push(f) }
    } catch { throw new AppError(503, 'places', 'The address search is not answering right now. Type the address by hand, or try again in a minute.') }
    const rows = found.slice(0, 12).map((f: any) => { const p = f.properties, street = [p.housenumber, p.street].filter(Boolean).join(' '), town = p.city ?? p.town ?? p.village ?? p.district ?? p.county ?? '', state = ABBR[String(p.state ?? '').toLowerCase()] ?? '', name = p.name && p.name !== street ? p.name : ''
      return { name, address: street, town, state, zip: p.postcode ?? '', lat: Number(Number(f.geometry.coordinates[1]).toFixed(6)), lon: Number(Number(f.geometry.coordinates[0]).toFixed(6)), kind: String(p.osm_value ?? '').replace(/_/g, ' ') } })
    if (seen.size > 500) seen.clear(); seen.set(key, { at: Date.now(), rows }); return { rows }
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
    // A proposal's month is when it was sent, or when it was made if it was never sent.
    const Q = `SUBSTR(COALESCE(sent_on, met_on, created_at),1,7)`, mo = /^\d{4}-\d\d$/.test(q.query.month ?? '') ? q.query.month! : new Date().toISOString().slice(0, 7)
    const s = which(q.query.service), w = `deleted_at IS NULL${s ? ' AND service=?' : ''}`, p = s ? [s] : []
    const x = one(`SELECT COUNT(*) n, SUM(status='Waiting on decision') waiting, SUM(status IN ('Sent','Waiting on decision')) open, SUM(status='Won') won, SUM(status='Lost') lost, COALESCE(SUM(CASE WHEN status IN ('Sent','Waiting on decision') THEN monthly END),0) open_monthly, COALESCE(SUM(CASE WHEN status IN ('Sent','Waiting on decision') THEN one_time END),0) open_once, COALESCE(SUM(CASE WHEN status='Won' THEN monthly END),0) won_monthly, COALESCE(SUM(CASE WHEN status='Won' THEN one_time END),0) won_once, SUM(status IN ('Sent','Waiting on decision') AND decision_by IS NOT NULL AND decision_by<DATE('now')) late, SUM(status NOT IN ('Won','Lost')) pipe, COALESCE(SUM(CASE WHEN status NOT IN ('Won','Lost') THEN monthly END),0) pipe_monthly, COALESCE(SUM(CASE WHEN status='Lost' THEN monthly END),0) lost_monthly, SUM(${Q}=?) month_n, COALESCE(SUM(CASE WHEN ${Q}=? THEN monthly END),0) month_monthly, SUM(${Q}=? AND status='Won') month_won, COALESCE(SUM(CASE WHEN ${Q}=? AND status='Won' THEN monthly END),0) month_won_monthly, AVG(CASE WHEN monthly>0 THEN monthly END) avg_monthly FROM proposals WHERE ${w}`, ...[mo, mo, mo, mo], ...p)!
    const won = Number(x.won ?? 0), lost = Number(x.lost ?? 0)
    return {
      service: s, n: Number(x.n), waiting: Number(x.waiting ?? 0), open: Number(x.open ?? 0), won, lost, rate: won + lost ? Math.round((won / (won + lost)) * 100) : null, late: Number(x.late ?? 0),
      month: mo, pipe: Number(x.pipe ?? 0), pipe_monthly: Number(x.pipe_monthly), lost_monthly: Number(x.lost_monthly), month_n: Number(x.month_n ?? 0), month_monthly: Number(x.month_monthly), month_won: Number(x.month_won ?? 0), month_won_monthly: Number(x.month_won_monthly), avg_monthly: x.avg_monthly === null ? null : Math.round(Number(x.avg_monthly)),
      quoted: all(`SELECT ${Q} k, COUNT(*) n, COALESCE(SUM(monthly),0) quoted, COALESCE(SUM(CASE WHEN status='Won' THEN monthly END),0) won FROM proposals WHERE ${w} GROUP BY 1 ORDER BY 1 DESC LIMIT 12`, ...p).reverse().map((r) => ({ k: r.k ?? 'Not set', n: Number(r.n), quoted: Number(r.quoted), won: Number(r.won) })),
      biggest: all(`SELECT id, name, status, monthly, decision_by FROM proposals WHERE ${w} AND status NOT IN ('Won','Lost') AND monthly>0 ORDER BY monthly DESC LIMIT 8`, ...p),
      open_monthly: Number(x.open_monthly), open_once: Number(x.open_once), won_monthly: Number(x.won_monthly), won_once: Number(x.won_once),
      statuses: by(`SELECT status k, COUNT(*) n, COALESCE(SUM(COALESCE(monthly,0)+COALESCE(one_time,0)),0) total FROM proposals WHERE ${w} GROUP BY status ORDER BY n DESC`, ...p),
      months: by(`SELECT SUBSTR(COALESCE(met_on, sent_on, created_at),1,7) k, COUNT(*) n, SUM(status='Won') total FROM proposals WHERE ${w} GROUP BY 1 ORDER BY 1 DESC LIMIT 12`, ...p).reverse(),
      services: s ? [] : by(`SELECT service k, COUNT(*) n, SUM(status='Won') total FROM proposals WHERE deleted_at IS NULL GROUP BY service ORDER BY n DESC`),
    }
  })
}
