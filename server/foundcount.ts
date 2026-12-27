// Counts kept in memory: what every search found, and how many businesses of each data sheet keep each time zone.
// The pages ask for them all the time, and counting more than a million rows each time held up the whole app (2026-12-22).
// Only a search or a sheet whose rows changed is counted again.
import type { DatabaseSync } from 'node:sqlite'
import { config } from './config.ts'
import { all, database } from './db.ts'
import { inIcl } from './workspace-db.ts'

type Part = { state: string; industry: string; level: string; n: number; phone: number; email: number; person: number; sites: number; moved: number; ready: number; ready_small: number; independent: number }
const kept = new Map<string, Part[]>()
type Zones = Map<string, any[]>
let sheets: Zones | null = null; const stale = new Set<string>()
/** Inside a change that may still be undone, nothing is remembered. */
const settled = () => !(database() as any).isTransaction
/** The database itself says which search changed, whoever writes to it. Every connection needs this. */
export function watchFound(d: DatabaseSync) {
  if (Number(d.prepare("SELECT COUNT(*) n FROM main.sqlite_master WHERE type='table' AND name IN ('found','leads')").get()!.n) < 2) throw new Error('The tables to watch are missing')
  d.function('sheet_changed', (id: any) => { if (id != null && sheets) stale.add(String(id)); return null })
  d.exec(`CREATE TEMP TRIGGER IF NOT EXISTS leads_seen_insert AFTER INSERT ON main.leads BEGIN SELECT sheet_changed(NEW.sheet_id); END;
    CREATE TEMP TRIGGER IF NOT EXISTS leads_seen_update AFTER UPDATE OF sheet_id, deleted_at, state, zip_code, town, phone_norm, email, dm_name, attempts, lead_at, stage, flag ON main.leads BEGIN SELECT sheet_changed(OLD.sheet_id), sheet_changed(NEW.sheet_id); END;
    CREATE TEMP TRIGGER IF NOT EXISTS leads_seen_delete AFTER DELETE ON main.leads BEGIN SELECT sheet_changed(OLD.sheet_id); END;`)
  d.function('found_changed', (id: any) => { kept.delete(String(id)); return null })
  d.exec(`CREATE TEMP TRIGGER IF NOT EXISTS found_seen_insert AFTER INSERT ON main.found BEGIN SELECT found_changed(NEW.find_id); END;
    CREATE TEMP TRIGGER IF NOT EXISTS found_seen_update AFTER UPDATE ON main.found BEGIN SELECT found_changed(NEW.find_id); END;
    CREATE TEMP TRIGGER IF NOT EXISTS found_seen_delete AFTER DELETE ON main.found BEGIN SELECT found_changed(OLD.find_id); END;`)
}
export const forgetFound = () => { kept.clear(); sheets = null; stale.clear(); building = false }
// Counting every sheet at once scans the whole leads table (over a million rows) and, being synchronous, froze the
// whole app for ~2 seconds whenever the cache was cold or many sheets had changed. So the full rebuild now runs a few
// sheets at a time across event-loop ticks (each sheet uses the leads_sheet index, so it is quick), while requests are
// served the counts gathered so far and filled in behind. One sheet on its own is still counted on the spot — it is cheap.
let building = false
function buildAll(read: (id?: string) => Zones) {
  if (building) return; building = true; stale.clear()
  const ids = all('SELECT id FROM sheets WHERE deleted_at IS NULL').map((s) => String(s.id)), base: Zones = sheets ?? (sheets = new Map()), live = new Set(ids)
  for (const k of [...base.keys()]) if (!live.has(k)) base.delete(k)
  let i = 0
  const step = () => {
    try { for (const id of ids.slice(i, i + 8)) { const z = read(id).get(id); if (z) base.set(id, z); else base.delete(id) } } catch { building = false; return }
    i += 8; if (i < ids.length) setImmediate(step); else building = false
  }
  setImmediate(step)
}
/** The zones of every sheet, or of one. The icL workspace has its own calls and stages, so it always counts for itself. */
export function keptZones(read: (id?: string) => Zones, id?: string): Zones {
  if (inIcl() || !settled() || (id && !sheets)) return read(id)
  if (!sheets || (!id && stale.size > 40)) { if (config.test) { stale.clear(); sheets = read() } else buildAll(read) }
  if (!sheets) return new Map()
  if (id) { if (stale.has(id) || !sheets.has(id)) { const z = read(id).get(id); if (z) sheets.set(id, z); else sheets.delete(id); stale.delete(id) } return new Map(sheets.has(id) ? [[id, sheets.get(id)!]] : []) }
  for (const s of [...stale]) { const z = read(s).get(s); if (z) sheets.set(s, z); else sheets.delete(s); stale.delete(s) }
  return sheets
}
function parts(id: string): Part[] {
  let p = kept.get(id); if (!p) { p = all<Part>("SELECT COALESCE(state,'') state, COALESCE(industry,'') industry, COALESCE(level,'') level, COUNT(*) n, SUM(phone<>'') phone, SUM(email<>'') email, SUM(person<>'') person, SUM(web='open') sites, SUM(moved IS NOT NULL) moved, SUM(level<>'Check' AND have IS NULL AND moved IS NULL) ready, SUM(level<>'Check' AND have IS NULL AND moved IS NULL AND chain='') ready_small, SUM(level<>'Check' AND chain='') independent FROM found WHERE find_id=? GROUP BY 1,2,3", id); if (settled()) kept.set(id, p) }
  return p
}
const sum = (p: Part[], k: keyof Part) => p.reduce((n, x) => n + Number(x[k] ?? 0), 0)
/** What one search found. */
export function countsOf(id: string, big = false, client = false) { const p = parts(id); return { total: sum(p, 'n'), moved: sum(p, 'moved'), confirmed: sum(p.filter((x) => x.level === 'Confirmed'), 'n'), ready: client ? (big ? sum(p.filter(x=>x.level!=='Check'),'n') : sum(p,'independent')) : sum(p, big ? 'ready' : 'ready_small') } }
/** What all searches found together, for the totals and the charts. */
export function countsOfAll(includePrivate = true) {
  const found = { n: 0, phone: 0, email: 0, person: 0, confirmed: 0, moved: 0, sites: 0 }, by = { state: new Map<string, number>(), industry: new Map<string, number>(), level: new Map<string, number>(), day: new Map<string, number>() }, add = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n)
  for (const f of all('SELECT id, substr(created_at,1,10) day FROM finds WHERE ?=1 OR (zip_codes IS NULL AND prepared_for IS NULL)',includePrivate?1:0)) for (const x of parts(f.id)) { const n = Number(x.n); found.n += n; for (const k of ['phone', 'email', 'person', 'moved', 'sites'] as const) found[k] += Number(x[k] ?? 0); if (x.level === 'Confirmed') found.confirmed += n; if (x.state) add(by.state, x.state, n); add(by.industry, x.industry, n); add(by.level, x.level, n); add(by.day, f.day, n) }
  const list = (m: Map<string, number>) => [...m].map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n)
  return { found, states: list(by.state), kinds: list(by.industry), levels: list(by.level), days: [...by.day].map(([k, n]) => ({ k, n })).sort((a, b) => (a.k < b.k ? -1 : 1)).slice(-30) }
}
/** After a start, the counts are read one search at a time, so the first person to open the page does not wait for all of them. */
export function readAhead() { const ids = all('SELECT id FROM finds ORDER BY created_at DESC').map((f) => f.id as string); const step = () => { const id = ids.shift(); if (!id) return; try { parts(id) } catch { return } setTimeout(step, 40).unref() }; setTimeout(step, 5000).unref() }
