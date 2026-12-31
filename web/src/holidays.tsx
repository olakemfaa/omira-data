// Holiday themes: the whole app takes the holiday's colors, and the dashboard and sign-in page add falling snow, confetti and a greeting.
// Major holidays show for the week leading up to the day; smaller ones only on the day. Each person can turn them off on their profile.
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Gift, HardHat, Lamp, Vote, Flower2, X } from 'lucide-react'
import { go } from './lib.ts'
import { Seg, Switch } from './ui.tsx'

type Look = 'snow' | 'confetti' | 'hearts' | 'shamrocks' | 'eggs' | 'leaves' | 'stars' | 'flag' | 'bats' | 'green' | 'moons'
type Holiday = { key: string; name: string; greeting: string; look: Look; major: boolean; day: Date; from: Date; to: Date }

const day = (y: number, m: number, d: number) => new Date(y, m - 1, d)
const add = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
/** Easter Sunday (Gregorian calendar). */
function easter(y: number) { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mo = Math.floor((h + l - 7 * m + 114) / 31), dd = ((h + l - 7 * m + 114) % 31) + 1; return day(y, mo, dd) }
/** The fourth Thursday of November. */
function thanksgiving(y: number) { const first = day(y, 11, 1), toThu = (4 - first.getDay() + 7) % 7; return day(y, 11, 1 + toThu + 21) }

/** Islamic holidays follow the moon, so their days are the expected ones (Nigeria confirms each date a few days before). */
const FITR: Record<number, [number, number]> = { 2026: [3, 20], 2027: [3, 10], 2028: [2, 27], 2029: [2, 15], 2030: [2, 5], 2031: [1, 25], 2032: [1, 14] }
const ADHA: Record<number, [number, number]> = { 2026: [5, 27], 2027: [5, 16], 2028: [5, 5], 2029: [4, 24], 2030: [4, 13], 2031: [4, 2], 2032: [3, 22] }
const MAULUD: Record<number, [number, number]> = { 2026: [8, 26], 2027: [8, 15], 2028: [8, 3], 2029: [7, 24], 2030: [7, 13], 2031: [7, 2], 2032: [6, 21] }

/** Every holiday of a year with the days it shows. Major holidays (worldwide ones and Nigeria's public holidays) take over the whole app for the
 *  week leading up to the day and the day itself. Smaller ones only on the day. Earlier entries win when two overlap. */
export function holidays(y: number): Holiday[] {
  const week = (d: Date, after = 0) => ({ major: true, day: d, from: add(d, -7), to: add(d, after) }), one = (d: Date) => ({ major: false, day: d, from: d, to: d })
  const moon = (t: Record<number, [number, number]>) => day(y, ...t[y]!)
  return [
    // New Year starts once Christmas is over, so the two never fight over the same days.
    { key: 'newyear', name: 'New Year', greeting: `Happy New Year! Here's to a big ${y}.`, look: 'confetti', major: true, day: day(y, 1, 1), from: day(y - 1, 12, 27), to: day(y, 1, 2) },
    { key: 'boxingday', name: 'Boxing Day', greeting: 'Happy Boxing Day. Enjoy the rest of the holiday.', look: 'stars', ...one(day(y, 12, 26)) },
    { key: 'christmas', name: 'Christmas', greeting: 'Merry Christmas from all of us.', look: 'snow', ...week(day(y, 12, 25)) },
    { key: 'valentine', name: "Valentine's Day", greeting: "Happy Valentine's Day.", look: 'hearts', ...one(day(y, 2, 14)) },
    { key: 'stpatrick', name: "St. Patrick's Day", greeting: "Happy St. Patrick's Day. May the luck be with every call today.", look: 'shamrocks', ...one(day(y, 3, 17)) },
    { key: 'childrensday', name: "Children's Day", greeting: "Happy Children's Day.", look: 'stars', ...one(day(y, 5, 27)) },
    { key: 'july4', name: 'Independence Day (US)', greeting: 'Happy Fourth of July.', look: 'flag', ...one(day(y, 7, 4)) },
    { key: 'halloween', name: 'Halloween', greeting: 'Happy Halloween.', look: 'bats', ...one(day(y, 10, 31)) },
    ...(FITR[y] ? [{ key: 'eidfitr', name: 'Eid al-Fitr', greeting: 'Eid Mubarak! Happy Eid al-Fitr to everyone celebrating.', look: 'moons' as Look, ...week(moon(FITR), 1) }] : []),
    ...(ADHA[y] ? [{ key: 'eidadha', name: 'Eid al-Adha', greeting: 'Eid Mubarak! Happy Eid al-Adha to everyone celebrating.', look: 'moons' as Look, ...week(moon(ADHA), 1) }] : []),
    ...(MAULUD[y] ? [{ key: 'maulud', name: 'Id el Maulud', greeting: 'Happy Id el Maulud to everyone celebrating.', look: 'moons' as Look, ...week(moon(MAULUD)) }] : []),
    { key: 'easter', name: 'Easter', greeting: 'Happy Easter from all of us.', look: 'eggs', ...week(easter(y), 1) },
    { key: 'workersday', name: "Workers' Day", greeting: "Happy Workers' Day. Thank you for the work you put in.", look: 'green', ...week(day(y, 5, 1)) },
    { key: 'democracy', name: 'Democracy Day', greeting: 'Happy Democracy Day to our team in Nigeria.', look: 'green', ...week(day(y, 6, 12)) },
    { key: 'nigeria', name: 'Nigerian Independence Day', greeting: 'Happy Independence Day, Nigeria! Green and white all the way.', look: 'green', ...week(day(y, 10, 1)) },
    { key: 'thanksgiving', name: 'Thanksgiving', greeting: 'Happy Thanksgiving. Thank you for everything you do.', look: 'leaves', ...week(thanksgiving(y)) },
  ]
}

