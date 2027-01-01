// Nothing gets forgotten after a call, a meeting or a proposal: tries that nobody answered, no-shows to book again,
// meetings to confirm, proposals to chase, and the next step after every meeting that was held.
import { z } from 'zod'
import { AppError, notFound } from './config.ts'
import { all, insert, json, now, one, run, saveSetting, setting, tx, update, uuid } from './db.ts'
import { asActor, level, peopleWith, type Actor } from './auth.ts'
import { keepHistory, save } from './crud.ts'
import type { Route } from './http.ts'
import { notify } from './notify.ts'
import { DateTime, local, today, zone } from './time.ts'
import { rowZone } from './geo.ts'
import { leaders } from './setters.ts'
import { byKey, LOST_REASONS, NO_TALK, NEXT_STEPS, STAGES } from '../shared/schema.ts'
import { E, timeIn, zoneName } from '../shared/zones.ts'
import { inIcl } from './workspace-db.ts'

// ---------- the rules an admin can change ----------
/** `who` follows up on proposals: empty is the owner of the app, 'maker' is whoever made the proposal, anything else is one person. */
export type ChaseRules = { who: string; days: number[]; time: string; tries: number; confirm: boolean; confirm_subject: string; confirm_text: string; proposal_subject: string; proposal_text: string }
export const CHASE: ChaseRules = {
  who: '', days: [2, 5, 10], time: '10:00', tries: 8, confirm: true,
  confirm_subject: 'Our call {day} at {time}',
  confirm_text: 'Hi {first},\n\nThis is {me} from {company}. I\'m looking forward to speaking with you {day} at {time}.\n\nDoes that time still work for you? Just reply yes, or tell me a better time and I\'ll move it.\n\nBest regards,\n{me}',
  proposal_subject: 'The proposal for {business}',
  proposal_text: 'Hi {first},\n\nI hope your week is going well. I wanted to check in on the proposal we sent you on {sent}.\n\nDo you have any questions about it? If it looks good, just reply and we\'ll take care of the next steps.\n\nBest regards,\n{me}',
}
export const chaseRules = (): ChaseRules => ({ ...CHASE, ...setting<Partial<ChaseRules>>('chase_rules', {}) })
/** "2, 5, 10" as days, in order. Null when it is empty, an error when it is not a list of days. */
export function daysFrom(text: unknown): number[] | null {
  const t = String(text ?? '').trim(); if (!t) return null
  const L = t.split(/[\s,;]+(?:and\s+)?/).filter(Boolean).map(Number)
  if (!L.length || L.length > 10 || L.some((n) => !Number.isInteger(n) || n < 1 || n > 365)) throw new AppError(422, 'days', 'Write the days as numbers with commas between them, for example 2, 5, 10.')
  return [...new Set(L)].sort((a, b) => a - b)
}
export const company = () => (inIcl() ? 'icL Digital Services' : setting('company', 'Omira Staffing')) as string

// ---------- moments that make sense to call ----------
const workday = (d: DateTime) => (d.weekday > 5 ? d.plus({ days: 8 - d.weekday }) : d)
const clock = (d: DateTime, t: string) => d.set({ hour: Number(t.slice(0, 2)), minute: Number(t.slice(3, 5)) || 0, second: 0, millisecond: 0 })
const iso = (d: DateTime) => d.toUTC().toISO()!
/** The next weekday after now, at an hour on their clock. */
export const nextWeekday = (tz: string, time = '10:00', from = DateTime.now()) => iso(clock(workday(from.setZone(tz).plus({ days: 1 })), time))
/** When to try somebody again who did not pick up: later the same day, then the following weekdays at a different time each day. */
export function nextTry(tz: string, tries: number, from = DateTime.now()) {
  const d = from.setZone(tz), later = d.plus({ hours: 3 })
  if (tries <= 1 && d.weekday <= 5 && d.hour >= 6 && later.hasSame(d, 'day') && later.hour >= 9 && later.hour < 17) return iso(later)
  return nextWeekday(tz, ['10:00', '14:00', '11:00', '15:00'][Math.max(0, tries - 1) % 4], from)
}
export const soon = (tz: string) => { const d = DateTime.now().setZone(tz); return d.weekday <= 5 && d.hour >= 9 && d.hour < 16 ? iso(d.plus({ hours: 1 })) : nextWeekday(tz) }

