import { biz } from './senders.ts'
// Appointment setters: reminders nobody can miss (the scoreboard is in setterstats.ts),
// and commissions paid on meetings that were held (₦15,000 to the setter who booked it, ₦5,000 to the setter leader).
import { z } from 'zod'
import { PAID_NGN } from './commissionpaid.ts'
import { AppError, notFound } from './config.ts'
import { all, count, insert, json, now, one, run, saveSetting, setting, tx, update, uuid } from './db.ts'
import { level, peopleWith, type Actor } from './auth.ts'
import { store } from './files.ts'
import { byKey, LEADER_BADGE } from '../shared/schema.ts'
import { keepHistory, save, scope } from './crud.ts'
import type { Route } from './http.ts'
import { notify, owners } from './notify.ts'
import { userZone, DateTime, local, period, today } from './time.ts'
import { rowZone } from './geo.ts'
import { bothTimes, E, timeIn, zoneName } from '../shared/zones.ts'
import { inIcl } from './workspace-db.ts'
import { mustCall } from './callfirst.ts'
import { chaseRoutes, confirmDue } from './chase.ts'

// ---------- who is who ----------
/** Everyone with the setter leader badge. */
export const leaders = (): string[] => all("SELECT DISTINCT u.id FROM users u JOIN staff s ON s.user_id=u.id AND s.deleted_at IS NULL WHERE u.status='active' AND s.badge=?", LEADER_BADGE).map((x) => x.id as string)
/** The people who must hear about every meeting and every late callback: the setter leaders and whoever runs sales in full (the admins). */
const bosses = () => [...new Set([...leaders(), ...peopleWith('meetings', 4)])]
export const payRules = () => { const leaderId = setting<string | null>('commission_leader_id', null); return { setter: Number(setting('commission_setter', 15000)), leader: Number(setting('commission_leader', 5000)), leaderId: leaderId && one("SELECT 1 x FROM users WHERE id=? AND status='active'", leaderId) ? leaderId : leaders()[0] ?? null } }
const endOf = (m: any) => Date.parse(m.starts_at) + (Number(m.minutes) || 30) * 60_000
/** A meeting's time for a notification: first in the time zone of the person who gets it, then in the prospect's. */
const meetTime = (m: any, mine: string) => bothTimes(m.starts_at, mine, m.timezone || E)

// ---------- commissions ----------
/** A meeting was marked held: the setter who booked it and the setter leader each earn their commission, once. */
export function meetingHeld(a: Actor, m: any) {
  if (inIcl() || !m.setter_id) return
  const r = payRules(), d = local(m.starts_at).toISODate()!, t = now()
  const give = (user: string | null, kind: string, amount: number) => { if (!user || !(amount > 0) || one('SELECT 1 x FROM commissions WHERE meeting_id=? AND kind=? AND deleted_at IS NULL', m.id, kind)) return false; insert('commissions', { id: uuid(), meeting_id: m.id, user_id: user, kind, amount, month: d.slice(0, 7), held_on: d, title: m.title, status: 'Unpaid', marked_by: a.userId, created_at: t }); return true }
  if (give(m.setter_id, 'Booked the meeting', r.setter)) { const led = r.leaderId !== m.setter_id && give(r.leaderId, 'Setter leader', r.leader), naira = (n: number) => '₦' + n.toLocaleString('en-US'), who = (id: string | null) => one('SELECT name FROM users WHERE id=?', id)?.name ?? 'somebody';
    notify(owners(), { title: `Commission logged: ${naira(r.setter + (led ? r.leader : 0))}`, body: `${m.title}. ${naira(r.setter)} for ${who(m.setter_id)}${led ? ` and ${naira(r.leader)} for ${who(r.leaderId)}` : ''}. Marked held by ${a.name}.`, link: '/sales/commissions', kind: 'money' })
    /* Ola, December 20, 2026: the leader's share comes only from other setters' meetings. */ notify(m.setter_id, { title: 'Meeting held: commission earned', body: `${m.title}. ₦${r.setter.toLocaleString('en-US')} added for you.`, link: `/r/meetings/${m.id}`, kind: 'sales', except: a.userId }) }
}
/** The meeting is no longer marked held: unpaid commissions for it go away; paid ones stay, with a note. */
export function meetingUnheld(m: any) {
  if (inIcl()) return
  run("UPDATE commissions SET deleted_at=? WHERE meeting_id=? AND status='Unpaid' AND deleted_at IS NULL", now(), m.id)
  run("UPDATE commissions SET note='Paid, but the meeting is no longer marked held.' WHERE meeting_id=? AND status='Paid' AND deleted_at IS NULL", m.id)
}

