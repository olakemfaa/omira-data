// How sure OMIRA DATA is that an email or a decision-maker's name is right, from 0 to 100.
// Under 70 is still kept and shown, but only used when somebody chooses to.
// Three things are kept apart: how good the source is (the score), whether the mail server accepts the address (the check),
// and whether a person confirmed it (Right person, or a reply). A server that accepts an address does not prove whose it is.
export const SURE = 70
export const FREE = /^(gmail|googlemail|yahoo|ymail|rocketmail|aol|hotmail|outlook|icloud|mac|msn|comcast|verizon|live|me|att|bellsouth|sbcglobal|optonline|optimum|earthlink|cox|charter|juno|netzero|frontier|frontiernet|twc|roadrunner|proton|protonmail|mail|gmx|zoho|windstream)\./
const ROLE = /^(info|office|contact|hello|admin|sales|support|service|services|team|mail|inquiries|inquiry|enquiries|help|booking|bookings|reception|frontdesk|front\.desk|billing|accounts|accounting|hr|jobs|careers|marketing|general|customerservice|cs)$/
/** What a mailbox check found, in words a person can read. */
export const CHECKS = { ok: 'Server accepts it', any: 'Server accepts any address', unknown: 'Could not check', bad: 'Mailbox does not exist', bounced: 'Bounced' } as const
export type CheckKey = keyof typeof CHECKS
export const checkKey = (s: any): CheckKey | '' => { const t = String(s ?? ''); if (t in CHECKS) return t as CheckKey; return (Object.entries(CHECKS).find(([, v]) => v === t)?.[0] as CheckKey) ?? '' }
export const GUESSED = "Guessed from the DM's name"
/** A guess stays under this until something other than the guess itself backs it up. */
const GUESS_MAX = 65, AGENT_MAX = 60

const domainOf = (e: string) => String(e ?? '').split('@')[1]?.toLowerCase() ?? ''
export const siteHost = (u: any) => { try { return new URL(/^https?:/i.test(u) ? u : 'http://' + u).hostname.replace(/^www\d?\./, '').toLowerCase() } catch { return '' } }
const sameSite = (d: string, site: string) => !!d && !!site && (d === site || d.endsWith('.' + site) || site.endsWith('.' + d))
const kindOf = (from: string): 'web' | 'official' | 'directory' | 'guess' | 'unknown' => {
  const f = from.toLowerCase(); if (!f || /before sources|import|by hand|team/.test(f)) return 'unknown'; if (f === GUESSED.toLowerCase()) return 'guess'; if (/website/.test(f)) return 'web'
  if (/sba|license|licen[cs]e|registry|records|state|city|certified|health provider|npi/.test(f)) return 'official'; return 'directory'
}
const letters = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '')
/** Names a person in an email address, like jane@, jane.smith@ or jsmith@ for Jane Smith. Whole parts only: Ann is not joanne@. */
export function namesPerson(email: string, person: string) {
  const local = String(email ?? '').split('@')[0]!.toLowerCase(), parts = local.split(/[._+-]+/).map(letters).filter(Boolean), all = letters(local), w = String(person ?? '').split(/\s+/).map(letters).filter((x) => x.length > 1); if (!all || !w.length) return false
  const f = w[0]!, l = w.length > 1 ? w.at(-1)! : ''
  return parts.includes(f) || (!!l && parts.includes(l)) || [f, l && f + l, l && l + f, l && f[0] + l, l && f + l[0]].filter(Boolean).includes(all)
}
const cap = (n: number) => Math.max(0, Math.min(97, Math.round(n)))
/** Measured accuracy of a source, once enough of its emails or names were checked, replaces half of the starting guess. */
const blend = (n: number, learned?: number) => (learned === undefined ? n : (n + learned) / 2)

export type EmailIn = { email: string; from?: string | null; website?: string | null; check?: string | null; person?: string | null; learned?: Record<string, number> }
/** How good the source of an email is. The mailbox check moves it only a little, because a server saying yes does not prove the address is theirs. */
export function emailScore(o: EmailIn): number | null {
  const e = String(o.email ?? '').trim().toLowerCase(); if (!e || !e.includes('@')) return null
  const d = domainOf(e), site = siteHost(o.website ?? ''), from = String(o.from ?? ''), k = kindOf(from), free = FREE.test(d), match = sameSite(d, site), check = checkKey(o.check)
  if (check === 'bad' || check === 'bounced') return 3
  let n = k === 'guess' ? 40 : k === 'web' ? (match ? 90 : free ? 80 : 60) : k === 'official' ? (match ? 88 : free ? 85 : 80) : k === 'directory' ? (match ? 80 : free ? 65 : 50) : match ? 75 : free ? 65 : 55
  if (k !== 'guess') n = blend(n, o.learned?.[from])
  if (k !== 'guess' && o.person && namesPerson(e, o.person)) n += 5
  if (check === 'ok') n += k === 'guess' ? 20 : 5
  else if (check === 'any' && k === 'guess') n = 35
  return cap(k === 'guess' ? Math.min(n, GUESS_MAX) : n)
}
export type PersonIn = { person: string; from?: string | null; title?: string | null; email?: string | null; emailFrom?: string | null; check?: string | null; learned?: Record<string, number> }
export function personScore(o: PersonIn): number | null {
  const p = String(o.person ?? '').trim(); if (!p) return null
  const t = String(o.title ?? '').toLowerCase(), from = String(o.from ?? ''), k = kindOf(from), agent = /registered agent/.test(t)
  let n = agent ? 55 : /authori[sz]ed/.test(t) ? 70 : /owner|founder|president|ceo|chair|proprietor|principal|managing member|member or manager|managing partner|partner|governor/.test(t) ? 85 : /general manager|operations|director|manager/.test(t) ? 70 : /contact|managing individual|officer/.test(t) ? 75 : 65
  if (k === 'unknown') n = Math.min(n, 65); if (!p.includes(' ')) n -= 5
  n = blend(n, o.learned?.[from])
  if (o.email && kindOf(String(o.emailFrom ?? '')) !== 'guess' && namesPerson(o.email, p) && !['bad', 'bounced'].includes(checkKey(o.check))) n += 10
  if (/possible match/.test(t)) n = Math.min(n, 50) // the same name in another filing is a lead to check, not a match
  return cap(agent ? Math.min(n, AGENT_MAX) : n)
}
export const isRole = (e: string) => ROLE.test(String(e ?? '').split('@')[0]!.toLowerCase())
/** The addresses a business most likely gave its owner, best first. */
export function guessEmails(person: string, domain: string): string[] {
  const w = String(person ?? '').split(/\s+/).map(letters).filter((x) => x.length > 1); if (!w.length || !domain) return []
  const f = w[0]!, l = w.length > 1 ? w.at(-1)! : '', out = l ? [`${f}@`, `${f}.${l}@`, `${f}${l}@`, `${f[0]}${l}@`, `${l}@`, `${f[0]}.${l}@`] : [`${f}@`]
  return [...new Set(out)].map((x) => x + domain)
}
/** Puts a note line in once. */
export const addNote = (notes: any, line: string) => { const n = String(notes ?? '').trim(); return n.includes(line) ? n : [n, line].filter(Boolean).join(' ') }
/** Other emails found for the same business, in a form a person can read and the app can read back. */
export type Alt = { email: string; from: string; score: number | null; check?: string }
export const altsText = (l: Alt[]) => l.map((a) => `${a.email} (${a.from || 'unknown source'}${a.score !== null && a.score !== undefined ? `, ${a.score}% sure` : ''}${a.check ? `, ${CHECKS[a.check as CheckKey] ?? a.check}` : ''})`).join('; ')