// ---------- follow-ups ----------
const firstOwner = () => one("SELECT id FROM users WHERE role='owner' AND status='active' ORDER BY created_at LIMIT 1")?.id ?? null
/** Making a proposal and following up on it are two different jobs, so this never just takes whoever typed it in. */
const chaserOf = (p: any): string | null => { const w = chaseRules().who; return (w === 'maker' ? active(p.owner_id) ?? active(p.created_by) : active(w)) ?? firstOwner() }
/** Proposals that are waiting for a follow-up move to the right person, once, whenever that person changes. A single one that was given to somebody else by hand stays there until then. */
function handOver() {
  const key = inIcl() ? 'chase_by_icl' : 'chase_by', w = chaseRules().who, is = w === 'maker' ? 'maker' : active(w) ?? firstOwner(), was = setting<string | null>(key, null); if (!is || was === is) return
  const got = new Map<string, number>(); tx(() => { for (const f of all("SELECT f.id, f.owner_id, p.owner_id maker, p.created_by FROM followups f JOIN proposals p ON p.id=f.proposal_id WHERE f.kind='Proposal' AND f.status='Open' AND f.deleted_at IS NULL")) { const to = chaserOf({ owner_id: f.maker, created_by: f.created_by }); if (!to || to === f.owner_id) continue; update('followups', f.id, { owner_id: to, updated_at: now() }); forget(f.id); got.set(to, (got.get(to) ?? 0) + 1) } saveSetting(key, is) })
  if (was) for (const [id, n] of got) notify(id, { title: 'You follow up on proposals now', body: n === 1 ? '1 proposal is waiting for its follow-up.' : `${n} proposals are waiting for their follow-up.`, link: '/r/followups?f.owner_id=me&f.status=Open', kind: 'sales' })
}
const active = (id?: string | null) => (id && one("SELECT 1 x FROM users WHERE id=? AND status='active'", id) ? id : null)
const forget = (id: string) => run('DELETE FROM reminders WHERE key LIKE ?', `follow:${id}:%`)
/** The lead shows the next moment somebody promised to call. */
export function syncNext(leadId?: string | null) { if (!leadId) return; const d = one("SELECT MIN(due_at) d FROM followups WHERE lead_id=? AND status='Open' AND deleted_at IS NULL", leadId)?.d; if (d) update('leads', leadId, { next_call_at: d }) }
export function addFollow(a: Actor | null, f: { due_at: string; reason: string; owner_id: string | null; kind: string; lead_id?: string | null; timezone?: string | null; priority?: string; meeting_id?: string | null; proposal_id?: string | null; step?: number; notes?: string | null }) {
  const id = uuid(), t = now(); insert('followups', { id, status: 'Open', priority: 'High', tries: 0, created_at: t, updated_at: t, created_by: a?.userId ?? null, ...f }); syncNext(f.lead_id)
  notify(f.owner_id, { title: f.kind === 'Rebook' ? 'Book this meeting again' : f.kind === 'Proposal' ? 'A proposal to follow up on' : f.kind === 'Email reply' ? 'Somebody replied to our email. Call them' : f.kind === 'Hiring now' ? 'A business that is hiring, to call' : 'A next step was planned', body: f.reason, link: `/r/followups/${id}`, kind: 'sales', except: a?.userId }); return id
}
const cancelWhere = (sql: string, ...p: any[]) => { const L = all(`SELECT id, lead_id FROM followups WHERE status='Open' AND deleted_at IS NULL AND ${sql}`, ...p); for (const f of L) { update('followups', f.id, { status: 'Canceled', updated_at: now() }); forget(f.id) } return L.length }
/** Nobody may call this number again, so every promise to call it goes away, on every sheet it is on. */
export function stopCalling(leadId: string, phone?: string | null) { return cancelWhere(`(lead_id=? OR (?<>'' AND lead_id IN (SELECT id FROM leads WHERE phone_norm=?)))`, leadId, phone ?? '', phone ?? '') }

