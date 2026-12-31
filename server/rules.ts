import { available } from './call-work.ts'
import { closedOn } from './offdays.ts'
// What happens on its own when something is saved, plus the live naira rate and the timed reminders.
import { workspace, inIcl } from './workspace-db.ts'
import { AppError, config, log } from './config.ts'
import { all, insert, json, now, one, run, saveSetting, setting, update, uuid } from './db.ts'
import { grantsFor, peopleWith, type Actor } from './auth.ts'
import { after, before, gone, keepHistory } from './crud.ts'
import { notify, admins, owners } from './notify.ts'
import { DateTime, local, month, today, zone } from './time.ts'
import { rowZone } from './geo.ts'
import { callFirst } from './callfirst.ts'
import { bothTimes, E, NIGERIA } from '../shared/zones.ts'
import { COMPANY, INDUSTRIES, kindFor, STAGES } from '../shared/schema.ts'
import { chase, checkStep, daysFrom, dealMoved, meetingGone, meetingMoved, proposalGone, proposalMoved, stopCalling } from './chase.ts'
import { leaders, meetingHeld, meetingUnheld, remindSales } from './setters.ts'
import { reportReminders } from './setterstats.ts'
import { latePayments, weeklyReports } from './clientcare.ts'
import { vaFollows } from './approved.ts'
import { carryFrom } from './fromapplication.ts'
import { clientFrom } from './newclient.ts'
import { offerBooked } from './outbox.ts'

// ---------- dollars to naira ----------
export async function refreshRate(force = false) {
  const last = one('SELECT * FROM fx ORDER BY at DESC LIMIT 1'); if (!force && last && Date.now() - Date.parse(last.at) < 6 * 36e5) return
  const tries: [string, (j: any) => number][] = [['https://open.er-api.com/v6/latest/USD', (j) => j?.rates?.NGN], ['https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json', (j) => j?.usd?.ngn]]
  for (const [url, get] of tries) try { const r = await fetch(url, { signal: AbortSignal.timeout(12_000) }), n = Number(get(await r.json())); if (r.ok && n > 100 && n < 100_000) { run('INSERT INTO fx (day,rate,source,at) VALUES (?,?,?,?) ON CONFLICT(day) DO UPDATE SET rate=excluded.rate, source=excluded.source, at=excluded.at', today(), n, new URL(url).hostname, now()); return } } catch (e) { log('warn', 'the naira rate could not be fetched', { from: new URL(url).hostname, error: (e as Error).message }) }
}
export function rate(): { rate: number | null; live: number | null; manual: boolean; at: string | null; source: string | null } { const m = setting<number | null>('fx_manual', null), l = one('SELECT * FROM fx ORDER BY at DESC LIMIT 1'); return { rate: m ?? l?.rate ?? null, live: l?.rate ?? null, manual: m !== null, at: l?.at ?? null, source: l?.source ?? null } }
export const setRate = (n: number | null) => saveSetting('fx_manual', n)
/** What somebody earns in a month. Hourly pay is an estimate from their clients' hours. */
export function monthlyPay(s: any): { usd: number; estimated: boolean } { const R = s.pay_ngn ? rate().rate : null; if (s.pay_ngn && R) return { usd: Math.round((Number(s.pay_ngn) / R) * 100) / 100, estimated: false }; const p = Number(s.pay_usd ?? 0); if (s.pay_period === 'Weekly') return { usd: (p * 52) / 12, estimated: false }; if (s.pay_period === 'Hourly') { const h = Number(one("SELECT SUM(c.hours_month) h FROM placements p JOIN clients c ON c.id=p.client_id WHERE p.staff_id=? AND p.status IN ('Active','Trial') AND p.deleted_at IS NULL", s.id)?.h ?? 0) || 160; return { usd: p * h, estimated: true } } return { usd: p, estimated: false } }

