import { createRequire } from 'node:module'
import type { Raw } from './finder-worker.ts'

const directory = createRequire(import.meta.url)('zipcodes')
export function postalCities(state: string) {
  const towns = new Map<string, Set<string>>()
  for (const place of directory.lookupByState(state)) {
    if (place.country !== 'US' || place.state !== state || !place.city) continue
    const codes = towns.get(place.city) ?? new Set<string>()
    codes.add(place.zip)
    towns.set(place.city, codes)
  }
  return [...towns].map(([city, codes]) => ({ city, codes: [...codes].sort() }))
    .sort((a, b) => a.city.localeCompare(b.city, 'en'))
}

export type ZipArea = { zip: string; city: string; state: string }
export function zipAreas(codes: string[]): ZipArea[] {
  return [...new Set(codes)].map(zip => {
    const place = /^\d{5}$/.test(zip) && directory.lookup(zip)
    return { zip, city: place?.country === 'US' ? place.city : '', state: place?.country === 'US' ? place.state : '' }
  })
}

// Only consider rows with an actual matching postal code. Geography must be
// checked before deduplication so an out-of-area branch cannot supply contacts.
export function withinZips(rows: Raw[], codes?: string[]) {
  if (!codes) return rows
  const areas = new Map(zipAreas(codes).filter(p => p.state).map(p => [p.zip, p]))
  const result: Raw[] = []
  for (const row of rows) {
    const code = /^(\d{5})(?:-?\d{4})?$/.exec(String(row.zip ?? '').trim())?.[1]
    const area = code && areas.get(code)
    if (!area || (row.state && area.state !== row.state)) continue
    result.push({ ...row, state: area.state, zip: area.zip, town: row.town?.trim() || area.city })
  }
  return result
}