// ---------- reminders nobody can miss (run once a minute) ----------
export function remindSales() {
  const t = Date.now(), iso = (ms: number) => new Date(ms).toISOString(), L = local(), d = today(), B = bosses()
  if(B.length)for(const f of all(`SELECT f.lead_id,f.at FROM sales_flags f JOIN leads l ON l.id=f.lead_id WHERE f.workspace=? AND f.at BETWEEN ? AND ? AND coalesce(l.do_not_call,0)=0 AND l.deleted_at IS NULL AND coalesce(l.last_called_at,'')<f.at AND coalesce(l.stage,'') NOT IN ('Won','Lost','Meeting booked') AND (f.tags LIKE '%Urgent%' OR f.tags LIKE '%Positive reply%' OR f.tags LIKE '%Transfer ready%') AND NOT EXISTS(SELECT 1 FROM handoffs h WHERE h.lead_id=l.id AND h.workspace=f.workspace AND h.at>=f.at) LIMIT 100`,biz(),iso(t-86400000),iso(t-1800000)))
    notify(B,{title:'Hot prospect waiting 30 minutes',body:'Check whether the setter needs help following up.',link:'/r/leads/'+f.lead_id,kind:'sales',once:'waiting:'+f.lead_id+':'+f.at,must:true})
  // Meetings: the evening before, the morning of, an hour before, 15 minutes before and when it starts. Everyone on it and the leaders and admins.
  for (const m of all("SELECT * FROM meetings WHERE status IN ('Scheduled','Confirmed') AND deleted_at IS NULL AND starts_at>? AND starts_at<?", iso(t - 15 * 60_000), iso(t + 2 * 864e5))) {
    const s = Date.parse(m.starts_at), who = [m.setter_id, m.closer_id, ...B], day = local(m.starts_at).toISODate(), link = `/r/meetings/${m.id}`, body = (tz: string) => `${m.title}${m.contact_name ? ` with ${m.contact_name}` : ''}, ${meetTime(m, tz)}`
    if (day === L.plus({ days: 1 }).toISODate() && L.hour >= 18) notify(who, { title: 'Meeting tomorrow', body, link, kind: 'sales', once: `meet:${m.id}:eve`, must: true })
    if (day === d && L.hour >= 7) notify(who, { title: (tz) => `Meeting today at ${timeIn(m.starts_at, tz)}`, body, link, kind: 'sales', once: `meet:${m.id}:day`, must: true })
    if (s - t <= 60 * 60_000 && s - t > 20 * 60_000) notify(who, { title: 'Meeting in 1 hour', body, link, kind: 'sales', once: `meet:${m.id}:60`, must: true })
    if (s - t <= 15 * 60_000 && s - t > 2 * 60_000) notify(who, { title: 'Meeting in 15 minutes', body, link, kind: 'sales', once: `meet:${m.id}:15`, must: true })
    if (s - t <= 2 * 60_000) notify(who, { title: 'Meeting starting now', body, link, kind: 'sales', once: `meet:${m.id}:now`, must: true })
  }
  // After it ends: ask whether it was held, then again every 3 hours for two days, until somebody answers.
  for (const m of all("SELECT * FROM meetings WHERE status IN ('Scheduled','Confirmed') AND deleted_at IS NULL AND starts_at<? AND starts_at>?", iso(t), iso(t - 3 * 864e5))) { const e = endOf(m); if (e > t) continue; const slot = Math.floor((t - e) / (3 * 36e5)); if (slot > 16) continue; notify([m.setter_id, m.closer_id, ...B], { title: 'Was this meeting held?', body: (tz) => `${m.title}, ${timeIn(m.starts_at, tz)} ${zoneName(tz)}. Press Held or Not held so the numbers and commissions are right.`, link: `/r/meetings/${m.id}`, kind: 'sales', once: `meet:${m.id}:after:${slot}`, must: true }) }
  // Callbacks: 15 minutes before, when due, then every 30 minutes while late. 30 minutes late the leaders hear, 2 hours late the admins too.
  // Only the window we act on: due within the next 15 minutes, and no more than 14 days late. A lower bound keeps this off the whole backlog of old open callbacks, so the once-a-minute run stays quick.
  for (const f of all("SELECT f.*, l.business_name, l.state, l.zip_code, l.town FROM followups f LEFT JOIN main.leads l ON l.id=f.lead_id WHERE f.status='Open' AND f.deleted_at IS NULL AND f.due_at<=? AND f.due_at>?", iso(t + 15 * 60_000), iso(t - 14 * 864e5))) {
    const due = Date.parse(f.due_at), late = t - due, name = f.business_name || 'A lead', body = `${name}: ${f.reason ?? 'call back'}`, their = rowZone(f), link = '/sales/dialer', owner = one("SELECT 1 x FROM users WHERE id=? AND status='active'", f.owner_id ?? '-') ? f.owner_id : null
    if (late > 14 * 864e5) continue
    // A proposal is not a promise to call at a set minute: told when it is due, then once a day. The setter leader has nothing to do with it.
    if (f.kind === 'Proposal' && owner) { if (late < 0) continue; const day = Math.floor(late / 864e5), prop = `/r/proposals/${f.proposal_id}`; notify(owner, { title: day ? 'A proposal is still waiting for your follow-up' : 'Time to follow up on a proposal', body, link: prop, kind: 'sales', once: `follow:${f.id}:prop:${day}`, must: true }); continue }
    if (late < 0) notify(owner, { title: (tz) => `Callback at ${timeIn(f.due_at, tz)}`, body: (tz) => `${body}. ${bothTimes(f.due_at, tz, their)}.`, link, kind: 'sales', once: `follow:${f.id}:soon`, must: true })
    else if (late < 30 * 60_000) notify(owner, { title: 'Callback due now', body: `${body}. It is ${timeIn(t, their)} ${zoneName(their)} for them.`, link, kind: 'sales', once: `follow:${f.id}:due`, must: true })
    else { const slot = Math.floor(late / (30 * 60_000)); notify(owner, { title: 'Callback is late', body: (tz) => `${body}. Due ${bothTimes(f.due_at, tz, their)}.`, link, kind: 'sales', once: `follow:${f.id}:late:${slot}`, must: true }); notify(owner ? leaders() : B, { title: 'A callback is late', body: `${body}. ${owner ? `${one('SELECT name FROM users WHERE id=?', owner)?.name ?? 'Someone'} has not called yet.` : 'Nobody is assigned to it.'}`, link: `/r/followups/${f.id}`, kind: 'sales', once: `follow:${f.id}:lead`, must: true }); if (late >= 2 * 36e5) notify(peopleWith('followups', 4), { title: 'A callback is 2 hours late', body, link: `/r/followups/${f.id}`, kind: 'sales', once: `follow:${f.id}:boss`, must: true }) }
  }
}