/** What each person chose on their profile: holiday themes on or off, and any single holiday they turned off. Kept on this device. */
type Prefs = { off: boolean; skip: string[] }
const PREFS = 'omira.holidays'
export function holidayPrefs(): Prefs { try { const p = JSON.parse(localStorage.getItem(PREFS) ?? '{}'); return { off: !!p.off, skip: Array.isArray(p.skip) ? p.skip : [] } } catch { return { off: false, skip: [] } } }
// Navigation changes location.search. Keep the chosen preview for this tab until
// explicitly ended, without reloading the app or disconnecting a phone call.
const PREVIEW = 'omira.holidayPreview'
const fromUrl = () => new URLSearchParams(location.search).get('holiday')
function remember(key: string | null) {
  if (key && holidays(new Date().getFullYear()).some(h => h.key === key)) sessionStorage.setItem(PREVIEW, key)
  else sessionStorage.removeItem(PREVIEW)
}
if (fromUrl()) remember(fromUrl())
const preview = () => sessionStorage.getItem(PREVIEW)
const changed = () => window.dispatchEvent(new Event('omira-holiday'))
export function setPreview(key: string | null) {
  if (fromUrl()) {
    const url = new URL(location.href)
    url.searchParams.delete('holiday')
    history.replaceState(history.state, '', url)
  }
  remember(key)
  changed()
}
export function saveHolidayPrefs(p: Prefs) {
  try { localStorage.setItem(PREFS, JSON.stringify(p)) } catch { /* private browsing */ }
  setPreview(null)
}
window.addEventListener('popstate', () => { if (fromUrl()) setPreview(fromUrl()) })
window.addEventListener('storage', e => { if (e.key === PREFS || e.key === 'omira.palette') changed() })
let today = new Date().toDateString()
const rollover = () => {
  const date = new Date().toDateString()
  if (today !== date) { today = date; changed() }
}
window.setInterval(rollover, 60000)
document.addEventListener('visibilitychange', rollover)

/** The holiday showing today, if any. `?holiday=easter` previews one, even when holiday themes are off. */
export function holidayNow(now = new Date()): Holiday | null {
  const pick = preview(), y = now.getFullYear(), list = [...holidays(y), ...holidays(y + 1)]
  if (pick) return list.find((h) => h.key === pick) ?? null
  const p = holidayPrefs(); if (p.off) return null
  const t = day(y, now.getMonth() + 1, now.getDate())
  return list.find((h) => t >= h.from && t <= h.to && !p.skip.includes(h.key)) ?? null
}
/** The next date each holiday shows from, soonest first, for the settings list. */
export function holidayCalendar(now = new Date()) {
  const y = now.getFullYear(), t = day(y, now.getMonth() + 1, now.getDate()), seen = new Set<string>()
  return [...holidays(y), ...holidays(y + 1)].filter((h) => h.to >= t).sort((a, b) => +a.from - +b.from).filter((h) => !seen.has(h.key) && !!seen.add(h.key))
}
/** Recolor the whole app for today's holiday. Called whenever the app paints its colors. */
export function applyHoliday() {
  // Pages for prospects always stay in Omira's own colors.
  const h = /^\/(shortlist|stop)\//.test(location.pathname) ? null : holidayNow(), d = document.documentElement
  // A chosen Nigerian palette keeps its colors on calendar holidays. An explicit
  // preview temporarily shows the entire holiday, including its palette.
  if (h && (!d.hasAttribute('data-nigerian') || preview())) d.dataset.holiday = h.look
  else delete d.dataset.holiday
  if (h) d.dataset.celebration = h.key
  else delete d.dataset.celebration
  d.toggleAttribute('data-preview', !!preview())
}

