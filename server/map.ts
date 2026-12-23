// The Omira map. Every business is counted here, in the server's memory, so a phone gets a few hundred bubbles instead of 700,000 pins.
import { createRequire } from 'node:module'
import { z } from 'zod'
import { AppError, notFound } from './config.ts'
import { all, count, now, one, tx, update } from './db.ts'
import { level, need, part, type Actor } from './auth.ts'
import { atWork, LAT, LON, type Area } from './call-work.ts'
import { save } from './crud.ts'
import { findTown, rowZone, zoneOf } from './geo.ts'
import { csv, sendFile, type Route } from './http.ts'
import { boxOf, KINDS, readAsk, STATES } from './kinds.ts'
import { today } from './time.ts'
import { inIcl } from './workspace-db.ts'
import { byKey } from '../shared/schema.ts'
import { zoneName } from '../shared/zones.ts'

const zips = createRequire(import.meta.url)('zipcodes')
const PHONE = 1, EMAIL = 2, DM = 4, SITE = 8, LEAD = 16
/** How far we are with a business. The order is also the order of the colors on the map. */
export const PROGRESS = ['Not called yet', 'Called', 'Said yes to something', 'Meeting booked', 'Do not call'] as const
const YES = new Set(['Interested', 'Callback requested', 'Email requested']), BOOKED = new Set(['Meeting booked', 'Proposal sent', 'Negotiation', 'Won'])
/** Every name is kept once, and each business only keeps its number. */
class Names { list: string[] = []; at = new Map<string, number>(); id(v: any) { const s = String(v ?? '').trim(); let n = this.at.get(s); if (n === undefined) { n = this.list.length; this.at.set(s, n); this.list.push(s) } return n } }
type Index = { at: number; n: number; row: Int32Array; lat: Float32Array; lon: Float32Array; x: Float32Array; y: Float32Array; bits: Uint8Array; prog: Uint8Array; good: Uint8Array; state: Uint16Array; tz: Uint8Array; stage: Uint16Array; ind: Uint16Array; sheet: Uint16Array; town: Int32Array; states: Names; tzs: Names; stages: Names; inds: Names; sheets: Names; towns: Names; text: Buffer; from: Int32Array; off: { leads: number; data: number } }
/** The icL side sees the same contacts through its own calls, so there each business is looked up by its id. */
const src = () => (inIcl() ? { from: 'main.leads m JOIN leads l ON l.id=m.id', r: 'm.rowid' } : { from: 'leads l', r: 'l.rowid' })
const kept = new Map<string, Index>(), building = new Map<string, Promise<Index>>()
const breathe = () => new Promise<void>((r) => setImmediate(r))
const mercY = (lat: number) => { const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) }