/** Results where the person we promised to call was not reached, so the promise stays open. */
export const NOT_REACHED = NO_TALK
/** A promised call nobody answered: it comes back later, until somebody answers or it was tried often enough. */
export function tryAgain(f: any, call: any, tz: string, outcome: string) {
  const tries = (f.tries ?? 0) + 1, most = f.kind === 'Proposal' ? Math.min(3, chaseRules().tries) : chaseRules().tries, t = now(); forget(f.id)
  if (tries >= most) {
    update('followups', f.id, { status: 'Missed', tries, last_outcome: outcome, last_call: call.id, updated_at: t }); const name = one('SELECT business_name n FROM leads WHERE id=?', f.lead_id)?.n ?? 'A lead'
    notify([f.owner_id, ...leaders()], { title: 'Nobody answered a promised call', body: `${name} was called ${tries} times. Decide if it is worth another try.`, link: `/r/followups/${f.id}`, kind: 'sales' }); return
  }
  update('followups', f.id, { due_at: nextTry(tz, tries), status: 'Open', tries, last_outcome: outcome, last_call: call.id, updated_at: t })
}

// ---------- meetings: book again, confirm, next step ----------
/** A no-show or a canceled meeting goes back to whoever booked it, to find a new time. */
export function rebook(a: Actor, m: any) {
  const l = m.lead_id ? one('SELECT * FROM leads WHERE id=?', m.lead_id) : null; if (l?.do_not_call || l?.last_outcome === 'Not interested') return
  if (one("SELECT 1 x FROM followups WHERE meeting_id=? AND kind='Rebook' AND status='Open' AND deleted_at IS NULL", m.id) || (m.lead_id && one("SELECT 1 x FROM meetings WHERE lead_id=? AND id<>? AND status IN ('Scheduled','Confirmed') AND deleted_at IS NULL", m.lead_id, m.id))) return
  const tz = l ? rowZone(l) : m.timezone || E, owner = active(m.setter_id) ?? leaders()[0] ?? active(m.closer_id) ?? a.userId, who = m.contact_name ? `${m.contact_name} at ${m.title}` : m.title
  addFollow(a, { due_at: soon(tz), reason: m.status === 'Canceled' ? `${who} canceled the meeting. Call to find a new time` : `The meeting with ${who} was not held. Call to find a new time`, owner_id: owner, kind: 'Rebook', lead_id: m.lead_id, timezone: tz, meeting_id: m.id })
}
export const rebooked = (m: any) => cancelWhere("kind='Rebook' AND (meeting_id=? OR (lead_id IS NOT NULL AND lead_id=?))", m.id, m.lead_id ?? '-')

