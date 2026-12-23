// Which job ads count: only work somebody can do from anywhere (Ola, December 23, 2026). An ad has to prove it with its own words.
// "Administrative Assistant" in the Position box of a gutter company's form is not an ad, and a receptionist who has to sit in the
// office is no work for a virtual assistant. When it is not clear, the ad is left out and counted, never shown.

// ---------- kinds of jobs ----------
export const DESK: [string, RegExp][] = [
  ['Virtual assistant', /\bvirtual (?:[a-z]+ ){0,2}assistants?\b/i],
  ['Customer service', /\b(customer (?:service|support|care|success|experience) (?:representative|rep|specialist|agent|associate|coordinator|assistant|manager|clerk|advisor)s?|customer (?:service|support)|call (?:center|centre) (?:agent|representative|rep|associate|specialist)s?|csrs?|client (?:services?|care|success|support) (?:coordinator|representative|specialist|associate|agent)s?)\b/i],
  ['Receptionist or front desk', /\b(receptionists?|front[ -]desk(?: (?:agent|associate|coordinator|representative|clerk|staff|manager|assistant|person))?|front office (?:assistant|coordinator|clerk|associate|staff|manager))\b/i],
  ['Office or admin', /\b(office (?:manager|administrator|admin|assistant|coordinator|clerk|support|associate|staff|help)|admin(?:istrative)? (?:assistant|coordinator|support(?: specialist)?|associate|specialist|clerk)|(?:executive|personal) assistant|secretary|clerical (?:assistant|support|staff)|operations (?:assistant|coordinator))\b/i],
  ['Scheduling or dispatch', /\b(dispatchers?|schedul(?:ers?|ing (?:coordinator|specialist|assistant|manager))|appointment (?:setter|scheduler|coordinator)s?|intake (?:coordinator|specialist|clerk))\b/i],
  ['Bookkeeping or billing', /\b(book ?keepers?|accounts? (?:payable|receivable)(?: (?:clerk|specialist|coordinator|associate|representative))?|billing (?:clerk|specialist|coordinator|assistant|associate|representative)|accounting (?:clerk|assistant)|payroll (?:clerk|specialist|coordinator|administrator|assistant))\b/i],
  ['Data entry or orders', /\b(data entry(?: (?:clerk|specialist|operator|associate))?|order (?:entry|processing) (?:clerk|specialist|associate|coordinator)|file clerk)\b/i],
  ['Sales or marketing support', /\b(sales (?:assistant|coordinator|support (?:specialist|representative|associate))|marketing (?:assistant|coordinator)|social media (?:manager|coordinator|specialist|assistant)|lead generation (?:specialist|representative|assistant)|(?:sales|business) development representative|telemarketer|cold caller)\b/i],
]
/** Work done with a computer that is not office help. It only counts when the ad says it is remote. */
const FAR: [string, RegExp][] = [
  ['Accounting and tax', /\b((?:senior |staff |tax |junior )?accountant|cpa|tax (?:preparer|associate|professional|manager|specialist|senior)|controller|auditor|audit associate|financial analyst|enrolled agent|loan (?:officer|processor))\b/i],
  ['Sales', /\b((?:inside |outside |field |b2b )?sales (?:representative|rep|associate|consultant|executive|specialist|person|agent|manager|professional|advisor)|salesperson|account (?:executive|manager|representative)|business development (?:manager|associate|executive)|estimator|leasing (?:agent|consultant)|marketing (?:manager|director|specialist))\b/i],
  ['Design', /\b(graphic (?:designer|artist)|(?:web|production) (?:designer|artist)|designer)\b/i],
]
/** Work with the hands, or with people in the room. Never shown, whatever else the ad says. */
const HANDS: RegExp[] = [
  /\b((?:lead |assistant |preschool |infant |toddler |pre-?k |substitute |after ?school |head )?teacher(?:'?s)? (?:aide|assistant|helper)|(?:lead |assistant |preschool |infant |toddler |pre-?k |substitute |after ?school |head )?teacher|teaching assistant|child ?care (?:worker|provider|assistant|specialist|professional)|daycare (?:worker|assistant|provider|director)|early childhood (?:educator|professional|teacher)|nanny|tutor|(?:classroom|program|activit(?:y|ies)) (?:aide|assistant|assistant director|director|leader))\b/i,
  /\b(caregiver|(?:registered |licensed practical |school |infusion )?nurse(?: (?:practitioner|injector|manager))?|rn|lpn|cna|(?:medical|dental|physical therap(?:y|ist)|veterinary|health|nursing|optometric) (?:assistant|hygienist|technician|aide)|hygienist|(?:massage |physical |occupational |speech )?therapist|home health aide|personal care (?:aide|assistant)|direct (?:care|support) (?:worker|professional|staff)|phlebotomist|pharmacist|pharmacy technician|(?:a|ae)?esthetician|physician(?: assistant)?|dentist|chiropractor|social worker|optician)\b/i,
  /\b((?:house|office|commercial|residential|carpet|window|night|school|general) cleaner|cleaner|janitor|custodian|house ?keeper|cleaning (?:technician|tech|specialist|associate|person|professional|crew member|team member|assistant)|janitorial (?:technician|worker|associate|staff|cleaner)|day porter|porter|floor (?:technician|tech)|window washer|power washer|room attendant|laundry attendant|sanitation (?:worker|technician))\b/i,
  /\b((?:certified )?(?:personal|fitness|athletic) (?:trainer|instructor|coach)|group (?:fitness|exercise) instructor|(?:yoga|pilates|spin|swim|dance|gymnastics|martial arts|boxing|crossfit|zumba) (?:instructor|teacher|coach)|strength (?:and conditioning )?coach|trainer|coach|instructor|lifeguard)\b/i,
  /\b((?:senior |junior |digital |offset )?(?:press|printing press|print|prepress|bindery|embroidery|large format|laser|cnc|plotter) (?:operator|technician|specialist|assistant|worker)|screen ?printer|sign (?:installer|fabricator|maker)|(?:interior|floral) designer|pressman)\b/i,
  /\b((?:delivery |truck |cdl |cdl-a |bus |van |shuttle |route |box truck )?driver|courier|warehouse (?:associate|worker|clerk|manager|supervisor|staff|person|lead)|fork ?lift operator|(?:order )?picker|packer|mover|package handler|material handler|(?:shipping|receiving|inventory|shipping and receiving) (?:clerk|associate|specialist|coordinator)|stocker|merchandiser)\b/i,
  /\b((?:hvac|service|lawn|irrigation|field|maintenance|installation|pest control|auto(?:motive)?|it|lab) (?:technician|tech)|technician|mechanic|installer|electrician|plumber|welder|carpenter|machinist|painter|roofer|locksmith|craftmaster|(?:plant|boiler|crane) operator|maintenance (?:worker|person|man|assistant|mechanic)|grounds ?keeper|landscaper|(?:landscape|construction|general|lawn) (?:laborer|foreman|crew member|crew leader)|laborer|crew (?:member|leader|lead)|foreman|superintendent|machine operator|equipment operator|production (?:worker|associate)|engineer|detailer|arborist)\b/i,
  /\b((?:line |prep |head )?cook|chef|(?:food )?server|waiter|waitress|bartender|dishwasher|barista|host(?:ess)?|kitchen (?:staff|assistant|helper|manager)|banquet (?:server|captain)|food service (?:worker|assistant|aide)|concierge|bell(?:man|hop)|front of house (?:staff|manager))\b/i,
]
export const OFFICE = DESK.map((r) => r[0]), KINDS = [...OFFICE, ...FAR.map((r) => r[0])]
/** The same words, another trade: planning a building site, or work that needs a licence. */
const NOT_VA = /\bcustomer success\b.*\bmanager\b|\b(?:enterprise|graduate|principal)\b.*\bmanager\b|\b(?:senior|sr\.?) manager\b|\b(?:project|construction|master|production|maintenance|controls|p6|principle|principal|proposal|programs?|port|dining|site)\b.*\b(?:schedul|operations coordinator)|\bschedul\w*\b.*\b(?:planner|planning|construction|p6|conversion|controls)\b|\blicen[cs]ed\b|\bseries (?:6|7|63)\b|\bdirector\b|\bvice president\b|\bcase manager\b|\b(?:medical )?cod(?:er|ing)\b/i
type Role = { k: string; re: RegExp; hands: boolean; desk: boolean }
const VIRTUAL = DESK[0]![1]
/** What kind of job a title is. A title that names work with the hands is that, also when it names an office job next to it. */
export function roleIn(t: string): Role | null {
  if (VIRTUAL.test(t)) return { k: 'Virtual assistant', re: VIRTUAL, hands: false, desk: true }
  const h = HANDS.find((r) => r.test(t)); if (h) return { k: '', re: h, hands: true, desk: false }
  if (NOT_VA.test(t)) return null
  const d = DESK.find((r) => r[1].test(t)); if (d) return { k: d[0], re: d[1], hands: false, desk: true }
  const f = FAR.find((r) => r[1].test(t)); return f ? { k: f[0], re: f[1], hands: false, desk: false } : null
}

// ---------- the words that settle it ----------
/** A remote site, a remote control and remote support for a customer's computer are not a remote job. */
const THING = '(?!\\s*(?:-\\s*)?(?:sites?|areas?|locations?|controls?|monitoring|sensing|support|access|desktop|start|villages?|regions?|communit|job ?sites?|places|parts|cameras?|deposits?|offices?|branches))'
const HOME = 'work(?:ing)?[- ](?:from|at)[- ]home|wfh|home[- ]based|telecommut\\w*|telework\\w*'
const IN_TITLE = new RegExp(`\\b(?:remote(?:ly)?${THING}|virtual|${HOME})\\b`, 'i')
const IN_BODY = new RegExp([
  `\\b(?:fully|100%|completely|entirely|permanently|all) remote(?:ly)?\\b`, `\\b(?:${HOME})\\b`,
  `\\bremote(?:ly)? (?:positions?|roles?|jobs?|work(?:ers?|ing)?|opportunit(?:y|ies)|openings?|employees?|team members?|full[- ]time|part[- ]time|customer|admin\\w*|office (?:assistant|manager)|receptionist|virtual|assistants?|representatives?|within|from|in the (?:u\\.?s|united)|anywhere|only|eligible|friendly)\\b`,
  `\\b(?:position|role|job|work|location|type|schedule|setting|arrangement|workplace)s?\\s*(?:is|are|:|-|–|can be|may be|will be)\\s*(?:a |an )?(?:fully |100% |completely )?remote${THING}\\b`,
  `\\bwork(?:ing)? (?:\\w+ )?(?:remotely|from home|from anywhere)\\b`, `\\bvirtual (?:positions?|roles?|jobs?)\\b`, `(?:^|\\n)\\s*\\(?remote\\)?\\s*(?:$|\\n|[,(/|–-])`,
].join('|'), 'i')
const NOT_REMOTE = /\b(?:not (?:a |an )?(?:fully )?(?:remote|work[- ]from[- ]home|virtual)|no(?:n|t)?[- ]remote|no remote|isn'?t (?:a )?remote|remote(?: work)? (?:is |options? (?:is|are) )?not|remote (?:work |option )?(?:un|not )available|hybrid (?:position|role|job|schedule|work|remote|model|opportunity|environment)|(?:position|role|job|schedule|work|location|type|is|remote)\s*(?:is|:|-|\/|or)?\s*(?:a |an )?hybrid|(?:position|role|job) (?:is|will be) (?:\w+ )?(?:on-?site|in[- ](?:person|office)))\b/i
/** Signs that somebody has to be there. Enough to leave out a customer service ad that does not say it is remote. */
const THERE = /\b(?:on-?site|in[- ]person|in[- ]office|in[- ]store|(?:in|at|to|from) (?:our|the) (?:[\w'-]+ ){0,3}(?:office|location|facility|shop|store|plant|warehouse|branch|showroom)|our (?:[\w'-]+ ){0,2}(?:office|location|facility|shop|store|showroom)s?|local residents?|must (?:live|reside)|resid(?:e|ing) (?:in|near)|within \d+ miles|commut(?:e|ing|able)|relocat\w+|reliable transportation|driver'?s licen[cs]e|walk[- ]ins?|counter|greet\w*|front desk|lift(?:ing)? (?:up to |at least )?\d+|\d+ ?(?:lbs?|pounds))\b/i
const PLACE = /(?:,\s*[A-Z]{2}\b(?!\w)|\b\d{5}\b|\((?:on-?site|in[- ]office)[^)]*\)|\b(?:on-?site|in[- ]office)\b)/
/** A town or a ZIP code in an ad that never says remote is where the work is. */
const TOWN = /,\s*(?:A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])\b(?:\s+\d{5})?|\b\d{5}-\d{4}\b/
const TOIL = /\b(?:scrub\w*|mop\w*|vacuum\w*|dusting|sweep\w*|wip(?:e|ing) down|empty(?:ing)? (?:the )?trash|ladders?|climb\w*|power wash\w*|heavy lifting|fork ?lift|steel[- ]toe\w*|roof\w*|gutters?|clean(?:ing)? (?:of )?(?:designated|assigned|restrooms?|bathrooms?|floors|windows|surfaces|homes|houses|kitchens)|install (?:\w+ )?(?:gutters?|signs?|units?|flooring)|drive (?:a |the )?(?:van|truck|company))\b/gi
/** Words that only stand in a real ad. A title on its own, in a list of "roles we have", has none of them. */
const ASKS: RegExp[] = [/\bresponsib\w+|\bduties\b|what you(?:'ll| will) do/i, /\brequire\w*|\bqualif\w+|\bmust have\b/i, /\bexperience\b/i, /\$\s?\d|\bsalary\b|\bper hour\b|\bhourly\b|\bcompensation\b/i, /\bfull[- ]time\b|\bpart[- ]time\b|\bhours\b|\bmonday\b/i, /\bapply\b|\bresume\b/i]
export const isAd = (body: string) => body.replace(/\s+/g, ' ').length >= 140 && ASKS.filter((r) => r.test(body)).length >= 2

export type Way = 'Remote' | 'Virtual assistant' | 'Customer service'
export const WAYS: Way[] = ['Remote', 'Virtual assistant', 'Customer service']
export type No = 'physical' | 'onsite' | 'unproven' | 'other'
export const WHY_NOT: Record<No, string> = { physical: 'Physical work', onsite: 'Office work in person, or not said to be remote', unproven: 'Only a job title, no real ad', other: 'Another kind of job' }
export type Verdict = { way: Way; role: string; no?: undefined } | { no: No; way?: undefined; role?: undefined }
/** `known`: this list only holds remote jobs. `said`: one sentence that says they are hiring, so there is no longer ad to look for. */
export function judge(title: string, body: string, o: { known?: boolean; said?: boolean; allRemote?: boolean } = {}): Verdict {
  const r = roleIn(title); if (!r) return { no: 'other' }; if (r.hands) return { no: 'physical' }
  const toil = new Set([...body.matchAll(TOIL)].map((m) => m[0].toLowerCase().slice(0, 5))).size, stated = IN_TITLE.test(title) || IN_BODY.test(body) || !!o.allRemote
  if (toil >= (stated || o.known ? 3 : 2)) return { no: 'physical' }
  if (NOT_REMOTE.test(`${title}\n${body}`)) return { no: 'onsite' }
  if (r.k === 'Virtual assistant') /* The word virtual alone proves nothing: the title has it already. */ return o.known || o.said || o.allRemote || /remote/i.test(title) || IN_BODY.test(body) || isAd(body) ? { way: 'Virtual assistant', role: r.k } : { no: 'unproven' }
  if (o.known || stated) return { way: 'Remote', role: r.k }
  if (r.k !== 'Customer service') return { no: r.desk && !o.said && !isAd(body) ? 'unproven' : 'onsite' }
  if (PLACE.test(title) || TOWN.test(body) || THERE.test(body) || /\bdispatch/i.test(title)) return { no: 'onsite' }
  return o.said || isAd(body) ? { way: 'Customer service', role: r.k } : { no: 'unproven' }
}
/** "All of our positions are remote" settles it for every job on the page. */
export const allRemote = (text: string) => /\b(?:all|every|each)(?: of)?(?: our)? (?:positions?|jobs?|roles?|openings?|team members?|staff|employees?)[^.\n]{0,30}\b(?:is|are|works?) (?:\w+ )?(?:remote(?:ly)?|from home)\b|\bwe(?:'re| are) a (?:fully |100% )?remote (?:company|team|business)\b/i.test(text)
