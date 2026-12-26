// Zoom. Calls and meetings arrive by themselves: Zoom tells us when one ends, and a check every 15 minutes picks up anything missed.
import { conflict, providerEnd } from './zoom-recovery.ts'
import { createHmac } from 'node:crypto'
import { workspace } from './workspace-db.ts'
import { callProfile } from './workspace-calls.ts'
import { z } from 'zod'
import { AppError, config, log, same, seal, unseal } from './config.ts'
import { all, insert, json, now, one, run, saveSetting, setting, update } from './db.ts'
import { asActor, sha } from './auth.ts'
import { phoneNorm, save } from './crud.ts'
import { byKey } from '../shared/schema.ts'
import { readVtt } from './engines.ts'
import { store } from './files.ts'
import type { Route } from './http.ts'
import { enqueue, handle } from './jobs.ts'
import { newCall } from './sales.ts'
import { nobodyAnswered } from './callnow.ts'

type Keys = { account: string; client: string; secret: string; hook: string }
const keys = (): Keys | null => { const k = setting<any>('zoom', null); return k ? { account: k.account, client: k.client, secret: k.secret ? unseal(k.secret) : '', hook: k.hook ? unseal(k.hook) : '' } : null }
let token: {v:string; until:number; scope?:string} = { v: '', until: 0 }
async function bearer(): Promise<string> { if (token.v && token.until > Date.now() + 60_000) return token.v; const k = keys(); if (!k?.account || !k.client || !k.secret) throw new AppError(409, 'zoom', 'Zoom is not connected yet.'); const r = await fetch(`${config.zoomAuth}?grant_type=account_credentials&account_id=${encodeURIComponent(k.account)}`, { method: 'POST', headers: { authorization: 'Basic ' + Buffer.from(`${k.client}:${k.secret}`).toString('base64') }, signal: AbortSignal.timeout(20_000) }), j: any = await r.json().catch(() => ({})); if (!r.ok || !j.access_token) throw new AppError(422, 'zoom', `Zoom did not accept those details${j.reason ? ` (${j.reason})` : ''}. Check the three values.`); token = { v: j.access_token, scope: j.scope, until: Date.now() + (j.expires_in ?? 3600) * 1000 }; return token.v }
async function api(path: string): Promise<any> { const r = await fetch(config.zoomApi + path, { headers: { authorization: `Bearer ${await bearer()}` }, signal: AbortSignal.timeout(30_000) }); const j: any = await r.json().catch(() => ({})); if (!r.ok) throw new AppError(r.status === 429 ? 429 : r.status >= 500 ? 502 : 422, 'zoom', `Zoom answered: ${String(j.message ?? r.status).slice(0, 200)}`); return j }
/** Recordings are only fetched from Zoom itself. */
async function download(url: string, tok?: string): Promise<Buffer> { const u = new URL(url), home = new URL(config.zoomApi); if (!(u.protocol === 'https:' && /(^|\.)(zoom\.us|zoom\.com|zoomgov\.com)$/.test(u.hostname)) && u.host !== home.host) throw new AppError(422, 'zoom', 'That recording link is not from Zoom.'); const r = await fetch(u, { headers: { authorization: `Bearer ${tok || (await bearer())}` }, signal: AbortSignal.timeout(300_000) }); if (!r.ok) throw new AppError(r.status === 404 ? 502 : 502, 'zoom', 'The recording is not ready at Zoom yet.'); return Buffer.from(await r.arrayBuffer()) }