/** Reads all businesses once, a few thousand at a time, so the app keeps answering everybody meanwhile. */
async function build(): Promise<Index> {
  const top = one('SELECT MAX(rowid) m FROM main.leads')?.m ?? 0, size = count('SELECT COUNT(*) n FROM leads WHERE deleted_at IS NULL AND lat IS NOT NULL AND lon IS NOT NULL') + 2000
  const I: Index = { at: Date.now(), n: 0, row: new Int32Array(size), lat: new Float32Array(size), lon: new Float32Array(size), x: new Float32Array(size), y: new Float32Array(size), bits: new Uint8Array(size), prog: new Uint8Array(size), good: new Uint8Array(size), state: new Uint16Array(size), tz: new Uint8Array(size), stage: new Uint16Array(size), ind: new Uint16Array(size), sheet: new Uint16Array(size), town: new Int32Array(size), states: new Names(), tzs: new Names(), stages: new Names(), inds: new Names(), sheets: new Names(), towns: new Names(), text: Buffer.alloc(0), from: new Int32Array(size), off: { leads: 0, data: 0 } }
  const texts: Buffer[] = [], S = src(); let len = 0
  for (let a = 0; a <= top; a += 6000) {
    const L = all<any>(`SELECT ${S.r} r, l.lat, l.lon, l.business_name b, l.state, l.industry, l.sheet_id, l.town, l.zip_code, l.stage, l.last_outcome o, COALESCE(l.attempts,0) tries, l.last_called_at called, COALESCE(l.do_not_call,0) dnc, COALESCE(l.quality,0) q, l.lead_at IS NOT NULL lead, COALESCE(l.phone_norm,'')<>'' p, COALESCE(l.email,'')<>'' e, COALESCE(l.dm_name,'')<>'' d, COALESCE(l.website,'')<>'' w FROM ${S.from} WHERE ${S.r}>? AND ${S.r}<=? AND l.deleted_at IS NULL`, a, a + 6000)
    for (const l of L) {
      if (l.lat === null || l.lon === null) { I.off[l.lead ? 'leads' : 'data']++; continue }
      const i = I.n; if (i >= size) break; I.n++
      I.row[i] = l.r; I.lat[i] = l.lat; I.lon[i] = l.lon; I.x[i] = (l.lon + 180) / 360; I.y[i] = mercY(l.lat)
      I.bits[i] = (l.p ? PHONE : 0) | (l.e ? EMAIL : 0) | (l.d ? DM : 0) | (l.w ? SITE : 0) | (l.lead ? LEAD : 0); I.good[i] = Math.max(0, Math.min(100, l.q))
      I.prog[i] = l.dnc ? 4 : BOOKED.has(l.stage) || l.o === 'Meeting booked' ? 3 : YES.has(l.o) || l.stage === 'Interested' || l.stage === 'Qualified' ? 2 : l.tries > 0 || l.called ? 1 : 0
      const st = String(l.state ?? '').trim().toUpperCase(); I.state[i] = I.states.id(st); I.tz[i] = I.tzs.id(zoneOf(l.state, l.zip_code, l.town)); I.stage[i] = I.stages.id(l.stage); I.ind[i] = I.inds.id(l.industry); I.sheet[i] = I.sheets.id(l.sheet_id); I.town[i] = I.towns.id(String(l.town ?? '').trim() ? `${String(l.town).trim()}, ${st}` : '')
      const t = Buffer.from(String(l.b ?? '').toLowerCase().replace(/\n/g, ' ') + '\n'); I.from[i] = len; len += t.length; texts.push(t)
    }
    await breathe()
  }
  I.text = Buffer.concat(texts, len); return I
}
/** Small lists are read again every time. Big ones are read again behind the scenes once they are a few minutes old. */
async function index(): Promise<Index> {
  const k = inIcl() ? 'icl' : 'omira', have = kept.get(k), old = have ? Date.now() - have.at : Infinity
  if (have && old < (have.n < 20_000 ? 0 : 240_000)) return have
  let p = building.get(k); if (!p) { p = build().then((I) => { kept.set(k, I); return I }).finally(() => building.delete(k)); building.set(k, p); p.catch(() => undefined) }
  return have && have.n >= 20_000 ? have : p
}
export const forgetMap = () => { kept.clear() }

