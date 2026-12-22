// The countries of the world clock and the time zones they keep, from the Unicode data (December 2026). Parts of a country that always share a time are listed once.
import { E, NIGERIA, ZONE_NAMES, dayIn } from './zones.ts'

const DATA = `
AF=Afghanistan=Asia/Kabul|AX=Åland Islands=Europe/Mariehamn|AL=Albania=Europe/Tirane|DZ=Algeria=Africa/Algiers|AS=American Samoa=Pacific/Pago_Pago|AD=Andorra=Europe/Andorra|AO=Angola=Africa/Luanda|AI=Anguilla=America/Anguilla
AG=Antigua & Barbuda=America/Antigua|AR=Argentina=America/Argentina/Buenos_Aires|AM=Armenia=Asia/Yerevan|AW=Aruba=America/Aruba
AU=Australia=Australia/Sydney Australia/Melbourne Australia/Brisbane Australia/Perth Australia/Adelaide Australia/Darwin|AT=Austria=Europe/Vienna|AZ=Azerbaijan=Asia/Baku|BS=Bahamas=America/Nassau|BH=Bahrain=Asia/Bahrain
BD=Bangladesh=Asia/Dhaka|BB=Barbados=America/Barbados|BY=Belarus=Europe/Minsk|BE=Belgium=Europe/Brussels|BZ=Belize=America/Belize|BJ=Benin=Africa/Porto-Novo|BM=Bermuda=Atlantic/Bermuda|BT=Bhutan=Asia/Thimphu
BO=Bolivia=America/La_Paz|BA=Bosnia & Herzegovina=Europe/Sarajevo|BW=Botswana=Africa/Gaborone|BR=Brazil=America/Sao_Paulo America/Manaus America/Rio_Branco America/Noronha|IO=British Indian Ocean Territory=Indian/Chagos
VG=British Virgin Islands=America/Tortola|BN=Brunei=Asia/Brunei|BG=Bulgaria=Europe/Sofia|BF=Burkina Faso=Africa/Ouagadougou|BI=Burundi=Africa/Bujumbura|KH=Cambodia=Asia/Phnom_Penh|CM=Cameroon=Africa/Douala
CA=Canada=America/Toronto America/Vancouver America/Edmonton America/Regina America/Winnipeg America/Halifax America/St_Johns|CV=Cape Verde=Atlantic/Cape_Verde|BQ=Caribbean Netherlands=America/Kralendijk
KY=Cayman Islands=America/Cayman|CF=Central African Republic=Africa/Bangui|TD=Chad=Africa/Ndjamena|CL=Chile=America/Santiago Pacific/Easter|CN=China=Asia/Shanghai|CX=Christmas Island=Indian/Christmas|CC=Cocos Islands=Indian/Cocos
CO=Colombia=America/Bogota|KM=Comoros=Indian/Comoro|CG=Congo=Africa/Brazzaville|CK=Cook Islands=Pacific/Rarotonga|CR=Costa Rica=America/Costa_Rica|HR=Croatia=Europe/Zagreb|CU=Cuba=America/Havana|CW=Curaçao=America/Curacao
CY=Cyprus=Asia/Nicosia|CZ=Czechia=Europe/Prague|DK=Denmark=Europe/Copenhagen|DJ=Djibouti=Africa/Djibouti|DM=Dominica=America/Dominica|DO=Dominican Republic=America/Santo_Domingo|CD=DR Congo=Africa/Kinshasa Africa/Lubumbashi
EC=Ecuador=America/Guayaquil Pacific/Galapagos|EG=Egypt=Africa/Cairo|SV=El Salvador=America/El_Salvador|GQ=Equatorial Guinea=Africa/Malabo|ER=Eritrea=Africa/Asmera|EE=Estonia=Europe/Tallinn|SZ=Eswatini=Africa/Mbabane
ET=Ethiopia=Africa/Addis_Ababa|FK=Falkland Islands=Atlantic/Stanley|FO=Faroe Islands=Atlantic/Faeroe|FJ=Fiji=Pacific/Fiji|FI=Finland=Europe/Helsinki|FR=France=Europe/Paris|GF=French Guiana=America/Cayenne
PF=French Polynesia=Pacific/Tahiti Pacific/Marquesas Pacific/Gambier|TF=French Southern Territories=Indian/Kerguelen|GA=Gabon=Africa/Libreville|GM=Gambia=Africa/Banjul|GE=Georgia=Asia/Tbilisi|DE=Germany=Europe/Berlin
GH=Ghana=Africa/Accra|GI=Gibraltar=Europe/Gibraltar|GR=Greece=Europe/Athens|GL=Greenland=America/Godthab America/Thule|GD=Grenada=America/Grenada|GP=Guadeloupe=America/Guadeloupe|GU=Guam=Pacific/Guam|GT=Guatemala=America/Guatemala
GG=Guernsey=Europe/Guernsey|GN=Guinea=Africa/Conakry|GW=Guinea-Bissau=Africa/Bissau|GY=Guyana=America/Guyana|HT=Haiti=America/Port-au-Prince|HN=Honduras=America/Tegucigalpa|HK=Hong Kong=Asia/Hong_Kong|HU=Hungary=Europe/Budapest
IS=Iceland=Atlantic/Reykjavik|IN=India=Asia/Calcutta|ID=Indonesia=Asia/Jakarta Asia/Makassar Asia/Jayapura|IR=Iran=Asia/Tehran|IQ=Iraq=Asia/Baghdad|IE=Ireland=Europe/Dublin|IM=Isle of Man=Europe/Isle_of_Man
IL=Israel=Asia/Jerusalem|IT=Italy=Europe/Rome|CI=Ivory Coast=Africa/Abidjan|JM=Jamaica=America/Jamaica|JP=Japan=Asia/Tokyo|JE=Jersey=Europe/Jersey|JO=Jordan=Asia/Amman|KZ=Kazakhstan=Asia/Almaty|KE=Kenya=Africa/Nairobi
KI=Kiribati=Pacific/Tarawa Pacific/Kiritimati|XK=Kosovo=Europe/Belgrade|KW=Kuwait=Asia/Kuwait|KG=Kyrgyzstan=Asia/Bishkek|LA=Laos=Asia/Vientiane|LV=Latvia=Europe/Riga|LB=Lebanon=Asia/Beirut|LS=Lesotho=Africa/Maseru
LR=Liberia=Africa/Monrovia|LY=Libya=Africa/Tripoli|LI=Liechtenstein=Europe/Vaduz|LT=Lithuania=Europe/Vilnius|LU=Luxembourg=Europe/Luxembourg|MO=Macao=Asia/Macau|MG=Madagascar=Indian/Antananarivo|MW=Malawi=Africa/Blantyre
MY=Malaysia=Asia/Kuala_Lumpur|MV=Maldives=Indian/Maldives|ML=Mali=Africa/Bamako|MT=Malta=Europe/Malta|MH=Marshall Islands=Pacific/Majuro|MQ=Martinique=America/Martinique|MR=Mauritania=Africa/Nouakchott
MU=Mauritius=Indian/Mauritius|YT=Mayotte=Indian/Mayotte|MX=Mexico=America/Mexico_City America/Tijuana America/Cancun America/Hermosillo|FM=Micronesia=Pacific/Truk Pacific/Kosrae|MD=Moldova=Europe/Chisinau|MC=Monaco=Europe/Monaco
MN=Mongolia=Asia/Ulaanbaatar Asia/Hovd|ME=Montenegro=Europe/Podgorica|MS=Montserrat=America/Montserrat|MA=Morocco=Africa/Casablanca|MZ=Mozambique=Africa/Maputo|MM=Myanmar=Asia/Rangoon|NA=Namibia=Africa/Windhoek
NR=Nauru=Pacific/Nauru|NP=Nepal=Asia/Katmandu|NL=Netherlands=Europe/Amsterdam|NC=New Caledonia=Pacific/Noumea|NZ=New Zealand=Pacific/Auckland Pacific/Chatham|NI=Nicaragua=America/Managua|NE=Niger=Africa/Niamey
NG=Nigeria=Africa/Lagos|NU=Niue=Pacific/Niue|NF=Norfolk Island=Pacific/Norfolk|KP=North Korea=Asia/Pyongyang|MK=North Macedonia=Europe/Skopje|MP=Northern Mariana Islands=Pacific/Saipan|NO=Norway=Europe/Oslo|OM=Oman=Asia/Muscat
PK=Pakistan=Asia/Karachi|PW=Palau=Pacific/Palau|PS=Palestine=Asia/Gaza|PA=Panama=America/Panama|PG=Papua New Guinea=Pacific/Port_Moresby Pacific/Bougainville|PY=Paraguay=America/Asuncion|PE=Peru=America/Lima
PH=Philippines=Asia/Manila|PN=Pitcairn Islands=Pacific/Pitcairn|PL=Poland=Europe/Warsaw|PT=Portugal=Europe/Lisbon Atlantic/Azores|PR=Puerto Rico=America/Puerto_Rico|QA=Qatar=Asia/Qatar|RE=Réunion=Indian/Reunion
RO=Romania=Europe/Bucharest|RU=Russia=Europe/Moscow Europe/Kaliningrad Europe/Samara Asia/Yekaterinburg Asia/Omsk Asia/Novosibirsk Asia/Irkutsk Asia/Yakutsk Asia/Vladivostok Asia/Magadan Asia/Kamchatka|RW=Rwanda=Africa/Kigali
WS=Samoa=Pacific/Apia|SM=San Marino=Europe/San_Marino|ST=São Tomé & Príncipe=Africa/Sao_Tome|SA=Saudi Arabia=Asia/Riyadh|SN=Senegal=Africa/Dakar|RS=Serbia=Europe/Belgrade|SC=Seychelles=Indian/Mahe|SL=Sierra Leone=Africa/Freetown
SG=Singapore=Asia/Singapore|SX=Sint Maarten=America/Lower_Princes|SK=Slovakia=Europe/Bratislava|SI=Slovenia=Europe/Ljubljana|SB=Solomon Islands=Pacific/Guadalcanal|SO=Somalia=Africa/Mogadishu|ZA=South Africa=Africa/Johannesburg
GS=South Georgia & South Sandwich Islands=Atlantic/South_Georgia|KR=South Korea=Asia/Seoul|SS=South Sudan=Africa/Juba|ES=Spain=Europe/Madrid Atlantic/Canary|LK=Sri Lanka=Asia/Colombo|BL=St. Barthélemy=America/St_Barthelemy
SH=St. Helena=Atlantic/St_Helena|KN=St. Kitts & Nevis=America/St_Kitts|LC=St. Lucia=America/St_Lucia|MF=St. Martin=America/Marigot|PM=St. Pierre & Miquelon=America/Miquelon|VC=St. Vincent & Grenadines=America/St_Vincent
SD=Sudan=Africa/Khartoum|SR=Suriname=America/Paramaribo|SJ=Svalbard & Jan Mayen=Arctic/Longyearbyen|SE=Sweden=Europe/Stockholm|CH=Switzerland=Europe/Zurich|SY=Syria=Asia/Damascus|TW=Taiwan=Asia/Taipei|TJ=Tajikistan=Asia/Dushanbe
TZ=Tanzania=Africa/Dar_es_Salaam|TH=Thailand=Asia/Bangkok|TL=Timor-Leste=Asia/Dili|TG=Togo=Africa/Lome|TK=Tokelau=Pacific/Fakaofo|TO=Tonga=Pacific/Tongatapu|TT=Trinidad & Tobago=America/Port_of_Spain|TN=Tunisia=Africa/Tunis
TR=Turkey=Europe/Istanbul|TM=Turkmenistan=Asia/Ashgabat|TC=Turks & Caicos Islands=America/Grand_Turk|TV=Tuvalu=Pacific/Funafuti|VI=U.S. Virgin Islands=America/St_Thomas|UG=Uganda=Africa/Kampala|UA=Ukraine=Europe/Kiev
AE=United Arab Emirates=Asia/Dubai|GB=United Kingdom=Europe/London|US=United States=America/New_York America/Chicago America/Denver America/Phoenix America/Los_Angeles America/Anchorage Pacific/Honolulu
UY=Uruguay=America/Montevideo|UZ=Uzbekistan=Asia/Tashkent|VU=Vanuatu=Pacific/Efate|VA=Vatican City=Europe/Vatican|VE=Venezuela=America/Caracas|VN=Vietnam=Asia/Saigon|WF=Wallis & Futuna=Pacific/Wallis
EH=Western Sahara=Africa/El_Aaiun|YE=Yemen=Asia/Aden|ZM=Zambia=Africa/Lusaka|ZW=Zimbabwe=Africa/Harare`.trim().replaceAll('\n', '|')
const CITY: Record<string, string> = { 'Asia/Calcutta': 'Kolkata', 'Asia/Saigon': 'Ho Chi Minh City', 'Asia/Rangoon': 'Yangon', 'Asia/Katmandu': 'Kathmandu', 'America/Godthab': 'Nuuk', 'Pacific/Truk': 'Chuuk', 'Europe/Kiev': 'Kyiv', 'Africa/Asmera': 'Asmara', 'America/Sao_Paulo': 'São Paulo', 'America/St_Johns': "St. John's", 'Pacific/Easter': 'Easter Island', 'America/Noronha': 'Fernando de Noronha', 'America/Cancun': 'Cancún' }
/** Other words people type to find a place. */
const ALSO: Record<string, string> = { NG: 'abuja wat', GB: 'uk england scotland wales britain', AE: 'uae abu dhabi', IN: 'delhi mumbai bangalore', CN: 'beijing', ZA: 'cape town pretoria durban', PK: 'islamabad lahore', SA: 'jeddah', PH: 'cebu', CH: 'geneva', DE: 'munich frankfurt', IT: 'milan', IL: 'tel aviv', TR: 'türkiye ankara', CI: "côte d'ivoire", CD: 'congo kinshasa', CG: 'congo brazzaville', MM: 'burma', NL: 'holland', KR: 'korea', KP: 'korea', VN: 'hanoi', KZ: 'astana', CM: 'yaounde', TZ: 'dodoma', MA: 'rabat', BJ: 'cotonou', CZ: 'czech republic', SZ: 'swaziland', CV: 'cabo verde', NZ: 'wellington', PS: 'palestinian territories', 'America/New_York': 'est edt miami atlanta boston philadelphia washington', 'America/Chicago': 'cst cdt houston dallas austin', 'America/Denver': 'mst mdt', 'America/Los_Angeles': 'pst pdt california san francisco seattle las vegas', 'America/Vancouver': 'pacific', 'America/Edmonton': 'calgary', 'America/Toronto': 'ottawa montreal', 'Australia/Sydney': 'canberra' }
/** `label` is what stands on the clock, `country` and `city` what stands in the list. */
export type Place = { id: string; country: string; city: string; tz: string; label: string; many: boolean; words: string }
const works = (tz: string) => { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true } catch { return false } }, plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f’']/g, '').toLowerCase()
export const PLACES: Place[] = DATA.split('|').flatMap((r) => { const [c, country, z] = r.split('=') as [string, string, string], zones = z.split(' ').filter(works), many = zones.length > 1; return zones.map((tz) => { const town = CITY[tz] ?? tz.split('/').at(-1)!.replaceAll('_', ' '), city = c === 'US' ? `${ZONE_NAMES[tz]} time` : town, label = tz === E && c === 'US' ? 'US' : c === 'GB' ? 'UK' : c === 'US' ? `US ${ZONE_NAMES[tz]}` : c === 'AE' ? 'UAE' : many ? town : country; return { id: `${c}:${tz}`, country, city, tz, label, many, words: plain([country, city, town, ALSO[c] ?? '', ALSO[tz] ?? ''].join(' ')) } }) })
const byId = new Map(PLACES.map((p) => [p.id, p]))