// ---------- what needs doing now, for the bar on every page ----------
/** What a person closed on the bar: one key for each callback or meeting, so a new one shows again. */
const closedKey = (a: Actor) => `alerts_closed:${a.userId}`, callKey = (f: any) => `f:${f.id}:${f.due_at}`, meetKey = (m: any) => `m:${m.id}:${m.starts_at}`, askKey = (m: any) => `u:${m.id}`, sureKey = (m: any) => `c:${m.id}:${m.starts_at}`, stepKey = (m: any) => `n:${m.id}`
/** The call this person is on, or has not given a result yet, with that business. */
const callOpen = (a: Actor, lead: string | null) => { const c = lead ? one("SELECT id FROM calls WHERE user_id=? AND lead_id=? AND deleted_at IS NULL AND confirmed_at IS NULL AND (zoom_recovery IS NULL OR zoom_recovery='resolved') AND direction='Outbound' AND provider<>'upload' AND started_at>? ORDER BY started_at DESC LIMIT 1", a.userId, lead, new Date(Date.now() - 30 * 864e5).toISOString()) : null; return !c ? null : one('SELECT 1 x FROM dial_sessions WHERE call_id=? AND ended_at IS NULL', c.id) ? 'dialer' : 'phone' }
/** `whole` leaves in what was closed. An appointment setter's own callbacks and meetings are never closed: they go away when they are done. */
function alerts(a: Actor, whole = false) {
  const t = Date.now(), iso = (ms: number) => new Date(ms).toISOString(), hold = mustCall(a), closed = whole ? {} : setting<Record<string, string>>(closedKey(a), {}), shown = (k: string) => hold || !closed[k], out: any = { hold, callbacks: [], late: 0, team: [], meetings: [], unsure: [], confirm: [], nextstep: [] }
  if (level(a, 'followups') >= 1) {
    out.callbacks = all("SELECT f.id, f.lead_id, f.due_at, f.reason, f.kind, f.proposal_id, f.tries, f.timezone, l.state, l.zip_code, l.town, COALESCE(l.business_name, (SELECT p.name FROM proposals p WHERE p.id=f.proposal_id), (SELECT m.title FROM meetings m WHERE m.id=f.meeting_id)) business_name, CASE WHEN l.do_not_call=1 THEN NULL ELSE l.phone END phone FROM followups f LEFT JOIN main.leads l ON l.id=f.lead_id WHERE f.owner_id=? AND f.status='Open' AND f.deleted_at IS NULL AND f.due_at<=? ORDER BY f.due_at", a.userId, iso(t + 15 * 60_000)).filter((c) => shown(callKey(c)))
    out.late = out.callbacks.filter((c: any) => c.due_at < iso(t)).length
    // The oldest one that can be called is always in the list, also when many without a number are older.
    if (!whole) { const L = out.callbacks, first = L.find((c: any) => c.phone); out.callbacks = L.filter((c: any, i: number) => i < 20 || c === first).map((c: any) => ({ ...c, tz: rowZone(c), call: callOpen(a, c.lead_id) })) }
    if (level(a, 'followups') >= 2 || leaders().includes(a.userId)) {
      const by = new Map<string, any>()
      for (const f of all("SELECT f.id, f.due_at, f.owner_id, f.kind, COALESCE(u.name,'Nobody') name FROM followups f LEFT JOIN users u ON u.id=f.owner_id WHERE f.status='Open' AND f.deleted_at IS NULL AND f.due_at<? AND f.due_at>? AND COALESCE(f.owner_id,'')<>? AND NOT (f.kind IS 'Proposal' AND u.role IS 'owner') ORDER BY f.due_at", iso(t - 30 * 60_000), iso(t - 14 * 864e5), a.userId)) { const k = f.owner_id ?? '', p = by.get(k) ?? { id: f.owner_id, name: f.name, n: 0, prop: 0, oldest: f.due_at, keys: [] }; p.n++; if (f.kind === 'Proposal') p.prop++; p.keys.push(callKey(f)); by.set(k, p) }
      out.team = [...by.values()].filter((p) => p.keys.some((k: string) => !closed[k])).sort((x, y) => y.n - x.n).map((p) => (whole ? p : { ...p, keys: undefined }))
    }
  }
  if (level(a, 'meetings') >= 1) {
    const s = level(a, 'meetings') >= 2 || leaders().includes(a.userId) ? { sql: '1=1', p: [] as any[] } : scope(a, byKey.meetings!)
    out.meetings = all(`SELECT t.id, t.title, t.contact_name, t.starts_at, t.minutes, t.status, t.timezone, t.link, t.setter_id FROM meetings t WHERE ${s.sql} AND t.deleted_at IS NULL AND t.status IN ('Scheduled','Confirmed') AND t.starts_at>? AND t.starts_at<? ORDER BY t.starts_at`, ...s.p, iso(t - 3 * 36e5), period('today').to).filter((m) => endOf(m) > t && shown(meetKey(m))).map((m) => ({ ...m, tz: m.timezone || E }))
    out.unsure = all(`SELECT t.id, t.title, t.contact_name, t.starts_at, t.minutes, t.setter_id, t.timezone tz FROM meetings t WHERE ${s.sql} AND t.deleted_at IS NULL AND t.status IN ('Scheduled','Confirmed') AND t.starts_at<? AND t.starts_at>? ORDER BY t.starts_at`, ...s.p, iso(t), iso(t - 30 * 864e5)).filter((m) => endOf(m) <= t && shown(askKey(m)))
    // Meetings to confirm belong to whoever booked them. Held ones without a next step belong to whoever held them.
    out.confirm = all("SELECT t.id, t.title, t.contact_name, t.starts_at, t.created_at, t.status, t.timezone tz FROM meetings t WHERE (t.setter_id=? OR t.closer_id=?) AND t.deleted_at IS NULL AND t.status='Scheduled' AND t.starts_at>? AND t.starts_at<? ORDER BY t.starts_at", a.userId, a.userId, iso(t), iso(t + 5 * 864e5)).filter((m) => confirmDue(m, t) && !one("SELECT 1 x FROM tasks WHERE meeting_id=? AND about='confirm' AND status='Done' AND deleted_at IS NULL", m.id) && !closed[sureKey(m)])
    out.nextstep = all(`SELECT t.id, t.title, t.contact_name, t.starts_at, t.timezone tz FROM meetings t WHERE (t.closer_id=? OR ?) AND t.deleted_at IS NULL AND t.status='Held' AND COALESCE(t.next_step,'')='' AND t.starts_at>? AND COALESCE((SELECT l.stage FROM leads l WHERE l.id=t.lead_id),'') NOT IN ('Won','Lost') AND NOT EXISTS (SELECT 1 FROM proposals p WHERE (p.lead_id=t.lead_id OR LOWER(TRIM(p.name))=LOWER(TRIM(t.title))) AND p.status IN ('Sent','Waiting on decision','Won','Lost') AND p.deleted_at IS NULL) ORDER BY t.starts_at`, a.userId, level(a, 'meetings') >= 2 ? 1 : 0, iso(t - 14 * 864e5)).filter((m) => !closed[stepKey(m)])
  }
  return out
}

