// The one place that decides when two rows are the same business, so nothing goes into a sheet twice.
// Two rows are the same when any one of these agrees: a phone number, the website in the same town,
// the name in the same town or ZIP code, or the street number, ZIP code and start of the name.
import { siteKeyOf } from './national.ts'

const town = (s: any) => String(s ?? '').toLowerCase().replace(/\b(township|twp|borough|boro|city of)\b/g, '').replace(/^\s*st\.? /, 'saint ').replace(/^\s*mt\.? /, 'mount ').replace(/[^a-z0-9]/g, '')
const name = (s: any) => String(s ?? '').toLowerCase().replace(/&/g, ' and ').replace(/['’.`]/g, '').replace(/\b(the|llc|inc|incorporated|corp|corporation|company|co|ltd|limited|pllc|lp)\b/g, ' ').replace(/[^a-z0-9]/g, '')
const phones = (s: any) => [...String(s ?? '').matchAll(/(?<!\d)(?:\+?1[\s.-]*)?\(?([2-9]\d{2})\)?[\s.-]*(\d{3})[\s.-]*(\d{4})(?!\d)/g)].map((m) => m[1]! + m[2]! + m[3]!)

/** A number that a company's website shows for all its branches says nothing about which branch a row is. */
const own = (s: any) => String(s ?? '').split('; ').filter((x) => { const from = /\((.*)\)\s*$/.exec(x)?.[1]; return !from || from.split(' + ').some((s) => !/shared by several listings/i.test(s)) }).join('; ')

export type Business = { business_name?: any; phone?: any; phone_norm?: any; phone_others?: any; website?: any; town?: any; zip_code?: any; address?: any }
export function keysOf(x: Business): string[] {
  const t = town(x.town), n = name(x.business_name), z = String(x.zip_code ?? '').trim().slice(0, 5), s = siteKeyOf(x.website), no = /^\s*(\d+)/.exec(String(x.address ?? ''))?.[1], zip = /^\d{5}$/.test(z)
  return [...new Set([...phones(x.phone_norm || x.phone), ...phones(own(x.phone_others))].map((p) => 'p' + p)), s && t ? `w${s}|${t}` : '', n.length > 3 && t ? `n${n}|${t}` : '', n.length > 3 && zip ? `z${n}|${z}` : '', n.length > 4 && no && zip ? `a${no}|${z}|${n.slice(0, 5)}` : ''].filter(Boolean)
}
/** Remembers businesses by every key they have, and finds the first one that matches a new row. */
export class Known<T> {
  private m = new Map<string, T>()
  add(x: Business, v: T) { for (const k of keysOf(x)) if (!this.m.has(k)) this.m.set(k, v) }
  find(x: Business): T | undefined { for (const k of keysOf(x)) { const v = this.m.get(k); if (v !== undefined) return v } return undefined }
}
