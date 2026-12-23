// Finds out who to write to at a company on the sheet Companies Hiring Remotely: its website, an email, and the owner or another
// person who decides. It reads the company's own website (contact, about, team and privacy pages) and four free public lists:
// U.S. health provider list, SBA small business list, SEC filings of private companies, and state business records.
// It keeps to each website's robots.txt, waits between pages, and never signs in, solves a puzzle or reads LinkedIn or Facebook.
// It only fills in what is empty. What somebody typed is never written over, and a name it is not sure of is kept as a possible one.
import { z } from 'zod'
import { AppError, config, log } from './config.ts'
import { all, insert, now, one, run, tx, update } from './db.ts'
import { level } from './auth.ts'
import { phoneNice, phoneNorm } from './crud.ts'
import { flat, guesses, mailOk, nice, NOTNAME, pickEmail, readPage, REGISTRY, siteOf, within } from './finder-worker.ts'
import { locate } from './geo.ts'
import { net, robots } from './hiring.ts'
import type { Route } from './http.ts'
import { joinText, leadScores } from './mailcheck.ts'
import { createRequire } from 'node:module'
import { REMOTE_SHEET, US_STATES } from '../shared/schema.ts'

const UA = 'Mozilla/5.0 (compatible; BusinessChecker/1.0)', rest = (ms: number) => new Promise((y) => setTimeout(y, ms))
/** The public lists. Kept in one place so the tests can answer instead of the internet. */
export const lists = { get: async (url: string, body?: unknown): Promise<{ status: number; text: string }> => { try { const r = await fetch(url, { headers: { 'user-agent': UA, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(25_000) }); return { status: r.status, text: r.ok ? await r.text() : (void r.body?.cancel(), '') } } catch { return { status: 0, text: '' } } } }
const ask = async (url: string, body?: unknown): Promise<any> => { try { return JSON.parse((await lists.get(url, body)).text) } catch { return null } }

export type Person = { name: string; title: string; from: string; sure: boolean }
export type Mail = { v: string; from: string; sure: boolean }
export type Known = { /** Where its job ads can be read again. */ ads?: string[]; name: string; website?: string | null; phone?: string | null; state?: string | null; town?: string | null; zip?: string | null }
export type Found = { website: string; how: string; phone: string; town: string; state: string; zip: string; mails: Mail[]; people: Person[]; tried: { k: string; got: string }[] }

// ---------- who decides ----------
/** 0 owns or runs it, 1 runs the office or the hiring, 2 another manager, 9 nobody who decides about this. */
export function rankTitle(t: unknown): number { const s = String(t ?? ''); if (/\b(vice[- ]president|vp|assistant to|former|advis(o|e)r|board member)\b/i.test(s)) return /vice|vp/i.test(s) ? 2 : 9; if (/\b(owner|founder|ceo|chief executive|president|proprietor|managing (member|partner)|principal)\b/i.test(s)) return 0; if (/\b(coo|chief|general manager|managing director|operations|partner|(practice|office|clinic) manager|administrator|human resources|hr|recruiter|(people|talent|hiring|recruiting)[\w ,&]{0,20}(manager|director|lead|officer|partner)|executive director)\b/i.test(s)) return 1; return /\b(director|head of|manager)\b/i.test(s) ? 2 : 9 }
const NAME = /^(?:Dr\.? )?[A-Z][a-zA-Z'’-]{1,15}(?: [A-Z]\.?)?(?: [A-Z][a-zA-Z'’-]{1,20}){1,2}(?:,? (?:MD|DO|DDS|DMD|CPA|EA|MBA|PhD|JD|Esq\.?|RN|Jr\.?|Sr\.?|PHR|SHRM-CP))*$/
/** Common U.S. first names. Another first name still counts when a team page lists the person with a title. */
const FIRST = new Set(`aaron abby abigail adam adrian adriana aisha al alan albert alex alexa alexander alexandra alexis ali alice alicia alison allen allison alyssa amanda amber amy ana andrea andrew andy angel
angela angelica angie anita ann anna anne annette annie anthony antonio april ariel arthur ashley audrey austin barbara barry beatrice becky ben benjamin bernard beth bethany betty beverly
bill billy blake bob bobby bonnie brad bradley brandon brandy brenda brent brett brian brianna bridget brittany brooke bruce bryan caitlin calvin cameron candace carl carla carlos carmen
carol caroline carolyn carrie casey cassandra catherine cathy cecilia chad charlene charles charlie charlotte chelsea cheryl chris christian christina christine christopher christy cindy
claire clara clarence claudia clayton clifford clint cody colin colleen connie connor corey cory courtney craig cristina crystal curtis cynthia daisy dale dan dana daniel daniela danielle
danny darlene darren darryl dave david dawn dean deanna debbie deborah debra denise dennis derek derrick desiree diana diane diego don donald donna doris dorothy doug douglas drew duane
dustin dwayne dylan earl ed eddie eduardo edward edwin eileen elaine eleanor elena eli elizabeth ellen emily emma eric erica erik erika erin ernest ethan eugene eva evan evelyn faith felicia
fernando frances francis francisco frank fred gabriel gail gary gene george gerald gilbert gina glen glenn gloria gordon grace grant greg gregory gwen hannah harold harry hayley heather
hector heidi helen henry herbert holly howard hugh ian irene isaac ivan jack jackie jacob jacqueline jaime jake james jamie jan jane janet janice jared jasmine jason javier jay jean jeff
jeffery jeffrey jen jenna jennifer jenny jeremy jermaine jerome jerry jesse jessica jesus jill jim jimmy jo joan joann joanna joanne jodi joe joel john johnny jon jonathan jordan jorge jose
joseph josh joshua joy joyce juan juanita judith judy julia julian julie june justin kaitlyn karen kari karl karla kate katherine kathleen kathryn kathy katie katrina kay kayla keith kelley
kelli kelly ken kendra kenneth kent kerry kevin kim kimberly kirk kris krista kristen kristin kristina kristine kurt kyle lance larry latoya laura lauren laurie lawrence leah lee leon
leonard leroy leslie lillian linda lindsay lindsey lisa liz logan lois lonnie loretta lori louis louise lucas lucy luis luke lydia lynn mackenzie madison marc marcia marcus margaret maria
mariah marie marilyn mario marion marisa marissa marjorie mark marlene marsha marshall martha martin marvin mary mason mathew matt matthew maureen maurice max megan melanie melinda melissa
melvin meredith michael michaela micheal michele michelle miguel mike mildred mindy miranda misty mitchell molly monica monique morgan nancy naomi natalie natasha nathan nathaniel neil
nicholas nichole nick nicole nina noah nora norma norman olivia omar oscar pam pamela pat patricia patrick patty paul paula pauline pedro peggy penny perry peter phil philip phillip phyllis
priscilla rachael rachel ralph ramon randall randy raul ray raymond rebecca regina renee rhonda ricardo richard rick ricky rita rob robert roberta roberto robin rodney roger roland ron
ronald ronnie rosa rose rosemary ross roy ruben ruby russell ruth ryan sabrina sally sam samantha samuel sandra sandy sara sarah scott sean sergio seth shane shannon sharon shaun shawn
sheila shelby shelly sheri sherri sherry shirley sierra sonia sophia stacey stacy stanley stella stephanie stephen steve steven stuart sue summer susan suzanne sydney sylvia tamara tammy
tanya tara taylor ted teresa terrance terri terry thelma theresa thomas tiffany tim timothy tina todd tom tommy toni tony tonya tracey traci tracy travis trevor tricia troy tyler valerie
vanessa vera vernon veronica vicki vicky victor victoria vincent virginia vivian wade walter wanda warren wayne wendy wesley whitney william willie yolanda yvette yvonne zach zachary`.split(/\s+/))
const WORK = /\b(surgeon|surgery|physician|doctor|nurse|dentist|attorney|lawyer|engineer\w*|developer|designer|analyst|consultant|specialist|coordinator|technician|therapist|accountant|advisor|associate|assistant|agent|broker|architect|scientist|professor|fraud|ransomware|phishing|security|software|cloud|cyber\w*|data|digital|media|marketing|medical|clinical|healthcare|insurance|financial|solutions?|options?|leadership|award|summit|podcast|webinar|blog|news|report|guide|case|study|story|stories|success|growth|strategy|board|trustees?|committee|department|division|foundation|institute|university|college|center|partners?|clients?|location|hours)\b/i
const knownFirst = (n: string) => FIRST.has(n.toLowerCase().split(/[\s.]+/)[0] ?? '')
const text = (h: string) => h.replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi, '\n').replace(/<[^>]+>/g, '\n').replace(/&amp;/g, '&').replace(/&#0?39;|&rsquo;|&#8217;/g, "'").replace(/&nbsp;|&#160;/g, ' ')
/** People on a team page: a name on one line and what they do on the next. Somebody from another company, as in a review, is left out. */
export function staff(html: string, company: string): { name: string; title: string }[] {
  const L = text(html.slice(0, 900_000)).split('\n').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean), out: { name: string; title: string }[] = [], own = flat(company)
  // A word that the page also writes in small letters, such as shipping or solutions, is not somebody's name.
  const small = new Set(L.join(' ').match(/\b[a-z]{4,}\b/g) ?? [])
  for (let i = 0; i < L.length - 1 && out.length < 40; i++) {
    const n = L[i]!; if (n.length > 44 || !NAME.test(n) || NOTNAME.test(n) || WORK.test(n) || rankTitle(n) < 9 || n.split(/\s+/).some((w) => small.has(w.toLowerCase()))) continue; const t = L[i + 1]!; if (t.length > 64 || t.split(/\s+/).length > 9 || /[.!?]$/.test(t) || rankTitle(t) === 9) continue
    const far = /(?:,| at | @ | of |\|)\s*(.+)$/i.exec(t)?.[1]; if (far && rankTitle(far) === 9 && !/^(operations|marketing|sales|finance|people|product|technology|the company|client|customer|business)/i.test(far) && !(own.length > 2 && flat(far).includes(own))) continue
    const name = n.replace(/^Dr\.? /, '').replace(/,.*$/, '').replace(/ (MD|DO|DDS|DMD|CPA|EA|MBA|PhD|JD|Esq\.?|RN)$/, '').trim(); if (!out.some((x) => x.name === name)) out.push({ name, title: t.slice(0, 60) })
  }
  return out
}