// ---------- what saving does ----------
const nm = (t: string, id: any, c = 'name') => (id ? one(`SELECT ${c} n FROM ${t} WHERE id=?`, id)?.n ?? '' : '')
const CHANCE: Record<string, number> = { Contacted: 5, 'Decision maker reached': 10, Interested: 20, Qualified: 35, 'Meeting booked': 45, 'Proposal sent': 60, Negotiation: 75, Won: 100, Lost: 0 }
const rank = (s: string) => STAGES.indexOf(s)
/** A business on a data sheet becomes a lead once somebody has spoken to them, or once there is a meeting or a deal. */
export function makeLead(id: string | null | undefined, a: Actor | null) { if (!id) return; const l = one('SELECT lead_at FROM leads WHERE id=?', id); if (!l || l.lead_at) return; const t = now(); update('leads', id, { lead_at: t, updated_at: t }); keepHistory(a, 'leads', id, 'moved from the data sheet to leads', {}) }
/** A meeting or a callback with a business is in that business's time zone, whatever the form started with. */
function theirZone(s: any, o: any) { if (!s.lead_id || s.lead_id === o?.lead_id || (s.timezone && s.timezone !== E)) return; const l = one('SELECT state, zip_code, town FROM leads WHERE id=?', s.lead_id); if (l?.state) s.timezone = rowZone(l) }
before.followups = (a, s, o) => { callFirst(a, s, o); theirZone(s, o) }
/** A corrected address can move a business to another time zone. What is still to come with it moves along. */
after.leads = (_a, r, o) => { if (!o) return; if (r.do_not_call && !o.do_not_call) stopCalling(r.id, r.phone_norm); const was = rowZone(o), tz = rowZone(r); if (was === tz) return; run("UPDATE meetings SET timezone=? WHERE lead_id=? AND COALESCE(timezone,?)=? AND status IN ('Scheduled','Confirmed') AND deleted_at IS NULL", tz, r.id, was, was); run("UPDATE followups SET timezone=? WHERE lead_id=? AND COALESCE(timezone,?)=? AND status='Open' AND deleted_at IS NULL", tz, r.id, was, was) }
before.leads = (_a, s, o) => { if (!o?.lead_at && ((s.stage && s.stage !== 'New lead') || (!o && !s.sheet_id))) s.lead_at = now() }
/** Moves a lead forward. It never moves one backward unless it is won or lost. */
export function leadStage(id: string | null | undefined, stage: string, a: Actor | null) { if (!id) return; if (stage !== 'New lead') makeLead(id, a); const l = one('SELECT stage FROM leads WHERE id=?', id); if (!l || l.stage === stage || (!['Won', 'Lost'].includes(stage) && rank(l.stage) >= rank(stage) && l.stage !== 'Lost')) return; update('leads', id, { stage, updated_at: now() }); keepHistory(a, 'leads', id, 'changed', { stage: [l.stage, stage] }) }

