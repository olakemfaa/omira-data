import { priorLines, cancelAttempt, guardZoom, personEnd, zoomIdentity } from './zoom-recovery.ts'
import { biz } from './senders.ts'
import { atWork, callWork, occupied, reserved, duplicate, eligible, blocked, alsoOn, areaSql, known, marks, sheetsOf } from './call-work.ts'
// Calling: the dialer, the wrap-up after every call, call records, reviews, and the appointment setting numbers.
import { z } from 'zod'
import * as chrono from 'chrono-node'
import { AppError, denied, notFound } from './config.ts'
import { all, count, insert, json, now, one, run, saveSetting, setting, tx, update, uuid } from './db.ts'
import { noResult } from './callnow.ts'
import { lookSoon, zoomReady } from './zoom.ts'
import { dialProvider, phoneFor } from './phone.ts'
import { part, level, need, type Actor } from './auth.ts'
import { csv, sendFile, type Route } from './http.ts'
import { keepHistory, phoneNorm, save } from './crud.ts'
import { store } from './files.ts'
import { inZones, rowZone } from './geo.ts'
import { notify } from './notify.ts'
import { leadStage } from './rules.ts'
import { NOT_REACHED, stopCalling, syncNext, tryAgain } from './chase.ts'
import { dropMissed, mailOf, mailOffer, offerMissed, offerTalk, sendWaiting } from './outbox.ts'
import { mustCall } from './callfirst.ts'
import { enqueue, jobFor } from './jobs.ts'
import { onTheClock } from './hub.ts'
import { DateTime, dayOf, laterMonths, local, period, today, zone, type Span } from './time.ts'
import { byKey, countsAsSetter, setterGoal, DELIVERABLES, NO_TALK, OUTCOMES } from '../shared/schema.ts'
import { fromPoints, KPIS, leftOut, points, type Kpi } from '../shared/kpis.ts'
import { beside, chosenScript, scriptFor, scriptList } from './scripts.ts'

/** The six KPIs, with the names and the words an admin gave them. */
export const kpis = (): Kpi[] => { const own = setting<Kpi[]>('kpis', []); return KPIS.map((k) => ({ ...k, ...own.find((x) => x.id === k.id) })) }
export const TALKED = (o: string) => !NO_TALK.includes(o) && !['Wrong number', 'Other'].includes(o)
const own = (a: Actor, c: any) => c.user_id === a.userId
export function callRow(a: Actor, id: string) { const c = one('SELECT * FROM calls WHERE id=? AND deleted_at IS NULL', id); if (!c || (level(a, 'calls') < 2 && !own(a, c))) throw notFound('That call'); return c }
/** Somebody without the recordings permission still gets the call and its result, but nothing that was said on it. */
const quiet = (a: Actor) => part(a, 'calls.recordings') === 1
export const shapeCall = (a: Actor, c0: any, full = false) => { const manager = level(a, 'calls') >= 3, hush = quiet(a), c = hush ? { ...c0, file_id: null, media_url: null, segments: null, transcript: null, review: null } : c0, used = full && c.script_id ? one('SELECT id, name, deleted_at FROM playbook WHERE id=?', c.script_id) : null; return { ...c, coaching: full && (own(a,c) || manager) ? one('SELECT * FROM call_actions WHERE id=?',c.id) : undefined, human: !!c.human, dm_reached: !!c.dm_reached, dm_name_got: !!c.dm_name_got, email_got: !!c.email_got, user: one('SELECT name FROM users WHERE id=?', c.user_id)?.name ?? null, lead: c.lead_id ? one('SELECT id, business_name name, dm_name, town, state FROM leads WHERE id=?', c.lead_id) : null, proposal: hush && c.proposal ? { ...json<any>(c.proposal, {}), quote: undefined, quoteAt: undefined } : json(c.proposal, null), segments: full ? json(c.segments, []) : undefined, transcript: full ? c.transcript : undefined, review: json(c.review, null), media_url: undefined, recording: c.file_id ? null : c.provider === 'ringcentral' && c.media_url ? `/api/calls/${c.id}/recording` : null, job: full ? jobFor(c.id) : undefined, script: full ? used && { id: used.id, name: used.name, gone: !!used.deleted_at } : undefined, canReview: manager } }

/** "17 of 18" for a list, without the whole review. A manager's own score comes first. */
const markOf = (c: any, a: Actor) => { if (c.manager_score !== null) return { total: points(c.manager_score), of: 18 }; if (c.score === null) return null; const r = quiet(a) ? null : json<any>(c.review, null); return r?.kind === 'kpis' ? { total: r.total, of: r.of, ...(r.of < 18 ? { out: leftOut(r.items) } : {}) } : { total: points(c.score), of: 18 } }

// ---------- callback words to a real time ----------
/** "tomorrow around 2" in the other person's time zone. Comes back with a question when the words could mean two things. */
export function whenIs(text: string, tz: string, from = new Date()): { at: string | null; ask?: string; say?: string } {
  const base = DateTime.fromJSDate(from).setZone(tz), N: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 }, t = text.trim().toLowerCase().replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?= ?(?:thirty|o'?clock|am\b|pm\b|a\.m|p\.m))/g, (w) => String(N[w])).replace(/\b(at|around|about|by|after|like) (one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/g, (_m, p, w) => `${p} ${N[w]}`).replace(/(\d{1,2}) thirty/g, '$1:30').replace(/\b(?:around|about|by|after|like|at around|at about)\s+(?=\d{1,2}\b(?! (?:month|week|day|hour)))/g, 'at ').replace(/ ?o'?clock/g, ''); if (!t) return { at: null, ask: 'When should we call back?' }
  const part = /\b(morning|afternoon|evening|lunch|noon)\b/.exec(t)?.[1], mo = /(?:in )?(\d+|a|one|two|three|four|five|six|couple(?: of)?|few) (month|week|day)s?\b/.exec(t)
  const done = (d: any, ask?: string) => { if (d.weekday > 5) { const w = d.weekdayLong; d = d.plus({ days: 8 - d.weekday }); ask = `That lands on a ${w}. Is Monday fine? ${ask || ''}`.trim() } if (d < base) return { at: null, ask: 'That time has already passed. Pick another one.' }; return { at: d.toUTC().toISO()!, say: d.toFormat("cccc, MMM d 'at' h:mm a"), ...(ask ? { ask } : {}) } }
  if (mo && !/\bat\b|\d\s*(am|pm)/.test(t)) { const n = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, couple: 2, 'couple of': 2, few: 3 }[mo[1]!] ?? Number(mo[1]); const h = part === 'afternoon' ? 14 : part === 'evening' ? 16 : 10; return done(base.plus({ [mo[2] + 's']: n }).set({ hour: h, minute: 0, second: 0, millisecond: 0 }), /few|couple/.test(mo[1]!) ? `"${mo[0]}" is not exact. Is this date right?` : undefined) }
  if (/\b(next|after the) (quarter)\b/.test(t)) return done(base.startOf('quarter').plus({ quarters: 1, days: 7 }).set({ hour: 10 }), 'Is early next quarter right?')
  const r = chrono.parse(t, { instant: from, timezone: base.offset }, { forwardDate: true })[0]; if (!r) return { at: null, ask: 'I could not read that as a date. Pick a day and time.' }
  const s = r.start, hour = s.isCertain('hour'), day = s.isCertain('day') || s.isCertain('weekday') || /today|tomorrow|tonight/.test(t), h0 = s.get('hour') ?? 10; let d = DateTime.fromObject({ year: s.get('year')!, month: s.get('month')!, day: s.get('day')!, hour: hour ? h0 : part === 'afternoon' ? 14 : part === 'evening' ? 17 : part ? 12 - (part === 'morning' ? 2 : 0) : 10, minute: hour ? s.get('minute') ?? 0 : 0 }, { zone: tz }), ask: string | undefined
  if (hour && !s.isCertain('meridiem') && h0 >= 1 && h0 <= 6 && !/\d{2}:\d{2}/.test(t)) d = d.plus({ hours: h0 < 12 ? 12 : 0 }); if (hour && (d.hour < 7 || d.hour > 20)) ask = `${d.toFormat('h:mm a')} is outside normal hours. Is that right?`; if (!hour && !part) ask = 'No time was given, so this is set to 10 AM. Is that fine?'; if (hour && !day && d < base) d = d.plus({ days: 1 }); return done(d, ask)
}