/** Whether it is time to ask somebody to confirm this meeting: from 9 AM on the last workday before it. */
export function confirmDue(m: any, t = Date.now()) {
  const s = Date.parse(m.starts_at); if (m.status !== 'Scheduled' || s <= t || t - Date.parse(m.created_at) < 3 * 36e5) return false
  let d = local(m.starts_at).startOf('day').minus({ days: 1 }); while (d.weekday > 5) d = d.minus({ days: 1 }); return t >= d.set({ hour: 9 }).toMillis()
}
const doneTasks = (meetingId: string, about: string) => run("UPDATE tasks SET status='Done', done_at=?, updated_at=? WHERE meeting_id=? AND about=? AND status<>'Done' AND deleted_at IS NULL", now(), now(), meetingId, about)
const dropTasks = (meetingId: string, about: string) => run("UPDATE tasks SET deleted_at=?, updated_at=? WHERE meeting_id=? AND about=? AND deleted_at IS NULL", now(), now(), meetingId, about)
const task = (o: any) => { const id = uuid(), t = now(); insert('tasks', { id, status: 'To do', priority: 'High', repeat: 'Never', due_on: today(), created_at: t, updated_at: t, ...o }); return id }
/** Once a minute: a task for every meeting that has to be confirmed. */
export function askToConfirm() {
  if (!chaseRules().confirm) return
  for (const m of all("SELECT * FROM meetings WHERE status='Scheduled' AND deleted_at IS NULL AND starts_at>? AND starts_at<?", now(), new Date(Date.now() + 5 * 864e5).toISOString())) {
    if (!confirmDue(m) || one("SELECT 1 x FROM tasks WHERE meeting_id=? AND about='confirm' AND deleted_at IS NULL", m.id)) continue
    const who = active(m.setter_id) ?? active(m.closer_id) ?? leaders()[0]; if (!who) continue; const tz = m.timezone || E
    task({ title: `Confirm the meeting with ${m.contact_name || m.title}`, assignee_id: who, lead_id: m.lead_id, meeting_id: m.id, about: 'confirm', details: `${m.title}, ${DateTime.fromISO(m.starts_at).setZone(tz).toFormat('cccc, MMMM d')} at ${timeIn(m.starts_at, tz)} ${zoneName(tz)}, their time. Open the meeting to get the message, then press They confirmed.` })
    notify(who, { title: 'Confirm a meeting', body: `${m.title}${m.contact_name ? ` with ${m.contact_name}` : ''}. The message is ready to send.`, link: `/r/meetings/${m.id}`, kind: 'sales', once: `meet:${m.id}:confirm`, must: true })
  }
}
/** Follows what changed on a meeting. */
export function meetingMoved(a: Actor, r: any, o: any | null) {
  if (!o) { rebooked({ id: '-', lead_id: r.lead_id }); return }
  if (r.starts_at !== o.starts_at) { dropTasks(r.id, 'confirm'); rebooked(r) }
  if (r.status !== o.status) {
    if (r.status !== 'Scheduled') doneTasks(r.id, 'confirm')
    if (['Not held', 'Canceled'].includes(r.status)) rebook(a, r); else rebooked(r)
    if (o.status === 'Held') { cancelWhere("kind='Next step' AND meeting_id=?", r.id); dropTasks(r.id, 'next'); if (r.next_step) update('meetings', r.id, { next_step: null, next_step_at: null }) ; return }
  }
  nextStep(a, r, o)
}
/** Somebody may write the next step for a meeting without having full access to deals or the calendar. */
const full = (a: Actor): Actor => ({ ...a, grants: { ...a.grants, pipeline: 4, meetings: 4, proposals: 4 } })
export function checkStep(m: any) {
  if (!m.next_step) return; const past = m.next_step_at && Date.parse(m.next_step_at) < Date.now() - 60_000
  if (['Call them back', 'Another meeting'].includes(m.next_step) && !m.next_step_at) throw new AppError(422, 'next_at', m.next_step === 'Another meeting' ? 'Choose the date and time of the next meeting.' : 'Choose the date and time to call them back.')
  if (m.next_step_at && past) throw new AppError(422, 'next_at', 'That time has already passed. Choose a later one.')
  if (m.next_step === 'Something else' && !String(m.next_step_note ?? '').trim()) throw new AppError(422, 'next_note', 'Write what the next step is.')
}
function nextStep(a: Actor, r: any, o: any) {
  if (r.next_step === o.next_step && r.next_step_at === o.next_step_at && r.next_step_note === o.next_step_note) return
  cancelWhere("kind='Next step' AND meeting_id=?", r.id); dropTasks(r.id, 'next'); if (!r.next_step) return
  const who = active(r.closer_id) ?? a.userId, name = r.contact_name ? `${r.contact_name} at ${r.title}` : r.title, note = String(r.next_step_note ?? '').trim(), deal = { lead_id: r.lead_id, name: r.title, owner_id: who }
  if (r.next_step === 'Call them back' || (r.next_step === 'Something else' && r.next_step_at)) addFollow(a, { due_at: r.next_step_at, reason: note || `Call ${name} back after the meeting`, owner_id: who, kind: 'Next step', lead_id: r.lead_id, timezone: r.timezone || E, meeting_id: r.id })
  else if (r.next_step === 'Send a proposal') task({ title: `Send a proposal to ${r.title}`, assignee_id: who, created_by: a.userId, lead_id: r.lead_id, meeting_id: r.id, about: 'next', details: note || null, due_on: r.next_step_at ? local(r.next_step_at).toISODate() : local(nextWeekday(zone())).toISODate() })
  else if (r.next_step === 'Another meeting') {
    const have = r.next_meeting_id ? one("SELECT * FROM meetings WHERE id=? AND deleted_at IS NULL AND status IN ('Scheduled','Confirmed')", r.next_meeting_id) : null
    // Nobody booked this one on a call, so it earns no booking commission.
    const m = have ? save(full(a), byKey.meetings!, { starts_at: r.next_step_at }, have.id) : save(full(a), byKey.meetings!, { title: r.title, lead_id: r.lead_id, starts_at: r.next_step_at, minutes: r.minutes, timezone: r.timezone, contact_name: r.contact_name, contact_title: r.contact_title, phone: r.phone, email: r.email, mode: r.mode, link: r.link, closer_id: r.closer_id ?? who, setter_id: null, industry: r.industry, reason: note || r.reason })
    if (!have) update('meetings', r.id, { next_meeting_id: m.id })
  } else if (r.next_step === 'They said yes') moveDeal(a, deal, 'Won')
  else if (r.next_step === 'Not interested') moveDeal(a, deal, 'Lost', { lost_reason: r.lost_reason || 'Other' })
}

