// Sends data sheets to icL Mailstream: only businesses with an email, each one once. A business added to a sheet later goes to that sheet's list on the next sync.
// It uses the same import a person would use there: leads arrive held, and this can never start an email.
import Papa from 'papaparse'
import { z } from 'zod'
import { AppError, config, seal, unseal } from './config.ts'
import { all, insert, json, now, one, run, saveSetting, setting, tx, update, uuid } from './db.ts'
import { enqueue, handle, type Job } from './jobs.ts'
import { phoneNorm } from './crud.ts'
import type { Route } from './http.ts'

type Link = { token: string; csrf: string; email: string; workspace: { id: string; name: string }; at: string; until: string }
type List = { id: string; name: string; n: number }
type Row = { id: string; business_name: string | null; phone: string | null; email: string | null; dm_name: string | null; dm_title: string | null; website: string | null; town: string | null; state: string | null; zip_code: string | null; address: string | null; industry: string | null; facebook: string | null; instagram: string | null; linkedin: string | null; notes: string | null; do_not_call: number | null }
const site = () => (process.env.MAILSTREAM_URL || 'https://omirastaff.com').replace(/\/+$/, ''), link = () => setting<Link | null>('mailstream', null), MAX = 50_000, wait = (ms: number) => new Promise((r) => setTimeout(r, config.test ? Math.min(ms, 40) : ms))
const signIn = () => new AppError(409, 'mailstream_sign_in', 'Sign in to Mailstream again to carry on.')