// ---------- the queue ----------
const LEASE = 12 * 60_000
/** The next lead for this caller. Promised callbacks come first, then leads due again, then new ones. One lead is held by one person at a time. */
export function nextLead(a: Actor, c: any): { lead: any; why: string } | { lead: null; why: string } {
  return tx(() => {
    const t = now(); run('DELETE FROM lead_leases WHERE until<? OR user_id=?', t, a.userId); const free = 'NOT '+occupied, base = "l.deleted_at IS NULL AND COALESCE(l.do_not_call,0)=0 AND l.phone_norm<>'' AND l.phone_norm IS NOT NULL AND NOT "+blocked
    const take = (l: any, why: string) => { insert('lead_leases', { lead_id: l.id, user_id: a.userId, until: new Date(Date.now() + LEASE).toISOString() }); return { lead: one('SELECT * FROM leads WHERE id=?', l.id), why } }
    for (const l of all(`SELECT l.id, l.state, l.zip_code, l.town, f.kind FROM followups f JOIN leads l ON l.id=f.lead_id WHERE f.status='Open' AND f.deleted_at IS NULL AND f.owner_id=? AND f.due_at<=? ${c.hiring_only?"AND EXISTS (SELECT 1 FROM job_ads j WHERE j.lead_id=l.id AND j.state<>'Gone' AND j.way IS NOT NULL)":""} AND ${base} AND ${free} ORDER BY f.due_at LIMIT 20`, a.userId, new Date(Date.now() + 5 * 60_000).toISOString())) return take(l, ({ Rebook: 'Book this meeting again', 'Next step': 'The next step you agreed on', Proposal: 'Follow up on the proposal', 'Email reply': 'They replied to our email', 'Hiring now': 'They want remote or customer service help' } as any)[l.kind] ?? 'Callback you promised')
    const S = sheetsOf(c), here = areaSql(c)+(c.hiring_only?" AND EXISTS (SELECT 1 FROM job_ads j WHERE j.lead_id=l.id AND j.state<>'Gone' AND j.way IS NOT NULL)":""), max = c.max_attempts || 4, cols = `SELECT l.id, l.state FROM leads l WHERE l.sheet_id IN (${marks(S)})${here} AND ${base} AND ${free} AND NOT ${duplicate} AND NOT ${reserved} AND ${eligible} AND NOT ${known(max)} ${c.dm_only ? "AND l.dm_name<>'' AND l.dm_name IS NOT NULL" : ''}`; const states = all<{ state: string }>(`SELECT DISTINCT l.state FROM leads l WHERE l.sheet_id IN (${marks(S)})${here}`, ...S).map((s) => s.state), z = inZones('l', states, atWork)
    /* Who is at work right now comes first, then everybody else: calls can be made at any time. */ const pick = (extra: string, why: string, awake: boolean, ...p: any[]) => { if (awake && !z) return null; const l = one(`${cols} ${awake ? extra.replace(/ORDER BY/, `AND ${z!.sql} ORDER BY`) : extra} LIMIT 1`, ...S, max, ...p, ...(awake ? z!.p : [])); return l ? take(l, why) : null }
    /* A lead that rests until a time comes back at that time, also one nobody has filed a result for yet. */ const again = (w: boolean) => pick('AND l.next_call_at IS NOT NULL AND l.next_call_at<=? ORDER BY l.next_call_at', 'Time to try again', w, t), fresh = (w: boolean) => pick('AND COALESCE(l.attempts,0)=0 AND l.next_call_at IS NULL ORDER BY l.quality DESC, l.row_no', 'New lead', w)
    return again(true) ?? fresh(true) ?? again(false) ?? fresh(false) ?? { lead: null, why: 'Every business in this campaign has been called or is resting until its next try.' }
  })
}
const session = (a: Actor) => one('SELECT * FROM dial_sessions WHERE user_id=? AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1', a.userId)
/** Moves the session to its next state and adds the time spent in the last one. */
function move(s: any, state: string, set: any = {}) { const sec = Math.min(3600, Math.round((Date.now() - Date.parse(s.state_at)) / 1000)), col = ({ talking: 'talk', wrapping: 'wrap', paused: 'paused', ready: 'ready', dialing: 'ready' } as any)[s.state]; update('dial_sessions', s.id, { state, state_at: now(), ...(col ? { [col]: s[col] + sec } : {}), ...set }) }
/** The call that was just finished, so a wrong press can be put right without leaving the dialer. */
function lastOf(sessionId: string) { const c = one('SELECT id, title, outcome, lead_id FROM calls WHERE session_id=? AND confirmed_at IS NOT NULL AND deleted_at IS NULL ORDER BY confirmed_at DESC LIMIT 1', sessionId); return c ? { ...c, mail: mailOf(c.id) } : null }
// A phone check must never select a real prospect, even with overdue callbacks.
function testTarget(s:any) {
  return {id:s.id, business_name:'Zoom Phone test', phone:s.test_number, phone_norm:phoneNorm(s.test_number), timezone:'America/New_York'}
}
function checkTest(a:Actor,number:string) {
  if(a.role!=='owner' || phoneFor(a).provider!=='zoom') throw denied()
  if(one('SELECT 1 FROM leads WHERE phone_norm=?', phoneNorm(number))) throw new AppError(409,'dnc','Use your own test phone. Lead numbers are excluded from tests.')
  if(one("SELECT 1 FROM calls WHERE user_id=? AND direction='Outbound' AND ended_at IS NULL AND deleted_at IS NULL AND confirmed_at IS NULL AND zoom_recovery IS NULL AND (provider='zoom' OR started_at>?)", a.userId,new Date(Date.now()-3*36e5).toISOString())) throw new AppError(409,'busy','Finish the current call first.')
}
/** The script beside a call, its answers to objections (then the separate ones), and what the last graded call taught. */
export function helpFor(a: Actor, p: any) {
  const script = beside(p), g = quiet(a) ? null : one("SELECT id, title, score, review FROM calls WHERE user_id=? AND review IS NOT NULL AND deleted_at IS NULL AND started_at>=? ORDER BY started_at DESC LIMIT 1", a.userId, new Date(Date.now() - 7 * 864e5).toISOString()), r = json<any>(g?.review ?? null, null)
  return { script, scripts: scriptList(), chosen: chosenScript(a.userId), objections: [...(script?.parts ?? []).filter((x) => x.kind === 'objection').map((x, i) => ({ id: `${script!.id}#${i}`, name: x.title, lines: x.lines })), ...all("SELECT id, name, body FROM playbook WHERE kind='Objections' AND status='Approved' AND deleted_at IS NULL ORDER BY name")], lesson: r?.kind === 'kpis' && r.lesson ? { id: g.id, title: g.title, total: r.total, of: r.of, say: r.lesson } : null }
}
function view(a: Actor): any {
  const s = session(a); if (!s) return { session: null, ...helpFor(a, scriptFor(a.userId)) }; const c = s.campaign_id ? one('SELECT * FROM campaigns WHERE id=?', s.campaign_id) : null, l = s.lead_id ? one('SELECT * FROM leads WHERE id=?', s.lead_id) : null, call = s.call_id ? one('SELECT * FROM calls WHERE id=?', s.call_id) : null, n = numbers(period('today'), a.userId)
  return { session: s, campaign: c, why: s.state === 'empty' ? one('SELECT value FROM settings WHERE key=?', `dial_why:${a.userId}`)?.value?.replace(/^"|"$/g, '') : undefined, lead: s.test_number ? testTarget(s) : l ? { ...l, closer:c?.closer_id, hiring:one("SELECT title,posted_on,found_at,url FROM job_ads WHERE lead_id=? AND state='New' AND way IS NOT NULL ORDER BY found_at DESC LIMIT 1",l.id), tags: one('SELECT tags FROM sales_flags WHERE workspace=? AND lead_id=?',biz(),l.id)?.tags, timezone: rowZone(l), localTime: DateTime.now().setZone(rowZone(l)).toFormat('h:mm a'), also: alsoOn(l), promise: one("SELECT id, kind, reason, due_at, tries, notes FROM followups WHERE lead_id=? AND status='Open' AND deleted_at IS NULL ORDER BY due_at LIMIT 1", l.id) ?? null } : null, call: call ? shapeCall(a, call) : null, past: l ? all('SELECT c.id, c.started_at, c.outcome, c.notes, c.summary, c.seconds, u.name user FROM calls c LEFT JOIN users u ON u.id=c.user_id WHERE c.lead_id=? AND c.deleted_at IS NULL AND c.confirmed_at IS NOT NULL ORDER BY c.started_at DESC LIMIT 8', l.id) : [], comments: l ? all('SELECT c.body, c.at, u.name who FROM comments c LEFT JOIN users u ON u.id=c.user_id WHERE resource=\'leads\' AND record_id=? ORDER BY c.at DESC LIMIT 5', l.id) : [], ...helpFor(a, scriptFor(a.userId, l, s.campaign_id)), today: n.total, setter: a.role === 'setter' ? setterGoal(n.total) : null, goal: c?.daily_goal ?? null, bookingGoal: c?.booking_goal ?? null, mail: mailOffer(a, l), last: lastOf(s.id) }
}
function load(a: Actor, s: any) {
  if(s.test_number) return move(s,'ended',{ended_at:now(),test_number:null})
  const c = one("SELECT * FROM campaigns WHERE id=? AND deleted_at IS NULL", s.campaign_id); if (!c || c.status !== 'Running') throw new AppError(409, 'campaign', 'This campaign is not running.'); const r = nextLead(a, c); saveSetting(`dial_why:${a.userId}`, r.why); move(s, r.lead ? 'ready' : 'empty', { lead_id: r.lead?.id ?? null, call_id: null }) }