// ---------- the deal, the proposal and the client move together ----------
const same = (w: { lead_id?: string | null; name: string }) => (w.lead_id ? { sql: '(lead_id=? OR (lead_id IS NULL AND LOWER(TRIM(name))=LOWER(TRIM(?))))', p: [w.lead_id, w.name] } : { sql: 'LOWER(TRIM(name))=LOWER(TRIM(?))', p: [w.name] })
/** Moves the deal of a business to a stage, or starts one. A deal that already ended is only opened again by a new proposal. */
export function moveDeal(a: Actor, w: { lead_id?: string | null; name: string; owner_id?: string | null }, stage: string, set: Record<string, any> = {}) {
  const s = same(w), d = one(`SELECT * FROM deals WHERE ${s.sql} AND deleted_at IS NULL ORDER BY stage IN ('Won','Lost'), updated_at DESC LIMIT 1`, ...s.p), clean = Object.fromEntries(Object.entries(set).filter(([, v]) => v !== null && v !== undefined && v !== ''))
  if (d?.stage === 'Won' && stage !== 'Won') return d
  if (!d && stage === 'Lost') return null
  if (!d) return save(full(a), byKey.deals!, { name: w.name, lead_id: w.lead_id ?? null, owner_id: active(w.owner_id) ?? a.userId, stage, ...clean })
  const back = !['Won', 'Lost'].includes(stage) && d.stage !== 'Lost' && STAGES.indexOf(d.stage) >= STAGES.indexOf(stage)
  return save(full(a), byKey.deals!, { ...(back || d.stage === stage ? {} : { stage }), ...(d.stage === 'Won' ? {} : clean) }, d.id)
}
const priceOf = (p: any) => ({ amount: p.monthly, one_time: p.one_time, ...(p.hours_week ? { service: p.hours_week >= 35 ? 'Full-time assistant' : 'Part-time assistant' } : {}) })
/** A proposal written without choosing its lead gets the lead of the deal with the same name, so calls and follow-ups find it. */
function linkLead(r: any) { if (r.lead_id) return; const L = all('SELECT DISTINCT lead_id l FROM deals WHERE LOWER(TRIM(name))=LOWER(TRIM(?)) AND lead_id IS NOT NULL AND deleted_at IS NULL', r.name); if (L.length === 1) { update('proposals', r.id, { lead_id: L[0]!.l }); r.lead_id = L[0]!.l } }
export const proposalGone = (r: any) => cancelWhere("kind='Proposal' AND proposal_id=?", r.id)
export const meetingGone = (r: any) => { cancelWhere("kind IN ('Next step','Rebook') AND meeting_id=?", r.id); dropTasks(r.id, 'confirm'); dropTasks(r.id, 'next') }
export function proposalMoved(a: Actor, r: any, o: any | null) {
  linkLead(r)
  const w = { lead_id: r.lead_id, name: r.name, owner_id: r.owner_id }, out = ['Sent', 'Waiting on decision'], changed = r.status !== o?.status
  if (changed || r.monthly !== o?.monthly || r.one_time !== o?.one_time) {
    if (out.includes(r.status)) moveDeal(a, w, 'Proposal sent', priceOf(r)); else if (r.status === 'Won') moveDeal(a, w, 'Won', priceOf(r)); else if (r.status === 'Lost' && changed) { const s = same(w); if (!one(`SELECT 1 x FROM proposals WHERE ${s.sql} AND id<>? AND status IN ('Ready','Sent','Waiting on decision','Won') AND deleted_at IS NULL`, ...s.p, r.id)) moveDeal(a, w, 'Lost', { lost_reason: r.lost_reason || 'Other' }) }
  }
  if (changed && out.includes(r.status) && r.lead_id) run("UPDATE tasks SET status='Done', done_at=?, updated_at=? WHERE about='next' AND lead_id=? AND status<>'Done' AND deleted_at IS NULL AND title LIKE 'Send a proposal%'", now(), now(), r.lead_id)
  if (!out.includes(r.status)) cancelWhere("kind='Proposal' AND proposal_id=?", r.id)
  else { if (o && (r.chase_days !== o.chase_days || r.chase_time !== o.chase_time || r.sent_on !== o.sent_on)) replan(r); chaseProposals(r.id) }
}
/** A deal that was won or lost settles the proposals that were still waiting. */
export function dealMoved(a: Actor, r: any) {
  if (!['Won', 'Lost'].includes(r.stage)) return; const s = same({ lead_id: r.lead_id, name: r.name }), open = all(`SELECT * FROM proposals WHERE ${s.sql} AND status IN ('Ready','Sent','Waiting on decision') AND deleted_at IS NULL ORDER BY COALESCE(sent_on,created_at) DESC, created_at DESC`, ...s.p)
  if (r.stage === 'Lost') { for (const p of open) save(full(a), byKey.proposals!, { status: 'Lost', lost_reason: r.lost_reason || 'Other' }, p.id); return }
  if (open[0] && !one(`SELECT 1 x FROM proposals WHERE ${s.sql} AND status='Won' AND deleted_at IS NULL`, ...s.p)) save(full(a), byKey.proposals!, { status: 'Won' }, open[0].id)
  for (const p of open.slice(1)) cancelWhere("kind='Proposal' AND proposal_id=?", p.id)
}

