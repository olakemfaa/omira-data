// Reminders to the person we are meeting: an email, a text or both, at the times an admin chose before every meeting.
// Nobody has to press anything. Every one is written down in the outbox, and the same reminder never goes twice.
import { z } from 'zod'
import { AppError } from './config.ts'
import { all, one, run, saveSetting, setting, update, now } from './db.ts'
import { level, type Actor } from './auth.ts'
import { company } from './chase.ts'
import { getRow } from './crud.ts'
import type { Route } from './http.ts'
import { notify } from './notify.ts'
import { dayWord, deliver, fillOut, first, leadOf, offer, oneEmail, smsNow, smsReady, stopped, usualLink, where } from './outbox.ts'
import { accountOf, biz, own, post, why } from './senders.ts'
import { DateTime } from './time.ts'
import { workspace } from './workspace-db.ts'
import { byKey } from '../shared/schema.ts'
import { agoWords, MAX_STEPS, REMIND, type RemindRules, type Step } from '../shared/reminders.ts'
import { E, timeIn, zoneName } from '../shared/zones.ts'

export const remindRules = (): RemindRules => ({ ...REMIND, ...setting<Partial<RemindRules>>(own('meeting_reminders'), {}), link: usualLink() })
const OPEN = "status IN ('Scheduled','Confirmed') AND deleted_at IS NULL", CHANNELS = ['email', 'text'] as const
type Channel = (typeof CHANNELS)[number]

// ---------- when ----------
/** A reminder that is late, because the app was off or the switch was just turned on, still goes for a while. After that it would only confuse them. */
const grace = (min: number) => Math.min(min / 2, 180) * 60_000
type Fate = 'later' | 'now' | 'missed' | 'booked after'
export function fateOf(m: { starts_at: string; created_at: string }, min: number, t = Date.now()): Fate {
  const due = Date.parse(m.starts_at) - min * 60_000
  return due > t ? 'later' : Date.parse(m.created_at) >= due ? 'booked after' : t - due > grace(min) || Date.parse(m.starts_at) <= t ? 'missed' : 'now'
}
/** The time of the meeting is part of the key, so a meeting that moves gets its reminders again. */
const keyOf = (m: any, min: number) => `${m.starts_at}|${min}`

// ---------- who and what ----------
/** Whoever holds the meeting, or else whoever booked it. Somebody with their own mailbox comes first. */
function senderOf(m: any) {
  const L = [m.closer_id, m.setter_id].map((id) => (id ? one("SELECT id, name FROM users WHERE id=? AND status='active'", id) : null)).filter(Boolean) as { id: string; name: string }[]
  return L.find((u) => accountOf(u.id)?.userId === u.id) ?? L[0] ?? (one("SELECT id, name FROM users WHERE role='owner' AND status='active' ORDER BY created_at LIMIT 1") as { id: string; name: string } | null)
}
const reach = (m: any) => { const l = leadOf(m.lead_id); return { lead: l, email: oneEmail(m.email || l?.email), phone: String(m.phone || l?.phone || '') } }
export function words(name: string, m: any, r = remindRules(), t = DateTime.now()) {
  const tz = m.timezone || E, d = DateTime.fromISO(m.starts_at).setZone(tz), w = where(m, true)
  const o = { first: first(m.contact_name), business: m.title ?? '', me: first(name), company: company(), day: dayWord(d, t.setZone(tz)), date: d.toFormat('cccc, MMMM d'), time: `${timeIn(m.starts_at, tz)} ${zoneName(tz)}`, where: w, link: /^Join here/.test(w) ? w : '' }
  return { subject: fillOut(r.subject, o), text: fillOut(r.text, o), sms: fillOut(r.sms, o) }
}

