// Industry research: what each industry would bring before anything is scraped. Ola asked for it on January 2, 2027.
// Counts come from the two nationwide directories the lead scraper saved on this computer (research-worker.ts).
// Neither directory has names of decision-makers, and websites hold more emails than the directories do. So what a full search
// would bring is an estimate, learnt from the industries that were already scraped, and the page always says so.
import { fork, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { cpus, freemem } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { AppError, config, log, notFound } from './config.ts'
import { all, json, now, one, run, tx, uuid } from './db.ts'
import { AT_ONCE, finding } from './finder.ts'
import { csv, sendFile, type Route } from './http.ts'
import { industryOf } from './industries.ts'
import { KINDS, readAsk, STATES, typeOf, type Kind } from './kinds.ts'
import { readName, scraperFor, stateCode } from './labels.ts'
import type { Count } from './research-worker.ts'
import { addUp, sheetZones } from './sheets.ts'

const CODES = Object.keys(STATES), box = () => join(config.home, 'finder')
/** The states whose two directories are on this computer. */
const saved = () => { const dir = box(); if (!existsSync(dir)) return []; const f = new Set(readdirSync(dir)); return CODES.filter((c) => f.has(`map_${c}.parquet`) && f.has(`fsq_${c}.parquet`)) }

// ---- Counting: one state at a time, and never while a search runs. Each state is saved at once, so a restart loses nothing. ----
let worker: ChildProcess | null = null, busy: { run: string; state: string } | null = null, timer: NodeJS.Timeout | null = null, closing = false
const next = (ms: number) => { timer ??= setTimeout(() => { timer = null; step() }, ms).unref() }
const current = () => one('SELECT * FROM research_runs WHERE finished_at IS NULL ORDER BY at LIMIT 1')
const ownKinds = () => all("SELECT DISTINCT kind FROM research WHERE kind LIKE 'own:%'").map((r) => typeOf(r.kind as string)).filter((k): k is Kind => !!k?.own)
function queue(own: string | null, who: string | null) {
  const states = saved(); if (!states.length) throw new AppError(409, 'nothing', 'The directories are not on this computer yet. They are saved the first time a state is scraped.')
  run('INSERT INTO research_runs (id,at,who,own,total,left_states,failed) VALUES (?,?,?,?,?,?,?)', uuid(), now(), who, own, states.length, JSON.stringify(states), '[]'); next(10)
}
function keep(r: any, state: string, rows: Count[] | null, error?: string) {
  const left = json<string[]>(r.left_states, []).filter((x) => x !== state), failed = json<string[]>(r.failed, []); if (!rows) failed.push(state)
  tx(() => {
    if (rows) {
      if (r.own) run('DELETE FROM research WHERE state=? AND kind=?', state, r.own); else run('DELETE FROM research WHERE state=?', state)
      for (const x of rows) run('INSERT OR REPLACE INTO research (kind,state,label,n,phones,sites,emails,at) VALUES (?,?,?,?,?,?,?,?)', x.kind, state, x.label, x.n, x.phones, x.sites, x.emails, now())
    }
    run('UPDATE research_runs SET left_states=?, failed=?, finished_at=? WHERE id=?', JSON.stringify(left), JSON.stringify(failed), left.length ? null : now(), r.id)
  }); if (error) log('error', 'industry research', { state, error })
}
function step() {
  if (closing || busy) return; const r = current(); if (!r) { worker?.kill(); worker = null; return }
  if (finding() || (!config.test && freemem() < 500e6)) { worker?.kill(); worker = null; next(config.test ? 50 : 30_000); return }
  const state = json<string[]>(r.left_states, [])[0]; if (!state) { run('UPDATE research_runs SET finished_at=? WHERE id=?', now(), r.id); next(10); return }
  if (!worker) {
    const env: Record<string, string> = { NODE_NO_WARNINGS: '1' }; for (const k of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'USERPROFILE', 'HOME', 'LOCALAPPDATA', 'APPDATA']) if (process.env[k]) env[k] = process.env[k]!
    const p = worker = fork(join(import.meta.dirname, 'research-worker.ts'), ['count'], { env, execArgv: ['--max-old-space-size=512'], stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true, serialization: 'advanced' })
    const open = (b: typeof busy) => (b ? one('SELECT * FROM research_runs WHERE id=? AND finished_at IS NULL', b.run) : undefined)
    const gone = (why: string) => { if (worker !== p) return; worker = null; const b = busy; busy = null; if (closing || !b) return; const r = open(b); if (r) keep(r, b.state, null, why); next(1000) }
    p.on('error', (e) => gone(String(e))); p.on('exit', (code) => gone(`stopped (${code})`))
    p.on('message', (m: any) => { if (closing || worker !== p || !busy || busy.state !== m.state) return; const r = open(busy); busy = null; try { if (r) keep(r, m.state, m.rows ?? null, m.error) } catch (e) { log('error', 'industry research', { error: String(e).slice(0, 300) }) } next(config.test ? 1 : 400) })
  }
  const own = r.own ? typeOf(r.own as string) : null, kinds = own ? [own] : [...KINDS, ...ownKinds()]; busy = { run: r.id as string, state }
  worker.send({ cache: box(), state, kinds: kinds.map(({ key, label, name, cats, fsq, not, own }) => ({ key, label, name, cats, fsq, not, own })), rest: !own, threads: cpus().length > 2 ? 2 : 1, memory: 600 }, (e) => { if (e) worker?.kill() })
}
export function stopResearch() { closing = true; if (timer) clearTimeout(timer); worker?.kill(); worker = null }
/** Goes on with a count that a restart stopped, and counts everything once by itself the first time. */
export function researchBeat() { if (busy) return; if (current()) next(10); else if (!one('SELECT 1 x FROM research_runs LIMIT 1') && saved().length >= 25) queue(null, null) }