// ---------- what to show ----------
type Q = Record<string, string | undefined>
const nums = (v: string | undefined, n: number) => { const l = String(v ?? '').split(',').map(Number); return l.length === n && l.every(Number.isFinite) ? l : null }
const many = (v: string | undefined) => String(v ?? '').split('|').map((s) => s.trim()).filter(Boolean)
/** Miles, on a flat piece of map. Good enough for the few hundred miles a circle can have, and the same sum the dialer uses. */
const near = (lat: number, lon: number, miles: number) => { const k = Math.cos((lat * Math.PI) / 180) * LON, r = miles * miles; return (a: number, b: number) => { const y = (a - lat) * LAT, x = (b - lon) * k; return x * x + y * y <= r } }
function sift(I: Index, a: Actor, q: Q, box: number[] | null) {
  const want = new Set((q.layers ?? 'leads,data').split(',')), leads = want.has('leads') && part(a, 'map.leads') === 3, data = want.has('data') && part(a, 'map.data') === 3
  const pick = (n: Names, l: string[], fold = false) => { if (!l.length) return null; const s = new Uint8Array(n.list.length), w = new Set(l.map((x) => (fold ? x.toLowerCase() : x))); n.list.forEach((x, i) => { if (w.has(fold ? x.toLowerCase() : x)) s[i] = 1 }); return s }
  const st = pick(I.states, many(q.state)), ind = pick(I.inds, many(q.industry), true), sh = pick(I.sheets, many(q.sheet)), sg = pick(I.stages, many(q.stage)), tw = pick(I.towns, many(q.town), true), tz = q.now === '1' ? Uint8Array.from(I.tzs.list, (x) => (atWork(x) ? 1 : 0)) : pick(I.tzs, many(q.tz))
  const has = new Set(String(q.has ?? '').split(',')); if (q.phone === '1') has.add('phone'); let must = 0, not = 0; if (has.has('phone')) must |= PHONE; if (has.has('email')) must |= EMAIL; if (has.has('dm')) must |= DM; if (has.has('site')) must |= SITE; if (has.has('nosite')) not |= SITE; if (has.has('noemail')) not |= EMAIL
  const call = q.call, cl = nums(q.circle, 3), inside = cl ? near(cl[0]!, cl[1]!, Math.min(500, Math.max(1, cl[2]!))) : null, [w, s, e, n] = box ?? [0, 0, 0, 0]
  return (i: number) => {
    const b = I.bits[i]!; if (b & LEAD ? !leads : !data) return false
    if ((b & must) !== must || b & not) return false
    if (st && !st[I.state[i]!]) return false; if (ind && !ind[I.ind[i]!]) return false; if (sh && !sh[I.sheet[i]!]) return false; if (sg && !sg[I.stage[i]!]) return false; if (tz && !tz[I.tz[i]!]) return false; if (tw && !tw[I.town[i]!]) return false
    const p = I.prog[i]!; if (call === 'new' ? p !== 0 : call === 'called' ? p === 0 || p === 4 : call === 'yes' ? p !== 2 && p !== 3 : call === 'booked' ? p !== 3 : false) return false
    const la = I.lat[i]!, lo = I.lon[i]!; if (box && (la < s! || la > n! || lo < w! || lo > e!)) return false
    return inside ? inside(la, lo) : true
  }
}
const ranked = (n: Names, c: Uint32Array, extra?: Uint32Array, max = 60) => { const out: { k: string; n: number; x?: number }[] = []; c.forEach((v, i) => { if (v) out.push({ k: n.list[i] || 'Not given', n: v, ...(extra ? { x: extra[i]! } : {}) }) }); return out.sort((a, b) => b.n - a.n).slice(0, max) }
const allowed = (a: Actor) => { if (part(a, 'map.leads') !== 3 && part(a, 'map.data') !== 3) throw new AppError(403, 'denied', 'You cannot see the businesses on the map.') }
const boxed = (q: Q) => { const b = nums(q.box, 4); return b && b[2]! - b[0]! < 300 ? b : null }
const COLS = 'l.id, l.business_name, l.town, l.state, l.zip_code, l.phone, l.email, l.website, l.dm_name, l.dm_title, l.industry, l.stage, l.last_outcome, l.attempts, l.last_called_at, l.lead_at, l.sheet_id, l.do_not_call, l.quality, l.lat, l.lon'
const read = (rows: number[], cols = COLS) => { const S = src(), by = new Map<number, any>(); for (let i = 0; i < rows.length; i += 500) { const L = rows.slice(i, i + 500); for (const r of all(`SELECT ${S.r} r, ${cols} FROM ${S.from} WHERE ${S.r} IN (${L.join(',')}) AND l.deleted_at IS NULL`)) by.set(r.r, r) } return rows.map((r) => by.get(r)).filter(Boolean) }
/** Best first: never called before called, then the most complete ones. */
function best(I: Index, test: (i: number) => boolean) { const b: number[][] = Array.from({ length: 505 }, () => []), rank = [0, 2, 1, 3, 4]; for (let i = 0; i < I.n; i++) if (test(i)) b[rank[I.prog[i]!]! * 101 + (100 - I.good[i]!)]!.push(i); return b.flat() }

