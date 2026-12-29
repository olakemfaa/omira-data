import { pdf,type PDF } from './senders.ts'
// Emails and texts the app writes for people: the details after a booked meeting, and a short note to a business that did
// not pick up. A person presses send, or an admin lets the missed-call email go by itself. Everything is written down here.
// It goes out from the mailbox that person connected, or from the one for everybody (senders.ts). Without either it opens in their own email app.
import { z } from 'zod'
import { AppError, config, notFound } from './config.ts'
import { all, insert, json, now, one, run, saveSetting, setting, update, uuid } from './db.ts'
import { level, type Actor } from './auth.ts'
import { company } from './chase.ts'
import { rowZone } from './geo.ts'
import { limit, type Route } from './http.ts'
import { notify } from './notify.ts'
import { accountOf, anyAccount, biz, canEmail, mailAddress, mailboxRoutes, maySend, own, post, why } from './senders.ts'
import { DateTime, dayOf, local, period, today } from './time.ts'
import { inIcl, workspace } from './workspace-db.ts'
export { canEmail } from './senders.ts'
import { MAIL_AFTER, NO_TALK } from '../shared/schema.ts'
import { E, timeIn, zoneName } from '../shared/zones.ts'

// ---------- the words an admin can change ----------
export type OutRules = { topics: string; booked_subject: string; booked_text: string; booked_sms: string; missed_on: boolean; missed_auto: boolean; missed_subject: string; missed_text: string; talk_subject: string; talk_text: string; job_subject: string; job_text: string; intro_subject: string; intro_text: string; missed_days: number; missed_limit: number; address: string }
export const WORDS_OUT: OutRules = {
  topics: 'how your office work is handled today, which tasks take up most of your time, and how a virtual assistant could take them off your hands',
  booked_subject: 'Thank you, {first}. Our meeting is {day} at {time}',
  booked_text: 'Hi {first},\n\nThank you for speaking with me and for booking a meeting with {company}. Here are the details:\n\nDate: {date}\nTime: {time}\n{where}\n\nWe\'ll talk about {topics}.\n\n{extra}\n\nIf you have any questions before then, or need a different time, just reply to this email.\n\nI look forward to speaking with you.\n\nBest regards,\n{me}\n{company}',
  booked_sms: 'Hi {first}, this is {me} from {company}. Thank you for booking a meeting with us: {date} at {time}. {link} Just reply here if you need a different time.',
  missed_on: true, missed_auto: false,
  missed_subject: 'We tried to call {business}',
  missed_text: 'Hi {first},\n\nThis is {me} from {company}. {called}\n\nWhen your team is busy, the same thing can happen to a customer who calls. One of our virtual assistants could answer those calls for you, take messages and book appointments.\n\nWould you like to hear how that would work for {business}? Just reply with a good time to reach you.\n\nBest regards,\n{me}\n{company}',
  talk_subject: 'A little about {company}',
  talk_text: 'Hi {first},\n\nThis is {me} from {company}. {spoke}\n\nWe help businesses like {business} take the office work off the owner\'s plate. One of our virtual assistants can answer calls and emails, book appointments, send invoices and follow up with your customers.\n\nWould you like to see how that would work for you? Just reply with a good time to talk, or with any question.\n\nBest regards,\n{me}\n{company}',
  job_subject: 'Your remote opening: {job}',
  job_text: 'Hi {first},\n\nThis is {me} from {company}. I saw that {business} has a remote opening: {job}.\n\nWe provide full-time and part-time virtual assistants who work remotely for U.S. businesses. If the role is still open, one of our assistants could take it on. I can send you a few profiles to look at first.\n\nWould that be useful? Just reply with a good time to talk, or with any question.\n\nBest regards,\n{me}\n{company}',
  intro_subject: 'Office help for {business}',
  intro_text: 'Hi {first},\n\nThis is {me} from {company}. We help businesses like {business} take the office work off the owner\'s plate. One of our virtual assistants can answer calls and emails, book appointments, send invoices and follow up with your customers.\n\nWould you like to see how that would work for you? Just reply with a good time to talk, or with any question.\n\nBest regards,\n{me}\n{company}',
  missed_days: 14, missed_limit: 40, address: '',
}
export const outRules = (): OutRules => ({ ...WORDS_OUT, ...setting<Partial<OutRules>>(own('outbox_rules'), {}) })

