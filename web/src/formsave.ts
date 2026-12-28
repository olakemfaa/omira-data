// Keeps what somebody has filled in: at once on their own device, and a moment later on the server with the files they added.
// Both are kept for 12 hours after the last answer. Files go up in small pieces, so a weak connection carries on where it stopped.
import { useEffect, useRef, useState } from 'react'
import { empty, KEPT_HOURS, type Answers } from '../../shared/forms.ts'
import { api, ApiError } from './lib.ts'

/** A file they chose. Once the server has it, kept says where. After coming back only that is left. */
export type Mine = File & { kept?: { id: string; url: string; size: number; here?: boolean }; secs?: number }
export const bytes = (f: Mine) => f.kept?.size ?? f.size
/** An address to show or play the file from. The second part lets go of it again. */
export function look(f: Mine | undefined): [string, () => void] { if (!f) return ['', () => undefined]; if (f.kept && !f.kept.here) return [f.kept.url, () => undefined]; const u = URL.createObjectURL(f); return [u, () => URL.revokeObjectURL(u)] }
export type Going = { pct: number; state: 'going' | 'waiting' | 'bad' | 'ok' }
type Local = { A: Answers; email?: string; at: number; key?: string; rev?: number }
const HOLD = KEPT_HOURS * 36e5, wait = (ms: number) => new Promise<void>((ok) => { const t = setTimeout(done, ms); function done() { clearTimeout(t); removeEventListener('online', done); ok() } addEventListener('online', done) })
const get = (k: string): Local | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') } catch { return null } }, put = (k: string, v: Local) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* private browsing */ } }, drop = (k: string) => { try { localStorage.removeItem(k) } catch { /* private browsing */ } }
/** "9:40 PM today", in their own time. */
export function by(ms: number) { const d = new Date(ms), day = (x: Date) => x.toDateString(), t = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }), next = new Date(); next.setDate(next.getDate() + 1); return day(d) === day(new Date()) ? `${t} today` : day(d) === day(next) ? `${t} tomorrow` : `${t} on ${d.toLocaleDateString('en-US', { weekday: 'long' })}` }