// ---- What we already have, and what that teaches about the rest. ----
type Have = { n: number; emails: number; dms: number }
/** Our own sheets, by industry and state. */
function ours() {
  const Z = sheetZones(), m = new Map<string, Map<string, Have>>()
  for (const s of all('SELECT id, name, state FROM sheets WHERE deleted_at IS NULL')) {
    const t = addUp(Z.get(s.id as string) ?? []) as any; if (!t.total) continue
    const sc = scraperFor(s as any), n = readName(s.name as string), st = sc?.state ?? (n.states.length === 1 ? n.states[0]! : stateCode(s.state)), key = sc?.kind ?? industryOf(n.type)?.key; if (!st || !key) continue
    const g = m.get(key) ?? new Map<string, Have>(), h = g.get(st) ?? { n: 0, emails: 0, dms: 0 }; h.n += t.total; h.emails += t.emails; h.dms += t.dms; g.set(st, h); m.set(key, g)
  }
  return m
}
const at = (L: number[], p: number) => { const s = [...L].sort((a, b) => a - b); if (!s.length) return 0; const i = (s.length - 1) * p, lo = Math.floor(i); return s[lo]! + (s[Math.min(s.length - 1, lo + 1)]! - s[lo]!) * (i - lo) }
type Rate = { low: number; mid: number; high: number }
const rate = (L: number[]): Rate => ({ low: at(L, 0.25), mid: at(L, 0.5), high: at(L, 0.75) })
/** Medical types. The national provider list names an owner or manager for them, so they bring more names. */
const health = new Set(KINDS.filter((k) => k.health?.length).map((k) => k.key))
type Row = { kind: string; state: string; label: string; n: number; phones: number; sites: number; emails: number; at: string }
/** Fewer than this in the directories says nothing about other industries. SEEN: how many businesses make a sheet count as scraped. */
const ENOUGH = 300, SEEN = 20
/** Measured on our sheets on January 2, 2027. Only used while there is nothing to learn from. */
const FIRST = { emails: { low: 0.55, mid: 0.95, high: 1.1 }, dms: { low: 0.05, mid: 0.13, high: 0.26 } }
/** A state counts as scraped when a fair part of its businesses is in our sheets. A handful that came in another way says nothing. */
const scraped = (h: Have | undefined, r: Row): h is Have => !!h && h.n >= SEEN && h.n >= r.n * 0.05
export function learn(L: Row[], have: Map<string, Map<string, Have>>, enough = ENOUGH) {
  const by = new Map<string, Row[]>(); for (const r of L) if (have.has(r.kind)) by.set(r.kind, [...(by.get(r.kind) ?? []), r])
  const pts: { kind: string; e: number; d: number; states: number }[] = []
  for (const [kind, g] of have) { let le = 0, ls = 0, e = 0, d = 0, states = 0; for (const r of by.get(kind) ?? []) { const h = g.get(r.state); if (scraped(h, r)) { states++; le += r.emails; ls += r.sites; e += h.emails; d += h.dms } } if (le >= enough && ls >= enough) pts.push({ kind, e: e / le, d: d / ls, states }) }
  const set = (h: boolean, not?: string) => { const P = pts.filter((p) => p.kind !== not); if (P.length < 3) return FIRST; const G = P.filter((p) => health.has(p.kind) === h); return { emails: rate(P.map((p) => p.e)), dms: rate((G.length >= 3 ? G : P).map((p) => p.d)) } }
  // What an industry brought in the states we have says more about its other states than other industries do, and more so the more states there are.
  const own = (kind: string) => { const s = set(health.has(kind)), p = pts.find((x) => x.kind === kind); if (!p) return s; const w = p.states / (p.states + 1), mix = (b: typeof s.dms, v: number) => { if (!v || !b.mid) return b; const mid = b.mid ** (1 - w) * v ** w; return { low: (mid * b.low) / b.mid, mid, high: (mid * b.high) / b.mid } }; return { emails: mix(s.emails, p.e), dms: mix(s.dms, p.d) } }
  // How far off the estimate would have been on each industry we already have, when it learns from the others only.
  const off = (f: 'e' | 'd') => (pts.length < 4 ? null : Math.round(at(pts.map((p) => (p[f] ? Math.abs(set(health.has(p.kind), p.kind)[f === 'e' ? 'emails' : 'dms'].mid - p[f]) / p[f] : 1)), 0.5) * 100))
  return { from: pts.length, set, own, off: { emails: off('e'), dms: off('d') } }
}
type Three = [number, number, number]
type Sum = { key: string; label: string; own: boolean; states: number; n: number; phones: number; sites: number; emails: number; have: Have; /** States that are in our sheets. */ done: number; likely: Three; dms: Three }
function add(rows: Row[], g: Map<string, Have> | undefined, T: ReturnType<typeof learn>): Sum {
  const f = rows[0]!, s = T.own(f.kind), o: Sum = { key: f.kind, label: f.label, own: f.kind.startsWith('own:'), states: rows.length, n: 0, phones: 0, sites: 0, emails: 0, have: { n: 0, emails: 0, dms: 0 }, done: 0, likely: [0, 0, 0], dms: [0, 0, 0] }
  for (const r of rows) {
    o.n += r.n; o.phones += r.phones; o.sites += r.sites; o.emails += r.emails; const h = g?.get(r.state); if (h) { o.have.n += h.n; o.have.emails += h.emails; o.have.dms += h.dms }
    // A state that was scraped counts with what it really brought.
    if (scraped(h, r)) { o.done++; for (const i of [0, 1, 2] as const) { o.likely[i] += h.emails; o.dms[i] += h.dms } } else (['low', 'mid', 'high'] as const).forEach((k, i) => { o.likely[i]! += r.emails * s.emails[k]; o.dms[i]! += r.sites * s.dms[k] })
  }
  o.likely = o.likely.map(Math.round) as Three; o.dms = o.dms.map(Math.round) as Three; return o
}
function table(state?: string) {
  const L = all('SELECT * FROM research') as any as Row[], have = ours(), T = learn(L, have), by = new Map<string, Row[]>(); for (const r of L) if (!state || r.state === state) { const l = by.get(r.kind); if (l) l.push(r); else by.set(r.kind, [r]) }
  return { rows: [...by].map(([k, R]) => add(R, have.get(k), T)).filter((r) => r.n >= 5 || r.own).sort((a, b) => b.likely[1] - a.likely[1]), learnt: { off: T.off, from: T.from }, L, have, T }
}
/** What the lead scraper looks for. A ready-made type is itself. Two things joined in one name are searched by the first one. */
const words = (l: string) => { if (/^Bars /.test(l)) return 'nightclubs'; const m = /^(.+?)(?:,.*)? and (.+)$/.exec(l); if (!m) return l; const a = m[1]!, last = m[2]!.split(' ').at(-1)!; return /s$/.test(a) ? a : `${a} ${last}` }
export const scrapeAs = (key: string, label: string): Kind | null => typeOf(/^cat:/.test(key) ? `own:${words(label)}` : key)
const progress = () => {
  const r = current(), last = one('SELECT finished_at FROM research_runs WHERE finished_at IS NOT NULL AND own IS NULL ORDER BY finished_at DESC LIMIT 1'), got = new Set(all('SELECT DISTINCT state FROM research').map((x) => x.state as string))
  return { running: r ? { own: r.own ? String(r.own).slice(4) : null, done: Number(r.total) - json<string[]>(r.left_states, []).length, total: Number(r.total), waiting: !busy && finding() } : null, counted: (last?.finished_at as string) ?? null, states: got.size, missing: CODES.filter((c) => !got.has(c)) }
}
const where = (q: Record<string, any>) => { const s = q.state || undefined; if (s && !STATES[s]) throw new AppError(422, 'state', 'Choose a U.S. state.'); return s as string | undefined }

