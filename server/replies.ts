// Email replies: when a real person answers one of our emails in Mailstream, that business goes to the top of the call list.
// Out-of-office notes, ticket systems, bounces and "we got your message" answers are kept apart and never alert anybody.
import { z } from 'zod'
import { AppError, notFound } from './config.ts'
import { all, count, insert, now, one, run, saveSetting, setting, update } from './db.ts'
import { level, peopleWith, type Actor } from './auth.ts'
import { addFollow, nextWeekday } from './chase.ts'
import { leaders } from './setters.ts'
import { rowZone } from './geo.ts'
import { type Route } from './http.ts'
import { notify } from './notify.ts'
import { askMail, mailLink, mailSite } from './mailstream.ts'
import { stopWriting } from './outbox.ts'
import { ownMailboxes } from './senders.ts'
import { DateTime, dayOf, period } from './time.ts'

type Thread = { id: string; subject?: string; label?: string; last_at: string; unread?: number; has_reply?: number; first_name?: string; last_name?: string; company?: string; email?: string; provider?: string; other?: string; last_text?: string }
const MACHINE = /^(?:.*[._-])?(?:no-?reply|do-?not-?reply|donotreply|mailer-daemon|postmaster|bounces?|notifications?|auto-?(?:reply|responder|mailer|confirm)|automated|alerts?|system|ticket(?:s|ing)?|helpdesk)(?:[+._-].*)?@/i
const SUBJECT = /\b(?:automatic(?:ally)? (?:reply|generated|response)|auto(?:matic|mated)?[- ]?(?:reply|response|responder)|out of (?:the )?office|away from (?:the |my )?(?:office|desk|email)|on (?:vacation|holiday|leave)|undeliver(?:able|ed)|delivery (?:status notification|has failed|failure|incomplete)|mail delivery (?:failed|subsystem)|returned mail|address not found|message (?:blocked|rejected|not delivered)|(?:ticket|case|request) (?:received|created|opened|#)|we (?:have |'ve )?received your|verify your email|confirm your email)\b|\[(?:ticket|case|request)?\s*#?\d{3,}\]/i
const TEXT = /\b(?:this is an? (?:auto(?:matic|mated)|system)|(?:auto(?:matic(?:ally)?|mated)) (?:reply|response|message|e-?mail|generated)|do not (?:reply|respond) to this|please do not reply|this (?:mailbox|inbox|email address|address) is (?:not|no longer|un)[ -]?(?:being )?(?:actively |currently |regularly )?(?:monitored\w*|checked|in use|active)|(?:i am|i'm|i will be|i'll be|we are|we're|we will be|our office (?:is|will be)|the office (?:is|will be)) (?:currently |presently )?(?:out of (?:the )?office|away (?:from (?:the|my) office|until|on)|on (?:vacation|annual leave|leave|maternity|paternity|holiday)|closed (?:until|from)|traveling|unavailable until)|limited access to (?:my )?e-?mail|thank(?:s| you) for (?:contacting|reaching out to|e-?mailing|your (?:e-?mail|message|inquiry|enquiry|interest in|submission))[^.!]{0,80}[.!]?\s*(?:we|a member|someone|one of|our team|your)\b[^.!]{0,90}\b(?:will|shall|'ll|has been|is important|as soon as|within|shortly)|(?:a member of our (?:team|staff)|someone (?:from our team)?|our team|a representative) will (?:be in touch|get back|respond|reply|contact|reach out)|your (?:ticket|case|request|message) (?:number|id|has been (?:received|created|logged))|ticket (?:id|number|#)|is no longer (?:with|employed|working)|in your reply,? (?:please )?(?:keep|do not change) the subject|click (?:here )?to (?:verify|confirm)|to release your message)\b/i
/** Machines say this, but people do too. With a question in it, a person wrote it. */
const MAYBE = /\b(?:(?:we|i) (?:have |'ve )?(?:received|got) your (?:e-?mail|message|inquiry|enquiry|request|submission)|(?:office|we) (?:is|are|will be) closed (?:for|on))\b/i
/** A person wrote this, or a machine did. When it is not clear it counts as a person: a missed customer costs more than one extra look. */
export function whoWrote(t: Thread): { person: boolean; why: string } {
  const from = String(t.other || t.email || '').toLowerCase(), no = (why: string) => ({ person: false, why }), text = String(t.last_text ?? '').replace(/[\u2018\u2019]/g, "'")
  if (t.label === 'bounce') return no('The email came back'); if (t.label === 'away') return no('An out-of-office note'); if (t.label === 'complaint') return no('A spam report'); if (MACHINE.test(from)) return no('Sent from an address nobody reads'); if (SUBJECT.test(String(t.subject ?? '').replace(/[\u2018\u2019]/g, "'"))) return no('The subject says it is automatic'); if (TEXT.test(text) || (MAYBE.test(text) && !/\?|\bcall\b/.test(text))) return no('The words of an automatic answer'); return { person: true, why: '' }
}
/** Our own mailboxes and our own team are not customers: test emails between us never count. */
export function ours(email: string): boolean { const at = email.split('@')[1] ?? '', site = (() => { try { return new URL(mailSite() || '').hostname.replace(/^www\./, '').toLowerCase() } catch { return '' } })(); return !!at && (ownMailboxes().has(email) || (!!site && (at === site || at.endsWith('.' + site))) || !!one('SELECT 1 x FROM users WHERE lower(email)=?', email) || !!one('SELECT 1 x FROM staff WHERE lower(email)=? AND deleted_at IS NULL', email)) }
const active = (id?: string | null) => (id && one("SELECT 1 x FROM users WHERE id=? AND status='active'", id) ? id : null)
/** Whoever has the lead, then whoever called it last, then the leader of the setters. */
const whose = (l: any) => active(l?.owner_id) ?? active(l && one('SELECT user_id FROM calls WHERE lead_id=? AND deleted_at IS NULL AND user_id IS NOT NULL ORDER BY started_at DESC LIMIT 1', l.id)?.user_id) ?? active(leaders()[0]) ?? active(one("SELECT id FROM users WHERE status='active' AND role='owner' ORDER BY created_at LIMIT 1")?.id)
const callAt = (tz: string) => { const d = DateTime.now().setZone(tz); return d.weekday <= 5 && d.hour >= 9 && d.hour < 17 ? now() : d.weekday <= 5 && d.hour < 9 ? d.set({ hour: 9, minute: 0, second: 0, millisecond: 0 }).toUTC().toISO()! : nextWeekday(tz, '09:00') as string }
const leadOf = (email: string) => (email ? one("SELECT * FROM leads WHERE lower(email)=? AND email IS NOT NULL AND deleted_at IS NULL ORDER BY COALESCE(do_not_call,0), lead_at IS NULL, attempts DESC LIMIT 1", email) : null)

function alertFor(r: any) {
  const l = r.lead_id ? one('SELECT * FROM leads WHERE id=? AND deleted_at IS NULL', r.lead_id) : null, name = l?.business_name || r.company || r.name || r.email, owner = whose(l), said = String(r.text ?? '').trim()
  let follow: string | null = null; if (l && !l.do_not_call && l.phone) { const reason = `They replied to our email${said ? `: "${said.slice(0, 180)}"` : ''}`, had = one("SELECT id, owner_id FROM followups WHERE lead_id=? AND kind='Email reply' AND status='Open' AND deleted_at IS NULL", l.id); if (had) { update('followups', had.id, { reason, due_at: callAt(rowZone(l)), updated_at: now() }); follow = had.id } else follow = addFollow(null, { due_at: callAt(rowZone(l)), reason, owner_id: owner, kind: 'Email reply', lead_id: l.id, timezone: rowZone(l), priority: 'High' }) }
  notify([...new Set([...(follow ? [] : [owner]), ...leaders(), ...peopleWith('outbox', 4)])].filter((x) => !follow || x !== owner), { title: `${name} replied to our email`, body: said ? `"${said.slice(0, 160)}"${follow ? '' : '. Not on the call list: we have no phone number for it.'}` : 'Open it in Mailstream to read it.', link: '/sales/messages/replies', kind: 'sales', once: `reply:${r.thread_id}:${r.at}` }); return follow
}
/** New answers in Mailstream since the last look. The practice mailbox never counts. */
export function takeReplies(threads: Thread[]) {
  for (const { email } of all('SELECT DISTINCT email FROM mail_replies WHERE follow_id IS NULL')) if (email && ours(email)) run('DELETE FROM mail_replies WHERE email=? AND follow_id IS NULL', email)
  let people = 0; const since = new Date(Date.now() - 3 * 864e5).toISOString()
  for (const t of threads) {
    if (!t?.id || !t.last_at || t.provider === 'practice' || t.has_reply === 0) continue; const was = one('SELECT * FROM mail_replies WHERE thread_id=?', t.id); if (was && (was.at >= t.last_at || !t.unread)) continue
    const email = String(t.email || t.other || '').trim().toLowerCase(); if (ours(email)) continue; const l = leadOf(email) ?? leadOf(String(t.other ?? '').toLowerCase()), w = whoWrote(t), state = t.label === 'opt_out' ? 'Stop' : !w.person ? 'Automatic' : t.label === 'not_interested' ? 'Said no' : 'Reply'
    const row: any = { lead_id: l?.id ?? null, sheet_id: l?.sheet_id ?? null, email, name: [t.first_name, t.last_name].filter(Boolean).join(' ') || null, company: l?.business_name ?? t.company ?? null, subject: String(t.subject ?? '').slice(0, 300), text: String(t.last_text ?? '').slice(0, 400), label: t.label ?? 'unknown', at: t.last_at, state, why: w.why || null, seen_at: null }
    // A later out-of-office note does not undo an earlier answer from a person.
    if (was && state === 'Automatic' && was.state !== 'Automatic') { run('UPDATE mail_replies SET at=? WHERE thread_id=?', t.last_at, t.id); continue }
    if (was) run('UPDATE mail_replies SET lead_id=?, sheet_id=?, email=?, name=?, company=?, subject=?, text=?, label=?, at=?, state=?, why=?, seen_at=NULL WHERE thread_id=?', row.lead_id, row.sheet_id, row.email, row.name, row.company, row.subject, row.text, row.label, row.at, row.state, row.why, t.id); else insert('mail_replies', { thread_id: t.id, ...row, follow_id: null, created_at: now() })
    if (state === 'Stop' && email) void stopWriting(email, 'reply'); if (state === 'Reply') { people++; if (t.last_at >= since) run('UPDATE mail_replies SET follow_id=? WHERE thread_id=?', alertFor({ ...row, thread_id: t.id }), t.id) }
  } return people
}
let going = false
export async function checkReplies() { if (going || !mailLink()) return null; going = true; try { const b = await askMail('/api/threads?box=all'), n = takeReplies(b?.threads ?? []); saveSetting('replies_checked', now()); return n } finally { going = false } }

export function replyRoutes(route: Route) {
  const mine = (a: Actor) => (level(a, 'outbox') >= 3 ? { sql: '', p: [] as any[] } : { sql: ' AND EXISTS (SELECT 1 FROM followups f WHERE f.id=r.follow_id AND f.owner_id=?)', p: [a.userId] })
  route('GET', '/api/replies', { needs: ['outbox', 1] }, (a, q) => {
    const m = mine(a), s = period(q.query.period || '30', q.query.from, q.query.to), show = q.query.show || 'people', w = show === 'auto' ? " AND r.state='Automatic'" : show === 'no' ? " AND r.state IN ('Said no','Stop')" : show === 'all' ? '' : " AND r.state='Reply'", page = Math.max(1, Number(q.query.page) || 1), base = `FROM mail_replies r WHERE r.at>=? AND r.at<?${m.sql}`, P = [s.from, s.to, ...m.p]
    const call = '(SELECT MIN(c.started_at) FROM calls c WHERE c.lead_id=r.lead_id AND c.deleted_at IS NULL AND c.started_at>r.at)', L = all(`SELECT r.state, r.label, r.at, ${call} called, EXISTS (SELECT 1 FROM meetings x WHERE x.lead_id=r.lead_id AND x.deleted_at IS NULL AND x.created_at>r.at) met ${base}`, ...P), H = L.filter((x) => x.state === 'Reply'), wait = H.filter((x) => x.called).map((x) => (Date.parse(x.called) - Date.parse(x.at)) / 36e5).sort((x, y) => x - y), group = (f: (x: any) => string) => { const o = new Map<string, number>(); for (const x of H) o.set(f(x), (o.get(f(x)) ?? 0) + 1); return [...o].map(([k, n]) => ({ k, n })).sort((x, y) => y.n - x.n) }
    const days = new Map<string, { people: number; auto: number }>(); for (let d = DateTime.fromISO(s.fromDay), i = 0; d.toISODate()! <= s.toDay && i < 400; d = d.plus({ days: 1 }), i++) days.set(d.toISODate()!, { people: 0, auto: 0 }); for (const x of L) { const d = days.get(dayOf(x.at)); if (d) d[x.state === 'Automatic' ? 'auto' : 'people']++ }
    const WORDS: Record<string, string> = { interested: 'Interested', question: 'Asked a question', unknown: 'Something else', not_interested: 'Not interested' }
    return { on: !!mailLink(), site: mailSite(), checked: setting<string | null>('replies_checked', null), edit: level(a, 'outbox') >= 3, page, total: count(`SELECT COUNT(*) n ${base}${w}`, ...P),
      rows: all(`SELECT r.*, l.phone, l.town, l.state place, l.zip_code, l.do_not_call, s.name sheet, u.name owner, f.status follow, f.due_at, ${call} called FROM mail_replies r LEFT JOIN main.leads l ON l.id=r.lead_id AND l.deleted_at IS NULL LEFT JOIN sheets s ON s.id=r.sheet_id LEFT JOIN followups f ON f.id=r.follow_id LEFT JOIN users u ON u.id=f.owner_id WHERE r.at>=? AND r.at<?${m.sql}${w} ORDER BY r.at DESC LIMIT 40 OFFSET ${(page - 1) * 40}`, ...P).map((r) => ({ id: r.thread_id, lead_id: r.lead_id, email: r.email, name: r.name, company: r.company, subject: r.subject, text: r.text, what: r.state === 'Reply' ? WORDS[r.label] ?? 'Something else' : r.state === 'Stop' ? 'Asked us to stop' : r.state === 'Said no' ? 'Not interested' : 'Automatic', state: r.state, why: r.why, at: r.at, phone: r.do_not_call ? null : r.phone, place: [r.town, r.place].filter(Boolean).join(', '), tz: r.lead_id ? rowZone({ state: r.place, zip_code: r.zip_code, town: r.town }) : null, sheet: r.sheet, owner: r.owner, open: r.follow === 'Open', called: r.called })),
      numbers: { people: H.length, no: L.filter((x) => x.state === 'Said no' || x.state === 'Stop').length, auto: L.filter((x) => x.state === 'Automatic').length, called: wait.length, hours: wait.length ? wait[Math.floor(wait.length / 2)] : null, met: H.filter((x) => x.met).length, kinds: group((x) => WORDS[x.label] ?? 'Something else'), days: [...days].map(([day, x]) => ({ day, ...x })) } }
  })
  route('POST', '/api/replies/check', { needs: ['outbox', 3], limit: 10, about: 'Checked Mailstream for replies', kind: 'sales' }, async () => { if (!mailLink()) throw new AppError(409, 'mailstream_sign_in', 'Connect Mailstream on Connections first.'); return { found: (await checkReplies()) ?? 0 } })
  route('POST', '/api/replies/:id/person', { needs: ['outbox', 3], about: 'Corrected an email reply', kind: 'sales', body: z.object({ person: z.boolean() }) }, (_a, q) => {
    const r = one('SELECT * FROM mail_replies WHERE thread_id=?', q.params.id); if (!r) throw notFound('That reply'); q.note({ target: r.company ?? r.email }); if (q.body.person) { run("UPDATE mail_replies SET state='Reply', why=NULL WHERE thread_id=?", r.thread_id); run('UPDATE mail_replies SET follow_id=? WHERE thread_id=?', alertFor(r), r.thread_id) } else { run("UPDATE mail_replies SET state='Automatic', why='Marked by hand', follow_id=NULL WHERE thread_id=?", r.thread_id); if (r.follow_id) run("UPDATE followups SET status='Canceled', updated_at=? WHERE id=? AND status='Open'", now(), r.follow_id) }
  })
}