/** The two clocks everybody has. Nobody can remove them, so they are written here and come back whatever is saved. A person may only choose where they stand. */
export const FIXED: Place[] = [byId.get('NG:' + NIGERIA)!, byId.get('US:' + E)!]
/** How many clocks a person can add beside the fixed two. */
export const MOST_OWN = 4
/** A person's clocks in their own order, without anything unknown or doubled. A fixed clock that is not in the list stands first. */
export function clockPlaces(saved: unknown): Place[] {
  const all = [...new Set(Array.isArray(saved) ? saved : [])].map((id) => byId.get(String(id))).filter((p): p is Place => !!p), own = all.filter((p) => !FIXED.includes(p)).slice(0, MOST_OWN), keep = all.filter((p) => FIXED.includes(p) || own.includes(p))
  return [...FIXED.filter((p) => !keep.includes(p)), ...keep]
}

// ---------- how the clocks look ----------
export const FACES = [['classic', 'Classic'], ['minimal', 'Minimal'], ['numbers', 'Numbers'], ['roman', 'Roman'], ['dots', 'Dots'], ['bold', 'Bold'], ['square', 'Square'], ['ring', 'Day ring'], ['sky', 'Sky'], ['digital', 'Digital']] as const
export const TONES = [['auto', 'Light by day, dark at night'], ['white', 'White'], ['black', 'Black'], ['brand', 'Omira'], ['gold', 'Gold'], ['green', 'Green'], ['blue', 'Blue'], ['purple', 'Purple']] as const
export type FaceName = (typeof FACES)[number][0]; export type Tone = (typeof TONES)[number][0]; export type Line = 'gap' | 'date' | 'none'
export type Look = { face: FaceName; tone: Tone; h24: boolean; sec: boolean; line: Line; cards: boolean; each: Record<string, { name?: string; tone?: Tone }> }
export const PLAIN_LOOK: Look = { face: 'classic', tone: 'auto', h24: false, sec: false, line: 'gap', cards: false, each: {} }
export const LONGEST_NAME = 16
/** The saved look, with the usual choice for anything unknown. The fixed clocks keep their names. */
export function clockLook(saved: any): Look {
  const s = saved && typeof saved === 'object' ? saved : {}, pick = <T extends string>(L: readonly (readonly [T, string])[], v: unknown, other: T) => L.find((x) => x[0] === v)?.[0] ?? other, each: Look['each'] = {}
  for (const [id, v] of Object.entries<any>(s.each && typeof s.each === 'object' ? s.each : {})) { const p = byId.get(id); if (!p || !v) continue; const name = FIXED.includes(p) ? '' : String(v.name ?? '').trim().slice(0, LONGEST_NAME), tone = TONES.find((x) => x[0] === v.tone)?.[0]; if (name || tone) each[id] = { ...(name && { name }), ...(tone && { tone }) } }
  return { face: pick(FACES, s.face, 'classic'), tone: pick(TONES, s.tone, 'auto'), h24: s.h24 === true, sec: s.sec === true, line: s.line === 'date' || s.line === 'none' ? s.line : 'gap', cards: s.cards === true, each }
}
/** The places that fit what is typed: names that start with it first. */
export function findPlaces(text: string): Place[] { const q = plain(text.trim()); if (!q) return []; const rank = (p: Place) => (plain(p.country) === q || p.words.split(' ').includes(q) ? 0 : plain(p.country).startsWith(q) ? 1 : p.words.split(' ').some((w) => w.startsWith(q)) ? 2 : p.words.includes(q) ? 3 : 9); return PLACES.map((p) => [rank(p), p] as const).filter((x) => x[0] < 9).sort((a, b) => a[0] - b[0]).map((x) => x[1]) }
export const COMMON = ['GB:Europe/London', 'US:America/Los_Angeles', 'CA:America/Toronto', 'GH:Africa/Accra', 'KE:Africa/Nairobi', 'ZA:Africa/Johannesburg', 'AE:Asia/Dubai', 'IN:Asia/Calcutta', 'PH:Asia/Manila', 'AU:Australia/Sydney'].map((id) => byId.get(id)!).filter(Boolean)