// ---------- reading a question ----------
type Read = { said: string; set: Record<string, string>; place: { name: string; lat: number; lon: number; zoom: number; box?: number[] } | null; circle?: string; unsure: string }
export function readMap(text: string, inds: string[]): Read {
  let t = ` ${text.replace(/\s+/g, ' ').trim()} `; const set: Record<string, string> = {}, said: string[] = [], take = (re: RegExp, f: () => void) => { if (re.test(t)) { t = t.replace(re, ' '); f() } }
  take(/\b(that |which )?(we )?(have ?n[o']?t|haven't|has ?n[o']?t|not|never|un)[ -]?(yet )?(been )?(called|phoned|contacted)( yet)?\b|\bnew ones\b/i, () => { set.call = 'new'; said.push('not called yet') }); take(/\b(meetings? )?booked( meetings?)?\b/i, () => { set.call = 'booked'; said.push('meeting booked') }); take(/\b(who |that )?(are |were )?(interested|said yes)\b/i, () => { set.call = 'yes'; said.push('said yes to something') }); if (!set.call) take(/\b(already |we )?(called|contacted)( already| before)?\b/i, () => { set.call = 'called'; said.push('already called') })
  take(/\b(that |who |which )?(are |is )?(at work|open|awake)( right)?( now)?\b|\bto call (right )?now\b|\bright now\b/i, () => { set.now = '1'; said.push('at work right now') }); const has: string[] = []
  take(/\b(without|no|missing)( an?| any)? web ?sites?\b/i, () => { has.push('nosite'); said.push('without a website') }); take(/\b(without|no|missing)( an?| any)? e-?mails?( address(es)?)?\b/i, () => { has.push('noemail'); said.push('without an email') }); for (const [k, re, w] of [['email', /\b((with|have|has|and)( an?)? )?e-?mails?( address(es)?)?\b/i, 'with an email'], ['phone', /\b((with|have|has|and)( an?)? )?(phones?|phone numbers?|numbers?)\b/i, 'with a phone number'], ['dm', /\b((with|have|has|and)( an?)? )?(dms?|dm names?|decision makers?( names?)?|owner names?)\b/i, 'with a DM name'], ['site', /\b((with|have|has|and)( an?)? )?web ?sites?\b/i, 'with a website']] as [string, RegExp, string][]) take(re, () => { has.push(k); said.push(w) }); if (has.length) set.has = has.join(',')
  const zip = /\b(\d{5})\b/.exec(t), miles = /\b(\d{1,3})\s*(?:miles?|mi)\b/i.exec(t); let place: Read['place'] = null, circle: string | undefined
  if (zip) { const p = zips.lookup(zip[1]); if (p?.latitude) { place = { name: `${p.city}, ${p.state} ${zip[1]}`, lat: p.latitude, lon: p.longitude, zoom: 11 }; t = t.replace(zip[0], ' ') } }
  const w = readAsk(t), own = w.kinds.every((k) => k.own); let left = own ? w.kinds.map((k) => k.label).join(' ') : w.unsure
  const kinds = w.kinds.filter((k) => !k.own), found = [...new Set(kinds.flatMap((k) => { const same = inds.filter((x) => KINDS.find((y) => y.key === k.key && (y.industry.toLowerCase() === x.toLowerCase() || y.label.toLowerCase() === x.toLowerCase()))); return same.length ? same : [k.industry] }))]; if (found.length) { set.industry = found.join('|'); said.unshift(found.join(' and ')) }
  if (!place && w.town && w.spot) place = { name: `${w.town}, ${w.townState ?? w.states[0]}`, lat: w.spot[0], lon: w.spot[1], zoom: 10.5 }
  if (!place && !w.states.length && left) { const words = left.replace(/\b(miles?|mi|around|near|within|of|in|from|by|city|town)\b/gi, ' ').replace(/[^A-Za-z.' -]/g, ' ').replace(/\s+/g, ' ').trim(), p = words.length > 2 ? findTown(words) : null; if (p) { place = { name: `${p.name}, ${p.state}`, lat: p.lat, lon: p.lon, zoom: 10.5 }; left = '' } }
  if (place && miles) circle = [place.lat.toFixed(4), place.lon.toFixed(4), Math.min(150, Math.max(1, Number(miles[1])))].join(',')
  if (!place && w.states.length) { set.state = w.states.join('|'); const b = w.states.map(boxOf); place = { name: w.region || w.states.map((s) => STATES[s] ?? s).join(', '), lat: 0, lon: 0, zoom: 0, box: [Math.min(...b.map((x) => x[0])), Math.min(...b.map((x) => x[2])), Math.max(...b.map((x) => x[1])), Math.max(...b.map((x) => x[3]))] } }
  if (place) said.push(circle ? `within ${circle.split(',')[2]} miles of ${place.name}` : `in ${place.name}`); return { said: said.join(', '), set, place, circle, unsure: left }
}

export function mapRoutes(route: Route) {
  const N = { needs: ['map', 1] as ['map', 1], quiet: true }
  /** The bubbles for what is on the screen, and the numbers for the same businesses. */
  route('GET', '/api/map/biz', N, async (a, q) => {
    allowed(a); const I = await index(), box = boxed(q.query), test = sift(I, a, q.query, box), zoom = Math.max(0, Math.min(20, Number(q.query.zoom) || 0)), heat = q.query.heat === '1', byState = !heat && q.query.group === 'state', D = zoom >= 11 ? 60 : 84, step = (heat ? 14 : D) / (512 * 2 ** zoom), hits: number[] = []
    const S = new Uint32Array(I.states.list.length), S0 = new Uint32Array(S.length), SY = new Uint32Array(S.length), SC = new Uint32Array(S.length), K = new Uint32Array(I.inds.list.length), T = new Uint32Array(I.towns.list.length), T0 = new Uint32Array(T.length), Z = new Uint32Array(I.tzs.list.length), Z0 = new Uint32Array(Z.length), P = [0, 0, 0, 0, 0], tot = { n: 0, phone: 0, email: 0, dm: 0, site: 0, ready: 0, awake: 0 }, up = I.tzs.list.map((x) => atWork(x)), cells = new Map<number, number[]>()
    for (let i = 0; i < I.n; i++) {
      if (!test(i)) continue; const b = I.bits[i]!, p = I.prog[i]!, s = I.state[i]!, tz = I.tz[i]!, fresh = p === 0, call = fresh && b & PHONE; tot.n++; P[p]!++; S[s]!++; K[I.ind[i]!]!++; T[I.town[i]!]!++; Z[tz]!++; if (call) { S0[s]!++; T0[I.town[i]!]!++; Z0[tz]!++; tot.ready++; if (up[tz]) tot.awake++ } if (p > 0 && p < 4) SC[s]!++; if (p === 2 || p === 3) SY[s]!++
      if (b & PHONE) tot.phone++; if (b & EMAIL) tot.email++; if (b & DM) tot.dm++; if (b & SITE) tot.site++; if (hits.length <= 700) hits.push(i)
      const k = byState ? s : Math.floor(I.x[i]! / step) * 4194304 + Math.floor(I.y[i]! / step); let c = cells.get(k); if (!c) cells.set(k, (c = [0, 0, 0, 0, 0, 0, 0, i])); c[0]!++; c[1]! += I.lon[i]!; c[2]! += I.lat[i]!; if (!fresh) c[3]!++; if (p === 2 || p === 3) c[4]!++; if (b & EMAIL) c[5]!++; if (up[tz]) c[6]!++
    }
    const single = !heat && !byState && tot.n <= 700 && zoom >= 9, pins = single ? hits : heat || byState ? [] : [...cells.values()].filter((c) => c[0] === 1).map((c) => c[7]!)
    const spots = read(pins.map((i) => I.row[i]!), 'l.id, l.business_name, l.lat, l.lon, l.stage, l.last_outcome, l.attempts, l.do_not_call, l.last_called_at'), prog = new Map(pins.map((i) => [I.row[i]!, I.prog[i]!]))
    const industry = many(q.query.industry), ind = industry.length ? new Set(industry.map((x) => x.toLowerCase())) : null, here = new Set<string>(); if (ind) { const ok = I.inds.list.map((x) => ind.has(x.toLowerCase())); for (let i = 0; i < I.n; i++) if (ok[I.ind[i]!]) here.add(I.states.list[I.state[i]!]!) }
    return {
      at: new Date(I.at).toISOString(), all: I.n, off: I.off.leads + I.off.data, single, total: tot, progress: PROGRESS.map((k, i) => ({ k, n: P[i]! })),
      cells: single ? [] : [...cells.entries()].filter(([, c]) => heat || byState || c[0]! > 1).map(([k, c]) => { const st = byState ? I.states.list[k]! : '', code = STATES[st] ? st : '', b = code ? boxOf(code) : null; return [+(c[1]! / c[0]!).toFixed(4), +(c[2]! / c[0]!).toFixed(4), c[0]!, c[3]!, c[4]!, c[5]!, c[6]!, code, b ? [b[0], b[2], b[1], b[3]] : null] }).filter((c) => !byState || c[7]),
      pins: spots.map((s) => [s.id, s.lon, s.lat, prog.get(s.r) ?? 0, s.business_name]),
      states: ranked(I.states, S).map((x) => { const i = I.states.at.get(x.k === 'Not given' ? '' : x.k)!; return { ...x, name: STATES[x.k] ?? x.k, fresh: S0[i]!, called: SC[i]!, yes: SY[i]! } }), kinds: ranked(I.inds, K, undefined, 40), towns: ranked(I.towns, T, T0, 41).filter((x) => x.k !== 'Not given').slice(0, 40), zones: ranked(I.tzs, Z, Z0).map((x) => ({ ...x, name: zoneName(x.k), awake: atWork(x.k) })),
      none: ind ? Object.keys(STATES).filter((s) => !here.has(s)).map((s) => [s, STATES[s]]) : [], options: { states: [...I.states.list].filter((s) => STATES[s]).sort().map((s) => [s, STATES[s]]), kinds: [...I.inds.list].filter(Boolean).sort((x, y) => x.localeCompare(y)) },
    }
  })
  /** The businesses themselves, best ones to call first, 40 at a time. */
  route('GET', '/api/map/list', N, async (a, q) => { allowed(a); const I = await index(), L = best(I, sift(I, a, q.query, boxed(q.query))), page = Math.max(0, Number(q.query.page) || 0); return { total: L.length, page, rows: read(L.slice(page * 40, page * 40 + 40).map((i) => I.row[i]!)).map((r) => ({ ...r, r: undefined, tz: rowZone(r) })) } })
  route('GET', '/api/map/export.csv', { needs: ['sheets', 4], about: 'Downloaded businesses from the map', kind: 'download' }, async (a, q) => {
    allowed(a); need(a, 'map', 1); const I = await index(), L = best(I, sift(I, a, q.query, boxed(q.query))); if (L.length > 25_000) throw new AppError(422, 'big', 'That is more than 25,000 businesses. Zoom in, or choose a type or a state first.'); const rows = read(L.map((i) => I.row[i]!)); q.note({ target: `${rows.length} from the map`, detail: { rows: rows.length } })
    return sendFile(q.reply, csv([['Business', 'Phone', 'Email', 'DM name', 'DM title', 'Website', 'Town', 'State', 'ZIP code', 'Time zone', 'Industry', 'Stage', 'Last result', 'Times called'], ...rows.map((r) => [r.business_name, r.phone, r.email, r.dm_name, r.dm_title, r.website, r.town, r.state, r.zip_code, zoneName(rowZone(r)), r.industry, r.stage, r.last_outcome, r.attempts])]), 'text/csv; charset=utf-8', { download: `map-${today()}.csv` })
  })
  /** One business, for the card that opens from a pin. */
  route('GET', '/api/map/card/:id', N, (a, q) => {
    const l = one(`SELECT ${COLS}, l.address, s.name sheet FROM leads l LEFT JOIN sheets s ON s.id=l.sheet_id WHERE l.id=? AND l.deleted_at IS NULL`, q.params.id); if (!l || part(a, l.lead_at ? 'map.leads' : 'map.data') !== 3) throw notFound('That business')
    return { ...l, tz: rowZone(l), hiring: all("SELECT title FROM job_ads WHERE way IS NOT NULL AND lead_id=? AND state='New' ORDER BY found_at DESC LIMIT 3", l.id).map((x) => x.title), callback: one("SELECT f.due_at, u.name who FROM followups f LEFT JOIN users u ON u.id=f.owner_id WHERE f.lead_id=? AND f.status='Open' AND f.deleted_at IS NULL ORDER BY f.due_at LIMIT 1", l.id) ?? null }
  })
  /** What was typed in the search box: a place, a type, a question or the name of a business. Read here, nothing is sent anywhere. */
  route('GET', '/api/map/ask', N, async (a, q) => {
    const text = String(q.query.q ?? '').trim().slice(0, 160); if (text.length < 2) return { read: null, rows: [] }
    if (part(a, 'map.leads') !== 3 && part(a, 'map.data') !== 3) { const r = readMap(text, []); return { read: r.place ? { ...r, set: {}, said: r.place.name } : null, rows: [] } }
    const I = await index(), r = readMap(text, I.inds.list), w = text.toLowerCase(), rows: number[] = [], test = sift(I, a, {}, null), bin = Buffer.from(w); let at = 0
    while (rows.length < 8 && w.length > 2) { at = I.text.indexOf(bin, at); if (at < 0) break; let lo = 0, hi = I.n - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (I.from[m]! <= at) lo = m; else hi = m - 1 } if (test(lo)) rows.push(I.row[lo]!); at = lo + 1 < I.n ? I.from[lo + 1]! : I.text.length }
    return { read: r.place || Object.keys(r.set).length ? r : null, rows: read(rows, 'l.id, l.business_name, l.town, l.state, l.industry, l.lat, l.lon').map((x) => ({ ...x, r: undefined })) }
  })
  /** Makes a campaign out of what is on the map, so the dialer calls exactly those businesses. */
  route('POST', '/api/map/campaign', { needs: ['campaigns', 3], about: 'Made a campaign from the map', kind: 'sales', body: z.object({ name: z.string().trim().min(2, 'Give the campaign a name.').max(120), start: z.boolean().default(true), show: z.record(z.string(), z.string().max(4000)) }) }, async (a, q) => {
    need(a, 'map', 1); allowed(a); const f = q.body.show as Q, I = await index(), box = f.circle ? null : boxed(f), test = sift(I, a, { ...f, call: undefined, now: undefined }, box), S = new Uint32Array(I.sheets.list.length); let n = 0
    for (let i = 0; i < I.n; i++) if (I.bits[i]! & PHONE && I.prog[i]! < 3 && I.sheet[i] !== undefined && I.sheets.list[I.sheet[i]!] && test(i)) { S[I.sheet[i]!]!++; n++ }
    if (!n) throw new AppError(422, 'empty', 'There is nobody to call here. Zoom out, make the circle bigger or remove a filter.'); if (n > 60_000) throw new AppError(422, 'big', 'That is more than 60,000 businesses. Zoom in, draw a circle, or choose a type or a state first.')
    const sheets = [...S.keys()].filter((i) => S[i]).sort((x, y) => S[y]! - S[x]!).map((i) => I.sheets.list[i]!), c = nums(f.circle, 3), has = String(f.has ?? '').split(',').filter((x) => ['email', 'dm', 'site', 'nosite', 'noemail'].includes(x)), area: Area = { ...(c ? { lat: c[0], lon: c[1], miles: Math.min(500, Math.max(1, c[2]!)) } : box ? { box: box as any } : {}), ...(many(f.state).length ? { states: many(f.state) } : {}), ...(many(f.industry).length ? { industries: many(f.industry) } : {}), ...(many(f.town).length ? { towns: many(f.town) } : {}), ...(many(f.stage).length ? { stages: many(f.stage) } : {}), ...(many(f.tz).length ? { zones: many(f.tz) } : {}), ...(has.length ? { has } : {}) }
    const row: any = tx(() => { const r = save(a, byKey.campaigns!, { name: q.body.name, sheet_id: many(f.sheet)[0] ?? sheets[0], sheets: many(f.sheet).length ? many(f.sheet) : sheets, status: 'Draft' }) as any, id = r.id ?? r.row?.id; update('campaigns', id, { area: JSON.stringify(area), area_name: String(f.where ?? 'an area on the map').slice(0, 200).replace(/^./, (x) => x.toUpperCase()), ...(q.body.start ? { status: 'Running' } : {}), updated_at: now() }); return { id } }); q.note({ target: q.body.name, link: `/r/campaigns/${row.id}`, detail: { businesses: n } }); return { id: row.id, n, sheets: sheets.length }
  })
}