// ---------- addresses ----------
const MAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[a-z]{2,}$/i
export const oneEmail = (v: unknown) => String(v ?? '').toLowerCase().split(/[\s,;|]+/).map((x) => x.replace(/^mailto:/, '')).find((x) => x.length < 255 && MAIL.test(x)) ?? ''
const line = (s: unknown, n = 200) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, n)
// ---------- putting a message together ----------
export const first = (n?: string | null) => String(n ?? '').trim().split(/\s+/)[0] || ''
/** Fills the words in. A line whose only word is empty goes away, so no message has a hole in it. */
export const fillOut = (t: string, o: Record<string, string>) => t.replace(/\{(\w+)\}/g, (m, k) => o[k] ?? m).replace(/Hi ,/g, 'Hi there,').replace(/Thank you, \./, 'Thank you.').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/ {2,}/g, ' ').trim()
export const dayWord = (d: DateTime, n: DateTime) => (d.hasSame(n, 'day') ? 'today' : d.hasSame(n.plus({ days: 1 }), 'day') ? 'tomorrow' : `on ${d.toFormat('cccc, MMMM d')}`)
/** The link for meetings that have none of their own, such as a personal Zoom room. Only for meetings on Zoom. */
export const usualLink = () => String(setting(own('meeting_link'), '') ?? '')
const linkOf = (m: any) => m.link || (/zoom/i.test(m.mode || 'Zoom') ? usualLink() : '')
export const where = (m: any, again = false) => { const link = linkOf(m); return /phone|call/i.test(m.mode ?? '') ? `By phone: we'll call you${m.phone ? ` at ${m.phone}` : ''}` : link ? `Join here: ${link}` : m.mode === 'In person' ? 'In person' : again ? `We meet on ${m.mode || 'Zoom'}. If you do not have the link yet, just reply and we'll send it.` : `On ${m.mode || 'Zoom'}: we'll send you the link before we start` }
function booked(a: { name: string }, m: any) {
  const r = outRules(), tz = m.timezone || E, d = DateTime.fromISO(m.starts_at).setZone(tz), n = DateTime.now().setZone(tz)
  const o = { first: first(m.contact_name), business: m.title, me: first(a.name), company: company(), day: dayWord(d, n), date: d.toFormat('cccc, MMMM d'), time: `${timeIn(m.starts_at, tz)} ${zoneName(tz)}`, where: where(m), link: linkOf(m) ? `Join here: ${linkOf(m)}` : '' }
  return { subject: fillOut(r.booked_subject, o), text: fillOut(r.booked_text, o), sms: fillOut(r.booked_sms, o), topics: r.topics }
}
/** "We called on Tuesday at 10:15 AM and Thursday at 2:40 PM, and nobody was able to pick up." Only calls that really happened. */
export function calledSay(calls: { started_at: string; outcome: string }[], tz: string, t = DateTime.now()) {
  const n = t.setZone(tz), say = calls.map((c) => { const d = DateTime.fromISO(c.started_at).setZone(tz), at = d.toFormat('h:mm a'); return d.hasSame(n, 'day') ? `today at ${at}` : d.hasSame(n.minus({ days: 1 }), 'day') ? `yesterday at ${at}` : n.diff(d, 'days').days < 6 ? `on ${d.toFormat('cccc')} at ${at}` : `on ${d.toFormat('MMMM d')} at ${at}` })
  const end = calls.every((c) => c.outcome === 'Busy') ? 'the line was busy' : 'nobody was able to pick up'
  return `We called ${say.length > 1 ? `${say.slice(0, -1).join(', ')} and ${say.at(-1)}` : say[0] ?? 'your office'}, and ${end}.`
}
function missed(a: { name: string }, l: any, id: string) {
  const r = outRules(), tz = rowZone(l), calls = all(`SELECT started_at, outcome FROM calls WHERE lead_id=? AND deleted_at IS NULL AND confirmed_at IS NOT NULL AND outcome IN (${NO_TALK.map(() => '?').join(',')}) AND started_at>? ORDER BY started_at DESC LIMIT 3`, l.id, ...NO_TALK, new Date(Date.now() - 30 * 864e5).toISOString()).reverse() as any[]
  const o = { first: first(l.dm_name), business: l.business_name ?? 'your business', me: first(a.name), company: company(), called: calledSay(calls, tz) }
  return { subject: fillOut(r.missed_subject, o), text: fillOut(r.missed_text, o) + foot(id), calls: calls.length }
}
/** After a talk: who we are, and what they can answer. Only says what really happened on the call. */
export function spokeSay(outcome: string, at: string, tz: string, t = DateTime.now()) { const d = DateTime.fromISO(at).setZone(tz), day = d.hasSame(t.setZone(tz), 'day') ? 'today' : `on ${d.toFormat('cccc, MMMM d')}`; return ['Gatekeeper', 'Decision maker unavailable'].includes(outcome) ? `I called ${day} and spoke with your office, but I could not reach you.` : `Thank you for speaking with me ${day}.${outcome === 'Callback requested' ? ' I will call you back as we agreed.' : ''}` }
export function infoFor(l:any,email?:string,review=true){
  if(biz()!=='omira')return ''
  const industry=l?.industry||'your business'
  const tasks=/clean|landscap|roof|hvac|plumb/i.test(industry)?'respond to quote requests, schedule crews and follow up on estimates':/child|daycare|school/i.test(industry)?'answer parent inquiries, arrange tours and follow up on enrollment':/real estate|property/i.test(industry)?'coordinate showings and respond to listing inquiries':'return missed calls, manage email and schedule appointments'
  const book=setting<string>(own('sales_booking_url'),'')
  const link=config.publicUrl&&email&&l?.id?one("SELECT token FROM shortlists WHERE lead_id=? AND lower(email)=lower(?) AND off=0 AND deleted_at IS NULL AND (expires_at IS NULL OR expires_at>?) ORDER BY created_at DESC LIMIT 1",l.id,email,now())?.token:null
  return ['For '+industry+', your assistant could '+tasks+'.',review&&'80 hours/month at $4.75/hour is $380. From 160 hours, the rate is $3.75/hour ($600 at 160 hours).',link?'Your assistant profiles: '+config.publicUrl+'/shortlist/'+link:'',book?'Choose a time: '+book:'What time would work for a short call?'].filter(Boolean).join('\n\n')
}
function talk(a: { name: string }, l: any, id: string, c: any) { const r = outRules(), o = { first: first(l.dm_name), business: l.business_name ?? 'yours', me: first(a.name), company: company(), spoke: spokeSay(c?.outcome ?? '', c?.started_at ?? now(), rowZone(l)) }; return { subject: fillOut(r.talk_subject, o), text: fillOut(r.talk_text, o) + (c?.outcome==='Email requested'&&biz()==='omira'?'\n\n'+infoFor(l,undefined,false):'') + foot(id), calls: 1 } }
/** The jobs a company has open, newest first, without "Remote" in the name: the sentence around it says that already. */
const jobsOf = (lead: string) => [...new Set(all("SELECT title FROM job_ads WHERE lead_id=? AND state NOT IN ('Gone','Not a fit') ORDER BY COALESCE(posted_on, found_at) DESC LIMIT 6", lead).map((j) => { const t = String(j.title ?? '').trim(), s = t.replace(/\s*[-–|,/(\[]+\s*(?:100%\s*|fully\s*)?(?:remote|work from home|wfh)\b.*$/i, '').replace(/^(?:100%\s*|fully\s*)?remote\s*[-–|:]*\s*/i, '').trim(); return s.length > 3 ? s : t }))].filter(Boolean)
/** Somebody pressed Email on a business. A company with a remote job open gets the one about that job. */
function direct(a: { name: string }, l: any, id: string, kind: string) { const r = outRules(), o = { first: first(l.dm_name), business: l.business_name ?? 'your business', me: first(a.name), company: company(), job: jobsOf(l.id)[0] ?? 'office help' }, w = kind === 'job' ? [r.job_subject, r.job_text] : [r.intro_subject, r.intro_text]; return { subject: fillOut(w[0]!, o), text: fillOut(w[1]!, o) + foot(id), calls: 0 } }
const byHand = (kind: string) => kind === 'job' || kind === 'intro'
/** All of these go to businesses that did not write to us first, so they carry the way to stop them. */
const cold = (kind: string) => kind === 'missed' || kind === 'talk' || byHand(kind)
const wordsFor = (a: { name: string }, l: any, d: any) => byHand(d.kind) ? direct(a, l, d.id, d.kind) : (d.kind === 'talk' ? talk(a, l, d.id, one('SELECT outcome, started_at FROM calls WHERE id=?', d.call_id)) : missed(a, l, d.id))
/** A way to stop goes under every email like these, and the business address when there is one. Ola's rule: a missing address never holds an email back. */
const stopLink = (id: string) => `${config.publicUrl || `http://127.0.0.1:${config.port}`}/stop/${id}`
export const foot = (id: string) => { const at = mailAddress(); return `\n\n${at ? `${company()}, ${at}\n` : ''}If you do not want emails from us, open ${stopLink(id)}` }

// ---------- when a message is offered ----------
/** What this person chose in the dialer: emails that go by themselves. */
export const mailAuto = (userId?: string | null): { missed: boolean; booked: boolean } => { const p = json<any>(one('SELECT prefs FROM users WHERE id=?', userId ?? '-')?.prefs, {})?.mailAuto; return { missed: p?.missed === true || outRules().missed_auto, booked: p?.booked === true } }
export const offer = (o: Record<string, any>) => { const id = uuid(), t = now(); insert('outbox', { id, workspace: biz(), channel: 'email', state: 'draft', auto: 0, created_at: t, updated_at: t, ...o }); return id }
/** After every meeting that is put on the calendar: thank them and send the details. */
export function offerBooked(a: Actor, m: any) {
  if (!['Scheduled', 'Confirmed'].includes(m.status || 'Scheduled') || Date.parse(m.starts_at) < Date.now()) return
  const to = oneEmail(m.email || leadOf(m.lead_id)?.email), auto = !!to && mailAuto(a.userId).booked && canEmail(a.userId)
  offer({ kind: 'booked', meeting_id: m.id, lead_id: m.lead_id ?? null, user_id: a.userId, to_name: m.contact_name ?? null, ...(auto ? { to_addr: to, state: 'waiting', auto: 1, send_at: soon() } : {}) }); if (m.lead_id) dropMissed(m.lead_id)
}
const LIVE = "state IN ('draft','waiting')"
/** Nobody has to write to a business that was reached after all. */
export const dropMissed = (leadId: string) => run(`UPDATE outbox SET state='skipped', error='They were reached', updated_at=? WHERE kind='missed' AND lead_id=? AND ${LIVE}`, now(), leadId)
export const dropCall = (callId: string) => run(`UPDATE outbox SET state='skipped', error='The result of the call was changed', updated_at=? WHERE kind IN ('missed','talk') AND call_id=? AND ${LIVE}`, now(), callId)
export const stopped = (email: string) => !!one('SELECT 1 x FROM mail_stop WHERE email=?', email)
/** The address a missed-call email may go to, or nothing. Each business gets at most one in the days an admin chose. */
export function mayWrite(l: any, except = '-', kind = 'missed'): string {
  const to = oneEmail(l?.email); if (!to || l.do_not_call || ['Mailbox does not exist', 'Bounced'].includes(l.email_status) || l.last_outcome === 'Not interested' || l.deleted_at) return ''
  if (stopped(to) || one("SELECT 1 x FROM meetings WHERE lead_id=? AND deleted_at IS NULL AND status IN ('Scheduled','Confirmed','Held')", l.id) || one('SELECT 1 x FROM clients WHERE lead_id=? AND deleted_at IS NULL', l.id)) return ''
  const since = new Date(Date.now() - outRules().missed_days * 864e5).toISOString()
  return one(`SELECT 1 x FROM outbox WHERE ${kind === 'talk' ? "kind='talk'" : "(kind IN ('missed','talk') OR (kind IN ('job','intro') AND state IN ('sent','opened')))"} AND workspace=? AND id<>? AND (lead_id=? OR to_addr=?) AND (${LIVE} OR (state IN ('sent','opened','sending') AND COALESCE(sent_at,created_at)>?) OR (state='skipped' AND by_hand=1 AND updated_at>?))`, biz(), except, l.id, to, since, new Date(Date.now() - 2 * 864e5).toISOString()) ? '' : to
}
const DELAY = 5 * 60_000, soon = () => new Date(Date.now() + (config.test ? 0 : DELAY)).toISOString()
/** Their working day. An email about a missed call at night would only be strange. */
const dayTime = (at: DateTime) => at.weekday <= 5 && at.hour >= 8 && at.hour < 18
/** Nobody picked up during their working day: the email is ready, and it goes by itself when an admin turned that on. */
export function offerMissed(_a: Actor, call: any, l: any, who: string, mail?: boolean) {
  const r = outRules(); if (!r.missed_on || !l || Date.now() - Date.parse(call.started_at ?? now()) > 12 * 36e5) return; if (!dayTime(DateTime.fromISO(call.started_at ?? now()).setZone(rowZone(l)))) return
  const to = mayWrite(l); if (!to) return; const can = canEmail(who), auto = mail === undefined && mailAuto(who).missed && can && sentToday(who) < r.missed_limit
  offer({ kind: 'missed', call_id: call.id, lead_id: l.id, user_id: who, to_addr: to, to_name: l.dm_name ?? null, ...(auto ? { state: 'waiting', auto: 1, send_at: soon() } : mail && can ? { state: 'waiting', send_at: now() } : mail === false ? { state: 'skipped', by_hand: 1, error: 'Not sent on purpose' } : {}) })
}
/** After a talk, when the caller ticked it: the email about us goes at once. */
export function offerTalk(call: any, l: any, who: string, outcome: string) {
  if (!MAIL_AFTER.includes(outcome) || !canEmail(who)) return; const to = mayWrite(l, '-', 'talk'); if (!to) return
  offer({ kind: 'talk', call_id: call.id, lead_id: l.id, user_id: who, to_addr: to, to_name: l.dm_name ?? null, state: 'waiting', send_at: now() })
}
/** What the dialer needs to know about emails for the business on the screen. */
export function mailOffer(a: Actor, l: any) {
  const box = canEmail(a.userId), p = mailAuto(a.userId), r = outRules(), day = l ? dayTime(DateTime.now().setZone(rowZone(l))) : false
  return { ready: box, auto: p.missed, booked: p.booked, all: r.missed_auto, on: r.missed_on, missed: l && r.missed_on && day ? mayWrite(l) : '', talk: l ? mayWrite({ ...l, last_outcome: null }, '-', 'talk') : '', limit: r.missed_limit, used: sentToday(a.userId), sent: Number(one("SELECT COUNT(*) n FROM outbox WHERE user_id=? AND workspace=? AND channel='email' AND state IN ('sent','opened') AND sent_at>=?", a.userId, biz(), local().startOf('day').toUTC().toISO()!)!.n) }
}
/** The email of the last call, for the line in the dialer. */
export const mailOf = (callId: string) => one("SELECT id, state, to_addr, send_at, error FROM outbox WHERE call_id=? AND kind IN ('missed','talk') ORDER BY created_at DESC LIMIT 1", callId) ?? null
const sentToday = (who: string) => Number(one("SELECT COUNT(*) n FROM outbox WHERE kind='missed' AND workspace=? AND user_id=? AND auto=1 AND state IN ('waiting','sending','sent') AND created_at>=?", biz(), who, local().startOf('day').toUTC().toISO()!)!.n)

// ---------- what the box on the screen shows ----------
export const leadOf = (id?: string | null) => (id ? one('SELECT * FROM leads WHERE id=?', id) : null)
async function texts(): Promise<boolean> { if (inIcl()) return false; try { const m = await import('./ringcentral.ts'); return !!(await m.textFrom()) } catch { return false } }
async function show(a: Actor, d: any) {
  if (d.kind === 'reminder') return null // goes by itself, and is only looked at afterwards
  const may = { email: canEmail(a.userId), text: d.kind === 'booked' && (await texts()), auto: level(a, 'outbox') >= 3 }, base = { id: d.id, kind: d.kind, state: d.state, error: d.error, at: d.created_at, send_at: d.send_at, may, from: accountOf(a.userId)?.from ?? null }
  if (d.kind === 'booked') {
    const m = one('SELECT * FROM meetings WHERE id=? AND deleted_at IS NULL', d.meeting_id); if (!m || !['Scheduled', 'Confirmed'].includes(m.status) || Date.parse(m.starts_at) < Date.now()) { if (d.state === 'draft') update('outbox', d.id, { state: 'skipped', error: 'The meeting changed', updated_at: now() }); return null }
    const l = leadOf(m.lead_id); return { ...base, title: m.title, who: m.contact_name, to: oneEmail(m.email || l?.email), phone: m.phone || l?.phone || '', starts_at: m.starts_at, tz: m.timezone || E, mode: m.mode, hint: m.reason || '', meeting: m.id, ...booked(a, m), sent: all("SELECT channel, state, sent_at, to_addr FROM outbox WHERE meeting_id=? AND kind='booked' AND state IN ('sent','opened') ORDER BY sent_at", m.id) }
  }
  const l = leadOf(d.lead_id); if (!l) return null; const x = wordsFor(a, l, d); return { ...base, title: l.business_name, who: l.dm_name, to: d.to_addr, lead: l.id, subject: x.subject, text: x.text, calls: x.calls, auto: mailAuto(a.userId).missed, ...(byHand(d.kind) ? { jobs: jobsOf(l.id), last: lastSent(l.id) } : {}) }
}
const lastSent = (lead: string) => one("SELECT o.sent_at at, u.name who FROM outbox o LEFT JOIN users u ON u.id=o.user_id WHERE o.lead_id=? AND o.channel='email' AND o.state IN ('sent','opened') ORDER BY o.sent_at DESC LIMIT 1", lead) ?? null
const mine = (a: Actor, id: string) => { const d = one('SELECT * FROM outbox WHERE id=? AND workspace=?', id, biz()); if (!d || (d.user_id !== a.userId && level(a, 'outbox') < 2)) throw notFound('That message'); return d }

// ---------- sending ----------
const take = (id: string, from: string) => Number(run(`UPDATE outbox SET state='sending', updated_at=? WHERE id=? AND state IN (${from})`, now(), id)) === 1
/** Sends one message and writes down what happened. It can never go twice: whoever takes it first sends it. */
export async function deliver(a: Actor | null, id: string, m: { to: string; subject: string; text: string; who?: string; stop?: boolean; pdf?:PDF }) {
  const acc = accountOf(a?.userId ?? one('SELECT user_id FROM outbox WHERE id=?', id)?.user_id); if (!acc) throw new AppError(409, 'no_mail', 'Connect your email first. Then messages go out from here.')
  const to = oneEmail(m.to); if (!to || to !== m.to.trim().toLowerCase()) throw new AppError(422, 'email', 'That email address is not complete.')
  if (!take(id, "'draft','waiting','failed'")) throw new AppError(409, 'sent', 'This message was already sent.')
  update('outbox', id, { to_addr: to, subject: line(m.subject, 250), body: m.text.slice(0, 20_000), sent_by: a?.userId ?? null, from_addr: acc.from })
  try { const ref = await post(acc, { ...m, to, stop: m.stop ? stopLink(id) : undefined }); update('outbox', id, { state: 'sent', sent_at: now(), updated_at: now(), ref, error: null }) }
  catch (e: any) { const say = why(e, acc); update('outbox', id, { state: 'failed', error: say, updated_at: now() }); throw new AppError(502, 'not_sent', say) }
}
/** Another message about the same thing, such as the text that goes with an email. */
export const another = (d: any, o: Record<string, any>) => offer({ kind: d.kind, meeting_id: d.meeting_id ?? null, lead_id: d.lead_id ?? null, call_id: d.call_id ?? null, shortlist_id: d.shortlist_id ?? null, user_id: d.user_id, to_name: d.to_name, ...o })
export const smsReady = () => texts()
export async function textOut(a: Actor, d: any, to: string, body: string) {
  return smsNow(another(d, { channel: 'text', state: 'draft', to_addr: to, sent_by: a.userId }), to, body)
}
/** Sends one text that is already in the outbox. Whoever takes it first sends it. */
export async function smsNow(id: string, to: string, body: string): Promise<{ ok: boolean; error?: string }> {
  if (!take(id, "'draft','waiting','failed'")) return { ok: false, error: 'This message was already sent.' }; update('outbox', id, { to_addr: to, body: body.slice(0, 1000) })
  try { const { sendText } = await import('./ringcentral.ts'); const ref = await sendText(to, body.slice(0, 1000)); update('outbox', id, { state: 'sent', sent_at: now(), updated_at: now(), ref, error: null }); return { ok: true } }
  catch (e: any) { const say = e instanceof AppError ? e.message : 'The text could not be sent.'; update('outbox', id, { state: 'failed', error: say, updated_at: now() }); return { ok: false, error: say } }
}
/** Once a minute: missed-call emails whose five minutes are over, if everything about them is still true. */
export async function sendWaiting() {
  for (const d of all("SELECT * FROM outbox WHERE state='waiting' AND send_at<=? ORDER BY send_at LIMIT 10", now())) await workspace.run(d.workspace === 'icl' ? 'icl' : 'omira', async () => {
    const skip = (error: string) => update('outbox', d.id, { state: 'skipped', error, updated_at: now() }), c = one('SELECT outcome, deleted_at FROM calls WHERE id=?', d.call_id), l = leadOf(d.lead_id), u = one("SELECT * FROM users WHERE id=? AND status='active'", d.user_id)
    const back = () => update('outbox', d.id, { state: 'draft', auto: 0, send_at: null, updated_at: now() }), go = async (m: any) => { try { await deliver(null, d.id, { ...m, to: d.to_addr, who: first(u!.name) }) } catch (e: any) { if (one('SELECT state FROM outbox WHERE id=?', d.id)?.state === 'failed') notify(d.user_id, { title: 'An email did not go', body: String(e?.message ?? '').slice(0, 200), link: '/sales/messages?show=failed', kind: 'sales', once: `mail-failed:${today()}` }) } }
    if (d.kind === 'booked') {
      const m = one('SELECT * FROM meetings WHERE id=? AND deleted_at IS NULL', d.meeting_id); if (!u || !m || !['Scheduled', 'Confirmed'].includes(m.status) || Date.parse(m.starts_at) < Date.now()) return void skip('The meeting changed'); if (!canEmail(d.user_id) || !mailAuto(d.user_id).booked) return void back()
      const x = booked(u as any, m); return void await go({ subject: x.subject, text: x.text.replace('{topics}', () => x.topics.trim().replace(/[.\s]+$/, '')).replace('{extra}', '').replace(/\n{3,}/g, '\n\n').trim() })
    }
    const talked = d.kind === 'talk', fits = c && !c.deleted_at && (talked ? MAIL_AFTER : NO_TALK).includes(c.outcome)
    if (!fits || !l || !u || mayWrite(talked ? { ...l, last_outcome: null } : l, d.id, d.kind) !== d.to_addr) return void skip('It no longer fits this business'); if ((d.auto && !mailAuto(d.user_id).missed) || !canEmail(d.user_id)) return void back()
    const x = wordsFor(u as any, l, d); await go({ subject: x.subject, text: x.text, stop: true })
  })
  // Anything the server was busy sending when it stopped is marked, never sent a second time by itself.
  run("UPDATE outbox SET state='failed', error='The app stopped while this was being sent. It may have gone.', updated_at=? WHERE state='sending' AND updated_at<?", now(), new Date(Date.now() - 10 * 60_000).toISOString())
}

/** Whether the texts that were sent really arrived. RingCentral only knows after a few minutes. */
export async function checkTexts() {
  for (const d of all("SELECT id, ref, to_name, to_addr, user_id, workspace FROM outbox WHERE channel='text' AND state='sent' AND ref IS NOT NULL AND ref<>'' AND error IS NULL AND sent_at<? AND sent_at>? LIMIT 10", new Date(Date.now() - 3 * 60_000).toISOString(), new Date(Date.now() - 6 * 36e5).toISOString())) try {
    const { textState } = await import('./ringcentral.ts'), s = await textState(d.ref); if (!/failed/i.test(s)) { if (/delivered|sent/i.test(s)) update('outbox', d.id, { error: '' }); continue }
    update('outbox', d.id, { state: 'failed', error: 'The text did not arrive. The number may be a landline, or our number still has to be registered for texts.', updated_at: now() }); notify(d.user_id, { title: 'A text did not arrive', body: `The text to ${d.to_name || d.to_addr} was not delivered. Send an email or call them.`, link: '/sales/messages', kind: 'sales' })
  } catch { return }
}

// ---------- numbers ----------
function numbers(a: Actor, q: Record<string, string>) {
  const s = period(q.period || '30', q.from, q.to), only = level(a, 'outbox') >= 2 ? '' : a.userId, W = `workspace=? AND created_at>=? AND created_at<? ${only ? 'AND user_id=?' : ''}`, P = [biz(), s.from, s.to, ...(only ? [only] : [])]
  const rows = all(`SELECT o.id, o.kind, o.channel, o.state, o.lead_id, o.to_addr, o.from_addr, o.user_id, o.auto, o.created_at, o.sent_at, u.name person FROM outbox o LEFT JOIN users u ON u.id=o.user_id WHERE ${W.replace(/\b(workspace|created_at|user_id)\b/g, 'o.$1')}`, ...P)
  const out = rows.filter((r) => r.state === 'sent' || r.state === 'opened'), n = (f: (r: any) => boolean) => rows.filter(f).length, days = new Map<string, Record<string, number>>()
  for (let d = DateTime.fromISO(s.fromDay), i = 0; d.toISODate()! <= s.toDay && i < 400; d = d.plus({ days: 1 }), i++) days.set(d.toISODate()!, { booked: 0, reminder: 0, missed: 0, talk: 0, job: 0, intro: 0, shortlist: 0 })
  for (const r of out) { const d = days.get(dayOf(r.sent_at ?? r.created_at)); if (d && r.kind in d) d[r.kind]!++ }
  const group = (k: (r: any) => string, L = out) => { const m = new Map<string, number>(); for (const r of L) m.set(k(r), (m.get(k(r)) ?? 0) + 1); return [...m].map(([k, n]) => ({ k, n })).sort((x, y) => y.n - x.n) }
  const wrote = new Map(out.filter((r) => r.to_addr && r.channel === 'email').map((r) => [r.to_addr as string, r.sent_at ?? r.created_at])), replied = [...wrote].filter(([e, at]) => one('SELECT 1 x FROM mail_replies WHERE email=? AND at>?', e, at)).length
  return { label: s.label, sent: out.length, emails: out.filter((r) => r.channel === 'email').length, texts: out.filter((r) => r.channel === 'text').length, booked: out.filter((r) => r.kind === 'booked').length, reminders: out.filter((r) => r.kind === 'reminder').length, missed: out.filter((r) => r.kind === 'missed').length, talk: out.filter((r) => r.kind === 'talk').length, sheet: out.filter((r) => byHand(r.kind)).length, auto: out.filter((r) => r.auto && r.kind === 'missed').length, skipped: n((r) => r.state === 'skipped'), failed: n((r) => r.state === 'failed'), waiting: n((r) => (r.state === 'draft' && !byHand(r.kind)) || r.state === 'waiting'), replied, people: wrote.size, days: [...days].map(([day, x]) => ({ day, ...x })), byPerson: group((r) => r.person ?? 'Somebody'), byFrom: group((r) => r.from_addr as string, out.filter((r) => r.from_addr)), byKind: group((r) => KINDS[r.kind] ?? r.kind) }
}
const KINDS: Record<string, string> = { booked: 'Meeting details', reminder: 'Meeting reminder', missed: 'Missed call', talk: 'After a talk', job: 'About a remote job', intro: 'From a data sheet', shortlist: 'VA shortlist' }

export function outboxRoutes(route: Route) {
  mailboxRoutes(route, texts)
  const Send = z.object({ pdf:pdf.optional(), to: z.string().trim().max(254).optional(), subject: z.string().trim().max(250).optional(), text: z.string().trim().max(20_000).optional(), sms_to: z.string().trim().max(40).optional(), sms: z.string().trim().max(1000).optional(), email: z.boolean().default(true), by_text: z.boolean().default(false), own_app: z.boolean().default(false) })
  // What is ready for this person right now. Yesterday's are on the page, not in a box in the way.
  route('GET', '/api/outbox/ready', {}, async (a) => { const L = all("SELECT * FROM outbox WHERE user_id=? AND workspace=? AND state='draft' AND created_at>? ORDER BY created_at DESC LIMIT 40", a.userId, biz(), new Date(Date.now() - 12 * 36e5).toISOString()), B = L.filter((d) => d.kind === 'booked' && Date.now() - Date.parse(d.created_at) < 36e5), M = L.filter((d) => d.kind === 'missed'); return { booked: B[0] ? await show(a, B[0]) : null, missed: M[0] ? await show(a, M[0]) : null, more: M.length, soon: all("SELECT o.id, o.send_at, l.business_name title FROM outbox o LEFT JOIN main.leads l ON l.id=o.lead_id WHERE o.user_id=? AND o.workspace=? AND o.state='waiting' ORDER BY o.created_at DESC LIMIT 1", a.userId, biz())[0] ?? null } })
  route('POST', '/api/outbox/meeting/:id', { about: 'Opened the meeting details to send', kind: 'sales' }, async (a, q) => {
    const m = one('SELECT * FROM meetings WHERE id=? AND deleted_at IS NULL', q.params.id!); if (!m || (level(a, 'meetings') < 2 && m.setter_id !== a.userId && m.closer_id !== a.userId)) throw notFound('That meeting'); if (Date.parse(m.starts_at) < Date.now() || !['Scheduled', 'Confirmed'].includes(m.status)) throw new AppError(409, 'past', 'This meeting is over or was called off.')
    const d = one("SELECT * FROM outbox WHERE meeting_id=? AND kind='booked' AND channel='email' AND state='draft' AND user_id=? ORDER BY created_at DESC LIMIT 1", m.id, a.userId), id = d?.id ?? offer({ kind: 'booked', meeting_id: m.id, lead_id: m.lead_id ?? null, user_id: a.userId, to_name: m.contact_name ?? null }); q.note({ target: m.title, link: `/r/meetings/${m.id}` }); return show(a, one('SELECT * FROM outbox WHERE id=?', id))
  })
  route('POST', '/api/outbox/lead/:id', { about: 'Opened an email to a business', kind: 'sales' }, async (a, q) => {
    if (!(['sheets', 'leads', 'hiring_now'] as const).some((k) => level(a, k) >= 2) || !maySend(a)) throw new AppError(403, 'not_allowed', 'You do not have permission to email businesses.')
    const l = one('SELECT * FROM leads WHERE id=? AND deleted_at IS NULL', q.params.id!); if (!l) throw notFound('That business'); const to = oneEmail(l.email); q.note({ target: l.business_name, link: `/r/leads/${l.id}` })
    if (!to) throw new AppError(422, 'email', 'There is no email address for this business yet. Add one first.'); if (l.do_not_call) throw new AppError(409, 'stopped', 'This business is marked Do not call, so we do not write to them either.'); if (stopped(to)) throw new AppError(409, 'stopped', 'They asked us to stop writing to them.')
    if (['Mailbox does not exist', 'Bounced'].includes(l.email_status)) throw new AppError(409, 'bounced', 'This email address does not work. Find another one first.'); if (l.last_outcome === 'Not interested') throw new AppError(409, 'no', 'They told us they are not interested.')
    const kind = jobsOf(l.id).length ? 'job' : 'intro', d = one("SELECT id FROM outbox WHERE lead_id=? AND user_id=? AND workspace=? AND kind IN ('job','intro') AND state='draft' LIMIT 1", l.id, a.userId, biz()); if (d) update('outbox', d.id, { kind, to_addr: to, to_name: l.dm_name ?? null, updated_at: now() })
    return show(a, one('SELECT * FROM outbox WHERE id=?', d?.id ?? offer({ kind, lead_id: l.id, user_id: a.userId, to_addr: to, to_name: l.dm_name ?? null })))
  })
  route('GET', '/api/outbox/:id', {}, async (a, q) => { const d = mine(a, q.params.id!); return ['draft', 'failed', 'waiting'].includes(d.state) ? show(a, d) : { ...d, done: true } })
  route('POST', '/api/outbox/:id/send', { about: 'Sent a message to a business', kind: 'sales', body: Send }, async (a, q) => {
    const d = mine(a, q.params.id!), b = q.body, x = await show(a, d); if (!x) throw new AppError(409, 'gone', 'This message no longer fits. The meeting or the business changed.'); q.note({ target: x.title, detail: { to: b.email ? b.to : b.sms_to } }); if (!b.email && !b.by_text) throw new AppError(422, 'how', 'Choose email, text or both.')
    limit(`outbox:${a.userId}`, 120, 24 * 60, 'You have sent 120 messages today. That is the most for one person in a day.')
    const to = oneEmail(b.to), sms = String(b.sms_to ?? '').replace(/[^\d+]/g, ''); if (b.email && !to) throw new AppError(422, 'email', 'Write a complete email address first.'); if (b.by_text && !/^\+?1?[2-9]\d{9}$/.test(sms)) throw new AppError(422, 'phone', 'That is not a complete U.S. phone number.')
    if (b.email && cold(d.kind) && stopped(to)) throw new AppError(409, 'stopped', 'They asked us to stop writing to them.')
    // A new email address or phone number belongs on the meeting too.
    if (d.meeting_id) { const m = one('SELECT email FROM meetings WHERE id=?', d.meeting_id); if (to && !m?.email) update('meetings', d.meeting_id, { email: to }); const l = leadOf(d.lead_id); if (to && l && !l.email) update('leads', l.id, { email: to }) }
    let said: { ok: boolean; error?: string } | null = null
    if (b.email) {
      const subject = b.subject || x.subject, body = b.text || x.text
      if(b.pdf && (b.own_app||!x.may.email))throw new AppError(422,'attachment','Connect email before attaching a PDF.')
      if (b.own_app || !x.may.email) { if (!take(d.id, "'draft','waiting','failed'")) throw new AppError(409, 'sent', 'This message was already sent.'); update('outbox', d.id, { state: 'opened', to_addr: to, subject: line(subject, 250), body, sent_by: a.userId, sent_at: now() }) }
      else await deliver(a, d.id, { pdf:b.pdf, to, subject, text: cold(d.kind) && !body.includes(stopLink(d.id)) ? body + foot(d.id) : body, who: first(a.name), stop: cold(d.kind) })
    }
    if (b.by_text) { const words = b.sms || (x as any).sms || ''; if (b.own_app || !x.may.text) { another(d, { channel: 'text', state: 'opened', to_addr: sms, body: words, sent_by: a.userId, sent_at: now() }); said = { ok: true } } else said = await textOut(a, d, sms, words); if (!b.email && said.ok) update('outbox', d.id, { state: 'skipped', error: 'Sent as a text instead', updated_at: now() }) }
    return { ok: true, text: said }
  })
  route('POST', '/api/outbox/:id/skip', { about: 'Chose not to send a message', kind: 'sales' }, (a, q) => { const d = mine(a, q.params.id!); if (!take(d.id, "'draft','waiting','failed'")) throw new AppError(409, 'sent', 'This message was already sent.'); update('outbox', d.id, { state: 'skipped', by_hand: 1, error: d.state === 'waiting' ? 'Stopped before it went' : 'Not sent on purpose', updated_at: now() }) })
  route('POST', '/api/outbox/missed/all', { about: 'Sent the missed-call emails that were ready', kind: 'sales' }, async (a, q) => {
    if (!canEmail(a.userId)) throw new AppError(409, 'no_mail', 'Connect your email first.'); let sent = 0; const bad: string[] = []
    for (const d of all("SELECT * FROM outbox WHERE user_id=? AND workspace=? AND kind='missed' AND state='draft' AND created_at>? ORDER BY created_at LIMIT 40", a.userId, biz(), new Date(Date.now() - 12 * 36e5).toISOString())) { const l = leadOf(d.lead_id); if (!l || mayWrite(l, d.id) !== d.to_addr) { update('outbox', d.id, { state: 'skipped', error: 'It no longer fits this business', updated_at: now() }); continue } limit(`outbox:${a.userId}`, 120, 24 * 60, 'You have sent 120 messages today. That is the most for one person in a day.'); const x = missed(a, l, d.id); try { await deliver(a, d.id, { to: d.to_addr, subject: x.subject, text: x.text, who: first(a.name), stop: true }); sent++ } catch (e: any) { bad.push(e.message); if (/password|reached|Connect your email/.test(e.message)) break } }
    q.note({ target: `${sent} sent` }); if (!sent && bad.length) throw new AppError(502, 'not_sent', bad[0]!); return { sent, failed: bad.length }
  })
  route('GET', '/api/outbox', { needs: ['outbox', 1] }, async (a, q) => {
    const all2 = level(a, 'outbox') >= 2, f = q.query.show ?? '', W = ['o.workspace=?'], P: any[] = [biz()]; if (!all2) { W.push('o.user_id=?'); P.push(a.userId) } if (['booked', 'reminder', 'missed', 'talk', 'job', 'intro', 'shortlist'].includes(f)) { W.push('o.kind=?'); P.push(f) } if (f === 'ready') W.push("o.state IN ('draft','waiting') AND o.kind NOT IN ('job','intro') AND o.created_at>'" + new Date(Date.now() - 7 * 864e5).toISOString() + "'"); else if (f === 'failed') W.push("o.state='failed'"); else W.push("o.state NOT IN ('draft','waiting')"); const page = Math.max(1, Number(q.query.page) || 1)
    const from = `FROM outbox o LEFT JOIN users u ON u.id=o.user_id WHERE ${W.join(' AND ')}`, rows = all(`SELECT o.*, u.name person ${from} ORDER BY COALESCE(o.sent_at,o.created_at) DESC LIMIT 40 OFFSET ${(page - 1) * 40}`, ...P).map((r) => ({ ...r, title: leadOf(r.lead_id)?.business_name ?? one('SELECT title FROM meetings WHERE id=?', r.meeting_id ?? '-')?.title ?? r.to_name ?? r.to_addr }))
    return { numbers: numbers(a, q.query), rows, total: Number(one(`SELECT COUNT(*) n ${from}`, ...P)!.n), page, texts: await texts(), auto: outRules().missed_auto, edit: level(a, 'outbox') >= 3 }
  })
  route('GET', '/api/outbox/rules', { needs: ['outbox', 1] }, (a) => ({ rules: outRules(), usual: WORDS_OUT, connected: anyAccount(), address: mailAddress(), edit: level(a, 'outbox') >= 3 }))
  route('PATCH', '/api/outbox/rules', { needs: ['outbox', 3], about: 'Changed the emails and texts', kind: 'sales', body: z.object({ topics: z.string().trim().min(5).max(600), booked_subject: z.string().trim().min(2).max(200), booked_text: z.string().trim().min(20).max(6000), booked_sms: z.string().trim().min(10).max(600), missed_on: z.boolean(), missed_auto: z.boolean(), missed_subject: z.string().trim().min(2).max(200), missed_text: z.string().trim().min(20).max(6000), talk_subject: z.string().trim().min(2).max(200), talk_text: z.string().trim().min(20).max(6000), job_subject: z.string().trim().min(2).max(200), job_text: z.string().trim().min(20).max(6000), intro_subject: z.string().trim().min(2).max(200), intro_text: z.string().trim().min(20).max(6000), missed_days: z.number().int().min(3).max(365), missed_limit: z.number().int().min(1).max(200), address: z.string().trim().max(200) }).partial() }, (_a, q) => {
    if (q.body.missed_auto && !outRules().missed_auto && !anyAccount()) throw new AppError(409, 'no_mail', 'Connect an email first. Then the emails can go by themselves.')
    saveSetting(own('outbox_rules'), { ...setting<any>(own('outbox_rules'), {}), ...q.body }); if (q.body.missed_auto === false) for (const d of all("SELECT id, user_id FROM outbox WHERE state='waiting' AND kind='missed' AND auto=1 AND workspace=?", biz())) if (!mailAuto(d.user_id).missed) update('outbox', d.id, { state: 'draft', auto: 0, send_at: null }); return { rules: outRules() }
  })

  // ---------- somebody who does not want our emails ----------
  const asked = (id: string) => one("SELECT id, to_addr, workspace FROM outbox WHERE id=? AND kind IN ('missed','talk','job','intro')", id)
  route('GET', '/api/stop/:id', { open: true, limit: 60 }, (_a, q) => { const d = asked(q.params.id!); if (!d?.to_addr) throw notFound('That link'); return { done: stopped(d.to_addr), company: d.workspace === 'icl' ? 'icL Digital Services' : 'Omira Staffing', email: d.to_addr.replace(/^(.).*(@.*)$/, '$1***$2') } })
  route('POST', '/api/stop/:id', { open: true, limit: 20, about: 'Asked us to stop emailing them', kind: 'public' }, async (_a, q) => { const d = asked(q.params.id!); if (!d?.to_addr) throw notFound('That link'); await stopWriting(d.to_addr, 'They pressed the link in an email'); return { done: true } })
}
/** They never get an email from this app again, and Mailstream leaves them alone too. */
export async function stopWriting(email: string, how: string) {
  if (!stopped(email)) insert('mail_stop', { email, at: now(), how }); run(`UPDATE outbox SET state='skipped', error='They asked us to stop', updated_at=? WHERE kind IN ('missed','talk','job','intro') AND to_addr=? AND ${LIVE}`, now(), email)
  try { const { neverMail } = await import('./mailstream.ts'); await neverMail([email]) } catch { /* Mailstream is not connected */ }
}