export const researchRoutes = (route: Route) => {
  const N = { needs: ['research', 2] as ['research', 2] }, W = { needs: ['research', 3] as ['research', 3] }
  route('GET', '/api/research', N, (_a, q) => { const t = table(where(q.query)); return { ...progress(), names: Object.entries(STATES), rows: t.rows, learnt: t.learnt } })
  /** One industry, state by state. */
  route('GET', '/api/research/one', N, (_a, q) => {
    const key = String(q.query.key ?? ''), t = table(), R = t.L.filter((r) => r.kind === key); if (!R.length) throw notFound('That industry')
    return { ...add(R, t.have.get(key), t.T), learnt: t.learnt, by: R.map((r) => ({ ...add([r], t.have.get(key), t.T), state: r.state, name: STATES[r.state] })).sort((a, b) => b.likely[1] - a.likely[1]) }
  })
  /** Everything the Scrape box needs: what the scraper looks for, every state with its estimate, and how fast searches go here. */
  route('GET', '/api/research/plan', { needs: ['finder', 3] }, (_a, q) => {
    const key = String(q.query.key ?? ''), t = table(), R = t.L.filter((r) => r.kind === key), label = R[0]?.label ?? typeOf(key)?.label, k = label ? scrapeAs(key, label) : null; if (!k || !label) throw notFound('That industry')
    const kind = k.own ? `own:${k.label}` : k.key, by = new Map(R.map((r) => [r.state, add([r], t.have.get(key), t.T)])), going = new Set(all("SELECT states FROM finds WHERE kinds=? AND town IS NULL AND zip_codes IS NULL AND prepared_for IS NULL AND state NOT IN ('Done','Failed','Stopped')", JSON.stringify([kind])).flatMap((f) => json<string[]>(f.states, [])))
    const speeds = all("SELECT site_total, seconds FROM finds WHERE state='Done' AND seconds>0 AND site_total>200 ORDER BY created_at DESC LIMIT 80").map((f: any) => f.site_total / f.seconds)
    return { key, label, kind, looks: k.label, own: !!k.own, at: AT_ONCE, pace: Math.max(1, at(speeds, 0.5) || 5), states: CODES.map((c) => { const s = by.get(c); return { state: c, name: STATES[c], sites: s?.sites ?? 0, likely: s?.likely ?? [0, 0, 0], dms: s?.dms ?? [0, 0, 0], done: !!s?.done, going: going.has(c) } }) }
  })
  /** Counts an industry in somebody's own words. */
  route('POST', '/api/research/look', { ...W, about: 'Researched an industry', body: z.object({ text: z.string().trim().min(3).max(60) }) }, (a, q) => {
    const k = readAsk(q.body.text).kinds[0]; if (!k) throw new AppError(422, 'kind', 'Type a kind of business, such as cabinet makers.')
    const key = k.own ? `own:${k.label}` : k.key; q.note({ target: k.label }); if (one('SELECT 1 x FROM research WHERE kind=?', key)) return { key, label: k.label, ready: true }
    if (k.own && !one('SELECT 1 x FROM research_runs WHERE own=? AND finished_at IS NULL', key)) { if (Number(one('SELECT COUNT(*) n FROM research_runs WHERE own IS NOT NULL AND finished_at IS NULL')!.n) >= 5) throw new AppError(429, 'many', 'Five are being counted already. Wait for one to finish.'); queue(key, a.userId) }
    return { key, label: k.label, ready: false }
  })
  route('POST', '/api/research/count', { ...W, about: 'Counted every industry again' }, (a) => { if (one('SELECT 1 x FROM research_runs WHERE own IS NULL AND finished_at IS NULL')) throw new AppError(409, 'busy', 'The count is already running.'); queue(null, a.userId); return progress() })
  route('GET', '/api/research/export.csv', { ...N, about: 'Downloaded the industry research', kind: 'download' }, (_a, q) => {
    const st = where(q.query), t = table(st); return sendFile(q.reply, csv([['Industry research', st ? STATES[st] : 'Whole U.S.'], ['Likely emails and likely DM names are estimates, except for states that were already scraped.'], [], ['Industry', 'Businesses', 'With a phone', 'With a website', 'Emails listed now', 'Likely emails, low', 'Likely emails', 'Likely emails, high', 'Likely DM names, low', 'Likely DM names', 'Likely DM names, high', 'States scraped', 'Businesses we have', 'Emails we have', 'DM names we have'], ...t.rows.map((r) => [r.label, r.n, r.phones, r.sites, r.emails, ...r.likely, ...r.dms, r.done, r.have.n, r.have.emails, r.have.dms])]), 'text/csv; charset=utf-8', { download: 'industry-research.csv' })
  })
}
