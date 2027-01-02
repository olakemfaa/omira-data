// What Omira Brain knows how to find: names that sound alike, words that were typed or spoken wrong, and notes by meaning.
// Everything found is checked against the person's own access before it is shown.
import { createHash } from 'node:crypto'
import { config, log } from './config.ts'
import { all, count, database, json, now, one, run, setting, saveSetting, tx } from './db.ts'
import { part, level, type Actor } from './auth.ts'
import { getRow, phoneNorm, scope } from './crud.ts'
import { embed, embedReady } from './engines.ts'
import { byKey, REF_TABLES, type Resource } from '../shared/schema.ts'
import { aboutBank } from '../shared/forms.ts'

// ---------- names ----------
export const plain = (s: unknown) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
const SKIP = new Set(['the', 'and', 'of', 'inc', 'llc', 'co', 'company', 'corp', 'ltd', 'services', 'service', 'a', 'mr', 'mrs', 'ms'])
/** A rough spelling of how a word sounds, so "Shegun" finds "Segun" and "Maypel" finds "Maple". */
const sound = (w: string) => { const s = w.replace(/ph/g, 'f').replace(/[sc]h/g, 's').replace(/ck|c(?![eiy])|q/g, 'k').replace(/c/g, 's').replace(/z/g, 's').replace(/gh/g, '').replace(/v/g, 'f').replace(/x/g, 'ks').replace(/(.)\1+/g, '$1'); return s[0] + s.slice(1).replace(/[aeiouyhw]/g, '') }
function edits(a: string, b: string) { if (Math.abs(a.length - b.length) > 4) return 9; let p = Array.from({ length: b.length + 1 }, (_x, i) => i); for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j]! + 1, c[j - 1]! + 1, p[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c } return p[b.length]! }
export const word = (a: string, b: string) => { if (a === b) return 1; if (a.length >= 3 && b.startsWith(a)) return 0.9; const r = 1 - edits(a, b) / Math.max(a.length, b.length); return a.length >= 3 && b.length >= 3 && sound(a) === sound(b) ? Math.max(0.82, r) : r }
/** How well what was said matches a name, from 0 to 1. */
export function alike(said: string, name: string) { const a = plain(said), b = plain(name); if (!a || !b) return 0; if (a === b) return 1; const A = a.split(' ').filter((x) => !SKIP.has(x)), B = b.split(' ').filter((x) => !SKIP.has(x)); if (!A.length || !B.length) return 0; if (A.join('') === B.join('')) return 0.98; const each = A.map((x) => Math.max(...B.map((y) => word(x, y)))), s = each.reduce((x, y) => x + y, 0) / A.length; return s * (A.length > B.length ? 0.9 : 1) - (B.length > A.length ? 0.02 * Math.min(3, B.length - A.length) : 0) }
export function closest<T>(said: string, list: T[], name: (x: T) => string, min = 0.74): { hit: T | null; near: T[] } { const s = list.map((x) => ({ x, s: alike(said, name(x)) })).filter((x) => x.s >= min).sort((x, y) => y.s - x.s); if (!s.length) return { hit: null, near: [] }; const top = s.filter((x) => x.s >= s[0]!.s - 0.04); return top.length === 1 || (s[0]!.s >= 0.995 && s[1]!.s < 0.995) ? { hit: s[0]!.x, near: s.slice(1, 5).map((x) => x.x) } : { hit: null, near: top.slice(0, 6).map((x) => x.x) } }
export type Found = { hit: { id: string; name: string } | null; near: { id: string; name: string }[] }
/** "The Ironbound guy" means Ironbound. */
const bare = (s: string) => s.replace(/\b(the|that|this|those|our|my|guys?|lady|man|woman|dude|owners?|boss|people|folks|person|clients?|leads?|prospects?|from|at|one)\b/gi, ' ').replace(/[’']s\b/g, '').replace(/\s+/g, ' ').trim()
/** Finds one record by id, name, phone number or something close to its name. */
export function findRecord(a: Actor, key: string, said: string): Found {
  const t = said.trim(), none = { hit: null, near: [] }; if (!t) return none
  if (key === 'users') { if (/^(me|myself|i)$/i.test(t)) return { hit: { id: a.userId, name: a.name }, near: [] }; const l = all<{ id: string; name: string }>("SELECT id, name FROM users WHERE status='active'"); return l.find((x) => x.id === t) ? { hit: l.find((x) => x.id === t)!, near: [] } : closest(t, l, (x) => x.name) }
  const T = REF_TABLES[key]; if (!T || level(a, T.module) < 1) return none; const r = byKey[key], s = r ? scope(a, r) : { sql: '1=1', p: [] as any[] }, base = `SELECT t.id, t.${T.title} name FROM ${T.table} t WHERE t.deleted_at IS NULL AND ${s.sql}`, exact = one(`${base} AND t.id=?`, ...s.p, t); if (exact) return { hit: exact, near: [] }
  const d = phoneNorm(t); if (d.length >= 7 && r?.fields.some((f) => f.k === 'phone')) { const p = all(`${base} AND REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(t.phone,' ',''),'-',''),'(',''),')',''),'+','') LIKE ? LIMIT 5`, ...s.p, `%${d}%`); if (p.length) return p.length === 1 ? { hit: p[0], near: [] } : { hit: null, near: p } }
  const n = count(`SELECT COUNT(*) n FROM ${T.table}`); let l: any[]; if (n <= 4000) l = all(base, ...s.p); else { const w = plain(bare(t) || t).split(' ').filter((x) => x.length > 2 && !SKIP.has(x)).slice(0, 4); if (!w.length) return none; l = all(`${base} AND (${w.map(() => `t.${T.title} LIKE ?`).join(' OR ')}) LIMIT 800`, ...s.p, ...w.map((x) => `%${x}%`)); if (!l.length) l = all(`${base} AND (${w.map(() => `t.${T.title} LIKE ?`).join(' OR ')}) LIMIT 800`, ...s.p, ...w.map((x) => `%${x.slice(0, 3)}%`)) }
  const x = closest(t, l, (y) => y.name ?? ''), b = bare(t); return x.hit || x.near.length || !b || b === t ? x : closest(b, l, (y) => y.name ?? '')
}
/** Looks in every section the person may open, for when it is not clear what kind of thing was meant. */
export function findAnywhere(a: Actor, said: string) { const out: { section: string; id: string; name: string; s: number }[] = []; for (const k of ['clients', 'staff', 'applicants', 'leads', 'campaigns', 'forms', 'sheets', 'playbook']) { const f = findRecord(a, k, said); for (const x of [f.hit, ...f.near]) if (x) out.push({ section: k, id: x.id, name: x.name, s: alike(said, x.name) }) } return out.sort((x, y) => y.s - x.s).slice(0, 8) }

// ---------- notes by meaning ----------
type Doc = { key: string; resource: string; ref: string; title: string; text: string; link: string; at: string }
const long = (r: Resource) => r.fields.filter((f) => f.t === 'long' && !f.need).map((f) => f)
const SOURCES = ['clients', 'complaints', 'misconduct', 'quality', 'ops_calls', 'worklogs', 'daily_reports', 'checkins', 'playbook', 'proposals', 'meetings', 'deals', 'coaching', 'tasks', 'staff', 'leads', 'positions', 'campaigns', 'interviews']
const cut = (t: string, size = 1400) => { const out: string[] = []; let s = t; while (s.length > size) { const i = Math.max(s.lastIndexOf('\n', size), s.lastIndexOf('. ', size), size - 300); out.push(s.slice(0, i + 1)); s = s.slice(i + 1) } if (s.trim()) out.push(s); return out }
const nameIn = (r: Resource, x: any) => r.fields.filter((f) => f.t === 'ref' && ['clients', 'staff', 'leads'].includes(f.ref!) && x[f.k]).map((f) => one(`SELECT ${REF_TABLES[f.ref!]!.title} n FROM ${f.ref} WHERE id=?`, x[f.k])?.n).filter(Boolean).join(', ')
function* changed(since: string): Generator<{ resource: string; ref: string; gone: boolean; docs: Doc[] }> {
  for (const k of SOURCES) { const r = byKey[k]!, F = long(r); if (!F.length) continue; for (const x of all(`SELECT * FROM ${k} WHERE updated_at>? ${k === 'leads' ? "AND (((lead_at IS NOT NULL OR sheet_id IS NULL) AND COALESCE(notes,'')<>'') OR EXISTS (SELECT 1 FROM mind WHERE resource='leads' AND ref=leads.id AND key LIKE 'leads:%'))" : ''} ORDER BY updated_at`, since)) { const head = [x[r.title], nameIn(r, x)].filter((v) => v && String(v).length < 120).join(', ') || r.one, body = F.filter((f) => x[f.k]).map((f) => `${f.label}: ${x[f.k]}`).join('\n'); yield { resource: k, ref: x.id, gone: !!x.deleted_at || !body || (k === 'leads' && !x.lead_at && !!x.sheet_id), docs: cut(body).map((t, i) => ({ key: `${k}:${x.id}:${i}`, resource: k, ref: x.id, title: `${r.one}: ${head}`, text: t, link: `/r/${k}/${x.id}`, at: x[r.date ?? 'created_at'] ?? x.created_at })) } } }
  for (const x of all('SELECT * FROM applicants WHERE updated_at>?', since)) { const t = [x.position && `Applied for: ${x.position}`, x.city && `City: ${x.city}`, json<string[]>(x.skills, []).length && `Skills: ${json<string[]>(x.skills, []).join(', ')}`, x.experience && `Experience: ${x.experience}`, ...json<any[]>(x.answers, []).filter((q) => !q.maps && ['long', 'text'].includes(q.type)).map((q) => `${q.label}: ${q.value}`)].filter(Boolean).join('\n'); yield { resource: 'applicants', ref: x.id, gone: !!x.deleted_at || !t, docs: cut(t).map((s, i) => ({ key: `applicants:${x.id}:${i}`, resource: 'applicants', ref: x.id, title: `applicant: ${x.name}`, text: s, link: `/r/applicants/${x.id}`, at: x.created_at })) } }
  for (const c of all("SELECT * FROM calls WHERE updated_at>? AND (transcript IS NOT NULL OR summary IS NOT NULL OR COALESCE(notes,'')<>'' OR EXISTS (SELECT 1 FROM mind WHERE resource='calls' AND ref=calls.id))", since)) { const t = [c.summary && `Summary: ${c.summary}`, c.notes && `Notes: ${c.notes}`, c.transcript].filter(Boolean).join('\n'); yield { resource: 'calls', ref: c.id, gone: !!c.deleted_at || !t, docs: cut(t).slice(0, 25).map((s, i) => ({ key: `calls:${c.id}:${i}`, resource: 'calls', ref: c.id, title: `call: ${c.title}${c.outcome ? `, ${c.outcome}` : ''}`, text: s, link: `/sales/calls/${c.id}`, at: c.started_at })) } }
  for (const r of all("SELECT r.*, f.title, f.items, f.kind FROM form_responses r JOIN forms f ON f.id=r.form_id WHERE r.updated_at>? AND f.kind<>'application'", since)) { const A = json<any>(r.answers, {}), t = json<any[]>(r.items, []).filter((i) => ['long', 'text'].includes(i.type) && A[i.id] && !aboutBank(i)).map((i) => `${i.label}: ${A[i.id]}`).join('\n'); yield { resource: 'form_responses', ref: r.id, gone: !!r.deleted_at || !t, docs: cut(t).map((s, i) => ({ key: `form:${r.id}:${i}`, resource: 'form_responses', ref: r.id, title: `form answer: ${r.title}`, text: s, link: `/forms/${r.form_id}/responses?r=${r.id}`, at: r.at })) } }
  for (const d of all("SELECT * FROM library WHERE updated_at>?", since)) yield { resource: 'library', ref: d.id, gone: !!d.deleted_at || d.state !== 'ready', docs: all('SELECT idx, place, body FROM library_parts WHERE doc_id=? ORDER BY idx', d.id).map((p) => ({ key: `library:${d.id}:${p.idx}`, resource: 'library', ref: d.id, title: `${d.title}${p.place ? `, ${p.place}` : ''}`, text: p.body, link: `/brain/library/${d.id}?at=${p.idx}`, at: d.created_at })) }
  for (const c of all('SELECT c.*, u.name who FROM comments c LEFT JOIN users u ON u.id=c.user_id WHERE c.at>?', since)) if (byKey[c.resource]) yield { resource: 'comments', ref: c.id, gone: false, docs: [{ key: `comments:${c.id}:0`, resource: c.resource, ref: c.record_id, title: `comment by ${c.who} on a ${byKey[c.resource]!.one}`, text: c.body, link: `/r/${c.resource}/${c.record_id}`, at: c.at }] }
}
export function mindTables() { database().exec(`CREATE TABLE IF NOT EXISTS mind (key TEXT PRIMARY KEY, resource TEXT, ref TEXT, title TEXT, body TEXT, link TEXT, at TEXT, hash TEXT, vec BLOB); CREATE INDEX IF NOT EXISTS mind_ref ON mind(resource, ref); CREATE INDEX IF NOT EXISTS mind_todo ON mind(key) WHERE vec IS NULL; CREATE VIRTUAL TABLE IF NOT EXISTS mind_fts USING fts5(key UNINDEXED, title, body, tokenize='porter unicode61 remove_diacritics 2'); CREATE TABLE IF NOT EXISTS mind_meta (k TEXT PRIMARY KEY); CREATE INDEX IF NOT EXISTS leads_updated ON leads(updated_at);`)
  // Once (2026-12-19): the word index used to be found by key, which read the whole index for every change and froze the site during big scrapes.
  // Now each word-index row has the same rowid as its note, so it is found at once. Data-sheet rows that are not leads leave the Brain.
  const d = database(); if (!d.prepare("SELECT 1 x FROM mind_meta WHERE k='fts_rowid'").get()) { d.exec(`BEGIN; DELETE FROM mind WHERE resource='leads' AND ref IN (SELECT id FROM leads WHERE lead_at IS NULL AND sheet_id IS NOT NULL); DROP TABLE mind_fts; CREATE VIRTUAL TABLE mind_fts USING fts5(key UNINDEXED, title, body, tokenize='porter unicode61 remove_diacritics 2'); INSERT INTO mind_fts (rowid, key, title, body) SELECT rowid, key, title, body FROM mind; INSERT INTO mind_meta (k) VALUES ('fts_rowid'); COMMIT`) }
}
/** The word-index row of a note shares its rowid, so these never read the whole index. Drop before the note changes; add after it is written. */
const dropWords = (key: string) => run('DELETE FROM mind_fts WHERE rowid IN (SELECT rowid FROM mind WHERE key=?)', key)
const addWords = (key: string, title: string, body: string) => run('INSERT INTO mind_fts (rowid, key, title, body) SELECT rowid, ?, ?, ? FROM mind WHERE key=?', key, title, body, key)
let cache: { keys: string[]; vecs: Float32Array; n: number } | null = null; const DIM = 256
const shrink = (v: number[]) => { const o = new Float32Array(DIM); let n = 0; for (let i = 0; i < DIM; i++) { o[i] = v[i]!; n += v[i]! ** 2 } n = Math.sqrt(n) || 1; for (let i = 0; i < DIM; i++) o[i]! /= n; return o }
let learning = false
/** Reads whatever changed since last time. Words are ready at once; meaning is added after, a little at a time. */
export async function learn(max = 400) {
  if (learning) return; learning = true; try {
    const since = setting('mind_since_v2', ''), t = new Date(Date.now() - 2000).toISOString(); tx(() => { for (const x of changed(since)) { const own = x.resource === 'comments' ? x.docs.map((d) => d.key) : all('SELECT key FROM mind WHERE resource=? AND ref=? AND key NOT LIKE ?', x.resource, x.ref, 'comments:%').map((k) => k.key as string), keep = new Set(x.gone ? [] : x.docs.map((d) => d.key)); for (const k of own) if (!keep.has(k)) { dropWords(k); run('DELETE FROM mind WHERE key=?', k); cache = null } if (!x.gone) for (const d of x.docs) { const h = createHash('sha1').update(d.title + d.text).digest('hex'); const old = one('SELECT hash, at, link FROM mind WHERE key=?', d.key); if (old?.hash === h) { if (old.at !== d.at || old.link !== d.link) run('UPDATE mind SET at=?, link=? WHERE key=?', d.at, d.link, d.key); continue } cache = null; dropWords(d.key); run('INSERT OR REPLACE INTO mind (key,resource,ref,title,body,link,at,hash,vec) VALUES (?,?,?,?,?,?,?,?,NULL)', d.key, d.resource, d.ref, d.title, d.text, d.link, d.at, h); addWords(d.key, d.title, d.text) } } saveSetting('mind_since_v2', t) })
    if (embedReady()) for (let done = 0; done < max;) { const rows = all('SELECT key, title, body, hash FROM mind WHERE vec IS NULL LIMIT 16'); if (!rows.length) break; const v = await embed(rows.map((r) => `search_document: ${r.title}\n${r.body}`.slice(0, 3500))); tx(() => rows.forEach((r, i) => run('UPDATE mind SET vec=? WHERE key=? AND hash=?', new Uint8Array(shrink(v[i]!).buffer), r.key, r.hash))); done += rows.length; cache = null }
  } catch (e) { log('warn', 'the Brain could not finish reading new notes', { error: String((e as Error).message) }) } finally { learning = false }
}
const vectors = () => { if (cache) return cache; const rows = all('SELECT key, vec FROM mind WHERE vec IS NOT NULL'), vecs = new Float32Array(rows.length * DIM); rows.forEach((r, i) => vecs.set(new Float32Array(new Uint8Array(r.vec).buffer), i * DIM)); return (cache = { keys: rows.map((r) => r.key), vecs, n: rows.length }) }
/** Whether this person may see where a note came from. */
function maySee(a: Actor, d: any) {
  try {
    if (d.resource === 'library') {
      const x = one("SELECT * FROM library WHERE id=? AND deleted_at IS NULL AND state='ready'", d.ref)
      return !!x && (x.created_by === a.userId || x.who === 'team' || (x.who === 'admins' && (a.role === 'owner' || a.role === 'admin')))
    }
    if (d.resource === 'calls') {
      const l = level(a, 'calls'), x = one('SELECT user_id, summary, notes, transcript FROM calls WHERE id=? AND deleted_at IS NULL', d.ref)
      if (!x || !(l >= 2 || (l === 1 && x.user_id === a.userId)) || part(a, 'calls.recordings') === 1) return false
      return [x.summary && 'Summary: ' + x.summary, x.notes && 'Notes: ' + x.notes, x.transcript].filter(Boolean).join('\n').includes(d.body)
    }
    if (d.resource === 'form_responses') {
      const l = level(a, 'forms'), x = one('SELECT f.created_by FROM forms f JOIN form_responses r ON r.form_id=f.id WHERE r.id=? AND f.deleted_at IS NULL AND r.deleted_at IS NULL', d.ref)
      return !!x && (l >= 2 || (l === 1 && x.created_by === a.userId))
    }
    const r = byKey[d.resource]
    if (!r) return false
    const x = getRow(a, r, d.ref)
    if (x.deleted_at) return false
    // People from a removed form are not in use anywhere, so the AI does not bring them up either.
    if (d.resource === 'applicants' && one('SELECT 1 x FROM forms WHERE id=? AND deleted_at IS NOT NULL', x.form_id ?? '-')) return false
    if (d.key.startsWith('comments:')) return !!one('SELECT 1 FROM comments WHERE id=? AND record_id=? AND resource=? AND body=?', d.key.split(':')[1], d.ref, d.resource, d.body)
    if (d.resource === 'applicants') return true
    // Do not quote stale notes while the background index is catching up.
    return long(r).filter(f => x[f.k]).map(f => f.label + ': ' + x[f.k]).join('\n').includes(d.body)
  } catch { return false }
}
export const forget = (resource: string, ref: string) => { for (const k of all('SELECT key FROM mind WHERE resource=? AND ref=?', resource, ref)) { dropWords(k.key); run('DELETE FROM mind WHERE key=?', k.key) } cache = null }
/** The parts of the library closest to a question, with how close each one is. Used before every answer. */
export async function fromLibrary(a: Actor, words: string, max = 4, only?: string[], min = 0.6): Promise<{ id: string; title: string; text: string; link: string; s: number }[]> {
  if (!one("SELECT 1 x FROM library WHERE state='ready' AND deleted_at IS NULL")) return []; const hits = new Map<string, number>()
  const w = [...new Set(plain(words).split(' ').filter(x => x.length > 2 && !SKIP.has(x) && !/^(what|which|where|when|does|that|from|about|have|with|this|how|our|are|can|you|tell|please|find|show)$/.test(x)))].slice(0, 12)
  if (embedReady() && vectors().n) try { const q = shrink((await embed([`search_query: ${words.slice(0, 1000)}`], true))[0]!), C = vectors(); C.keys.forEach((k, i) => { if (!k.startsWith('library:') || (only && !only.includes(k.split(':')[1]!))) return; let d = 0; const o = i * DIM; for (let j = 0; j < DIM; j++) d += q[j]! * C.vecs[o + j]!; if (d >= min) hits.set(k, d) }) } catch { /* words alone still work */ }
  if (w.length && (!only || only.length)) {
    // Restrict before ranking so private or unrelated documents cannot crowd out the file being read.
    const within = only ? ' AND l.id IN (' + only.map(() => '?').join(',') + ')' : ''
    const sql = `SELECT m.key, m.title, m.body FROM mind_fts JOIN mind m ON m.key=mind_fts.key
      JOIN library l ON m.resource='library' AND l.id=m.ref
      WHERE mind_fts MATCH ? AND l.state='ready' AND l.deleted_at IS NULL
      AND (l.created_by=? OR l.who='team' OR (l.who='admins' AND ?=1))${within}
      ORDER BY bm25(mind_fts, 0, 2.0, 1.0) LIMIT 24`
    for (const r of all(sql, w.map(x => '"' + x + '"*').join(' OR '), a.userId, Number(a.role === 'owner' || a.role === 'admin'), ...(only ?? []))) {
      const b = ' ' + plain(r.title + ' ' + r.body)
      const n = w.filter(x => b.includes(' ' + x)).length / w.length
      if (hits.has(r.key)) hits.set(r.key, hits.get(r.key)! + n * 0.08)
      else if (n >= 0.6 && (w.length >= 2 || w[0]!.length >= 5 || !!only)) hits.set(r.key, 0.55 + n * 0.1)
    }
  }
  const out: any[] = []; for (const [k, s] of [...hits].sort((x, y) => y[1] - x[1])) { const d = one('SELECT resource, ref, title, body, link FROM mind WHERE key=?', k); if (!d || !maySee(a, d)) continue; out.push({ id: d.ref, title: d.title, text: d.body, link: d.link, s }); if (out.length >= max) break } return out
}
export async function recall(a: Actor, words: string, max = 8) {
  const score = new Map<string, number>(), add = (keys: string[], w: number) => keys.forEach((k, i) => score.set(k, (score.get(k) ?? 0) + w / (20 + i))), w = plain(words).split(' ').filter((x) => x.length > 1 && !SKIP.has(x)).slice(0, 12)
  if (w.length) add(all(`SELECT key FROM mind_fts WHERE mind_fts MATCH ? ORDER BY bm25(mind_fts, 0, 2.0, 1.0) LIMIT 60`, w.map((x) => `"${x}"*`).join(' OR ')).map((r) => r.key), 1)
  if (embedReady() && vectors().n) try { const q = shrink((await embed([`search_query: ${words.slice(0, 1000)}`], true))[0]!), C = vectors(), s = C.keys.map((k, i) => { let d = 0; const o = i * DIM; for (let j = 0; j < DIM; j++) d += q[j]! * C.vecs[o + j]!; return [k, d] as const }).filter((x) => x[1] > 0.45).sort((x, y) => y[1] - x[1]).slice(0, 60); add(s.map((x) => x[0]), 1.1) } catch { /* words alone still work */ }
  const out: any[] = [], seen = new Set<string>(); for (const [k] of [...score].sort((x, y) => y[1] - x[1])) { const d = one('SELECT key, resource, ref, title, body, link, at FROM mind WHERE key=?', k); if (!d) continue; const id = d.resource === 'library' ? k : `${d.resource}:${d.ref}:${k.startsWith('comments')}`; if (seen.has(id) || !maySee(a, d)) continue; seen.add(id); out.push({ title: d.title, date: String(d.at ?? '').slice(0, 10), text: d.resource === 'library' ? d.body : excerpt(d.body, w), link: d.link }); if (out.length >= max) break } return out
}
const excerpt = (t: string, w: string[]) => { if (t.length <= 420) return t; const l = t.toLowerCase(), at = w.map((x) => l.indexOf(x)).filter((x) => x >= 0).sort((x, y) => x - y)[0] ?? 0, s = Math.max(0, at - 120); return (s ? '…' : '') + t.slice(s, s + 420) + '…' }
export const mindState = () => ({ notes: count('SELECT COUNT(*) n FROM mind'), understood: count('SELECT COUNT(*) n FROM mind WHERE vec IS NOT NULL'), meaning: embedReady(), at: setting('mind_since_v2', '') })
void config; void now