// ---------- proposals are followed up until there is an answer ----------
const planOf = (p: any) => { const r = chaseRules(); let days = r.days; try { days = daysFrom(p.chase_days) ?? r.days } catch { /* the usual days */ } return { days, time: p.chase_time || r.time } }
// Open proposals. The leads view is NOT joined here: in the icL workspace `leads` is a 356k-row overlay view (main.leads + icl_progress), and joining it in this once-a-minute scan made SQLite materialise the whole view and froze the single app thread for ~3s every minute. Each proposal's few lead fields are fetched by primary-key id instead, which stays on the leads index.
const OPEN = "SELECT p.* FROM proposals p WHERE p.status IN ('Sent','Waiting on decision') AND p.deleted_at IS NULL"
const withLead = (p: any) => { if (!p?.lead_id) return p; const l = one('SELECT state l_state, zip_code l_zip, town l_town, do_not_call, last_outcome, stage FROM leads WHERE id=?', p.lead_id); return l ? { ...p, ...l } : p }
const zoneFor = (p: any) => rowZone(p.lead_id && p.l_state ? { state: p.l_state, zip_code: p.l_zip, town: p.l_town } : { state: p.state, zip_code: p.zip_code, town: p.town })
const sentDay = (p: any) => p.sent_on || local(p.created_at).toISODate()!
const dueFor = (p: any, day: number, time: string, tz: string) => clock(workday(DateTime.fromISO(sentDay(p), { zone: tz }).plus({ days: day })), time)
/** Gives every proposal that is out its next follow-up. One at a time: the next one comes when the last one is done. */
export function chaseProposals(only?: string) {
  for (const p of all(OPEN + (only ? ' AND p.id=?' : ''), ...(only ? [only] : [])).map(withLead)) {
    if (p.do_not_call || p.last_outcome === 'Not interested' || ['Won', 'Lost'].includes(p.stage)) { cancelWhere("kind='Proposal' AND proposal_id=?", p.id); continue }
    const mine = all("SELECT * FROM followups WHERE proposal_id=? AND kind='Proposal' ORDER BY step", p.id); if (mine.some((f) => f.status === 'Open' && !f.deleted_at)) continue
    if (p.lead_id && one("SELECT 1 x FROM followups WHERE lead_id=? AND status='Open' AND deleted_at IS NULL", p.lead_id)) continue // Somebody already promised to call them.
    const { days, time } = planOf(p), tz = zoneFor(p), t = DateTime.now().setZone(tz), last = mine.at(-1); let step = last ? (last.step ?? 0) + 1 : 0
    while (step + 1 < days.length && dueFor(p, days[step + 1]!, time, tz) <= t) step++ // Days that passed before anybody was told are not made up for one by one.
    if (step >= days.length) continue; let due = dueFor(p, days[step]!, time, tz)
    if (due <= t) due = t < clock(t, time) && t.weekday <= 5 && !last ? clock(t, time) : DateTime.fromISO(nextWeekday(tz, time))
    addFollow(null, { due_at: iso(due), reason: `Follow up on the proposal sent ${DateTime.fromISO(sentDay(p)).toFormat('MMMM d')} (${step + 1} of ${days.length})${p.lead_id ? '' : `: ${p.name}`}`, owner_id: chaserOf(p), kind: 'Proposal', lead_id: p.lead_id, timezone: tz, proposal_id: p.id, step, notes: p.next_step })
  }
}
/** The days or the time changed, so a follow-up that is still to come moves with them. */
export function replan(p0: any) {
  const p = withLead(one(OPEN + ' AND p.id=?', p0.id)); if (!p) return; const f = one("SELECT * FROM followups WHERE proposal_id=? AND kind='Proposal' AND status='Open' AND deleted_at IS NULL AND COALESCE(tries,0)=0 AND due_at>? ORDER BY step LIMIT 1", p.id, now()); if (!f) return
  const { days, time } = planOf(p), tz = zoneFor(p), step = f.step ?? 0; if (step >= days.length) { cancelWhere('id=?', f.id); return }
  const due = dueFor(p, days[step]!, time, tz), at = due <= DateTime.now() ? nextWeekday(tz, time) : iso(due); if (at === f.due_at) return
  update('followups', f.id, { due_at: at, updated_at: now(), reason: String(f.reason).replace(/\(\d+ of \d+\)/, `(${step + 1} of ${days.length})`) }); forget(f.id); syncNext(p.lead_id)
}
/** Once for each business, because both share the settings: proposals that were already out move their deals along, the way new ones do. */
function catchUp() {
  const key = inIcl() ? 'chase_v2_icl' : 'chase_v2'; if (one('SELECT 1 x FROM settings WHERE key=?', key)) return; const u = one("SELECT * FROM users WHERE role='owner' AND status='active' ORDER BY created_at LIMIT 1"); if (!u) return
  tx(() => { for (const p of all("SELECT * FROM proposals WHERE status IN ('Sent','Waiting on decision') AND deleted_at IS NULL")) { linkLead(p); moveDeal(asActor(u), { lead_id: p.lead_id, name: p.name, owner_id: p.owner_id }, 'Proposal sent', priceOf(p)) } saveSetting(key, now()) })
}
/** Once a minute, from the reminders. */
export function chase() { catchUp(); handOver(); chaseProposals(); askToConfirm() }