// ---------- finishing a call ----------
const Wrap = z.object({ outcome: z.enum(OUTCOMES), notes: z.string().max(20_000).optional(), callbackAt: z.string().datetime({ offset: true }).nullish(), callbackReason: z.string().max(500).optional(), meeting: z.object({ starts_at: z.string().datetime({ offset: true }), contact_name: z.string().max(200).optional(), email: z.string().max(200).optional(), closer_id: z.string().nullish(), mode: z.string().max(40).optional(), reason: z.string().max(5000).optional(), minutes: z.number().int().min(5).max(480).optional() }).nullish(), dmReached: z.boolean().optional(), dmName: z.string().max(120).optional(), dmTitle: z.string().max(120).optional(), email: z.string().max(200).optional(), seconds: z.number().int().min(0).max(36_000).optional(), got: z.array(z.enum(DELIVERABLES)).max(4).optional(), recontact: z.enum(['3months', 'never', 'none']).optional(), /** Whether the short email goes too. Nothing said: the way that person set it. */ mail: z.boolean().optional() })
/** Saves the result and everything that follows from it together. Saving the same result twice changes nothing. */
export function finishCall(a: Actor, callId: string, b: z.infer<typeof Wrap>) {
  return tx(() => {
    const c = one('SELECT * FROM calls WHERE id=? AND deleted_at IS NULL', callId); if (!c) throw notFound('That call'); if (!own(a, c)) need(a, 'calls', 3); const first = !c.confirmed_at, l = c.lead_id ? one('SELECT * FROM leads WHERE id=?', c.lead_id) : null, t = now(), talked = TALKED(b.outcome), who = c.user_id ?? a.userId
    if (c.zoom_recovery==='not_placed' || (c.provider==='zoom' && !c.ended_at && c.zoom_recovery))
      throw new AppError(409,'line','Verify the unresolved phone line before filing a result.')
    if (b.outcome === 'Meeting booked' && !b.meeting?.starts_at && !one('SELECT 1 x FROM meetings WHERE id=?', c.meeting_id ?? '-')) throw new AppError(422, 'meeting', 'Choose the date and time of the meeting.'); const promise = first ? null : one("SELECT id FROM followups WHERE call_id=? AND status='Open' AND deleted_at IS NULL", c.id); if (b.outcome === 'Callback requested' && !b.callbackAt && !promise && (first || c.outcome !== b.outcome)) throw new AppError(422, 'callback', 'Choose when to call back.')
    const email = (b.email ?? '').trim().toLowerCase(); if (email && !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) throw new AppError(422, 'email', 'That email address is not complete.'); const dm = (b.dmName ?? '').trim()
    let dur = b.seconds ?? c.seconds; const sec = dur ?? (c.connected_at && c.ended_at ? Math.round((Date.parse(c.ended_at) - Date.parse(c.connected_at)) / 1000) : null)
    const set: any = { outcome: b.outcome, notes: b.notes ?? c.notes, seconds: c.end_source==='person' || (c.end_source==='zoom' && c.seconds==null) ? null : sec, human: talked, dm_reached: b.dmReached ?? ['Meeting booked', 'Interested'].includes(b.outcome), dm_name_got: !!dm && dm !== (l?.dm_name ?? ''), email_got: (!!email && email !== (l?.email ?? '')) || (b.outcome === 'Email requested' && !!(email || l?.email)), ended_at: c.ended_at ?? t, updated_at: t }
    // Deliverables: what the setter got on the call. Ticked by hand at the end of the call; worked out from what was typed when the form had no ticks (the AI, older screens).
    if (b.outcome === 'Callback requested' && b.got && !b.got.includes('callback')) b.got = [...b.got, 'callback']; if (b.got?.includes('callback') && !b.callbackAt && b.outcome !== 'Callback requested' && first) throw new AppError(422, 'callback', 'Choose when to call back, so the callback is not forgotten.')
    const got = b.got ?? DELIVERABLES.filter((k) => (k === 'booking' ? b.outcome === 'Meeting booked' : k === 'callback' ? b.outcome === 'Callback requested' : k === 'dm_name' ? set.dm_name_got : set.email_got)); set.deliverables = JSON.stringify(got); set.got_booking = b.outcome === 'Meeting booked' ? 1 : 0; set.got_callback = got.includes('callback') || b.outcome === 'Callback requested' ? 1 : 0; if (b.got) { set.dm_name_got = b.got.includes('dm_name'); set.email_got = b.got.includes('email') }
    if (!first && !b.got) { set.dm_name_got = set.dm_name_got || !!c.dm_name_got; set.email_got = set.email_got || !!c.email_got }
    if (b.meeting && !one('SELECT 1 x FROM meetings WHERE id=? AND deleted_at IS NULL', c.meeting_id ?? '-')) { const as = { ...a, grants: { ...a.grants, meetings: 3 as const } }, m = save(as, byKey.meetings!, { ...b.meeting, title: l?.business_name ?? c.title ?? 'Meeting', lead_id: l?.id, phone: l?.phone, email: b.meeting.email || email || l?.email || null, contact_name: b.meeting.contact_name || dm || l?.dm_name, timezone: rowZone(l), setter_id: who, mode: b.meeting.mode || 'Zoom' }); set.meeting_id = m.id }
    if (!first && c.outcome === 'Meeting booked' && b.outcome !== 'Meeting booked') unbook(a, c, l, set, b.outcome)
    if (first) { set.confirmed_at = t; set.wrap_seconds = c.ended_at ? Math.round((Date.parse(t) - Date.parse(c.ended_at)) / 1000) : null } update('calls', c.id, set)
    if (l) {
      const n = (l.attempts ?? 0) + (first ? 1 : 0), camp = c.campaign_id ? one('SELECT retry_hours FROM campaigns WHERE id=?', c.campaign_id) : null, tz = rowZone(l), L: any = { attempts: n, last_outcome: b.outcome, last_called_at: c.started_at ?? t, updated_at: t, ...(dm ? { dm_name: dm } : {}), ...(b.dmTitle ? { dm_title: b.dmTitle } : {}), ...(email ? { email } : {}) }
      // Only close the promises that were due. One made for next month stays.
      // A promise nobody answered is not kept yet: it comes back later until somebody answers.
      const missed = NOT_REACHED.includes(b.outcome) && !b.callbackAt, settle = (f: any) => (missed ? tryAgain(f, c, tz, b.outcome) : update('followups', f.id, { status: 'Done', last_outcome: b.outcome, last_call: c.id, updated_at: t }))
      if (first) for (const f of all("SELECT * FROM followups WHERE lead_id=? AND status='Open' AND deleted_at IS NULL AND due_at<=?", l.id, new Date(Date.now() + 36e5 * 12).toISOString())) settle(f)
      else if (NOT_REACHED.includes(c.outcome) !== missed) for (const f of all("SELECT * FROM followups WHERE last_call=? AND deleted_at IS NULL AND status IN ('Open','Done','Missed')", c.id)) settle(f)
      // Saving a correction keeps the callback this call made, unless the result changed or a new time was given.
      const same = !first && c.outcome === b.outcome && !b.callbackAt && !(b.outcome === 'Not interested' && b.recontact), keep = same || (!!promise && b.outcome === 'Callback requested' && !b.callbackAt)
      if (promise && !keep) update('followups', promise.id, { deleted_at: t, updated_at: t })
      if (!first && c.outcome === 'Wrong number' && b.outcome !== 'Wrong number') { if (l.flag === 'Wrong number') L.flag = null; L.attempts = Math.min(n, Math.max(1, count('SELECT COUNT(*) n FROM calls WHERE lead_id=? AND confirmed_at IS NOT NULL AND deleted_at IS NULL', l.id))) }
      const follow = (at: string, reason: string) => { insert('followups', { id: uuid(), due_at: at, lead_id: l.id, reason, owner_id: who, status: 'Open', priority: b.outcome === 'Interested' ? 'High' : 'Normal', last_outcome: b.outcome, timezone: tz, call_id: c.id, created_at: t, updated_at: t, created_by: a.userId }); L.next_call_at = at }
      L.next_call_at = null
      if (b.outcome === 'Do not call') { L.do_not_call = 1; run('UPDATE leads SET do_not_call=1, updated_at=? WHERE phone_norm=? AND phone_norm<>\'\'', t, l.phone_norm); stopCalling(l.id, l.phone_norm) }
      else if (b.outcome === 'Wrong number') { L.flag = 'Wrong number'; L.next_call_at = null; L.attempts = Math.max(n, 99); stopCalling(l.id, l.phone_norm) }
      else if (keep) L.next_call_at = l.next_call_at
      else if (b.callbackAt) follow(new Date(b.callbackAt).toISOString(), b.callbackReason || (b.outcome === 'Callback requested' ? 'They asked for a call back' : `Follow up: ${b.outcome}`))
      else if (b.outcome === 'Not interested') { if (b.recontact === 'never') { L.do_not_call = 1; run("UPDATE leads SET do_not_call=1, updated_at=? WHERE phone_norm=? AND phone_norm<>''", t, l.phone_norm); stopCalling(l.id, l.phone_norm) } else if (b.recontact !== 'none') follow(laterMonths(c.started_at ?? t, 3, tz).toUTC().toISO()!, 'Try again after three months') }
      else if (b.outcome === 'Interested') follow(DateTime.now().setZone(tz).plus({ days: DateTime.now().setZone(tz).weekday >= 5 ? 8 - DateTime.now().setZone(tz).weekday : 1 }).set({ hour: 10, minute: 0, second: 0, millisecond: 0 }).toUTC().toISO()!, 'Interested. Call to book the meeting')
      else if (b.outcome === 'Email requested') follow(DateTime.now().setZone(tz).plus({ days: 3 }).set({ hour: 10, minute: 0, second: 0, millisecond: 0 }).toUTC().toISO()!, 'Check that the email arrived')
      else if (b.outcome !== 'Meeting booked') L.next_call_at = new Date(Date.now() + (camp?.retry_hours ?? 24) * 36e5).toISOString()
      if(first){
        const tags=[...(set.dm_reached?['Decision maker']:[]),...(b.outcome==='Email requested'?['Requested info']:b.outcome==='Interested'?['Interested']:[])]
        if(tags.length)run('INSERT OR IGNORE INTO sales_flags VALUES(?,?,?,?,?)',biz(),l.id,JSON.stringify(tags),who,t)
      }
      update('leads', l.id, L); if (!L.do_not_call) syncNext(l.id); if (talked) leadStage(l.id, b.outcome === 'Meeting booked' ? 'Meeting booked' : b.outcome === 'Interested' ? 'Interested' : set.dm_reached ? 'Decision maker reached' : 'Contacted', a)
      // A result saved by mistake and then corrected to "nobody answered" puts the business back on its data sheet.
      else if (!first && l.lead_at && l.sheet_id && ['Contacted', 'Decision maker reached'].includes(l.stage) && !one('SELECT 1 x FROM calls WHERE lead_id=? AND human=1 AND deleted_at IS NULL', l.id)) { update('leads', l.id, { lead_at: null, stage: 'New lead' }); keepHistory(a, 'leads', l.id, 'moved back to the data sheet', {}) } if (first) keepHistory(a, 'leads', l.id, 'called', { result: [null, b.outcome] })
      if (['Interested', 'Meeting booked'].includes(b.outcome) && !one("SELECT 1 x FROM deals WHERE lead_id=? AND deleted_at IS NULL", l.id)) insert('deals', { id: uuid(), name: l.business_name, lead_id: l.id, stage: b.outcome === 'Interested' ? 'Interested' : 'Meeting booked', owner_id: who, service: 'Full-time assistant', probability: b.outcome === 'Interested' ? 20 : 45, created_at: t, updated_at: t, created_by: a.userId }); else if (b.outcome === 'Meeting booked') run("UPDATE deals SET stage='Meeting booked', probability=45, updated_at=? WHERE lead_id=? AND stage IN ('Contacted','Decision maker reached','Interested','Qualified') AND deleted_at IS NULL", t, l.id)
      run('DELETE FROM lead_leases WHERE lead_id=? AND user_id=?', l.id, who)
      // Nobody picked up: a short email is ready. Reached after all, or the result was changed: it goes away.
      if (!NOT_REACHED.includes(b.outcome)) { dropMissed(l.id); if (first && b.mail) offerTalk({ id: c.id }, { ...l, ...L, last_outcome: null }, who, b.outcome) } else if (first && c.direction !== 'Inbound') offerMissed(a, { id: c.id, started_at: c.started_at ?? t }, { ...l, ...L, last_outcome: l.last_outcome }, who, b.mail)
    } dur = sec; return one('SELECT * FROM calls WHERE id=?', c.id)
  })
}
/** A meeting that was booked by mistake: the meeting and what it moved go away with the correction. */
function unbook(a: Actor, c: any, l: any, set: any, to: string) {
  const m = c.meeting_id ? one('SELECT * FROM meetings WHERE id=? AND deleted_at IS NULL', c.meeting_id) : null, t = now(); if (m?.status === 'Held') throw new AppError(409, 'held', 'This meeting was already marked held. Change the meeting first, then this call.')
  if (m && ['Scheduled', 'Confirmed'].includes(m.status)) { update('meetings', m.id, { deleted_at: t, updated_at: t }); keepHistory(a, 'meetings', m.id, 'deleted', { result: ['Meeting booked', to] }); run("UPDATE tasks SET deleted_at=? WHERE meeting_id=? AND deleted_at IS NULL", t, m.id); run('DELETE FROM reminders WHERE key LIKE ?', `meet:${m.id}:%`); notify([m.closer_id], { title: 'A meeting was removed', body: `${m.title}. The call result was corrected to "${to}".`, link: '/sales/calendar', kind: 'sales', except: a.userId }); set.meeting_id = null }
  if (!l || one("SELECT 1 x FROM meetings WHERE lead_id=? AND deleted_at IS NULL AND status IN ('Scheduled','Confirmed','Held')", l.id)) return
  const before = all("SELECT outcome, dm_reached, human FROM calls WHERE lead_id=? AND id<>? AND confirmed_at IS NOT NULL AND deleted_at IS NULL", l.id, c.id), keen = to === 'Interested' || before.some((x) => x.outcome === 'Interested'), d = one("SELECT * FROM deals WHERE lead_id=? AND stage='Meeting booked' AND deleted_at IS NULL", l.id)
  if (d && keen) { update('deals', d.id, { stage: 'Interested', probability: 20, updated_at: t }); keepHistory(a, 'deals', d.id, 'changed', { stage: [d.stage, 'Interested'] }) } else if (d) { update('deals', d.id, { deleted_at: t, updated_at: t }); keepHistory(a, 'deals', d.id, 'deleted', {}) }
  if (l.stage === 'Meeting booked') { l.stage = before.some((x) => x.outcome === 'Interested') ? 'Interested' : before.some((x) => x.dm_reached) ? 'Decision maker reached' : 'Contacted'; update('leads', l.id, { stage: l.stage, updated_at: t }); keepHistory(a, 'leads', l.id, 'changed', { stage: ['Meeting booked', l.stage] }) }
}
export function newCall(o: any) { const t = now(), id = uuid(), l = o.lead_id ? one('SELECT business_name, phone FROM leads WHERE id=?', o.lead_id) : null
  if (o.provider==='zoom' && !o.provider_id && o.user_id && !o.started_at && guardZoom(o.user_id,o.number ?? l?.phone)) o.zoom_caution=1
  const out = (o.direction ?? 'Outbound') === 'Outbound', script = o.script_id !== undefined || !out || !o.user_id ? null : scriptFor(o.user_id, o.lead_id ? one('SELECT sheet_id, industry FROM leads WHERE id=?', o.lead_id) : null, o.campaign_id)?.id ?? null
  insert('calls', { id, script_id: script, title: l?.business_name ?? o.title ?? o.number ?? 'Call', started_at: t, created_at: t, updated_at: t, provider: 'manual', direction: 'Outbound', number: l?.phone, ...o }); return one('SELECT * FROM calls WHERE id=?', id) }