// ---------- sending ----------
async function send(m: any, s: Step, ch: Channel, have: any) {
  const u = senderOf(m), to = reach(m), acc = accountOf(u?.id), what = agoWords(s.minutes)
  const no = to.lead?.do_not_call ? 'This business is marked Do not call' : ch === 'email' ? (!to.email ? 'There is no email address for them yet' : stopped(to.email) ? 'They asked us to stop writing to them' : !acc ? 'No email is connected, so it could not go' : '')
    : !/^1?[2-9]\d{9}$/.test(to.phone.replace(/\D/g, '')) ? 'There is no complete U.S. phone number for them yet' : !(await smsReady()) ? 'Texts are not connected yet, so it could not go' : ''
  const id = have?.id ?? offer({ kind: 'reminder', channel: ch, meeting_id: m.id, lead_id: m.lead_id ?? null, user_id: u?.id ?? null, to_name: m.contact_name ?? null, to_addr: (ch === 'email' ? to.email : to.phone) || null, auto: 1, step: keyOf(m, s.minutes) })
  const tell = (reason: string) => notify([m.closer_id, m.setter_id], { title: 'A meeting reminder did not go', body: `${m.title}, ${what} before: ${reason}. Remind them yourself.`, link: `/r/meetings/${m.id}`, kind: 'sales', once: `noremind:${m.id}:${m.starts_at}:${ch}` })
  if (no) { update('outbox', id, { state: 'skipped', error: no, updated_at: now() }); if (!to.lead?.do_not_call) tell(no); return false }
  const x = words(u?.name ?? '', m)
  if (ch === 'email') { try { await deliver(null, id, { to: to.email, subject: x.subject, text: x.text, who: first(u?.name) }) } catch (e: any) { tell(String(e?.message ?? 'It could not be sent').replace(/\.$/, '')); return false } }
  else { const r = await smsNow(id, to.phone, x.sms); if (!r.ok) { tell(r.error!.replace(/\.$/, '')); return false } }
  if (/zoom/i.test(m.mode || 'Zoom') && !m.link && !usualLink()) notify([m.closer_id, m.setter_id], { title: 'This meeting has no link yet', body: `${m.title}: they were just reminded, and they will need the link to join.`, link: `/r/meetings/${m.id}`, kind: 'sales', once: `nolink:${m.id}` })
  return true
}
let busy = false
/** Once a minute, for both businesses. Returns how many went. */
export async function sendReminders(): Promise<number> {
  if (busy) return 0; busy = true; let n = 0
  try { for (const w of ['omira', 'icl'] as const) await workspace.run(w, async () => {
    const r = remindRules(); if (!r.on || !r.steps.length) return; const far = Math.max(...r.steps.map((s) => s.minutes))
    for (const m of all(`SELECT * FROM meetings WHERE ${OPEN} AND COALESCE(no_remind,0)=0 AND starts_at>? AND starts_at<=? ORDER BY starts_at LIMIT 200`, now(), new Date(Date.now() + far * 60_000).toISOString())) for (const ch of CHANNELS) {
      // When two are due at once, only the one closest to the meeting goes.
      const s = r.steps.filter((x) => x[ch] && fateOf(m as any, x.minutes) === 'now').sort((x, y) => x.minutes - y.minutes)[0]; if (!s) continue
      const have = one("SELECT * FROM outbox WHERE kind='reminder' AND meeting_id=? AND channel=? AND step=? ORDER BY created_at DESC LIMIT 1", m.id, ch, keyOf(m, s.minutes))
      if (have && have.state !== 'draft' && !(have.state === 'failed' && /could not be reached/.test(have.error ?? ''))) continue
      // The meeting may have been called off while an earlier message was going out.
      const fresh = one(`SELECT * FROM meetings WHERE id=? AND ${OPEN}`, m.id); if (!fresh || fresh.starts_at !== m.starts_at || fresh.no_remind) continue
      if (await send(fresh, s, ch, have)) n++
    }
  }) } finally { busy = false }
  return n
}

// ---------- what the screens show ----------
/** Every reminder of one meeting: when it goes, and what happened to it. */
function planOf(m: any, r = remindRules()) {
  const sent = all("SELECT id, channel, step, state, sent_at, error, to_addr FROM outbox WHERE kind='reminder' AND meeting_id=? ORDER BY created_at", m.id)
  return [...r.steps].sort((x, y) => y.minutes - x.minutes).flatMap((s) => CHANNELS.filter((ch) => s[ch] || sent.some((o) => o.channel === ch && o.step === keyOf(m, s.minutes))).map((ch) => {
    const o = sent.filter((x) => x.channel === ch && x.step === keyOf(m, s.minutes)).pop()
    return { minutes: s.minutes, before: agoWords(s.minutes), channel: ch, at: new Date(Date.parse(m.starts_at) - s.minutes * 60_000).toISOString(), state: o ? o.state : fateOf(m, s.minutes), sent_at: o?.sent_at ?? null, note: o?.error ?? null }
  }))
}
async function ofMeeting(a: Actor, m: any) {
  const r = remindRules(), to = reach(m), u = senderOf(m); let edit = true; try { getRow(a, byKey.meetings!, m.id, true) } catch { edit = false }
  return { on: r.on, off: !!m.no_remind, edit, rules: level(a, 'outbox') >= 3, email: to.email, phone: to.phone, mailbox: !!accountOf(u?.id), texts: await smsReady(), from: accountOf(u?.id)?.from ?? null, link: m.link || usualLink() || null, blocked: !!to.lead?.do_not_call, plan: planOf(m, r) }
}
/** Meetings that got a reminder against those that did not: how many of each really happened. */
function heldAfter() {
  const L = all("SELECT m.status, EXISTS(SELECT 1 FROM outbox o WHERE o.meeting_id=m.id AND o.kind='reminder' AND o.state='sent') r FROM meetings m WHERE m.deleted_at IS NULL AND m.status IN ('Held','Not held') AND m.starts_at>?", new Date(Date.now() - 180 * 864e5).toISOString())
  const of = (r: number) => { const x = L.filter((m) => Number(m.r) === r); return { total: x.length, held: x.filter((m) => m.status === 'Held').length } }
  return { reminded: of(1), not: of(0) }
}
async function view(a: Actor) {
  const r = remindRules(), mine = level(a, 'outbox') < 2 && level(a, 'meetings') < 2, far = new Date(Date.now() + 30 * 864e5).toISOString()
  const next = !r.on ? [] : all(`SELECT * FROM meetings WHERE ${OPEN} AND COALESCE(no_remind,0)=0 AND starts_at>? AND starts_at<? ${mine ? 'AND (setter_id=? OR closer_id=?)' : ''} ORDER BY starts_at LIMIT 60`, now(), far, ...(mine ? [a.userId, a.userId] : [])).flatMap((m) => planOf(m, r).filter((p) => p.state === 'later').map((p) => ({ ...p, id: m.id, title: m.title, tz: m.timezone || E }))).sort((x, y) => x.at.localeCompare(y.at)).slice(0, 12)
  return { rules: r, usual: REMIND, edit: level(a, 'outbox') >= 3, mailbox: !!accountOf(a.userId) || !!one('SELECT 1 x FROM mail_accounts WHERE workspace=? LIMIT 1', biz()), texts: await smsReady(), next, held: heldAfter() }
}
const example = (a: Actor) => { const d = DateTime.now().setZone(E).plus({ days: 1 }).set({ hour: 14, minute: 0, second: 0, millisecond: 0 }); return { title: 'Example Cleaning', contact_name: 'Pat Example', starts_at: d.toUTC().toISO(), timezone: E, mode: 'Zoom', link: '', closer_id: a.userId } }