before.tasks = (_a, s, o) => { if (s.status === 'Done' && o?.status !== 'Done' && (s.repeat ?? o?.repeat ?? 'Never') !== 'Never') s.__next = true; delete s.__next }
after.tasks = (a, r, o) => {
  if (r.assignee_id && r.assignee_id !== o?.assignee_id) notify(r.assignee_id, { title: o ? 'A task was passed to you' : 'New task', body: `${r.title}${r.due_on ? `, due ${r.due_on}` : ''}`, link: `/r/tasks/${r.id}`, kind: 'task', except: a.userId })
  if (r.status === 'Done' && o && o.status !== 'Done') { notify(r.created_by, { title: 'Task finished', body: `${a.name} finished "${r.title}".`, link: `/r/tasks/${r.id}`, kind: 'task', except: a.userId }); if (r.repeat && r.repeat !== 'Never') { let d = DateTime.fromISO(r.due_on || today()); const step = () => { d = r.repeat === 'Every week' ? d.plus({ weeks: 1 }) : r.repeat === 'Every month' ? d.plus({ months: 1 }) : d.plus({ days: 1 }) }; do step(); while (d.toISODate()! <= today() || (r.repeat === 'Every weekday' && d.weekday > 5)); const c = { ...r, id: uuid(), status: 'To do', due_on: d.toISODate(), created_at: now(), updated_at: now() }; insert('tasks', c) } }
}
before.staff_payments = (_a, s, o) => { const m = { ...o, ...s }; if (!m.staff_id && !m.recipient) throw new AppError(422, 'missing', 'Choose the team member, or fill in who was paid.'); if (m.staff_id && !m.recipient) s.recipient = nm('staff', m.staff_id); if (!m.rate) { s.rate = rate().rate; m.rate = s.rate }
  if (m.category === COMPANY) { if (!String(m.what_for ?? '').trim()) throw new AppError(422, 'missing', 'Write what the money was for.') } else if (m.spent_on) s.spent_on = null
  // The team is paid in naira. Dollars are kept beside it for the profit figures and are worked out when nobody typed them.
  const typed = (k: string) => s[k] !== undefined && s[k] !== null && s[k] !== ''
  if (!typed('amount_usd') && typed('amount_ngn') && m.rate && (!o || Number(s.amount_ngn) !== Number(o.amount_ngn))) { s.amount_usd = Math.round((Number(s.amount_ngn) / m.rate) * 100) / 100; m.amount_usd = s.amount_usd }
  if (m.amount_usd === null || m.amount_usd === undefined || m.amount_usd === '') throw new AppError(422, 'missing', typed('amount_ngn') ? 'Set the naira rate on Team members first.' : 'Write how much was paid.')
  if (m.amount_usd !== null && m.rate && (!('amount_ngn' in s) || !s.amount_ngn) && (!o || 'amount_usd' in s || 'rate' in s)) s.amount_ngn = Math.round(m.amount_usd * m.rate) }
after.staff_payments = (a, r, o) => { if (o) return
  // The owner hears about every payment that is logged, whoever logged it, their own too (Ola, December 31, 2026). Commissions that are paid land here as well.
  const boss = owners(), to = r.staff_id ? one('SELECT user_id FROM staff WHERE id=?', r.staff_id)?.user_id : null, day = DateTime.fromISO(r.paid_on)
  notify(boss, { title: `${r.category === 'Commission' ? 'Commission paid' : 'Payment logged'}: ₦${Number(r.amount_ngn).toLocaleString('en-US')}`, body: `${r.category === COMPANY ? `Company work: ${r.what_for}. Sent to ${r.recipient}` : `${r.category} for ${r.recipient}`}${day.isValid ? `, paid ${day.toFormat('LLL d')}` : ''}. Logged by ${a.name}.`, link: `/r/staff_payments/${r.id}`, kind: 'money' })
  if (to && !boss.includes(to)) notify(to, { title: r.category === COMPANY ? 'Money was sent to you for company work' : 'A payment was sent to you', body: r.category === COMPANY ? `${r.what_for}, sent ${r.paid_on}` : `${r.category}, paid ${r.paid_on}`, link: `/r/staff_payments/${r.id}`, kind: 'money', except: a.userId }) }
