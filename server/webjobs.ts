// The internet job search: each day it asks free job boards that allow it for U.S. businesses that want a virtual assistant, remote
// office help or customer service staff. Staffing agencies, big companies, hospitals, schools and the like are left out and counted.
// It works out the business's own website where it can, and says how sure that is. Nothing goes into a data sheet until somebody presses Add.
//   Himalayas: free, no account. Its terms: keep its link as it is, show where the job comes from, take a job down when it closes.
//   Jobicy: free, no account, for tools inside a company. Its terms: keep its link and name it as the source.
// Indeed, LinkedIn, Facebook and Craigslist do not allow this, so they are not read.
import { z } from 'zod'
import { AppError, config, log } from './config.ts'
import { all, count, insert, now, one, run, saveSetting, setting, tx, update, uuid } from './db.ts'
import { level, peopleWith, type Actor } from './auth.ts'
import { flat, guesses, pickEmail, readPage, siteOf } from './finder-worker.ts'
import { net, plain, robots } from './hiring.ts'
import type { Route } from './http.ts'
import { notify } from './notify.ts'
import { BIG } from './kinds.ts'
import { phoneNice, phoneNorm } from './crud.ts'
import { judge, OFFICE, roleIn, WHY_NOT, type Way } from './remotework.ts'
import { addRows, keepMore } from './sheets.ts'
import { lookFor } from './contacts.ts'
import { REMOTE_NAME, REMOTE_SHEET } from '../shared/schema.ts'
import { phrase } from './strictnames.ts'
import { DateTime, dayOf, period, today } from './time.ts'

export const SOURCES = [{ k: 'Himalayas', site: 'https://himalayas.app' }, { k: 'Jobicy', site: 'https://jobicy.com' }]
const ASK = ['virtual assistant', 'administrative assistant', 'executive assistant', 'personal assistant', 'office assistant', 'office manager', 'customer service representative', 'customer support', 'remote receptionist', 'data entry', 'bookkeeper', 'scheduler', 'appointment setter', 'dispatcher', 'billing specialist', 'social media assistant']
const UA = 'Mozilla/5.0 (compatible; BusinessChecker/1.0)'
/** Kept in one place so the tests can answer instead of the internet. */
export const feed = { gap: 2500, get: async (url: string): Promise<{ status: number; j: any }> => { try { const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(25_000) }); if (!r.ok) { void r.body?.cancel(); return { status: r.status, j: null } } return { status: r.status, j: await r.json() } } catch { return { status: 0, j: null } } } }
const rest = (ms: number) => new Promise((y) => setTimeout(y, ms))