const SHAPE: Record<Look, { n: number; fall: boolean }> = { snow: { n: 16, fall: true }, confetti: { n: 54, fall: true }, hearts: { n: 22, fall: false }, shamrocks: { n: 24, fall: true }, eggs: { n: 18, fall: false }, leaves: { n: 26, fall: true }, stars: { n: 30, fall: false }, flag: { n: 30, fall: false }, bats: { n: 14, fall: false }, green: { n: 40, fall: true }, moons: { n: 26, fall: false } }
const rnd = (seed: number) => { const x = Math.sin(seed * 9301 + 49297) * 233280; return x - Math.floor(x) }
function Piece({ look, i, holiday }: { look: Look; i: number; holiday: string }) {
  if (holiday === 'boxingday') return <Gift className="festive-icon" />
  if (holiday === 'workersday') return <HardHat className="festive-icon" />
  if (holiday === 'democracy') return <Vote className="festive-icon" />
  if (holiday === 'nigeria' && i % 2 === 0) return <i className="ng-flag" />
  if (holiday === 'eidadha' && i % 2 === 0) return <Lamp className="festive-icon" />
  if (holiday === 'maulud' && i % 2 === 0) return <Flower2 className="festive-icon" />
  switch (look) {
    case 'hearts': return <svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-9.6-9.3C.9 8.2 3 4.5 6.6 4.5c2.1 0 3.6 1.2 5.4 3.3 1.8-2.1 3.3-3.3 5.4-3.3 3.6 0 5.7 3.7 4.2 7.2C19.5 16.4 12 21 12 21z" /></svg>
    case 'shamrocks': return <svg viewBox="0 0 24 24"><circle cx="12" cy="7" r="4.2" /><circle cx="7.2" cy="12.4" r="4.2" /><circle cx="16.8" cy="12.4" r="4.2" /><path d="M11.4 12h1.2l1.4 10h-2z" /></svg>
    case 'eggs': return <svg viewBox="0 0 24 30"><ellipse cx="12" cy="16" rx="10" ry="13" /><path d="M3 15q4.5-3 9 0t9 0" fill="none" stroke="rgba(255,255,255,.75)" strokeWidth="2" /></svg>
    case 'leaves': return <svg viewBox="0 0 24 24"><path d="M12 2c4 3 8 7 8 12a8 8 0 0 1-16 0c0-5 4-9 8-12z" /><path d="M12 6v16" stroke="rgba(0,0,0,.25)" strokeWidth="1.2" /></svg>
    case 'stars': case 'flag': return <svg viewBox="0 0 24 24"><path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 21l1.6-7L2 9.2l7.1-.6z" /></svg>
    case 'bats': return <svg viewBox="0 0 40 20"><path d="M20 6c1-2 2-3 2-3l1 3c4-3 9-4 15-2-3 1-4 4-4 6-2-1-4-1-6 1-2-1-3-1-4 1h-8c-1-2-2-2-4-1-2-2-4-2-6-1 0-2-1-5-4-6 6-2 11-1 15 2l1-3s1 1 2 3z" /></svg>
    case 'moons': return i % 3 ? <svg viewBox="0 0 24 24"><path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 21l1.6-7L2 9.2l7.1-.6z" /></svg> : <svg viewBox="0 0 24 24"><path d="M15 2a10 10 0 1 0 7 17.1A8 8 0 0 1 15 2z" /></svg>
    case 'confetti': return <i className={`bit c${i % 5}`} />
    case 'green': return <i className={`bit g${i % 2}`} />
    // A six-armed snowflake, drawn with thin lines so it reads as a flake, not a dot.
    default: return <svg className="flake" viewBox="0 0 24 24"><g>{[0, 60, 120].map((r) => <g key={r} transform={`rotate(${r} 12 12)`}><path d="M12 1.5v21" /><path d="M12 5l-2.4-2.4M12 5l2.4-2.4M12 19l-2.4 2.4M12 19l2.4 2.4" /></g>)}</g></svg>
  }
}