before.client_payments = (_a, s, o) => { const m = { ...o, ...s }; if (one('SELECT 1 x FROM client_payments WHERE client_id=? AND month=? AND id<>? AND deleted_at IS NULL', m.client_id, m.month, o?.id ?? '')) throw new AppError(409, 'exists', 'That client already has a payment line for that month. Open it instead.'); if ((s.actual !== undefined && s.status === undefined && m.status !== 'Refunded') || (!o && s.actual && s.status === 'Not paid')) s.status = Number(s.actual ?? 0) >= Number(m.expected) && Number(m.expected) > 0 ? 'Paid' : Number(s.actual ?? 0) > 0 ? 'Part paid' : 'Not paid'; if (s.status === 'Paid') { if (!m.actual) s.actual = m.expected; if (!m.paid_on) s.paid_on = today() } }
before.deals = (_a, s, o) => { if (s.stage && s.stage !== o?.stage && (s.probability === undefined || (!o && s.probability === null))) s.probability = CHANCE[s.stage]; if (s.stage === 'Lost' && !(s.lost_reason ?? o?.lost_reason)) s.lost_reason = 'Other' }
after.deals = (a, r, o) => { if (r.stage === o?.stage) return; leadStage(r.lead_id, r.stage, a); if (r.stage === 'Won') clientFrom(a, r as any); dealMoved(a, r) }
before.meetings = (_a,s,o) => {
  theirZone(s,o)
  const m={...o,...s}
  if(m.closer_id && m.starts_at && ['Scheduled','Confirmed'].includes(m.status || 'Scheduled') &&
    !available(m.closer_id,m.starts_at,m.minutes||30,o?.id)) throw new AppError(409,'overlap','This closer already has a meeting. Choose another time or closer.')
  if (['next_step','next_step_at','next_step_note'].some(k => k in s && (s[k] ?? null) !== (o?.[k] ?? null))) checkStep(m)
}
after.meetings = (a, r, o) => { if (o && r.status !== o.status) { if (r.status === 'Held') meetingHeld(a, r); else if (o.status === 'Held') meetingUnheld(r) } if (!o) { leadStage(r.lead_id, 'Meeting booked', a); notify([r.closer_id, ...leaders(), ...peopleWith('meetings', 4)], { title: 'Meeting booked', body: (tz) => `${r.title}, ${bothTimes(r.starts_at, tz, r.timezone, true)}`, link: `/r/meetings/${r.id}`, kind: 'sales', except: a.userId }) } else { if (r.status !== o.status && ['Not held', 'Canceled', 'Held'].includes(r.status)) notify([r.setter_id, r.closer_id], { title: `Meeting ${r.status.toLowerCase()}`, body: r.title, link: `/r/meetings/${r.id}`, kind: 'sales', except: a.userId }); if (r.starts_at !== o.starts_at) { run("DELETE FROM reminders WHERE key LIKE ?", `meet:${r.id}:%`); notify([r.setter_id, r.closer_id], { title: 'Meeting moved', body: (tz) => `${r.title}, now ${bothTimes(r.starts_at, tz, r.timezone, true)}`, link: `/r/meetings/${r.id}`, kind: 'sales', except: a.userId }) } } meetingMoved(a, r, o); if (!o) offerBooked(a, r) }
after.followups = (a, r, o) => { if (r.lead_id) { const n = one("SELECT MIN(due_at) d FROM followups WHERE lead_id=? AND status='Open' AND deleted_at IS NULL", r.lead_id)?.d; update('leads', r.lead_id, { next_call_at: n ?? null }) } if (o && r.due_at !== o.due_at) run('DELETE FROM reminders WHERE key LIKE ?', `follow:${r.id}:%`); if (r.owner_id !== (o?.owner_id ?? a.userId)) notify(r.owner_id, { title: 'A follow-up was given to you', body: r.reason, link: '/r/followups', kind: 'sales', except: a.userId }) }
after.complaints = (a, r, o) => { const c = nm('clients', r.client_id); if (!o) notify([r.owner_id, ...peopleWith('complaints', 3)], { title: `${r.severity === 'High' ? 'Serious complaint' : 'New complaint'}: ${c}`, body: `${r.kind}. ${r.description}`, link: `/r/complaints/${r.id}`, kind: 'ops', except: a.userId }); else if (r.owner_id && r.owner_id !== o.owner_id) notify(r.owner_id, { title: 'A complaint was given to you', body: `${c}: ${r.kind}`, link: `/r/complaints/${r.id}`, kind: 'ops', except: a.userId }) }
before.complaints = (_a, s, o) => { if (s.status === 'Resolved' && !(s.resolution ?? o?.resolution)) throw new AppError(422, 'resolution', 'Write how it was resolved before closing it.') }
after.misconduct = (a, r, o) => { if (!o) notify(admins(), { title: 'Misconduct recorded', body: `${nm('staff', r.staff_id)}: ${r.kind}. ${r.action}`, link: `/r/misconduct/${r.id}`, kind: 'people', except: a.userId }) }
after.coaching = (a, r, o) => { if (!o) notify(r.user_id, { title: 'New coaching note', body: `${r.skill}: ${r.target}`, link: `/r/coaching/${r.id}`, kind: 'sales', except: a.userId }); else if (r.reply && r.reply !== o.reply) notify(r.created_by, { title: 'Coaching reply', body: `${a.name}: ${r.reply}`, link: `/r/coaching/${r.id}`, kind: 'sales', except: a.userId }) }
before.daily_reports = (_a, s, o) => { const m = { ...o, ...s }; if (one('SELECT 1 x FROM daily_reports WHERE user_id=? AND report_date=? AND id<>? AND deleted_at IS NULL', m.user_id, m.report_date, o?.id ?? '')) throw new AppError(409, 'exists', 'A report for that day was already sent. Open it to change it.'); if (m.report_date > today()) throw new AppError(422, 'date', 'A report cannot be for a future day.') }
before.worklogs = (a, s, o) => { if (s.status === 'Approved' && a.grants.worklog < 2) throw new AppError(403, 'not_allowed', 'A manager approves work entries.'); if (o?.status === 'Approved' && a.grants.worklog < 2) throw new AppError(409, 'approved', 'This entry is already approved. Ask a manager to change it.'); const h = s.hours; if (h !== undefined && h !== null && (h < 0 || h > 24)) throw new AppError(422, 'hours', 'Hours must be between 0 and 24.') }
after.worklogs = (a, r, o) => { const u = one('SELECT user_id FROM staff WHERE id=?', r.staff_id)?.user_id; if (o && r.status !== o.status && r.status !== 'Submitted') notify(u, { title: r.status === 'Approved' ? 'Work approved' : 'Work entry needs changes', body: `${r.work_date}: ${r.summary ?? ''}`, link: `/r/worklogs/${r.id}`, kind: 'task', except: a.userId }); if (r.blockers && r.blockers !== o?.blockers) notify(peopleWith('worklog', 3), { title: `${nm('staff', r.staff_id)} needs help`, body: r.blockers, link: `/r/worklogs/${r.id}`, kind: 'ops', except: a.userId }) }
/** Assistants without a client are free again. */
export const freeStaff = (id: string | null | undefined) => { if (id && !one("SELECT 1 x FROM placements WHERE staff_id=? AND status IN ('Active','Trial') AND deleted_at IS NULL", id)) run("UPDATE staff SET status='Available', updated_at=? WHERE id=? AND status='Working' AND kind='Virtual assistant'", now(), id) }
gone.placements = (_a, r) => { freeStaff(r.staff_id); vaFollows(r.staff_id) }; gone.meetings = (_a, r) => { meetingGone(r) }; gone.proposals = (_a, r) => { proposalGone(r) }
after.placements = (a, r, o) => { if (o && o.staff_id !== r.staff_id) { freeStaff(o.staff_id); vaFollows(o.staff_id) } vaFollows(r.staff_id); const live = ['Active', 'Trial'].includes(r.status); if (live) { run("UPDATE staff SET status='Working', updated_at=? WHERE id=? AND status IN ('Available','Training')", now(), r.staff_id); run("UPDATE clients SET status='Active', updated_at=? WHERE id=? AND status='Onboarding'", now(), r.client_id) } else if (o && ['Active', 'Trial'].includes(o.status)) freeStaff(r.staff_id); if (!o) notify(one('SELECT user_id FROM staff WHERE id=?', r.staff_id)?.user_id, { title: 'You have a new client', body: `${nm('clients', r.client_id)}, starting ${r.start_date ?? 'soon'}`, link: '/', kind: 'ops', except: a.userId }) }
before.proposals = (_a, s, o) => { const m = { ...o, ...s }; if (m.hours_week && m.rate && !('monthly' in s && s.monthly) && ('hours_week' in s || 'rate' in s)) s.monthly = Math.round(((m.hours_week * 52) / 12) * m.rate * 100) / 100; if (s.status === 'Sent' && !m.sent_on) s.sent_on = today(); if ('chase_days' in s) s.chase_days = daysFrom(s.chase_days)?.join(', ') ?? null }
after.proposals = (a, r, o) => { if (r.status !== o?.status && r.status === 'Sent') leadStage(r.lead_id, 'Proposal sent', a); if (r.lead_id && r.monthly && (r.status === 'Won' || r.monthly !== o?.monthly)) run("UPDATE deals SET amount=?, updated_at=? WHERE lead_id=? AND deleted_at IS NULL AND stage NOT IN ('Won','Lost') AND (amount IS NULL OR amount=0 OR amount=?)", r.monthly, now(), r.lead_id, o?.monthly ?? 0); if (r.lead_id && r.monthly && r.status === 'Won') run('UPDATE clients SET monthly_fee=?, updated_at=? WHERE lead_id=? AND deleted_at IS NULL AND (monthly_fee IS NULL OR monthly_fee=0)', r.monthly, now(), r.lead_id); proposalMoved(a, r, o) }
/** A rating is a whole number from 1 to 10. Whoever gives it is written down with the day. Ratings from the old sheet stay as they were until somebody changes them. */
before.applicants = (a, s, o) => {
  if (s.stage === 'Approved' && o?.stage !== 'Approved' && !one('SELECT 1 x FROM approved_vas WHERE applicant_id=? AND deleted_at IS NULL', o?.id ?? '-')) throw new AppError(409, 'approve', 'Open their application and press "Move to Approved VAs". Their stage changes by itself.')
  if (!('review' in s) && !('review_why' in s)) return; if (typeof s.review_why === 'string') s.review_why = s.review_why.trim().slice(0, 2000) || null
  const was = o?.review ?? null, is = 'review' in s ? s.review ?? null : was
  if (is !== was && is !== null && !(Number.isInteger(is) && is >= 1 && is <= 10)) throw new AppError(422, 'rating', 'Choose a rating from 1 to 10.')
  if (is === null && was !== null) Object.assign(s, { review_why: null, review_by: null, review_on: null })
  else if (is !== null && (is !== was || ('review_why' in s && (s.review_why ?? null) !== (o?.review_why ?? null)))) Object.assign(s, { review_by: a.name, review_on: today() })
}
after.applicants = (a, r, o) => {
  if (o) carryFrom(r.id, a)
  if (o && r.name !== o.name) run('UPDATE interviews SET name=? WHERE applicant_id=?', r.name, r.id)
  if (['Interviewed', 'Skills test', 'Hired'].includes(r.stage) && r.stage !== o?.stage && !String(r.interview ?? '').startsWith('Interviewed')) update('applicants', r.id, { interview: r.stage === 'Interviewed' ? 'Interviewed: no decision yet' : 'Interviewed: moving forward' })
  if (r.stage === 'Hired' && o?.stage !== 'Hired' && !r.staff_id) { const id = uuid(), has = new Set(['name', 'phone', 'whatsapp', 'email', 'gender', 'birthday', 'address', 'city', 'state', 'country', 'skills', 'internet', 'power', 'computer', 'lat', 'lon']); insert('staff', { id, ...Object.fromEntries(Object.entries(r).filter(([k]) => has.has(k))), kind: kindFor(r.position), tier: 'Agent', job_title: r.position || 'Virtual assistant', status: 'Training', start_date: today(), applicant_id: r.id, created_at: now(), updated_at: now(), created_by: a.userId } as any); update('applicants', r.id, { staff_id: id }); run("UPDATE files SET resource=resource WHERE id=''"); notify([...peopleWith('staff', 3)], { title: 'New hire', body: `${r.name} was added to staff.`, link: `/r/staff/${id}`, kind: 'people', except: a.userId }) }
  if (r.interview_at && r.interview_at !== o?.interview_at) { if (r.stage === 'New' || r.stage === 'Shortlisted') update('applicants', r.id, { stage: 'Interview scheduled' }); notify(r.interviewer_id, { title: 'Interview scheduled', body: (tz) => `${r.name}, ${bothTimes(r.interview_at, tz, NIGERIA, true)}`, link: `/r/applicants/${r.id}`, kind: 'people', except: a.userId }) }
}
before.campaigns = (a, s, o) => { const m = { ...o, ...s }; const many = Array.isArray(s.sheets) ? s.sheets : json<string[]>(m.sheets, []); if (!m.sheet_id && many.length) { s.sheet_id = many[0]; m.sheet_id = many[0] } if (m.status === 'Running' && !m.sheet_id) throw new AppError(422, 'sheet', 'Choose a data sheet before starting the campaign.'); void a }