// ---------- which ones count ----------
export type Raw = { source: string; guid: string; company: string; slug: string; title: string; html: string; url: string; pay: string; posted: string | null; expires: string | null; places: string[] }
export type Out = 'physical' | 'onsite' | 'unproven' | 'other' | 'agency' | 'large' | 'public' | 'abroad' | 'old' | 'removed'
export const OUT: Record<Out, string> = { ...WHY_NOT, onsite: 'Hybrid or in person', other: 'Not office, assistant or customer service work', agency: 'Staffing or VA agency', large: 'Large company', public: 'Hospital, school, bank or public body', abroad: 'Not open to the U.S.', old: 'Closed or older than 60 days', removed: 'You took this business out before' }
const AGENCY = /(?:\w+jobs?\b|\w*(?:talent|careers?|crew ?bloom)\w*|\d+\w*va\b|\w*cx\s*$|\bteams?\s*$|elevate teams|persol ?kelly|squared away|people ?gig|human resources?|answernet|carenet|brandcoven)|\b(virtual (?:assist\w*|staff\w*|team\w*|gurus?|employees?|latinos?)|vas?|vma|staff(?:ing|ed)?|recruit\w*|outsourc\w*|talents?|workforce|manpower|personnel|employment|remote (?:teams?|workers?|staff\w*|talent)|hr|hire[sd]?|hiring|job (?:duck|seekers?)|jobs|jobgether|placements?|bpo|offshore|nearshore|assistants?|assistance|assist(?:\.io| world)?|temps?|headhunt\w*|resumes?|careers?|freelanc\w*|coo|mercor|pavago|gentask|lemon\.io|toptal|upwork|belay|boldly|wing|magic|persona|athena|zirtual|answering|call cent(?:er|re)s?)\b/i
const FOR_CLIENT = /\bour client,|\bour client is\b|\bon behalf of (?:our|a|one of our) clients?\b|\bclient of ours\b|\bwe (?:connect|match|place|pair) [^.]{0,70}\b(?:talent|assistants?|professionals|candidates|vas?)\b|\bwe(?:'re| are) an? [^.]{0,50}\b(?:staffing|recruit(?:ing|ment)|outsourcing|virtual assistant|talent|bpo|employment)\b|\b(?:staffing|recruit(?:ing|ment)|outsourcing|virtual assist\w+) (?:agency|firm|company|partner)\b|\bmatched with (?:a |our )?clients?\b|\bassigned to (?:a |our |one or more )?clients?\b|\bai train(?:er|ing data)\b/i
const PUBLIC = /\b(universit\w+|college|school(?:s| district)?|academy|isd|hospitals?|health ?care|health (?:system|network|plan|partners|services|resources)|medical center|clinics?|insurance|assurance|bank|credit union|county|city of|state of|department|government|federal|authority|ministr\w+|church|diocese|foundation|association|council|institute|society|nonprofit|charit\w+|union|museum|library|national laborator\w+)\b/i
const LARGE = /\b(incorporated \(nyse|fortune (?:\d+|five hundred)|\(?(?:nyse|nasdaq):|publicly[- ]traded|global leader|\d{2,3},\d{3}\+? (?:employees|team members|associates|colleagues|people)|(?:over|more than) (?:[1-9],\d{3}|[5-9]\d\d) (?:employees|team members|associates|colleagues))\b/i
const NAMES = phrase(`${BIG}|abm|autodesk|doordash|crowdstrike|ringcentral|labcorp|empower|the hartford|wolters kluwer|unisys|henry schein|motorola|amazon|google|microsoft|apple|meta|oracle|ibm|accenture|deloitte|kpmg|pwc|concentrix|teleperformance|ttec|foundever|conduent|alorica|sutherland|maximus|liveops|working solutions|transcom|cvs|walgreens|cigna|aetna|humana|unitedhealth\\w*|elevance|anthem|state farm|geico|allstate|progressive|at ?& ?t|verizon|comcast|spectrum|disney|marriott|hilton( grand vacations)?|hyatt|ups|usps|gainwell|general dynamics|ge vernova|parsons|leidos|ntt data|guidehouse|intertek|northwestern mutual|providence|masterbrand|underwriters laboratories|cherry bekaert|chickasaw nation|the standard|entegris|quanta|sargent|suddath|integrity marketing|agero|trend micro|terrapower|clean energy`)
const day10 = (v: any) => { const d = typeof v === 'number' ? new Date(v * 1000) : new Date(/^\d{4}-\d\d-\d\d \d/.test(String(v)) ? String(v).replace(' ', 'T') + 'Z' : String(v)); return Number.isNaN(+d) ? null : d.toISOString().slice(0, 10) }
/** Whether a job counts, and if not, why. `open` is how many jobs that company has up, when the board tells us. */
export function sort(x: Raw, open = 0, t = today()): { way: Way; role: string } | { out: Out } {
  if ((x.expires && x.expires < t) || (x.posted && Date.parse(t) - Date.parse(x.posted) > 60 * 864e5)) return { out: 'old' }
  if (x.places.length && !x.places.some((p) => /united states|\busa?\b|north america|worldwide|anywhere/i.test(p))) return { out: 'abroad' }
  const text = plain(x.html), r = roleIn(x.title); if (r && !r.hands && !OFFICE.includes(r.k)) return { out: 'other' }
  const v = judge(x.title, text, { known: true }); if (v.no) return { out: v.no }
  if (AGENCY.test(x.company) || FOR_CLIENT.test(text)) return { out: 'agency' }
  if (PUBLIC.test(x.company)) return { out: 'public' }
  return NAMES.test(x.company) || LARGE.test(text) || open > 15 ? { out: 'large' } : { way: v.way!, role: v.role! }
}
const money = (x: any) => { const lo = Number(x.minSalary ?? x.salaryMin) || 0, hi = Number(x.maxSalary ?? x.salaryMax) || 0, per = /hour/i.test(String(x.salaryPeriod ?? '')) ? 'an hour' : /month/i.test(String(x.salaryPeriod ?? '')) ? 'a month' : /week/i.test(String(x.salaryPeriod ?? '')) ? 'a week' : 'a year', f = (n: number) => '$' + Math.round(n).toLocaleString('en-US'); return (lo || hi) && /^(usd)?$/i.test(String(x.currency ?? x.salaryCurrency ?? '')) ? `${lo && hi && lo !== hi ? `${f(lo)} to ${f(hi)}` : f(lo || hi)} ${per}` : '' }
const himalayas = (x: any): Raw => ({ source: 'Himalayas', guid: String(x.guid ?? x.applicationLink ?? ''), company: String(x.companyName ?? '').trim(), slug: String(x.companySlug ?? ''), title: String(x.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 140), html: String(x.description ?? x.excerpt ?? ''), url: String(x.applicationLink ?? x.guid ?? ''), pay: money(x), posted: day10(x.pubDate), expires: day10(x.expiryDate), places: (x.locationRestrictions ?? []).map((p: any) => String(p?.name ?? p)) })
const jobicy = (x: any): Raw => ({ source: 'Jobicy', guid: `jobicy:${x.id}`, company: plain(String(x.companyName ?? '')).trim(), slug: String(x.companySlug ?? ''), title: plain(String(x.jobTitle ?? '')).replace(/\s+/g, ' ').trim().slice(0, 140), html: String(x.jobDescription ?? x.jobExcerpt ?? ''), url: String(x.url ?? ''), pay: money(x), posted: day10(x.pubDate), expires: null, places: String(x.jobGeo ?? '').split(',').map((p) => p.trim()).filter(Boolean) })
const good = (x: Raw) => !!x.guid && x.company.length > 1 && x.title.length > 2 && x.url.startsWith(SOURCES.find((s) => s.k === x.source)!.site + '/')

// ---------- the business's own website ----------
type Site = { website: string; how: string; phone: string; email: string }
const NOSITE = /himalayas|jobicy|linkedin|facebook|instagram|twitter|youtube|tiktok|glassdoor|indeed|greenhouse|lever\.co|workable|ashbyhq|bamboohr|smartrecruiters|google|bit\.ly|calendly|typeform|loom|notion|w3\.org|schema\.org|eeoc|dol\.gov|e-verify|apple\.com|x\.com$/i
/** A website from the ad counts when its address has the name in it. One worked out from the name only counts when that page says the full name. */
export async function ownSite(x: Pick<Raw, 'company' | 'html'>): Promise<Site | null> {
  const name = flat(x.company), said = [...new Set([...x.html.matchAll(/(?:https?:\/\/|www\.|@)([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi)].map((m) => siteOf(m[1]!)).filter((h) => h && !NOSITE.test(h) && name.length > 3 && h.replace(/[^a-z0-9]/g, '').includes(name.slice(0, 12))))]
  for (const [host, how] of [...said.map((h) => [h, 'In the job ad']), ...guesses({ name: x.company, state: '', email: '', town: '' }).slice(0, 4).map((h) => [h, 'Worked out from the name'])] as [string, string][]) for (const origin of [`https://${host}`, `https://www.${host}`]) {
    const r = await net.get(origin + '/robots.txt'); if (r.status === 401 || r.status === 403) break; if (!r.ok && !(r.status >= 400 && r.status < 500 && r.status !== 429)) continue
    const rules = robots(r.ok && !/^\s*</.test(r.text) ? r.text : ''); if (rules.wait > 20 || !rules.may('/')) break; const wait = () => rest(net.gap ? Math.max(net.gap, rules.wait * 1000) : 0); await wait(); const p = await net.get(origin + '/'); if (!p.ok) continue
    const a = readPage(p.text, /./); if (a.parked || a.text < 200 || (how !== 'In the job ad' && (name.length < 5 || !flat(plain(p.text)).includes(name)))) break
    // A guess that ends up at another company's address is not theirs.
    if (how !== 'In the job ad' && !siteOf(p.url).replace(/[^a-z0-9]/g, '').includes(name.slice(0, 6))) break
    let phone = a.phones[0] ?? '', mails = a.emails
    if (!phone || !mails.length) for (const l of a.links.filter((u) => /contact|about|team/i.test(u)).slice(0, 2)) try { const u = new URL(l, p.url); if (siteOf(u.href) !== siteOf(p.url) || !rules.may(u.pathname + u.search)) continue; await wait(); const q = await net.get(u.href); if (!q.ok) continue; const b = readPage(q.text, /./); phone ||= b.phones[0] ?? ''; mails = [...new Set([...mails, ...b.emails])] } catch { /* not a link */ }
    return { website: new URL(p.url).origin, how, phone: phone ? phoneNice(phone) ?? '' : '', email: pickEmail(mails, siteOf(p.url), '') }
  }
  return null
}

// ---------- the daily search ----------
type Rules = { on: boolean }
const rules = (): Rules => ({ on: true, ...setting<Partial<Rules>>('hiring_web', {}) })
let running = false
export const webRunning = () => running
/** A business that is on a data sheet already, by its website. A removed one counts too, so it never comes back. */
async function leadBySite(): Promise<Map<string, { id: string; gone: boolean }>> { const m = new Map<string, { id: string; gone: boolean }>(); let last = ''; for (;;) { const L = all("SELECT id, website, deleted_at FROM leads WHERE id>? AND website IS NOT NULL AND website<>'' ORDER BY id LIMIT 5000", last); if (!L.length) return m; for (const l of L) { const s = siteOf(l.website); if (s && (!m.has(s) || m.get(s)!.gone)) m.set(s, { id: l.id, gone: !!l.deleted_at }) } last = L.at(-1)!.id; await rest(0) } }
const firstWord = (s: unknown) => String(s ?? '').toLowerCase().replace(/^the\s+/, '').split(/[^a-z0-9]+/).find(Boolean) ?? ''
/** Two businesses can list the same website, such as a tenant and the software it uses. Their names have to agree too. */
export const sameName = (a: unknown, b: unknown) => { const x = flat(a), y = flat(b); return (x.length > 2 && y.length > 2 && (x.includes(y) || y.includes(x))) || (firstWord(a).length > 2 && firstWord(a) === firstWord(b)) }
const nameOf = (id: string) => one('SELECT business_name FROM leads WHERE id=?', id)?.business_name
const onRemote = (id: string | null) => !!id && !!one('SELECT 1 x FROM leads WHERE id=? AND sheet_id=? AND deleted_at IS NULL', id, REMOTE_SHEET)
const attach = (w: any, lead: string) => { if (!one('SELECT 1 x FROM job_ads WHERE id=?', w.id)) insert('job_ads', { id: w.id, lead_id: lead, site: siteOf(w.url), src: w.source, title: w.title, role: w.role, way: w.way, url: w.url, snippet: w.snippet, posted_on: w.posted_on, state: 'New', found_at: w.found_at, seen_at: w.seen_at }) }
export async function webSearch(by: string | null = null): Promise<{ read: number; fresh: number } | null> {
  if (running) return null; running = true; const id = uuid(), t = now(); let read = 0, fresh = 0, failed = 0, asked = 0; insert('web_runs', { id, at: t, by_id: by }); const seen = new Map<string, Raw>()
  try {
    const ask = async (u: string) => { asked++; const r = await feed.get(u); if (!r.j) failed++; await rest(feed.gap); return r }
    for (const q of ASK) for (const page of [1, 2]) { const { j } = await ask(`https://himalayas.app/jobs/api/search?q=${encodeURIComponent(q)}&country=US&sort=recent&page=${page}`); const L = Array.isArray(j?.jobs) ? j.jobs : []; for (const x of L) { const r = himalayas(x); if (good(r)) seen.set(r.guid, r) } if (L.length < 20) break }
    for (const q of ['admin-support', 'supporting']) { const { j } = await ask(`https://jobicy.com/api/jobs?count=100&geo=usa&industry=${q}`); for (const x of Array.isArray(j?.jobs) ? j.jobs : []) { const r = jobicy(x); if (good(r)) seen.set(r.guid, r) } }
    read = seen.size; const opens = new Map<string, number>(), sites = await leadBySite(), own = new Map<string, Site | null>()
    const todo = [...seen.values()].filter((x) => { const o = one('SELECT id, state FROM web_jobs WHERE guid=?', x.guid); if (o) { update('web_jobs', o.id, { seen_at: t, expires_on: x.expires }); return false } return true }); let i = 0; const here = new Map<string, number>(); for (const x of seen.values()) here.set(flat(x.company), (here.get(flat(x.company)) ?? 0) + 1)
    await Promise.all(Array.from({ length: 5 }, async () => { while (i < todo.length) {
      const x = todo[i++]!, ckey = flat(x.company); let v = sort(x, here.get(ckey)), s: Site | null = null, lead: string | null = null
      if (!('out' in v) && x.source === 'Himalayas' && x.slug) { if (!opens.has(ckey)) { opens.set(ckey, 0); opens.set(ckey, Number((await ask(`https://himalayas.app/jobs/api/search?company=${encodeURIComponent(x.slug)}&limit=1`)).j?.totalCount ?? 0)) } v = sort(x, Math.max(opens.get(ckey)!, here.get(ckey) ?? 0)) }
      if (!('out' in v)) { const had = one("SELECT website, how, phone, email FROM web_jobs WHERE ckey=? AND website IS NOT NULL LIMIT 1", ckey) as any; if (had) s = had; else { if (!own.has(ckey)) own.set(ckey, await ownSite(x).catch(() => null)); s = own.get(ckey)! } const at = s ? sites.get(siteOf(s.website)) : undefined, l = at && sameName(x.company, nameOf(at.id)) ? at : undefined; if (l?.gone) v = { out: 'removed' }; else if (l) lead = l.id }
      const before = 'out' in v ? undefined : one("SELECT w.state, w.lead_id, l.deleted_at gone FROM web_jobs w LEFT JOIN main.leads l ON l.id=w.lead_id WHERE w.ckey=? AND (w.lead_id IS NOT NULL OR w.state='Not a fit') ORDER BY w.state='Not a fit' DESC, w.lead_id IS NULL LIMIT 1", ckey); if (before?.gone) v = { out: 'removed' }; else if (before?.lead_id) lead ??= before.lead_id as string
      const w = { id: uuid(), source: x.source, guid: x.guid, company: x.company, ckey, title: x.title, role: 'out' in v ? null : v.role, way: 'out' in v ? null : v.way, url: x.url, snippet: 'out' in v ? null : plain(x.html).replace(/\s+/g, ' ').trim().slice(0, 280), pay: x.pay || null, posted_on: x.posted, expires_on: x.expires, state: 'out' in v ? 'Left out' : before?.state === 'Not a fit' ? 'Not a fit' : onRemote(lead) ? 'Added' : 'New', why: 'out' in v ? v.out : null, lead_id: lead, website: s?.website ?? null, how: s?.how ?? null, phone: s?.phone || null, email: s?.email || null, found_at: now(), seen_at: t }
      if (one('SELECT 1 x FROM web_jobs WHERE guid=?', w.guid)) continue; insert('web_jobs', w); if (w.state === 'New' || w.state === 'Added') { fresh++; if (lead) attach(w, lead) }
    } }))
    await closeOld(); update('web_runs', id, { done_at: now(), asked, read, fresh, failed, note: read ? null : 'No job board answered' })
    if (fresh && !by) notify(peopleWith('hiring_now', 2), { title: `${fresh} new ${fresh === 1 ? 'job' : 'jobs'} for a virtual assistant, remote or customer service help`, body: 'Found on the internet this morning. Open Hiring now to see which businesses are asking.', link: '/sales/hiring', kind: 'sales', once: `hiringweb:${today()}` }); return { read, fresh }
  } catch (e) { update('web_runs', id, { done_at: now(), asked, read, fresh, failed, note: String((e as Error).message).slice(0, 200) }); log('warn', 'the internet job search stopped', { error: String((e as Error).message).slice(0, 200) }); return { read, fresh } } finally { running = false }
}
const close = (id: string) => { const t = now(); update('web_jobs', id, { state: 'Gone', gone_at: t }); run("UPDATE job_ads SET state='Gone', gone_at=? WHERE id=? AND state<>'Gone'", t, id) }
/** A job that has closed is taken down: its last day has passed, or the board says so. */
async function closeOld() {
  for (const w of all("SELECT id FROM web_jobs WHERE state IN ('New','Added','Not a fit') AND (expires_on<? OR posted_on<? OR (source='Jobicy' AND seen_at<?))", today(), new Date(Date.now() - 75 * 864e5).toISOString().slice(0, 10), new Date(Date.now() - 14 * 864e5).toISOString())) close(w.id)
  for (const w of all("SELECT id, guid FROM web_jobs WHERE state IN ('New','Added') AND source='Himalayas' AND seen_at<? ORDER BY seen_at LIMIT 40", new Date(Date.now() - 2 * 864e5).toISOString())) { const m = /\/companies\/([^/?#]+)\/jobs\/([^/?#]+)/.exec(w.guid); if (!m) continue; const r = await feed.get(`https://himalayas.app/jobs/api/companies/${m[1]}/jobs/${m[2]}`); if (r.status === 410 || r.status === 404) close(w.id); else if (r.status === 200) update('web_jobs', w.id, { seen_at: now() }); await rest(feed.gap) }
}
/** Once a day, early in the U.S. morning, so the finds are there when calling starts. */
export function webBeat() { const last = one('SELECT MAX(at) at FROM web_runs')?.at as string | null; if (config.test || !rules().on || running || (last && (Date.now() - Date.parse(last) < 20 * 36e5 || DateTime.now().setZone('America/New_York').hour < 5))) return; void webSearch() }

// ---------- the page ----------
const FROM = 'Internet job search'
/** Makes sure the sheet is there. One that was deleted only comes back when somebody sends a company to it. */
export function remoteSheet(by: string | null = null, back = false) {
  const s = one('SELECT * FROM sheets WHERE id=?', REMOTE_SHEET), t = now()
  if (!s) insert('sheets', { id: REMOTE_SHEET, name: REMOTE_NAME, notes: 'Companies with a remote job open right now. Call or email them from here. New ones come from Hiring now, under Sales.', source: FROM, pinned: 1, created_by: by, created_at: t, updated_at: t }); else if (s.deleted_at && back) update('sheets', s.id, { deleted_at: null, pinned: 1, updated_at: t })
  return one('SELECT * FROM sheets WHERE id=?', REMOTE_SHEET)!
}
/** Once: companies that were matched to another sheet without anybody looking go back to New, so a person decides about them. */
export function readyRemote() {
  remoteSheet(); if (setting('hiring_remote_v1', false)) return; for (const w of all("SELECT w.id, w.company, w.lead_id FROM web_jobs w WHERE w.state='Added' AND w.added_by IS NULL")) { if (onRemote(w.lead_id)) continue; const same = sameName(w.company, nameOf(w.lead_id)); update('web_jobs', w.id, { state: 'New', ...(same ? {} : { lead_id: null }) }); if (!same) run('DELETE FROM job_ads WHERE id=? AND lead_id=?', w.id, w.lead_id) } saveSetting('hiring_remote_v1', true)
}
/** A company that is on another sheet moves here with its whole history, so nobody is in two sheets or called twice. */
function moveHere(l: any, b: any, note: string) {
  const from = one('SELECT name FROM sheets WHERE id=?', l.sheet_id)?.name as string | undefined, tel = phoneNorm(b.phone); keepMore(l.id, { website: b.website, email: b.email, email_from: b.email ? 'Their website' : null, ...(l.phone ? { phone_norm: tel } : {}) })
  update('leads', l.id, { sheet_id: REMOTE_SHEET, row_no: Number(one('SELECT MAX(row_no) m FROM leads WHERE sheet_id=?', REMOTE_SHEET)?.m ?? 0) + 1, notes: [l.notes, `${note}${from ? ` Moved here from ${from}.` : ''}`].filter(Boolean).join('\n').slice(0, 5000), ...(!l.phone && b.phone ? { phone: phoneNice(b.phone), phone_norm: tel } : {}), updated_at: now() }); return from ?? 'another sheet'
}
const SHOW: Record<string, string> = { new: "w.state='New'", added: "w.state='Added'", no: "w.state='Not a fit'", gone: "w.state='Gone'" }
export function webJobsRoutes(route: Route) {
  route('GET', '/api/hiring-web', { needs: ['hiring_now', 2] }, (a, q) => {
    const Q = q.query, w: string[] = [], p: any[] = []; if (Q.way) { w.push('w.way=?'); p.push(Q.way) } if (Q.source) { w.push('w.source=?'); p.push(Q.source) } if (Q.role) { w.push('w.role=?'); p.push(Q.role) } if (Q.q) { w.push('(w.company LIKE ? OR w.title LIKE ? OR w.snippet LIKE ?)'); p.push(...Array(3).fill(`%${Q.q}%`)) }
    const cond = [SHOW[Q.show ?? 'new'] ?? SHOW.new!, ...w].join(' AND '), page = Math.max(1, Number(Q.page) || 1), keys = all(`SELECT w.ckey k, MAX(COALESCE(w.posted_on, w.found_at)) at, COUNT(*) OVER () whole FROM web_jobs w WHERE ${cond} GROUP BY w.ckey ORDER BY MAX(w.phone IS NOT NULL) DESC, at DESC LIMIT 30 OFFSET ?`, ...p, (page - 1) * 30)
    const rows = keys.map(({ k }) => { const L = all(`SELECT * FROM web_jobs w WHERE w.ckey=? AND ${cond} ORDER BY COALESCE(w.posted_on, w.found_at) DESC LIMIT 12`, k, ...p), b = L.find((x) => x.website) ?? L[0]!; return { key: k, company: b.company, website: b.website, how: b.how, phone: b.phone, email: b.email, lead_id: b.lead_id, state: b.state, on: b.state === 'New' && b.lead_id ? one('SELECT l.business_name name, s.name sheet FROM leads l LEFT JOIN sheets s ON s.id=l.sheet_id WHERE l.id=? AND l.deleted_at IS NULL', b.lead_id) ?? null : null, ads: L.map((x) => ({ id: x.id, title: x.title, role: x.role, way: x.way, url: x.url, source: x.source, snippet: x.snippet, pay: x.pay, posted_on: x.posted_on, found_at: x.found_at })) } })
    const s = period(Q.period || '30', Q.from, Q.to), days = new Map<string, { found: number; left: number }>(); for (let d = DateTime.fromISO(s.fromDay), i = 0; d.toISODate()! <= s.toDay && i < 400; d = d.plus({ days: 1 }), i++) days.set(d.toISODate()!, { found: 0, left: 0 }); for (const x of all("SELECT substr(found_at,1,13) h, SUM(state<>'Left out') f, SUM(state='Left out') l FROM web_jobs WHERE found_at>=? AND found_at<? GROUP BY 1", s.from, s.to)) { const d = days.get(dayOf(`${x.h}:00:00.000Z`)); if (d) { d.found += Number(x.f); d.left += Number(x.l) } }
    const by = (c: string) => all(`SELECT ${c} k, COUNT(DISTINCT ckey) n FROM web_jobs WHERE state='New' GROUP BY 1 ORDER BY n DESC`).filter((x) => x.k), last = one('SELECT * FROM web_runs ORDER BY at DESC LIMIT 1'), called = "EXISTS (SELECT 1 FROM calls c WHERE c.lead_id=w.lead_id AND c.deleted_at IS NULL AND c.confirmed_at IS NOT NULL AND c.started_at>w.found_at", N = (sql: string, ...v: any[]) => count(`SELECT COUNT(DISTINCT w.ckey) n FROM web_jobs w WHERE ${sql}`, ...v)
    return { rows, total: Number(keys[0]?.whole ?? 0), page, edit: level(a, 'hiring_now') >= 3, add: level(a, 'hiring_now') >= 3 && level(a, 'sheets') >= 3, sources: SOURCES, kinds: by('role'), numbers: { label: s.label, now: N("w.state='New'"), ads: count("SELECT COUNT(*) n FROM web_jobs WHERE state='New'"), phone: N("w.state='New' AND w.phone IS NOT NULL"), found: N("w.state<>'Left out' AND w.found_at>=? AND w.found_at<?", s.from, s.to), added: N("w.state='Added' OR (w.state='Gone' AND w.added_at IS NOT NULL)"), no: N("w.state='Not a fit'"), emailed: N("EXISTS (SELECT 1 FROM outbox o WHERE o.lead_id=w.lead_id AND o.channel='email' AND o.state IN ('sent','opened') AND o.sent_at>w.found_at)"), called: N(`${called})`), booked: N(`${called} AND c.outcome='Meeting booked')`), read: count('SELECT COUNT(*) n FROM web_jobs'), byWay: by('way'), bySource: by('source'), left: all("SELECT why, COUNT(*) n FROM web_jobs WHERE state='Left out' GROUP BY 1 ORDER BY n DESC").map((x) => ({ k: OUT[x.why as Out] ?? 'Something else', n: Number(x.n) })), days: [...days].map(([day, x]) => ({ day, ...x })) },
      line: { on: rules().on, running, last: last ? { at: last.at, done_at: last.done_at, read: last.read, fresh: last.fresh, note: last.note } : null, mayRun: !running && (!last || Date.now() - Date.parse(last.at) > 36e5) } }
  })
  route('POST', '/api/hiring-web/run', { needs: ['hiring_now', 3], about: 'Searched the internet for businesses that want remote help', kind: 'sales' }, (a) => { const last = one('SELECT MAX(at) at FROM web_runs')?.at as string | null; if (running) throw new AppError(409, 'busy', 'The search is running already.'); if (last && Date.now() - Date.parse(last) < 36e5) throw new AppError(429, 'soon', 'It searched less than an hour ago. The job boards ask us not to come more often.'); void webSearch(a.userId) })
  route('PATCH', '/api/hiring-web/rules', { needs: ['hiring_now', 3], about: 'Changed the internet job search', kind: 'sales', body: z.object({ on: z.boolean() }) }, (_a, q) => { saveSetting('hiring_web', { on: q.body.on }) })
  route('POST', '/api/hiring-web/mark', { needs: ['hiring_now', 2], about: 'Sorted a business from the internet search', kind: 'sales', body: z.object({ keys: z.array(z.string().max(200)).min(1).max(100), fit: z.boolean() }) }, (a, q) => { for (const k of q.body.keys) run('UPDATE web_jobs SET state=?, by_id=?, state_at=? WHERE ckey=? AND state=?', q.body.fit ? 'New' : 'Not a fit', a.userId, now(), k, q.body.fit ? 'Not a fit' : 'New'); for (const k of q.body.keys) run("UPDATE job_ads SET state=?, by_id=?, state_at=? WHERE state<>'Gone' AND id IN (SELECT id FROM web_jobs WHERE ckey=?)", q.body.fit ? 'New' : 'Not a fit', a.userId, now(), k); q.note({ target: `${q.body.keys.length}` }) })
  route('POST', '/api/hiring-web/add', { needs: ['hiring_now', 3], about: 'Added businesses from the internet search to a data sheet', kind: 'sales', body: z.object({ keys: z.array(z.string().max(200)).min(1).max(100) }) }, (a, q) => tx(() => {
    if (level(a, 'sheets') < 3) throw new AppError(403, 'denied', 'You need permission to change data sheets for this.'); let added = 0, had = 0, removed = 0; const ids: string[] = [], moved: string[] = [], sheet = remoteSheet(a.userId, true)
    for (const k of new Set(q.body.keys)) {
      const L = all("SELECT * FROM web_jobs WHERE ckey=? AND state='New' ORDER BY website IS NULL, found_at DESC", k); if (!L.length) continue; const b = L[0]!, tel = phoneNorm(b.phone), home = siteOf(b.website), known = L.find((w) => w.lead_id)?.lead_id, note = `Found online on ${String(b.found_at).slice(0, 10)}. They want: ${[...new Set(L.map((w) => w.title))].join(', ')} (${b.source}).`, same = (known ? one('SELECT id, deleted_at FROM leads WHERE id=?', known) : undefined) ?? (tel?.length === 10 ? one('SELECT id, deleted_at FROM leads WHERE phone_norm=? ORDER BY deleted_at IS NOT NULL LIMIT 1', tel) : undefined) ?? (home ? all('SELECT id, website, business_name, deleted_at FROM leads WHERE website LIKE ? ORDER BY deleted_at IS NOT NULL LIMIT 20', `%${home}%`).find((l) => siteOf(l.website) === home && sameName(b.company, l.business_name)) : undefined); let id = same && !same.deleted_at ? same.id as string : null
      if (same?.deleted_at) { for (const w of L) update('web_jobs', w.id, { state: 'Left out', why: 'removed' }); removed++; continue }
      if (id) { const l = one('SELECT * FROM leads WHERE id=?', id)!; if (l.sheet_id === REMOTE_SHEET) had++; else moved.push(moveHere(l, b, note)) } else { const r = addRows(a, sheet, [{ business_name: b.company, phone: b.phone, email: b.email, email_from: b.email ? 'Their website' : undefined, website: b.website, notes: `${note}${b.website && b.how !== 'In the job ad' ? ' The website was worked out from the name, so check it is them.' : ''}` }], { strict: true }); id = r.ids[0] ?? null; if (r.added) added++; else had++ }
      if (id) { ids.push(id); for (const w of L) { update('web_jobs', w.id, { state: 'Added', lead_id: id, added_by: a.userId, added_at: now() }); attach(w, id) } }
    }
    // Whoever is still missing an email or a name is looked up right away.
    const look = ids.filter((id) => one("SELECT 1 x FROM leads WHERE id=? AND (COALESCE(email,'')='' OR COALESCE(dm_name,'')='')", id)); lookFor(look, a.userId)
    q.note({ target: `${added + moved.length}` }); return { looking: look.length, added, moved, had, removed, ids, sheet: REMOTE_SHEET }
  }))
}
