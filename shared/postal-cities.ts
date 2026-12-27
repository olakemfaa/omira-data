export type PostalCity = { city: string; codes: string[] }
// The largest current US postal city (Washington, DC) has 274 codes.
export const ZIP_LIMIT = 300

function key(name: string) {
  return name.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[.’']/g, '').replace(/\b(st|ft|mt)\b/g, m => m === 'st' ? 'saint' : m === 'ft' ? 'fort' : 'mount')
    .replace(/[\s-]+/g, '')
}

export function matchCity(cities: PostalCity[], input: string) {
  const query = key(input)
  if (!query) return { match: undefined, suggestions: [] }
  const candidates = cities.filter(c => key(c.city).startsWith(query))
  const exact = candidates.filter(c => key(c.city) === query)
  const match = exact.length === 1 ? exact[0] : exact.find(c => c.city.toLowerCase() === input.trim().toLowerCase())
  return { match, suggestions: candidates.filter(c => c !== match).slice(0, 6) }
}