// ---------- reading the clock ----------
const parts = new Map<string, Intl.DateTimeFormat>()
/** Hours and minutes there, and how many minutes it is ahead of UTC. */
export function clockAt(at: number, tz: string): { h: number; m: number; ahead: number } {
  let f = parts.get(tz); if (!f) parts.set(tz, f = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }))
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, Number(x.value)])) as Record<string, number>; return { h: p.hour!, m: p.minute!, ahead: Math.round((Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!) - Math.floor(at / 60_000) * 60_000) / 60_000) }
}
/** 6h ahead, 30m behind, Your time. When it is another day there: Wed, +13h. */
export function apart(at: number, mine: string, theirs: string): string {
  const d = clockAt(at, theirs).ahead - clockAt(at, mine).ahead, n = Math.abs(d), h = Math.floor(n / 60), m = n % 60; if (!d) return 'Your time'
  const gap = [h ? `${h}h` : '', m ? `${m}m` : ''].filter(Boolean).join(' '); return dayIn(at, mine) === dayIn(at, theirs) ? `${gap} ${d > 0 ? 'ahead' : 'behind'}` : `${dayIn(at, theirs).slice(0, 3)}, ${d > 0 ? '+' : '-'}${gap}`
}
/** The short name on the two fixed clocks: WAT, and EST or EDT by the season. */
export const shortZone = (at: number, tz: string) => (tz === NIGERIA ? 'WAT' : tz === E ? (clockAt(at, E).ahead === -300 ? 'EST' : 'EDT') : '')
export const daytime = (h: number) => h >= 6 && h < 18
