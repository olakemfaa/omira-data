// Plain questions about numbers and lists are answered straight from the records, at once, with no AI in between.
// It only steps in when every word of the question is understood. Anything else goes to the AI.
import { level, type Actor } from './auth.ts'
import { list } from './crud.ts'
import { lookup, span, type Seen } from './lookups.ts'
import { numbers, setterProgress } from './sales.ts'
import { business, collections, stats } from './stats.ts'
import { before } from './lookups.ts'
import { dayOf, today } from './time.ts'
import { all, count } from './db.ts'
import { dashboard, shiftsOn } from './tools.ts'
import { byKey, SETTER_DIALS } from '../shared/schema.ts'

const FILL = new Set('am so ok okay hey and how many much number numbers total do does did we i you have has had get got there are is was were the a an of in our my me us to for now right currently today yesterday this last past week month year show tell give list all who which what any far altogether it be been that on at please can see everyone everybody people person anybody anyone whats s'.split(' '))
const $ = (n: unknown) => '$' + (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }), n = (x: number, one: string, many = one + 's') => `${x.toLocaleString('en-US')} ${x === 1 ? one : many}`
const and = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)
const SAID: Record<string, string> = { today: 'today', yesterday: 'yesterday', week: 'this week', last_week: 'last week', month: 'this month', last_month: 'last month' }
type Way = { need: RegExp; words: string; go: (a: Actor, t: string, when: string | null, seen: Seen) => Promise<string | null> }

/** A list of records: how many, and the first few names. */
const some = (section: string, filters: Record<string, string>, words: string, need: RegExp, say: (total: number) => string, extra?: (x: any) => string): Way => ({ words, need, go: async (a, _t, when, seen) => {
  const r = byKey[section]!; if (when || level(a, r.module) < 1) return null; await lookup(a, 'find', { section, filters }, seen)
  const d = list(a, r, { ...Object.fromEntries(Object.entries(filters).map(([k, v]) => [`f.${k}${v.includes(',') ? '.in' : ''}`, v.replace(/,\s*/g, '|')])), size: '8', counts: '0' }), own = level(a, r.module) === 1 ? ' These are only your own.' : ''
  return `${say(d.total)}${d.total ? `\n${d.rows.map((x: any) => `- ${[x[r.title + '__name'] ?? x[r.title], extra?.(x)].filter(Boolean).join(', ')}`).join('\n')}${d.total > d.rows.length ? `\nand ${d.total - d.rows.length} more.` : ''}` : ''}${own}` } })

