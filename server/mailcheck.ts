// Works through every email in the lead scraper's results and the data sheets, in the background:
// scores how sure we are, checks each mailbox with its mail server, and tries the owner's likely address where a name is known.
// Nothing is ever thrown away: every candidate is kept with its source, its score and what its check said. Scores only rank.
import { config, log } from './config.ts'
import { all, count, json, now, one, run, saveSetting, setting, tx } from './db.ts'
import type { Route } from './http.ts'
import { canTalk, checkDomain } from './mailbox.ts'
import type { Cand } from './finder-worker.ts'
import { addNote, CHECKS, checkKey, emailScore, FREE, GUESSED, guessEmails, personScore, siteHost, type CheckKey } from './trust.ts'

const SOCIAL = /(facebook|instagram|linkedin|twitter|youtube|tiktok|yelp|google|wixsite|business\.site|square|linktr|vagaro|booksy|godaddysites|weebly|squarespace|thryv)\./
type Learned = { email: Record<string, number>; person: Record<string, number>; at: number }
let learnedNow: Learned = { email: {}, person: {}, at: 0 }
/** How often each source turned out right, once at least 30 of its emails (or 20 names) were checked by people or by bounces. */
export function learned(): Learned {
  if (Date.now() - learnedNow.at < 3600_000) return learnedNow; const email: Record<string, number> = {}, person: Record<string, number> = {}
  for (const r of all(`SELECT email_from k, SUM(email_status='${CHECKS.ok}') good, SUM(email_status IN ('${CHECKS.bad}','${CHECKS.bounced}')) bad FROM leads WHERE deleted_at IS NULL AND email_from IS NOT NULL AND email_from<>'' GROUP BY email_from`)) { const n = Number(r.good) + Number(r.bad); if (n >= 30) email[r.k] = (100 * Number(r.good)) / n }
  for (const r of all("SELECT dm_from k, SUM(dm_status='Right person') good, SUM(dm_status='Wrong person') bad FROM leads WHERE deleted_at IS NULL AND dm_from IS NOT NULL AND dm_from<>'' GROUP BY dm_from")) { const n = Number(r.good) + Number(r.bad); if (n >= 20) person[r.k] = (100 * Number(r.good)) / n }
  return (learnedNow = { email, person, at: Date.now() })
}
export const forget = () => { learnedNow.at = 0 }
/** The full name of a sheet's decision maker: the sheet keeps the first name, and the full name in the notes when it is known. */
export const fullName = (l: any) => { const m = /Contact: ([A-Z][A-Za-z'.-]+(?: [A-Z][A-Za-z'.-]+){1,3})\./.exec(String(l.notes ?? '')); return m?.[1] ?? String(l.dm_name ?? '').trim() }

