// Hiring now: finds businesses that are looking for office help on their own website. They already have the work and a budget,
// so they are the best people to call. One quiet line, four websites side by side: it reads robots.txt first and keeps to it,
// opens at most three pages of a business, waits between them, comes back only weeks later, and rests while a search is running.
import { lookup } from 'node:dns/promises'
import { z } from 'zod'
import { AppError, log, notFound } from './config.ts'
import { all, count, insert, now, one, run, saveSetting, setting, update, uuid } from './db.ts'
import { level, peopleWith } from './auth.ts'
import { addFollow } from './chase.ts'
import { siteOf } from './finder-worker.ts'
import { rowZone } from './geo.ts'
import { csv, sendFile, type Route } from './http.ts'
import { notify } from './notify.ts'
import { DateTime, dayOf, period, today } from './time.ts'

// ---------- which jobs a virtual assistant can do ----------
const ROLES: [string, RegExp][] = [
  ['Receptionist or front desk', /\b(receptionist|front[ -]desk(?: (?:agent|associate|coordinator|representative|clerk|staff|manager|assistant|person))?|front office (?:assistant|coordinator|clerk|associate|staff|manager))\b/i],
  ['Office or admin', /\b(office (?:manager|administrator|admin|assistant|coordinator|clerk|support|associate|staff|help)|admin(?:istrative)? (?:assistant|coordinator|support|associate|specialist|clerk)|(?:executive|personal|virtual) assistant|secretary|clerical (?:assistant|support|staff)|operations (?:assistant|coordinator))\b/i],
  ['Scheduling or dispatch', /\b(dispatcher|schedul(?:er|ing (?:coordinator|specialist|assistant|manager))|appointment (?:setter|scheduler|coordinator)|intake (?:coordinator|specialist|clerk))\b/i],
  ['Customer service', /\b(customer (?:service|support|care|success) (?:representative|rep|specialist|agent|associate|coordinator|assistant|manager|clerk)|call (?:center|centre) (?:agent|representative|rep|associate)|csr|client (?:services?|care|success) (?:coordinator|representative|specialist|associate))\b/i],
  ['Bookkeeping or billing', /\b(book ?keeper|accounts? (?:payable|receivable)(?: (?:clerk|specialist|coordinator|associate))?|billing (?:clerk|specialist|coordinator|assistant|associate)|accounting (?:clerk|assistant)|payroll (?:clerk|specialist|coordinator|administrator|assistant))\b/i],
  ['Data entry or orders', /\b(data entry(?: (?:clerk|specialist|operator|associate))?|order (?:entry|processing) (?:clerk|specialist|associate|coordinator)|file clerk)\b/i],
  ['Sales or marketing support', /\b(sales (?:assistant|coordinator|support (?:specialist|representative|associate))|marketing (?:assistant|coordinator)|social media (?:manager|coordinator|specialist|assistant)|lead generation (?:specialist|representative))\b/i],
]
export const ROLE_NAMES = ROLES.map((r) => r[0])
const roleOf = (t: string) => ROLES.find((r) => r[1].test(t))
const CAREER = /\b(careers?|jobs?|join (?:our|the) team|join us|employment|now hiring|we(?:'| a)re hiring|work (?:with|for) us|open positions|job openings?|opportunities)\b/i, CAREER_PATH = /(career|jobs?(?![a-z])|employment|hiring|join-?(?:our|the)?-?(?:team|us)|work-?(?:with|for)-?us|opportunit|open-?positions)/i
const NONE = /\b(no (?:current |open |available |job )*(?:openings|positions|vacancies|opportunities)|not (?:currently |presently )?hiring|(?:currently|at this time),? (?:we )?(?:have|there are) no|positions? (?:has|have) been filled)\b/i
const plain = (h: string) => h.replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<\/(p|div|li|h[1-6]|td|tr|section|article|a|button|option|label|dt|dd)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;|&#0?38;/g, '&').replace(/&#8217;|&rsquo;|&#0?39;|&apos;/g, "'").replace(/&#82(?:11|12);|&[nm]dash;/g, '-').replace(/&quot;|&#8220;|&#8221;|&[lr]dquo;/g, '"').replace(/&#?\w+;/g, ' ').replace(/[ \t]+/g, ' ')
export type Job = { title: string; role: string; snippet: string; posted: string | null; url: string }
/** "Administrative Support (2)" is a kind of job on a large careers page, not a job. */
export const dropGroups = () => run("DELETE FROM job_ads WHERE state='New' AND title GLOB '*([0-9]*)'")
/** Job ads for office work on one page. Only a page about jobs counts, so "our receptionist Ann" or "office cleaning" is never taken for one. */
export function jobsOn(html: string, url: string, career: boolean, t = today()): Job[] {
  const out: Job[] = [], add = (title: string, snippet: string, posted: string | null = null, u = url) => { const c = title.replace(/\s+/g, ' ').replace(/^[\s\-–•*:.]+|[\s\-–•*:.]+$/g, '').slice(0, 90), role = roleOf(c)?.[0]; if (role && c.length > 2 && !out.some((x) => x.title.toLowerCase() === c.toLowerCase())) out.push({ title: c, role, snippet: snippet.replace(/\s+/g, ' ').trim().slice(0, 240), posted, url: u }) }
  // The careful way first: many websites describe each job in a form made for search engines, with the date it was posted.
  let listed = false
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) try { const walk = (o: any, d = 0): void => { if (!o || typeof o !== 'object' || d > 6) return; if (Array.isArray(o)) { for (const x of o.slice(0, 200)) walk(x, d + 1); return } if ([o['@type']].flat().includes('JobPosting') && typeof o.title === 'string') { listed = true; const posted = /^\d{4}-\d\d-\d\d/.exec(String(o.datePosted ?? ''))?.[0] ?? null, until = /^\d{4}-\d\d-\d\d/.exec(String(o.validThrough ?? ''))?.[0]; if ((!until || until >= t) && (!posted || Date.parse(t) - Date.parse(posted) < 150 * 864e5)) { let u = url; try { if (typeof o.url === 'string' && siteOf(new URL(o.url, url).href) === siteOf(url)) u = new URL(o.url, url).href } catch { /* keep the page */ } add(o.title, plain(String(o.description ?? '').replace(/&lt;/g, '<').replace(/&gt;/g, '>')), posted, u) } } for (const k in o) walk(o[k], d + 1) }; walk(JSON.parse(m[1]!)) } catch { /* not readable */ }
  if (listed) return out.slice(0, 8)
  const text = plain(html.slice(0, 900_000)), lines = text.split('\n').map((x) => x.trim()).filter(Boolean)
  if (career && !NONE.test(text)) lines.forEach((l, i) => { if (l.length > 90 || !roleOf(l) || /[?!]$|\(\s*\d+\s*\)$/.test(l) || /^(?:contact|call|email|meet|ask|see|talk)\b/i.test(l) || /\b(?:our|your|the) (?:receptionist|office manager|secretary|bookkeeper)\b/i.test(l)) return; const near = lines.slice(Math.max(0, i - 12), i + 14).join(' '); if (/\b(apply|resume|full[ -]time|part[ -]time|hour(?:ly)?|salary|experience|responsibilit|qualification|requirement|position|opening|hiring|\$\d)/i.test(near)) add(l, lines.slice(i + 1, i + 5).join(' ')) })
  if (!out.length && !NONE.test(text)) for (const s of text.replace(/\n+/g, '. ').split(/(?<=[.!])\s+/)) { if (s.length > 260) continue; const m = /\b(?:hiring|looking for|seeking|in need of|searching for)\b[^.!?]{0,60}/i.exec(s); if (!m || /\b(?:you(?:'re| are)?|if you|are you|clients?|customers?)\b[^.]{0,40}\b(?:hiring|looking for|seeking|searching for|in need of)\b/i.test(s)) continue; const r = roleOf(m[0]); if (r && (career || /\b(?:now|currently|we(?:'| a)re|we are) hiring\b/i.test(s))) { const w = r[1].exec(m[0])![0]; add(w[0]!.toUpperCase() + w.slice(1), s) } }
  return out.slice(0, 8)
}
/** Pages of the same website that are about jobs, from the links on its front page. */
export function careerLinks(html: string, url: string): string[] { const out: string[] = [], home = siteOf(url); for (const m of html.slice(0, 900_000).matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,240}?)<\/a>/gi)) { const words = m[2]!.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); try { const u = new URL(m[1]!.replace(/&amp;/g, '&'), url); u.hash = ''; if (siteOf(u.href) !== home || !/^https?:$/.test(u.protocol) || /\.(pdf|jpe?g|png|webp|zip|docx?)$/i.test(u.pathname) || out.includes(u.href) || u.href.replace(/\/$/, '') === url.replace(/\/$/, '')) continue; if ((words.length < 45 && CAREER.test(words)) || CAREER_PATH.test(u.pathname)) out.push(u.href) } catch { /* not a link */ } if (out.length > 12) break } return out.sort((a, b) => Number(CAREER_PATH.test(new URL(b).pathname)) - Number(CAREER_PATH.test(new URL(a).pathname)) || a.length - b.length).slice(0, 2) }

