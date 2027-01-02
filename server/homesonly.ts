// Companies that clean homes and nothing else (Ola, 2027-01-01): one that also cleans offices or other businesses is never let in, even when homes are most of its work.
// The name, the directories and the company's own website are read for any sign of commercial work. A name that says home cleaning is not enough: about four in five of those also offered commercial cleaning when their websites were read on 2027-01-01.

/** Reasons a company is out for good. The deeper dive does not look at these again. */
export const SAID = 'The name shows commercial cleaning', LISTED = 'A directory or official list has it as an office or commercial cleaner', SHOWS = 'Their website offers commercial cleaning'
export const settled = (why: string) => [SAID, LISTED, SHOWS].some((x) => why.startsWith(x))
export const UNPROVEN = 'Nothing shows yet that it cleans homes only', NOT_HOMES = 'Their website does not say it cleans homes', NOT_THEIRS = 'The website listed for them does not carry their name or phone'
export const PROVEN = 'Their website shows home cleaning and no commercial work', BY_NAME = 'The name says home cleaning, but no website could be read to check for commercial work'

const COMMERCIAL_NAME = /\b(janitor(ial|s)?|custodial|commercial|offices?|building (maintenance|services?|cleaning)|facilit(y|ies)|industrial|corporate|construction|contract clean\w*|warehouses?|medical|restaurants?|hospitality|hotels?|schools?|church(es)?|business clean\w*)\b/i
export const commercialName = (name: string) => COMMERCIAL_NAME.test(name)