export function setterRoutes(route: Route) {
  route('GET', '/api/alerts', { quiet: true }, (a) => alerts(a))
  /** Closes a message on the bar for this person only. The callback or meeting itself does not change. Callbacks without ids means every one that is due. */
  route('POST', '/api/alerts/close', { about: 'Closed a message', body: z.object({ kind: z.enum(['callbacks', 'team', 'meeting', 'unsure', 'confirm', 'nextstep']), ids: z.array(z.string().max(80)).max(500) }) }, (a, q) => {
    const x = alerts(a, true), { kind } = q.body, ids = new Set(q.body.ids); if (x.hold && !['team', 'confirm', 'nextstep'].includes(kind)) throw new AppError(409, 'call_first', kind === 'callbacks' ? 'Make the call first. This goes away by itself when the call has a result.' : 'This goes away by itself when it is done.')
    const keys: string[] = kind === 'team' ? x.team.filter((p: any) => ids.has(p.id ?? '')).flatMap((p: any) => p.keys) : kind === 'callbacks' ? x.callbacks.filter((c: any) => (ids.size ? ids.has(c.id) : c.due_at <= now())).map(callKey) : kind === 'meeting' ? x.meetings.filter((m: any) => ids.has(m.id)).map(meetKey) : kind === 'confirm' ? x.confirm.filter((m: any) => ids.has(m.id)).map(sureKey) : kind === 'nextstep' ? x.nextstep.filter((m: any) => ids.has(m.id)).map(stepKey) : x.unsure.filter((m: any) => ids.has(m.id)).map(askKey)
    const old = new Date(Date.now() - 90 * 864e5).toISOString(), t = now(), kept = Object.entries(setting<Record<string, string>>(closedKey(a), {})).filter(([, at]) => at > old); saveSetting(closedKey(a), Object.fromEntries([...kept, ...keys.map((k) => [k, t])])); return alerts(a)
  })
  route('POST', '/api/meetings/:id/result', { needs: ['meetings', 1], about: 'Said whether a meeting was held', kind: 'sales', body: z.object({ held: z.boolean(), note: z.string().max(5000).optional() }) }, (a, q) => {
    const m = one('SELECT * FROM meetings WHERE id=? AND deleted_at IS NULL', q.params.id!); if (!m) throw notFound('That meeting')
    if (Date.parse(m.starts_at) > Date.now()) throw new AppError(409, 'early', 'This meeting has not started yet.')
    // The setter leader may answer for every meeting, like an admin.
    const as = leaders().includes(a.userId) && level(a, 'meetings') < 3 ? { ...a, grants: { ...a.grants, meetings: 3 as const } } : a
    const r = save(as, byKey.meetings!, { status: q.body.held ? 'Held' : 'Not held', ...(q.body.note ? { result: q.body.note } : {}) }, m.id)
    q.note({ action: q.body.held ? 'Marked a meeting held' : 'Marked a meeting not held', target: m.title, link: `/r/meetings/${m.id}` }); return { row: r, ask: q.body.held && !r.next_step && (level(a, 'meetings') >= 2 || m.closer_id === a.userId) }
  })
  chaseRoutes(route)

  // ---------- commissions ----------
  /** Commissions that were paid. Each person gets one entry in the payment tracker for each month they earned it in, with the screenshot of the payment on it. */
  const payOut = (a: Actor, ids: string[], o: { paid_on: string; note?: string; /** What each person was really paid, when it is not the amount they earned. */ amounts?: Record<string, number>; shots?: Map<string, { name: string; data: Buffer }> }) => {
    const want = [...new Set(ids)], rows = all(`SELECT c.*, u.name person FROM commissions c LEFT JOIN users u ON u.id=c.user_id WHERE c.deleted_at IS NULL AND c.id IN (${want.map(() => '?').join(',')}) ORDER BY c.held_on`, ...want)
    if (rows.length !== want.length) throw new AppError(409, 'changed', 'These commissions have changed. Reload the page and try again.'); if (rows.some((r) => r.status === 'Paid')) throw new AppError(409, 'paid', 'One of these is already marked paid. Reload the page and try again.')
    const groups = new Map<string, any[]>(); for (const r of rows) { const k = r.user_id + '|' + r.month; groups.set(k, [...(groups.get(k) ?? []), r]) }
    // Somebody paid a different amount for two months at once: each month gets its share, and the last one the rest, so it adds up exactly.
    const sum = (l: any[]) => l.reduce((n, r) => n + Number(r.amount), 0), left = new Map<string, { paid: number; earned: number }>(); for (const [u, n] of Object.entries(o.amounts ?? {})) { const l = rows.filter((r) => r.user_id === u); if (l.length) left.set(u, { paid: n, earned: sum(l) }) }
    const naira = (n: number) => '₦' + n.toLocaleString('en-US')
    return tx(() => [...groups.values()].map((L) => { const { user_id, month, person } = L[0], earned = sum(L), x = left.get(user_id), amount = !x ? earned : x.earned === earned ? x.paid : Math.round((x.paid * earned) / x.earned); if (x) { x.paid -= amount; x.earned -= earned } const staff = one('SELECT id, name FROM staff WHERE user_id=? AND deleted_at IS NULL', user_id), led = L.filter((r) => r.kind === 'Setter leader').length, held = L.length - led
      const what = [held ? `${held} held ${held === 1 ? 'meeting' : 'meetings'}` : '', led ? `leader share on ${led}` : ''].filter(Boolean).join(' and '), names = L.map((r) => r.title).filter(Boolean)
      const p = save({ ...a, grants: { ...a.grants, staff_payments: 3 } }, byKey.staff_payments!, { paid_on: o.paid_on, ...(staff ? { staff_id: staff.id } : {}), recipient: staff?.name ?? person ?? 'Unknown', category: 'Commission', amount_ngn: amount, period: month, notes: [`Commission for ${what}${names.length ? ': ' + names.slice(0, 12).join(', ') + (names.length > 12 ? ` and ${names.length - 12} more` : '') : ''}.`, amount !== earned && `Paid ${naira(amount)}, which is ${naira(Math.abs(amount - earned))} ${amount > earned ? 'more' : 'less'} than the commission of ${naira(earned)}.`, o.note].filter(Boolean).join('\n') })
      const shot = o.shots?.get(user_id); if (shot) store(shot, { resource: 'staff_payments', recordId: p.id, by: a.userId })
      const t = now(); for (const r of L) run("UPDATE commissions SET status='Paid', paid_at=?, paid_by=?, payment_id=?, note=NULL WHERE id=?", t, a.userId, p.id, r.id); return { id: p.id as string, person: p.recipient as string, amount, earned, month: month as string, shot: !!shot } }))
  }
  /** Marked unpaid again: the entry in the payment tracker goes away with it, or gets smaller when it also paid for others. */
  const payBack = (a: Actor, ids: string[]) => tx(() => { for (const id of new Set(ids)) { const r = one(`SELECT c.*, ${PAID_NGN} real FROM commissions c WHERE c.id=? AND c.deleted_at IS NULL AND c.status='Paid'`, id); if (!r) continue
    const p = r.payment_id ? one('SELECT * FROM staff_payments WHERE id=? AND deleted_at IS NULL', r.payment_id) : null, others = p ? count("SELECT COUNT(*) n FROM commissions WHERE payment_id=? AND id<>? AND status='Paid' AND deleted_at IS NULL", p.id, id) : 0, t = now()
    run("UPDATE commissions SET status='Unpaid', paid_at=NULL, paid_by=NULL, payment_id=NULL WHERE id=?", id); if (!p) continue
    if (!others) { update('staff_payments', p.id, { deleted_at: t, updated_at: t }); keepHistory(a, 'staff_payments', p.id, 'deleted', {}) }
    else { const left = Math.max(0, Math.round(Number(p.amount_ngn) - Number(r.real))), usd = p.rate ? Math.round((left / p.rate) * 100) / 100 : p.amount_usd; update('staff_payments', p.id, { amount_ngn: left, amount_usd: usd, updated_at: t }); keepHistory(a, 'staff_payments', p.id, 'changed', { amount_ngn: [p.amount_ngn, left] }) } } })
  const SHOTS = /\.(png|jpe?g|webp|heic|pdf)$/i, shotOk = (f: any) => { if (!SHOTS.test(f.name)) throw new AppError(415, 'file_type', 'Attach a picture or a PDF of the payment.'); return f }
  const C = (a: Actor) => (level(a, 'commissions') >= 2 ? { sql: '1=1', p: [] as any[] } : { sql: 'c.user_id=?', p: [a.userId] })
  route('GET', '/api/commissions', { needs: ['commissions', 1] }, (a, q) => {
    const w = C(a), mo = /^\d{4}-\d\d$/.test(q.query.month ?? '') ? q.query.month! : local().toFormat('yyyy-MM'), base = `FROM commissions c LEFT JOIN users u ON u.id=c.user_id LEFT JOIN users k ON k.id=c.marked_by LEFT JOIN users pb ON pb.id=c.paid_by WHERE c.deleted_at IS NULL AND ${w.sql}`
    const rows = all(`SELECT c.*, ROUND(${PAID_NGN}) real, u.name person, k.name marked, pb.name payer, (SELECT COUNT(*) FROM files f WHERE f.resource='staff_payments' AND f.record_id=c.payment_id AND f.deleted_at IS NULL) shots ${base} AND c.month=? ORDER BY c.held_on DESC, c.created_at DESC`, ...w.p, mo)
    const people = all(`SELECT c.user_id id, u.name, SUM(c.amount) earned, ROUND(SUM(${PAID_NGN})) paid, SUM(CASE WHEN c.status='Paid' THEN c.amount ELSE 0 END) settled, SUM(CASE WHEN c.status='Unpaid' THEN c.amount ELSE 0 END) unpaid, SUM(c.kind='Booked the meeting') held, SUM(c.kind='Setter leader') led FROM commissions c LEFT JOIN users u ON u.id=c.user_id WHERE c.deleted_at IS NULL AND ${w.sql} AND c.month=? GROUP BY c.user_id ORDER BY earned DESC`, ...w.p, mo)
    const months = all(`SELECT c.month k, SUM(c.amount) earned, ROUND(SUM(${PAID_NGN})) paid, SUM(c.kind='Booked the meeting') held FROM commissions c WHERE c.deleted_at IS NULL AND ${w.sql} GROUP BY c.month ORDER BY c.month DESC LIMIT 12`, ...w.p).reverse()
    const owed = Number(one(`SELECT COALESCE(SUM(c.amount),0) n FROM commissions c WHERE c.deleted_at IS NULL AND c.status='Unpaid' AND ${w.sql}`, ...w.p)?.n ?? 0), ever = Number(one(`SELECT COALESCE(SUM(c.amount),0) n FROM commissions c WHERE c.deleted_at IS NULL AND ${w.sql}`, ...w.p)?.n ?? 0)
    const r = payRules(), staff = all("SELECT u.id, u.name, s.badge FROM users u LEFT JOIN staff s ON s.user_id=u.id AND s.deleted_at IS NULL WHERE u.status='active' AND (u.role IN ('setter','sales_manager') OR s.badge=?) ORDER BY u.name", LEADER_BADGE)
    const history=q.query.source==='all'||q.query.source==='owed'
    const source=history?all(`SELECT c.*,ROUND(${PAID_NGN}) real,u.name person ${base} ${q.query.source==='owed'?"AND c.status='Unpaid'":''} ORDER BY c.held_on DESC`,...w.p):undefined
    return { asOf:now(),source,month: mo, rows, people, months, owed, ever, all: level(a, 'commissions') >= 2, rules: { ...r, leaderName: r.leaderId ? one('SELECT name FROM users WHERE id=?', r.leaderId)?.name ?? null : null, staff }, canPay: level(a, 'commissions') >= 3, canSet: level(a, 'commissions') >= 4 }
  })
  route('POST', '/api/commissions/pay', { needs: ['commissions', 3], about: 'Marked commissions paid', kind: 'money', body: z.object({ ids: z.array(z.string()).min(1).max(500), paid: z.boolean() }) }, (a, q) => {
    const made = q.body.paid ? payOut(a, q.body.ids, { paid_on: today() }) : payBack(a, q.body.ids)
    q.note({ action: q.body.paid ? `Marked ${q.body.ids.length} commission(s) paid` : `Marked ${q.body.ids.length} commission(s) unpaid` }); return { payments: made ?? [] }
  })
  // The same, with the screenshot of each person's payment. "later" says the person paying does not have one of them yet.
  route('POST', '/api/commissions/payout', { needs: ['commissions', 3], about: 'Paid commissions', kind: 'money' }, async (a, q) => {
    const { files, fields } = await q.files(), ids = z.array(z.string()).min(1).max(500).safeParse(json(fields.ids, [])); if (!ids.success) throw new AppError(422, 'missing', 'Choose the commissions you paid.')
    const on = String(fields.paid_on ?? ''); if (!/^\d{4}-\d\d-\d\d$/.test(on) || !DateTime.fromISO(on).isValid) throw new AppError(422, 'date', 'Choose the day it was paid.'); // It can be tomorrow already where the person paying is: just after midnight in Lagos it is still the evening before in New York.
    const here = DateTime.now().setZone(userZone(a.userId)).toISODate() ?? today(); if (on > today() && on > here) throw new AppError(422, 'date', 'The day it was paid cannot be in the future.')
    const amounts = z.record(z.string(), z.number().int().min(1).max(50_000_000)).safeParse(json(fields.amounts, {})); if (!amounts.success) throw new AppError(422, 'amount', 'Enter the amount you paid, in whole naira.')
    const shots = new Map(files.filter((f: any) => String(f.field).startsWith('shot:')).map((f: any) => [String(f.field).slice(5), shotOk(f)])), who = all(`SELECT DISTINCT c.user_id id, u.name FROM commissions c LEFT JOIN users u ON u.id=c.user_id WHERE c.id IN (${ids.data.map(() => '?').join(',')})`, ...ids.data), gap = who.filter((w) => !shots.has(w.id))
    if (gap.length && fields.later !== '1') throw new AppError(422, 'screenshot', `Attach the screenshot of the payment to ${gap.map((w) => w.name).join(' and ')}.`)
    const payments = payOut(a, ids.data, { paid_on: on, note: String(fields.note ?? '').trim().slice(0, 1000), amounts: amounts.data, shots })
    q.note({ action: `Paid ${ids.data.length} ${ids.data.length === 1 ? 'commission' : 'commissions'}`, target: payments.map((p) => p.person).join(', '), link: '/r/staff_payments/' + payments[0]!.id, detail: { payments } }); return { payments }
  })
  // A screenshot that was not there on the day. It goes on the entry in the payment tracker.
  route('POST', '/api/commissions/:id/screenshot', { needs: ['commissions', 3], about: 'Attached a payment screenshot', kind: 'money' }, async (a, q) => {
    const c = one("SELECT payment_id FROM commissions WHERE id=? AND status='Paid' AND deleted_at IS NULL", q.params.id!), p = c?.payment_id && one('SELECT id, recipient FROM staff_payments WHERE id=? AND deleted_at IS NULL', c.payment_id); if (!p) throw notFound('That payment'); const f = (await q.files()).files[0]; if (!f) throw new AppError(422, 'screenshot', 'Choose the screenshot.'); store(shotOk(f), { resource: 'staff_payments', recordId: p.id, by: a.userId }); q.note({ target: p.recipient, link: '/r/staff_payments/' + p.id })
  })
  route('DELETE', '/api/commissions/:id', { needs: ['commissions', 4], about: 'Removed a commission', kind: 'money' }, (_a, q) => { if (!one('SELECT 1 x FROM commissions WHERE id=? AND deleted_at IS NULL', q.params.id!)) throw notFound('That commission'); run('UPDATE commissions SET deleted_at=? WHERE id=?', now(), q.params.id!) })
  route('PUT', '/api/commissions/rules', { needs: ['commissions', 4], about: 'Changed commission amounts', kind: 'money', body: z.object({ setter: z.number().int().min(0).max(10_000_000), leader: z.number().int().min(0).max(10_000_000), leaderId: z.string().nullable() }) }, (_a, q) => {
    if (q.body.leaderId && !one("SELECT 1 x FROM users WHERE id=? AND status='active'", q.body.leaderId)) throw notFound('That person')
    saveSetting('commission_setter', q.body.setter); saveSetting('commission_leader', q.body.leader); saveSetting('commission_leader_id', q.body.leaderId)
  })
}
