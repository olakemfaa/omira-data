// Zoom. Calls and meetings arrive by themselves: Zoom tells us when one ends, and a check every 15 minutes picks up anything missed.
import { conflict, providerEnd, holdZoom } from './zoom-recovery.ts'
import { createHmac } from 'node:crypto'
import { inIcl, workspace } from './workspace-db.ts'
import { callProfile, zoomMatch } from './workspace-calls.ts'
import { z } from 'zod'
import { AppError, config, log, same, seal, unseal } from './config.ts'
import { all, insert, json, now, one, run, saveSetting, setting, update, tx } from './db.ts'
import { asActor, sha } from './auth.ts'
import { phoneNorm, save } from './crud.ts'
import { byKey } from '../shared/schema.ts'
import { readVtt } from './engines.ts'
import { store } from './files.ts'
import type { Route } from './http.ts'
import { enqueue, handle } from './jobs.ts'
import { newCall } from './sales.ts'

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
  const match=via==='zoom' ? zoomMatch(o.callId,theirs,o.at,uid,out) : undefined
  if(match && match.icl!==inIcl()) conflict('wrong workspace')
  if(have) {
    if(match && uid && !have.zoom_owner) update('calls',have.id,{zoom_owner:uid})
    return have
  }
  const near=via==='zoom' ? match : out && theirs ? all(`SELECT c.*, l.phone AS lead_phone FROM calls c LEFT JOIN main.leads l ON l.id=c.lead_id
    WHERE c.provider_id IS NULL AND c.deleted_at IS NULL AND c.provider IN ('manual',?)
      AND c.direction='Outbound' AND (? IS NULL OR c.user_id=? OR c.user_id IS NULL)
      AND ABS(JULIANDAY(c.started_at)-JULIANDAY(?))*1440<10
      AND c.zoom_recovery IS NULL ORDER BY ABS(JULIANDAY(c.started_at)-JULIANDAY(?))`,via,uid,uid,at,at)
    .find(c=>phoneNorm(c.number || c.lead_phone)===theirs) : undefined
  if (near) {
    update('calls',near.id,{provider_id:o.callId,provider:via,...(via==='zoom'?{zoom_owner:uid}:{}),...(uid && !near.user_id ? {user_id:uid} : {}),
      ...(o.seconds && near.end_source!=='person' ? {seconds:o.seconds} : {})})
    return one('SELECT * FROM calls WHERE id=?',near.id)
  }
  const lead = theirs ? one('SELECT id, business_name, phone, owner_id FROM leads WHERE phone_norm=? AND deleted_at IS NULL ORDER BY last_called_at DESC LIMIT 1', theirs) : null; return newCall({ lead_id: lead?.id ?? null, title: lead?.business_name ?? (out ? o.to : o.from) ?? 'Phone call', number: lead?.phone ?? (out ? o.to : o.from), user_id: uid, direction: out ? 'Outbound' : 'Inbound', started_at: new Date(at).toISOString(), ...(via === 'ringcentral' ? { ended_at: new Date(Date.parse(at) + (o.seconds ?? 0) * 1000).toISOString() } : {}), seconds: o.seconds ?? null, provider: via, provider_id: o.callId, ...(via==='zoom'?{zoom_owner:uid}:{}) })
}
const num = (v: any) => String(v?.phone_number ?? v?.number ?? v ?? '')
async function phoneRecording(r:any, source:'webhook'|'list', tok?:string) {
  const id=String(r.call_id || ''), recording=String(r.id || r.recording_id || '')
  const key='media:'+JSON.stringify([id,recording||sha(String(r.download_url||''))])
  const details={source,direction:r.direction,owner:person(r.owner?.email ?? r.user_email,r.owner?.id ?? r.user_id),recording,element:r.call_element_id,correlation:r.call_correlation_id,
    date:r.date_time,duration:r.duration,from:r.caller_number,to:r.callee_number}
  const saved=()=>one('SELECT * FROM main.zoom_media WHERE recording=?',recording)
  const held=()=>one('SELECT media FROM main.zoom_holds WHERE key=?',key)?.media
  const keep=async(reason:string)=>{
    holdZoom(key,id,reason,details)
    if(!held()) {
      const data=await download(r.download_url,tok)
      tx(()=>{
        if(held()) return
        const file=store({name:'zoom-review.mp3',data},{resource:'zoom_holds',recordId:key})
        run('UPDATE main.zoom_holds SET media=? WHERE key=?',file.id,key)
      })
    }
    return false
  }
  // A recording or log ID is not a call ID. List receipt time and media
  // duration cannot establish call start, end, answer or talk time.
  if(!id || !recording) return keep('missing recording or call identity')
  const at=source==='webhook'?r.date_time:undefined
  const out=!/^in/i.test(r.direction)
  const owner=person(r.owner?.email ?? r.user_email,r.owner?.id ?? r.user_id)
  if(saved()?.provider_id && saved().provider_id!==id) return keep('recording identity changed')
  if(!at && !one('SELECT id FROM main.calls WHERE provider_id=? UNION ALL SELECT id FROM main.icl_calls WHERE provider_id=?',id,id))
    return keep('awaiting independently verified call start')
  try {
    const profile=callProfile(id,out?r.callee_number:undefined,at,owner)
    return await workspace.run(profile,async()=>{
      const c=callFor({callId:id,from:r.caller_number,to:r.callee_number,direction:r.direction,at,uid:owner})
      if(c.deleted_at) return keep('historical call unavailable')
      if(r.call_correlation_id && !c.zoom_correlation) update('calls',c.id,{zoom_correlation:r.call_correlation_id})
      if(source==='webhook' && r.end_time && Date.parse(r.end_time)>=Date.parse(c.started_at))
        providerEnd(c,undefined,r.end_time)
      if(saved()) return false
      const data=held()?undefined:await download(r.download_url,tok)
      return tx(()=>{
        if(saved()) return false
        const target=one('SELECT * FROM calls WHERE id=? AND provider_id=? AND deleted_at IS NULL',c.id,id)
        if(!target) conflict('call changed while importing')
        const existing=held()
        const file=existing || store({name:'zoom-call.mp3',data:data!},{resource:'calls',recordId:c.id}).id
        if(existing) {
          update('files',existing,{resource:'calls',record_id:c.id})
          run("UPDATE main.zoom_holds SET reason='matched' WHERE key=?",key)
        }
        insert('zoom_media',{recording,provider_id:id,call_ref:c.id,file_id:file,source,evidence:details})
        // Keep every segment. Only the primary recording starts a scoring job.
        if(!target.file_id) {
          update('calls',c.id,{file_id:file,ai_state:'waiting',updated_at:now()})
          enqueue('call',c.id)
        }
        return true
      })
    })
  } catch(error) {
    if(!(error instanceof AppError) || error.code!=='zoom_conflict') throw error
    return keep('recording needs matching')
  }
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
  if (/^phone\.recording_completed/.test(e.event)) {
    let held=false
    for (const r of o.recordings ?? [o]) {
      await phoneRecording(r,'webhook',tok)
      if(!one('SELECT 1 FROM zoom_media WHERE recording=? AND provider_id=?',r.id||r.recording_id,r.call_id)) held=true
    }
    if(held) {
      run("UPDATE zoom_events SET state='failed',note='Recording retained for manual matching' WHERE key=?",j.ref)
      return
    }
  }
  else if (/^phone\.recording_transcript_completed/.test(e.event)) { for (const r of o.recordings ?? [o]) { const c = one('SELECT * FROM calls WHERE provider_id=?', String(r.call_id)); void c } }
  else if (/^phone\.(caller|callee)_ended$/.test(e.event)) {
    const out=e.event==='phone.caller_ended', id=String(o.call_id||''), at=o.ringing_start_time
    const uid=person(undefined,(out?o.caller:o.callee)?.user_id)
    const end=Date.parse(o.call_end_time), answer=Date.parse(o.answer_start_time)
    if(!Number.isFinite(end) || (at && end<Date.parse(at))) conflict('invalid terminal time')
    workspace.run(callProfile(id,out?num(o.callee):undefined,at,uid),()=>{
      const c=callFor({callId:id,from:num(o.caller),to:num(o.callee),direction:out?'outbound':'inbound',at,uid})
      if(o.call_correlation_id && !c.zoom_correlation) update('calls',c.id,{zoom_correlation:o.call_correlation_id})
      // Network connection and missing answer fields prove neither human contact nor a miss.
      const seconds=answer>=Date.parse(c.started_at) && answer<=end ? Math.round((end-answer)/1000) : undefined
      if(end<Date.parse(c.started_at)) conflict('end before start')
      providerEnd(c,seconds,o.call_end_time)
    })
  }
  else if (/^recording\.(completed|transcript_completed)/.test(e.event)) await meeting(o, tok)
  run("UPDATE zoom_events SET state='done' WHERE key=?", j.ref)
}, (j, m) => { run("UPDATE zoom_events SET state='failed', note=? WHERE key=?", m, j.ref) })
/** Asks Zoom for anything the messages missed. */
export async function sync(days = 2) {
  if (!keys()?.client) return { phone: 0, meetings: 0 }; const day = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10), out = { phone: 0, meetings: 0 }, notes: string[] = []
  try { let next = ''; do { const r = await api(`/phone/recordings?from=${day(days)}&to=${day(0)}&page_size=100${next ? `&next_page_token=${encodeURIComponent(next)}` : ''}`); for (const x of r.recordings ?? []) {
    try { if (await phoneRecording(x,'list')) out.phone++ }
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
export const zoomState = (owner=false) => { const k = setting<any>('zoom', null); return { connected: !!k?.client, account: k?.account ?? '', client: k?.client ?? '', hook: !!k?.hook, embed: setting('zoom_embed', false), last: setting('zoom_sync', null), webhook: config.publicUrl ? `${config.publicUrl}/hooks/zoom` : null, events: ['phone.recording_completed', 'phone.caller_ended', 'phone.callee_ended', 'recording.completed', 'recording.transcript_completed'], staleSignature:setting('zoom_stale_signature',null), rejections:setting('zoom_rejections',{}), held:owner?one("SELECT COUNT(*) n FROM main.zoom_holds WHERE reason<>'matched' AND key LIKE 'media:%'").n:undefined,
    pending:owner?all("SELECT reason,COUNT(*) n,MIN(at) oldest FROM main.zoom_holds WHERE reason<>'matched' GROUP BY reason"):undefined, lastEvent: one('SELECT event, at, state, note FROM zoom_events ORDER BY at DESC LIMIT 1') ?? null } }
// An owner must independently verify the recording ID in Zoom. No
// suggestions or playback of unassigned audio in either workspace.
function assignHeld(callId:string,recording:string,user:string) {
  const refuse=():never=>{throw new AppError(409,'matching','Cannot verify this recording. Check the recording ID, caller, number and workspace.')}
  const rows=all("SELECT * FROM main.zoom_holds WHERE key LIKE 'media:%' AND media IS NOT NULL AND reason='awaiting independently verified call start' AND json_extract(evidence,'$.recording')=?",recording)
  const h=rows[0], c=one("SELECT * FROM calls WHERE id=? AND deleted_at IS NULL AND ended_at IS NOT NULL AND provider='zoom' AND direction='Outbound' AND COALESCE(zoom_recovery,'') IN ('','resolved')",callId)
  if(rows.length!==1 || !c || !h.provider_id) return refuse()
  const info=json<any>(h.evidence,{})
  if(!/^outbound$/i.test(info.direction) || !phoneNorm(c.number) || phoneNorm(info.to)!==phoneNorm(c.number) ||
    (info.owner && c.user_id!==info.owner) || (c.provider_id && c.provider_id!==h.provider_id) ||
    one("SELECT 1 FROM main.zoom_holds WHERE key LIKE 'match:%' AND provider_id=?",h.provider_id) ||
    one("SELECT 1 FROM zoom_media WHERE recording=?",recording) ||
    one("SELECT 1 FROM main.calls WHERE provider_id=? AND id<>? UNION ALL SELECT 1 FROM main.icl_calls WHERE provider_id=? AND id<>?",h.provider_id,c.id,h.provider_id,c.id)) return refuse()
  const other=inIcl()?'calls':'icl_calls'
  if(all(`SELECT number FROM main.${other} WHERE direction='Outbound' AND provider='zoom' AND provider_id IS NULL`).some(x=>phoneNorm(x.number)===phoneNorm(c.number))) return refuse()
  if(!run("UPDATE files SET resource='calls',record_id=? WHERE id=? AND record_id=? AND resource='zoom_holds' AND deleted_at IS NULL",c.id,h.media,h.key)) return refuse()
  insert('zoom_media',{recording,provider_id:h.provider_id,call_ref:c.id,file_id:h.media,source:'review',evidence:{...info,by:user,when:now(),workspace:inIcl()?'icl':'omira'}})
  run("UPDATE main.zoom_holds SET reason='matched' WHERE key=?",h.key)
  update('calls',c.id,{provider_id:h.provider_id,...(!c.file_id?{file_id:h.media,ai_state:'waiting'}:{})})
  if(!c.file_id) enqueue('call',c.id)
  return {ok:true}
}
export function zoomRoutes(route: Route) {
  route('POST','/api/zoom/match/:id',{owner:true,needs:['connections',4],about:'Verified a held Zoom recording',body:z.object({recording:z.string().trim().min(1).max(200),verified:z.literal(true)})},
    (a,q)=>tx(()=>assignHeld(q.params.id!,q.body.recording,a.userId)))
  route('GET', '/api/zoom', { needs: ['connections', 2] }, a => zoomState(a.role==='owner'))
  route('PUT', '/api/zoom', { needs: ['connections', 4], about: 'Changed the Zoom connection', kind: 'admin', body: z.object({ account: z.string().trim().max(200).optional(), client: z.string().trim().max(200).optional(), secret: z.string().trim().max(300).optional(), hook: z.string().trim().max(300).optional(), embed: z.boolean().optional() }) }, async (a, q) => { const b = q.body, old = setting<any>('zoom', {}) ?? {}, k = { account: b.account ?? old.account, client: b.client ?? old.client, secret: b.secret ? seal(b.secret) : old.secret, hook: b.hook ? seal(b.hook) : old.hook }; if (b.embed !== undefined) saveSetting('zoom_embed', b.embed); token = { v: '', until: 0 }; if (b.account || b.client || b.secret) { saveSetting('zoom', k); try { await bearer() } catch (e) { saveSetting('zoom', old.client ? old : null); throw e } } else if (b.hook) saveSetting('zoom', k); return zoomState(a.role==='owner') })
  route('DELETE', '/api/zoom', { needs: ['connections', 4], about: 'Disconnected Zoom', kind: 'admin' }, () => { saveSetting('zoom', null); saveSetting('zoom_embed', false); token = { v: '', until: 0 } })
  route('POST', '/api/zoom/sync', { needs: ['connections', 3], limit: 6, about: 'Checked Zoom for new recordings', kind: 'admin' }, async () => { if (!keys()?.client) throw new AppError(409, 'zoom', 'Connect Zoom first.'); return sync(30) })
  // Zoom calls this address itself. Every message must carry Zoom's signature.
  route('POST', '/hooks/zoom', { open: true, limit: 600, quiet: true }, (_a, q) => {
    const k = keys(), raw = (q.req as any).rawBody as string, b: any = q.body ?? {}; if (!k?.hook || !raw) throw new AppError(404, 'not_found', 'Not set up.'); const ts = String(q.req.headers['x-zm-request-timestamp'] ?? ''), sig = String(q.req.headers['x-zm-signature'] ?? ''); if (!same(sig, 'v0=' + createHmac('sha256', k.hook).update(`v0:${ts}:${raw}`).digest('hex'))) throw new AppError(401, 'signature', 'That message was not signed by Zoom.')
    if (!/^\d+$/.test(ts) || Math.abs(Date.now()/1000-Number(ts))>300) {
      const cause=Number(ts)>Date.now()/1000?'future':'expired'
      const counts=setting<Record<string,number>>('zoom_rejections',{})
      saveSetting('zoom_rejections',{...counts,[cause]:(counts[cause]||0)+1})
      saveSetting('zoom_stale_signature',now())
      log('warn','Signed Zoom event rejected outside allowed time window')
      throw new AppError(401,'signature','Expired Zoom signature.')
    }
    if (b.event === 'endpoint.url_validation') return { plainToken: b.payload.plainToken, encryptedToken: createHmac('sha256', k.hook).update(b.payload.plainToken).digest('hex') }
    const key = sha(raw).slice(0, 40); tx(()=>{ if (!one('SELECT 1 x FROM zoom_events WHERE key=?', key)) { insert('zoom_events', { key, event: String(b.event).slice(0, 80), body: raw, at: now(), state: 'waiting' }); enqueue('zoom', key) } }) ; return { ok: true }
  })
}
