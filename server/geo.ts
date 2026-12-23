// Places, worked out on this computer. No address or IP address is sent to an outside service.
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import maxmind, { type Reader } from 'maxmind'
import { config, log } from './config.ts'
import { NG_STATES } from '../shared/schema.ts'
import { isSplit, knownState, zoneAt, zonesIn } from '../shared/zones.ts'
const need = createRequire(import.meta.url), zips = need('zipcodes'), mods = join(config.root, 'node_modules/@ip-location-db')
export type Spot = { lat: number; lon: number }
let cities: Map<string, Spot & { pop: number }> | null = null
function cityMap() { if (cities) return cities; cities = new Map(); for (const c of need('all-the-cities') as any[]) { const p = { lat: c.loc.coordinates[1], lon: c.loc.coordinates[0], pop: c.population ?? 0 }; for (const k of [`${c.country}|${String(c.name).toLowerCase()}`, ...(c.country === 'US' ? [`US|${c.adminCode}|${String(c.name).toLowerCase()}`] : [])]) { const o = cities.get(k); if (!o || o.pop < p.pop) cities.set(k, p) } } return cities }
/** The biggest U.S. town with this name, for somebody who types only "Newark". */
export function findTown(name: string): (Spot & { name: string; state: string }) | null { const w = name.trim().toLowerCase(); let best: any = null; for (const c of need('all-the-cities') as any[]) if (c.country === 'US' && String(c.name).toLowerCase() === w && (!best || (c.population ?? 0) > (best.population ?? 0))) best = c; return best ? { name: best.name, state: best.adminCode, lat: best.loc.coordinates[1], lon: best.loc.coordinates[0] } : null }
/** Nigerian state capitals and centers, for addresses that only give a state. */
const NG: Record<string, [number, number]> = { lagos: [6.52, 3.38], abuja: [9.06, 7.49], fct: [9.06, 7.49], 'fct abuja': [9.06, 7.49], oyo: [7.38, 3.93], ogun: [7.15, 3.35], rivers: [4.82, 7.03], kano: [12.0, 8.52], kaduna: [10.52, 7.44], edo: [6.34, 5.62], delta: [6.2, 6.73], enugu: [6.45, 7.5], anambra: [6.21, 7.07], imo: [5.49, 7.03], abia: [5.53, 7.49], 'akwa ibom': [5.04, 7.91], 'cross river': [4.96, 8.33], osun: [7.77, 4.57], ondo: [7.25, 5.19], ekiti: [7.62, 5.22], kwara: [8.5, 4.55], kogi: [7.8, 6.74], benue: [7.73, 8.54], plateau: [9.9, 8.86], nasarawa: [8.49, 8.52], niger: [9.61, 6.56], bayelsa: [4.93, 6.26], ebonyi: [6.32, 8.11], katsina: [12.99, 7.6], sokoto: [13.06, 5.24], bauchi: [10.31, 9.84], borno: [11.83, 13.15], adamawa: [9.2, 12.48], taraba: [8.89, 11.36], gombe: [10.29, 11.17], yobe: [11.75, 11.97], jigawa: [11.76, 9.34], kebbi: [12.45, 4.2], zamfara: [12.17, 6.66] }
/** The place list numbers each Nigerian state. */
const NG_CODE: Record<string, string> = { '05': 'Lagos', 11: 'FCT Abuja', 16: 'Ogun', 21: 'Akwa Ibom', 22: 'Cross River', 23: 'Kaduna', 24: 'Katsina', 25: 'Anambra', 26: 'Benue', 27: 'Borno', 28: 'Imo', 29: 'Kano', 30: 'Kwara', 31: 'Niger', 32: 'Oyo', 35: 'Adamawa', 36: 'Delta', 37: 'Edo', 39: 'Jigawa', 40: 'Kebbi', 41: 'Kogi', 42: 'Osun', 43: 'Taraba', 44: 'Yobe', 45: 'Abia', 46: 'Bauchi', 47: 'Enugu', 48: 'Ondo', 49: 'Plateau', 50: 'Rivers', 51: 'Sokoto', 52: 'Bayelsa', 53: 'Ebonyi', 54: 'Ekiti', 55: 'Gombe', 56: 'Nasarawa', 57: 'Zamfara' }
type Town = Spot & { name: string; state: string; pop: number }
let towns: Town[] | null = null
const ngTowns = () => (towns ??= (need('all-the-cities') as any[]).filter((c) => c.country === 'NG' && NG_CODE[c.adminCode]).map((c) => ({ name: String(c.name), state: NG_CODE[c.adminCode]!, lat: c.loc.coordinates[1], lon: c.loc.coordinates[0], pop: c.population ?? 0 })).sort((a, b) => b.pop - a.pop))
const flat = (v: any) => String(v ?? '').normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase()
export const ngState = (v: any) => { const s = flat(v).replace(/state$/, ''); return NG_STATES.find((x) => flat(x) === s) ?? (/^(abuja|fct|federalcapitalterritory)$/.test(s) ? 'FCT Abuja' : null) }
export const townList = () => ngTowns()
export const townsIn = (state: any) => { const s = ngState(state), seen = new Set<string>(); return ngTowns().filter((t) => t.state === s && !seen.has(flat(t.name)) && seen.add(flat(t.name))).map(({ name, lat, lon }) => ({ name, lat, lon })).sort((a, b) => a.name.localeCompare(b.name)) }
const km = (a: Spot, b: Spot) => { const r = Math.PI / 180, x = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)) }
/** Says what is wrong with a home address in Nigeria, or nothing when it can be found on the map. */
export function homeProblem(h: { address?: any; city?: any; state?: any; lat?: any; lon?: any }): string | null {
  const state = ngState(h.state); if (!state) return 'Choose the state from the list.'; const town = townsIn(state).find((t) => flat(t.name) === flat(h.city)); if (!town) return `"${String(h.city ?? '').trim() || 'That town'}" is not on the map in ${state}. Choose the nearest town from the list.`
  const a = String(h.address ?? '').trim(); if (a.length < 8 || !/[a-z]{3}/i.test(a) || a.split(/[\s,]+/).filter(Boolean).length < 2) return 'Write the full address: house number, street and area.'
  const lat = Number(h.lat), lon = Number(h.lon); if (h.lat === null || h.lat === undefined || h.lon === null || h.lon === undefined || !Number.isFinite(lat) || !Number.isFinite(lon)) return 'Put the pin on the map where the home is.'
  const near = ngTowns().map((t) => ({ s: t.state, d: km(t, { lat, lon }) })).sort((x, y) => x.d - y.d).slice(0, 8); if (km(town, { lat, lon }) > 60 || !near.some((n) => n.s === state)) return `The pin is too far from ${town.name}. Move it to where the home is, or change the town.`; return null
}
/** The nearest listed town to a spot in Nigeria, so a person who shares their place does not have to pick the state and town too. */
export function nearTown(lat: number, lon: number): { state: string; city: string } | null { let best: Town | null = null, d = Infinity; for (const t of ngTowns()) { const k = km(t, { lat, lon }); if (k < d) { d = k; best = t } } return best && d < 60 ? { state: best.state, city: best.name } : null }
/** Pins in the same town are spread a little, the same way every time, so they do not hide each other. */
const spread = (s: Spot, seed: string, r: number): Spot => { let h = 2166136261; for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619); const a = ((h >>> 0) % 3600) / 1800 * Math.PI, d = Math.sqrt(((h >>> 12) % 1000) / 1000) * r; return { lat: +(s.lat + d * Math.sin(a)).toFixed(5), lon: +(s.lon + d * Math.cos(a) / Math.cos(s.lat * Math.PI / 180)).toFixed(5) } }
export function locate(r: { zip?: any; city?: any; state?: any; country?: any }, seed: string): Spot | null {
  const t = (v: any) => String(v ?? '').trim(), zip = t(r.zip).slice(0, 5), city = t(r.city).toLowerCase(), state = t(r.state).toLowerCase().replace(/ state$/, ''), country = t(r.country)
  if (/nigeria|^ng$/i.test(country) || (!zip && NG[state])) { const c = (city && cityMap().get(`NG|${city}`)) || (NG[state] && { lat: NG[state][0], lon: NG[state][1] }) || (NG[city] && { lat: NG[city][0], lon: NG[city][1] }); return c ? spread(c, seed, 0.03) : null }
  if (/^\d{5}$/.test(zip)) { const z = zips.lookup(zip); if (z?.latitude) return spread({ lat: z.latitude, lon: z.longitude }, seed, 0.02) }
  if (city) { const st = state.length === 2 ? state.toUpperCase() : (zips.states?.abbr?.[state.toUpperCase()] ?? ''); const c = (st && cityMap().get(`US|${st}|${city}`)) || (!country || /united states|usa?$/i.test(country) ? cityMap().get(`US|${city}`) : null); if (c) return spread(c, seed, 0.02) }
  return null
}
// ---------- the time a business keeps ----------
const byName = new Map<string, string>(Object.entries(zips.states?.abbr ?? {}).map(([k, v]) => [String(v).toUpperCase(), k]))
const codeOf = (state: any) => { const s = String(state ?? '').trim().toUpperCase().replace(/\./g, ''); return knownState(s) ? s : byName.get(s) ?? s }
const placeKey = (s: any) => String(s ?? '').toLowerCase().replace(/^\s*st\.? /, 'saint ').replace(/^\s*ft\.? /, 'fort ').replace(/^\s*mt\.? /, 'mount ').replace(/[^a-z]/g, '')
let townZones: Map<string, string> | null = null
/** In a split state, the time most of a town's ZIP codes keep. Used when a business has no ZIP code of its own. */
function townZone(st: string, town: any) {
  if (!townZones) { const n = new Map<string, Map<string, number>>(); for (const c of Object.values(zips.codes as Record<string, any>)) if (isSplit(c.state)) { const k = `${c.state}|${placeKey(c.city)}`, z = zoneAt(c.state, c.zip), m = n.get(k) ?? new Map(); m.set(z, (m.get(z) ?? 0) + 1); n.set(k, m) } townZones = new Map([...n].map(([k, m]) => [k, [...m].sort((a, b) => b[1] - a[1])[0]![0]])) }
  return townZones.get(`${st}|${placeKey(town)}`)
}
/** The time zone of a business: its state, and in the states that keep two times its ZIP code or, without one, its town. */
export function zoneOf(state: any, zip?: any, town?: any): string { const st = codeOf(state); if (!isSplit(st)) return zoneAt(st); return /^\d{5}/.test(String(zip ?? '').trim()) ? zoneAt(st, zip) : (town && townZone(st, town)) || zoneAt(st) }
/** The same for a row with the lead's columns. A time zone written on the row itself (a meeting, a callback) counts first. */
export const rowZone = (r: any): string => r?.timezone || zoneOf(r?.state, r?.zip_code, r?.town)
/** Lets a query ask for the time zone of a row. */
export const zoneSql = (d: { function: (name: string, o: any, f: any) => void }) => d.function('tz_of', { deterministic: true }, (state: any, zip: any, town: any) => zoneOf(state, zip, town))
/** The part of a query that keeps the businesses whose time zone passes. Only states with two times look at every row. */
export function inZones(alias: string, states: any[], ok: (tz: string) => boolean): { sql: string; p: string[] } | null {
  const full: string[] = [], part: string[] = [], zs = new Set<string>(); for (const s of new Set(states.map((x) => String(x ?? '')))) { const st = codeOf(s), Z = knownState(st) ? zonesIn(st) : [zoneAt(st)], good = Z.filter(ok); if (good.length === Z.length) full.push(s); else if (good.length) { part.push(s); for (const z of good) zs.add(z) } }
  const q = (n: number) => Array.from({ length: n }, () => '?').join(','), col = `COALESCE(${alias}.state,'')`, bits = [full.length ? `${col} IN (${q(full.length)})` : '', part.length ? `(${col} IN (${q(part.length)}) AND tz_of(${alias}.state,${alias}.zip_code,${alias}.town) IN (${q(zs.size)}))` : ''].filter(Boolean)
  return bits.length ? { sql: `(${bits.join(' OR ')})`, p: [...full, ...part, ...(part.length ? zs : [])] } : null
}