export type Scored = Cand & { score: number | null }
const usable = (c: Scored) => !['bad', 'bounced'].includes(checkKey(c.check))
/** Best first: anything a business published comes before a guess, then the higher score. */
export const rank = (l: Scored[]) => [...l].sort((a, b) => Number(usable(b)) - Number(usable(a)) || Number(b.from !== GUESSED) - Number(a.from !== GUESSED) || (b.score ?? -1) - (a.score ?? -1))
/** Adds candidates to a search row, keeping every one and the newest check of each. */
export function addCands(findId: string, k: number, l: Cand[]) {
  if (!l?.length) return; const r = one('SELECT cands FROM found WHERE find_id=? AND k=?', findId, k); if (!r) return; const have: Cand[] = json(r.cands, []), at = new Map(have.map((c, i) => [`${c.t}|${c.v.toLowerCase()}|${c.from}`, i])); let todo = false
  for (const c of l) { if (!c?.v) continue; const key = `${c.t}|${c.v.toLowerCase()}|${c.from}`, i = at.get(key); if (i === undefined) { at.set(key, have.length); have.push({ ...c }); if (c.t === 'email' && !c.check) todo = true } else { if (c.check) have[i]!.check = c.check; if (c.title && !have[i]!.title) have[i]!.title = c.title } }
  run(`UPDATE found SET cands=?${todo ? ', mail_todo=1' : ''} WHERE find_id=? AND k=?`, JSON.stringify(have), findId, k)
}
/** Scores every candidate of a search's rows, and puts the best-ranked email and name in the main columns. */
export function scoreFound(findId: string, ks?: number[]) {
  const L = learned(), cols = 'k, email, email_from, website, person, person_from, dm_title, email_check, cands', rows = ks ? (ks.length ? all(`SELECT ${cols} FROM found WHERE find_id=? AND k IN (${ks.map(() => '?').join(',')})`, findId, ...ks) : []) : all(`SELECT ${cols} FROM found WHERE find_id=?`, findId)
  if (!rows.length) return
  tx(() => { for (const r of rows) {
    const c: Cand[] = json(r.cands, []), has = (t: string, v: string) => c.some((x) => x.t === t && x.v.toLowerCase() === String(v).toLowerCase())
    if (r.email && !has('email', r.email)) c.push({ t: 'email', v: r.email, from: r.email_from || 'Lead scraper', ...(r.email_check ? { check: r.email_check } : {}) }); if (r.person && !has('person', r.person)) c.push({ t: 'person', v: r.person, from: r.person_from || 'Lead scraper', title: r.dm_title ?? '' })
    const people = c.filter((x) => x.t === 'person'), lead = people[0]?.v ?? r.person ?? ''
    const s: Scored[] = c.map((x) => ({ ...x, score: x.t === 'email' ? emailScore({ email: x.v, from: x.from, website: r.website, check: x.check, person: lead, learned: L.email }) : x.t === 'person' ? personScore({ person: x.v, from: x.from, title: x.title, email: r.email, emailFrom: r.email_from, check: r.email_check, learned: L.person }) : null }))
    const e = rank(s.filter((x) => x.t === 'email'))[0], p = rank(s.filter((x) => x.t === 'person'))[0], eOk = e && usable(e)
    run('UPDATE found SET cands=?, email=?, email_from=?, email_check=?, email_score=?, person=?, person_from=?, dm_title=?, person_score=? WHERE find_id=? AND k=?', JSON.stringify(s), eOk ? e.v : '', eOk ? e.from : '', eOk ? e.check ?? null : null, eOk ? e.score : null, p?.v ?? '', p?.from ?? '', p?.title ?? '', p?.score ?? null, findId, r.k)
  } })
}
/** Scores for a sheet row, from what it holds now. */
export function leadScores(l: any) { const L = learned(), p = fullName(l); return { email_score: emailScore({ email: l.email, from: l.email_from, website: l.website, check: l.email_status, person: p, learned: L.email }), dm_score: personScore({ person: p, from: l.dm_from, title: l.dm_title, email: l.email, emailFrom: l.email_from, check: l.email_status, learned: L.person }) } }
/** Gives every sheet row that has none yet its scores, a few thousand at a time. */
export function scoreLeads(max = 5000) {
  const rows = all("SELECT id, email, email_from, website, dm_name, dm_title, dm_from, notes, email_status FROM leads WHERE deleted_at IS NULL AND ((email IS NOT NULL AND email<>'' AND email_score IS NULL) OR (dm_name IS NOT NULL AND dm_name<>'' AND dm_score IS NULL)) LIMIT ?", max)
  tx(() => { for (const l of rows) { const s = leadScores(l)
    // A row is picked while its email (or dm_name) is set but the matching score is still null. A value
    // that cannot be scored — an email with no "@", a name that is only spaces — scores null, so without
    // a floor the row is picked and rewritten on every pass, for good, pinning the event loop. Store 0
    // for a set-but-unscorable field so it drains. (A truly empty field keeps null; its clause, which
    // needs the field non-empty, already cannot re-match, so null there is harmless.)
    const email_score = s.email_score ?? (l.email != null && String(l.email) !== '' ? 0 : null)
    const dm_score = s.dm_score ?? (l.dm_name != null && String(l.dm_name) !== '' ? 0 : null)
    run('UPDATE leads SET email_score=?, dm_score=? WHERE id=?', email_score, dm_score, l.id) } }); return rows.length
}
/** Joins readable lists, one entry per address, never losing one. */
export function joinText(old: any, add: string) { const l = String(old ?? '').split('; ').filter(Boolean), keys = new Set(l.map((x) => x.split(' (')[0]!.toLowerCase())); for (const x of add.split('; ').filter(Boolean)) { const k = x.split(' (')[0]!.toLowerCase(); if (!keys.has(k)) { keys.add(k); l.push(x) } } return l.join('; ') }

