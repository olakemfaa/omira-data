export type PostalCity = { city: string; codes: string[] }
// Enough room for every listed ZIP in any one state, even with multiple cities.
export const ZIP_LIMIT = 3000

function key(name: string) {
  return name.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[.’']/g, '').replace(/\b(st|ft|mt)\b/g, m => m === 'st' ? 'saint' : m === 'ft' ? 'fort' : 'mount')
    .replace(/[\s-]+/g, '')
}

// The last typed city is included immediately. Never submit just the recognized
// portion of a list when a pasted name is incomplete or misspelled.
export function citySelection(cities: PostalCity[], added: PostalCity[], input: string) {
  const parts = input.split(/[,;\n]/).map(s => s.trim())
  const last = parts.pop() ?? ''
  const selected = new Map(added.map(t => [t.city, t]))
  const unknown: string[] = []
  const { match, suggestions } = matchCity(cities, last)
  if (parts.length) {
    const lookup = new Map<string, PostalCity[]>()
    for (const t of cities) {
      const k = key(t.city)
      lookup.set(k, [...(lookup.get(k) ?? []), t])
    }
    for (const part of parts.filter(Boolean)) {
      const t = matchCity(lookup.get(key(part)) ?? [], part).match
      if (t) selected.set(t.city, t)
      else unknown.push(part)
    }
  }
  if (match) selected.set(match.city, match)
  const towns = [...selected.values()]
  return {
    towns, unknown, incomplete: !!last && !match,
    suggestions: suggestions.filter(t => !selected.has(t.city)),
    codes: [...new Set(towns.flatMap(t => t.codes))]
  }
}

export function completesCity(city: string, prefix: string) {
  return key(city).startsWith(key(prefix))
}

export function matchCity(cities: PostalCity[], input: string) {
  const query = key(input)
  if (!query) return { match: undefined, suggestions: [] }
  const candidates = cities.filter(c => key(c.city).startsWith(query))
  const exact = candidates.filter(c => key(c.city) === query)
  const match = exact.length === 1 ? exact[0] : exact.find(c => c.city.toLowerCase() === input.trim().toLowerCase())
  return { match, suggestions: candidates.filter(c => c !== match).slice(0, 6) }
}