/** The decorations. `place` is the dashboard or the sign-in page. Closing them lasts until the page is left: they are back on the next visit. The profile is where a holiday is turned off for good. */
export function Festive({ place }: { place: 'home' | 'login' }) {
  const [tick, setTick] = useState(0); useEffect(() => { const f = () => setTick((n) => n + 1); window.addEventListener('omira-holiday', f); return () => window.removeEventListener('omira-holiday', f) }, [])
  const h = useMemo(() => holidayNow(), [tick]), [closed, setClosed] = useState('')
  if (!h || (closed === h.key && !preview())) return null
  const s = SHAPE[h.look], hide = () => { if (preview()) { setPreview(null); return } setClosed(h.key) }
  return <>
    {createPortal(<div key={h.key} data-effect={h.key} className={`festive ${h.look}${s.fall ? ' fall' : ' float'}`} aria-hidden="true">{Array.from({ length: s.n }, (_, i) => { const r = rnd(i + 1), q = rnd(i + 101), z = rnd(i + 201); return <span key={i} style={{ left: `${(r * 100).toFixed(2)}%`, top: s.fall ? undefined : `${(q * 92).toFixed(2)}%`, animationDuration: `${(s.fall ? (h.look === 'snow' ? 16 + q * 14 : 9 + q * 12) : 5 + q * 5).toFixed(1)}s`, animationDelay: `-${(z * 20).toFixed(1)}s`, ['--s' as any]: (0.5 + z * 0.9).toFixed(2) }}><Piece holiday={h.key} look={h.look} i={i} /></span> })}</div>, document.body)}
    {place === 'home' && <div className={`festive-note ${h.look}`} role="status"><b>{h.greeting}</b>{preview() ? <button className="link" onClick={hide}>End preview</button> : <button type="button" className="festive-x" aria-label={`Hide the ${h.name} decorations for now`} title="Hide for now" onClick={hide}><X size={15} /></button>}</div>}
    {place === 'login' && <span className={`festive-note login ${h.look}`}>{h.greeting}</span>}
  </>
}

const fmt = (d: Date) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
/** Holiday themes on the profile: on or off, every holiday with the days it shows, and a switch for each one. */
export function HolidaySettings() {
  const [p, setP] = useState(holidayPrefs), now = holidayNow(), list = useMemo(() => holidayCalendar(), [])
  useEffect(() => {
    const sync = () => setP(holidayPrefs())
    window.addEventListener('omira-holiday', sync)
    return () => window.removeEventListener('omira-holiday', sync)
  }, [])
  const save = (n: Prefs) => { setP(n); saveHolidayPrefs(n) }
  return <div className="stack holiday-settings">
    <Seg label="Holiday themes" value={p.off ? 'off' : 'on'} options={[['on', 'On, change automatically'], ['off', 'Off']]} onChange={(v) => save({ ...p, off: v === 'off' })} />
    {preview() && <button type="button" className="link" onClick={() => setPreview(null)}>End preview</button>}
    <p className="soft">{p.off ? 'The app keeps its usual colors on every holiday.' : now ? `Showing now: ${now.name}.` : 'No holiday is showing today.'} Previews stay on in this tab until you end them. The Nigerian theme keeps its green colors during automatic holidays.</p>
    {!p.off && <details><summary><b>Every holiday and when it shows</b></summary><div className="stack" style={{ marginTop: 8 }}>{list.map((h) => <div key={h.key} className="row wrap" style={{ gap: 8 }}>
      <Switch label={<><b>{h.name}</b><small>{h.major ? `Major: ${fmt(h.from)} to ${fmt(h.to)}` : `Day only: ${fmt(h.day)}`}</small></>} value={!p.skip.includes(h.key)} onChange={(on) => save({ ...p, skip: on ? p.skip.filter((k) => k !== h.key) : [...p.skip, h.key] })} />
      <button type="button" className="link" aria-label={`Preview ${h.name}`} onClick={() => { setPreview(h.key); go('/') }}>Preview</button>
    </div>)}</div></details>}
  </div>
}
