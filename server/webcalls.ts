// Calls people book on the public Omira website. The website is on another address, so only the two routes here let it in,
// and all it can do is ask which hours are free and leave a request. It never reads a name, a number or a meeting back.
import { z } from 'zod'
import { peopleWith } from './auth.ts'
import { closedOn } from './offdays.ts'
import { AppError, config } from './config.ts'
import { keepHistory, phoneNorm } from './crud.ts'
import { all, insert, now, one, run, tx, update, uuid } from './db.ts'
import { limit, type Route } from './http.ts'
import { notify } from './notify.ts'
import { leadStage } from './rules.ts'
import { leaders } from './setters.ts'
import { DateTime } from './time.ts'
import { TIMEZONES } from '../shared/schema.ts'
import { bothTimes, E } from '../shared/zones.ts'

/** The websites that may send a booking. */
export const SITES = ['https://omirastaffing.com', 'https://www.omirastaffing.com', 'https://olakemfaa.github.io', ...(config.test ? ['http://127.0.0.1:4886'] : [])]
const MINUTES = 15, FIRST = 9, LAST = 16, AHEAD = 14, SOON = 10, OFF = ['12-25', '01-01']
export const ASKED = 'Asked on the website to be called right away'
/** The website's kinds of business, in the words this app uses. */
const KINDS: Record<string, string> = { cleaning: 'Commercial cleaning', landscaping: 'Landscaping', bookkeeping: 'Bookkeeper', print: 'Print shop', hvac: 'HVAC', agency: 'Marketing agency', daycare: 'Daycare', gym: 'Gym', other: 'Other' }

const workday = (d: DateTime) => d.weekday < 6 && !OFF.includes(d.toFormat('MM-dd')) && !closedOn(d.toISODate()!, 'omira')
/** "Call me now" is promised within ten minutes, so it is only offered while somebody can keep that promise. */
export const openNow = (t: DateTime = DateTime.now()) => { const d = t.setZone(E), h = d.hour + d.minute / 60; return workday(d) && h >= FIRST && h < LAST + 1 - SOON / 60 }
/** Every hour that can be booked in the next two weeks, from tomorrow on. */
function hours(t = DateTime.now()) { const today = t.setZone(E).startOf('day'), out: string[] = []; for (let i = 1; i <= AHEAD; i++) { const d = today.plus({ days: i }); if (workday(d)) for (let h = FIRST; h <= LAST; h++) out.push(d.set({ hour: h }).toUTC().toISO()!) } return out }
const busy = (at: string) => !!one("SELECT 1 x FROM meetings WHERE deleted_at IS NULL AND status IN ('Scheduled','Confirmed') AND julianday(starts_at)<julianday(?)+?/1440.0 AND julianday(starts_at)+COALESCE(minutes,30)/1440.0>julianday(?) LIMIT 1", at, MINUTES, at)
/** Their clock, as one of the time zones the app knows. */
function zoneFor(tz: string, at: string) { if (TIMEZONES.includes(tz)) return tz; const d = DateTime.fromISO(at), theirs = d.setZone(tz); return (theirs.isValid && TIMEZONES.find((z) => z.startsWith('America/') && d.setZone(z).offset === theirs.offset)) || E }
const team = () => [...new Set([...leaders(), ...peopleWith('meetings', 4)])]
const nice = (d: string) => `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`

const Ask = z.object({
  id: z.uuid(), when: z.union([z.literal('now'), z.iso.datetime()]), name: z.string().trim().min(1).max(80), phone: z.string().max(30), email: z.email().max(160),
  company: z.string().trim().max(120).default(''), kind: z.string().max(20).default('other'), tasks: z.array(z.string().trim().max(40)).max(10).default([]), hours: z.enum(['', 'Full-time', 'Part-time']).default(''), tz: z.string().max(60).default(E),
  /** A box people never see. Only a robot fills it in. */
  website: z.string().max(300).default(''),
})

