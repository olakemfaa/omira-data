// The parts every screen leans on: talking to the server, moving between pages, and who is signed in.
import { partAt } from '../../shared/access.ts'
import { applyHoliday, setPreview } from './holidays.tsx'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { create } from 'zustand'
import { applyChanges, look } from '../../shared/custom.ts'
import type { ModuleKey, Role } from '../../shared/schema.ts'

import { savedMoment } from './personal-events.ts'
export type User = { personalDates?: {birthday?:string;start_date?:string}; id: string; name: string; email: string; username: string | null; role: Role; status: string; phone: string | null; avatar: string | null; mfa: boolean; grants: Record<ModuleKey, number>; badge: string | null; brainOff: ModuleKey[]; staffId: string | null; staff: any; timezone: string | null; prefs: any; /** What is still missing from their staff record. */ todo?: string[] }
export type Session = { joining?: { approve: boolean; invite: boolean }; executiveId?: string | null; workspace?: import('../../shared/workspaces.ts').ProfileInfo; user: User | null; site: { company: string; setup: boolean; needsCode: boolean; requests: boolean }; csrf: string; pushKey: string; unread: number; requests: number; chat: number; /** Tasks they have not answered yet. */ tasks?: number }
type Toast = { id: number; text: string; bad?: boolean; undo?: () => void; act?: [string, () => void] }
type App = { session: Session | null; failed: string; version: number; theme: 'light' | 'dark'; toasts: Toast[]; brain: boolean; search: boolean; menu: boolean; ctx: { resource?: string; id?: string; page?: string; title?: string }; /** A message box is open or about to open, so the dialer waits. */ hold: boolean; /** The place on the dialer where a missed-call line goes. */ spot: HTMLElement | null }
export const useApp = create<App>(() => ({ session: null, failed: '', version: 0, theme: 'light', toasts: [], brain: false, search: false, menu: false, ctx: {}, hold: false, spot: null }))
export const set = useApp.setState, get = useApp.getState
export const useUser = () => useApp((s) => s.session!.user!)
export const can = (m: ModuleKey, l = 2) => (get().session?.user?.grants[m] ?? 0) >= l
/** One thing inside a page, such as a layer of the map: 2 to see it, 3 for everything. The server checks the same. */
export const canPart = (key: string, l = 2) => { const u = get().session?.user; return !!u && (u.role === 'owner' || partAt(u.grants, key, u.role === 'admin') >= l) }
export const isAdmin = () => ['owner', 'admin'].includes(get().session?.user?.role ?? ''), isOwner = () => get().session?.user?.role === 'owner'

