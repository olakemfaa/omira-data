// Appointment setters: reminders nobody can miss, the scoreboard everyone sees with monthly awards,
// and commissions paid on meetings that were held (₦15,000 to the setter who booked it, ₦5,000 to the setter leader).
import { z } from 'zod'
import { AppError, notFound } from './config.ts'
import { all, count, insert, json, now, one, run, saveSetting, setting, tx, update, uuid } from './db.ts'
import { level, peopleWith, type Actor } from './auth.ts'
import { store } from './files.ts'
import { byKey, LEADER_BADGE } from '../shared/schema.ts'
import { keepHistory, save, scope } from './crud.ts'
import type { Route } from './http.ts'
import { notify } from './notify.ts'
import { numbers } from './sales.ts'
import { DateTime, local, period, today, zone } from './time.ts'
import { inIcl } from './workspace-db.ts'

// ---------- who is who ----------
/** Everyone with the setter leader badge. */
export const leaders = (): string[] => all("SELECT DISTINCT u.id FROM users u JOIN staff s ON s.user_id=u.id AND s.deleted_at IS NULL WHERE u.status='active' AND s.badge=?", LEADER_BADGE).map((x) => x.id as string)
/** The people who must hear about every meeting and every late callback: the setter leaders and whoever runs sales in full (the admins). */
const bosses = () => [...new Set([...leaders(), ...peopleWith('meetings', 4)])]
export const payRules = () => { const leaderId = setting<string | null>('commission_leader_id', null); return { setter: Number(setting('commission_setter', 15000)), leader: Number(setting('commission_leader', 5000)), leaderId: leaderId && one("SELECT 1 x FROM users WHERE id=? AND status='active'", leaderId) ? leaderId : leaders()[0] ?? null } }
const at = (iso: string) => local(iso).toFormat('h:mm a')
const endOf = (m: any) => Date.parse(m.starts_at) + (Number(m.minutes) || 30) * 60_000
/** A meeting's time for a notification: ours first, then theirs when it differs. */
const meetTime = (m: any) => { const ours = at(m.starts_at), tz = m.timezone || 'America/New_York', theirs = DateTime.fromISO(m.starts_at, { zone: 'utc' }).setZone(tz).toFormat('h:mm a'); return theirs === ours ? ours : `${ours} our time (${theirs} their time)` }

