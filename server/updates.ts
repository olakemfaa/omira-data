// Sheet updates started together (every sheet, one state, one industry, or one sheet) form one run.
// Every change an update makes to a business is written down, and when the last sheet of the run is done
// the person who started it is told, with a report of all the new data.
import { all, insert, json, now, one, run, update, uuid } from './db.ts'
import { csv, sendFile, type Route } from './http.ts'
import { log, notFound } from './config.ts'
import { notify } from './notify.ts'
import { countsOf } from './foundcount.ts'

export type Kind = 'added' | 'filled' | 'phone' | 'closed' | 'missing'
/** What each kind of change is called on the report. */
export const KINDS: Record<Kind, string> = { added: 'New business', filled: 'Details filled in', phone: 'Another phone number', closed: 'May have closed', missing: 'Not found again' }
/** The fields the report counts, with their names. */
export const FIELDS: Record<string, string> = { phone: 'Phone', email: 'Email', dm_name: 'DM name', dm_title: 'DM title', website: 'Website', facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn', address: 'Address', zip_code: 'ZIP code', town: 'Town', email_others: 'Other emails', dm_others: 'Other names', phone_others: 'Other phones' }

export function newRun(by: string | null, title: string, scope: string, kind: 'update' | 'list' | 'send' = 'update') { const id = uuid(); insert('update_runs', { id, title, scope, kind, created_by: by, created_at: now() }); return id }
export function dropRun(id: string) { if (!one('SELECT 1 x FROM finds WHERE run_id=?', id)) run('DELETE FROM update_runs WHERE id=?', id) }

/** Writes down one change an update made. Empty values are left out. */
export function change(f: { id: string; run_id?: string | null; sheet_id: string }, lead: { id: string; business_name?: string | null }, kind: Kind, fields: Record<string, any> = {}) {
  const keep = Object.fromEntries(Object.entries(fields).filter(([k, v]) => k in FIELDS && v !== null && v !== undefined && String(v).trim() !== ''))
  insert('update_changes', { run_id: f.run_id ?? null, find_id: f.id, sheet_id: f.sheet_id, lead_id: lead.id, kind, business: lead.business_name ?? '', fields: Object.keys(keep).length ? JSON.stringify(keep) : null, at: now() })
}

/** The totals of a run: businesses, and each kind of detail that is new. */
export function totals(runId: string) {
  const L = all<{ kind: Kind; fields: string | null }>('SELECT kind, fields FROM update_changes WHERE run_id=?', runId), o: Record<string, number> = { added: 0, filled: 0, phone: 0, closed: 0, missing: 0, emails: 0, names: 0, phones: 0, websites: 0, socials: 0, addresses: 0, others: 0 }
  for (const c of L) {
    o[c.kind] = (o[c.kind] ?? 0) + 1; const f = json<Record<string, string>>(c.fields, {})
    if (f.email) o.emails!++; if (f.dm_name) o.names!++; if (f.phone) o.phones!++; if (f.website) o.websites!++; if (f.address) o.addresses!++
    o.socials! += ['facebook', 'instagram', 'linkedin'].filter((k) => f[k]).length; o.others! += ['email_others', 'dm_others', 'phone_others'].filter((k) => f[k]).length
  }
  return o
}

/** A search from a list that is over and waits for somebody to send it. */
const WAITS = "(COALESCE(hold,0)=1 AND state IN ('Done','Failed','Stopped') AND COALESCE(deeper,0)=0)"
/** Once every sheet of the run is done, the run is closed and its starter is told what it found. */
export function closeRun(runId?: string | null) {
  if (!runId) return; const r = one('SELECT * FROM update_runs WHERE id=?', runId); if (!r || r.done_at) return
  const s = one(`SELECT COUNT(*) n, SUM(merged IS NOT NULL OR ${WAITS}) done, SUM(${WAITS}) held, SUM(COALESCE(hold,0)=1 AND state<>'Done') lost FROM finds WHERE run_id=?`, runId)!; if (!Number(s.n) || Number(s.done) < Number(s.n)) return
  const t = totals(runId), failed = all('SELECT merged FROM finds WHERE run_id=?', runId).filter((x) => json<any>(x.merged, {}).error).length + Number(s.lost ?? 0)
  update('update_runs', runId, { done_at: now(), totals: JSON.stringify({ ...t, sheets: Number(s.n), failed }) })
  // A list that waits to be sent: say so, and how much is ready.
  if (Number(s.held)) { const ready = all("SELECT id, big FROM finds WHERE run_id=? AND state='Done'", runId).reduce((n, f) => n + countsOf(f.id, !!f.big).ready, 0); try { notify(r.created_by, { title: `${r.title} finished`, body: ready ? `${ready.toLocaleString('en-US')} ${ready === 1 ? 'business is' : 'businesses are'} ready. Open the lead scraper to send them all to their sheets.` : 'Nothing new was found.', link: '/data/finder', kind: 'sales' }) } catch (e) { log('warn', 'scrape list notice', { error: String(e).slice(0, 200) }) } return }
  const bits = [[t.added, 'new business', 'new businesses'], [t.emails, 'new email', 'new emails'], [t.names, 'new DM name', 'new DM names'], [t.phones, 'new phone number', 'new phone numbers']].filter(([n]) => Number(n) > 0).map(([n, a, b]) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? a : b}`)
  try { notify(r.created_by, { title: `${r.title} finished`, body: `${bits.length ? bits.join(', ') : 'Nothing new'} ${r.kind === 'list' || r.kind === 'send' ? `from ${s.n} ${Number(s.n) === 1 ? 'search' : 'searches'}` : `in ${s.n} ${Number(s.n) === 1 ? 'sheet' : 'sheets'}`}${failed ? `; ${failed} did not finish` : ''}. Open the report to see all of it.`, link: `/data/updates/${runId}`, kind: 'sales' }) } catch (e) { log('warn', 'update report notice', { error: String(e).slice(0, 200) }) }
}

const sheetsOf = (runId: string) => all(`SELECT f.id, f.sheet_id, f.title, f.state, f.merged, f.site_done, f.site_total, s.name, s.state us, s.industry FROM finds f LEFT JOIN sheets s ON s.id=f.sheet_id WHERE f.run_id=? ORDER BY s.state, s.name`, runId).map((x) => { const m = json<any>(x.merged, null); return { id: x.sheet_id, name: x.name ?? (x.sheet_id ? 'Deleted sheet' : x.title), state: x.us, industry: x.industry, step: m ? (m.error ? 'Did not finish' : 'Done') : x.state, error: m?.error ?? null, ...(m && !m.error ? { added: m.added, filled: m.filled, phones: m.phones, closed: m.closed, missing: m.missing, found: m.found } : {}), progress: x.site_total ? Math.round((x.site_done / x.site_total) * 100) : null } })
/** The lists somebody lined up in the lead scraper: how far each one is, and what every search on it did. */
export function lists() {
  const R = all("SELECT * FROM update_runs WHERE kind IN ('list','send') AND (done_at IS NULL OR done_at>?) ORDER BY created_at DESC LIMIT 5", new Date(Date.now() - 2 * 864e5).toISOString()); if (!R.length) return []
  const took = one("SELECT AVG(s) s, COUNT(*) n FROM (SELECT seconds+COALESCE(json_extract(deep,'$.seconds'),0) s FROM finds WHERE state='Done' AND seconds>0 ORDER BY finished_at DESC LIMIT 30)")!
  return R.map((r) => {
    const items = all(`SELECT f.id, f.title, f.state, f.site_done, f.site_total, f.sheet_id, f.merged, f.error why, ${WAITS.replace(/\b(hold|state|deeper)\b/g, 'f.$1')} held, s.name sheet FROM finds f LEFT JOIN sheets s ON s.id=f.sheet_id AND s.deleted_at IS NULL WHERE f.run_id=? ORDER BY f.created_at, f.rowid`, r.id).map(({ merged, why, held, ...x }) => { const m = json<any>(merged, null); return { ...x, found: countsOf(x.id).total, over: !!m || !!held, held: !!held && !m, sending: !m && !held && x.state === 'Done', error: m?.error ?? (held && x.state !== 'Done' ? why || 'The search stopped before it finished.' : null), added: m?.added ?? null, same: m?.same ?? null, filled: m?.filled ?? null, elsewhere: m?.elsewhere ?? null, removed: m?.removed ?? null } })
    const over = items.filter((x) => x.over), left = items.length - over.length, sum = (k: string) => over.reduce((n, x: any) => n + Number(x[k] ?? 0), 0)
    return { id: r.id, title: r.title, kind: r.kind, held: items.some((x) => x.held), at: r.created_at, done_at: r.done_at, n: items.length, done: over.filter((x) => !x.error).length, failed: over.filter((x) => x.error).length, waiting: items.filter((x) => !x.over && x.state === 'Waiting').length, left, added: sum('added'), same: sum('same'), elsewhere: sum('elsewhere'), removed: sum('removed'), found: items.reduce((n, x: any) => n + Number(x.found), 0), minutes: left && r.kind === 'list' && Number(took.n) >= 5 ? Math.max(1, Math.round((left * Number(took.s)) / 4 / 60)) : null, items }
  })
}
const summary = (r: any) => { const s = one('SELECT COUNT(*) n, SUM(merged IS NOT NULL) done FROM finds WHERE run_id=?', r.id)!; return { id: r.id, title: r.title, scope: r.scope, kind: r.kind ?? 'update', at: r.created_at, done_at: r.done_at, sheets: Number(s.n), finished: Number(s.done ?? 0), totals: r.totals ? json<any>(r.totals, {}) : totals(r.id) } }

export function updateRoutes(route: Route) {
  const N = { needs: ['sheets', 2] as ['sheets', 2] }
  route('GET', '/api/sheet-updates', N, () => ({ rows: all('SELECT * FROM update_runs r WHERE NOT EXISTS (SELECT 1 FROM finds f WHERE f.run_id=r.id AND f.hold=1) ORDER BY r.created_at DESC LIMIT 30').map(summary) }))
  route('GET', '/api/sheet-updates/:id', N, (_a, q) => {
    const r = one('SELECT * FROM update_runs WHERE id=?', q.params.id); if (!r) throw notFound('That update')
    const kind = q.query.kind && q.query.kind in KINDS ? q.query.kind : null, w = `c.run_id=?${kind ? ' AND c.kind=?' : ''}${q.query.sheet ? ' AND c.sheet_id=?' : ''}`, p = [r.id, ...(kind ? [kind] : []), ...(q.query.sheet ? [q.query.sheet] : [])]
    const fields: Record<string, number> = {}; for (const c of all<{ fields: string }>('SELECT fields FROM update_changes WHERE run_id=? AND fields IS NOT NULL', r.id)) for (const k of Object.keys(json(c.fields, {}))) fields[k] = (fields[k] ?? 0) + 1
    return {
      ...summary(r), sheets: sheetsOf(r.id), fields: Object.entries(fields).map(([k, n]) => ({ k: FIELDS[k] ?? k, n })).sort((a, b) => b.n - a.n),
      kinds: all<{ k: Kind; n: number }>('SELECT kind k, COUNT(*) n FROM update_changes WHERE run_id=? GROUP BY kind', r.id).map((x) => ({ key: x.k, k: KINDS[x.k], n: x.n })),
      count: Number(one(`SELECT COUNT(*) n FROM update_changes c WHERE ${w}`, ...p)!.n),
      changes: all(`SELECT c.lead_id, c.kind, c.business, c.fields, c.sheet_id, s.name sheet FROM update_changes c LEFT JOIN sheets s ON s.id=c.sheet_id WHERE ${w} ORDER BY s.name, c.kind, c.business LIMIT 2000`, ...p).map((c) => ({ ...c, what: KINDS[c.kind as Kind], fields: Object.entries(json<Record<string, string>>(c.fields, {})).map(([k, v]) => ({ k: FIELDS[k] ?? k, v })) })),
    }
  })
  route('GET', '/api/sheet-updates/:id/csv', { needs: ['sheets', 4], about: 'Downloaded an update report', kind: 'download' }, (_a, q) => {
    const r = one('SELECT * FROM update_runs WHERE id=?', q.params.id); if (!r) throw notFound('That update')
    const rows = all('SELECT c.kind, c.business, c.fields, s.name sheet FROM update_changes c LEFT JOIN sheets s ON s.id=c.sheet_id WHERE c.run_id=? ORDER BY s.name, c.kind, c.business', r.id).flatMap((c) => { const f = Object.entries(json<Record<string, string>>(c.fields, {})); return f.length ? f.map(([k, v]) => [c.sheet, c.business, KINDS[c.kind as Kind], FIELDS[k] ?? k, v]) : [[c.sheet, c.business, KINDS[c.kind as Kind], '', '']] })
    return sendFile(q.reply, csv([['Sheet', 'Business', 'What happened', 'Detail', 'New value'], ...rows]), 'text/csv', { download: `${r.title} report.csv` })
  })
}
