// RingCentral. Callers dial in the RingCentral app. Each recorded call then comes in by itself: the app reads the
// company call log every few minutes (and right after a call, when RingCentral tells us one ended), files the call
// against the lead and the caller, and hands the recording to the AI to write out, rate and coach.
// While storage is paused, recordings stay at RingCentral: they are played and downloaded from there, and the AI
// borrows the audio for a moment and throws it away.
import { part } from './auth.ts'
import { workspace } from './workspace-db.ts'
import { callProfile } from './workspace-calls.ts'
import { randomBytes } from 'node:crypto'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { AppError, config, log, same, seal, unseal, denied } from './config.ts'
import { all, now, one, saveSetting, setting, update } from './db.ts'
import { store } from './files.ts'
import type { Route } from './http.ts'
import { sendFile } from './http.ts'
import { enqueue } from './jobs.ts'
import { storagePaused } from './r2.ts'
import { callRow } from './sales.ts'
import { callFor } from './zoom.ts'

const HOME = (process.env.RINGCENTRAL_SERVER || 'https://platform.ringcentral.com').replace(/\/$/, '')
type Keys = { client: string; secret: string; jwt: string; hook: string; sub: string }
const keys = (): Keys | null => { const k = setting<any>('ringcentral', null); return k?.client ? { client: k.client, secret: k.secret ? unseal(k.secret) : '', jwt: k.jwt ? unseal(k.jwt) : '', hook: k.hook ? unseal(k.hook) : '', sub: k.sub ?? '' } : null }
export const rcReady = () => !!keys()?.jwt
// Which RingCentral extensions to bring recordings in from. An explicit list (chosen in Admin → Connections) wins; with none chosen, only extensions that belong to an active person here sync, so the other businesses on a shared RingCentral account are never imported until they are picked on purpose.
const syncExts = (): string[] | null => { const k = setting<any>('ringcentral', null); return Array.isArray(k?.exts) ? k.exts.map(String) : null }
let token = { v: '', until: 0, scope: '' }

/** RingCentral allows about 10 call-log and recording requests a minute for each user, so those are spaced out. */
const heavy: number[] = []
async function room() { for (;;) { const t = Date.now(); while (heavy.length && t - heavy[0]! > 60_000) heavy.shift(); if (heavy.length < 8) { heavy.push(t); return } await new Promise((r) => setTimeout(r, 60_000 - (t - heavy[0]!) + 250)) } }