// ---------- commissions ----------
/** A meeting was marked held: the setter who booked it and the setter leader each earn their commission, once. */
export function meetingHeld(a: Actor, m: any) {
  if (inIcl() || !m.setter_id) return
  const r = payRules(), d = local(m.starts_at).toISODate()!, t = now()
  const give = (user: string | null, kind: string, amount: number) => { if (!user || !(amount > 0) || one('SELECT 1 x FROM commissions WHERE meeting_id=? AND kind=? AND deleted_at IS NULL', m.id, kind)) return false; insert('commissions', { id: uuid(), meeting_id: m.id, user_id: user, kind, amount, month: d.slice(0, 7), held_on: d, title: m.title, status: 'Unpaid', marked_by: a.userId, created_at: t }); return true }
  if (give(m.setter_id, 'Booked the meeting', r.setter)) { if (r.leaderId !== m.setter_id) give(r.leaderId, 'Setter leader', r.leader); /* Ola, December 20, 2026: the leader's share comes only from other setters' meetings. */ notify(m.setter_id, { title: 'Meeting held: commission earned', body: `${m.title}. ₦${r.setter.toLocaleString('en-US')} added for you.`, link: `/r/meetings/${m.id}`, kind: 'sales', except: a.userId }) }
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
  // Meetings: the evening before, the morning of, an hour before, 15 minutes before and when it starts. Everyone on it and the leaders and admins.
  for (const m of all("SELECT * FROM meetings WHERE status IN ('Scheduled','Confirmed') AND deleted_at IS NULL AND starts_at>? AND starts_at<?", iso(t - 15 * 60_000), iso(t + 2 * 864e5))) {
    const s = Date.parse(m.starts_at), who = [m.setter_id, m.closer_id, ...B], day = local(m.starts_at).toISODate(), link = `/r/meetings/${m.id}`, body = `${m.title}${m.contact_name ? ` with ${m.contact_name}` : ''}, ${meetTime(m)}`
    if (day === L.plus({ days: 1 }).toISODate() && L.hour >= 18) notify(who, { title: 'Meeting tomorrow', body, link, kind: 'sales', once: `meet:${m.id}:eve`, must: true })
    if (day === d && L.hour >= 7) notify(who, { title: `Meeting today at ${at(m.starts_at)}`, body, link, kind: 'sales', once: `meet:${m.id}:day`, must: true })
    if (s - t <= 60 * 60_000 && s - t > 20 * 60_000) notify(who, { title: 'Meeting in 1 hour', body, link, kind: 'sales', once: `meet:${m.id}:60`, must: true })
    if (s - t <= 15 * 60_000 && s - t > 2 * 60_000) notify(who, { title: 'Meeting in 15 minutes', body, link, kind: 'sales', once: `meet:${m.id}:15`, must: true })
    if (s - t <= 2 * 60_000) notify(who, { title: 'Meeting starting now', body, link, kind: 'sales', once: `meet:${m.id}:now`, must: true })
  }
  // After it ends: ask whether it was held, then again every 3 hours for two days, until somebody answers.
  for (const m of all("SELECT * FROM meetings WHERE status IN ('Scheduled','Confirmed') AND deleted_at IS NULL AND starts_at<? AND starts_at>?", iso(t), iso(t - 3 * 864e5))) { const e = endOf(m); if (e > t) continue; const slot = Math.floor((t - e) / (3 * 36e5)); if (slot > 16) continue; notify([m.setter_id, m.closer_id, ...B], { title: 'Was this meeting held?', body: `${m.title}, ${at(m.starts_at)}. Press Held or Not held so the numbers and commissions are right.`, link: `/r/meetings/${m.id}`, kind: 'sales', once: `meet:${m.id}:after:${slot}`, must: true }) }
  // Callbacks: 15 minutes before, when due, then every 30 minutes while late. 30 minutes late the leaders hear, 2 hours late the admins too.
  for (const f of all("SELECT f.*, l.business_name FROM followups f LEFT JOIN leads l ON l.id=f.lead_id WHERE f.status='Open' AND f.deleted_at IS NULL AND f.due_at<=?", iso(t + 15 * 60_000))) {
    const due = Date.parse(f.due_at), late = t - due, name = f.business_name || 'A lead', body = `${name}: ${f.reason ?? 'call back'}`, link = '/sales/dialer', owner = one("SELECT 1 x FROM users WHERE id=? AND status='active'", f.owner_id ?? '-') ? f.owner_id : null
    if (late > 14 * 864e5) continue
    if (late < 0) notify(owner, { title: `Callback at ${at(f.due_at)}`, body, link, kind: 'sales', once: `follow:${f.id}:soon`, must: true })
    else if (late < 30 * 60_000) notify(owner, { title: 'Callback due now', body, link, kind: 'sales', once: `follow:${f.id}:due`, must: true })
    else { const slot = Math.floor(late / (30 * 60_000)); notify(owner, { title: 'Callback is late', body: `${body}. Due ${at(f.due_at)}.`, link, kind: 'sales', once: `follow:${f.id}:late:${slot}`, must: true }); notify(owner ? leaders() : B, { title: 'A callback is late', body: `${body}. ${owner ? `${one('SELECT name FROM users WHERE id=?', owner)?.name ?? 'Someone'} has not called yet.` : 'Nobody is assigned to it.'}`, link: `/r/followups/${f.id}`, kind: 'sales', once: `follow:${f.id}:lead`, must: true }); if (late >= 2 * 36e5) notify(peopleWith('followups', 4), { title: 'A callback is 2 hours late', body, link: `/r/followups/${f.id}`, kind: 'sales', once: `follow:${f.id}:boss`, must: true }) }
  }
}

