// Which time a place keeps. Most states keep one time. In the split ones the ZIP code decides, by county line.
export const E = 'America/New_York', C = 'America/Chicago', M = 'America/Denver', A = 'America/Phoenix', P = 'America/Los_Angeles', AK = 'America/Anchorage', HI = 'Pacific/Honolulu', NIGERIA = 'Africa/Lagos'
/** Short names people use. The order is east to west. */
export const ZONE_NAMES: Record<string, string> = { [E]: 'Eastern', [C]: 'Central', [M]: 'Mountain', [A]: 'Arizona', [P]: 'Pacific', [AK]: 'Alaska', [HI]: 'Hawaii', [NIGERIA]: 'Nigeria', 'Europe/London': 'UK', UTC: 'UTC' }
export const US_ZONES = [E, C, M, A, P, AK, HI]
export const zoneName = (z?: string | null) => (z ? ZONE_NAMES[z] ?? z.split('/').at(-1)!.replaceAll('_', ' ') : '')

const STATE = new Map<string, string>(([[E, 'CT DE DC FL GA IN KY ME MD MA MI NH NJ NY NC OH PA RI SC VT VA WV'], [C, 'AL AR IL IA KS LA MN MS MO NE ND OK SD TN TX WI'], [M, 'CO ID MT NM UT WY'], [A, 'AZ'], [P, 'CA NV OR WA'], [AK, 'AK'], [HI, 'HI']] as [string, string][]).flatMap(([z, s]) => s.split(' ').map((x) => [x, z] as [string, string])))
/** Starts of ZIP codes that keep another time than most of the state. The longest one that fits decides. */
const SPLIT: Record<string, [string, string][]> = {
  FL: [[C, '324 325'], [E, '32456 32457']],
  AL: [[E, '36854 36863 36867 36868 36869 36870 36877']], // Phenix City, Smiths Station, Lanett and Valley live on Columbus, Georgia time
  TN: [[E, '37302 37303 37304 37307 37308 37309 37310 37311 37312 37314 37315 37316 37317 37320 37321 37322 37323 37325 37326 37329 37331 37332 37333 37336 37338 37341 37343 37350 37351 37353 37354 37361 37362 37363 37364 37369 37370 37371 37373 37377 37379 37381 37384 37385 37391 374 376 377 378 379'], [C, '37723']],
  KY: [[C, '40111 40119 40140 40143 40144 40145 40146 40152 40153 40170 40171 40176 40178 420 421 422 423 424 42602 42603 42629 42642 42711 42712 42713 42715 42717 42720 42721 42722 42726 42728 42729 42731 42741 42742 42743 42746 42749 42753 42754 42755 42759 42762 42764 42765 42782']],
  IN: [[C, '463 464 46531 46532 46534 46968 47515 47520 47523 47525 47531 47536 47537 47550 47551 47552 47556 47574 47576 47577 47579 47586 47588 476 477 47922 47943 47948 47951 47963 47964 47977 47978']],
  MI: [[C, '49801 49802 49812 49815 49821 49831 49834 49845 49847 49848 49852 49858 49863 49870 49873 49874 49876 49877 49881 49886 49887 49892 49893 49896 49902 49903 49911 49915 49920 49927 49935 49938 49947 49959 49964 49968 49969']],
  TX: [[M, '79821 79835 79836 79837 79838 79839 79847 79849 79851 79853 799 885']],
  KS: [[M, '67733 67735 67741 67758 67761 67762 67836 67857 67878 67879']],
  NE: [[M, '69021 69023 69027 69030 69033 69037 69041 69045 69121 69122 69125 69127 69128 69129 69131 69133 69134 69140 69141 69144 69145 69146 69147 69148 69149 69150 69152 69153 69154 69155 69156 69160 69162 69168 69190 69211 69218 693']],
  SD: [[M, '57537 57543 57547 57551 57552 57553 57567 57574 57577 5762 57630 57633 57634 57636 57638 57639 57640 57641 57642 57644 57645 57649 5765 5766 577']],
  ND: [[M, '58529 58533 58562 58564 58569 5860 5862 58630 58632 58634 58636 58639 5864 5865']],
  OK: [[M, '73946']],
  ID: [[P, '835 838'], [M, '83542 83547 83549']],
  OR: [[M, '97901 97902 97903 97906 97908 97909 97910 97911 97913 97914 97917 97918 97920']],
  NV: [[M, '89825 89883']],
  AZ: [[M, '86020 86033 86035 86044 86045 86053 86054 8650 8651 8652 8653 8654 86556']], // the Navajo Nation changes its clocks, the rest of Arizona does not
}
const odd = new Map(Object.entries(SPLIT).map(([s, l]) => [s, new Map(l.flatMap(([z, p]) => p.split(' ').map((x) => [x, z] as [string, string])))]))
const code = (s: any) => String(s ?? '').trim().toUpperCase()
export const knownState = (state: any) => STATE.has(code(state))
export const isSplit = (state: any) => odd.has(code(state))
/** Every time a state keeps, the usual one first. */
export const zonesIn = (state: any): string[] => { const s = code(state), d = STATE.get(s); return d ? [...new Set([d, ...(odd.get(s)?.values() ?? [])])] : [] }
/** The time a business keeps. Without a known state it is taken as Eastern, like before. */
export function zoneAt(state: any, zip?: any): string {
  const s = code(state), d = STATE.get(s) ?? E, o = odd.get(s), z = String(zip ?? '').trim().slice(0, 5); if (!o || !/^\d{5}$/.test(z)) return d
  return o.get(z) ?? o.get(z.slice(0, 4)) ?? o.get(z.slice(0, 3)) ?? d
}