// ---------- the numbers ----------
const KEYS = ['dials', 'spoken', 'dms', 'dm_names', 'emails', 'callbacks', 'bookings', 'talk'] as const
type N = Record<(typeof KEYS)[number], number> & { answered: number; interested: number; scored: number; score: number; wrap: number; wraps: number }
const zero = (): N => ({ dials: 0, spoken: 0, dms: 0, dm_names: 0, emails: 0, callbacks: 0, bookings: 0, talk: 0, answered: 0, interested: 0, scored: 0, score: 0, wrap: 0, wraps: 0 })
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null)
export const ratios = (n: N) => ({ ...n, connectRate: pct(n.spoken, n.dials), dmRate: pct(n.dms, n.dials), emailRate: pct(n.emails, n.dials), dmNameRate: pct(n.dm_names, n.dials), callbackRate: pct(n.callbacks, n.dials), bookingRate: pct(n.bookings, n.dials), dmBookingRate: pct(n.bookings, n.dms), perBooking: n.bookings ? Math.round(n.dials / n.bookings) : null, avgTalk: n.spoken ? Math.round(n.talk / n.spoken) : null, avgWrap: n.wraps ? Math.round(n.wrap / n.wraps) : null, /* Out of 18. */ avgScore: n.scored ? points(n.score / n.scored) : null })
/** Everybody whose job is appointment setter, by the job title on their staff record, or by their role when there is none. Every setter statistic is about these people only. */
export const setterIds = () => new Set(all('SELECT u.id, u.role, s.job_title, s.badge FROM users u LEFT JOIN staff s ON s.user_id=u.id AND s.deleted_at IS NULL').filter((u) => countsAsSetter(u.role, u.job_title, u.badge)).map((u) => u.id as string))
/** Counts come from real calls. A day somebody typed in by hand replaces that person's counted day. With `only`, everybody else's calls are left out. */
export function numbers(s: Span, userId?: string, only?: Set<string>) {
  const calls = all(`SELECT user_id, started_at, outcome, got_callback, human, dm_reached, dm_name_got, email_got, seconds, wrap_seconds, COALESCE(manager_score, score) score FROM calls WHERE deleted_at IS NULL AND direction='Outbound' AND confirmed_at IS NOT NULL AND started_at>=? AND started_at<? ${userId ? 'AND user_id=?' : ''}`, ...[s.from, s.to, ...(userId ? [userId] : [])]).filter((c) => !only || only.has(c.user_id)), manual = all(`SELECT * FROM setter_days WHERE day>=? AND day<=? ${userId ? 'AND user_id=?' : ''}`, ...[s.fromDay, s.toDay, ...(userId ? [userId] : [])]).filter((m) => !only || only.has(m.user_id)), typed = new Set(manual.map((m) => `${m.user_id}|${m.day}`))
  const total = zero(), people = new Map<string, N>(), days = new Map<string, N>(), cell = new Map<string, N>(), hours = Array.from({ length: 24 }, () => ({ dials: 0, spoken: 0, bookings: 0 })), results: Record<string, number> = {}, get = (m: Map<string, N>, k: string) => { let x = m.get(k); if (!x) m.set(k, (x = zero())); return x }
  for (const c of calls) { const d = dayOf(c.started_at), u = c.user_id ?? '-', bins = [total, get(people, u), get(days, d), get(cell, `${u}|${d}`)], over = typed.has(`${u}|${d}`); results[c.outcome ?? 'Other'] = (results[c.outcome ?? 'Other'] ?? 0) + 1; const h = hours[local(c.started_at).hour]!; h.dials++; if (c.human) h.spoken++; if (c.outcome === 'Meeting booked') h.bookings++; for (const b of bins) { if (!over) { b.dials++; if (c.human) b.spoken++; if (c.dm_reached) b.dms++; if (c.dm_name_got) b.dm_names++; if (c.email_got) b.emails++; if (c.outcome === 'Callback requested' || c.got_callback) b.callbacks++; if (c.outcome === 'Meeting booked') b.bookings++; if (c.human) b.talk += c.seconds ?? 0 } if (c.outcome === 'Interested') b.interested++; if (c.score !== null) { b.scored++; b.score += c.score } if (c.wrap_seconds !== null) { b.wraps++; b.wrap += c.wrap_seconds } } }
  for (const m of manual) for (const b of [total, get(people, m.user_id), get(days, m.day), get(cell, `${m.user_id}|${m.day}`)]) for (const k of KEYS) b[k] += m[k] ?? 0
  const name = new Map(all('SELECT id, name FROM users').map((u) => [u.id, u.name])); return { span: s, total: ratios(total), people: [...people].map(([id, n]) => ({ id, name: name.get(id) ?? 'Unassigned', ...ratios(n) })).sort((a, b) => b.bookings - a.bookings || b.dials - a.dials), days: [...days].sort((a, b) => a[0].localeCompare(b[0])).map(([day, n]) => ({ day, ...ratios(n) })), cells: [...cell].map(([k, n]) => ({ user_id: k.split('|')[0], name: name.get(k.split('|')[0]!) ?? 'Unassigned', day: k.split('|')[1]!, typed: typed.has(k), ...ratios(n) })).sort((a, b) => b.day.localeCompare(a.day) || a.name.localeCompare(b.name)), hours, results: Object.entries(results).map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n) }
}