// ---------- the scoreboard ----------
const AWARDS: [string, string, string][] = [['dials', 'Most calls', 'calls'], ['bookings', 'Most meetings booked', 'booked'], ['held', 'Most meetings held', 'held'], ['dms', 'Most decision makers reached', 'decision makers'], ['dm_names', 'Most decision maker names', 'names'], ['emails', 'Most emails collected', 'emails'], ['callbacks', 'Most callbacks set', 'callbacks'], ['spoken', 'Most people spoken to', 'conversations']]
function board(from: string, to: string, fromDay: string, toDay: string, label: string) {
  const n = numbers({ from, to, fromDay, toDay, label }), meet = new Map(all("SELECT setter_id k, SUM(status='Held') held, SUM(status='Not held') missed, SUM(status IN ('Scheduled','Confirmed') AND starts_at<?) waiting FROM meetings WHERE deleted_at IS NULL AND starts_at>=? AND starts_at<? AND setter_id IS NOT NULL GROUP BY setter_id", now(), from, to).map((r) => [r.k, r]))
  const people = all("SELECT u.id, u.name, u.avatar, s.badge FROM users u LEFT JOIN staff s ON s.user_id=u.id AND s.deleted_at IS NULL WHERE u.status='active' AND (u.role='setter' OR s.badge=?)", LEADER_BADGE), ids = new Set(people.map((p) => p.id))
  for (const p of n.people) if (p.id !== '-' && !ids.has(p.id)) { const u = one('SELECT u.id, u.name, u.avatar, s.badge FROM users u LEFT JOIN staff s ON s.user_id=u.id AND s.deleted_at IS NULL WHERE u.id=?', p.id); if (u) { people.push(u); ids.add(u.id) } } for (const id of meet.keys()) if (!ids.has(id)) { const u = one('SELECT u.id, u.name, u.avatar, s.badge FROM users u LEFT JOIN staff s ON s.user_id=u.id AND s.deleted_at IS NULL WHERE u.id=?', id); if (u) { people.push(u); ids.add(u.id) } }
  const by = new Map(n.people.map((p) => [p.id, p])), z = (v: any) => Number(v ?? 0)
  const rows = people.map((u) => { const p: any = by.get(u.id) ?? {}, m = meet.get(u.id) ?? {}, held = z(m.held), missed = z(m.missed); return { id: u.id, name: u.name, avatar: u.avatar, leader: u.badge === LEADER_BADGE, dials: z(p.dials), spoken: z(p.spoken), dms: z(p.dms), dm_names: z(p.dm_names), emails: z(p.emails), callbacks: z(p.callbacks), bookings: z(p.bookings), held, missed, waiting: z(m.waiting), showRate: held + missed ? Math.round((held / (held + missed)) * 100) : null, connectRate: p.connectRate ?? null, bookingRate: p.bookingRate ?? null, dmRate: p.dmRate ?? null, emailRate: p.emailRate ?? null, perBooking: p.perBooking ?? null, talk: Math.round(z(p.talk) / 60), avgTalk: p.avgTalk ?? null, avgScore: p.avgScore ?? null } })
  // The ranking: meetings held first, then booked, then calls.
  rows.sort((a, b) => b.held - a.held || b.bookings - a.bookings || b.dials - a.dials || a.name.localeCompare(b.name))
  const total = rows.reduce((o: any, r) => { for (const k of ['dials', 'spoken', 'dms', 'dm_names', 'emails', 'callbacks', 'bookings', 'held', 'missed', 'waiting', 'talk']) o[k] = (o[k] ?? 0) + (r as any)[k]; return o }, {})
  total.showRate = total.held + total.missed ? Math.round((total.held / (total.held + total.missed)) * 100) : null; total.bookingRate = total.dials ? Math.round((total.bookings / total.dials) * 1000) / 10 : null; total.connectRate = total.dials ? Math.round((total.spoken / total.dials) * 1000) / 10 : null
  return { rows, total, days: n.days, cells: n.cells }
}
/** The winners of each award: everybody tied at the top, and nobody when nobody did any. */
const winners = (rows: any[]) => AWARDS.map(([k, title, unit]) => { const top = Math.max(0, ...rows.map((r) => r[k])); return { k, title, unit, n: top, who: top > 0 ? rows.filter((r) => r[k] === top).map((r) => r.name) : [] } }).concat((() => { const ok = rows.filter((r) => r.dials >= 100 && r.bookingRate !== null), top = Math.max(0, ...ok.map((r) => r.bookingRate)); return [{ k: 'bookingRate', title: 'Best booking rate', unit: '% of calls (100 calls or more)', n: top, who: top > 0 ? ok.filter((r) => r.bookingRate === top).map((r) => r.name) : [] }] })())

