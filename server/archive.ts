// The old Nigerian team payments from MIRODATA, kept as history. Nothing here can be changed, and none of it counts in payroll or the business numbers.
import { all, count, one } from './db.ts'
import { notFound } from './config.ts'
import { csv, sendFile, type Route } from './http.ts'
/** Payments that share one receipt picture, person and amount with another: they may have been logged twice. */
const TWICE = `id IN (SELECT p.id FROM old_payments p JOIN files f ON f.id=p.file_id JOIN (SELECT f2.sha s, p2.amount_ngn a, LOWER(p2.person) w FROM old_payments p2 JOIN files f2 ON f2.id=p2.file_id GROUP BY 1,2,3 HAVING COUNT(*)>1) d ON d.s=f.sha AND d.a=p.amount_ngn AND d.w=LOWER(p.person))`
const WHEN = /^\d{4}(-\d\d(-\d\d)?)?$/
/** A name's words, lower case, letters only, each once, in order: "Iloanya  Favour" and "Favour Iloanya" give the same words. */
export const nameWords = (n: string) => [...new Set(String(n ?? '').normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/['’`]/g, '').replace(/[^a-z]+/g, ' ').trim().split(' ').filter(Boolean))].sort()
export const nameKey = (n: string) => nameWords(n).join(' ')
/** Same person: the same words in any order, or one name is the other with a middle name left out (two words at least, so "Favour" alone never matches every Favour). */
export function samePerson(a: string, b: string) {
  const A = nameWords(a), B = nameWords(b); if (!A.length || !B.length) return false
  const [s, l] = A.length <= B.length ? [A, B] : [B, A]
  return s.length === l.length ? s.every((x, i) => x === l[i]) : s.length >= 2 && s.every((x) => l.includes(x))
}
/** Every spelling in the archive that belongs to this person. */
export function spellingsOf(name: string) { return all<{ k: string }>('SELECT DISTINCT person k FROM old_payments WHERE person IS NOT NULL').map((x) => x.k).filter((k) => samePerson(k, name)) }
/** One entry per person (same words in any order), shown with the spelling used most. */
function people(rows: { k: string, n: number, total: number }[]) {
  const m = new Map<string, { k: string, n: number, total: number, top: number, names: string[] }>()
  for (const r of rows) { const key = nameKey(r.k) || String(r.k ?? ''), g = m.get(key); if (!g) m.set(key, { k: r.k, n: r.n, total: r.total, top: r.n, names: [r.k] }); else { g.n += r.n; g.total += r.total; g.names.push(r.k); if (r.n > g.top) { g.top = r.n; g.k = r.k } } }
  return [...m.values()].map(({ top: _t, ...g }) => g)
}
function filter(q: Record<string, string>) {
  const w = ['1=1'], p: any[] = [], is = (k: string, c: string) => { if (q[k]) { w.push(`${c}=? COLLATE NOCASE`); p.push(q[k]) } }
  if (q.person) { const names = spellingsOf(q.person); if (!names.length) names.push(q.person); w.push(`person COLLATE NOCASE IN (${names.map(() => '?').join(',')})`); p.push(...names) }
  is('category', 'category'); is('group', 'group_name'); is('by', 'logged_by')
  if (q.from && WHEN.test(q.from)) { w.push('paid_on>=?'); p.push(q.from) } if (q.to && WHEN.test(q.to)) { w.push('paid_on<=?'); p.push(q.to.length === 10 ? q.to : q.to + '~') }
  if (q.receipt === 'yes') w.push('file_id IS NOT NULL'); if (q.receipt === 'no') w.push('file_id IS NULL'); if (q.receipt === 'twice') w.push(TWICE)
  if (q.min && Number.isFinite(Number(q.min))) { w.push('amount_ngn>=?'); p.push(Number(q.min)) } if (q.max && Number.isFinite(Number(q.max))) { w.push('amount_ngn<=?'); p.push(Number(q.max)) }
  for (const part of (q.q ?? '').slice(0, 80).split(/\s+/).filter(Boolean)) { const l = `%${part}%`; w.push('(person LIKE ? OR reason LIKE ? OR notes LIKE ?)'); p.push(l, l, l) } return { sql: w.join(' AND '), p }
}
const SORT: Record<string, string> = { newest: 'paid_on DESC, old_id DESC', oldest: 'paid_on, old_id', most: 'amount_ngn DESC, paid_on DESC', least: 'amount_ngn, paid_on DESC', name: 'person COLLATE NOCASE, paid_on DESC' }
export function archiveRoutes(route: Route) {
  route('GET', '/api/archive/payments', { needs: ['payarchive', 2] }, (_a, q) => {
    const { sql, p } = filter(q.query), size = Math.min(5000, Math.max(1, Number(q.query.size) || 50)), page = Math.max(1, Number(q.query.page) || 1), F = `FROM old_payments WHERE ${sql}`, by = (c: string, o = 'total DESC') => all(`SELECT ${c} k, COUNT(*) n, SUM(amount_ngn) total ${F} GROUP BY ${c} COLLATE NOCASE ORDER BY ${o}`, ...p)
    const sum = one(`SELECT COUNT(*) n, COALESCE(SUM(amount_ngn),0) total, MAX(amount_ngn) most, MIN(amount_ngn) least, SUM(file_id IS NOT NULL) receipts, MIN(paid_on) first, MAX(paid_on) last ${F}`, ...p)!
    sum.people = q.query.person ? Math.min(1, Number(sum.n) || 0) : people(all(`SELECT person k, COUNT(*) n, SUM(amount_ngn) total ${F} GROUP BY person`, ...p)).length
    return { names: q.query.person ? spellingsOf(q.query.person) : undefined, rows: all(`SELECT * ${F} ORDER BY ${SORT[q.query.sort ?? ''] ?? SORT.newest} LIMIT ? OFFSET ?`, ...p, size, (page - 1) * size), page, size, sum, everything: count('SELECT COUNT(*) n FROM old_payments'), ...(q.query.stats === '1' ? { months: by('SUBSTR(paid_on,1,7)', 'k'), years: by('SUBSTR(paid_on,1,4)', 'k'), categories: by('category'), groups: by('group_name'), people: people(by('person')).sort((a, b) => b.total - a.total), by: by('logged_by'), twice: one(`SELECT COUNT(*) n, COUNT(DISTINCT f.sha||'|'||p.amount_ngn||'|'||LOWER(p.person)) sets, COALESCE(SUM(p.amount_ngn),0) total, (SELECT COALESCE(SUM(a),0) FROM (SELECT MAX(p3.amount_ngn) a FROM old_payments p3 JOIN files f3 ON f3.id=p3.file_id GROUP BY f3.sha, p3.amount_ngn, LOWER(p3.person) HAVING COUNT(*)>1)) once FROM old_payments p JOIN files f ON f.id=p.file_id WHERE p.${TWICE}`), sizes: [['Under ₦10,000', 0, 10_000], ['₦10,000 to ₦49,999', 10_000, 50_000], ['₦50,000 to ₦99,999', 50_000, 100_000], ['₦100,000 to ₦199,999', 100_000, 200_000], ['₦200,000 or more', 200_000, 1e15]].map(([k, a, b]) => ({ k, n: count(`SELECT COUNT(*) n ${F} AND amount_ngn>=? AND amount_ngn<?`, ...p, a, b) })), options: { people: people(all('SELECT person k, COUNT(*) n, 0 total FROM old_payments WHERE person IS NOT NULL GROUP BY person')).map((x) => x.k).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })), categories: all('SELECT DISTINCT category k FROM old_payments ORDER BY category').map((x) => x.k), groups: all('SELECT DISTINCT group_name k FROM old_payments ORDER BY group_name').map((x) => x.k), years: all('SELECT DISTINCT SUBSTR(paid_on,1,4) k FROM old_payments ORDER BY k DESC').map((x) => x.k) } } : {}) }
  })
  route('GET', '/api/archive/payments/:id', { needs: ['payarchive', 2] }, (_a, q) => { const row = one('SELECT * FROM old_payments WHERE id=?', q.params.id); if (!row) throw notFound('That payment'); return { row, file: row.file_id ? one('SELECT id, name, type, size FROM files WHERE id=?', row.file_id) : null } })
  route('GET', '/api/archive/payments.csv', { needs: ['payarchive', 4], about: 'Downloaded the payment archive', kind: 'download' }, (_a, q) => { const { sql, p } = filter(q.query); return sendFile(q.reply, csv([['Date', 'Paid to', 'Group', 'For', 'Naira', 'Reason', 'Notes', 'Logged by', 'Logged on', 'Receipt', 'MIRODATA number'], ...all(`SELECT * FROM old_payments WHERE ${sql} ORDER BY paid_on, old_id`, ...p).map((r) => [r.paid_on, r.person, r.group_name, r.category, r.amount_ngn, r.reason, r.notes, r.logged_by, r.logged_at, r.file_id ? 'Yes' : 'No', r.old_id])]), 'text/csv', { download: 'Nigerian payments from MIRODATA.csv' }) })
}