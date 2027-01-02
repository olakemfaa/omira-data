// Calling from anywhere in the app: the Call button on data sheets, leads and records. Each call belongs to whoever is signed in,
// and stays on their list until it has a result. Nobody answering is filed at once. The AI files the rest from the recording.
import { priorLines, cancelAttempt, evidence, personEnd, recoveries, zoomIdentity } from './zoom-recovery.ts'
import { z } from 'zod'
import { AppError, log, notFound } from './config.ts'
import { all, count, now, one, run, update } from './db.ts'
import { asActor, peopleWith, type Actor } from './auth.ts'
import { phoneNice, phoneNorm } from './crud.ts'
import type { Route } from './http.ts'
import { onTheClock } from './hub.ts'
import { notify } from './notify.ts'
import { finishCall, helpFor, newCall, shapeCall } from './sales.ts'
import { scriptFor } from './scripts.ts'
import { DateTime, today } from './time.ts'
import { rowZone } from './geo.ts'
import { dialProvider, phoneFor } from './phone.ts'
import { logFirst, mustLog, theirsToLog, unlogged } from './logfirst.ts'
import { mailOffer } from './outbox.ts'
import { lookSoon, numberOf, zoomReady } from './zoom.ts'

const mine = (a: Actor, id: string) => { const c = one('SELECT * FROM calls WHERE id=? AND user_id=? AND deleted_at IS NULL', id, a.userId); if (!c) throw notFound('That call'); return c }
const brief = (a: Actor, c: any) => { const l = c.lead_id ? one('SELECT id, business_name, dm_name, dm_title, email, phone, town, state, zip_code, notes, lead_at, sheet_id FROM leads WHERE id=?', c.lead_id) : null; return { ...shapeCall(a, c), transcript: undefined, segments: undefined, lead: l ? { ...l, tz: rowZone(l) } : null } }
/** How long a call without a result stays on its caller's list. */
const KEPT = 30 * 864e5
/** Calls nobody gave a result, for the people who lead the callers. One that just ended is not late yet. */
export const noResult = () => count("SELECT COUNT(*) n FROM calls WHERE deleted_at IS NULL AND confirmed_at IS NULL AND (zoom_recovery IS NULL OR zoom_recovery='resolved') AND COALESCE(direction,'')<>'Meeting' AND (segments IS NOT NULL OR started_at<?)", new Date(Date.now() - 2 * 36e5).toISOString())
/** Once each morning, to the people who lead the callers. */
export function resultNews() { if (DateTime.now().setZone('America/New_York').hour !== 9) return; const n = noResult(); if (n) notify(peopleWith('calls', 3), { title: `${n} ${n === 1 ? 'call has' : 'calls have'} no result`, body: 'Whoever made the call can choose the result, or you can. Until then it is missing from the numbers.', link: '/sales/calls?outcome=(none)', kind: 'sales', once: `noresult:${today()}` }) }
function state(a: Actor) {
  const since = new Date(Date.now() - KEPT).toISOString(), open = all("SELECT c.* FROM calls c WHERE c.user_id=? AND c.deleted_at IS NULL AND c.confirmed_at IS NULL AND (c.zoom_recovery IS NULL OR (c.zoom_recovery='resolved' AND (c.connected_at IS NOT NULL OR c.file_id IS NOT NULL))) AND (c.started_at>? OR (c.provider='zoom' AND c.ended_at IS NULL)) AND c.direction='Outbound' AND c.provider<>'upload' AND NOT EXISTS (SELECT 1 FROM dial_sessions s WHERE s.call_id=c.id AND s.ended_at IS NULL) ORDER BY c.ended_at IS NULL DESC, c.started_at DESC LIMIT 30", a.userId, since), live = open.find((c) => !c.ended_at && (c.provider==='zoom' || Date.parse(c.started_at) > Date.now() - 3 * 36e5))
  const phone = phoneFor(a), last = live ? null : unlogged(a), of = last?.lead_id ? one('SELECT * FROM leads WHERE id=?', last.lead_id) : null
  return { ...phone, mustLog: mustLog(a), lock: last ? { ...brief(a, last), ...(of ? { lead: { ...of, timezone: rowZone(of), tz: rowZone(of) } } : {}), mail: mailOffer(a, of) } : null, recovery:recoveries(a.userId), from: phone.provider === 'ringcentral' ? null : numberOf(a.userId), live: live ? brief(a, live) : null, waiting: open.filter((c) => c.id !== live?.id).map((c) => brief(a, c)), closers: all("SELECT id, name FROM users WHERE status='active' AND role IN ('owner','admin','sales_manager') ORDER BY name") }
}
export function callRoutes(route: Route) {
  const W = { needs: ['dialer', 3] as ['dialer', 3], kind: 'sales' as const }
  route('GET', '/api/call', { needs: ['dialer', 2] }, (a) => state(a))
  route('GET', '/api/call/recent', { needs: ['dialer', 3] }, a => ({
    ...phoneFor(a), ...helpFor(a, scriptFor(a.userId)), mustLog: mustLog(a), locked: unlogged(a)?.title ?? null,
    recent: all(`SELECT id, number, title, started_at, ended_at, outcome FROM calls
      WHERE user_id=? AND direction='Outbound' AND deleted_at IS NULL AND number<>'' AND provider<>'upload'
      ORDER BY started_at DESC LIMIT 6`, a.userId)
  }))
  route('POST', '/api/call/start', { ...W, body: z.object({ rcClient: z.string().max(200).optional(), leadId: z.string().nullish(), number: z.string().max(40).optional(), title: z.string().max(200).optional() }) }, (a, q) => {
    const b = q.body, l = b.leadId ? one('SELECT * FROM leads WHERE id=? AND deleted_at IS NULL', b.leadId) : null; if (b.leadId && !l) throw notFound('That business'); const norm = phoneNorm(l?.phone || b.number || ''); if (!norm || norm.length < 7) throw new AppError(422, 'phone', 'There is no phone number to call.')
    if (l?.do_not_call || one('SELECT 1 x FROM leads WHERE phone_norm=? AND do_not_call=1 AND deleted_at IS NULL', norm)) throw new AppError(409, 'dnc', 'This number is on the do-not-call list.')
    if (one("SELECT 1 x FROM dial_sessions WHERE user_id=? AND ended_at IS NULL AND state IN ('dialing','talking','wrapping')", a.userId)) throw new AppError(409, 'busy', 'Finish the call in the dialer first.'); const on = state(a).live; if (on) throw new AppError(409, 'busy', `You are still on a call with ${on.title}. End it first.`)
    logFirst(a)
    onTheClock(a)
    const lead = l ?? one('SELECT * FROM leads WHERE phone_norm=? AND deleted_at IS NULL ORDER BY last_called_at DESC LIMIT 1', norm)
    if (lead) { const held = one('SELECT u.name FROM lead_leases k JOIN users u ON u.id=k.user_id WHERE k.lead_id=? AND k.user_id<>? AND k.until>?', lead.id, a.userId, now()); if (held) throw new AppError(409, 'held', `${held.name} is calling this business right now.`) }
    const raw = String(l?.phone || b.number).trim()
    const international = raw.startsWith('+') && !raw.startsWith('+1')
    const dial = international ? '+' + norm : (norm.length === 10 ? '+1' : '+') + norm
    const number = international ? dial : phoneNice(norm)
    const c = newCall({ ...dialProvider(a, b.rcClient), user_id: a.userId, lead_id: lead?.id ?? null, number, ...(lead ? {} : { title: b.title || number }) }); q.note({ action: 'Called a business', target: c.title, link: lead ? `/r/leads/${lead.id}` : undefined }); return { ...state(a), dial,priorLines:priorLines(c) }
  })
  route('POST', '/api/call/:id/:step', { ...W, body: z.object({ person:z.boolean().optional(), eventId:z.string().max(200).optional(),eventType:z.string().max(80).optional(),dateTime:z.union([z.string().max(80),z.number()]).optional(),evidence:z.enum(['ringing','connected','ended','idle','not_placed','rang','reviewed','disputed']).optional(), providerId: z.string().max(200).optional() }) }, (a, q) => {
    const c = mine(a, q.params.id!), x = q.params.step!
    if (x==='evidence' && q.body.evidence) {
      evidence(c,q.body.evidence,q.body.providerId,q.body)
      return state(a)
    }
    const id=zoomIdentity(c,q.body.providerId)
    if (c.confirmed_at || c.ended_at || c.zoom_recovery) return state(a)
    if (x==='missed' && (c.connected_at || c.file_id || c.media_url)) throw new AppError(409,'zoom_conflict','Review the connected call first.')
    if (x === 'connected') { if (!c.connected_at) update('calls', c.id, { connected_at: now(), ...id }) }
    else if (x === 'missed') { update('calls', c.id, { ended_at: now(), seconds: 0, connected_at: null, ...id }); /* A setter chooses the result themselves. Pressing Nobody answered is choosing it. */ if (!mustLog(a) || q.body.person) { finishCall(a, c.id, { outcome: 'No answer' }); if (!q.body.person) update('calls', c.id, { ai_note: 'Filed on its own. Nobody answered' }) } }
    else if (x === 'ended') { const t = now(); if (q.body.person) update('calls',c.id,{...id,...personEnd(c)})
      else if (!c.ended_at) update('calls', c.id, { ended_at: t, seconds: c.connected_at ? Math.max(1, Math.round((Date.parse(t) - Date.parse(c.connected_at)) / 1000)) : null, ...id }); if (c.provider !== 'ringcentral' && zoomReady()) lookSoon() }
    else if (x === 'cancel') { if (!c.file_id && !c.media_url && !c.connected_at && !c.provider_id) cancelAttempt(c) } else throw notFound()
    return state(a)
  })
}
/** Zoom said this call ended without anybody picking up, so it needs no person. */
export function nobodyAnswered(c: any) { try { const u = c.user_id ? one('SELECT * FROM users WHERE id=?', c.user_id) : null; if (!u || c.zoom_checked_at || c.zoom_recovery || c.confirmed_at || c.connected_at || c.direction !== 'Outbound' || theirsToLog(c) || one('SELECT 1 x FROM dial_sessions WHERE call_id=? AND ended_at IS NULL', c.id)) return; finishCall(asActor(u), c.id, { outcome: 'No answer' }); run("UPDATE calls SET ai_note='Filed on its own. Nobody answered' WHERE id=?", c.id) } catch (e) { log('warn', 'call result', { error: String(e).slice(0, 200) }) } }