// ---------- messages that are ready to send ----------
const fill = (t: string, o: Record<string, string>) => t.replace(/\{(\w+)\}/g, (m, k) => o[k] ?? m)
const first = (n?: string | null) => String(n ?? '').trim().split(/\s+/)[0] || 'there'
export function meetingMessage(a: Actor, m: any) {
  const r = chaseRules(), tz = m.timezone || E, d = DateTime.fromISO(m.starts_at).setZone(tz), n = DateTime.now().setZone(tz), day = d.hasSame(n, 'day') ? 'today' : d.hasSame(n.plus({ days: 1 }), 'day') ? 'tomorrow' : `on ${d.toFormat('cccc, MMMM d')}`
  const o = { first: first(m.contact_name), business: m.title, me: first(a.name), company: company(), day, time: `${timeIn(m.starts_at, tz)} ${zoneName(tz)}`, link: m.link ?? '' }, text = fill(r.confirm_text, o)
  return { subject: fill(r.confirm_subject, o), text: m.link && !r.confirm_text.includes('{link}') ? `${text}\n\nHere is the link to join: ${m.link}` : text, phone: m.phone, email: m.email, who: m.contact_name || m.title }
}
export function proposalMessage(a: Actor, p: any) {
  const r = chaseRules(), o = { first: first(p.contact_name), business: p.name, me: first(a.name), company: company(), sent: DateTime.fromISO(sentDay(p)).toFormat('MMMM d'), day: '', time: '', link: '' }
  return { subject: fill(r.proposal_subject, o), text: fill(r.proposal_text, o), phone: p.phone, email: p.email, who: p.contact_name || p.name }
}