const person = (email?: string, zoomId?: string) => (email ? one('SELECT id FROM users WHERE LOWER(zoom_email)=LOWER(?) OR LOWER(email)=LOWER(?)', email, email)?.id : null) ?? (zoomId ? one('SELECT id FROM users WHERE zoom_email=?', zoomId)?.id : null) ?? null
/** Finds the call this belongs to, or makes one. The same Zoom call never makes two records. */
export function callFor(o: { callId: string; from?: string; to?: string; direction?: string; seconds?: number; at?: string; email?: string; zoomId?: string; provider?: string; uid?: string | null }) {
  const have = one('SELECT * FROM calls WHERE provider_id=?', o.callId); const out = !/^in/i.test(o.direction ?? 'outbound'), theirs = phoneNorm(out ? o.to : o.from), uid = o.uid !== undefined ? o.uid : person(o.email, o.zoomId), at = o.at ?? now(), via = o.provider ?? 'zoom'
  if (have) {
    if (via==='zoom' && (have.provider==='ringcentral' || (uid && have.user_id && uid!==have.user_id) ||
        (theirs && have.number && phoneNorm(have.number)!==theirs))) conflict('provider metadata mismatch')
    return have
  }
  // Compare the dialed number, even if somebody has since edited the lead.
  // An unresolved cancellation is a candidate regardless of delivery delay.
  const matches = out && theirs ? all(`SELECT c.*, l.phone AS lead_phone FROM calls c LEFT JOIN leads l ON l.id=c.lead_id
    WHERE c.provider_id IS NULL AND c.deleted_at IS NULL AND c.provider IN ('manual',?)
      AND c.direction='Outbound' AND (? IS NULL OR c.user_id=? OR c.user_id IS NULL)
      AND (ABS(JULIANDAY(c.started_at)-JULIANDAY(?))*1440<10 OR c.zoom_recovery IS NOT NULL OR c.end_source='person')
    ORDER BY ABS(JULIANDAY(c.started_at)-JULIANDAY(?))`,via,uid,uid,at,at)
    .filter(c=>phoneNorm(c.number || c.lead_phone)===theirs) : []
  if (via==='zoom' && matches.length>1) conflict('multiple possible calls for recording or webhook')
  const near=matches[0]
  if (near) {
    update('calls',near.id,{provider_id:o.callId,provider:via,...(uid && !near.user_id ? {user_id:uid} : {}),
      ...(o.seconds && near.end_source!=='person' ? {seconds:o.seconds} : {})})
    return one('SELECT * FROM calls WHERE id=?',near.id)
  }
  const lead = theirs ? one('SELECT id, business_name, phone, owner_id FROM leads WHERE phone_norm=? AND deleted_at IS NULL ORDER BY last_called_at DESC LIMIT 1', theirs) : null; return newCall({ lead_id: lead?.id ?? null, title: lead?.business_name ?? (out ? o.to : o.from) ?? 'Phone call', number: lead?.phone ?? (out ? o.to : o.from), user_id: uid, direction: out ? 'Outbound' : 'Inbound', started_at: new Date(at).toISOString(), ...(via === 'ringcentral' ? { ended_at: new Date(Date.parse(at) + (o.seconds ?? 0) * 1000).toISOString() } : {}), seconds: o.seconds ?? null, provider: via, provider_id: o.callId })
}
const num = (v: any) => String(v?.phone_number ?? v?.number ?? v ?? '')
async function phoneRecording(r: any, tok?: string) {
  const profile = callProfile(String(r.call_id ?? r.call_log_id ?? r.id), /^in/i.test(r.direction) ? undefined : r.callee_number, r.date_time, person(r.owner?.email ?? r.user_email,r.owner?.id ?? r.user_id))
  return workspace.run(profile,()=>savePhoneRecording(r,tok))
}
function markEnded(c:any, seconds?:number, end?:string) {
  providerEnd(c,seconds,end)
}
async function savePhoneRecording(r: any, tok?: string) {
  const callId = r.call_id ?? r.call_log_id ?? r.id
  if (!callId) throw new AppError(422,'zoom','A recording is missing its Zoom call ID.')
  const c = callFor({ callId:String(callId), from:r.caller_number, to:r.callee_number, direction:r.direction,
    seconds:r.duration, at:r.date_time, email:r.owner?.email ?? r.user_email, zoomId:r.owner?.id ?? r.user_id })
  if (c.deleted_at) return false
  markEnded(c,r.duration)
  if (c.file_id) return false
  const data = await download(r.download_url,tok)
  // A webhook and a scheduled check can both download the same recording.
  if (!one('SELECT id FROM calls WHERE id=? AND deleted_at IS NULL AND file_id IS NULL',c.id)) return false
  const file = store({name:'zoom-call.mp3',data},{resource:'calls',recordId:c.id})
  update('calls',c.id,{file_id:file.id,ai_state:'waiting',updated_at:now()})
  enqueue('call',c.id)
  return true
}
async function meeting(m: any, tok?: string) {
  return workspace.run(callProfile('meeting:'+m.uuid,undefined,undefined,null,String(m.id)),()=>saveMeeting(m,tok))
}
/** Saved the way a person would, so the commission is counted and the next step is asked for. */
function heldOnZoom(m: any, uid: string | null) {
  const u = [uid, m.closer_id].map((id) => id && one("SELECT * FROM users WHERE id=? AND status='active'", id)).find(Boolean) ?? one("SELECT * FROM users WHERE role='owner' ORDER BY created_at LIMIT 1"); if (!u) return
  const a = asActor(u); save({ ...a, grants: { ...a.grants, meetings: 4 } }, byKey.meetings!, { status: 'Held' }, m.id)
}
async function saveMeeting(m: any, tok?: string) {
  const files: any[] = (m.recording_files ?? []).filter((f: any) => f.status !== 'processing'), audio = files.find((f) => f.file_type === 'M4A') ?? files.find((f) => f.file_type === 'MP4'), vtt = files.find((f) => f.file_type === 'TRANSCRIPT'); if (!audio && !vtt) return; const key = `meeting:${m.uuid}`, uid = person(m.host_email, m.host_id); let c = one('SELECT * FROM calls WHERE provider_id=?', key)
  if (!c) { const at = new Date(m.start_time).toISOString(), booked = one("SELECT * FROM meetings WHERE deleted_at IS NULL AND (link LIKE ? OR (ABS(JULIANDAY(starts_at)-JULIANDAY(?))*1440<45 AND mode='Zoom' AND (closer_id=? OR setter_id=?))) ORDER BY ABS(JULIANDAY(starts_at)-JULIANDAY(?)) LIMIT 1", `%/j/${m.id}%`, at, uid, uid, at); c = newCall({ title: booked?.title ?? m.topic ?? 'Zoom meeting', lead_id: booked?.lead_id ?? null, meeting_id: booked?.id ?? null, user_id: uid, direction: 'Meeting', started_at: at, seconds: (m.duration ?? 0) * 60 || null, provider: 'zoom', provider_id: key }); if (booked && ['Scheduled', 'Confirmed'].includes(booked.status)) heldOnZoom(booked, uid) }
  let fresh = false; if (audio && !c.file_id) { const s = store({ name: audio.file_type === 'MP4' ? 'zoom-meeting.mp4' : 'zoom-meeting.m4a', data: await download(audio.download_url, tok) }, { resource: 'calls', recordId: c.id }); update('calls', c.id, { file_id: s.id }); fresh = true } if (vtt && !c.segments) { const segs = readVtt((await download(vtt.download_url, tok)).toString('utf8')); if (segs.length) { update('calls', c.id, { segments: segs, transcript: null, transcript_source: 'zoom' }); fresh = true } } if (fresh) { update('calls', c.id, { ai_state: 'waiting', updated_at: now() }); enqueue('call', c.id) }
}
handle('zoom', async (j) => {
  const e = one('SELECT * FROM zoom_events WHERE key=?', j.ref); if (!e) return; const b = json<any>(e.body, {}), o = b.payload?.object ?? {}, tok = b.download_token
  if (/^phone\.recording_completed/.test(e.event)) for (const r of o.recordings ?? [o]) await phoneRecording(r, tok)
  else if (/^phone\.recording_transcript_completed/.test(e.event)) { for (const r of o.recordings ?? [o]) { const c = one('SELECT * FROM calls WHERE provider_id=?', String(r.call_id)); void c } }
  else if (/^phone\.(caller|callee)_ended/.test(e.event)) { workspace.run(callProfile(String(o.call_id),e.event.includes('caller') ? num(o.callee) : undefined, o.ringing_start_time ?? o.answer_start_time ?? o.call_end_time, person(undefined,o.caller?.user_id)),()=>{ const c = callFor({ callId: String(o.call_id), from: num(o.caller), to: num(o.callee), direction: e.event.includes('caller') ? 'outbound' : 'inbound', at: o.ringing_start_time ?? o.answer_start_time ?? o.call_end_time, seconds: o.answer_start_time && o.call_end_time ? Math.round((Date.parse(o.call_end_time) - Date.parse(o.answer_start_time)) / 1000) : 0, zoomId: (e.event.includes('caller') ? o.caller : o.callee)?.user_id }); markEnded(c,o.answer_start_time && o.call_end_time ? Math.max(0,Math.round((Date.parse(o.call_end_time)-Date.parse(o.answer_start_time))/1000)) : 0,o.call_end_time); if (e.event.includes('caller') && !o.answer_start_time) nobodyAnswered(c) }) }
  else if (/^recording\.(completed|transcript_completed)/.test(e.event)) await meeting(o, tok)
  run("UPDATE zoom_events SET state='done' WHERE key=?", j.ref)
}, (j, m) => { run("UPDATE zoom_events SET state='failed', note=? WHERE key=?", m, j.ref) })
/** Asks Zoom for anything the messages missed. */
export async function sync(days = 2) {
  if (!keys()?.client) return { phone: 0, meetings: 0 }; const day = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10), out = { phone: 0, meetings: 0 }, notes: string[] = []
  try { let next = ''; do { const r = await api(`/phone/recordings?from=${day(days)}&to=${day(0)}&page_size=100${next ? `&next_page_token=${encodeURIComponent(next)}` : ''}`); for (const x of r.recordings ?? []) {
    try { if (await phoneRecording(x)) out.phone++ }
    catch { if (!notes.includes('Phone: Some recordings could not be imported. The next check will retry.')) notes.push('Phone: Some recordings could not be imported. The next check will retry.') }
  } next = r.next_page_token ?? '' } while (next) } catch (e) { notes.push(`Phone: ${(e as Error).message}`) }
  // A phone-only connection has no permission to import Zoom Meetings.
  if (!token.scope || /(?:^|\s)(?:cloud_recording|recording):/.test(token.scope)) try { let next = ''; do { const r = await api(`/accounts/me/recordings?from=${day(days)}&to=${day(0)}&page_size=100${next ? `&next_page_token=${encodeURIComponent(next)}` : ''}`); for (const m of r.meetings ?? []) if (!one('SELECT 1 x FROM calls WHERE provider_id=? AND (file_id IS NOT NULL OR segments IS NOT NULL)', `meeting:${m.uuid}`)) { await meeting(m); out.meetings++ } next = r.next_page_token ?? '' } while (next) } catch (e) { notes.push(`Meetings: ${(e as Error).message}`) }
  saveSetting('zoom_sync', { at: now(), ...out, notes }); if (notes.length) log('warn', 'zoom check had problems', { notes }); return { ...out, notes }
}
/** Recordings can arrive on their own. */
export const zoomReady = () => !!keys()?.client
let soon: NodeJS.Timeout[] = []
/** A recording is ready a little after the call, so Zoom is asked a few times instead of waiting for the next regular check. */
export function lookSoon() { for (const t of soon) clearTimeout(t); soon = [40, 100, 200, 400, 800].map((s) => setTimeout(() => void sync(1).catch(() => undefined), s * 1000)); for (const t of soon) t.unref() }
const nums = new Map<string, { v: string; at: number }>()
/** The number this person's calls go out from. Asked once a day, in the background. */
export function numberOf(userId: string): { account: string; number: string } | null {
  const u = one('SELECT email, zoom_email FROM users WHERE id=?', userId); if (!u || !zoomReady()) return null; const who = u.zoom_email || u.email, have = nums.get(who)
  if (token.scope && !/(?:^|\s)phone:(?:read:user|read:admin|write:admin|read:phone_user)\b/.test(token.scope)) return null
  if (!have || Date.now() - have.at > 864e5) { nums.set(who, { v: have?.v ?? '', at: Date.now() }); void api(`/phone/users/${encodeURIComponent(who)}`).then((r) => nums.set(who, { v: String(r.phone_numbers?.[0]?.number ?? ''), at: Date.now() }), () => undefined) } return { account: who, number: nums.get(who)?.v ?? '' }
}
export const zoomState = () => { const k = setting<any>('zoom', null); return { connected: !!k?.client, account: k?.account ?? '', client: k?.client ?? '', hook: !!k?.hook, embed: setting('zoom_embed', false), last: setting('zoom_sync', null), webhook: config.publicUrl ? `${config.publicUrl}/hooks/zoom` : null, events: ['phone.recording_completed', 'phone.caller_ended', 'phone.callee_ended', 'recording.completed', 'recording.transcript_completed'], lastEvent: one('SELECT event, at, state, note FROM zoom_events ORDER BY at DESC LIMIT 1') ?? null } }
export function zoomRoutes(route: Route) {
  route('GET', '/api/zoom', { needs: ['connections', 2] }, () => zoomState())
  route('PUT', '/api/zoom', { needs: ['connections', 4], about: 'Changed the Zoom connection', kind: 'admin', body: z.object({ account: z.string().trim().max(200).optional(), client: z.string().trim().max(200).optional(), secret: z.string().trim().max(300).optional(), hook: z.string().trim().max(300).optional(), embed: z.boolean().optional() }) }, async (_a, q) => { const b = q.body, old = setting<any>('zoom', {}) ?? {}, k = { account: b.account ?? old.account, client: b.client ?? old.client, secret: b.secret ? seal(b.secret) : old.secret, hook: b.hook ? seal(b.hook) : old.hook }; if (b.embed !== undefined) saveSetting('zoom_embed', b.embed); token = { v: '', until: 0 }; if (b.account || b.client || b.secret) { saveSetting('zoom', k); try { await bearer() } catch (e) { saveSetting('zoom', old.client ? old : null); throw e } } else if (b.hook) saveSetting('zoom', k); return zoomState() })
  route('DELETE', '/api/zoom', { needs: ['connections', 4], about: 'Disconnected Zoom', kind: 'admin' }, () => { saveSetting('zoom', null); saveSetting('zoom_embed', false); token = { v: '', until: 0 } })
  route('POST', '/api/zoom/sync', { needs: ['connections', 3], limit: 6, about: 'Checked Zoom for new recordings', kind: 'admin' }, async () => { if (!keys()?.client) throw new AppError(409, 'zoom', 'Connect Zoom first.'); return sync(30) })
  // Zoom calls this address itself. Every message must carry Zoom's signature.
  route('POST', '/hooks/zoom', { open: true, limit: 600, quiet: true }, (_a, q) => {
    const k = keys(), raw = (q.req as any).rawBody as string, b: any = q.body ?? {}; if (!k?.hook || !raw) throw new AppError(404, 'not_found', 'Not set up.'); const ts = String(q.req.headers['x-zm-request-timestamp'] ?? ''), sig = String(q.req.headers['x-zm-signature'] ?? ''); if (!same(sig, 'v0=' + createHmac('sha256', k.hook).update(`v0:${ts}:${raw}`).digest('hex')) || Math.abs(Date.now() / 1000 - Number(ts)) > 300) throw new AppError(401, 'signature', 'That message was not signed by Zoom.')
    if (b.event === 'endpoint.url_validation') return { plainToken: b.payload.plainToken, encryptedToken: createHmac('sha256', k.hook).update(b.payload.plainToken).digest('hex') }
    const key = sha(raw).slice(0, 40); if (!one('SELECT 1 x FROM zoom_events WHERE key=?', key)) { insert('zoom_events', { key, event: String(b.event).slice(0, 80), body: raw, at: now(), state: 'waiting' }); enqueue('zoom', key) } return { ok: true }
  })
}