// ---------- server ----------
export class ApiError extends Error { code: string; status: number; constructor(m: string, code: string, status: number) { super(m); this.code = code; this.status = status } }
const profileKey = 'omira:workspace'
const requested = new URLSearchParams(location.search).get('workspace')
if (requested === 'icl' || requested === 'omira' || requested === 'naijomi') {
  sessionStorage.setItem(profileKey, requested)
  const clean = new URL(location.href); clean.searchParams.delete('workspace'); history.replaceState(history.state, '', clean)
}
export type Profile = 'omira' | 'icl' | 'naijomi'
export const isIcl = () => sessionStorage.getItem(profileKey) === 'icl'
/** Naijomi is an app of its own. In its profile only the Naijomi pages show, and nothing of Omira's is asked for or changed. */
export const isNaijomi = () => sessionStorage.getItem(profileKey) === 'naijomi'
export const isOmira = () => !isIcl() && !isNaijomi()
export const hasTab = (path: string) => path === '/' || (isNaijomi() ? path.startsWith('/naijomi') : !isIcl() || !!get().session?.workspace?.tabs.includes(path))
export const profileUrl = (url: string) => isIcl() && url?.startsWith('/api/') ? url + (url.includes('?') ? '&' : '?') + 'workspace=icl' : url
export const switchProfile = (next: Profile, to = '/') => {
  sessionStorage.setItem(profileKey, next)
  location.replace(to)
}
const profileHeaders = (): Record<string,string> => isIcl() ? { 'x-workspace': 'icl' } : {}
const head = (): Record<string, string> => ({ ...profileHeaders(), 'x-csrf': get().session?.csrf ?? '' })
export async function api<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const form = body instanceof FormData; let r: Response
  try { r = await fetch(url, { method, headers: { ...profileHeaders(), ...(method !== 'GET' ? head() : {}), ...(body !== undefined && !form ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : form ? body : JSON.stringify(body) }) } catch { throw new ApiError('No connection. Check your internet and try again.', 'offline', 0) }
  const j: any = await r.json().catch(() => ({})); if (r.ok) {
    // A saved call or meeting may have a message ready. A booked meeting always does, so the next call waits for its box.
    if (!isIcl() && method !== 'GET' && /^\/api\/(calls|dialer|r\/meetings|meetings)\b/.test(url)) { const b = body as any; if ((b?.outcome ?? b?.wrap?.outcome) === 'Meeting booked') set({ hold: true }); dispatchEvent(new Event('outbox')) }
    const p = get().session?.user?.prefs?.personal
    if (p && isOmira() && method !== 'GET') {
      try { savedMoment(p,method,url,body) } catch { /* Cosmetic feedback must never interrupt a save. */ }
    }
    return j
  }
  const e = new ApiError(j.error?.message ?? 'Something went wrong. Try again.', j.error?.code ?? 'error', r.status); if (e.code === 'workspace_access' && isIcl()) switchProfile('omira')
  if (e.code === 'signed_out' && get().session?.user) void refresh(); throw e
}
/** Reads an answer that arrives line by line while it is being written. */
export async function stream(url: string, body: unknown, on: (m: any) => void, signal?: AbortSignal) {
  const r = await fetch(url, { method: 'POST', headers: { ...head(), 'content-type': 'application/json' }, body: JSON.stringify(body), signal }); if (!r.ok || !r.body) { const j: any = await r.json().catch(() => ({})); throw new ApiError(j.error?.message ?? 'Something went wrong. Try again.', j.error?.code ?? 'error', r.status) }
  if (/application\/json/.test(r.headers.get('content-type') ?? '')) return on({ t: 'done', ...(await r.json()) }); const dec = new TextDecoder(), reader = r.body.getReader(); let buf = ''
  for (;;) { const { done, value } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i: number; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l.trim()) on(JSON.parse(l)) } }
}
export async function refresh() {
  try { const session = await api<Session>('GET', '/api/session'); try { const l = await api('GET', '/api/app/look'); applyChanges(l.changes); paint() } catch { /* the plain look is fine */ } set((s) => ({ session, failed: '', version: s.version + 1 })) } catch (e) { set({ failed: (e as Error).message }) }
}
// What was read last is shown at once while the newest is fetched, so moving around feels instant.
const kept = new Map<string, any>(), watching = new Map<string, Set<() => void>>()
const accessKey = (s: Session | null) => JSON.stringify([s?.user?.id, s?.user?.role, s?.user?.grants, s?.executiveId, s?.joining, s?.user?.staffId])
let generation = 0
useApp.subscribe((s, was) => {
  if (s.session !== was.session && accessKey(s.session) !== accessKey(was.session)) { kept.clear(); generation++ }
})
export const canJoin = () => !!(get().session?.joining?.approve || get().session?.joining?.invite)
/** Reads a page of data. Pass null to wait. */
export function useGet<T = any>(url: string | null, every = 0, latestOnly = false) {
  const read = useRef(0)
  const access = useApp(s => accessKey(s.session))
  const [, draw] = useState(0), [error, setError] = useState<ApiError | null>(null), [busy, setBusy] = useState(false), last = useRef<string | null>(null)
  const load = useCallback(async () => { if (!url) return; const ticket = ++read.current; setBusy(true); try { const stamp = generation, value = await api('GET', url); if (stamp !== generation || (latestOnly && ticket !== read.current)) return; kept.set(url, value); if (kept.size > 120) kept.delete(kept.keys().next().value!); if (last.current === url) setError(null) } catch (e) { if (last.current === url && (!latestOnly || ticket === read.current)) setError(e as ApiError) } finally { if (!latestOnly || ticket === read.current) { setBusy(false); draw((x) => x + 1) } } }, [url, access, latestOnly])
  useEffect(() => { last.current = url; if (!url) return; setError(null); void load(); const w = watching.get(url) ?? new Set(); w.add(load); watching.set(url, w); const t = every ? setInterval(() => { if (!document.hidden) void load() }, every * 1000) : 0; return () => { w.delete(load); if (t) clearInterval(t) } }, [url, load, every])
  const data = url ? (kept.get(url) as T | undefined) : undefined; return { data, error: data ? null : error, loading: !data && !error && !!url, busy, reload: load, put: (v: T) => { if (url) { if (latestOnly) { read.current++; setBusy(false) } kept.set(url, v); draw((x) => x + 1) } } }
}
/** Reads everything again that starts with one of these addresses. */
/** The refresh button: reads everything on the screen again and keeps what somebody is typing. When the app itself has been updated, the page opens again in the new version. */
export async function refreshAll() {
  stale(''); await refresh(); try { const t = await (await fetch('/', { cache: 'no-store' })).text(), now = /\/assets\/[\w.-]+\.js/.exec(t)?.[0]; if (now && !document.querySelector(`script[src$="${now}"]`)) location.reload() } catch { throw new Error('No connection. Nothing was refreshed.') }
}
export function stale(...starts: string[]) { for (const [u, w] of watching) if (starts.some((s) => u.startsWith(s))) for (const f of w) f(); for (const u of [...kept.keys()]) if (starts.some((s) => u.startsWith(s)) && !watching.get(u)?.size) kept.delete(u) }
export const qs = (o: Record<string, any>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v)); const s = p.toString(); return s ? '?' + s : '' }