// ---------- which address to write to ----------
const HIRES = /^(careers?|jobs?|hr|humanresources|human\.resources|recruit\w*|talent|people|hiring)$/i, OPEN = /^(info|contact|contactus|hello|hi|office|admin|mail|team|inquir\w*|enquir\w*|general\w*|main|frontdesk|reception)$/i, WEAK = /^(compliance|webmaster|legal|ir|investors?\w*|press|media|pr|security|dmca|copyright|billing|invoices?|ap|ar|accounts?payable|accounting|unsubscribe|.*support|help\w*|privacy|dpo|gdpr|returns?|orders?|claims?|donat\w*|subscri\w*|news\w*)$/i, local = (e: string) => e.split('@')[0]!
/** The person's own address first, then the one that handles hiring, then the general one, then any other at their website. */
export const bestMail = (l: string[], site: string, person: string) => { const own = l.filter((e) => e.endsWith('@' + site) && !WEAK.test(local(e))), mine = person ? pickEmail(own, site, person) : '', last = person.toLowerCase().split(/\s+/).at(-1) ?? '', first = person.toLowerCase().split(/\s+/)[0] ?? ''; if (mine && person && (last.length > 2 && local(mine).includes(last) || first.length > 2 && local(mine).startsWith(first))) return mine; return own.find((e) => HIRES.test(local(e))) ?? own.find((e) => OPEN.test(local(e))) ?? own.find((e) => local(e).length > 1) ?? l.find((e) => /@(gmail|yahoo|outlook|hotmail|aol|icloud)\./.test(e)) ?? '' }