async function bearer(): Promise<string> {
  if (token.v && token.until > Date.now() + 60_000) return token.v; const k = keys(); if (!k?.client || !k.secret || !k.jwt) throw new AppError(409, 'ringcentral', 'RingCentral is not connected yet.')
  const r = await fetch(`${HOME}/restapi/oauth/token`, { method: 'POST', headers: { authorization: 'Basic ' + Buffer.from(`${k.client}:${k.secret}`).toString('base64'), 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: k.jwt }), signal: AbortSignal.timeout(20_000) }), j: any = await r.json().catch(() => ({}))
  if (!r.ok || !j.access_token) throw new AppError(422, 'ringcentral', `RingCentral did not accept those details${j.error_description ? ` (${String(j.error_description).slice(0, 160)})` : ''}. Check the client ID, client secret and JWT.`)
  token = { v: j.access_token, until: Date.now() + (j.expires_in ?? 3600) * 1000, scope: String(j.scope ?? '') }; return token.v
}
async function call(url: string, o: { method?: string; body?: unknown; heavy?: boolean; raw?: boolean } = {}, tries = 0): Promise<any> {
  if (o.heavy) await room(); const r = await fetch(url, { method: o.method ?? 'GET', headers: { authorization: `Bearer ${await bearer()}`, accept: o.raw ? '*/*' : 'application/json', ...(o.body ? { 'content-type': 'application/json' } : {}) }, ...(o.body ? { body: JSON.stringify(o.body) } : {}), signal: AbortSignal.timeout(o.raw ? 300_000 : 30_000) })
  if (r.status === 429 && tries < 2) { const wait = Math.min(120, Number(r.headers.get('retry-after')) || 61); await new Promise((x) => setTimeout(x, wait * 1000)); return call(url, o, tries + 1) }
  if (r.status === 401 && tries < 1) { token = { v: '', until: 0, scope: '' }; return call(url, o, tries + 1) }
  if (o.raw) { if (!r.ok) throw new AppError(502, 'ringcentral', r.status === 404 ? 'RingCentral no longer has this recording.' : `RingCentral would not give the recording (${r.status}).`); return { data: Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type') || 'audio/mpeg' } }
  const j: any = r.status === 204 ? {} : await r.json().catch(() => ({})); if (!r.ok) throw new AppError(r.status === 429 ? 429 : r.status >= 500 ? 502 : 422, 'ringcentral', `RingCentral answered: ${String(j.message ?? j.error_description ?? r.status).slice(0, 200)}`); return j
}
const api = (path: string, o: { method?: string; body?: unknown; heavy?: boolean } = {}) => call(HOME + path, o)

// ---------- texts ----------
/** The number texts come from, or null when RingCentral does not allow this app to send them. Asked at most once an hour. */
let texting: { at: number; from: string | null } | null = null
export async function textFrom(): Promise<string | null> {
  if (!rcReady()) return null; if (texting && Date.now() - texting.at < 36e5) return texting.from; let from: string | null = null
  try { await bearer(); if (/\bSMS\b/i.test(token.scope)) { const r = await api('/restapi/v1.0/account/~/extension/~/phone-number?perPage=100'); from = (r.records ?? []).find((x: any) => (x.features ?? []).includes('SmsSender'))?.phoneNumber ?? null } } catch { from = null }
  texting = { at: Date.now(), from }; return from
}
export async function sendText(to: string, text: string): Promise<string> {
  const from = await textFrom(); if (!from) throw new AppError(409, 'no_text', 'RingCentral does not allow this app to send texts yet.'); const d = to.replace(/\D/g, ''), r = await api('/restapi/v1.0/account/~/extension/~/sms', { method: 'POST', body: { from: { phoneNumber: from }, to: [{ phoneNumber: `+${d.length === 10 ? '1' + d : d}` }], text } })
  if (/failed/i.test(String(r.messageStatus ?? ''))) throw new AppError(502, 'text', 'RingCentral could not deliver this text.'); return String(r.id ?? '')
}
/** Whether a text really arrived. U.S. phone companies silently drop texts from numbers that were never registered. */
export async function textState(id: string): Promise<string> { const r = await api(`/restapi/v1.0/account/~/extension/~/message-store/${encodeURIComponent(id)}`); return String(r.messageStatus ?? '') }

/** Recordings are only fetched from RingCentral itself, so the sign-in never goes anywhere else. */
const isTheirs = (u: string) => { try { const x = new URL(u); return (x.protocol === 'https:' && /(^|\.)ringcentral\.com$/.test(x.hostname)) || x.origin === new URL(HOME).origin } catch { return false } }
async function fetchRecording(url: string): Promise<{ data: Buffer; type: string }> { if (!isTheirs(url)) throw new AppError(422, 'ringcentral', 'That recording link is not from RingCentral.'); return call(url, { heavy: true, raw: true }) }

/** A few recent recordings are kept in memory, so skipping around in the player does not ask RingCentral again. */
const cache = new Map<string, { data: Buffer; type: string }>()
export async function recordingOf(c: any): Promise<{ data: Buffer; type: string }> {
  const have = cache.get(c.id); if (have) { cache.delete(c.id); cache.set(c.id, have); return have }
  const got = await fetchRecording(c.media_url); cache.set(c.id, got); let size = [...cache.values()].reduce((n, x) => n + x.data.length, 0); for (const k of cache.keys()) { if (size < 80e6 || cache.size <= 1) break; size -= cache.get(k)!.data.length; cache.delete(k) } return got
}
/** For the AI: the recording as a file for a moment. The caller removes it afterwards. */
export async function borrowRecording(c: any): Promise<string> { const r = await recordingOf(c), p = join(config.tmpDir, `rc-${c.id}-${Date.now()}.${/wav/.test(r.type) ? 'wav' : 'mp3'}`); writeFileSync(p, r.data); return p }
export const giveBack = (p: string) => rmSync(p, { force: true })

/** RingCentral users (extensions), matched to people here by email, or else by name. */
let people = { at: 0, map: new Map<string, string | null>() }
async function personOf(ext?: string | number | null): Promise<string | null> {
  if (!ext) return null; if (Date.now() - people.at > 6 * 36e5) { const map = new Map<string, string | null>(); try { let page = 1; do { const r = await api(`/restapi/v1.0/account/~/extension?perPage=1000&page=${page}`); for (const e of r.records ?? []) { const mail = String(e.contact?.email ?? '').toLowerCase(), name = [e.contact?.firstName, e.contact?.lastName].filter(Boolean).join(' ') || e.name || ''; map.set(String(e.id), (mail ? one('SELECT id FROM users WHERE LOWER(email)=? OR LOWER(zoom_email)=?', mail, mail)?.id : null) ?? (name ? one("SELECT id FROM users WHERE LOWER(name)=LOWER(?) AND status='active'", name)?.id : null) ?? null) } page = r.navigation?.nextPage ? page + 1 : 0 } while (page && page < 10); people = { at: Date.now(), map } } catch (e) { log('warn', 'ringcentral people', { error: String(e).slice(0, 200) }); people.at = Date.now() - 5 * 36e5 } }
  return people.map.get(String(ext)) ?? null
}

/** One call log record with a recording becomes one call here. The same recording never makes two calls. */
async function take(rec: any): Promise<boolean> {
  if (!rec.recording?.id || !rec.recording.contentUri) return false
  const ext = rec.extension?.id ?? rec.from?.extensionId ?? rec.to?.extensionId ?? rec.legs?.find((l:any)=>l.extension?.id)?.extension?.id
  const uid = await personOf(ext)
  const allow = syncExts(); if (allow ? !allow.includes(String(ext ?? '')) : !uid) return false // only chosen extensions (or, until any are chosen, only our own people's) sync
  const profile = callProfile('rc:' + rec.recording.id, /^in/i.test(rec.direction) ? undefined : rec.to?.phoneNumber, rec.startTime, uid)
  return workspace.run(profile, () => takeRecording(rec,uid))
}
async function takeRecording(rec: any, uid:string|null): Promise<boolean> {
  const r = rec.recording; if (!r?.id || !r.contentUri) return false; const key = `rc:${r.id}`, have = one('SELECT * FROM calls WHERE provider_id=?', key); if (have && (have.file_id || have.media_url)) return false

  const c = callFor({ callId: key, from: rec.from?.phoneNumber, to: rec.to?.phoneNumber, direction: rec.direction, seconds: rec.duration, at: rec.startTime, provider: 'ringcentral', uid }); update('calls', c.id, { provider: 'ringcentral', media_url: r.contentUri, provider_log: JSON.stringify({ id: rec.id, session: rec.telephonySessionId ?? rec.sessionId, result: rec.result, recording: r.type }), ...(rec.duration && !c.seconds ? { seconds: rec.duration } : {}), ...(uid && !c.user_id ? { user_id: uid } : {}), updated_at: now() })
  // With storage on, a copy is kept here too, because RingCentral deletes old recordings after a while.
  if (!storagePaused()) { try { const got = await fetchRecording(r.contentUri), s = store({ name: `ringcentral-call.${/wav/.test(got.type) ? 'wav' : 'mp3'}`, data: got.data }, { resource: 'calls', recordId: c.id }); update('calls', c.id, { file_id: s.id }) } catch (e) { log('warn', 'ringcentral copy', { error: String(e).slice(0, 200) }) } }
  if (!c.segments) { update('calls', c.id, { ai_state: 'waiting', updated_at: now() }); enqueue('call', c.id) } return true
}

/** Reads the company call log for recorded calls from the last hours. */
export async function rcSync(hours = 6) {
  if (!rcReady()) return { calls: 0 }; const from = new Date(Date.now() - hours * 36e5).toISOString(), notes: string[] = []; let n = 0, page = 1
  try { do { const r = await api(`/restapi/v1.0/account/~/call-log?view=Detailed&type=Voice&recordingType=All&dateFrom=${encodeURIComponent(from)}&perPage=250&page=${page}`, { heavy: true }); for (const rec of r.records ?? []) { try { if (await take(rec)) n++ } catch (e) { notes.push((e as Error).message) } } page = r.navigation?.nextPage ? page + 1 : 0 } while (page && page < 20) } catch (e) { notes.push((e as Error).message) }
  await keepHook().catch((e) => notes.push(`Instant updates: ${(e as Error).message}`))
  saveSetting('rc_sync', { at: now(), calls: n, notes: [...new Set(notes)].slice(0, 5) }); if (notes.length) log('warn', 'ringcentral check had problems', { notes: notes.slice(0, 5) }); return { calls: n, notes }
}
let soon: NodeJS.Timeout[] = []
/** A recording is ready a little after the call ends, so RingCentral is asked a few times. */
function lookSoon() { for (const t of soon) clearTimeout(t); soon = [60, 150, 300, 600].map((s) => setTimeout(() => void rcSync(1).catch(() => undefined), s * 1000)); for (const t of soon) t.unref() }

/** Instant updates: RingCentral tells the app when a call ends. Needs a public address and the Call Control permission. Without them the regular check still brings every call in. */
const HOOK = () => (config.publicUrl ? `${config.publicUrl}/hooks/ringcentral` : null)
async function makeHook() {
  const k = keys(), url = HOOK(); if (!k || !url) return; const hook = randomBytes(24).toString('hex'); saveSetting('ringcentral', { ...setting<any>('ringcentral', {}), hook: seal(hook) })
  try { const s = await api('/restapi/v1.0/subscription', { method: 'POST', body: { eventFilters: ['/restapi/v1.0/account/~/telephony/sessions'], deliveryMode: { transportType: 'WebHook', address: url, verificationToken: hook }, expiresIn: 630720000 } }); saveSetting('ringcentral', { ...setting<any>('ringcentral', {}), sub: s.id, subNote: null }) }
  catch (e) { saveSetting('ringcentral', { ...setting<any>('ringcentral', {}), sub: '', subNote: (e as Error).message }); throw e }
}
let checked = 0
async function keepHook() { const k = keys(); if (!k || !HOOK() || Date.now() - checked < 6 * 36e5) return; checked = Date.now(); if (!k.sub) return makeHook(); const s = await api(`/restapi/v1.0/subscription/${k.sub}`).catch(() => null); if (!s || s.status !== 'Active') { if (s) await api(`/restapi/v1.0/subscription/${k.sub}`, { method: 'DELETE' }).catch(() => undefined); await makeHook() } }

/** Every extension on the RingCentral account, each marked with whether it belongs to a person here, so an admin can choose which ones to bring recordings in from. */
export async function listExtensions() { const out: { id: string; name: string; email: string; ext: string; type: string; status: string; matched: boolean }[] = []; let page = 1
  do { const r = await api(`/restapi/v1.0/account/~/extension?perPage=1000&page=${page}`); for (const e of r.records ?? []) { const mail = String(e.contact?.email ?? '').toLowerCase(), name = [e.contact?.firstName, e.contact?.lastName].filter(Boolean).join(' ') || e.name || ''; const matched = !!(mail ? one('SELECT id FROM users WHERE LOWER(email)=? OR LOWER(zoom_email)=?', mail, mail) : name ? one("SELECT id FROM users WHERE LOWER(name)=LOWER(?) AND status='active'", name) : null); out.push({ id: String(e.id), name: name || `Extension ${e.extensionNumber ?? e.id}`, email: e.contact?.email ?? '', ext: String(e.extensionNumber ?? ''), type: String(e.type ?? ''), status: String(e.status ?? ''), matched }) } page = r.navigation?.nextPage ? page + 1 : 0 } while (page && page < 10)
  return out.sort((a, b) => Number(b.matched) - Number(a.matched) || a.name.localeCompare(b.name)) }

export const rcState = () => { const k = setting<any>('ringcentral', null); return { connected: !!k?.jwt, client: k?.client ?? '', server: HOME, last: setting('rc_sync', null), instant: !!k?.sub, instantNote: k?.subNote ?? null, webhook: HOOK(), lastEvent: setting('rc_event', null), paused: storagePaused(), exts: Array.isArray(k?.exts) ? (k.exts as string[]) : null, unmatched: all("SELECT COUNT(*) n FROM calls WHERE provider='ringcentral' AND user_id IS NULL AND deleted_at IS NULL")[0]?.n ?? 0 } }

export function ringcentralRoutes(route: Route) {
  route('GET', '/api/ringcentral', { needs: ['connections', 2] }, () => rcState())
  route('PUT', '/api/ringcentral', { needs: ['connections', 4], about: 'Changed the RingCentral connection', kind: 'admin', body: z.object({ client: z.string().trim().min(5).max(200), secret: z.string().trim().max(300).optional(), jwt: z.string().trim().max(4000).optional() }) }, async (_a, q) => {
    const b = q.body, old = setting<any>('ringcentral', null), k = { ...(old ?? {}), client: b.client, secret: b.secret ? seal(b.secret) : old?.secret, jwt: b.jwt ? seal(b.jwt) : old?.jwt }; if (!k.secret || !k.jwt) throw new AppError(422, 'ringcentral', 'Fill in the client secret and the JWT.')
    token = { v: '', until: 0, scope: '' }; texting = null; saveSetting('ringcentral', k); try { await bearer(); await api('/restapi/v1.0/account/~/call-log?perPage=1&recordingType=All', { heavy: true }) } catch (e) { saveSetting('ringcentral', old); token = { v: '', until: 0, scope: '' }; throw e }
    people.at = 0; checked = 0; if (HOOK() && !k.sub) await makeHook().catch(() => undefined); void rcSync(24).catch(() => undefined); return rcState()
  })
  route('DELETE', '/api/ringcentral', { needs: ['connections', 4], about: 'Disconnected RingCentral', kind: 'admin' }, async () => { const k = keys(); if (k?.sub) await api(`/restapi/v1.0/subscription/${k.sub}`, { method: 'DELETE' }).catch(() => undefined); saveSetting('ringcentral', null); token = { v: '', until: 0, scope: '' }; texting = null })
  // The list of extensions on the account, so an admin can tick which ones sync. Not stored until saved.
  route('GET', '/api/ringcentral/extensions', { needs: ['connections', 4], kind: 'admin' }, async () => { if (!rcReady()) throw new AppError(409, 'ringcentral', 'Connect RingCentral first.'); people.at = 0; return { extensions: await listExtensions(), chosen: syncExts() } })
  // Choose which extensions sync. An empty list means none sync; leaving it unset (null) means only our own people's extensions do.
  route('PUT', '/api/ringcentral/extensions', { needs: ['connections', 4], about: 'Chose which RingCentral extensions sync', kind: 'admin', body: z.object({ ids: z.array(z.string().trim().max(40)).max(500) }) }, (_a, q) => { const k = setting<any>('ringcentral', null); if (!k?.jwt) throw new AppError(409, 'ringcentral', 'Connect RingCentral first.'); saveSetting('ringcentral', { ...k, exts: [...new Set(q.body.ids.map(String))] }); return rcState() })
  route('POST', '/api/ringcentral/sync', { needs: ['connections', 3], limit: 6, about: 'Checked RingCentral for new recordings', kind: 'admin', body: z.object({ days: z.number().int().min(1).max(30).optional() }).optional() }, async (_a, q) => { if (!rcReady()) throw new AppError(409, 'ringcentral', 'Connect RingCentral first.'); people.at = 0; return rcSync(24 * (q.body?.days ?? 7)) })
  // Play or download a recording that is kept at RingCentral. The same people who may open the call may hear it.
  route('GET', '/api/calls/:id/recording', { needs: ['calls', 1], kind: 'download' }, async (a, q) => {
    const c = callRow(a, q.params.id!); if (part(a, 'calls.recordings') === 1) throw denied('Your account cannot open call recordings. Ask an admin.'); if (c.provider !== 'ringcentral' || !c.media_url) throw new AppError(404, 'not_found', 'This call has no RingCentral recording.'); const r = await recordingOf(c), size = r.data.length, m = /^bytes=(\d*)-(\d*)$/.exec(String(q.req.headers.range ?? '')), ext = /wav/.test(r.type) ? 'wav' : 'mp3', name = `${String(c.title ?? 'call').slice(0, 60)} ${String(c.started_at ?? '').slice(0, 10)}.${ext}`, dl = q.query.download ? { download: name } : {}
    if (m && (m[1] || m[2])) { const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1; if (start >= size || start > end) return sendFile(q.reply, new Uint8Array(), r.type, { status: 416, headers: { 'content-range': `bytes */${size}` } }); return sendFile(q.reply, r.data.subarray(start, end + 1), r.type, { status: 206, headers: { 'content-range': `bytes ${start}-${end}/${size}`, 'accept-ranges': 'bytes' }, ...dl }) }
    return sendFile(q.reply, r.data, r.type, { headers: { 'accept-ranges': 'bytes' }, ...dl })
  })
  // RingCentral calls this address itself: once with a Validation-Token when the subscription is made, then with every call event.
  route('POST', '/hooks/ringcentral', { open: true, limit: 600, quiet: true }, (_a, q) => {
    const v = q.req.headers['validation-token']; if (v) { q.reply.header('Validation-Token', String(v)).header('content-type', 'application/json'); return {} }
    const k = keys(); if (!k?.hook || !same(String(q.req.headers['verification-token'] ?? ''), k.hook)) throw new AppError(401, 'signature', 'That message was not from RingCentral.')
    const b: any = q.body ?? {}, parties: any[] = b.body?.parties ?? [], ended = parties.some((p) => p.status?.code === 'Disconnected'); saveSetting('rc_event', { at: now(), what: ended ? 'A call ended' : 'A call changed' }); if (ended) lookSoon(); return {}
  })
}