// ---------- the background mailbox check ----------
type State = { can: boolean | null; at: string | null; why?: string; /** Asking mail servers about guessed addresses waits for Ola's yes: guesses are still made and kept, just not asked about. */ guesses?: boolean }
const askGuesses = () => !!setting<State>('mailcheck', { can: null, at: null }).guesses
let busy = false, timer: NodeJS.Timeout | null = null, stopped = false, lastPrep = 0
const opts = () => ({ helo: 'omiradata.com', from: 'check@omiradata.com', ms: 40_000 })
/** Whether this server may talk to other mail servers. Asked again every six hours when the answer was no. */
async function allowed(): Promise<boolean> {
  const s = setting<State>('mailcheck', { can: null, at: null }); if (s.can && s.at && Date.now() - Date.parse(s.at) < 24 * 3600_000) return true; if (s.can === false && s.at && Date.now() - Date.parse(s.at) < 6 * 3600_000) return false
  const can = await canTalk().catch(() => false); saveSetting('mailcheck', { can, at: now(), ...(can ? {} : { why: 'This server is not allowed to reach other mail servers (the hosting company keeps port 25 closed).' }) }); log('info', 'mailbox check', { can }); return can
}
type Job = { domain: string; found: { id: string; k: number; emails: string[] }[]; leads: { id: string; email: string; was: string }[]; guesses: { where: 'found' | 'leads'; id: string; k?: number; tries: string[] }[] }
const site = (w: string) => { const h = siteHost(w); return h && !SOCIAL.test(h) && !FREE.test(h) && /\.[a-z]{2,}$/.test(h) ? h : '' }
/** Picks what to check next: newest searches first, then the sheets. */
export function pick(): Job[] {
  const by = new Map<string, Job>(), job = (d: string) => { let j = by.get(d); if (!j) by.set(d, (j = { domain: d, found: [], leads: [], guesses: [] })); return j }
  for (const r of all('SELECT f.find_id, f.k, f.cands FROM found f JOIN (SELECT f2.find_id fi, f2.k kk, d.created_at ca FROM found f2 JOIN finds d ON d.id=f2.find_id WHERE f2.mail_todo=1 ORDER BY d.created_at DESC LIMIT 300) s ON s.fi=f.find_id AND s.kk=f.k ORDER BY s.ca DESC')) { const l = (json<Cand[]>(r.cands, [])).filter((c) => c.t === 'email' && !c.check && (c.from !== GUESSED || askGuesses())).map((c) => c.v.toLowerCase()); if (!l.length) { run('UPDATE found SET mail_todo=0 WHERE find_id=? AND k=?', r.find_id, r.k); continue } const per = new Map<string, string[]>(); for (const e of new Set(l)) { const d = e.split('@')[1]!; per.set(d, [...(per.get(d) ?? []), e]) } for (const [d, es] of per) job(d).found.push({ id: r.find_id, k: r.k, emails: es }) }
  for (const r of all("SELECT id, email FROM leads WHERE deleted_at IS NULL AND email IS NOT NULL AND email<>'' AND (email_status IS NULL OR email_status='') LIMIT 300")) { const e = String(r.email).toLowerCase().split(/[\s,;]+/)[0]!; if (e.includes('@')) job(e.split('@')[1]!).leads.push({ id: r.id, email: e, was: r.email }) }
  for (const r of all("SELECT f.find_id, f.k, f.cands, f.website FROM found f JOIN (SELECT f2.find_id fi, f2.k kk, d.created_at ca FROM found f2 JOIN finds d ON d.id=f2.find_id WHERE f2.guess IS NULL AND f2.person<>'' AND f2.website<>'' ORDER BY d.created_at DESC LIMIT 150) s ON s.fi=f.find_id AND s.kk=f.k ORDER BY s.ca DESC")) { const d = site(r.website), people = [...new Set(json<Cand[]>(r.cands, []).filter((c) => c.t === 'person').map((c) => c.v))].slice(0, 3); if (!d || !people.length) { run("UPDATE found SET guess='skip' WHERE find_id=? AND k=?", r.find_id, r.k); continue } job(d).guesses.push({ where: 'found', id: r.find_id, k: r.k, tries: [...new Set(people.flatMap((p) => guessEmails(p, d)))].slice(0, 12) }) }
  for (const r of all("SELECT id, dm_name, notes, website FROM leads WHERE deleted_at IS NULL AND guess IS NULL AND dm_name IS NOT NULL AND dm_name<>'' AND website IS NOT NULL AND website<>'' LIMIT 150")) { const d = site(r.website); if (!d) { run("UPDATE leads SET guess='skip' WHERE id=?", r.id); continue } job(d).guesses.push({ where: 'leads', id: r.id, tries: guessEmails(fullName(r), d) }) }
  return [...by.values()]
}
const label = (k: CheckKey | '') => (k ? CHECKS[k] : '')
/** Saves what one domain's mail server said. A row edited since the check started, or marked Bounced, keeps what a person put there. */
export function save(j: Job, res: Record<string, CheckKey>) {
  const ks = new Map<string, number[]>(), mark = (id: string, k: number) => ks.set(id, [...(ks.get(id) ?? []), k])
  tx(() => {
    for (const f of j.found) { const r = one('SELECT cands FROM found WHERE find_id=? AND k=?', f.id, f.k); if (!r) continue; const l: Cand[] = json(r.cands, []); for (const c of l) if (c.t === 'email' && f.emails.includes(c.v.toLowerCase()) && !c.check) c.check = res[c.v.toLowerCase()] ?? 'unknown'; run('UPDATE found SET cands=?, mail_todo=CASE WHEN ? THEN 1 ELSE 0 END WHERE find_id=? AND k=?', JSON.stringify(l), l.some((c) => c.t === 'email' && !c.check) ? 1 : 0, f.id, f.k); mark(f.id, f.k) }
    for (const c of j.leads) { const k = res[c.email] ?? 'unknown', l = one("SELECT * FROM leads WHERE id=? AND email=? AND COALESCE(email_status,'')=''", c.id, c.was); if (!l) continue; const s = leadScores({ ...l, email_status: label(k) }); run("UPDATE leads SET email_status=?, email_score=?, dm_score=? WHERE id=? AND email=? AND COALESCE(email_status,'')=''", label(k), s.email_score, s.dm_score, c.id, c.was) }
    for (const g of j.guesses) {
      const tried: Cand[] = g.tries.map((e) => ({ t: 'email', v: e, from: GUESSED, ...(res[e] ? { check: res[e] } : {}) }))
      if (g.where === 'found') { const r = one('SELECT cands FROM found WHERE find_id=? AND k=?', g.id, g.k); if (!r) continue; const l: Cand[] = json(r.cands, []), have = new Set(l.filter((c) => c.t === 'email').map((c) => c.v.toLowerCase())); run("UPDATE found SET cands=?, guess='done' WHERE find_id=? AND k=?", JSON.stringify([...l, ...tried.filter((c) => !have.has(c.v))]), g.id, g.k); mark(g.id, g.k!) }
      else { const l = one('SELECT id, email, email_others FROM leads WHERE id=?', g.id); if (!l) continue; const add = tried.filter((c) => c.v !== String(l.email ?? '').toLowerCase()).map((c) => `${c.v} (${GUESSED}, ${c.check ? CHECKS[c.check as CheckKey] ?? c.check : 'not checked'})`).join('; '); run("UPDATE leads SET guess='done', email_others=? WHERE id=?", joinText(l.email_others, add), g.id) }
    }
  })
  for (const [id, l] of ks) scoreFound(id, l)
}
const hostBusy = new Map<string, number>()
/** One round: a few hundred addresses, six mail servers at a time, never the same domain twice at once. */
export async function round(o: { port?: number; hosts?: string[] } = {}) {
  const jobs = pick(); if (!jobs.length) return 0; let i = 0, done = 0
  await Promise.all(Array.from({ length: 6 }, async () => { while (i < jobs.length) { const j = jobs[i++]!, ask = [...new Set([...j.found.flatMap((f) => f.emails), ...j.leads.map((c) => c.email), ...(askGuesses() ? j.guesses.flatMap((g) => g.tries) : [])])]
    while ((hostBusy.get(j.domain) ?? 0) > Date.now()) await new Promise((d) => setTimeout(d, 500)); hostBusy.set(j.domain, Date.now() + 60_000)
    const res: Record<string, CheckKey> = {}
    if (ask.length) try { for (let n = 0; n < ask.length; n += 8) { const r = await checkDomain(j.domain, ask.slice(n, n + 8), { ...opts(), ...o }); Object.assign(res, r.res); if (r.any) { for (const e of ask.slice(n + 8)) res[e] = 'any'; break } } } catch (e) { log('warn', 'mailbox check', { domain: j.domain, error: String(e).slice(0, 200) }) }
    hostBusy.set(j.domain, Date.now() + 2000); try { save(j, res) } catch (e) { log('error', 'mailbox check save', { error: String(e).slice(0, 300) }) } done += j.found.length + j.leads.length + j.guesses.length } }))
  if (hostBusy.size > 5000) for (const [k, t] of hostBusy) if (t < Date.now()) hostBusy.delete(k)
  return done
}
/** Makes the likely addresses for every named owner and keeps them, whether or not mail servers can be asked. */
export function makeGuesses() { let n = 0; for (const j of pick()) if (j.guesses.length) { save({ ...j, found: [], leads: [] }, {}); n += j.guesses.length } return n }
async function tick() {
  if (busy || stopped) return; busy = true; let wait = 20_000
  // Scoring and guessing are housekeeping, not urgent: run them at most once a minute, so they cannot
  // pin the single event-loop thread when a mail round keeps rescheduling every few seconds.
  try { if (Date.now() - lastPrep > 60_000) { lastPrep = Date.now(); scoreLeads(1500); makeGuesses() } if (await allowed()) { const n = await round(); if (n) wait = 5000 } else wait = 10 * 60_000 } catch (e) { log('error', 'mailbox check', { error: String(e).slice(0, 300) }) } finally { busy = false; if (!stopped) timer = setTimeout(tick, wait).unref() }
}
export const stopMailcheck = () => { stopped = true; if (timer) clearTimeout(timer) }