// ---------- the company's own website ----------
const ST = new Set(Object.keys(US_STATES))
let zips: any = null
/** The address a website gives most often, from its postcode. */
function place(t: string): { state: string; zip: string; town: string } { const n = new Map<string, number>(); for (const m of t.matchAll(/\b([A-Z]{2})\.?,?\s+(\d{5})(?:-\d{4})?\b/g)) if (ST.has(m[1]!)) { const k = `${m[1]} ${m[2]}`; n.set(k, (n.get(k) ?? 0) + 1) } const best = [...n].sort((a, b) => b[1] - a[1])[0]?.[0]; if (!best) return { state: '', zip: '', town: '' }; zips ??= createRequire(import.meta.url)('zipcodes'); const [state, zip] = best.split(' ') as [string, string], p = zips.lookup(zip); return p?.state === state ? { state, zip, town: p.city } : { state: '', zip: '', town: '' } }
type Read = { url: string; phones: string[]; mails: string[]; people: Person[]; pages: number; at: ReturnType<typeof place>; said: string }
const TYPES: [RegExp, string[]][] = [[/contact|get-?in-?touch/i, ['/contact', '/contact-us']], [/team|leadership|staff|people|meet|management|founder/i, ['/team', '/our-team']], [/about|our-?story|who-?we-?are/i, ['/about', '/about-us']], [/privacy/i, ['/privacy-policy']]]
/** Null when the website does not open or asks not to be read. */
export async function readSite(website: string, company: string): Promise<Read | 'closed' | null> {
  let origin = ''; try { origin = new URL(/^https?:/i.test(website) ? website : `https://${website}`).origin.replace(/^http:/, 'https:') } catch { return null }
  const r = await net.get(origin + '/robots.txt'); if (r.status === 401 || r.status === 403) return 'closed'; if (!r.ok && !(r.status >= 400 && r.status < 500 && r.status !== 429)) return null; const rules = robots(r.ok && !/^\s*</.test(r.text) ? r.text : ''); if (rules.wait > 20 || !rules.may('/')) return 'closed'
  const wait = () => rest(net.gap ? Math.max(net.gap, rules.wait * 1000) : 0); await wait(); const p = await net.get(origin + '/'); if (!p.ok) return p.status === 401 || p.status === 403 ? 'closed' : null; const a = readPage(p.text, /./), home = siteOf(p.url); if (a.parked) return null
  const out: Read = { url: p.url, phones: a.phones, mails: a.emails, people: [], pages: 1, at: place(text(p.text)), said: text(p.text) }, first = a.people ?? [], add = (name: string, title: string, sure: boolean) => { if (WORK.test(name) || /\b(email|phone|call|text|fax|visit|follow|hire|careers?|jobs?)\b/i.test(name)) return; const o = out.people.find((x) => x.name === name); if (o) { o.sure ||= sure; return } out.people.push({ name, title, from: 'Their website', sure }) }
  const links: string[] = []; for (const l of a.links) try { const u = new URL(l, p.url); u.hash = ''; if (siteOf(u.href) === home && !links.includes(u.href)) links.push(u.href) } catch { /* not a link */ }
  const seen = new Set([p.url.replace(/\/$/, '')]); for (const [re, usual] of TYPES) {
    const L = links.filter((u) => re.test(new URL(u).pathname)).sort((x, y) => x.length - y.length).slice(0, 2), go = L.length ? L : links.length && re.source.includes('privacy') ? [] : usual.map((x) => new URL(p.url).origin + x); if (re.source.includes('privacy') && out.mails.length) continue
    for (const u of go) { const k = u.replace(/\/$/, ''), path = new URL(u).pathname; if (seen.has(k) || !rules.may(path)) continue; seen.add(k); await wait(); const q = await net.get(u); if (!q.ok || siteOf(q.url) !== home || seen.has(q.url.replace(/\/$/, '') + '#')) continue; seen.add(q.url.replace(/\/$/, '') + '#'); out.pages++; const b = readPage(q.text, /./); out.phones = [...new Set([...out.phones, ...b.phones])]; out.mails = [...new Set([...out.mails, ...b.emails])]; out.said += '\n' + text(q.text); if (!out.at.zip) out.at = place(text(q.text)); if (!re.source.includes('privacy')) { for (const x of staff(q.text, company)) add(x.name, x.title, true); for (const x of b.people ?? []) add(x.person, x.title, knownFirst(x.person)) } if (!L.length) break }
  }
  for (const x of first) add(x.person, x.title, first.length === 1 && knownFirst(x.person)); return out
}
const ENDS = ['.com', '.co', '.io', '.org', '.net', '.us', '.ai']
/** Addresses a company with this name would use. The page has to say the full name, and an unusual ending has to show a U.S. address or phone. */
const shorter = (name: string) => { const w = name.toLowerCase().replace(/['’.`]/g, '').split(/[^a-z0-9]+/).filter((x) => x && !/^(the|llc|inc|corp|co|ltd|companies|company|group|and)$/.test(x)); return [w.slice(0, -1).join(''), w.length > 3 ? w.slice(0, 2).join('') : '', w.length === 1 ? w[0]! : ''].filter((x) => x.length > 5) }
/** One plain word can be several companies, and an unusual ending can be a namesake. Those are only possible matches. */
const unsureOf = (name: string, s: Read) => !/\.(com|org)$/.test(siteOf(s.url)) || !s.at.zip && name.replace(/,?\s+(llc|inc|corp|co|ltd)\.?$/i, '').trim().split(/\s+/).length === 1 && flat(name).length < 9
export async function findSite(name: string): Promise<{ site: Read; host: string } | null> {
  const f = flat(name), full = name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, ''); if (f.length < 5) return null
  const hosts = [...new Set([...guesses({ name, state: '', email: '', town: '' }), ...shorter(name).map((b) => b + '.com'), ...[f, full].flatMap((b) => ENDS.map((e) => b + e))])].slice(0, 18)
  for (const h of hosts) { const probe = await net.get(`https://${h}/`); if (!probe.ok && probe.status !== 403) continue; const a = probe.ok ? readPage(probe.text, /./) : null; if (!a || a.parked || a.text < 200 || !flat(text(probe.text).replace(/\s+/g, ' ')).includes(f) || !siteOf(probe.url).replace(/[^a-z0-9]/g, '').includes(f.slice(0, 6))) continue
    const s = await readSite(probe.url, name); if (!s || s === 'closed') continue; if (!h.endsWith('.com') && !s.phones.length && !s.at.zip && !/united states|\bU\.?S\.?A?\b/i.test(s.said)) continue; return { site: s, host: h } }
  return null
}

// ---------- the public lists ----------
const same = (a: unknown, b: unknown) => { const x = flat(a), y = flat(b); return x.length > 3 && x === y }, cap = (a: unknown, b: unknown) => nice([a, b].filter((x) => x && x !== '--').join(' '))
type Hit = { people: Person[]; mails: Mail[]; phone?: string; state?: string; town?: string; zip?: string; website?: string }
/** A list entry with the same name speaks for this company only when something else agrees too: the phone, the website or the state. */
const agrees = (k: Known, h: { phone?: unknown; state?: unknown; website?: unknown }) => { const a = phoneNorm(k.phone), b = phoneNorm(h.phone); return (a?.length === 10 && a === b) || (!!siteOf(k.website) && siteOf(k.website) === siteOf(h.website)) || (!!k.state && k.state === h.state) }
export async function fromHealth(k: Known): Promise<Hit | null> {
  const words = k.name.replace(/[^A-Za-z0-9 ]+/g, ' ').trim().split(/\s+/).slice(0, 3).join(' '); if (words.length < 4) return null; const j = await ask(`https://npiregistry.cms.hhs.gov/api/?version=2.1&enumeration_type=NPI-2&organization_name=${encodeURIComponent(words)}*&limit=50`)
  const L = (j?.results ?? []).filter((x: any) => same(x.basic?.organization_name, k.name) || x.other_names?.some((o: any) => same(o.organization_name, k.name))), at = (x: any) => x.addresses?.find((y: any) => y.address_purpose === 'LOCATION') ?? {}, l = L.find((x: any) => agrees(k, { phone: at(x).telephone_number, state: at(x).state })), who = l ?? (L.length === 1 ? L[0] : null); if (!who) return null
  const b = who.basic ?? {}, name = cap(b.authorized_official_first_name, b.authorized_official_last_name); return name.includes(' ') ? { people: [{ name, title: nice(String(b.authorized_official_title_or_position ?? 'Official').split(/[,;/]/)[0]).slice(0, 40), from: 'U.S. health provider list', sure: !!l }], mails: [], ...(l ? { phone: at(l).telephone_number, state: at(l).state, town: nice(at(l).city), zip: String(at(l).postal_code ?? '').slice(0, 5) } : {}) } : null
}
const SBA = (term: string) => ({ searchProfiles: { searchTerm: term }, location: { states: [], zipCodes: [], counties: [], districts: [], msas: [] }, sbaCertifications: { activeCerts: [], isPreviousCert: false, operatorType: 'Or' }, naics: { codes: [], isPrimary: false, operatorType: 'Or' }, selfCertifications: { certifications: [], operatorType: 'Or' }, keywords: { list: [], operatorType: 'Or' }, lastUpdated: { date: { label: 'Anytime', value: 'anytime' } }, samStatus: { isActiveSAM: false }, qualityAssuranceStandards: { qas: [] }, bondingLevels: { constructionIndividual: '', constructionAggregate: '', serviceIndividual: '', serviceAggregate: '' }, businessSize: { relationOperator: 'at-least', numberOfEmployees: '' }, annualRevenue: { relationOperator: 'at-least', annualGrossRevenue: '' }, entityDetailId: '' })
const codeOf = (s: unknown) => { const v = String(s ?? '').trim(); return Object.entries(US_STATES).find(([c, n]) => c === v.toUpperCase() || n.toLowerCase() === v.toLowerCase())?.[0] ?? '' }
export async function fromSmall(k: Known): Promise<Hit | null> {
  const j = await ask('https://search.certifications.sba.gov/_api/v2/search', SBA(k.name)), L = (j?.results ?? []).filter((x: any) => same(x.dba_name, k.name) || same(x.legal_business_name, k.name)), l = L.find((x: any) => agrees(k, { phone: x.phone, state: codeOf(x.state), website: x.website || x.additional_website })), x = l ?? (L.length === 1 ? L[0] : null); if (!x) return null
  const name = /^[A-Za-z'.\- ]{4,40}$/.test(x.contact_person ?? '') ? nice(x.contact_person) : '', e = mailOk(x.email); return { people: name.includes(' ') ? [{ name, title: 'Contact', from: 'SBA small business list', sure: !!l }] : [], mails: e ? [{ v: e, from: 'SBA small business list', sure: !!l }] : [], ...(l ? { phone: x.phone, state: codeOf(x.state), town: nice(x.city), zip: x.zipcode, website: x.website || x.additional_website } : {}) }
}
/** Private companies that raised money tell the SEC who runs them (Form D). */
export async function fromSec(k: Known): Promise<Hit | null> {
  const j = await ask(`https://efts.sec.gov/LATEST/search-index?q=${encodeURIComponent(`"${k.name.replace(/"/g, '')}"`)}&forms=D`), L = (j?.hits?.hits ?? []).filter((x: any) => (x._source?.display_names ?? []).some((n: string) => same(n.replace(/\s*\(.*$/, ''), k.name))).sort((a: any, b: any) => String(b._source.file_date).localeCompare(String(a._source.file_date))), x = L[0]; if (!x) return null
  const cik = String(x._source.ciks?.[0] ?? '').replace(/^0+/, ''), acc = String(x._id).split(':')[0]!.replace(/-/g, ''); if (!/^\d+$/.test(cik) || !/^\d+$/.test(acc)) return null; const d = (await lists.get(`https://www.sec.gov/Archives/edgar/data/${cik}/${acc}/primary_doc.xml`)).text; if (!d) return null
  const tag = (s: string, t: string) => new RegExp(`<${t}>([^<]*)</${t}>`).exec(s)?.[1]?.trim() ?? '', issuer = /<primaryIssuer>[\s\S]*?<\/primaryIssuer>/.exec(d)?.[0] ?? '', phone = tag(issuer, 'issuerPhoneNumber'), state = tag(issuer, 'stateOrCountry'), sure = agrees(k, { phone, state }) && new Set(L.map((y: any) => y._source.ciks?.[0])).size === 1
  const people = [...d.matchAll(/<relatedPersonInfo>[\s\S]*?<\/relatedPersonInfo>/g)].map((m): Person => { const s = m[0], says = tag(s, 'relationshipClarification'), roles = [...s.matchAll(/<relationship>([^<]*)<\/relationship>/g)].map((r) => r[1]!); return { name: cap(tag(s, 'firstName'), tag(s, 'lastName')), title: (says && rankTitle(says) < 9 ? nice(says) : roles.includes('Executive Officer') ? 'Executive officer' : roles[0] ?? 'Officer').slice(0, 40), from: 'SEC filing', sure } }).filter((p) => p.name.includes(' ') && /^[A-Za-z'’.\- ]+$/.test(p.name) && !/^(director|promoter)$/i.test(p.title)).slice(0, 6)
  return people.length ? { people, mails: [], ...(sure ? { phone, state } : {}) } : null
}
/** State business records name an owner or officer. Only for the state the company is known to be in. */
export async function fromState(k: Known): Promise<Hit | null> {
  const out: Hit = { people: [], mails: [] }; for (const g of REGISTRY[k.state ?? ''] ?? []) {
    const word = k.name.toUpperCase().replace(/'/g, "''").replace(/[%_,.].*$/, '').replace(/\s+(LLC|INC|CORP|CO|LTD)$/, '').trim(); if (word.length < 5) continue; const l = await ask(`${g.url}?${new URLSearchParams({ $limit: '60', $where: `upper(${g.field}) like '${word}%' AND ${g.where}` })}`); if (!Array.isArray(l)) continue
    const H = l.map((x: any) => g.map(x)).filter((h): h is NonNullable<typeof h> => !!h && same(h.name, k.name)); if (!H.length) continue; const spots = new Set(H.map((h) => `${h.town}|${h.zip}`)), here = H.filter((h) => (k.zip && h.zip === k.zip) || (k.town && String(h.town ?? '').toLowerCase() === k.town.toLowerCase())), sure = here.length > 0 || spots.size === 1, use = here.length ? here : H
    if (g.more) { const m = await g.more([...new Set(use.map((h) => h.id).filter((x): x is string => !!x))]).catch(() => new Map()); for (const h of use) for (const p of m.get(h.id ?? '') ?? []) out.people.push({ name: p.person, title: p.title ?? '', from: g.name, sure }) }
    for (const h of use) { if (h.person) out.people.push({ name: h.person, title: h.title ?? '', from: g.name, sure: sure && !/agent/i.test(h.title ?? '') }); const e = mailOk(h.email); if (e) out.mails.push({ v: e, from: g.name, sure }) }
  }
  return out.people.length + out.mails.length ? out : null
}

/** Some job ads give an address to write to. */
export async function fromAds(k: Known, website: string): Promise<Mail[]> { const out: Mail[] = [], home = siteOf(website), name = flat(k.name); for (const u of (k.ads ?? []).slice(0, 2)) { const m = /himalayas\.app\/companies\/([\w-]+)\/jobs\/([\w-]+)/.exec(u); if (!m) continue; const t = (await lists.get(`https://himalayas.app/jobs/api/companies/${m[1]}/jobs/${m[2]}`)).text; for (const x of t.matchAll(/[A-Za-z0-9._%+-]{1,60}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,10}\b/g)) { const v = mailOk(x[0].replace(/^u003[ce]/i, '')), at = siteOf(v.split('@')[1] ?? ''); if (v && !/himalayas/.test(v) && !WEAK.test(local(v)) && !out.some((y) => y.v === v)) out.push({ v, from: 'The job ad', sure: at === home || (name.length > 4 && at.replace(/[^a-z0-9]/g, '').includes(name.slice(0, 8))) }) } } return out }

// ---------- one company ----------
const many = (n: number, one: string, more = one + 's') => `${n} ${n === 1 ? one : more}`
export async function contactsOf(k: Known): Promise<Found> {
  const f: Found = { website: k.website ?? '', how: '', phone: '', town: '', state: '', zip: '', mails: [], people: [], tried: [] }; let s = k.website ? await readSite(k.website, k.name) : null
  if (!s && !k.website) { const g = await findSite(k.name); if (g) { s = g.site; f.website = new URL(g.site.url).origin; f.how = 'Worked out from the name' } }
  const from = f.how ? 'Their website (worked out from the name)' : 'Their website'
  if (s && s !== 'closed') { const maybe = !!f.how && unsureOf(k.name, s), home = siteOf(s.url), P = s.people.map((p) => (maybe ? { ...p, sure: false } : p)).sort((a, b) => rankTitle(a.title) - rankTitle(b.title)); f.people.push(...P.map((p) => ({ ...p, from }))); const best = P.find((p) => p.sure), top = bestMail(s.mails, home, best?.name ?? ''); for (const v of [top, ...s.mails.filter((m) => m !== top)].filter(Boolean).slice(0, 8)) f.mails.push({ v, from, sure: !maybe && !WEAK.test(local(v)) && (v.endsWith('@' + home) || v === top) }); if (maybe) f.how = 'Worked out from the name, so check it is them'; f.phone = maybe ? '' : s.phones[0] ?? ''; Object.assign(f, s.at); f.tried.push({ k: 'Their website', got: `${many(s.pages, 'page')} read, ${many(s.mails.length, 'email')}, ${many(P.length, 'name')}` }) }
  else f.tried.push({ k: 'Their website', got: s === 'closed' ? 'It asks programs not to read it' : k.website ? 'It did not open' : 'No website found' })
  const said = await fromAds(k, f.website); if (said.length) { f.tried.push({ k: 'The job ad', got: many(said.length, 'email') }); for (const m of said) if (!f.mails.some((x) => x.v === m.v)) f.mails.push(m) }
  const now_: Known = { ...k, website: f.website, phone: k.phone || f.phone, state: k.state || f.state, town: k.town || f.town, zip: k.zip || f.zip }
  for (const [name, look] of [['U.S. health provider list', fromHealth], ['SBA small business list', fromSmall], ['SEC filings', fromSec], ['State business records', fromState]] as const) {
    if (look === fromState && !REGISTRY[now_.state ?? '']) continue; const h = await look(now_).catch(() => null); f.tried.push({ k: name, got: h ? [h.mails.length && many(h.mails.length, 'email'), h.people.length && many(h.people.length, 'name')].filter(Boolean).join(', ') || 'Listed' : 'Not listed' }); if (!h) continue
    for (const p of h.people) if (!f.people.some((x) => x.name.toLowerCase() === p.name.toLowerCase())) f.people.push(p); for (const m of h.mails) if (!f.mails.some((x) => x.v === m.v)) f.mails.push(m); f.website ||= h.website ? `https://${siteOf(h.website)}` : ''; f.phone ||= phoneNorm(h.phone) ?? ''; if (!f.state && h.state) { f.state = now_.state = h.state; f.town = h.town ?? ''; f.zip = h.zip ?? '' }
  }
  f.people.sort((a, b) => Number(b.sure) - Number(a.sure) || rankTitle(a.title) - rankTitle(b.title)); f.mails.sort((a, b) => Number(b.sure) - Number(a.sure)); return f
}

// ---------- keeping it ----------
/** Fills in what is empty. The rest is kept as other possible contacts, with where each came from. */
export function keepContacts(id: string, f: Found): 'Found' | 'Not found' | null {
  return tx(() => {
    const l = one('SELECT * FROM leads WHERE id=? AND deleted_at IS NULL', id); if (!l) return null; const p: any = {}, m = f.mails.find((x) => x.sure), who = f.people.find((x) => x.sure && rankTitle(x.title) < 9) ?? f.people.find((x) => x.sure)
    if (!l.website && f.website) p.website = f.website; if (!l.phone && f.phone) { p.phone = phoneNice(f.phone); p.phone_norm = phoneNorm(f.phone) } if (!l.state && f.state) { p.state = f.state; if (!l.town && f.town) p.town = f.town; if (!l.zip_code && f.zip) p.zip_code = f.zip; Object.assign(p, locate({ zip: f.zip, city: f.town, state: f.state }, id) ?? {}) }
    if (!l.email && m) { p.email = m.v; p.email_from = m.from; p.email_status = null } if (!l.dm_name && who) { p.dm_name = who.name; p.dm_title = l.dm_title || who.title; p.dm_from = who.from }
    const mail = String(p.email ?? l.email ?? '').toLowerCase(), dm = String(p.dm_name ?? l.dm_name ?? '').toLowerCase(), E = f.mails.filter((x) => x.v !== mail).slice(0, 8), D = f.people.filter((x) => x.name.toLowerCase() !== dm).slice(0, 10)
    if (E.length) p.email_others = joinText(l.email_others, E.map((x) => `${x.v} (${x.from}${x.sure ? '' : ', check it is theirs'})`).join('; ')); if (D.length) p.dm_others = joinText(l.dm_others, D.map((x) => `${x.name}, ${x.title.replace(/[;()]/g, ' ')} (${x.from}${x.sure ? '' : ', possible match'})`).join('; '))
    if (Object.keys(p).length) update('leads', id, { ...p, ...leadScores({ ...l, ...p }), updated_at: now() }); if (p.email) run("UPDATE web_jobs SET email=? WHERE lead_id=? AND COALESCE(email,'')=''", p.email, id); if (p.website) run("UPDATE web_jobs SET website=?, how=? WHERE lead_id=? AND COALESCE(website,'')=''", p.website, f.how || 'Found later', id)
    return p.email || l.email ? 'Found' : 'Not found'
  })
}
const busy = new Set<string>(); const MOST = 3
/** Puts companies in line. They are looked at a few at a time, and a restart picks up where it stopped. */
export function lookFor(ids: string[], by: string | null) { for (const id of new Set(ids)) { const o = one('SELECT state FROM contact_looks WHERE id=?', id); if (o?.state === 'Looking') continue; const l = one('SELECT email, dm_name FROM leads WHERE id=?', id), had = JSON.stringify([!!l?.email, !!l?.dm_name]); if (o) update('contact_looks', id, { state: 'Looking', asked_at: now(), by_id: by, had }); else insert('contact_looks', { id, state: 'Looking', asked_at: now(), by_id: by, had }) } if (!config.test) setImmediate(() => void nextLook()) }
export async function nextLook(): Promise<void> {
  if (busy.size >= MOST) return; const w = all("SELECT id FROM contact_looks WHERE state='Looking' ORDER BY asked_at LIMIT 20").find((x) => !busy.has(x.id)); if (!w) return; const id = w.id as string; busy.add(id); void nextLook()
  try {
    const l = one('SELECT * FROM leads WHERE id=? AND deleted_at IS NULL', id); if (!l) { run('DELETE FROM contact_looks WHERE id=?', id); return }
    const f = await within<Found | null>(contactsOf({ name: l.business_name, website: l.website, phone: l.phone, state: l.state, town: l.town, zip: l.zip_code, ads: all('SELECT guid FROM web_jobs WHERE lead_id=? ORDER BY found_at DESC LIMIT 2', id).map((x) => String(x.guid)) }), 240_000, null), was = JSON.parse(one('SELECT had FROM contact_looks WHERE id=?', id)?.had ?? '[]'), state = f ? keepContacts(id, f) ?? 'Not found' : 'Not found', n = one('SELECT email, dm_name FROM leads WHERE id=?', id)
    update('contact_looks', id, { state, done_at: now(), email: Number(!was[0] && !!n?.email), dm: Number(!was[1] && !!n?.dm_name), tried: JSON.stringify(f?.tried ?? [{ k: 'Their website', got: 'It took too long' }]) })
  } catch (e) { log('warn', 'contacts could not be looked up', { error: (e as Error).message }); update('contact_looks', id, { state: 'Not found', done_at: now(), tried: JSON.stringify([{ k: 'The search', got: 'It stopped early. Try again.' }]) }) } finally { busy.delete(id); if (!config.test) setImmediate(() => void nextLook()) }
}

// ---------- the page ----------
/** An address that was found but might be somebody else's. A person can look at it and press Use it. */
const maybeOf = (id: string) => { const m = String(one('SELECT email_others e FROM leads WHERE id=?', id)?.e ?? '').split('; ').find((x) => /check it is theirs/.test(x)) ?? ''; return mailOk(m.split(' (')[0]) || null }
/** For the sheet: where each search stands, and how well the searches do. */
export function looksOf(ids: string[]) {
  const rows: Record<string, any> = Object.fromEntries(all('SELECT * FROM contact_looks WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(ids)).map((x) => [x.id, { state: x.state, at: x.done_at, tried: x.tried ? JSON.parse(x.tried) : [] }])), J = 'FROM leads l LEFT JOIN contact_looks c ON c.id=l.id WHERE l.sheet_id=? AND l.deleted_at IS NULL', n = (w: string) => Number(one(`SELECT COUNT(*) n ${J} AND ${w}`, REMOTE_SHEET)?.n ?? 0), no = "COALESCE(l.email,'')=''"
  for (const id of Object.keys(rows)) if (rows[id]!.state === 'Not found') rows[id]!.maybe = maybeOf(id)
  return { rows, now: n("c.state='Looking'"), email: n('c.email=1'), dm: n('c.dm=1'), missing: n(`c.state='Not found' AND ${no}`), typed: n(`c.state='Not found' AND COALESCE(l.email,'')<>''`), todo: n(`${no} AND c.id IS NULL`), empty: n(`${no} AND COALESCE(c.state,'')<>'Looking'`) }
}
export function contactRoutes(route: Route) {
  route('POST', '/api/sheets/hiring-remotely/contacts', { needs: ['sheets', 3], about: 'Looked for contacts of companies hiring remotely', kind: 'sales', body: z.object({ ids: z.array(z.string().max(80)).min(1).max(200).optional() }) }, (a, q) => {
    if (level(a, 'sheets') < 3) throw new AppError(403, 'denied', 'You need permission to change data sheets for this.')
    const L = all(`SELECT l.id FROM leads l WHERE l.sheet_id=? AND l.deleted_at IS NULL ${q.body.ids ? 'AND l.id IN (SELECT value FROM json_each(?))' : "AND COALESCE(l.email,'')=''"} LIMIT 200`, REMOTE_SHEET, ...(q.body.ids ? [JSON.stringify(q.body.ids)] : [])).map((x) => x.id as string); lookFor(L, a.userId); q.note({ target: `${L.length}` }); return { n: L.length }
  })
}