// ---------- what needs doing now, for the bar on every page ----------
function alerts(a: Actor) {
  const t = Date.now(), iso = (ms: number) => new Date(ms).toISOString(), out: any = { callbacks: [], late: 0, team: [], meetings: [], unsure: [] }
  if (level(a, 'followups') >= 1) {
    out.callbacks = all("SELECT f.id, f.lead_id, f.due_at, f.reason, l.business_name, CASE WHEN l.do_not_call=1 THEN NULL ELSE l.phone END phone FROM followups f LEFT JOIN leads l ON l.id=f.lead_id WHERE f.owner_id=? AND f.status='Open' AND f.deleted_at IS NULL AND f.due_at<=? ORDER BY f.due_at LIMIT 20", a.userId, iso(t + 15 * 60_000))
    out.late = count("SELECT COUNT(*) n FROM followups WHERE owner_id=? AND status='Open' AND deleted_at IS NULL AND due_at<?", a.userId, iso(t))
    if (level(a, 'followups') >= 2 || leaders().includes(a.userId)) out.team = all("SELECT f.owner_id id, COALESCE(u.name,'Nobody') name, COUNT(*) n, MIN(f.due_at) oldest FROM followups f LEFT JOIN users u ON u.id=f.owner_id WHERE f.status='Open' AND f.deleted_at IS NULL AND f.due_at<? AND f.due_at>? AND COALESCE(f.owner_id,'')<>? GROUP BY f.owner_id ORDER BY n DESC", iso(t - 30 * 60_000), iso(t - 14 * 864e5), a.userId)
  }
  if (level(a, 'meetings') >= 1) {
    const s = level(a, 'meetings') >= 2 || leaders().includes(a.userId) ? { sql: '1=1', p: [] as any[] } : scope(a, byKey.meetings!)
    out.meetings = all(`SELECT t.id, t.title, t.contact_name, t.starts_at, t.minutes, t.status, t.timezone, t.link, t.setter_id FROM meetings t WHERE ${s.sql} AND t.deleted_at IS NULL AND t.status IN ('Scheduled','Confirmed') AND t.starts_at>? AND t.starts_at<? ORDER BY t.starts_at`, ...s.p, iso(t - 3 * 36e5), period('today').to).filter((m) => endOf(m) > t).map((m) => ({ ...m, theirs: meetTime(m) }))
    out.unsure = all(`SELECT t.id, t.title, t.contact_name, t.starts_at, t.minutes, t.setter_id FROM meetings t WHERE ${s.sql} AND t.deleted_at IS NULL AND t.status IN ('Scheduled','Confirmed') AND t.starts_at<? AND t.starts_at>? ORDER BY t.starts_at`, ...s.p, iso(t), iso(t - 30 * 864e5)).filter((m) => endOf(m) <= t)
  }
  return out
}