type Found = { A: Answers; email: string; files: Record<string, Mine[]> }
export function useKept(slug: string, o: { server: { current: boolean }; gone: () => void }) {
  const lk = `form:${slug}`, base = `/api/f/${slug}/draft`, S = useRef({ key: '', rev: 0, until: 0, A: {} as Answers, email: '', dirty: false, timer: 0, saving: null as Promise<void> | null, chain: Promise.resolve(), off: false }), s = S.current, going = useRef(new Map<Mine, Going>()), [, tick] = useState(0), say = (f: Mine, g: Going | null) => { if (g) going.current.set(f, g); else going.current.delete(f); tick((n) => n + 1) }
  const local = () => put(lk, { A: s.A, email: s.email, at: Date.now(), key: s.key || undefined, rev: s.rev })
  const over = () => { clear(); o.gone() }, clear = () => { clearTimeout(s.timer); Object.assign(s, { key: '', rev: 0, until: 0, A: {}, email: '', dirty: false }); going.current.clear(); drop(lk) }
  const lost = (e: unknown) => { if (e instanceof ApiError && e.code === 'draft_gone') { over(); return true } if (e instanceof ApiError && e.code === 'draft_sent') { clear(); return true } return false }
  /** Saves on the server now. Throws when that is not possible. */
  const now = async (): Promise<void> => { clearTimeout(s.timer); if (s.saving) await s.saving.catch(() => undefined); if (s.key && !s.dirty) return; s.dirty = false; s.saving = api('POST', base, { key: s.key || undefined, answers: s.A, email: s.email || null }).then((r) => { s.key = r.key; s.rev = r.rev; s.until = Date.parse(r.until); local(); tick((n) => n + 1) }).catch((e) => { s.dirty = true; lost(e); throw e }).finally(() => { s.saving = null }); return s.saving }
  /** The answers changed. */
  const change = (A: Answers, email: string) => { if (s.off) return; s.A = A; s.email = email; s.dirty = true; s.until = Date.now() + HOLD; local(); if (o.server.current) { clearTimeout(s.timer); s.timer = window.setTimeout(() => void now().catch(() => undefined), 900) } }
  const send1 = async (q: string, f: Mine): Promise<void> => {
    if (f.kept || !going.current.has(f)) return; let tries = 0, start: any = null, at = 0; const alive = () => going.current.has(f) && !s.off
    for (;;) { if (!alive()) return; try {
      if (!s.key) await now(); if (!start) { start = await api('POST', `${base}/${s.key}/file`, { q, name: f.name, size: f.size, secs: f.secs }); at = start.got }
      const b = new FormData(); b.append('file', f.slice(at, at + start.part), 'part.bin'); const r = await api('POST', `${base}/${s.key}/file/${start.id}?at=${at}`, b); at = r.got; tries = 0; if (!alive()) return
      if (r.done) { f.kept = { id: start.id, url: `${base}/${s.key}/file/${start.id}`, size: f.size, here: true }; s.until = Date.now() + HOLD; local(); say(f, { pct: 100, state: 'ok' }); return } say(f, { pct: Math.round((at / f.size) * 100), state: 'going' })
    } catch (e) { if (lost(e) || !alive()) return; const x = e as ApiError, again = !x.status || x.status === 429 || x.status === 409 || x.status >= 500; if (x.code === 'upload_gone') start = null; if ((!again && x.code !== 'upload_gone') || ++tries > 8) { say(f, { pct: 0, state: 'bad' }); return } say(f, { pct: Math.round((at / f.size) * 100), state: 'waiting' }); await wait(Math.min(15_000, 1000 * 2 ** tries)); if (alive()) say(f, { pct: Math.round((at / f.size) * 100), state: 'going' }) } }
  }
  const queue = (q: string, f: Mine) => { say(f, { pct: 0, state: 'going' }); s.chain = s.chain.then(() => send1(q, f)).catch(() => undefined) }
  /** The files of a question changed: new ones go up, removed ones go away. */
  const files = (q: string, was: Mine[], is: Mine[]) => { if (s.off || !o.server.current) return; for (const f of was) if (!is.includes(f)) { say(f, null); if (f.kept && s.key) void api('DELETE', `${base}/${s.key}/file/${f.kept.id}`).catch(() => undefined) } for (const f of is) if (!was.includes(f) && !f.kept) queue(q, f) }
  /** Waits until every file has arrived, and tries the ones that failed again. */
  const settle = async (all: Record<string, Mine[]>) => { for (const [q, l] of Object.entries(all)) for (const f of l) if (!f.kept && going.current.get(f)?.state !== 'going' && going.current.get(f)?.state !== 'waiting') queue(q, f); await s.chain; return Object.values(all).flat().every((f) => f.kept) }
  const load = async (): Promise<Found | null> => {
    const link = /[#&]go=([\w-]{20,60})/.exec(location.hash)?.[1]; if (link) history.replaceState(history.state, '', location.pathname + location.search); const l = get(lk); if (!link && !l) return null; if (!link && l!.at && Date.now() - l!.at > HOLD) { over(); return null }
    const A = l?.A ?? {}, key = link ?? l?.key, mine: Found = { A, email: l?.email ?? '', files: {} }; let r: any = null
    if (key && o.server.current) try { r = await api('GET', `${base}/${key}`) } catch (e) { const c = (e as ApiError).code; if (c === 'draft_gone') { if (link && l && link !== l.key) drop(lk); over(); return null } if (c === 'draft_sent') { clear(); return null } }
    const newer = r && (link || (r.rev ?? 0) > (l?.rev ?? 0)), out: Found = r ? { A: newer ? r.answers : A, email: (newer ? r.email : l?.email) ?? '', files: {} } : mine; for (const x of r?.files ?? []) (out.files[x.q] ??= []).push(Object.assign(new File([], x.name, { type: x.type }), { kept: { id: x.id, url: `${base}/${key}/file/${x.id}`, size: x.size }, secs: x.secs }))
    if (!Object.values(out.A).some((v) => !empty(v)) && !Object.keys(out.files).length && !out.email) return null; Object.assign(s, { key: r ? key : '', rev: r?.rev ?? 0, A: out.A, email: out.email, until: r ? Date.parse(r.until) : (l?.at || Date.now()) + HOLD, dirty: !r || !newer }); local(); return out
  }
  // A page left open past its time says so when they come back to it.
  useEffect(() => { const f = () => { if (document.visibilityState === 'visible' && s.until && s.until < Date.now() && !s.off) over() }; document.addEventListener('visibilitychange', f); return () => { document.removeEventListener('visibilitychange', f); clearTimeout(s.timer) } }, [])
  return {
    change, files, settle, load, now, going: (f: Mine) => going.current.get(f), get until() { return s.until }, get key() { return s.key }, link: () => `${location.origin}/f/${slug}#go=${s.key}`,
    /** Start again: nothing is kept. */ restart: () => { const k = s.key; clear(); if (k) void api('DELETE', `${base}/${k}`).catch(() => undefined) },
    /** Sent: nothing more to keep. */ sent: () => { clear(); s.off = true },
  }
}
export type Keeper = ReturnType<typeof useKept>