export function meetRemindRoutes(route: Route) {
  const Step1 = z.object({ minutes: z.number().int().min(5, 'The shortest reminder is 5 minutes before.').max(30 * 1440, 'The longest reminder is 30 days before.'), email: z.boolean(), text: z.boolean() }).refine((s) => s.email || s.text, 'Choose email, text or both for every reminder.')
  const Rules = z.object({ on: z.boolean(), steps: z.array(Step1).min(1, 'Add at least one reminder.').max(MAX_STEPS, `Use up to ${MAX_STEPS} reminders.`), subject: z.string().trim().min(2).max(200), text: z.string().trim().min(20, 'Write a little more in the email.').max(6000), sms: z.string().trim().min(10, 'Write a little more in the text.').max(480, 'Keep the text under 480 letters.'), link: z.string().trim().max(500).refine((v) => !v || /^https:\/\/[^\s]+$/.test(v), 'The meeting link starts with https://') }).partial()
  route('GET', '/api/meeting-reminders', { needs: ['outbox', 1] }, (a) => view(a))
  route('PATCH', '/api/meeting-reminders', { needs: ['outbox', 3], about: 'Changed the meeting reminders', kind: 'sales', body: Rules }, async (a, q) => {
    const { link, steps, ...rest } = q.body; if (steps && new Set(steps.map((s: Step) => s.minutes)).size !== steps.length) throw new AppError(422, 'twice', 'Two reminders have the same time. Change one of them.')
    if (link !== undefined) saveSetting(own('meeting_link'), link || null)
    saveSetting(own('meeting_reminders'), { ...setting<any>(own('meeting_reminders'), {}), ...rest, ...(steps ? { steps: [...steps].sort((x, y) => y.minutes - x.minutes) } : {}) })
    q.note({ detail: { on: remindRules().on, steps: remindRules().steps } }); return view(a)
  })
  // How it looks, with a made-up meeting tomorrow at 2 PM.
  route('POST', '/api/meeting-reminders/preview', { needs: ['outbox', 1], quiet: true, body: Rules }, (a, q) => words(a.name, { ...example(a), link: q.body.link ?? usualLink() }, { ...remindRules(), ...q.body }))
  route('POST', '/api/meeting-reminders/test', { needs: ['outbox', 3], limit: 5, about: 'Sent a sample reminder to themselves', kind: 'sales' }, async (a) => {
    const acc = accountOf(a.userId); if (!acc) throw new AppError(409, 'no_mail', 'Connect an email first. Then you can send yourself a sample.'); const x = words(a.name, example(a))
    try { await post(acc, { to: a.email, subject: `Sample: ${x.subject}`, text: x.text, who: first(a.name) }) } catch (e) { throw new AppError(502, 'not_sent', why(e, acc)) } return { to: a.email }
  })
  route('GET', '/api/meetings/:id/reminders', { needs: ['meetings', 1] }, (a, q) => ofMeeting(a, getRow(a, byKey.meetings!, q.params.id!)))
  route('POST', '/api/meetings/:id/reminders', { needs: ['meetings', 1], about: 'Turned the reminders of a meeting on or off', kind: 'sales', body: z.object({ off: z.boolean() }) }, (a, q) => { const m = getRow(a, byKey.meetings!, q.params.id!, true); run('UPDATE meetings SET no_remind=?, updated_at=? WHERE id=?', q.body.off ? 1 : 0, now(), m.id); q.note({ target: m.title, detail: { off: q.body.off } }); return ofMeeting(a, { ...m, no_remind: q.body.off ? 1 : 0 }) })
}