let next = 1
export const toast = (text: string, o: { bad?: boolean; undo?: () => void; act?: [string, () => void] } = {}) => { const id = next++; set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, ...o }] })); setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), o.undo || o.bad || o.act ? 8000 : 3500) }
export const oops = (e: unknown) => { if ((e as any)?.name !== 'AbortError') toast((e as Error).message || 'Something went wrong. Try again.', { bad: true }) }
/** Runs a save or other action once, with a busy flag and a clear message when it fails. */
export function useAct() { const [busy, setBusy] = useState(false), on = useRef(false); const act = useCallback(async (f: () => Promise<unknown>, done?: string) => { if (on.current) return false; on.current = true; setBusy(true); try { await f(); if (done) toast(done); return true } catch (e) { oops(e); return false } finally { on.current = false; setBusy(false) } }, []); return [busy, act] as const }

// ---------- pages ----------
const moved = new Set<() => void>(), here = () => location.pathname + location.search
/** How many screens deep this tab is inside the app. It is kept with each screen, so it survives a reload. */
const depth = () => Number(history.state?.n) || 0
let lastPath = location.pathname
/** Puts a page back where it was scrolled to. The rows may still be loading, so it keeps trying for a moment, and stops if the person scrolls. */
function scrollBack(y: number) { const end = Date.now() + 2500; let on = true; const stop = () => { on = false }, evs = ['wheel', 'touchstart', 'pointerdown', 'keydown']; for (const e of evs) addEventListener(e, stop, { once: true, passive: true }); const at = location.pathname, step = () => { const m = document.getElementById('main'); if (on && at === location.pathname && m) { m.scrollTo(0, y); if (Math.abs(m.scrollTop - y) > 2 && Date.now() < end) { requestAnimationFrame(step); return } } for (const e of evs) removeEventListener(e, stop) }; requestAnimationFrame(step) }
window.addEventListener('popstate', () => { const other = lastPath !== location.pathname, y = Number(history.state?.y) || 0; lastPath = location.pathname; moved.forEach((f) => f()); if (other) scrollBack(y) })
export function go(to: string, o: { replace?: boolean; keep?: boolean } = {}) { if (/^https?:/.test(to)) { const u = new URL(to); if (u.origin !== location.origin || u.pathname.startsWith('/api/')) { window.open(to, '_blank', 'noopener'); return } to = u.pathname + u.search } if (to === here()) return; const path = location.pathname; if (!o.replace) history.replaceState({ ...history.state, y: document.getElementById('main')?.scrollTop ?? 0 }, ''); history[o.replace ? 'replaceState' : 'pushState']({ n: depth() + (o.replace ? 0 : 1) }, '', to); lastPath = location.pathname; moved.forEach((f) => f()); if (!o.keep && location.pathname !== path) document.getElementById('main')?.scrollTo(0, 0) }
/** Everything about the team in Nigeria wears green instead of red. */
export const ngPage = (p: string) => /^\/(forms|apply|f|skills|ratings)(\/|$|\?)/.test(p) || /^\/(r\/(staff|approved_vas|staff_payments|placements|worklogs|applicants|interviews|positions|checkins|misconduct|daily_reports)|stats\/(staff|approved_vas|staff_payments|placements|worklogs|applicants|interviews|positions|checkins|misconduct|daily_reports)|money\/(payroll|archive)|ops|team)(\/|$)/.test(p)
/** The app's colours on this device: the standard red and black, or Nigerian green and white everywhere. */
export const palette = (): 'standard' | 'ng' => { try { return localStorage.getItem('omira.palette') === 'ng' ? 'ng' : 'standard' } catch { return 'standard' } }
let teamOn = false
export const teamLook = (on: boolean) => { teamOn = on; const ng = palette() === 'ng' && isOmira(); document.documentElement.toggleAttribute('data-nigerian', ng); if ((on || ng) && isOmira()) document.documentElement.dataset.team = 'ng'; else delete document.documentElement.dataset.team }
export const setPalette = (v: 'standard' | 'ng') => { try { localStorage.setItem('omira.palette', v) } catch { /* private browsing */ } setPreview(null) }
/** The page above this one, for when the app was opened straight here from a link or a notification. */
const above = () => { const p = location.pathname.split('/').filter(Boolean); return p[0] === 'data' && p.length > 1 ? (p.length > 2 ? '/' + p.slice(0, -1).join('/') : '/data') : p.length > 2 || ['chat', 'forms', 'stats'].includes(p[0]!) && p.length > 1 ? '/' + p.slice(0, -1).join('/') : '/' }
/** There is a screen to go back to, on every page but a dashboard that was opened first. */
export const deep = () => depth() > 0
export const useCanBack = () => { useUrl(); return depth() > 0 || location.pathname !== '/' }
export const goBack = () => { if (depth() > 0) history.back(); else go(above(), { replace: true }) }
/** Out of a form's preview in one press, however many questions were opened: back to the form in an installed app, or closes the tab it was opened in. */
export const leavePreview = () => { if (depth() > 0) return history.go(-1 - (Number(history.state?.steps) || 0)); window.close(); setTimeout(() => go('/forms', { replace: true }), 250) }
export const useUrl = () => useSyncExternalStore((f) => { moved.add(f); return () => moved.delete(f) }, here)
export const usePath = () => useUrl().split('?')[0]!
/** The settings of a page (filters, period, open record) live in the address, so Back works and links can be shared. */
export function useParams(): [Record<string, string>, (o: Record<string, string | null | undefined>, push?: boolean) => void] { const u = useUrl(), q = Object.fromEntries(new URLSearchParams(u.split('?')[1] ?? '')); return [q, (o, push) => { const n = new URLSearchParams(location.search); for (const [k, v] of Object.entries(o)) if (v === null || v === undefined || v === '') n.delete(k); else n.set(k, v); const s = n.toString(); go(location.pathname + (s ? '?' + s : ''), { replace: !push, keep: true }) }] }
/** Tells the Brain, the title bar and Omira Watch what is on screen. */
export function usePage(title: string, ctx: { resource?: string; id?: string } = {}) { useEffect(() => { document.title = `${title} | ${isIcl() ? 'icL Digital Services' : isNaijomi() ? 'Naijomi' : 'OMIRA DATA'}`; set({ ctx: { ...ctx, page: title, title } }) }, [title, ctx.resource, ctx.id]) }

