// The nationwide chain check (Ola, December 21, 2026). The scraper counts a company's locations one state at a time, so a national company
// with only a few offices in each state got through: 443 rows of Tax Defense Network, Toro Taxes, Paramount Tax and others reached the bookkeeper sheets.
// After every search, each website is counted again across every search ever run. Nothing is deleted: rows not yet moved are marked as a chain
// (so they stay out of the sheets, and the Chains tab shows them), and rows already in a sheet get a flag saying why.
import { all, now, run, tx } from './db.ts'
import { flat, siteOf } from './finder-worker.ts'

/** Hosts that many unrelated businesses list as their website: they say nothing about who owns a business. */
const SHARED_HOST = /(^|\.)(facebook|instagram|linkedin|linktr|yelp|google|goo|wixsite|thryv|vagaro|square|squareup|godaddysites|weebly|wordpress|blogspot|yahoo|mapquest|bbb|yellowpages|manta|business)\.(com|site|ee|gl|org|site)$/
export const siteKeyOf = (u: unknown) => { const s = siteOf(u); return s && !SHARED_HOST.test(s) ? s : '' }
export const nameKeyOf = (n: unknown) => flat(n).slice(0, 6)

/** A website counts as a national company when it has at least 6 locations, spread over at least 3 states, and one name covers at least half of them.
 *  The name rule keeps out directory pages (a QuickBooks or PTIN listing) that many different firms point to. */
export const NATIONAL = { places: 6, states: 3, share: 0.5 }
export type Spread = { places: number; states: number; share: number }
type Seen = { site: string; state: string; phone: string; town: string; nk: string }

/** Counts each website's locations, states and most common name. A location is a phone number, or the town when there is no phone. */
export function spreadOf(rows: Seen[]): Map<string, Spread> {
  const by = new Map<string, Map<string, Seen>>()
  for (const r of rows) { if (!r.site) continue; const place = r.phone || `${String(r.town ?? '').toLowerCase()}|${r.state}`; const m = by.get(r.site) ?? new Map<string, Seen>(); if (!m.has(place)) m.set(place, r); by.set(r.site, m) }
  const out = new Map<string, Spread>()
  for (const [site, m] of by) { const l = [...m.values()], names = new Map<string, number>(); for (const r of l) names.set(r.nk, (names.get(r.nk) ?? 0) + 1); out.set(site, { places: l.length, states: new Set(l.map((r) => r.state)).size, share: Math.max(...names.values()) / l.length }) }
  return out
}
export const isNational = (s: Spread | undefined) => !!s && s.places >= NATIONAL.places && s.states >= NATIONAL.states && s.share >= NATIONAL.share
export const nationalWhy = (s: Spread) => `National company: ${s.places} locations in ${s.states} states`

/** Runs after a search. Gives this search's rows their website and name keys, then marks every national company it finds, in this search and in earlier ones. */
export function checkNational(findId: string): { sites: number; marked: number; flagged: number } {
  // The keys are saved with each row; only rows whose website the deeper dive changed are written again, so a big search finishes without a pause.
  const mine = all<{ k: number; website: string; business_name: string; site: string | null; nk: string | null }>('SELECT k, website, business_name, site, nk FROM found WHERE find_id=?', findId)
  tx(() => { for (const r of mine) { const s = siteKeyOf(r.website), n = nameKeyOf(r.business_name); if (s !== r.site || n !== r.nk) run('UPDATE found SET site=?, nk=? WHERE find_id=? AND k=?', s, n, findId, r.k) } })
  const sites = [...new Set(mine.map((r) => siteKeyOf(r.website)).filter(Boolean))], found: string[] = []
  for (let i = 0; i < sites.length; i += 400) { const part = sites.slice(i, i + 400), spread = spreadOf(all<Seen>(`SELECT site, state, phone, town, nk FROM found WHERE site IN (${part.map(() => '?').join(',')})`, ...part)); for (const [s, x] of spread) if (isNational(x)) found.push(s) }
  let marked = 0, flagged = 0; const at = now(), day = at.slice(0, 10)
  for (const site of found) {
    const spread = spreadOf(all<Seen>('SELECT site, state, phone, town, nk FROM found WHERE site=?', site)).get(site)!, why = nationalWhy(spread)
    tx(() => {
      marked += run("UPDATE found SET chain=? WHERE site=? AND COALESCE(chain,'')='' AND moved IS NULL", why, site)
      // Rows moved into a sheet before the company showed up in enough states: flagged, never deleted, so a person decides.
      for (const r of all<{ moved: string; phone: string }>("SELECT DISTINCT moved, phone FROM found WHERE site=? AND moved IS NOT NULL AND phone<>''", site)) flagged += run("UPDATE leads SET flag=?, updated_at=? WHERE sheet_id=? AND phone_norm=? AND deleted_at IS NULL AND COALESCE(flag,'')=''", `${why} (${site}). Found by the nationwide chain check on ${day}.`, at, r.moved, r.phone)
    })
  }
  return { sites: found.length, marked, flagged }
}

/** Once, in small steps: earlier searches get their website and name keys, so the next search can count them. One search at a time, so the site never waits. */
export function fillKeys(findId: string, step = 1500) {
  const rows = all<{ k: number; website: string; business_name: string }>('SELECT k, website, business_name FROM found WHERE find_id=? AND site IS NULL LIMIT ?', findId, step)
  tx(() => { for (const r of rows) run('UPDATE found SET site=?, nk=? WHERE find_id=? AND k=?', siteKeyOf(r.website), nameKeyOf(r.business_name), findId, r.k) })
  return rows.length
}