export function chaseRoutes(route: Route) {
  const mine = (a: Actor, id: string) => { const m = one('SELECT * FROM meetings WHERE id=? AND deleted_at IS NULL', id); if (!m || (level(a, 'meetings') < 2 && !leaders().includes(a.userId) && m.setter_id !== a.userId && m.closer_id !== a.userId)) throw notFound('That meeting'); return m }
  route('GET', '/api/meetings/:id/message', { needs: ['meetings', 1] }, (a, q) => meetingMessage(a, mine(a, q.params.id!)))
  route('POST', '/api/meetings/:id/confirm', { needs: ['meetings', 1], about: 'Said a meeting is confirmed', kind: 'sales' }, (a, q) => {
    const m = mine(a, q.params.id!); if (!['Scheduled', 'Confirmed'].includes(m.status)) throw new AppError(409, 'status', 'This meeting is not waiting to be confirmed.')
    const r = save(full(a), byKey.meetings!, { status: 'Confirmed' }, m.id); q.note({ target: m.title, link: `/r/meetings/${m.id}` }); return { row: r }
  })
  route('POST', '/api/meetings/:id/next', { needs: ['meetings', 1], about: 'Wrote the next step after a meeting', kind: 'sales', body: Next }, (a, q) => {
    const m = mine(a, q.params.id!); if (m.status !== 'Held') throw new AppError(409, 'status', 'Mark the meeting held first.')
    const set = stepSet(q.body); checkStep({ ...m, ...set }); const r = tx(() => save(full(a), byKey.meetings!, set, m.id)); q.note({ target: `${m.title}: ${set.next_step}`, link: `/r/meetings/${m.id}` }); return { row: r }
  })
  route('GET', '/api/proposals/:id/message', { needs: ['proposals', 1] }, (a, q) => { const p = one('SELECT * FROM proposals WHERE id=? AND deleted_at IS NULL', q.params.id!); if (!p || (level(a, 'proposals') < 2 && p.owner_id !== a.userId)) throw notFound('That proposal'); return proposalMessage(a, p) })
  route('GET', '/api/chase', { needs: ['followups', 1] }, (a) => { const r = chaseRules(), name = (id: string | null) => one('SELECT name FROM users WHERE id=?', id ?? '-')?.name ?? null; return { rules: r, usual: CHASE, owner: name(firstOwner()), by: r.who === 'maker' ? null : name(active(r.who) ?? firstOwner()), people: level(a, 'followups') >= 3 ? peopleWith('followups', 1).filter((id) => id !== firstOwner()).map((id) => [id, name(id)]).sort((x, y) => String(x[1]).localeCompare(String(y[1]))) : [] } })
  route('PUT', '/api/chase', { needs: ['followups', 3], about: 'Changed how we follow up', kind: 'sales', body: z.object({ who: z.string().max(60).optional(), days: z.string().max(80), time: z.string().regex(/^\d\d:\d\d$/), tries: z.number().int().min(1).max(30), confirm: z.boolean(), confirm_subject: z.string().trim().min(2).max(200), confirm_text: z.string().trim().min(10).max(4000), proposal_subject: z.string().trim().min(2).max(200), proposal_text: z.string().trim().min(10).max(4000) }) }, (_a, q) => {
    const days = daysFrom(q.body.days); if (!days) throw new AppError(422, 'days', 'Write at least one day.'); if (q.body.time < '07:00' || q.body.time > '20:00') throw new AppError(422, 'time', 'Choose a time between 7 AM and 8 PM, their time.')
    const who = q.body.who ?? chaseRules().who; if (who && who !== 'maker' && (!active(who) || !peopleWith('followups', 1).includes(who))) throw new AppError(422, 'who', 'Choose somebody who can open Follow-ups.')
    saveSetting('chase_rules', { ...q.body, who, days }); handOver(); for (const p of all("SELECT id FROM proposals WHERE status IN ('Sent','Waiting on decision') AND deleted_at IS NULL")) replan(p); chaseProposals(); return { rules: chaseRules() }
  })
}
export const Next = z.object({ step: z.enum(NEXT_STEPS), at: z.string().datetime({ offset: true }).nullish(), note: z.string().max(3000).nullish(), lost: z.enum(LOST_REASONS).nullish() })
export const stepSet = (b: z.infer<typeof Next>) => ({ next_step: b.step, next_step_at: b.at ? new Date(b.at).toISOString() : null, next_step_note: b.note?.trim() || null, ...(b.step === 'Not interested' ? { lost_reason: b.lost || 'Other' } : {}) })
void keepHistory; void json