export function webCallRoutes(route: Route) {
  const O = { open: true, quiet: true, from: SITES } as const
  route('OPTIONS', '/api/web/calls', { ...O, limit: 60 }, (_a, q) => { q.reply.header('access-control-allow-methods', 'GET, POST').header('access-control-allow-headers', 'content-type').header('access-control-max-age', '86400').status(204).send() })
  route('GET', '/api/web/calls', { ...O, limit: 60 }, (_a, q) => { q.reply.header('cache-control', 'no-store'); return { now: openNow(), free: hours().filter((h) => !busy(h)) } })
  route('POST', '/api/web/calls', { open: true, from: SITES, limit: 10, about: 'Booked a call on the website', kind: 'public', body: Ask }, (_a, q) => {
    const b = q.body, asap = b.when === 'now'
    if (b.website) return { ok: true }
    // The same request twice, after a slow connection, is one booking.
    if (one('SELECT 1 x FROM meetings WHERE id=? UNION SELECT 1 FROM followups WHERE id=?', b.id, b.id)) return { ok: true }
    const phone = phoneNorm(b.phone); if (!/^[2-9]\d{9}$/.test(phone)) throw new AppError(422, 'phone', 'Please check the phone number. It should have 10 digits.')
    if (asap && !openNow()) throw new AppError(409, 'closed', 'We call back right away on weekdays, 9 to 5 Eastern. Please pick a time instead.')
    const at = asap ? new Date(Date.now() + SOON * 60_000).toISOString() : new Date(b.when).toISOString()
    if (!asap && !hours().some((h) => Date.parse(h) === Date.parse(at))) throw new AppError(409, 'time', 'We can’t call at that time. Please pick another one.')
    limit(`webcall:${q.req.ip}`, 6, 60, 'That’s a lot of requests from one connection. Please try again in an hour.'); limit('webcall:all', 60, 60, 'We’re getting a lot of requests right now. Please try again in an hour.')
    const open = Number(one("SELECT (SELECT COUNT(*) FROM meetings WHERE phone=? AND status IN ('Scheduled','Confirmed') AND deleted_at IS NULL AND starts_at>?) + (SELECT COUNT(*) FROM followups f JOIN leads l ON l.id=f.lead_id WHERE l.phone_norm=? AND f.reason=? AND f.status='Open' AND f.deleted_at IS NULL) n", nice(phone), now(), phone, ASKED)!.n)
    if (open >= 2) throw new AppError(409, 'already', 'We already have your request, and we’ll call you.')
    const tz = zoneFor(b.tz, at), kind = KINDS[b.kind] ?? 'Other', title = b.company || b.name, tasks = b.tasks.filter(Boolean), t = now()
    const about = ['Booked on the website.', tasks.length ? `Would hand over first: ${tasks.join(', ')}.` : '', b.hours ? `Looking at ${b.hours.toLowerCase()}.` : '']
    const lead = tx(() => {
      // Checked again inside, so two people cannot take the same hour.
      if (!asap && busy(at)) throw new AppError(409, 'taken', 'Somebody just took that time. Please pick another one.')
      // A business we already know keeps its own details: anybody can type a phone number, so nothing on it is changed.
      let l = one("SELECT id, business_name, do_not_call FROM leads WHERE phone_norm=? AND deleted_at IS NULL ORDER BY (lead_at IS NULL), last_called_at DESC LIMIT 1", phone)
      if (!l) { l = { id: uuid(), business_name: title, do_not_call: 0 }; insert('leads', { id: l.id, business_name: title, phone: nice(phone), phone_norm: phone, email: b.email.toLowerCase(), email_from: 'Typed on the website', dm_name: b.name.split(/\s+/)[0]!, industry: kind, stage: 'New lead', attempts: 0, lead_at: t, curator_name: 'Omira website', created_at: t, updated_at: t }); keepHistory(null, 'leads', l.id as string, 'added', { source: [null, 'Omira website'] }) }
      if (l.do_not_call) about.push('This number is marked Do not call, but the person asked for this call.')
      const id = l.id as string, note = [...about, `Name ${b.name}, email ${b.email}${b.company ? `, business ${b.company}` : ''}.`].filter(Boolean).join(' ')
      if (asap) { leadStage(id, 'Interested', null); insert('followups', { id: b.id, due_at: at, lead_id: id, reason: ASKED, kind: 'Callback', owner_id: null, status: 'Open', priority: 'High', timezone: tz, notes: note, tries: 0, created_at: t, updated_at: t }); update('leads', id, { next_call_at: at }) }
      else { leadStage(id, 'Meeting booked', null); insert('meetings', { id: b.id, title, lead_id: id, starts_at: at, minutes: MINUTES, timezone: tz, status: 'Scheduled', contact_name: b.name, phone: nice(phone), email: b.email.toLowerCase(), mode: 'Phone', industry: kind, reason: about.filter(Boolean).join(' '), created_at: t, updated_at: t }); keepHistory(null, 'meetings', b.id, 'added', { source: [null, 'Omira website'] }) }
      return id
    })
    const who = `${b.name}${b.company ? `, ${b.company}` : ''}`
    if (asap) notify(team(), { title: `Call now: ${b.name}`, body: `${nice(phone)}. ${who} asked on the website to be called within ${SOON} minutes.`, link: `/r/leads/${lead}`, kind: 'sales', once: `webcall:${b.id}:0`, must: true })
    else notify(team(), { title: 'A call was booked on the website', body: (z) => `${who}, ${bothTimes(at, z, tz, true)}`, link: `/r/meetings/${b.id}`, kind: 'sales', once: `webcall:${b.id}`, must: true })
    q.note({ target: title, link: asap ? `/r/leads/${lead}` : `/r/meetings/${b.id}`, detail: { when: asap ? 'Right away' : at } }); return { ok: true }
  })
}

/** Once a minute: somebody was promised a call within ten minutes. Phones ring again after 4 and 8 minutes, until somebody has called them. */
export function chaseWebCalls() {
  for (const f of all("SELECT f.id, f.created_at, f.lead_id, l.phone, l.business_name name FROM followups f JOIN leads l ON l.id=f.lead_id WHERE f.reason=? AND f.status='Open' AND f.deleted_at IS NULL AND f.created_at>? AND COALESCE(l.last_called_at,'')<f.created_at", ASKED, new Date(Date.now() - 30 * 60_000).toISOString())) {
    const min = (Date.now() - Date.parse(f.created_at)) / 60_000, step = min >= 8 ? 8 : min >= 4 ? 4 : 0; if (!step) continue
    notify(team(), { title: `Still waiting: ${f.name}`, body: `${f.phone}. They asked ${Math.floor(min)} minutes ago, and we promised to call within ${SOON}.`, link: `/r/leads/${f.lead_id}`, kind: 'sales', once: `webcall:${f.id}:${step}`, must: true })
  }
}