// ---------- talking to Mailstream ----------
async function ask(method: 'GET' | 'POST', path: string, body?: unknown, as: Pick<Link, 'token' | 'csrf'> | null = null) {
  for (let go = 0; ; go++) {
    const form = body instanceof FormData; let r: Response, b: any = null
    try { r = await fetch(site() + path, { method, redirect: 'error', signal: AbortSignal.timeout(150_000), headers: { accept: 'application/json', 'user-agent': 'OMIRA-DATA', ...(as ? { cookie: `icl_mail_session=${unseal(as.token)}`, 'x-csrf': unseal(as.csrf) } : {}), ...(body !== undefined && !form ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : form ? (body as FormData) : JSON.stringify(body) }); const t = await r.text(); try { b = JSON.parse(t) } catch { /* not an answer from the app itself */ } }
    catch { if (method === 'GET' && go < 3) { await wait(3000 * (go + 1)); continue } throw new AppError(502, 'mailstream_away', 'Mailstream could not be reached. Check that it opens in your browser.') }
    if (r.ok && b) return { b, r }
    if (r.status === 429 && as && go < 6) { await wait(20_000); continue }
    if (as && (r.status === 401 || b?.error?.code === 'csrf')) { const l = link(); if (l) saveSetting('mailstream', { ...l, until: now() }); throw signIn() }
    if ((r.status >= 500 || !b) && method === 'GET' && go < 3) { await wait(3000 * (go + 1)); continue }
    throw new AppError(r.status >= 500 || !b ? 502 : r.status === 401 ? 422 : r.status, 'mailstream', b?.error?.message ? `Mailstream says: ${b.error.message}` : 'Mailstream did not answer properly. Try again in a few minutes.')
  }
}
const get = async (path: string, l: Link) => (await ask('GET', path, undefined, l)).b, post = async (path: string, body: unknown, l: Link) => (await ask('POST', path, body, l)).b

async function connect(email: string, password: string, code: string) {
  const { b, r } = await ask('POST', '/api/login', { email, password, code }), token = b.needCode ? '' : r.headers.getSetCookie().map((c) => /^icl_mail_session=([^;]+)/.exec(c)?.[1]).find(Boolean); if (b.needCode) throw new AppError(422, 'mailstream_code', 'Your Mailstream account uses two-step sign-in. Enter the six-digit code as well.'); if (!token || !b.csrf) throw new AppError(502, 'mailstream', 'Mailstream did not let this app in. Try again.')
  const l: Link = { token: seal(token), csrf: seal(b.csrf), email, workspace: { id: '', name: '' }, at: now(), until: new Date(Date.now() + 13.5 * 864e5).toISOString() }, s = await get('/api/session', l); if (!s.can?.includes('leads') || !s.can.includes('records')) throw new AppError(403, 'mailstream', 'That Mailstream account is not allowed to add leads. Use your owner account.')
  // Leads for Omira go to the Omira business, never to another business in the same Mailstream.
  l.workspace = (s.workspaces ?? []).find((w: any) => /omira/i.test(w.name)) ?? s.workspace; l.workspace = { id: l.workspace.id, name: l.workspace.name }; saveSetting('mailstream', l)
}

// ---------- what is already there ----------
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ''), firstEmail = (v: string | null) => (v ?? '').toLowerCase().split(/[\s,;|]+/).map((x) => x.replace(/^mailto:/, '').replace(/^[<(]|[>).]$/g, '')).find((x) => x.length <= 254 && /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(x)) ?? ''
const rowsOf = (sheetId: string) => all<Row>("SELECT id, business_name, phone, CASE WHEN email_status IN ('Mailbox does not exist','Bounced') THEN NULL ELSE email END email, dm_name, dm_title, website, town, state, zip_code, address, industry, facebook, instagram, linkedin, notes, do_not_call FROM leads WHERE sheet_id=? AND deleted_at IS NULL ORDER BY row_no, created_at", sheetId)
type Sheet = { id: string; name: string; n: number }
const sheetsNow = () => all<Sheet>('SELECT s.id, s.name, COUNT(l.id) n FROM sheets s LEFT JOIN main.leads l ON l.sheet_id=s.id AND l.deleted_at IS NULL WHERE s.deleted_at IS NULL GROUP BY s.id ORDER BY s.name')
/** Pairs each sheet with its list: the one it was sent to before, then the same name, then the same businesses under another name. One list stands for one sheet only. */
async function pair(l: Link, lists: List[], sheets: Sheet[], say: (m: string) => void) {
  const there = new Map<string, List>(), used = new Set<string>(), take = (s: Sheet, x?: List) => { if (x && !used.has(x.id) && !there.has(s.id)) { there.set(s.id, x); used.add(x.id) } }
  const known = new Map(all('SELECT sheet_id, list_id, state FROM mail_sheets').map((x) => [x.sheet_id, x])); for (const s of sheets) { const k = known.get(s.id); if (k?.list_id) take(s, lists.find((x) => x.id === k.list_id)) }
  for (const s of sheets) take(s, lists.find((x) => !used.has(x.id) && plain(x.name) === plain(s.name)))
  const left = sheets.filter((s) => s.n && !there.has(s.id)), free = lists.filter((x) => !used.has(x.id) && x.n), near = (s: Sheet, x: List) => x.n >= s.n * 0.5 && x.n <= s.n * 1.5 + 5, seen = new Map<string, any[]>(); if (!left.length || !free.length) return there
  // Matching a sheet to a list by its businesses only tidies where leads land. If Mailstream stumbles while comparing, leave these sheets to go to a list of their own rather than stop the whole sync.
  try {
    say('Comparing the businesses in both apps'); const hits: { s: Sheet; x: List; share: number }[] = []
    for (const s of left) { const f = free.filter((x) => near(s, x)); if (!f.length) continue; const emails = new Set<string>(), phones = new Set<string>(), names = new Set<string>(); for (const r of rowsOf(s.id)) { const e = firstEmail(r.email), p = phoneNorm(r.phone ?? ''); if (e) emails.add(e); if (p.length === 10) phones.add(p); if (r.business_name) names.add(plain(r.business_name) + '|' + plain(r.town ?? '')) }
      for (const x of f) { if (!seen.has(x.id)) seen.set(x.id, (await get(`/api/contacts?list=${x.id}&limit=200&sort=company`, l)).items); const c = seen.get(x.id)!; if (c.length) hits.push({ s, x, share: c.filter((y) => (y.email && emails.has(String(y.email).toLowerCase())) || (y.phone && phones.has(phoneNorm(y.phone))) || names.has(plain(y.company ?? '') + '|' + plain(y.city ?? ''))).length / c.length }) } }
    for (const h of hits.filter((h) => h.share >= 0.7).sort((a, b) => b.share - a.share || Math.abs(a.s.n - a.x.n) - Math.abs(b.s.n - b.x.n))) take(h.s, h.x)
  } catch { /* smart matching is optional; carry on with the lists we already paired by id and name */ }
  return there
}

// ---------- sending one sheet ----------
const COLUMNS: [string, string][] = [['Company', 'company'], ['Email', 'email'], ['Contact', 'full_name'], ['Job title', 'role'], ['Phone', 'phone'], ['Website', 'website'], ['City', 'city'], ['State', 'state'], ['Industry', 'industry'], ['Notes', 'notes'], ['Address', 'custom:Address'], ['Zip code', 'custom:Zip code'], ['Facebook', 'custom:Facebook'], ['Instagram', 'custom:Instagram'], ['LinkedIn', 'custom:LinkedIn']]
/** Only businesses with an email go over. Mailstream keeps one lead for each email, so branches that share one become one lead there. */
function table(rows: Row[]) { return rows.map((r) => [r.business_name, firstEmail(r.email), r.dm_name, r.dm_title, r.phone, r.website, r.town, r.state, r.industry, (r.notes ?? '').slice(0, 3900), r.address, r.zip_code, r.facebook, r.instagram, r.linkedin].map((v) => v ?? '')) }
/** The businesses of a sheet that still have to go: an email, and either never sent or sent under a different email (a corrected address is sent again). */
export const unsent = (sheetId: string) => rowsOf(sheetId).filter((r) => { const e = firstEmail(r.email); if (!e) return false; const sent = one<{ email: string | null }>('SELECT email FROM mail_sent WHERE lead_id=?', r.id); return !sent || (sent.email != null && sent.email !== e) })
const forget = (importId: string) => run('DELETE FROM mail_sent WHERE import_id=?', importId)
const keep = (sheetId: string, set: Record<string, any>) => tx(() => { if (!one('SELECT 1 x FROM mail_sheets WHERE sheet_id=?', sheetId)) insert('mail_sheets', { sheet_id: sheetId }); const k = Object.keys(set); run(`UPDATE mail_sheets SET ${k.map((x) => x + '=?').join(',')} WHERE sheet_id=?`, ...k.map((x) => set[x]), sheetId) })
const LEFT = (i: any) => Number(i.invalid ?? 0) + Number(i.suppressed ?? 0)
async function follow(l: Link, s: Sheet, importId: string, say: (m: string) => void) {
  let last = -1, moved = Date.now()
  for (;;) { const i = await get(`/api/imports/${importId}`, l); if (i.state === 'done') { keep(s.id, { list_id: i.list_id, list_name: i.list?.name ?? s.name, state: 'there', how: 'sent', businesses: i.total, created: i.created, already: i.duplicate + i.merged, left_out: LEFT(i), at: now() }); return i }
    if (i.state === 'failed') { forget(importId); throw new AppError(422, 'mailstream', `Mailstream could not finish ${s.name}: ${i.error || 'no reason given'}`) } if (i.state === 'undone') { forget(importId); throw new AppError(409, 'mailstream', `The import of ${s.name} was undone in Mailstream.`) }
    if (i.done !== last) { last = i.done; moved = Date.now() } else if (Date.now() - moved > 15 * 60_000) throw new AppError(504, 'mailstream', `Mailstream has not moved on ${s.name} for 15 minutes.`); say(`Sending ${s.name}: ${Number(i.done).toLocaleString('en-US')} of ${s.n.toLocaleString('en-US')} businesses`); await wait(3000) }
}
/** Sends the businesses of a sheet that have an email and were not sent before. A sheet already in Mailstream gets them in its own list. */
async function send(l: Link, s: Sheet, names: Set<string>, say: (m: string) => void, into: List | null = null) {
  const old = one('SELECT * FROM mail_sheets WHERE sheet_id=?', s.id); let listId: string | null = into?.id ?? null
  // An earlier try that was cut off is picked up where it was, so it can never make a second list.
  if (old?.state === 'sending' && old.import_id) { const i = await get(`/api/imports/${old.import_id}`, l).catch((e) => { if (e.status === 404) return null; throw e }); if (i?.list && ['waiting', 'running', 'done'].includes(i.state)) return follow(l, s, old.import_id, say); forget(old.import_id); listId ??= old.list_id ?? (i?.list && i.state === 'failed' ? i.list_id : null) }
  const rows = unsent(s.id); if (!rows.length) { if (into) keep(s.id, { state: 'there', import_id: null }); else run('DELETE FROM mail_sheets WHERE sheet_id=?', s.id); return null }
  if (rows.length > MAX) throw new AppError(422, 'mailstream', `${s.name} has more than ${MAX.toLocaleString('en-US')} businesses with an email to send. Split it into two sheets first.`)
  say(`Sending ${s.name}: ${rows.length.toLocaleString('en-US')} businesses with an email`); const stop = [...new Set(rows.filter((r) => r.do_not_call).map((r) => firstEmail(r.email)).filter(Boolean))]; if (stop.length) await post('/api/suppressions', { emails: stop }, l)
  let name = into?.name ?? s.name.slice(0, 110); for (let k = 2; !listId && names.has(plain(name)); k++) name = `${s.name.slice(0, 110)} ${k}`; names.add(plain(name))
  const f = new FormData(); f.append('file', new Blob(['﻿' + Papa.unparse([COLUMNS.map((c) => c[0]), ...table(rows)])], { type: 'text/csv' }), `OMIRA DATA - ${s.name.replace(/[\\/]+/g, ' ')}.csv`); const up = await post('/api/imports', f, l)
  tx(() => { keep(s.id, { import_id: up.id, state: 'sending', list_id: listId, list_name: name, at: now() }); for (const r of rows) run('INSERT OR REPLACE INTO mail_sent (lead_id, import_id, email) VALUES (?,?,?)', r.id, up.id, firstEmail(r.email)) })
  if (up.total !== rows.length) { forget(up.id); throw new AppError(502, 'mailstream', `Only ${up.total} of ${rows.length} businesses of ${s.name} arrived, so it was not started.`) }
  await post(`/api/imports/${up.id}/start`, { mapping: Object.fromEntries(COLUMNS), listId, ...(listId ? {} : { listName: name }), options: { source: 'OMIRA DATA', basis: 'unsure', duplicates: 'skip', country: 'US' } }, l); return follow(l, s, up.id, say)
}

// ---------- the whole sync ----------
async function sync(j: Job, say: (m: string) => void) {
  const l = link(), { run: id, sheets: only } = json<any>(j.payload, {}) as { run: string; sheets?: string[] }, t0 = one('SELECT * FROM mail_runs WHERE id=?', id)!; if (!l || l.until <= now()) throw signIn()
  say('Looking at what is already in Mailstream'); const s = await get('/api/session', l); if (!s.signedIn) { saveSetting('mailstream', { ...l, until: now() }); throw signIn() } if (s.workspace.id !== l.workspace.id) await post('/api/workspace/switch', { id: l.workspace.id }, l)
  const sheets = sheetsNow(), lists: List[] = (await get('/api/contacts/facets', l)).lists, there = await pair(l, lists, sheets, say), half = new Set(all("SELECT sheet_id FROM mail_sheets WHERE state='sending'").map((x) => x.sheet_id))
  tx(() => { for (const x of sheets) { const t = there.get(x.id); if (t && !half.has(x.id)) keep(x.id, { list_id: t.id, list_name: t.name, state: 'there', businesses: t.n, at: now(), ...(one("SELECT 1 x FROM mail_sheets WHERE sheet_id=? AND how='sent'", x.id) ? {} : { how: 'found' }) }) ; else if (!t && !half.has(x.id)) run('DELETE FROM mail_sheets WHERE sheet_id=?', x.id) } })
  // Every business with an email that this app has not sent yet goes, plus any whose email was corrected since it was sent. Sheets sent before it kept track go once more in full, and Mailstream skips the emails it already has. unsent() makes the exact decision, so this coarse filter only has to let those sheets through.
  const waiting = new Set(all("SELECT DISTINCT l.sheet_id FROM leads l WHERE l.sheet_id IS NOT NULL AND l.deleted_at IS NULL AND COALESCE(l.email,'')<>'' AND COALESCE(l.email_status,'') NOT IN ('Mailbox does not exist','Bounced') AND NOT EXISTS (SELECT 1 FROM mail_sent m WHERE m.lead_id=l.id AND (m.email IS NULL OR m.email=lower(trim(l.email))))").map((x) => x.sheet_id))
  // Only the sheets somebody chose, or every sheet.
  const mine = only ? sheets.filter((x) => only.includes(x.id)) : sheets
  const todo = mine.filter((x) => x.n && (waiting.has(x.id) || half.has(x.id))), names = new Set(lists.map((x) => plain(x.name))), start = { todo: t0.sent + todo.length, skipped: t0.skipped ?? mine.length - todo.length }, bad: string[] = []; update('mail_runs', id, start); let down = 0
  for (const x of todo) { try { const i = await send(l, x, names, say, there.get(x.id) ?? null); down = 0; if (!i) continue; const r = one('SELECT * FROM mail_runs WHERE id=?', id)!; update('mail_runs', id, { sent: r.sent + 1, businesses: r.businesses + i.total, created: r.created + i.created, already: r.already + i.duplicate + i.merged, left_out: r.left_out + LEFT(i) }) }
    // One sheet Mailstream stumbles on does not stop the others. Three in a row means it is down, and the next sync carries on.
    catch (e) { if (!(e instanceof AppError) || e.code === 'mailstream_sign_in' || (e.status >= 500 && ++down >= 3)) throw e; bad.push(e.message) } }
  const r = one('SELECT * FROM mail_runs WHERE id=?', id)!, said = r.sent ? `${r.sent} sheet${r.sent === 1 ? '' : 's'} sent to Mailstream` : 'Everything was already in Mailstream'; update('mail_runs', id, { state: bad.length ? 'part' : 'done', error: bad.join('\n') || null, finished_at: now() }); if (bad.length) return `${said}. ${bad.length} could not be sent.`; return said
}
// A push already waiting or running: a new request waits for it rather than starting a second.
const going = () => one<any>("SELECT * FROM jobs WHERE kind='mailstream' AND state IN ('waiting','working') LIMIT 1")
/** Tell Mailstream how a sync it asked for is going. Best effort: if it cannot be reached, the run still stands on our side. */
const tell = (id: string, body: object) => { const l = link(); return l ? post(`/api/omira/sync/${id}`, body, l).catch(() => null) : Promise.resolve(null) }
/** icL Mailstream shows the Sync button. About once a minute, while connected, we ask whether it was pressed; if so we run the ordinary push and report back. Nobody pressed it → /api/omira/next is null and we do nothing. */
export async function pollOmira() {
  const l = link(); if (!l || l.until <= now() || going()) return
  // A plain GET, not ask(): "nobody pressed Sync" is the usual answer (null, or no endpoint yet), and it must cost nothing, not trigger retries every minute.
  let next: any = null
  try { const r = await fetch(site() + '/api/omira/next', { headers: { accept: 'application/json', 'user-agent': 'OMIRA-DATA', cookie: `icl_mail_session=${unseal(l.token)}`, 'x-csrf': unseal(l.csrf) }, signal: AbortSignal.timeout(30_000) }); if (r.status === 401) { saveSetting('mailstream', { ...l, until: now() }); return } if (!r.ok) return; next = await r.json().catch(() => null) } catch { return }
  const id = next && (next.id ?? next.sync?.id); if (!id) return
  await tell(String(id), { state: 'working' })
  const run = uuid(); insert('mail_runs', { id: run, by_id: null, started_at: now(), state: 'going' }); enqueue('mailstream', 'all', { run, omira: String(id) })
}
// The push runs on the jobs line. When Mailstream asked for it (an omira id on the run), it hears the result.
handle('mailstream', async (j, say) => { const m = await sync(j, say); const o = json<any>(j.payload, {}).omira; if (o) await tell(String(o), { state: 'done' }); return m }, (j, m) => { const p = json<any>(j.payload, {}); update('mail_runs', p.run, { state: 'failed', error: m, finished_at: now() }); if (p.omira) void tell(String(p.omira), { state: 'failed', note: m }) })

/** Emails Mailstream found do not exist are marked Bounced here, so the scores learn from real sends. The do-not-contact list itself is never changed. */
/** Emails Mailstream found do not exist are marked Bounced here, so the scores learn from real sends. Mailstream's do-not-contact list itself is never changed here.
 * Mailstream sends its newest 200 entries. When it learns to page (an after cursor and a next value), every page is read from the last checkpoint on; until then, the app records that it saw only part of the list. */
export async function pullBounces() {
  const l = link(); if (!l || l.until <= now()) return 0; const was = setting<{ after?: string }>('mailstream_bounces', {}); let after = was.after ?? '', n = 0, got = 0, total = 0, pages = 0, paged = false
  for (;;) { const b = await get(`/api/suppressions?${new URLSearchParams({ q: '', reason: 'hard_bounce', after, limit: '1000' })}`, l), items: any[] = b?.items ?? []; total = Number(b?.total ?? items.length); got += items.length; pages++
    tx(() => { for (const x of items) if (x.reason === 'hard_bounce' && x.email_key) n += Number(run("UPDATE leads SET email_status='Bounced', email_score=3 WHERE lower(email)=? AND email IS NOT NULL AND deleted_at IS NULL AND COALESCE(email_status,'')<>'Bounced'", String(x.email_key).toLowerCase())) })
    if (!b?.next || !items.length || pages >= 200) break; paged = true; after = String(b.next) }
  saveSetting('mailstream_bounces', { after: paged ? after : '', at: now(), got, total, partial: !paged && total > got, marked: n }); return n
}
/** Puts addresses on Mailstream's do-not-contact list, when somebody asked this app to stop writing. */
export async function neverMail(emails: string[]) { const l = link(); if (l && l.until > now()) await post('/api/suppressions', { emails }, l) }
export const mailSite = () => site()
export const mailLink = () => { const l = link(); return l && l.until > now() ? l : null }
export const askMail = (path: string) => { const l = mailLink(); if (!l) throw signIn(); return get(path, l) }
export function mailstreamRoutes(route: Route) {
  if (!config.test) { setInterval(() => { void pullBounces().catch(() => null) }, 3 * 3600_000).unref(); setInterval(() => { void pollOmira().catch(() => null) }, 60_000).unref() }
  route('GET', '/api/mailstream', { needs: ['sheets', 2] }, () => { const l = link(), j = going(); return { on: !!l && l.until > now(), before: !!l, email: l?.email ?? null, workspace: l?.workspace.name ?? null, site: new URL(site()).host, until: l?.until ?? null, going: j ? { message: j.message, waiting: j.state === 'waiting' && j.attempts > 0 } : null, runs: all('SELECT r.*, u.name person FROM mail_runs r LEFT JOIN users u ON u.id=r.by_id ORDER BY r.started_at DESC LIMIT 30'), sheets: all("SELECT s.id, s.name, COUNT(l.id) n, SUM(CASE WHEN l.id IS NOT NULL AND (COALESCE(l.email,'')='' OR COALESCE(l.email_status,'') IN ('Mailbox does not exist','Bounced')) THEN 1 ELSE 0 END) no_email, m.state, m.how, m.list_name, m.businesses, m.created, m.already, m.left_out, m.at FROM sheets s LEFT JOIN main.leads l ON l.sheet_id=s.id AND l.deleted_at IS NULL LEFT JOIN mail_sheets m ON m.sheet_id=s.id WHERE s.deleted_at IS NULL GROUP BY s.id ORDER BY s.name") } })
  route('PUT', '/api/mailstream', { needs: ['connections', 4], limit: 10, about: 'Connected Mailstream', kind: 'admin', body: z.object({ email: z.email('Enter the email you use for Mailstream.').max(200), password: z.string().min(1, 'Enter your Mailstream password.').max(300), code: z.string().trim().max(40).default('') }) }, async (_a, q) => { await connect(q.body.email.trim().toLowerCase(), q.body.password, q.body.code) })
  route('DELETE', '/api/mailstream', { needs: ['connections', 4], about: 'Disconnected Mailstream', kind: 'admin' }, async () => { const l = link(); saveSetting('mailstream', null); if (l) await post('/api/logout', {}, l).catch(() => null) })
  route('POST', '/api/mailstream/sync', { needs: ['sheets', 4], about: 'Synced the data sheets to Mailstream', body: z.object({ sheets: z.array(z.string().max(60)).min(1).max(2000).optional() }).default({}) }, (a, q) => { const only = q.body?.sheets, l = link(); if (!l || l.until <= now()) throw signIn(); const j = going(); if (j && only) throw new AppError(409, 'busy', 'A sync is running. Try again when it is done.'); if (j) { run("UPDATE jobs SET run_after=? WHERE id=? AND state='waiting'", now(), j.id); return { run: json<any>(j.payload, {}).run, already: true } } const id = uuid(); insert('mail_runs', { id, by_id: a.userId, started_at: now(), state: 'going' }); enqueue('mailstream', 'all', { run: id, ...(only ? { sheets: only } : {}) }); return { run: id } })
}
