// Places, worked out on this computer. No address or IP address is sent to an outside service.
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import maxmind, { type Reader } from 'maxmind'
import { config, log } from './config.ts'
const need = createRequire(import.meta.url), zips = need('zipcodes'), mods = join(config.root, 'node_modules/@ip-location-db')
export type Spot = { lat: number; lon: number }
let cities: Map<string, Spot & { pop: number }> | null = null
function cityMap() { if (cities) return cities; cities = new Map(); for (const c of need('all-the-cities') as any[]) { const p = { lat: c.loc.coordinates[1], lon: c.loc.coordinates[0], pop: c.population ?? 0 }; for (const k of [`${c.country}|${String(c.name).toLowerCase()}`, ...(c.country === 'US' ? [`US|${c.adminCode}|${String(c.name).toLowerCase()}`] : [])]) { const o = cities.get(k); if (!o || o.pop < p.pop) cities.set(k, p) } } return cities }
/** Nigerian state capitals and centers, for addresses that only give a state. */
const NG: Record<string, [number, number]> = { lagos: [6.52, 3.38], abuja: [9.06, 7.49], fct: [9.06, 7.49], oyo: [7.38, 3.93], ogun: [7.15, 3.35], rivers: [4.82, 7.03], kano: [12.0, 8.52], kaduna: [10.52, 7.44], edo: [6.34, 5.62], delta: [6.2, 6.73], enugu: [6.45, 7.5], anambra: [6.21, 7.07], imo: [5.49, 7.03], abia: [5.53, 7.49], 'akwa ibom': [5.04, 7.91], 'cross river': [4.96, 8.33], osun: [7.77, 4.57], ondo: [7.25, 5.19], ekiti: [7.62, 5.22], kwara: [8.5, 4.55], kogi: [7.8, 6.74], benue: [7.73, 8.54], plateau: [9.9, 8.86], nasarawa: [8.49, 8.52], niger: [9.61, 6.56], bayelsa: [4.93, 6.26], ebonyi: [6.32, 8.11], katsina: [12.99, 7.6], sokoto: [13.06, 5.24], bauchi: [10.31, 9.84], borno: [11.83, 13.15], adamawa: [9.2, 12.48], taraba: [8.89, 11.36], gombe: [10.29, 11.17], yobe: [11.75, 11.97], jigawa: [11.76, 9.34], kebbi: [12.45, 4.2], zamfara: [12.17, 6.66] }
/** Pins in the same town are spread a little, the same way every time, so they do not hide each other. */
const spread = (s: Spot, seed: string, r: number): Spot => { let h = 2166136261; for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619); const a = ((h >>> 0) % 3600) / 1800 * Math.PI, d = Math.sqrt(((h >>> 12) % 1000) / 1000) * r; return { lat: +(s.lat + d * Math.sin(a)).toFixed(5), lon: +(s.lon + d * Math.cos(a) / Math.cos(s.lat * Math.PI / 180)).toFixed(5) } }
export function locate(r: { zip?: any; city?: any; state?: any; country?: any }, seed: string): Spot | null {
  const t = (v: any) => String(v ?? '').trim(), zip = t(r.zip).slice(0, 5), city = t(r.city).toLowerCase(), state = t(r.state).toLowerCase().replace(/ state$/, ''), country = t(r.country)
  if (/nigeria|^ng$/i.test(country) || (!zip && NG[state])) { const c = (city && cityMap().get(`NG|${city}`)) || (NG[state] && { lat: NG[state][0], lon: NG[state][1] }) || (NG[city] && { lat: NG[city][0], lon: NG[city][1] }); return c ? spread(c, seed, 0.03) : null }
  if (/^\d{5}$/.test(zip)) { const z = zips.lookup(zip); if (z?.latitude) return spread({ lat: z.latitude, lon: z.longitude }, seed, 0.02) }
  if (city) { const st = state.length === 2 ? state.toUpperCase() : (zips.states?.abbr?.[state.toUpperCase()] ?? ''); const c = (st && cityMap().get(`US|${st}|${city}`)) || (!country || /united states|usa?$/i.test(country) ? cityMap().get(`US|${city}`) : null); if (c) return spread(c, seed, 0.02) }
  return null
}
const TZ: [string, string][] = [['America/New_York', 'CT DE DC FL GA IN KY ME MD MA MI NH NJ NY NC OH PA RI SC VT VA WV'], ['America/Chicago', 'AL AR IL IA KS LA MN MS MO NE ND OK SD TN TX WI'], ['America/Denver', 'CO ID MT NM UT WY'], ['America/Phoenix', 'AZ'], ['America/Los_Angeles', 'CA NV OR WA'], ['America/Anchorage', 'AK'], ['Pacific/Honolulu', 'HI']]
export const zoneOf = (state: any) => TZ.find(([, s]) => s.split(' ').includes(String(state ?? '').trim().toUpperCase()))?.[0] ?? 'America/New_York'

let city4: Reader<any> | null = null, city6: Reader<any> | null = null, asn: Reader<any> | null = null
export async function openGeo() { const get = async (f: string) => { try { return existsSync(join(mods, f)) ? await maxmind.open<any>(join(mods, f)) : null } catch (e) { log('warn', 'location list could not be opened', { file: f, error: (e as Error).message }); return null } }; city4 = await get('dbip-city-mmdb/dbip-city-ipv4.mmdb'); city6 = await get('dbip-city-mmdb/dbip-city-ipv6.mmdb'); asn = await get('asn-mmdb/asn.mmdb') }
export type Place = { country: string; region: string; city: string; lat: number | null; lon: number | null; network: string; text: string }
const names = new Intl.DisplayNames(['en'], { type: 'region' })
/** An IP address gives a rough area and the internet company, never a street address. */
export function placeOf(ip: string): Place {
  const empty: Place = { country: '', region: '', city: '', lat: null, lon: null, network: '', text: '' }; ip = ip.replace(/^::ffff:/, ''); if (/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|fe80|f[cd])/i.test(ip)) return { ...empty, text: 'This computer or home network' }
  try { const c: any = (ip.includes(':') ? city6 : city4)?.get(ip), n: any = asn?.get(ip); let country = c?.country_code ?? ''; try { country = country ? names.of(country) ?? country : '' } catch { /* keep the code */ } const o = { country, region: c?.state1 ?? '', city: c?.city ?? '', lat: c?.latitude ?? null, lon: c?.longitude ?? null, network: n?.autonomous_system_organization ?? '' }; return { ...o, text: [o.city, o.region, o.country].filter(Boolean).join(', ') || 'Unknown place' } } catch { return { ...empty, text: 'Unknown place' } }
}