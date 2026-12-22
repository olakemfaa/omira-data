// The rating HR gives an application, 1 to 10. Ratings brought over from the old sheet can also be 0 or a half, and they are kept as they are.
export const NOT_RATED = 'Not rated'
export const TEN = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const
export const BANDS: { key: string; label: string; from: number; to: number }[] = [{ key: 'high', label: '8 to 10', from: 8, to: 10 }, { key: 'mid', label: '5 to 7', from: 5, to: 7 }, { key: 'low', label: '0 to 4', from: 0, to: 4 }]
/** A half counts with the whole number under it, so 7.5 is found under 7. */
export const whole = (n: number) => Math.floor(n)
export const bandOf = (n: number) => BANDS.find((b) => whole(n) >= b.from && whole(n) <= b.to) ?? BANDS[2]!
export const valuesOf = (b: { from: number; to: number }) => Array.from({ length: b.to - b.from + 1 }, (_, i) => String(b.to - i))
/** What a filter asks for, such as "10|9|8" or "Not rated". Anything else in it is ignored. */
export const wanted = (v?: string | null) => [...new Set(String(v ?? '').split('|').map((x) => x.trim()).filter((x) => x === NOT_RATED || /^(10|\d)$/.test(x)))]
export const ratingFits = (n: number | null | undefined, v: string) => { const L = wanted(v); return !L.length || L.includes(n === null || n === undefined ? NOT_RATED : String(whole(n))) }
/** "8 to 10", "3, 7 or 9", "Not rated". */
export function ratingText(v: string) {
  const L = wanted(v), n = L.filter((x) => x !== NOT_RATED).map(Number).sort((a, b) => a - b), runs: [number, number][] = []
  for (const x of n) { const last = runs.at(-1); if (last && x === last[1] + 1) last[1] = x; else runs.push([x, x]) }
  const parts = runs.flatMap(([a, b]) => (a === b ? [String(a)] : b === a + 1 ? [String(a), String(b)] : [`${a} to ${b}`])); if (L.includes(NOT_RATED)) parts.push(NOT_RATED.toLowerCase())
  return parts.length < 2 ? parts[0] ?? '' : `${parts.slice(0, -1).join(', ')} or ${parts.at(-1)}`
}