let city4: Reader<any> | null = null, city6: Reader<any> | null = null, asn: Reader<any> | null = null
export async function openGeo() { const get = async (f: string) => { try { return existsSync(join(mods, f)) ? await maxmind.open<any>(join(mods, f)) : null } catch (e) { log('warn', 'location list could not be opened', { file: f, error: (e as Error).message }); return null } }; city4 = await get('dbip-city-mmdb/dbip-city-ipv4.mmdb'); city6 = await get('dbip-city-mmdb/dbip-city-ipv6.mmdb'); asn = await get('asn-mmdb/asn.mmdb') }
export type Place = { country: string; region: string; city: string; lat: number | null; lon: number | null; network: string; text: string }
const names = new Intl.DisplayNames(['en'], { type: 'region' })
/** An IP address gives a rough area and the internet company, never a street address. */
export function placeOf(ip: string): Place {
  const empty: Place = { country: '', region: '', city: '', lat: null, lon: null, network: '', text: '' }; ip = ip.replace(/^::ffff:/, ''); if (/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|fe80|f[cd])/i.test(ip)) return { ...empty, text: 'This computer or home network' }
  try { const c: any = (ip.includes(':') ? city6 : city4)?.get(ip), n: any = asn?.get(ip); let country = c?.country_code ?? ''; try { country = country ? names.of(country) ?? country : '' } catch { /* keep the code */ } const o = { country, region: c?.state1 ?? '', city: c?.city ?? '', lat: c?.latitude ?? null, lon: c?.longitude ?? null, network: n?.autonomous_system_organization ?? '' }; return { ...o, text: [o.city, o.region, o.country].filter(Boolean).join(', ') || 'Unknown place' } } catch { return { ...empty, text: 'Unknown place' } }
}