export function setterRoutes(route: Route) {
  route('GET', '/api/alerts', { quiet: true }, (a) => alerts(a))
  route('POST', '/api/meetings/:id/result', { needs: ['meetings', 1], about: 'Said whether a meeting was held', kind: 'sales', body: z.object({ held: z.boolean(), note: z.string().max(5000).optional() }) }, (a, q) => {
    const m = one('SELECT * FROM meetings WHERE id=? AND deleted_at IS NULL', q.params.id!); if (!m) throw notFound('That meeting')
    if (Date.parse(m.starts_at) > Date.now()) throw new AppError(409, 'early', 'This meeting has not started yet.')
    // The setter leader may answer for every meeting, like an admin.
    const as = leaders().includes(a.userId) && level(a, 'meetings') < 3 ? { ...a, grants: { ...a.grants, meetings: 3 as const } } : a
    const r = save(as, byKey.meetings!, { status: q.body.held ? 'Held' : 'Not held', ...(q.body.note ? { result: q.body.note } : {}) }, m.id)
    q.note({ action: q.body.held ? 'Marked a meeting held' : 'Marked a meeting not held', target: m.title, link: `/r/meetings/${m.id}` }); return { row: r }
  })

  route('GET', '/api/scoreboard', { needs: ['scoreboard', 1] }, (_a, q) => {
    const s = period(q.query.period ?? 'month', q.query.from, q.query.to), b = board(s.from, s.to, s.fromDay, s.toDay, s.label)
    // Monthly awards for the last six months, this month so far included.
    const L = local().startOf('month'), months = [0, 1, 2, 3, 4, 5].map((i) => { const a = L.minus({ months: i }), z = a.plus({ months: 1 }), x = board(a.toUTC().toISO()!, z.toUTC().toISO()!, a.toISODate()!, z.minus({ days: 1 }).toISODate()!, a.toFormat('LLLL yyyy')); return { month: a.toFormat('yyyy-MM'), label: a.toFormat('LLLL yyyy'), now: i === 0, awards: winners(x.rows), total: x.total, people: x.rows.map((r) => ({ id: r.id, name: r.name, dials: r.dials, bookings: r.bookings, held: r.held })) } })
    return { span: s, ...b, awards: winners(b.rows), months }
  })

  // ---------- commissions ----------
  /** Commissions that were paid. Each person gets one entry in the payment tracker for each month they earned it in, with the screenshot of the payment on it. */
  const payOut = (a: Actor, ids: string[], o: { paid_on: string; method?: string; note?: string; shots?: Map<string, { name: string; data: Buffer }> }) => {
    const want = [...new Set(ids)], rows = all(`SELECT c.*, u.name person FROM commissions c LEFT JOIN users u ON u.id=c.user_id WHERE c.deleted_at IS NULL AND c.id IN (${want.map(() => '?').join(',')}) ORDER BY c.held_on`, ...want)
    if (rows.length !== want.length) throw new AppError(409, 'changed', 'These commissions have changed. Reload the page and try again.'); if (rows.some((r) => r.status === 'Paid')) throw new AppError(409, 'paid', 'One of these is already marked paid. Reload the page and try again.')
    const groups = new Map<string, any[]>(); for (const r of rows) { const k = r.user_id + '|' + r.month; groups.set(k, [...(groups.get(k) ?? []), r]) }
    return tx(() => [...groups.values()].map((L) => { const { user_id, month, person } = L[0], amount = L.reduce((n, r) => n + Number(r.amount), 0), staff = one('SELECT id, name FROM staff WHERE user_id=? AND deleted_at IS NULL', user_id), led = L.filter((r) => r.kind === 'Setter leader').length, held = L.length - led
      const what = [held ? `${held} held ${held === 1 ? 'meeting' : 'meetings'}` : '', led ? `leader share on ${led}` : ''].filter(Boolean).join(' and '), names = L.map((r) => r.title).filter(Boolean)
      const p = save({ ...a, grants: { ...a.grants, staff_payments: 3 } }, byKey.staff_payments!, { paid_on: o.paid_on, ...(staff ? { staff_id: staff.id } : {}), recipient: staff?.name ?? person ?? 'Unknown', category: 'Commission', amount_ngn: amount, status: 'Sent', method: o.method || null, period: month, notes: [`Commission for ${what}${names.length ? ': ' + names.slice(0, 12).join(', ') + (names.length > 12 ? ` and ${names.length - 12} more` : '') : ''}.`, o.note].filter(Boolean).join('\n') })
      const shot = o.shots?.get(user_id); if (shot) store(shot, { resource: 'staff_payments', recordId: p.id, by: a.userId })
      const t = now(); for (const r of L) run("UPDATE commissions SET status='Paid', paid_at=?, paid_by=?, payment_id=?, note=NULL WHERE id=?", t, a.userId, p.id, r.id); return { id: p.id as string, person: p.recipient as string, amount, month: month as string, shot: !!shot } }))
  }
  /** Marked unpaid again: the entry in the payment tracker goes away with it, or gets smaller when it also paid for others. */
  const payBack = (a: Actor, ids: string[]) => tx(() => { for (const id of new Set(ids)) { const r = one("SELECT * FROM commissions WHERE id=? AND deleted_at IS NULL AND status='Paid'", id); if (!r) continue
    const p = r.payment_id ? one('SELECT * FROM staff_payments WHERE id=? AND deleted_at IS NULL', r.payment_id) : null, others = p ? count("SELECT COUNT(*) n FROM commissions WHERE payment_id=? AND id<>? AND status='Paid' AND deleted_at IS NULL", p.id, id) : 0, t = now()
    run("UPDATE commissions SET status='Unpaid', paid_at=NULL, paid_by=NULL, payment_id=NULL WHERE id=?", id); if (!p) continue
    if (!others) { update('staff_payments', p.id, { deleted_at: t, updated_at: t }); keepHistory(a, 'staff_payments', p.id, 'deleted', {}) }
    else { const left = Math.max(0, Number(p.amount_ngn) - Number(r.amount)), usd = p.rate ? Math.round((left / p.rate) * 100) / 100 : p.amount_usd; update('staff_payments', p.id, { amount_ngn: left, amount_usd: usd, updated_at: t }); keepHistory(a, 'staff_payments', p.id, 'changed', { amount_ngn: [p.amount_ngn, left] }) } } })
  const SHOTS = /\.(png|jpe?g|webp|heic|pdf)$/i, shotOk = (f: any) => { if (!SHOTS.test(f.name)) throw new AppError(415, 'file_type', 'Attach a picture or a PDF of the payment.'); return f }
  const C = (a: Actor) => (level(a, 'commissions') >= 2 ? { sql: '1=1', p: [] as any[] } : { sql: 'c.user_id=?', p: [a.userId] })
  route('GET', '/api/commissions', { needs: ['commissions', 1] }, (a, q) => {
    const w = C(a), mo = /^\d{4}-\d\d$/.test(q.query.month ?? '') ? q.query.month! : local().toFormat('yyyy-MM'), base = `FROM commissions c LEFT JOIN users u ON u.id=c.user_id LEFT JOIN users k ON k.id=c.marked_by LEFT JOIN users pb ON pb.id=c.paid_by WHERE c.deleted_at IS NULL AND ${w.sql}`
    const rows = all(`SELECT c.*, u.name person, k.name marked, pb.name payer, (SELECT COUNT(*) FROM files f WHERE f.resource='staff_payments' AND f.record_id=c.payment_id AND f.deleted_at IS NULL) shots ${base} AND c.month=? ORDER BY c.held_on DESC, c.created_at DESC`, ...w.p, mo)
    const people = all(`SELECT c.user_id id, u.name, SUM(c.amount) earned, SUM(CASE WHEN c.status='Paid' THEN c.amount ELSE 0 END) paid, SUM(CASE WHEN c.status='Unpaid' THEN c.amount ELSE 0 END) unpaid, SUM(c.kind='Booked the meeting') held, SUM(c.kind='Setter leader') led FROM commissions c LEFT JOIN users u ON u.id=c.user_id WHERE c.deleted_at IS NULL AND ${w.sql} AND c.month=? GROUP BY c.user_id ORDER BY earned DESC`, ...w.p, mo)
    const months = all(`SELECT c.month k, SUM(c.amount) earned, SUM(CASE WHEN c.status='Paid' THEN c.amount ELSE 0 END) paid, SUM(c.kind='Booked the meeting') held FROM commissions c WHERE c.deleted_at IS NULL AND ${w.sql} GROUP BY c.month ORDER BY c.month DESC LIMIT 12`, ...w.p).reverse()
    const owed = Number(one(`SELECT COALESCE(SUM(c.amount),0) n FROM commissions c WHERE c.deleted_at IS NULL AND c.status='Unpaid' AND ${w.sql}`, ...w.p)?.n ?? 0), ever = Number(one(`SELECT COALESCE(SUM(c.amount),0) n FROM commissions c WHERE c.deleted_at IS NULL AND ${w.sql}`, ...w.p)?.n ?? 0)
    const r = payRules(), staff = all("SELECT u.id, u.name, s.badge FROM users u LEFT JOIN staff s ON s.user_id=u.id AND s.deleted_at IS NULL WHERE u.status='active' AND (u.role IN ('setter','sales_manager') OR s.badge=?) ORDER BY u.name", LEADER_BADGE)
    const history=q.query.source==='all'||q.query.source==='owed'
    const source=history?all(`SELECT c.*,u.name person ${base} ${q.query.source==='owed'?"AND c.status='Unpaid'":''} ORDER BY c.held_on DESC`,...w.p):undefined
    return { asOf:now(),source,month: mo, rows, people, months, owed, ever, all: level(a, 'commissions') >= 2, rules: { ...r, leaderName: r.leaderId ? one('SELECT name FROM users WHERE id=?', r.leaderId)?.name ?? null : null, staff }, canPay: level(a, 'commissions') >= 3, canSet: level(a, 'commissions') >= 4 }
  })
  route('POST', '/api/commissions/pay', { needs: ['commissions', 3], about: 'Marked commissions paid', kind: 'money', body: z.object({ ids: z.array(z.string()).min(1).max(500), paid: z.boolean() }) }, (a, q) => {
    const made = q.body.paid ? payOut(a, q.body.ids, { paid_on: today() }) : payBack(a, q.body.ids)
    q.note({ action: q.body.paid ? `Marked ${q.body.ids.length} commission(s) paid` : `Marked ${q.body.ids.length} commission(s) unpaid` }); return { payments: made ?? [] }
  })
  // The same, with the screenshot of each person's payment. "later" says the person paying does not have one of them yet.
  route('POST', '/api/commissions/payout', { needs: ['commissions', 3], about: 'Paid commissions', kind: 'money' }, async (a, q) => {
    const { files, fields } = await q.files(), ids = z.array(z.string()).min(1).max(500).safeParse(json(fields.ids, [])); if (!ids.success) throw new AppError(422, 'missing', 'Choose the commissions you paid.')
    const on = String(fields.paid_on ?? ''); if (!/^\d{4}-\d\d-\d\d$/.test(on) || !DateTime.fromISO(on).isValid) throw new AppError(422, 'date', 'Choose the day it was paid.'); if (on > today()) throw new AppError(422, 'date', 'The day it was paid cannot be in the future.')
    const shots = new Map(files.filter((f: any) => String(f.field).startsWith('shot:')).map((f: any) => [String(f.field).slice(5), shotOk(f)])), who = all(`SELECT DISTINCT c.user_id id, u.name FROM commissions c LEFT JOIN users u ON u.id=c.user_id WHERE c.id IN (${ids.data.map(() => '?').join(',')})`, ...ids.data), gap = who.filter((w) => !shots.has(w.id))
    if (gap.length && fields.later !== '1') throw new AppError(422, 'screenshot', `Attach the screenshot of the payment to ${gap.map((w) => w.name).join(' and ')}.`)
    const payments = payOut(a, ids.data, { paid_on: on, method: String(fields.method ?? '').trim().slice(0, 80), note: String(fields.note ?? '').trim().slice(0, 1000), shots })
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