/** Words that hold "commercial" without meaning commercial customers, and sentences that say they do not take them. */
const HARMLESS = [
  /\b(non[- ]?commercial|commercially|commercials)\b/gi,
  /\bcommercial(ly)?[- ](grade|strength|quality|style|general|liability|insurance|insured|auto|vehicles?|polic(y|ies)|use|purposes?|advertis\w+|e-?mails?|messages?|vacuums?|equipment|products?|chemicals?|supplies|breaks?|licen[cs]es?|registration|crime|umbrella|bond|driver'?s?|entit(y|ies)|transactions?|relationships?|exploitation|gain|nature|reasons)\b/gi,
  /\b(we |our company |our team )?(do not|don'?t|does not|doesn'?t|no longer|cannot|can'?t)( currently| presently| at this time)? (offer|provide|do|clean|service|serve|accept|take|handle|perform|have)\b[^.!?]{0,40}\b(commercial|offices?|janitorial|business(es)?)\b( \w+)?/gi,
  /\b(no|not( a)?|never|zero) (commercial|janitorial|office)( clean\w*| jobs?| work| compan\w+| services?| accounts?)?\b/gi,
  /\b(instead of|rather than|unlike|not for) (\w+ )?(commercial|offices?|janitorial)( \w+)?/gi,
]
const AND = String.raw`\s*(?:,|/|\||&|\+|•|·|-|–|\band\b|\bor\b|\bas well as\b|\bto\b)\s*(?:(?:and|or|your|small|the|an?|even|local)\s+){0,3}`, HOME = String.raw`(?:homes?|houses?|residen\w+|apartments?|condos?|condominiums?|town ?homes?)`, WORK = String.raw`(?:offices?|business(?:es)?|work ?places?|work ?spaces?|retail|stores?|warehouses?)(?! (?:owners?|hours?|days?|insurance|name|licen\w+|cards?|number|phone|address|manager|staff|team|is|was|since))`
const COMMERCIAL: RegExp[] = [
  /\bcommercial\b/i, /\bjanitor(ial|s)?\b/i, /\bcustodial\b/i,
  /\boffice[- ]?clean\w*/i, /\boffices? (?:and|&) \w+ clean(ing|ers?)\b/i,
  /\b(retail|medical|dental|school|church|warehouse|restaurant|industrial|facilit(?:y|ies)|day ?care|gym|bank|clinic|building|store|business|workplace|showroom) clean(ing|ers?)\b/i,
  /\b(building|facilit(?:y|ies)) (maintenance|services)\b/i, /\b(?:small|professional|corporate|medical) offices\b/i,
  /\bclean(?:s|ed|ing|er)?\b(?:[^.!?]{0,30})\b(?:your|an?|the|any|all|small|local) (?<!home )(?:office|business|work ?place|work ?space|facility)s?\b(?! (?:owner|hours|days|day|week))/i,
  new RegExp(String.raw`\b${HOME}${AND}${WORK}\b`, 'i'), new RegExp(String.raw`\b(?<!home )(?:offices?|business(?:es)?|work ?places?)${AND}${HOME}\b(?! page)`, 'i'),
]
/** Looked for in the page's code too: many websites draw their text later, or only name it for search engines. */
const HIDDEN = /\b(commercial|office|janitorial)[-_ ]clean(ing|ers?)\b|\bjanitorial[-_ ]services?\b|\/(commercial|janitorial|office-cleaning)[a-z-]*(?=["'/?#])/i
/** Says outright that it cleans homes. A name like Home Clean Home does not. */
const HOUSEWORK = /\b(house|home|residential|apartment|condo|domestic)[- ]?cleaning\b|\bhouse ?cleaners?\b|\bresidential cleaners?\b|\bmaid[- ](services?|cleaning)\b|\bhouse ?keep(ing|ers?)\b/i, CLEANS_HOME = /\b(clean|tid|spotless|sparkl|dust|scrub|vacuum)\w*\b[^.!?]{0,45}\b(homes?|houses?|residences?|residents|apartments?)\b|\b(homes?|houses?|residences?)\b[^.!?]{0,30}\b(clean|tid|spotless|sparkl)\w*/i, INDOORS = /\b(bath ?rooms?|kitchens?|bed ?rooms?|dusting|vacuum\w*|mopp?ing|deep clean\w*|move[- ]?(in|out)|(weekly|bi-?weekly|monthly|recurring)[^.!?]{0,20}clean\w*)\b/i
/** Cleaners of something else: windows, roofs, chimneys, carpets. */
const TRADE = /\b(window|gutter|roof|chimney|dryer vent|air ?duct|duct|carpet|rug|upholstery|solar( panel)?|pool|laundry|dry|exterior|pressure|power|soft|driveway|trash can|bin) ?-?(cleaning|cleaners?|wash(ing|ers?)?|sweep(s|ing)?)\b|\bchimney\b|\blaundry\b|\bwash (and|&|n) fold\b|\bvacuums?\b|\bpainting\b|\blandscap\w+|\bplumb\w+|\brestoration\b/i
const decode = (h: string) => h.replace(/&amp;|&#0?38;/g, '&').replace(/&#0?39;|&rsquo;|&apos;|’/g, "'").replace(/&nbsp;|&#160;/g, ' ').replace(/&quot;/g, '"').replace(/&(ndash|mdash|#821[12]);/g, '-')

const EVERYDAY = /^(the|and|for|with|your|our|inc|llc|corp|company|co|cleaning|cleaners?|cleans?|clean|services?|service|maids?|maid|house|home|homes|housekeeping|residential|professional|solutions|group|team|pro|pros|best|quality|ltd)$/
/** A website is the company's own when its address or title carries the name. Listings often point at a directory, a magazine or a maker instead. */
export function belongs(name: string, host: string, title: string) {
  const flat = (s: string) => s.toLowerCase().replace(/&/g, ' and ').replace(/['’.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(), w = flat(name).split(' '), at = flat(host.replace(/^www\./, '').replace(/\.[a-z]+$/, '')).replace(/ /g, ''), t = ` ${flat(title)} `, own = w.filter((x) => x.length > 2 && !EVERYDAY.test(x)), all = w.filter((x) => !/^(llc|inc|corp|co|company|ltd|the)$/.test(x)).join('')
  return own.length ? own.some((x) => (x.length > 3 && at.includes(x)) || t.includes(` ${x} `)) || (all.length > 5 && at.includes(all)) : all.length > 5 && (at.includes(all) || t.replace(/ /g, '').includes(all))
}
/** Three of these and no word of house cleaning: a company for the outside of a house. */
const OUTSIDE = /\b(window|gutter|roof|chimney|duct|solar panel|pressure|power|soft|driveway|deck) ?-?(?:cleaning|wash(?:ing)?)\b/gi
export type Customers = { /** The title of the front page. */ title: string; /** The words that show commercial work, or nothing. */ offices: string; homes: boolean; /** Its front page is about cleaning something else, such as windows or chimneys. */ trade: boolean; /** How much there was to read. */ read: number }
/** Who a web page says the company works for. */
export function customersOf(html: string): Customers {
  const whole = html.slice(0, 2_000_000), a = whole.replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi, ' '), meta = [...a.matchAll(/<meta\b[^>]*\bcontent\s*=\s*"([^"]{0,600})"|<meta\b[^>]*\bcontent\s*=\s*'([^']{0,600})'|\balt\s*=\s*"([^"]{3,200})"/gi)].map((m) => m[1] ?? m[2] ?? m[3] ?? '').filter((x) => /[a-z] [a-z]/i.test(x)), links = [...a.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#?]+)/gi)].map((m) => m[1]!).filter((x) => !/^(mailto|tel|javascript):/i.test(x)).map((x) => x.replace(/^https?:\/\/[^/]+/i, '').replace(/[-_/]+/g, ' ')).slice(0, 300)
  const body = decode(a.replace(/<\/?(?:p|div|li|ul|h\d|section|td|tr|br|option|button|nav|footer|header|article)\b[^>]*>/gi, ' . ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').replace(/(?:\. ){2,}/g, '. ')
  const title = decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(a)?.[1] ?? '')
  let text = [title, ...meta, body.slice(0, 250_000), ...links].map(decode).join(' . '); for (const re of HARMLESS) text = text.replace(re, ' ')
  let offices = ''; for (const re of COMMERCIAL) { const m = re.exec(text); if (m) { offices = text.slice(Math.max(0, m.index - 25), m.index + m[0].length + 20).replace(/\s+/g, ' ').trim(); break } }
  if (!offices) { let raw = whole; for (const re of HARMLESS) raw = raw.replace(re, ' '); offices = HIDDEN.exec(raw)?.[0] ?? '' }
  return { title: title.replace(/\s+/g, ' ').trim().slice(0, 300), offices: offices.slice(0, 120), homes: HOUSEWORK.test(text) || (CLEANS_HOME.test(text) && INDOORS.test(text)), trade: (TRADE.test(title) && !HOUSEWORK.test(title)) || (!HOUSEWORK.test(text) && new Set([...text.matchAll(OUTSIDE)].map((m) => m[1]!.toLowerCase())).size > 2), read: body.replace(/[ .]+/g, ' ').trim().length }
}
/** Several pages of one website, read as one. */
export const both = (a: Customers | undefined, b: Customers): Customers => a ? { title: a.title, offices: a.offices || b.offices, homes: a.homes || b.homes, trade: a.trade /* the front page comes first */, read: a.read + b.read } : b
/** The pages most likely to name commercial customers. */
export const TELLING = /commercial|office|janitor|business|service|residential|what-?we|clean|faq|industr|pricing/i
/** Less than this is a page that did not really show itself. */
const ENOUGH = 250

/** What a website settles. Null means it could not be read well enough to say. */
export function verdict(c: Customers | undefined, o: { named: boolean; phone: boolean; /** The address or title carries their name, or it was found by the name. */ own: boolean }): { level: 'Confirmed' | 'Likely' | 'Check'; why: string } | null {
  if (!c) return null
  if (c.offices) return { level: 'Check', why: `${SHOWS}: "${c.offices.replace(/"/g, "'")}"` }
  if (c.read < ENOUGH) return null
  if (!o.phone && !o.own) return { level: 'Check', why: NOT_THEIRS }
  if (c.homes && !c.trade) return { level: o.phone || o.named ? 'Confirmed' : 'Likely', why: PROVEN }
  return { level: 'Check', why: NOT_HOMES }
}
