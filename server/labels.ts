// Every data sheet is named the same way: Type of Business (STATE). Whatever somebody types is put into that shape.
import { all, now, one, run, tx, update } from './db.ts'
import { joinedKind } from './industries.ts'
import { KINDS, readAsk, STATES, type Kind } from './kinds.ts'

const CODE = new Map(Object.entries(STATES).map(([c, n]) => [n.toLowerCase(), c])); CODE.set('washington dc', 'DC').set('washington, dc', 'DC').set('washington d.c.', 'DC').set('washington, d.c.', 'DC')
const NAMES = [...CODE.keys()].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.]/g, '\\.')).join('|')
/** "New Jersey", "nj" and "N.J." all become NJ. */
export const stateCode = (v: any): string | null => { const s = String(v ?? '').trim(), c = s.replace(/\./g, '').toUpperCase(); return STATES[c] ? c : CODE.get(s.toLowerCase()) ?? null }

const ACRONYM = new Set(['hvac', 'it', 'cpa', 'seo', 'hr', 'b2b', 'rv', 'atv', 'cnc', 'mri', 'llc', 'usa', 'us', 'tv', 'bbq', 'ac', 'pr', 'ngo', 'hoa', 'er']), LOW = new Set(['and', 'or', 'of', 'for', 'the', 'in', 'with', 'to', 'a', 'an', 'at', 'by', 'on'])
const SAME = /(ss|us|is|(?<!clin)ics|ous)$|^(sales|series|logistics|electronics|news|species|gas|canvas|express|always)$/i
/** One of them: Companies becomes Company. */
export const single = (w: string) => (w.length < 4 || SAME.test(w) ? w : /[a-z]{2}ies$/i.test(w) ? w.slice(0, -3) + (w.slice(-3) === 'IES' ? 'Y' : 'y') : /(sh|ch|x|ss|zz)es$/i.test(w) ? w.slice(0, -2) : /s$/i.test(w) ? w.slice(0, -1) : w)
const title = (s: string) => { const shout = !/[a-z]/.test(s); return s.split(' ').map((w, i) => w.split(/([/&-])/).map((p) => { const l = p.toLowerCase(); return ACRONYM.has(l) && (l.length > 2 || p === p.toUpperCase() || l === 'hr') ? p.toUpperCase() : i && LOW.has(l) ? l : !shout && p.length > 1 && p.length < 6 && p === p.toUpperCase() ? p : /[a-z][A-Z]/.test(p) ? p : l.replace(/^[^a-z0-9]*[a-z]/, (c) => c.toUpperCase()) }).join('')).join(' ') }
/** Names Ola already uses, for types that people write in several ways. */
const SAID: [RegExp, string][] = [
  [/^((commercial|office) )?(cleaning|janitorial)( (compan(y|ies)|services?|business(es)?|firms?))?$|^commercial cleaners?$|^cleaning compan(y|ies)$|^janitorial$/i, 'Commercial Cleaning Company'],
  [/^landscap(ers?|ing)( (compan(y|ies)|services?|business(es)?))?$/i, 'Landscaping Company'], [/^(hvac|heating (and|&) cooling)( (compan(y|ies)|contractors?|services?|business(es)?))?$/i, 'HVAC Company'],
  [/^(print(ing)? ?(shops?|compan(y|ies)|stores?|business(es)?)|printers?|printing|print)$/i, 'Print Shop'], [/^(dentists?|dental( offices?| clinics?| practices?)?)$/i, 'Dentist'], [/^doctor'?s? ?(offices?)?$|^doctors$/i, 'Doctor Offices'],
  [/^med(ical)? ?spas?$/i, 'Medical Spa'], [/^(gyms?|gyms? and fitness studios?)$/i, 'Gym'], [/^(child ?care|day ?care)s?( centers?)?$/i, 'Daycare'], [/^adult day ?cares?( centers?)?$/i, 'Adult Daycare'], [/^physical therap(y|ists?)( clinics?)?$/i, 'Physical Therapy'], [/^(car|auto) dealer(s|ships?)?$/i, 'Car Dealership'], [/^staffing( agenc(y|ies)| compan(y|ies))?$/i, 'Staffing Agency'], [/^funeral homes?$/i, 'Funeral Home'], [/^nursing homes?$/i, 'Nursing Home'],
]
/** The type of business, written the way the other sheets write it: "print shops" becomes Print Shop. */
export function typeName(s: string): string {
  const t = s.replace(/\s+/g, ' ').replace(/^[\s,.;:–—-]+|[\s,.;:–—-]+$/g, '').trim(); for (const [re, n] of SAID) if (re.test(t)) return n
  const w = t.split(' '); return title(w.map((x, i) => (i === w.length - 1 || /^(and|&)$/i.test(w[i + 1] ?? '') ? single(x) : x)).join(' '))
}
/** Takes a name apart. A wrong code in brackets, such as (VG), is dropped, and the sheet's own state is used. */
export function readName(raw: string): { type: string; states: string[]; n: string } {
  let s = raw.replace(/\s+/g, ' ').trim(), n = ''; const states: string[] = [], add = (c: string | null) => { if (c && !states.includes(c)) states.push(c) }
  const num = /^(.*\([A-Za-z .,&]{2,40}\)) ?#?(\d{1,2})$/.exec(s) ?? new RegExp(`^(.*[\\s,](?:${NAMES}|${Object.keys(STATES).join('|')})) #?(\\d{1,2})$`).exec(s); if (num) { s = num[1]!; n = num[2]! }
  const tidy = () => { s = s.replace(/[\s,;:–—-]+$/, ''); if (states.length) s = s.replace(/ (in|from|of|for|across|and)$/i, '').replace(/[\s,;:–—-]+$/, '') }
  const b = /^(.*?)\s*\(([^()]*)\)$/.exec(s); if (b && b[1]) { const parts = b[2]!.split(/\s*(?:[,/&]|\band\b)\s*/i).filter(Boolean), c = parts.map(stateCode); if (c.every(Boolean) || stateCode(b[2])) { if (stateCode(b[2])) add(stateCode(b[2])); else c.forEach(add); s = b[1]! } else if (parts.length === 1 && /^[A-Za-z]{2}$/.test(parts[0]!) && parts[0] === parts[0]!.toUpperCase()) s = b[1]! }
  s = s.replace(/^(all|every|the|list of|leads? for|sheet of)\s+(?=\S)/i, '').replace(/\s+(leads?|leads? list|list|data ?sheet|sheet|database)$/i, '')
  for (let i = 0; i < 12; i++) { tidy(); const full = new RegExp(`^(.+?)(?:[\\s,;:–—-]+)(${NAMES})$`, 'i').exec(s), code = /^(.+?)([\s,;:–—-]+)([A-Za-z]{2}|[A-Z]\.[A-Z]\.)$/.exec(s); if (full) { states.unshift(CODE.get(full[2]!.toLowerCase())!); s = full[1]! } else if (code && stateCode(code[3]) && (/^[A-Z.]+$/.test(code[3]!) ? /[a-z]/.test(code[1]!) || !/^(IN|OR|IT|AC)$/.test(code[3]!) : code[2]!.includes(',') || /\bin$/i.test(code[1]!) || !/^(in|or|me|hi|ok|la|al|id|de|co|oh)$/.test(code[3]!))) { states.unshift(stateCode(code[3])!); s = code[1]! } else break }
  if (!states.length) { const full = new RegExp(`^(${NAMES})[\\s,:–—-]+(?!beach|city|island|heights|falls|county|valley|style)(.+)$`, 'i').exec(s), code = /^([A-Z]{2})[\s,:–—-]+(.+)$/.exec(s); if (full) { add(CODE.get(full[1]!.toLowerCase())!); s = full[2]! } else if (code && STATES[code[1]!] && /[a-z]/.test(code[2]!)) { add(code[1]!); s = code[2]! } }
  tidy(); s = s.replace(/\s+(leads?|list|data ?sheet|sheet|database)$/i, ''); return { type: typeName(s || raw), states: [...new Set(states)], n }
}
/** The finished name. `state` is the sheet's own state; with `sure` it wins over what the name says. */
export function sheetName(raw: string, state?: any, o: { sure?: boolean; states?: string[]; not?: string } = {}): { name: string; state: string | null } {
  const r = readName(raw), own = stateCode(state), many = o.states && o.states.length > 1 ? o.states : null, codes = many ?? (own && (o.sure || !r.states.length) ? [own] : r.states), base = `${r.type}${codes.length ? ` (${codes.join(', ')})` : ''}`, used = (n: string) => !!one('SELECT 1 x FROM sheets WHERE name=? COLLATE NOCASE AND deleted_at IS NULL AND id<>?', n, o.not ?? '')
  let name = r.n ? `${base} ${r.n}` : base; for (let i = 2; used(name); i++) name = `${base} ${i}`; return { name: name.slice(0, 120), state: codes.length === 1 ? codes[0]! : codes.length ? null : (String(state ?? '').trim() || null) }
}
/** Sheets of the same type share one industry, so the industry filter shows them together. */
export function sameIndustry(name: string, fallback: string | null, not = ''): string | null { const t = readName(name).type, n = new Map<string, number>(); for (const s of all("SELECT name, industry FROM sheets WHERE deleted_at IS NULL AND industry IS NOT NULL AND industry<>'' AND id<>?", not)) if (readName(s.name).type === t) n.set(s.industry, (n.get(s.industry) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback }
/** Once (Ola, 2026-12-21): the bookkeeper sheets were filed under Accounting, so the industry filter had no Bookkeeper. Only the industry label of those
 *  sheets and their rows changes; no row is added, removed or merged, and Accounting keeps every other sheet. */
export function bookkeeperIndustry() {
  if (one("SELECT 1 x FROM settings WHERE key='bookkeeper_industry_v1'")) return 0
  const ids = all("SELECT id, name FROM sheets WHERE industry='Accounting'").filter((s) => readName(s.name).type === 'Bookkeeper').map((s) => s.id as string)
  tx(() => { for (const id of ids) { run("UPDATE sheets SET industry='Bookkeeper' WHERE id=?", id); run("UPDATE leads SET industry='Bookkeeper' WHERE sheet_id=? AND industry='Accounting'", id) } run("INSERT OR REPLACE INTO settings (key, value) VALUES ('bookkeeper_industry_v1', ?)", JSON.stringify({ at: now(), sheets: ids.length })) })
  return ids.length
}
/** Runs when the app starts, so a sheet that came in another way is named properly too. */
export function tidySheets() {
  let n = 0; for (const s of all('SELECT * FROM sheets WHERE deleted_at IS NULL ORDER BY created_at')) { const many = readName(s.name).states, r = sheetName(s.name, s.state, { sure: true, not: s.id, ...(many.length > 1 && !s.state ? { states: many } : {}) }); if (r.name !== s.name || (r.state ?? null) !== (s.state ?? null)) { update('sheets', s.id, { name: r.name, state: r.state }); n++ } } return n
}
const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ''), words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((x) => x.length > 2 && x !== 'and').map(single)
/** Whether a sheet's type of business is this kind, however either of them is worded: Doctor Offices and Medical offices are the same. */
function sameType(type: string, k: Kind) { const name = typeName(k.label); if (flat(type) === flat(name)) return true; if (k.own) { const have = words(type), ask = words(name); return ask.length > 0 && ask.every((x) => have.includes(x)) } return !/^adult /i.test(type) && readAsk(type).kinds.some((x) => !x.own && x.key === k.key) }
/** Sheets that already hold this type of business in this state, so nobody makes the same list twice by accident. Empty sheets do not count. */
export function sheetsFor(kinds: Kind[], states: string[], /** How many businesses a sheet holds, when that is known already. Counting them all takes a moment. */ total?: (id: string) => number) {
  const out: { id: string; name: string; total: number; at: string; kind: string; state: string }[] = []
  const L = total ? all('SELECT id, name, state, created_at at FROM sheets WHERE deleted_at IS NULL').map((s): any => ({ ...s, total: total(s.id) })).filter((s) => s.total > 0).sort((a, b) => b.total - a.total) : all('SELECT s.id, s.name, s.state, s.created_at at, COUNT(l.id) total FROM sheets s JOIN leads l ON l.sheet_id=s.id AND l.deleted_at IS NULL WHERE s.deleted_at IS NULL GROUP BY s.id ORDER BY total DESC')
  for (const s of L) { const n = readName(s.name), own = stateCode(s.state), where = n.states.length ? n.states : own ? [own] : [], types = n.type.split(/\s*,\s*/); for (const k of kinds) for (const st of states) if (where.includes(st) && (types.some((t) => sameType(t, k)) || (!!k.cat && joinedKind(n.type)?.label === k.label))) out.push({ id: s.id, name: s.name, total: Number(s.total), at: s.at, kind: k.own ? `own:${k.label}` : k.key, state: st }) }
  return out
}
/** What the lead scraper searches to update a sheet: its one type of business in its one state. Null when the sheet is not like that. */
export function scraperFor(s: { name: string; state?: string | null }): { kind: string; state: string } | null {
  const n = readName(s.name), st = n.states.length === 1 ? n.states[0]! : n.states.length ? null : stateCode(s.state); if (!st) return null; const joined = joinedKind(n.type); if (joined && !KINDS.some((x) => x.label === joined.label)) return { kind: `own:${joined.label}`, state: st }; if (n.type.includes(',')) return null
  const k = KINDS.find((x) => flat(typeName(x.label)) === flat(n.type)) ?? (/^adult /i.test(n.type) ? undefined : readAsk(n.type).kinds.find((x) => !x.own && KINDS.some((y) => y.key === x.key)))
  return k ? { kind: k.key, state: st } : null
}
/** What a search's sheet will be called. */
export const searchSheet = (kinds: { key: string; label: string }[], states: string[], town?: string | null) => `${kinds.map((k) => typeName(KINDS.find((x) => x.key === k.key)?.label ?? k.label)).join(', ')}${town ? `, ${town}` : ''} (${states.join(', ')})`