// ---------- robots.txt ----------
export type Robots = { may: (path: string) => boolean; wait: number }
export function robots(text: string, me = 'businesschecker'): Robots {
  const groups: { names: string[]; rules: [boolean, string][]; wait: number }[] = []; let g: (typeof groups)[0] | null = null, open = false
  for (const raw of text.slice(0, 200_000).split(/\r?\n/)) { const l = raw.replace(/#.*/, '').trim(), i = l.indexOf(':'); if (i < 0) continue; const k = l.slice(0, i).trim().toLowerCase(), v = l.slice(i + 1).trim(); if (k === 'user-agent') { if (!g || !open) { g = { names: [], rules: [], wait: 0 }; groups.push(g) } g.names.push(v.toLowerCase()); open = true } else if (g) { open = false; if (k === 'disallow') { if (v) g.rules.push([false, v]) } else if (k === 'allow') { if (v) g.rules.push([true, v]) } else if (k === 'crawl-delay') g.wait = Number(v) || 0 } }
  const mine = groups.filter((x) => x.names.some((n) => n !== '*' && n && me.includes(n))), use = mine.length ? mine : groups.filter((x) => x.names.includes('*')), rules = use.flatMap((x) => x.rules), fits = (p: string, r: string) => new RegExp('^' + r.replace(/\$$/, '').replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*') + (r.endsWith('$') ? '$' : '')).test(p)
  return { wait: Math.max(0, ...use.map((x) => x.wait)), may: (p) => { let best = -1, ok = true; for (const [allow, r] of rules) if (r.length >= best && fits(p, r)) { if (r.length > best || allow) ok = allow; best = r.length } return ok } }
}

// ---------- opening a page ----------
type Got = { ok: boolean; status: number; url: string; text: string }
const UA = 'Mozilla/5.0 (compatible; BusinessChecker/1.0)', INSIDE = /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|f[cd]|fe80|::ffff:)/i
/** Kept in one place so the tests can answer instead of the internet. */
export const net = {
  gap: 2500,
  get: async (url: string): Promise<Got> => { const no = (status = 0): Got => ({ ok: false, status, url, text: '' }); try { const { address } = await lookup(new URL(url).hostname); if (INSIDE.test(address)) return no(); const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,text/plain;q=0.9', 'accept-language': 'en-US,en;q=0.8' }, redirect: 'follow', signal: AbortSignal.timeout(12_000) }); if (!r.ok || !siteOf(r.url) || !/html|text/.test(r.headers.get('content-type') ?? 'text')) { void r.body?.cancel(); return no(r.status) } const parts: Uint8Array[] = []; let n = 0; for await (const c of r.body as any) { parts.push(c); n += c.length; if (n > 900_000) break } return { ok: true, status: r.status, url: r.url, text: Buffer.concat(parts).toString('utf8') } } catch { return no() } },
}
const rest = (ms: number) => new Promise((y) => setTimeout(y, ms))
export async function checkSite(website: string): Promise<{ state: 'Hiring' | 'Nothing found' | 'Asked not to look' | 'Did not open'; page: string; jobs: Job[] }> {
  const host = siteOf(website), none = (state: any) => ({ state, page: '', jobs: [] }); if (!host) return none('Did not open'); const listed = (() => { try { return new URL(/^https?:/i.test(website) ? website : `https://${website}`).origin.replace(/^http:/, 'https:') } catch { return '' } })()
  const path = (u: string) => { const x = new URL(u); return x.pathname + x.search }; let rules = robots(''), home: Got | null = null; const gap = () => rest(net.gap ? Math.max(net.gap, rules.wait * 1000) : 0)
  // The address on the list first, then the same name without or with www.
  for (const origin of [...new Set([listed, listed.includes('://www.') ? `https://${host}` : `https://www.${host}`])].filter(Boolean)) {
    // Without a clear answer about robots.txt the website is left alone. "Not found" means there are no rules.
    const r = await net.get(origin + '/robots.txt'); if (r.status === 401 || r.status === 403) return none('Asked not to look'); if (!r.ok && !(r.status >= 400 && r.status < 500 && r.status !== 429)) continue
    rules = robots(r.ok && !/^\s*</.test(r.text) ? r.text : ''); if (rules.wait > 20 || !rules.may('/')) return none('Asked not to look'); await gap(); const p = await net.get(origin + '/'); if (p.ok) { home = p; break }
  }
  if (!home) return none('Did not open')
  const jobs: Job[] = jobsOn(home.text, home.url, false); let page = jobs.length ? home.url : ''
  for (const u of careerLinks(home.text, home.url)) { if (!rules.may(path(u))) continue; await gap(); const p = await net.get(u); if (!p.ok || siteOf(p.url) !== siteOf(home.url)) continue; page ||= p.url; for (const j of jobsOn(p.text, p.url, true)) if (!jobs.some((x) => x.title.toLowerCase() === j.title.toLowerCase())) jobs.push(j) }
  return { state: jobs.length ? 'Hiring' : 'Nothing found', page, jobs: jobs.slice(0, 8) }
}

// ---------- the quiet line ----------
type Rules = { on: boolean; sheets: string[] | null; days: number }
export const hiringRules = (): Rules => ({ on: true, sheets: null, days: 30, ...setting<Partial<Rules>>('hiring_rules', {}) })
type Walk = { sheet?: string; after?: string; done: Record<string, string>; busy?: string }
const walkAt = () => setting<Walk>('hiring_walk', { done: {} })
const FIRST = /clean|janit|maid|print|sign shop/i, NOTFIRST = /dry.?clean|laundr/i
/** The sheets it goes through. Unless somebody chose, cleaning companies and print shops come first and nothing else. */
const wantedSheets = () => { const r = hiringRules(), L = all("SELECT id, name, industry FROM sheets WHERE deleted_at IS NULL ORDER BY pinned DESC, name"); return r.sheets ? L.filter((s) => r.sheets!.includes(s.id)) : L.filter((s) => FIRST.test(`${s.name} ${s.industry ?? ''}`) && !NOTFIRST.test(`${s.name} ${s.industry ?? ''}`)) }
export function keep(l: { id: string; website: string }, x: Awaited<ReturnType<typeof checkSite>>) {
  const t = now(), site = siteOf(l.website); run('INSERT INTO hiring_checks (lead_id,site,at,state,page) VALUES (?,?,?,?,?) ON CONFLICT(lead_id) DO UPDATE SET site=excluded.site, at=excluded.at, state=excluded.state, page=excluded.page', l.id, site, t, x.state, x.page || null)
  if (x.state === 'Did not open' || x.state === 'Asked not to look') return 0; let fresh = 0; const had = all('SELECT * FROM job_ads WHERE lead_id=?', l.id)
  for (const j of x.jobs) { const o = had.find((h) => h.title.toLowerCase() === j.title.toLowerCase()); if (o) update('job_ads', o.id, { seen_at: t, url: j.url, snippet: j.snippet, posted_on: j.posted ?? o.posted_on, ...(o.state === 'Gone' ? { state: 'New', gone_at: null, found_at: t } : {}) }); else { insert('job_ads', { id: uuid(), lead_id: l.id, site, title: j.title, role: j.role, url: j.url, snippet: j.snippet, posted_on: j.posted, state: 'New', found_at: t, seen_at: t }); fresh++ } }
  for (const o of had) if (o.state !== 'Gone' && !x.jobs.some((j) => j.title.toLowerCase() === o.title.toLowerCase())) update('job_ads', o.id, { state: 'Gone', gone_at: t }); return fresh
}
let running = false
/** Runs each minute and works for most of it, so it stops by itself when the app does. Businesses found hiring are looked at again after a week. */
export async function hiringStep(most = 50_000) {
  const r = hiringRules(); if (running || !r.on || one("SELECT 1 x FROM finds WHERE state IN ('Searching','Checking websites') LIMIT 1")) return 0; running = true; const end = Date.now() + most; let n = 0; dropGroups()
  const look = async (l: any) => { const site = siteOf(l.website); if (!site || one("SELECT 1 x FROM hiring_checks WHERE site=? AND at>? AND (state<>'Did not open' OR lead_id=?) LIMIT 1", site, new Date(Date.now() - (l.again ? 6 : r.days) * 864e5).toISOString(), l.id)) return; keep(l, await checkSite(l.website)); n++; if (net.gap) await rest(1000) }
  try {
    for (const l of all("SELECT DISTINCT l.id, l.website, 1 again FROM job_ads j JOIN leads l ON l.id=j.lead_id WHERE j.state='New' AND j.seen_at<? AND l.deleted_at IS NULL LIMIT 3", new Date(Date.now() - 7 * 864e5).toISOString())) { if (Date.now() > end) return n; await look(l); run("UPDATE job_ads SET seen_at=? WHERE lead_id=? AND state='New' AND seen_at<?", now(), l.id, new Date(Date.now() - 7 * 864e5).toISOString()) }
    const w = walkAt(), S = wantedSheets(), due = (id: string) => !w.done[id] || w.done[id]! < new Date(Date.now() - r.days * 864e5).toISOString(); if (!w.sheet || !S.some((s) => s.id === w.sheet)) { w.sheet = S.find((s) => due(s.id))?.id; w.after = '' } if (!w.sheet) { saveSetting('hiring_walk', { done: w.done }); return n }
    while (Date.now() < end && w.sheet) {
      const L = all("SELECT id, website FROM leads WHERE sheet_id=? AND deleted_at IS NULL AND id>? AND website IS NOT NULL AND website<>'' AND COALESCE(do_not_call,0)=0 ORDER BY id LIMIT 60", w.sheet, w.after ?? '')
      if (!L.length) { w.done[w.sheet] = now(); w.sheet = S.find((s) => due(s.id))?.id; w.after = ''; saveSetting('hiring_walk', w); continue }
      for (let i = 0; i < L.length && Date.now() < end; i += 4) { const four = L.slice(i, i + 4), seen = new Set<string>(); await Promise.all(four.filter((l) => { const s = siteOf(l.website); return s && !seen.has(s) && seen.add(s) }).map(look)); w.after = four.at(-1)!.id; saveSetting('hiring_walk', w) }
    }
  } catch (e) { log('warn', 'looking for job ads stopped', { error: String((e as Error).message).slice(0, 200) }) } finally { running = false } return n
}
/** Once each morning, to the people who call: how many new ones there are. */
export function hiringNews() { if (DateTime.now().setZone('America/New_York').hour !== 9) return; const n = count("SELECT COUNT(DISTINCT lead_id) n FROM job_ads WHERE state='New' AND found_at>?", new Date(Date.now() - 864e5).toISOString()); if (n) notify(peopleWith('hiring_now', 2), { title: `${n} ${n === 1 ? 'business is' : 'businesses are'} hiring office help`, body: 'Found since yesterday. They already have the work and a budget, so call them first.', link: '/sales/hiring', kind: 'sales', once: `hiring:${today()}` }) }

export function hiringRoutes(route: Route) {
  const JOIN = "FROM job_ads j JOIN leads l ON l.id=j.lead_id WHERE l.deleted_at IS NULL"
  const where = (q: Record<string, string>) => { const w: string[] = [], p: any[] = [], show = q.show || 'new'; if (show === 'new') w.push("j.state='New' AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.lead_id=j.lead_id AND c.deleted_at IS NULL AND c.started_at>j.found_at) AND COALESCE(l.do_not_call,0)=0"); else if (show === 'called') w.push("j.state<>'Gone' AND EXISTS (SELECT 1 FROM calls c WHERE c.lead_id=j.lead_id AND c.deleted_at IS NULL AND c.started_at>j.found_at)"); else if (show === 'no') w.push("j.state='Not a fit'"); else if (show === 'gone') w.push("j.state='Gone'"); if (q.role) { w.push('j.role=?'); p.push(q.role) } if (q.state) { w.push('l.state=?'); p.push(q.state) } if (q.industry) { w.push('l.industry=?'); p.push(q.industry) } if (q.q) { w.push('(l.business_name LIKE ? OR j.title LIKE ? OR l.town LIKE ?)'); p.push(...Array(3).fill(`%${q.q}%`)) } return { sql: w.length ? ' AND ' + w.join(' AND ') : '', p } }
  const people = (w: { sql: string; p: any[] }, limit: number, offset = 0) => { const ids = all(`SELECT j.lead_id id, MAX(COALESCE(j.posted_on,j.found_at)) at ${JOIN}${w.sql} GROUP BY j.lead_id ORDER BY (CASE WHEN l.phone IS NULL OR l.phone='' THEN 1 ELSE 0 END), (CASE WHEN l.industry IN ('Commercial cleaning','Print shop') THEN 0 ELSE 1 END), at DESC LIMIT ${limit} OFFSET ${offset}`, ...w.p); return ids.map(({ id }) => { const l = one('SELECT id, business_name, dm_name, dm_title, phone, email, website, town, state, zip_code, industry, stage, attempts, last_outcome, last_called_at, do_not_call FROM leads WHERE id=?', id)!; return { ...l, tz: rowZone(l), do_not_call: !!l.do_not_call, ads: all("SELECT id, title, role, url, snippet, posted_on, state, found_at FROM job_ads WHERE lead_id=? ORDER BY state='Gone', found_at DESC LIMIT 8", id), listed: !!one("SELECT 1 x FROM followups WHERE lead_id=? AND kind='Hiring now' AND status='Open' AND deleted_at IS NULL", id) } }) }
  route('GET', '/api/hiring-now', { needs: ['hiring_now', 2] }, (a, q) => {
    const w = where(q.query), page = Math.max(1, Number(q.query.page) || 1), s = period(q.query.period || '30', q.query.from, q.query.to), group = (sql: string, ...p: any[]) => all(sql, ...p).map((x) => ({ k: x.k ?? 'Not filled in', n: x.n })), live = "j.state IN ('New')"
    const days = new Map<string, { found: number; checked: number }>(); for (let d = DateTime.fromISO(s.fromDay), i = 0; d.toISODate()! <= s.toDay && i < 400; d = d.plus({ days: 1 }), i++) days.set(d.toISODate()!, { found: 0, checked: 0 }); for (const x of all('SELECT found_at at FROM job_ads WHERE found_at>=? AND found_at<?', s.from, s.to)) { const d = days.get(dayOf(x.at)); if (d) d.found++ } for (const x of all('SELECT at FROM hiring_checks WHERE at>=? AND at<?', s.from, s.to)) { const d = days.get(dayOf(x.at)); if (d) d.checked++ }
    const called = "EXISTS (SELECT 1 FROM calls c WHERE c.lead_id=j.lead_id AND c.deleted_at IS NULL AND c.confirmed_at IS NOT NULL AND c.started_at>j.found_at", r = hiringRules(), walk = walkAt(), S = wantedSheets(), at = walk.sheet ? S.find((x) => x.id === walk.sheet) : null
    return { rows: people(w, 30, (page - 1) * 30), total: count(`SELECT COUNT(DISTINCT j.lead_id) n ${JOIN}${w.sql}`, ...w.p), page, edit: level(a, 'hiring_now') >= 3, roles: ROLE_NAMES, states: group(`SELECT l.state k, COUNT(DISTINCT j.lead_id) n ${JOIN} AND ${live} GROUP BY 1 ORDER BY 2 DESC LIMIT 60`), industries: group(`SELECT l.industry k, COUNT(DISTINCT j.lead_id) n ${JOIN} AND ${live} GROUP BY 1 ORDER BY 2 DESC LIMIT 30`),
      numbers: { label: s.label, hiring: count(`SELECT COUNT(DISTINCT j.lead_id) n ${JOIN} AND ${live}`), ads: count(`SELECT COUNT(*) n ${JOIN} AND ${live}`), checked: count('SELECT COUNT(*) n FROM hiring_checks'), opened: count("SELECT COUNT(*) n FROM hiring_checks WHERE state IN ('Hiring','Nothing found')"), found: count('SELECT COUNT(DISTINCT lead_id) n FROM job_ads WHERE found_at>=? AND found_at<?', s.from, s.to), called: count(`SELECT COUNT(DISTINCT j.lead_id) n FROM job_ads j WHERE ${called})`), booked: count(`SELECT COUNT(DISTINCT j.lead_id) n FROM job_ads j WHERE ${called} AND c.outcome='Meeting booked')`), byRole: group(`SELECT j.role k, COUNT(DISTINCT j.lead_id) n ${JOIN} AND ${live} GROUP BY 1 ORDER BY 2 DESC`), days: [...days].map(([day, x]) => ({ day, ...x })) },
      line: { on: r.on, sheets: S.map((x) => ({ id: x.id, name: x.name, done: walk.done[x.id] ?? null })), at: at?.name ?? null, chosen: !!r.sheets, resting: !!one("SELECT 1 x FROM finds WHERE state IN ('Searching','Checking websites') LIMIT 1") } }
  })
  route('GET', '/api/hiring-now/sheets', { needs: ['hiring_now', 3] }, () => { const on = new Set(wantedSheets().map((x) => x.id)); return all('SELECT id, name, industry FROM sheets WHERE deleted_at IS NULL ORDER BY name').map((x) => ({ ...x, on: on.has(x.id) })) })
  route('PATCH', '/api/hiring-now/rules', { needs: ['hiring_now', 3], about: 'Changed what Hiring now looks through', kind: 'sales', body: z.object({ on: z.boolean().optional(), sheets: z.array(z.string().max(80)).max(500).nullable().optional() }) }, (_a, q) => { saveSetting('hiring_rules', { ...setting<any>('hiring_rules', {}), ...q.body }) })
  const mine = (id: string) => { const l = one('SELECT * FROM leads WHERE id=? AND deleted_at IS NULL', id); if (!l || !one('SELECT 1 x FROM job_ads WHERE lead_id=?', id)) throw notFound('That business'); return l }
  route('POST', '/api/hiring-now/:id/mark', { needs: ['hiring_now', 2], about: 'Sorted a business that is hiring', kind: 'sales', body: z.object({ fit: z.boolean() }) }, (a, q) => { const l = mine(q.params.id!); run("UPDATE job_ads SET state=?, by_id=?, state_at=? WHERE lead_id=? AND state<>'Gone'", q.body.fit ? 'New' : 'Not a fit', a.userId, now(), l.id); q.note({ target: l.business_name }) })
  route('POST', '/api/hiring-now/list', { needs: ['hiring_now', 2], about: 'Put businesses that are hiring on a call list', kind: 'sales', body: z.object({ ids: z.array(z.string().max(80)).min(1).max(100), user_id: z.string().max(80).optional() }) }, (a, q) => {
    const to = q.body.user_id && q.body.user_id !== a.userId ? one("SELECT id, name FROM users WHERE id=? AND status='active'", q.body.user_id) : { id: a.userId, name: 'your' }; if (!to) throw new AppError(422, 'person', 'Choose somebody from the list.'); if (to.id !== a.userId && level(a, 'hiring_now') < 3) throw new AppError(403, 'denied', 'Only a manager can give calls to somebody else.'); let added = 0
    for (const id of q.body.ids) { const l = mine(id); if (l.do_not_call || !l.phone || one("SELECT 1 x FROM followups WHERE lead_id=? AND status='Open' AND deleted_at IS NULL", id)) continue; const j = all("SELECT title FROM job_ads WHERE lead_id=? AND state='New' ORDER BY found_at DESC LIMIT 3", id).map((x) => x.title as string); if (!j.length) continue; addFollow(a, { due_at: now(), reason: `They are hiring: ${j.join(', ')}`, owner_id: to.id, kind: 'Hiring now', lead_id: id, timezone: rowZone(l) }); added++ } q.note({ target: `${added} for ${to.name}` }); return { added, skipped: q.body.ids.length - added }
  })
  route('GET', '/api/hiring-now/export.csv', { needs: ['hiring_now', 3], about: 'Downloaded Hiring now', kind: 'download' }, (_a, q) => { const L = people(where(q.query), 5000); return sendFile(q.reply, csv([['Business', 'Hiring for', 'Phone', 'Email', 'DM name', 'Town', 'State', 'Industry', 'Website', 'Job page', 'Found on'], ...L.map((l) => [l.business_name, l.ads.filter((x: any) => x.state === 'New').map((x: any) => x.title).join('; '), l.phone, l.email, l.dm_name, l.town, l.state, l.industry, l.website, l.ads[0]?.url, String(l.ads[0]?.found_at ?? '').slice(0, 10)])]), 'text/csv; charset=utf-8', { download: `hiring-now-${today()}.csv` }) })
  /** For the business page and the dialer: what they are hiring for right now. */
  route('GET', '/api/leads/:id/hiring', {}, (a, q) => { if (level(a, 'leads') < 1 && level(a, 'sheets') < 2 && level(a, 'dialer') < 2) return { ads: [] }; return { ads: all("SELECT title, url, posted_on, found_at FROM job_ads WHERE lead_id=? AND state='New' ORDER BY found_at DESC LIMIT 4", q.params.id!) } })
}