// ---------- reminders, checked once a minute ----------
export function remind() {
  if (!inIcl()) workspace.run('icl', remind)
  const t = now(), soon = (m: number) => new Date(Date.now() + m * 60_000).toISOString(), ago = (m: number) => soon(-m), L = local(), d = today()
  remindSales(); chase()
  if (!inIcl()) for (const a of all("SELECT * FROM applicants WHERE stage='Interview scheduled' AND deleted_at IS NULL AND interview_at>? AND interview_at<=?", t, soon(30))) notify(a.interviewer_id, { title: 'Interview in 30 minutes', body: a.name, link: `/r/applicants/${a.id}`, kind: 'people', once: `interview:${a.id}:${a.interview_at}` })
  if (L.hour >= 8) { for (const x of all("SELECT * FROM tasks WHERE status<>'Done' AND deleted_at IS NULL AND due_on=?", d)) notify(x.assignee_id, { title: 'Due today', body: x.title, link: `/r/tasks/${x.id}`, kind: 'task', once: `task:${x.id}:${d}` }); for (const x of all("SELECT * FROM tasks WHERE status<>'Done' AND deleted_at IS NULL AND due_on=?", L.minus({ days: 1 }).toISODate())) notify([x.assignee_id, x.created_by], { title: 'Task is late', body: x.title, link: `/r/tasks/${x.id}`, kind: 'task', once: `task:${x.id}:late` }) }
  if (inIcl()) return
  weeklyReports()
  if (L.hour >= 9) { latePayments(d); for (const s of all("SELECT id, name FROM staff WHERE SUBSTR(birthday,6)=? AND status<>'Former' AND deleted_at IS NULL", d.slice(5))) notify(peopleWith('staff', 3), { title: 'Birthday today', body: `Wish ${s.name} a happy birthday.`, link: `/r/staff/${s.id}`, kind: 'people', once: `bday:${s.id}:${d}` }) }
  reportReminders()
  if (L.weekday <= 5 && L.hour === 17 && L.minute >= 30 && !closedOn(d)) for (const u of all("SELECT * FROM users WHERE status='active' AND role<>'owner'")) if (grantsFor(u as any).reports >= 1 && !one('SELECT 1 x FROM daily_reports WHERE user_id=? AND report_date=? AND deleted_at IS NULL', u.id, d)) notify(u.id, { title: 'Send your daily report', body: 'It takes about two minutes.', link: '/team/reports', kind: 'task', once: `report:${d}` })
  for (const c of all('SELECT c.*, s.name FROM clock c LEFT JOIN staff s ON s.id=c.staff_id WHERE c.ended_at IS NULL AND COALESCE(c.calling,0)=0 AND c.started_at<?', ago(60 * 12))) notify([c.user_id, ...peopleWith('worklog', 3)], { title: 'Still clocked in after 12 hours', body: c.name ?? 'Assistant', link: '/ops/worklog', kind: 'ops', once: `clock:${c.id}` })
  if (L.hour === 3) { run('DELETE FROM usage_limits WHERE reset_at<?', t); run('DELETE FROM sessions WHERE expires_at<?', t); run('DELETE FROM notifications WHERE at<?', ago(60 * 24 * 90)) }
}
void month; void config