const WAYS: Way[] = [
  { need: /\b(dials?|calling|setters?|calls?)\b/, words: 'dial dials calling calls call more still left need needed remaining goal goals target targets daily met hit meet reach reached their setter setters team done finished quota',
    go: async (a, t, when, seen) => {
      if (!/\b(left|remaining|more|need|needed|goal|goals|quota|targets?)\b/.test(t) || (when && when !== 'today') || level(a, 'appointments') < 1) return null
      const mine = level(a, 'appointments') === 1 || /\b(i|my|me)\b/.test(t)
      const u = mine ? a.userId : undefined
      const rows = setterProgress(numbers(span('today'), u), u)
      if (!rows.length) return mine ? null : 'There are no active setter accounts to check today.'
      seen.links.push({ title: 'Calling numbers', link: '/sales/setting' })
      seen.calls.push({ name: 'calling', args: { period: 'today', ...(mine ? { person: 'me' } : {}) } })
      const detail = rows.slice(0, 20).map(r => (mine ? 'You' : r.name) + ' · ' + (r.recorded ? n(r.dials, 'dial') + ', ' + n(r.bookings, 'booking') : 'no entries yet') + '. ' + (r.met ? 'Goal met. ' : '') + r.reason + '.')
      const headline = mine ? '' : rows.filter(r => r.met).length + ' of ' + rows.length + ' setters met the goal today.\n'
      return headline + detail.join('\n') + '\nThe daily goal is ' + SETTER_DIALS + ' dials or one booking per setter.'
    } },
  { need: /\b(owed|outstanding|receivables|still to collect|left to collect|owe us|unpaid)\b/, words: 'owed owe outstanding receivables still left collect clients money unpaid cash',
    go: async (a, t, when, seen) => {
      if (level(a, 'client_payments') < 2 || /\b(who|how many|which|list)\b/.test(t) || (when && !['month', 'last_month'].includes(when))) return null
      const m = span(when ?? 'month').fromDay.slice(0, 7), x = collections(m)
      seen.links.push({ title: 'Client payments', link: '/money/clients?month=' + m })
      return $(x.owed) + ' outstanding for ' + m + '. ' + $(x.collected) + ' collected against ' + $(x.expected) + ' expected. Refunds are excluded and balances are calculated per client.'
    } },
  { need: /\bhow many\b.*\bclients?\b|\bnumber of clients\b/, words: 'client clients active paying', go: async (a, t, when, seen) => {
    if (/\bpaying\b/.test(t)) {
      if (level(a, 'clients') < 2 || level(a, 'client_payments') < 2 || (when && when !== 'month' && when !== 'today')) return null
      const m = today().slice(0, 7)
      const paid = count("SELECT COUNT(DISTINCT c.id) n FROM clients c JOIN client_payments p ON p.client_id=c.id WHERE c.deleted_at IS NULL AND c.status='Active' AND p.deleted_at IS NULL AND p.month=? AND p.actual>0 AND COALESCE(p.status,'')<>'Refunded'", m)
      seen.links.push({ title: 'Client payments', link: '/money/clients?month=' + m })
      return n(paid, 'active client') + ' with a payment recorded for ' + m + '. Each client counts once. Partial payments count and refunds are excluded.'
    }
    if (when && when !== 'today') return null; if (level(a, 'clients') < 1) return null; if (level(a, 'ops_stats') < 2 || level(a, 'clients') < 2) { const d = list(a, byKey.clients!, { 'f.status': 'Active', size: '1', counts: '0' }), own = level(a, 'clients') === 1; seen.links.push({ title: 'Clients', link: '/r/clients' }); return own ? `${n(d.total, 'active client')} that you work with.` : `${n(d.total, 'active client')}.` } const b: any = business(a), c = b.clients, more = [c.onboarding && `${c.onboarding} onboarding`, c.paused && `${c.paused} paused`, c.ended && !/active|paying/.test(t) && `${c.ended} ended`].filter(Boolean) as string[]; await lookup(a, 'business', {}, seen); seen.charts.length = 0; return `${n(c.active, 'active client')}.${more.length ? ` Also ${and(more)}.` : ''} The goal is ${b.goal.target} by ${b.goal.by}, so ${Math.max(0, b.goal.target - b.goal.now)} to go.` } },
  { need: /\b(collect(ed)?|revenue|profit|make|made|bring|brought|earn(ed)?|money)\b/, words: 'collect collected revenue profit make made making bring brought earn earned money clients from after paying staff cash', go: async (a, t, when, seen) => {
    if (level(a, 'ops_stats') < 2) return null; const b: any = business(a); if (!b.money || typeof b.mrr !== 'number' || typeof b.payroll !== 'number') return null; const m = b.trend.at(-1), p = b.trend.at(-2); if (/\b(profit|after paying)\b/.test(t) && !when) { await lookup(a, 'business', {}, seen); return `${$(b.grossProfit)} a month is left after paying staff${b.margin !== null ? `, a ${b.margin}% margin` : ''}. Active clients pay ${$(b.mrr)} and staff pay is ${$(b.payroll)}${b.payrollEstimated ? ', partly estimated from hours' : ''}. Other costs are not taken off.` }
    if (/\b(paying|staff|after)\b/.test(t)) return null; if (when === 'last_month') { await lookup(a, 'business', {}, seen); return `${$(p.collected)} was collected last month. After ${$(p.payroll)} in staff pay and ${$(p.expenses)} in other costs, ${$(p.profit)} was left.` } if (when && when !== 'month') return null
    if (/\bprofit\b/.test(t)) { await lookup(a, 'business', {}, seen); return `${$(m.profit)} so far this month: ${$(m.collected)} collected, less ${$(m.payroll)} in staff pay and ${$(m.expenses)} in other costs.` }
    await lookup(a, 'business', {}, seen); return `${$(m.collected)} collected so far this month, out of ${$(m.expected)} expected.${m.owed > 0 ? ` ${$(m.owed)} is still to collect.` : ''} Last month it was ${$(p.collected)}.` } },
  { need: /\b(dials?|calls?|bookings?|booked)\b/, words: 'dial dials dialed call calls calling booking bookings booked made make meetings doing', go: async (a, t, when, seen) => {
    if (level(a, 'appointments') < 1 || /\bwho\b/.test(t) || (/\b(people|person|call|calling)\b/.test(t) && !/\b(calls|dials?|bookings?|booked)\b/.test(t))) return null; const p = when ?? 'today', mine = level(a, 'appointments') < 2 || /\b(i|my|me)\b/.test(t), s = span(p), u = mine ? a.userId : undefined, x = numbers(s, u).total, y = numbers(before(s), u).total, then = SAID[p] ?? s.label.toLowerCase(); await lookup(a, 'calling', { period: p, ...(mine && level(a, 'appointments') >= 2 ? { person: 'me' } : {}) }, seen)
    if (!x.dials && !x.bookings) return `No calls are logged ${then}${mine ? ' for you' : ''}.${y.dials ? ` Before that there were ${n(y.dials, 'dial')} and ${n(y.bookings, 'booking')}.` : ''}`; return `${mine ? 'You made' : 'The team made'} ${n(x.dials, 'dial')} ${then}: ${x.spoken.toLocaleString('en-US')} picked up and talked, and ${n(x.bookings, 'meeting')} booked.${y.dials ? ` The ${p === 'today' || p === 'yesterday' ? 'day' : 'stretch'} before was ${n(y.dials, 'dial')} and ${n(y.bookings, 'booking')}.` : ''}` } },
  { need: /\b(working|clocked|clock|late|shifts?)\b/, words: 'working clocked clock in shift shifts late not yet assistants staff online', go: async (a, t, when, seen) => {
    if (level(a, 'worklog') < 2 || (when && when !== 'today') || /\b(how many hours|month|week)\b/.test(t)) return null; const L = shiftsOn(today()); await lookup(a, 'shifts', {}, seen); if (!L.length) return 'Nobody is on the schedule today.'; const by = new Map<string, string[]>(); for (const s of L as any[]) by.set(s.state, [...(by.get(s.state) ?? []), `${s.staff} for ${s.client}`]); return `${n(L.length, 'shift')} today.\n${[...by].map(([k, v]) => `- ${k}: ${v.slice(0, 8).join('; ')}${v.length > 8 ? ` and ${v.length - 8} more` : ''}`).join('\n')}` } },
  { need: /\b(applied|applicants?|applications?)\b/, words: 'applied applicant applicants application applications apply new', go: async (a, t, when, seen) => {
    if (level(a, 'candidates') < 2 || /\bwho\b/.test(t)) return null; const p = when ?? 'week'; if (!SAID[p]) return null; await lookup(a, 'count', { section: 'applicants', period: p, by: 'stage' }, seen); const s: any = stats(a, 'applicants', { period: p }), st = s.dims.find((d: any) => d.key === 'stage'); return `${n(s.total, 'person applied', 'people applied')} ${SAID[p]}. The time before that it was ${s.before}. Altogether ${s.ever} ${s.ever === 1 ? 'has' : 'have'} applied.${s.total && st ? `\n${st.rows.slice(0, 6).map((x: any) => `- ${x.k}: ${x.n}`).join('\n')}` : ''}` } },
  some('client_payments', { status: 'Late, Not paid, Part paid' }, 'owe owes owing money client clients not paid unpaid payments late outstanding', /\b(owes?|owing|unpaid|outstanding|not paid|late payments|payments late|payments are late)\b/, (x) => (x ? `${n(x, 'payment is', 'payments are')} late, unpaid or only part paid.` : 'Nobody owes you anything right now.'), (x) => [x.client_id__name, x.status].filter(Boolean).join(', ')),
  some('staff', { status: 'Available' }, 'free available assistant assistants staff new client take', /\b(free|available)\b/, (x) => (x ? `${n(x, 'assistant is', 'assistants are')} free to take a client.` : 'No assistant is marked as available right now.'), (x) => x.city),
  some('complaints', { status: 'Open, In progress' }, 'open complaint complaints', /\bcomplaints?\b/, (x) => (x ? `${n(x, 'complaint is', 'complaints are')} open.` : 'No complaints are open.'), (x) => x.client_id__name),
  some('followups', { status: 'Open' }, 'open follow ups up followups followup due callbacks', /\bfollow ?-?ups?\b|\bcallbacks\b/, (x) => (x ? `${n(x, 'follow-up is', 'follow-ups are')} open.` : 'No follow-ups are open.')),
  { need: /\b(plate|tasks)\b/, words: 'plate tasks task open left', go: async (a, t, when, seen) => { if ((when && when !== 'today') || /\b(late|team|everyone)\b/.test(t)) return null; const d: any = dashboard(a); await lookup(a, 'my_day', {}, seen); const T = d.tasks.rows as any[]; return T.length ? `${T.length >= 6 ? 'Your next tasks' : `You have ${n(T.length, 'open task')}`}:\n${T.map((x) => `- ${x.title}${x.due_on ? `, due ${x.due_on === today() ? 'today' : x.due_on}${x.due_on < today() ? ' (late)' : ''}` : ''}`).join('\n')}` : 'You have no open tasks.' } },
]
// Show the underlying words when a caller is identified by town. Never guess which of several calls they mean.
function callByTown(a: Actor, question: string, seen: Seen): string | null {
  const match = /^what did (?:the |that )?(?:owner|manager|person|guy|lady|prospect|business|lead) (?:in|from) ([a-z .'-]{2,50}?) say(?: about (.{1,120}))?[?.!]*$/i.exec(question)
  if (!match || level(a, 'calls') < 1 || level(a, 'leads') < 2) return null
  const town = match[1]!.trim(), mine = level(a, 'calls') === 1
  const rows = all(`SELECT c.id, c.title, c.started_at, c.transcript, c.summary, c.notes, l.town, l.state
    FROM calls c JOIN leads l ON c.lead_id=l.id
    WHERE c.deleted_at IS NULL AND l.deleted_at IS NULL AND l.town=? COLLATE NOCASE
    AND (length(trim(c.transcript))>0 OR length(trim(c.notes))>0 OR length(trim(c.summary))>0)
    ${mine ? 'AND c.user_id=?' : ''} ORDER BY c.started_at DESC LIMIT 6`, town, ...(mine ? [a.userId] : []))
  if (!rows.length) return null
  const label = (r: any) => [r.title, r.town, r.state, r.started_at && dayOf(r.started_at)].filter(Boolean).join(', ')
  for (const r of rows.slice(0, 5)) seen.links.push({ title: label(r), link: '/sales/calls/' + r.id })
  if (rows.length > 1) return 'I found several calls with notes or transcripts in ' + town + '. Which one do you mean?\n' +
    rows.slice(0, 5).map(r => '- ' + label(r)).join('\n') + (rows.length > 5 ? '\nShowing the latest five.' : '')
  const row = rows[0]!, transcript = String(row.transcript ?? '').trim()
  const body = transcript || String(row.notes ?? '').trim() || String(row.summary).trim()
  const terms = (match[2] ?? '').toLowerCase().match(/[a-z]{4,}/g) ?? []
  const hits = terms.map(w => body.toLowerCase().indexOf(w)).filter(i => i >= 0)
  if (terms.length && !hits.length && body.length > 1000) { seen.links.length = 0; return null }
  const start = body.length > 1000 && hits.length ? Math.max(0, Math.min(...hits) - 240) : 0
  const source = transcript ? 'Transcript' : String(row.notes ?? '').trim() ? 'Call notes' : 'Call summary'
  return label(row) + '\n' + source + (body.length > 1000 ? ' excerpt' : '') + '\n' +
    (start ? '…' : '') + body.slice(start, start + 1000) + (body.length > start + 1000 ? '…' : '')
}

/** The answer, or nothing when the question needs thinking. The question arrives in ordinary words already. */
export async function instant(a: Actor, ordinary: string, when: string | null, seen: Seen): Promise<string | null> {
  if (!when) { const call = callByTown(a, ordinary, seen); if (call) return call }
  const t = ordinary.replace(/['’]s\b/g, ' is').replace(/[^a-z0-9 -]/g, ' ').replace(/\s+/g, ' ').trim(), T = t.split(/[ -]/).filter(Boolean); if (!T.length || T.length > 14) return null
  for (const w of WAYS) { if (!w.need.test(t)) continue; const ok = new Set(w.words.split(' ')); if (!T.every((x) => FILL.has(x) || ok.has(x))) continue; const said = await w.go(a, t, when, seen); if (said) return said; seen.links.length = 0; seen.charts.length = 0; seen.calls.length = 0 }
  return null
}