/** Include active setters with no records. Missing activity alone says nothing about attendance. */
export function setterProgress(n: ReturnType<typeof numbers>, userId?: string) {
  if (n.span.fromDay !== n.span.toDay || n.span.fromDay !== today()) return []
  const byId = new Map(n.people.map(p => [p.id, p]))
  const S = setterIds(), setters = all("SELECT id, name FROM users WHERE status='active'" + (userId ? ' AND id=?' : '') + ' ORDER BY name', ...(userId ? [userId] : [])).filter((u) => S.has(u.id))
  return setters.map(({ id, name }) => {
    const entry = byId.get(id)
    const { dials, bookings } = entry ?? zero()
    return { id, name, dials, bookings, recorded: !!entry, ...setterGoal({ dials, bookings }) }
  })
}

/** Puts the dialer down: the next business goes back to the list for somebody else. */
export function stopDialing(userId: string) { run('DELETE FROM lead_leases WHERE user_id=?', userId); const s = one('SELECT * FROM dial_sessions WHERE user_id=? AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1', userId); if (s) move(s, 'ended', { ended_at: now(), lead_id: null }) }

export function salesRoutes(route: Route) {
  callWork(route)
  // Every answer carries everything the page needs, so a step never loses the phone or the list of campaigns.
  const full = (a: Actor) => ({ ...view(a), campaigns: all("SELECT c.id, c.name, c.setters, c.daily_goal, c.sheet_id, c.sheets, c.area, c.area_name, s.name sheet FROM campaigns c LEFT JOIN sheets s ON s.id=c.sheet_id WHERE c.status='Running' AND c.deleted_at IS NULL ORDER BY c.name").filter((c) => { const l = json<string[]>(c.setters, []); return !l.length || l.includes(a.userId) || level(a, 'campaigns') >= 3 }).map((c) => { const S = sheetsOf(c), zones = all<{ tz: string }>(`SELECT DISTINCT tz_of(l.state,l.zip_code,l.town) tz FROM leads l WHERE l.sheet_id IN (${marks(S)}) AND l.deleted_at IS NULL${areaSql(c)}`, ...S).map((x) => x.tz); return { ...c, area: undefined, sheet: c.area_name ? c.area_name : S.length > 1 ? `${c.sheet ?? 'A data sheet'} and ${S.length - 1} more` : c.sheet, zones } }), due: count("SELECT COUNT(*) n FROM followups WHERE owner_id=? AND status='Open' AND deleted_at IS NULL AND due_at<=?", a.userId, now()), closers: all("SELECT id, name FROM users WHERE status='active' AND role IN ('owner','admin','sales_manager') ORDER BY role='owner' DESC,name"), ...phoneFor(a), zone: zone() })
  route('GET', '/api/dialer', { needs: ['dialer', 2] }, (a) => full(a))
  route('POST', '/api/dialer/test', {needs:['dialer',3],kind:'sales',about:'Started a single Zoom test',body:z.object({number:z.string().trim().regex(/^(?:\+?1)?[2-9]\d{9}$/)})},(a,q)=>{
    const number = '+1'+phoneNorm(q.body.number)
    checkTest(a,number)
    if(session(a)) throw new AppError(409,'busy','Stop the current campaign first.')
    insert('dial_sessions',{id:uuid(),user_id:a.userId,started_at:now(),state_at:now(),state:'ready',test_number:number})
    return full(a)
  })
  route('POST', '/api/dialer/start', { needs: ['dialer', 3], about: 'Started calling', body: z.object({ campaignId: z.string() }) }, (a, q) => { onTheClock(a); const c = one("SELECT * FROM campaigns WHERE id=? AND deleted_at IS NULL", q.body.campaignId); if (!c) throw notFound('That campaign'); const who = json<string[]>(c.setters, []); if (who.length && !who.includes(a.userId) && level(a, 'campaigns') < 3) throw denied('This campaign is for other callers.'); const old = session(a); if (old?.state === 'wrapping' || old?.state === 'dialing' || old?.state === 'talking') throw new AppError(409, 'busy', 'Finish the call you are on first.'); if (old) update('dial_sessions', old.id, { ended_at: now() }); insert('dial_sessions', { id: uuid(), user_id: a.userId, campaign_id: c.id, started_at: now(), state: 'ready', state_at: now() }); load(a, session(a)); q.note({ target: c.name }); return full(a) })
  route('POST', '/api/dialer/:action', { needs: ['dialer', 3], kind: 'sales', body: z.object({ person:z.boolean().optional(), unsent:z.boolean().optional(), expectedLead:z.string().optional(),expectedAt:z.string().optional(), rcClient: z.string().max(200).optional(), callId: z.string().optional(), wrap: Wrap.optional(), reason: z.string().max(200).optional(), providerId: z.string().max(200).optional() }) }, (a, q) => {
    const s = session(a), x = q.params.action!; if (!s) throw new AppError(409, 'no_session', 'Choose a campaign to start calling.'); const busy = ['dialing', 'talking', 'wrapping'].includes(s.state)
    if (x === 'dial' || x === 'next') onTheClock(a)
    if (q.body.callId && q.body.callId !== s.call_id && ['connected', 'ended', 'missed'].includes(x)) return full(a)
    if(s.test_number) {
      if(['pause','skip','next','stop'].includes(x) && !busy) {load(a,s);return full(a)}
      if(x==='wrap' && s.state!=='wrapping') throw new AppError(409,'state','End the test call in Zoom first.')
      if(x==='wrap') q.body.wrap = {outcome:'Other',notes:'Zoom Phone test',mail:false}
      if(x==='later') throw new AppError(409,'state','Finish this test before continuing.')
    }
    const current = s.call_id && one('SELECT * FROM calls WHERE id=?',s.call_id)
    const zoomId=zoomIdentity(current,q.body.providerId)
    if (x === 'dial') {
      if((q.body.expectedLead && q.body.expectedLead!==(s.test_number?s.id:s.lead_id)) || (q.body.expectedAt && q.body.expectedAt!==s.state_at))
        throw new AppError(409,'stale','The queue changed. Check the current lead before continuing.')
      if (one(`SELECT 1 FROM calls WHERE user_id=? AND deleted_at IS NULL AND confirmed_at IS NULL AND ended_at IS NULL
        AND direction='Outbound' AND provider<>'upload' AND zoom_recovery IS NULL AND session_id IS NULL AND (provider='zoom' OR started_at>?) LIMIT 1`,
        a.userId, new Date(Date.now() - 3 * 36e5).toISOString())) throw new AppError(409, 'busy', 'Finish the call in the phone dock first.')
      if (s.test_number) {
        if(s.state!=='ready' || s.call_id || q.body.expectedLead!==s.id) throw new AppError(409,'state','Check the current test before dialing.')
        checkTest(a,s.test_number)
        const c=newCall({...dialProvider(a,q.body.rcClient),title:'Zoom Phone test',number:s.test_number,user_id:a.userId,session_id:s.id,script_id:null})
        move(s,'dialing',{call_id:c.id})
        return {...full(a),priorLines:priorLines(c)}
      }
      if (s.state !== 'ready' || !s.lead_id) throw new AppError(409, 'state', busy ? 'Finish the call you are on before dialing again.' : 'Get a lead first.'); const l = one('SELECT * FROM leads WHERE id=?', s.lead_id); if (!l || l.deleted_at || one(`SELECT 1 FROM leads l WHERE id=? AND ${blocked}`,s.lead_id) || l.do_not_call) throw new AppError(409, 'dnc', 'This number is on the do-not-call list.'); if(s.campaign_id && q.body.expectedLead){
        const campaign=one("SELECT * FROM campaigns WHERE id=? AND deleted_at IS NULL AND status='Running'",s.campaign_id)
        if(!campaign) throw new AppError(409,'stopped','This campaign was stopped. Choose another one.')
      }
      if(one(`SELECT 1 FROM leads p JOIN lead_leases k ON k.lead_id=p.id WHERE p.phone_norm=? AND k.user_id<>? AND k.until>?`,l.phone_norm,a.userId,now()) ||
        one("SELECT 1 FROM followups f JOIN leads p ON f.lead_id=p.id WHERE p.phone_norm=? AND p.deleted_at IS NULL AND f.status='Open' AND f.deleted_at IS NULL AND f.owner_id<>?",l.phone_norm,a.userId))
        throw new AppError(409,'assigned','Assigned to another caller. Skip this lead.')
      const c = newCall({ ...dialProvider(a, q.body.rcClient), lead_id: l.id, user_id: a.userId, campaign_id: s.campaign_id, session_id: s.id }); run('UPDATE lead_leases SET until=? WHERE lead_id=?', new Date(Date.now() + 2 * 36e5).toISOString(), l.id); move(s, 'dialing', { call_id: c.id }); q.note({ action: 'Dialed a lead', target: l.business_name, link: `/r/leads/${l.id}` }) }
    else if (x === 'cancel') {
      const call = one("SELECT * FROM calls WHERE id=? AND user_id=? AND provider IN ('ringcentral','zoom')", s.call_id, a.userId)
      if (s.state !== 'dialing' || !call || call.id !== q.body.callId || call.provider_id || call.connected_at || call.media_url || call.file_id)
        throw new AppError(409, 'state', 'Only an unplaced call can be canceled.')
      cancelAttempt(call,q.body.unsent)
      if(s.test_number) load(a,s)
      else move(s, 'ready', { call_id: null })
    }
    else if (x === 'connected') { if (s.state === 'dialing' && !current?.ended_at) { update('calls', s.call_id, { connected_at: now(), ...zoomId }); move(s, 'talking') } }
    else if (x === 'ended') { if (s.state === 'dialing' || s.state === 'talking') { const c = one('SELECT * FROM calls WHERE id=?', s.call_id); if (q.body.person) update('calls',c.id,{...zoomId,...personEnd(c)})
      else if (!c.ended_at) update('calls', s.call_id, { ended_at: now(), seconds: c.connected_at ? Math.round((Date.now() - Date.parse(c.connected_at)) / 1000) : null, ...zoomId }); if (c.provider === 'zoom' && zoomReady()) lookSoon(); move(s, 'wrapping') } }
    else if (x === 'missed') { if(current?.ended_at || current?.connected_at || current?.file_id) {
      if(s.state==='dialing' || s.state==='talking') {
        if(!current.ended_at) throw new AppError(409,'zoom_conflict','Review the connected call first.')
        move(s,'wrapping')
      }
    } else if (s.state === 'dialing' || s.state === 'talking') { update('calls', s.call_id, { ended_at: now(), seconds: 0, connected_at: null, ...zoomId }); const c = finishCall(a, s.call_id, { outcome: 'No answer' }); update('calls', c.id, { ai_note: 'Filed on its own. Nobody answered' }); q.note({ action: 'Finished a call: No answer', target: c.title, link: `/sales/calls/${c.id}` }); load(a, s) } }
    else if (x === 'later') { if (s.state !== 'wrapping' || !s.call_id) throw new AppError(409, 'state', 'End the call first.'); const ph = phoneFor(a); if (!ph.ai) throw new AppError(409, 'recording', ph.records ? 'The AI cannot read calls right now. Choose the result yourself.' : 'The AI needs a recording for this. Choose the result or connect the recording service.'); update('calls', s.call_id, { ai_note: 'Waiting for the recording' }); if (s.lead_id) { run('UPDATE leads SET next_call_at=? WHERE id=?', new Date(Date.now() + 864e5).toISOString(), s.lead_id); run("UPDATE followups SET due_at=?, updated_at=? WHERE lead_id=? AND status='Open' AND deleted_at IS NULL AND due_at<=?", new Date(Date.now() + 2 * 36e5).toISOString(), now(), s.lead_id, new Date(Date.now() + 2 * 36e5).toISOString()); syncNext(s.lead_id); run('DELETE FROM lead_leases WHERE lead_id=?', s.lead_id) } load(a, s) }
    else if (x === 'wrap') { if (!s.call_id || (q.body.callId && q.body.callId !== s.call_id)) { const done = q.body.callId && one('SELECT confirmed_at FROM calls WHERE id=? AND user_id=?', q.body.callId, a.userId); if (done?.confirmed_at) return full(a); throw new AppError(409, 'state', 'There is no call to finish.') } if (!q.body.wrap) throw new AppError(422, 'result', 'Choose what happened on the call.'); if (s.state !== 'wrapping') {
      if (current?.provider === 'zoom') throw new AppError(409, 'state', 'Wait for Zoom to confirm the call ended before saving the result.')
      const live = one('SELECT connected_at FROM calls WHERE id=?', s.call_id)
      update('calls', s.call_id, { ended_at: now(), seconds: live.connected_at ? Math.round((Date.now()-Date.parse(live.connected_at))/1000) : 0 })
      move(s,'wrapping')
    } const c = finishCall(a, s.call_id, q.body.wrap); q.note({ action: `Finished a call: ${c.outcome}`, target: c.title, link: `/sales/calls/${c.id}` }); load(a, session(a)); if (q.body.wrap.mail) void sendWaiting().catch(() => undefined) }
    else if (x === 'skip') { if (busy) throw new AppError(409, 'state', 'Finish this call first.'); const promised = s.lead_id ? one("SELECT * FROM followups WHERE lead_id=? AND owner_id=? AND status='Open' AND deleted_at IS NULL AND due_at<=? ORDER BY due_at LIMIT 1", s.lead_id, a.userId, new Date(Date.now() + 5 * 60_000).toISOString()) : null; if (promised && mustCall(a)) throw new AppError(409, 'call_first', 'You promised to call this business now. Call them first.')
      if (promised) { update('followups', promised.id, { due_at: new Date(Date.now() + 36e5).toISOString(), updated_at: now() }); syncNext(s.lead_id); keepHistory(a, 'leads', s.lead_id, 'skipped', { reason: [null, q.body.reason ?? ''] }) } else if (s.lead_id) { update('leads', s.lead_id, { next_call_at: new Date(Date.now() + 36e5 * 4).toISOString(), attempts: Math.max(1, one('SELECT attempts FROM leads WHERE id=?', s.lead_id).attempts ?? 0) }); keepHistory(a, 'leads', s.lead_id, 'skipped', { reason: [null, q.body.reason ?? ''] }) } load(a, s); q.note({ action: 'Skipped a lead' }) }
    else if (x === 'next') { if (busy) throw new AppError(409, 'state', 'Finish this call first.'); load(a, s) }
    else if (x === 'pause') { if (busy) throw new AppError(409, 'state', 'Finish this call first.'); run('DELETE FROM lead_leases WHERE user_id=?', a.userId); move(s, 'paused', { lead_id: null }); q.note({ action: 'Paused calling' }) }
    else if (x === 'stop') { if (busy) throw new AppError(409, 'state', 'Finish this call first, so its result is not lost.'); run('DELETE FROM lead_leases WHERE user_id=?', a.userId); move(s, 'ended', { ended_at: now(), lead_id: null }); q.note({ action: 'Stopped calling' }) } else throw notFound()
    const result=full(a)
    return x==='dial'?{...result,priorLines:priorLines(result.call)}:result
  })
  route('POST', '/api/when', { quiet: true, body: z.object({ text: z.string().max(200), leadId: z.string().nullish() }) }, (_a, q) => { const l = q.body.leadId ? one('SELECT state, zip_code, town FROM leads WHERE id=?', q.body.leadId) : null, tz = rowZone(l); return { ...whenIs(q.body.text, tz), timezone: tz } })

  // Calls
  route('GET', '/api/calls', { needs: ['calls', 1] }, (a, q) => {
    const f = q.query, w = ['c.deleted_at IS NULL'], p: any[] = []; if (level(a, 'calls') === 1) { w.push('c.user_id=?'); p.push(a.userId) } else if (f.user) { w.push('c.user_id=?'); p.push(f.user) } if(f.counted==='1') w.push("c.direction='Outbound' AND c.confirmed_at IS NOT NULL"); if (f.outcome) { if (f.outcome === '(none)') w.push('c.confirmed_at IS NULL'); else { w.push('c.outcome=?'); p.push(f.outcome) } } if (f.period) { const s = period(f.period, f.from, f.to); w.push('c.started_at>=? AND c.started_at<?'); p.push(s.from, s.to) } if (f.recorded) w.push('(c.file_id IS NOT NULL OR c.segments IS NOT NULL OR c.media_url IS NOT NULL)'); if (f.reviewed === 'yes') w.push('c.score IS NOT NULL'); if (f.reviewed === 'waiting') w.push("c.score IS NOT NULL AND c.manager_id IS NULL"); if (f.low) w.push('COALESCE(c.manager_score,c.score)*0.18<11'); if (f.lead) { w.push('c.lead_id=?'); p.push(f.lead) } if (f.q) { w.push('(c.title LIKE ? OR c.number LIKE ? OR c.transcript LIKE ? OR c.notes LIKE ?)'); p.push(...Array(4).fill(`%${f.q}%`)) }
    const size = 50, page = Math.max(1, Number(f.page) || 1), from = `FROM calls c WHERE ${w.join(' AND ')}`; return { total: count(`SELECT COUNT(*) n ${from}`, ...p), page, size, rows: all(`SELECT * ${from} ORDER BY c.started_at DESC LIMIT ? OFFSET ?`, ...p, size, (page - 1) * size).map((c) => ({ ...shapeCall(a, c), segments: undefined, transcript: undefined, review: undefined, mark: markOf(c, a), hasText: !!c.segments && !quiet(a) })), unfiled: level(a, 'calls') >= 2 ? noResult() : 0 }
  })
  route('GET', '/api/calls/:id', { needs: ['calls', 1] }, (a, q) => { const c = callRow(a, q.params.id!); if (own(a, c) && c.shared_at && !c.seen_at) update('calls', c.id, { seen_at: now() }); return { canMatch:a.role==='owner' && c.provider==='zoom' && c.ended_at && c.direction==='Outbound' && !!one("SELECT 1 FROM zoom_holds WHERE media IS NOT NULL AND reason='awaiting independently verified call start'"),
    additional:quiet(a)?[]:all("SELECT f.id FROM zoom_media z JOIN files f ON z.file_id=f.id WHERE z.call_ref=? AND f.record_id=? AND f.resource='calls' AND f.deleted_at IS NULL AND f.id<>?",c.id,c.id,c.file_id??''), call: shapeCall(a, c, true), scripts: c.direction === 'Outbound' ? scriptList() : [], coaching: all('SELECT id, skill, target, status FROM coaching WHERE call_id=? AND deleted_at IS NULL', c.id), file: c.file_id && !quiet(a) ? one('SELECT id, name, type, size FROM files WHERE id=?', c.file_id) : null } })
  route('POST', '/api/calls', { needs: ['calls', 1], about: 'Logged a call by hand', body: z.object({ leadId: z.string().nullish(), title: z.string().max(200).optional(), number: z.string().max(40).optional(), started_at: z.string().datetime({ offset: true }).optional(), wrap: Wrap }) }, (a, q) => { if (level(a, 'calls') === 2) throw denied(); const b = q.body; if (b.leadId && !one('SELECT 1 x FROM leads WHERE id=?', b.leadId)) throw notFound('That lead'); const c = tx(() => finishCall(a, newCall({ lead_id: b.leadId ?? null, ...(b.title ? { title: b.title } : {}), ...(b.number ? { number: b.number } : {}), started_at: b.started_at ? new Date(b.started_at).toISOString() : now(), user_id: a.userId }).id, b.wrap)); q.note({ target: c.title }); return { call: shapeCall(a, c) } })
  route('POST', '/api/calls/upload', { needs: ['calls', 1], about: 'Added call recordings' }, async (a, q) => { if (level(a, 'calls') === 2) throw denied(); const { files, fields } = await q.files(), out = []; const use = fields.scriptId && one("SELECT id FROM playbook WHERE id=? AND kind='Script' AND status='Approved' AND deleted_at IS NULL", fields.scriptId)?.id; for (const f of files) { if (!/\.(mp3|m4a|wav|ogg|opus|aac|webm|mp4|mov)$/i.test(f.name)) throw new AppError(415, 'audio', `"${f.name}" is not a recording. Use MP3, M4A, WAV, OGG or MP4.`); const digits = /(?:\+?1)?[^\d]?(\d{3})[^\d]?(\d{3})[^\d]?(\d{4})/.exec(f.name), num = digits ? digits.slice(1).join('') : '', old = fields.callId ? callRow(a, fields.callId) : null, lead = old ? null : fields.leadId ? one('SELECT * FROM leads WHERE id=?', fields.leadId) : num ? one('SELECT * FROM leads WHERE phone_norm=? AND deleted_at IS NULL ORDER BY last_called_at DESC LIMIT 1', num) : null; const c = old ?? newCall({ lead_id: lead?.id ?? null, title: lead?.business_name ?? f.name.replace(/\.\w+$/, ''), number: lead?.phone ?? num, user_id: fields.userId && level(a, 'calls') >= 3 ? fields.userId : a.userId, provider: 'upload', ...(use ? { script_id: use } : {}), ...(fields.started_at ? { started_at: new Date(fields.started_at).toISOString() } : {}) }); const s = store(f, { resource: 'calls', recordId: c.id, by: a.userId }); update('calls', c.id, { file_id: s.id, ai_state: 'waiting', ai_note: null, updated_at: now() }); enqueue('call', c.id); out.push(c.id) } q.note({ detail: { files: files.map((f) => f.name) } }); return { ids: out } })
  route('POST', '/api/calls/:id/result', { needs: ['calls', 1], about: 'Set a call result', body: Wrap }, (a, q) => { const c = callRow(a, q.params.id!), r = finishCall(a, c.id, q.body); q.note({ target: c.title, link: `/sales/calls/${c.id}` }); return { call: shapeCall(a, r, true) } })
  route('PATCH', '/api/calls/:id', { needs: ['calls', 3], about: 'Changed a call', body: z.object({ leadId: z.string().nullish(), userId: z.string().nullish(), notes: z.string().max(20_000).optional() }) }, (a, q) => { const c = callRow(a, q.params.id!), b = q.body, l = b.leadId ? one('SELECT * FROM leads WHERE id=?', b.leadId) : null; update('calls', c.id, { ...(b.leadId !== undefined ? { lead_id: l?.id ?? null, ...(l ? { title: l.business_name } : {}) } : {}), ...(b.userId !== undefined ? { user_id: b.userId } : {}), ...(b.notes !== undefined ? { notes: b.notes } : {}), updated_at: now() }); if (l && c.confirmed_at && c.human) leadStage(l.id, 'Contacted', a); q.note({ target: c.title }) })
  route('POST', '/api/calls/:id/again', { needs: ['calls', 1], about: 'Asked the AI to read a call again' }, (a, q) => { const c = callRow(a, q.params.id!); if (!c.file_id && !c.segments && !(c.provider === 'ringcentral' && c.media_url)) throw new AppError(409, 'recording', 'This call has no recording yet.'); update('calls', c.id, { ai_state: 'waiting', ai_note: null }); enqueue('call', c.id); q.note({ target: c.title }) })
  route('PUT', '/api/calls/:id/script', { needs: ['calls', 1], about: 'Changed the script of a call', limit: 40, body: z.object({ id: z.string() }) }, (a, q) => {
    const c = callRow(a, q.params.id!), p = one("SELECT id, name FROM playbook WHERE id=? AND kind='Script' AND status='Approved' AND deleted_at IS NULL", q.body.id); if (!p) throw notFound('That script'); if (!own(a, c) && level(a, 'calls') < 3) throw denied()
    const read = !!(c.file_id || c.segments || (c.provider === 'ringcentral' && c.media_url)); update('calls', c.id, { script_id: p.id, updated_at: now(), ...(read ? { ai_state: 'waiting', ai_note: null } : {}) }); if (read) enqueue('call', c.id); q.note({ target: `${c.title}: ${p.name}`, link: `/sales/calls/${c.id}` })
  })
  route('POST', '/api/calls/:id/review', { needs: ['calls', 3], about: 'Reviewed a call', body: z.object({ points: z.number().min(0).max(18).nullish(), note: z.string().max(10_000).optional(), share: z.boolean().optional() }) }, (a, q) => { const c = callRow(a, q.params.id!); update('calls', c.id, { manager_id: a.userId, manager_score: typeof q.body.points === 'number' ? fromPoints(q.body.points) : null, manager_note: q.body.note ?? c.manager_note, ...(q.body.share ? { shared_at: now() } : {}), updated_at: now() }); if (q.body.share) notify(c.user_id, { title: 'Feedback on your call', body: c.title, link: `/sales/calls/${c.id}`, kind: 'sales', except: a.userId }); q.note({ target: c.title }) })
  route('DELETE', '/api/calls/:id', { needs: ['calls', 4], about: 'Deleted a call' }, (a, q) => { const c = callRow(a, q.params.id!); update('calls', c.id, { deleted_at: now() }); q.note({ target: c.title }) })

  // Appointment setting
  const mine = (a: Actor, u?: string) => (level(a, 'appointments') >= 2 ? u || undefined : a.userId)
  route('GET', '/api/setting', { needs: ['appointments', 1] }, (a, q) => { const s = period(q.query.period ?? 'today', q.query.from, q.query.to), u = mine(a, q.query.user), n = numbers(s, u), len = Math.max(1, Math.round((Date.parse(s.to) - Date.parse(s.from)) / 864e5)), b = DateTime.fromISO(s.from, { zone: 'utc' }).setZone(zone()), prev = numbers({ from: b.minus({ days: len }).toUTC().toISO()!, to: s.from, fromDay: b.minus({ days: len }).toISODate()!, toDay: b.minus({ days: 1 }).toISODate()!, label: 'Before' }, u); const meet = all(`SELECT status, COUNT(*) n FROM meetings WHERE deleted_at IS NULL AND created_at>=? AND created_at<? ${u ? 'AND setter_id=?' : ''} GROUP BY status`, ...[s.from, s.to, ...(u ? [u] : [])]), ses = all(`SELECT user_id, SUM(talk) talk, SUM(wrap) wrap, SUM(paused) paused, SUM(ready) ready FROM dial_sessions WHERE started_at>=? AND started_at<? ${u ? 'AND user_id=?' : ''} GROUP BY user_id`, ...[s.from, s.to, ...(u ? [u] : [])]); return { ...n, asOf:now(), setters: setterProgress(n, u), before: prev.total, meetings: meet, time: ses, people: n.people, canEdit: level(a, 'appointments') >= 3 || level(a, 'appointments') === 1, canPick: level(a, 'appointments') >= 2, last7: numbers(period('7'), u).days } })
  route('PUT', '/api/setting/day', { needs: ['appointments', 1], about: 'Typed in daily calling numbers', body: z.object({ userId: z.string().optional(), day: z.string().regex(/^\d{4}-\d\d-\d\d$/), note: z.string().max(1000).optional(), ...(Object.fromEntries(KEYS.map((k) => [k, z.number().int().min(0).max(100_000).optional()])) as Record<(typeof KEYS)[number], z.ZodOptional<z.ZodNumber>>) }) }, (a, q) => { const b = q.body, u = level(a, 'appointments') >= 3 ? b.userId ?? a.userId : a.userId; if (b.day > today()) throw new AppError(422, 'date', 'That day has not happened yet.'); if ((b.spoken ?? 0) > (b.dials ?? 0)) throw new AppError(422, 'numbers', 'People spoken to cannot be more than dials.'); run('DELETE FROM setter_days WHERE user_id=? AND day=?', u, b.day); insert('setter_days', { user_id: u, day: b.day, ...Object.fromEntries(KEYS.map((k) => [k, b[k] ?? 0])), note: b.note, by_id: a.userId, at: now() }); q.note({ target: one('SELECT name FROM users WHERE id=?', u)?.name }) })
  route('DELETE', '/api/setting/day/:user/:day', { needs: ['appointments', 1], about: 'Went back to counted calling numbers' }, (a, q) => { if (level(a, 'appointments') < 3 && q.params.user !== a.userId) throw denied(); run('DELETE FROM setter_days WHERE user_id=? AND day=?', q.params.user, q.params.day) })
  route('GET', '/api/setting/export.csv', { needs: ['appointments', 1], about: 'Downloaded calling numbers', kind: 'download' }, (a, q) => { const n = numbers(period(q.query.period ?? 'month', q.query.from, q.query.to), mine(a, q.query.user)); return sendFile(q.reply, csv([['Day', 'Person', 'Dials', 'Spoken to', 'Decision makers', 'DM names', 'Emails', 'Callbacks', 'Bookings', 'Talk minutes', 'Connect %', 'Booking %', 'Typed in'], ...n.cells.map((c) => [c.day, c.name, c.dials, c.spoken, c.dms, c.dm_names, c.emails, c.callbacks, c.bookings, Math.round(c.talk / 60), c.connectRate, c.bookingRate, c.typed ? 'Yes' : ''])]), 'text/csv', { download: 'appointment-setting.csv' }) })
  route('GET', '/api/rubric', { needs: ['playbook', 2] }, () => ({ rows: kpis(), rules: setting('review_rules', ''), auto: setting('auto_review', true) }))
  route('PUT', '/api/rubric', { needs: ['playbook', 4], about: 'Changed how calls are graded', body: z.object({ rows: z.array(z.object({ id: z.enum(KPIS.map((k) => k.id) as [string, ...string[]]), name: z.string().trim().min(2).max(40), about: z.string().trim().min(10).max(2000) })).max(KPIS.length), rules: z.string().max(8000), auto: z.boolean() }) }, (_a, q) => { saveSetting('kpis', q.body.rows); saveSetting('review_rules', q.body.rules); saveSetting('auto_review', q.body.auto) })
}
void phoneNorm