export function mailcheckRoutes(route: Route) {
  stopped = false; if (!config.test) timer = setTimeout(tick, 30_000).unref()
  route('GET', '/api/mailcheck', { needs: ['sheets', 2] }, () => {
    const s = setting<State>('mailcheck', { can: null, at: null }), l = learned(), band = (c: string) => `CASE WHEN ${c}>=90 THEN '90% and up' WHEN ${c}>=70 THEN '70 to 89%' WHEN ${c} IS NULL OR ${c}<0 THEN 'Not scored yet' ELSE 'Under 70%' END`
    return { can: s.can, at: s.at, why: s.why ?? null, guesses: !!s.guesses, bounces: setting('mailstream_bounces', null), leads: all("SELECT COALESCE(NULLIF(email_status,''),'Not checked yet') k, COUNT(*) n FROM leads WHERE deleted_at IS NULL AND email IS NOT NULL AND email<>'' GROUP BY 1 ORDER BY n DESC"), sure: all(`SELECT ${band('email_score')} k, COUNT(*) n FROM leads WHERE deleted_at IS NULL AND email IS NOT NULL AND email<>'' GROUP BY 1 ORDER BY 1`), names: all(`SELECT ${band('dm_score')} k, COUNT(*) n FROM leads WHERE deleted_at IS NULL AND dm_name IS NOT NULL AND dm_name<>'' GROUP BY 1 ORDER BY 1`), others: count("SELECT COUNT(*) n FROM leads WHERE deleted_at IS NULL AND email_others IS NOT NULL AND email_others<>''"), learned: { email: Object.entries(l.email).map(([k, n]) => ({ k, n: Math.round(n) })), person: Object.entries(l.person).map(([k, n]) => ({ k, n: Math.round(n) })) } }
  })
}
void addNote
