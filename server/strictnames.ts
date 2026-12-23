// A last look at the names of a finished search, before anything goes into a sheet. A website that mentions a gym somewhere does not make an aquatic center,
// a ball field or a stable a gym. It only makes a business less certain, never more, and it can run any number of times.
import { bigFor, type Kind } from './kinds.ts'

export const phrase = (s: string) => new RegExp(`(?<![a-z0-9])(?:${s})(?![a-z0-9])`, 'i')
export const INSIDE = 'Part of a school, city, hotel, building or other organization, not a business of its own', OTHER = 'The name suggests a different kind of business', ALONE = 'Only an official list mentions this work, and the name does not say so', FRANCHISE = 'Franchise or national company'
export type Named = { business_name: string; why: string; sources: string }
/** What is wrong with a name for this type of business, or null when nothing is. */
export function strictJudge(K: Kind) {
  if (!K.strict) return null
  const NEVER = K.never ? phrase(K.never) : null, NOT = phrase([K.not, K.strict.not].filter(Boolean).join('|')), CLEAR = phrase([K.sure ?? K.name, K.strict.clear].filter(Boolean).join('|')), PROVEN = K.strict.proven ? phrase(K.strict.proven) : null, BIG = phrase(bigFor([K]))
  return (r: Named): { why?: string; chain?: string } | null => {
    if (BIG.test(r.business_name)) return { chain: FRANCHISE }
    if (NEVER?.test(r.business_name)) return { why: INSIDE }
    if (CLEAR.test(r.business_name) || PROVEN?.test(r.business_name)) return null
    if (NOT.test(r.business_name)) return { why: OTHER }
    return /^An official list/.test(r.why) && !r.sources.includes(',') ? { why: ALONE } : null
  }
}