// ---------- saying a time ----------
const looks = new Map<string, Intl.DateTimeFormat>()
const say = (at: string | number, tz: string, o: Intl.DateTimeFormatOptions) => { const k = tz + JSON.stringify(o); let f = looks.get(k); if (!f) looks.set(k, f = new Intl.DateTimeFormat('en-US', { timeZone: tz, ...o })); const d = new Date(at); return Number.isNaN(+d) ? '' : f.format(d).replace(/\u202f/g, ' ') }
/** 2:00 PM */
export const timeIn = (at: string | number, tz: string) => say(at, tz, { hour: 'numeric', minute: '2-digit' })
/** Tue, Dec 22 */
export const dayIn = (at: string | number, tz: string) => say(at, tz, { weekday: 'short', month: 'short', day: 'numeric' })
/** Two places that show the same date and time at that moment. */
export const sameClock = (at: string | number, a: string, b: string) => a === b || (timeIn(at, a) === timeIn(at, b) && dayIn(at, a) === dayIn(at, b))
/** What their clock says at that moment, for somebody whose own zone is `mine`. The day is named only when it differs. */
export const theirTime = (at: string | number, mine: string, theirs: string) => (sameClock(at, mine, theirs) ? 'the same time for them' : `${dayIn(at, mine) === dayIn(at, theirs) ? '' : `${say(at, theirs, { weekday: 'short' })} `}${timeIn(at, theirs)} ${zoneName(theirs)} for them`)
/** 2:00 PM Eastern (11:00 AM Pacific for them) */
export const bothTimes = (at: string | number, mine: string, theirs?: string | null, withDay = false) => `${withDay ? `${dayIn(at, mine)}, ` : ''}${timeIn(at, mine)} ${zoneName(mine)}${theirs ? ` (${theirTime(at, mine, theirs)})` : ''}`
/** What time it is for a business: at work on weekdays from 9 to 5. It only informs, and it never stops a call. */
export function callMoment(tz: string, at = Date.now(), from = '09:00', to = '17:00'): { ok: boolean; say: string } {
  const d = say(at, tz, { weekday: 'short' }), t = say(at, tz, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  if (d === 'Sat' || d === 'Sun') return { ok: false, say: 'It is the weekend there' }
  return t < from ? { ok: false, say: 'Before 9 AM there' } : t >= to ? { ok: false, say: 'After 5 PM there' } : { ok: true, say: 'Good time to call' }
}