// ---------- look ----------
export function paint() { const d = document.documentElement, want = localStorage.getItem('look') ?? 'dark', theme = want === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : (want as 'light' | 'dark'); d.dataset.theme = theme; teamLook(teamOn); d.dataset.workspace = isIcl() ? 'icl' : isNaijomi() ? 'naijomi' : 'omira'; applyHoliday(); document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#000000' : '#ffffff'); if (look.color && isOmira() && palette() !== 'ng' && !d.dataset.holiday) d.style.setProperty('--brand', look.color); else d.style.removeProperty('--brand'); set({ theme }) }
export const setLook = (v: 'auto' | 'light' | 'dark') => { localStorage.setItem('look', v); paint() }
window.addEventListener('omira-holiday', paint)
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', paint)

// ---------- words and numbers ----------
const N = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }), C = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
export const num = (v: any) => (v === null || v === undefined || v === '' ? '' : N.format(Number(v))), short = (v: number) => (Math.abs(v) >= 10_000 ? C.format(v) : N.format(v))
export const usd = (v: any) => (v === null || v === undefined || v === '' ? '' : `${Number(v) < 0 ? '-' : ''}$${Math.abs(Number(v)).toLocaleString('en-US', { minimumFractionDigits: Number(v) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`), ngn = (v: any) => (v === null || v === undefined || v === '' ? '' : `₦${Math.round(Number(v)).toLocaleString('en-US')}`)
export const unit = (v: number, u?: string | null) => (u === 'usd' ? (Math.abs(v) >= 10_000 ? `${v < 0 ? '-' : ''}$${C.format(Math.abs(v))}` : usd(Math.round(v * 100) / 100)) : u === 'ngn' ? `₦${short(v)}` : u === 'percent' || u === '%' ? `${N.format(v)}%` : short(v))
export const zone = () => get().session?.user?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone
export const day = (v?: string | null, o: Intl.DateTimeFormatOptions = {}) => { if (!v) return ''; const only = v.length === 10, d = new Date(only ? v + 'T12:00:00Z' : v); return Number.isNaN(+d) ? v : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}), timeZone: only ? 'UTC' : zone(), ...o }) }
export const time = (v?: string | null) => { if (!v) return ''; if (/^\d\d:\d\d/.test(v)) { const [h, m] = v.split(':').map(Number); return `${h! % 12 || 12}:${String(m).padStart(2, '0')} ${h! < 12 ? 'AM' : 'PM'}` } return new Date(v).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: zone() }) }
export const when = (v?: string | null) => (v ? `${day(v)}, ${time(v)}` : '')
export const ago = (v?: string | null) => { if (!v) return ''; const s = (Date.now() - Date.parse(v)) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} hr ago` : s < 7 * 86400 ? `${Math.floor(s / 86400)} day${s < 2 * 86400 ? '' : 's'} ago` : day(v) }
export const monthName = (m?: string | null) => (m ? new Date(m + '-15T12:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '')
export const clock = (s?: number | null) => { const v = Math.max(0, Math.round(Number(s ?? 0))), h = Math.floor(v / 3600); return `${h ? h + ':' : ''}${String(Math.floor((v % 3600) / 60)).padStart(h ? 2 : 1, '0')}:${String(v % 60).padStart(2, '0')}` }
export const size = (b?: number | null) => (!b ? '0 KB' : b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`)
export const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : ''), many = (n: number, one: string, more = one + 's') => `${num(n)} ${n === 1 ? one : more}`
export const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: zone() }).format(new Date())
/** A date and time field shows the person's own time and is kept as one exact moment. */
export const toInput = (iso?: string | null) => { if (!iso) return ''; const d = new Date(iso), p = new Intl.DateTimeFormat('en-CA', { timeZone: zone(), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d), g = (t: string) => p.find((x) => x.type === t)!.value; return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}` }
export const fromInput = (v: string) => { if (!v) return null; const guess = new Date(v + ':00Z'), off = new Date(toInput(guess.toISOString()) + ':00Z').getTime() - guess.getTime(); return new Date(guess.getTime() - off).toISOString() }
export function download(url: string) { const a = document.createElement('a'); a.href = profileUrl(url); a.download = ''; document.body.append(a); a.click(); a.remove() }
export const copy = async (t: string, said = 'Copied') => { try { await navigator.clipboard.writeText(t); toast(said) } catch { // Safari refuses when the text came a moment after the tap, so the older way is tried before giving up.
    const b = document.createElement('textarea'); b.value = t; b.readOnly = true; b.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px'; const was = document.activeElement as HTMLElement | null; (was?.closest('dialog') ?? document.body).append(b); b.focus(); b.setSelectionRange(0, t.length); let ok = false; try { ok = document.execCommand('copy') } catch { /* not allowed */ } b.remove(); was?.focus?.(); if (ok) toast(said); else toast('Could not copy. Select the text and copy it by hand.', { bad: true }) } }
export function useDebounced<T>(v: T, ms = 250) { const [d, setD] = useState(v); useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t) }, [v, ms]); return d }
export function useWide(min = 900) { return useSyncExternalStore((f) => { const m = matchMedia(`(min-width:${min}px)`); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, () => matchMedia(`(min-width:${min}px)`).matches) }

// ---------- problems and presence ----------
let sent = 0
export function report(message: string, stack = '') { if (!get().session?.user || sent++ > 8 || /ResizeObserver|Failed to fetch|Load failed|NetworkError/i.test(message)) return; void api('POST', '/api/issue', { message: message.slice(0, 480), stack: stack.slice(0, 5900), page: location.pathname }).catch(() => undefined) }
window.addEventListener('error', (e) => report(e.message, e.error?.stack)); window.addEventListener('unhandledrejection', (e) => { if (!(e.reason instanceof ApiError) && e.reason?.name !== 'AbortError') report(String(e.reason?.message ?? e.reason), e.reason?.stack) })
export const deviceInfo = () => ({ screen: `${screen.width}x${screen.height}`, language: navigator.language, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })
