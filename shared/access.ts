// The one choice an admin makes for each page: hidden, can see, or can edit. It is saved as the levels in schema.ts,
// which the server checks, so this file only translates. What nobody touches is never changed.
import { AREAS, MODULES, RESOURCES } from './schema.ts'

export type Choice = 'hidden' | 'see' | 'edit'
export type Grants = Record<string, number>
export type PageRow = { key: string; label: string; keys: string[] }

/** Pages where every record belongs to somebody, so they can be opened for a person's own work or for everyone's. */
export const PERSONAL = ['setterhub', 'daylog', 'pipeline', 'meetings', 'followups', 'calls', 'appointments', 'scoreboard', 'setterreports', 'setterdays', 'coaching', 'proposals', 'commissions', 'clients', 'assistants', 'worklog', 'schedule', 'quality', 'reports', 'checkins', 'staff_payments', 'outbox', 'handbook']
/** Written by a manager about somebody: with their own only, a person reads these and never changes them. */
const READ_OWN = ['commissions', 'assistants', 'quality', 'checkins', 'staff_payments']
/** Private or about money. They are only ever opened one by one. */
export const PRIVATE = ['inbox', 'closing', 'staff', 'staff_payments', 'payarchive', 'client_payments', 'expenses', 'ops_stats', 'commissions', 'checkins', 'misconduct', 'approved_vas', 'shortlists', 'documents', 'connections', 'settings', 'team']
/** Nothing on these pages can be changed, so there is no "can edit". */
const LOOK: Record<string, number> = { stats: 1, map: 2, scoreboard: 2, setterreports: 2, setterdays: 2, winning: 2 }
/** Tools that are used rather than edited: hidden, or theirs to use. */
const TOOL: Record<string, number> = { chat: 3, brain: 1, dialer: 3 }

const label = (k: string) => (MODULES as Record<string, string>)[k] ?? k
export const pageRow = (key: string): PageRow => ({ key, label: label(key), keys: [key] })
export const PAGE_GROUPS: [string, PageRow[]][] = AREAS.map(([title, keys]) => [title, keys.map(pageRow)])

const at = (g: Grants, k: string) => g[k] ?? 0
export const choicesOf = (r: PageRow, now?: Choice): [Choice, string][] => {
  // Tasks have three choices of their own, and "can see" is always only what was given to them.
  if (r.key === 'tasks') return [['hidden', 'Hidden'], ['see', 'Only their own'], ['edit', 'See and edit everyone’s']]
  const all: [Choice, string][] = [['hidden', 'Hidden'], ['see', 'Can see'], ['edit', r.key === 'calendar' ? 'Can see and post' : r.key in TOOL ? 'Can use' : 'Can edit']]
  // Everybody on the team can see what they were paid, so this page is never hidden from them.
  if (r.key === 'staff_payments' && now !== undefined && now !== 'hidden') all.shift()
  return all.filter(([c]) => c === now || !(c === 'edit' && r.key in LOOK) && !(c === 'see' && r.key in TOOL))
}
export function choiceOf(r: PageRow, g: Grants): Choice {
  const n = Math.max(...r.keys.map((k) => at(g, k))), k = r.key
  if (!n) return 'hidden'
  if (k === 'tasks') return n > 1 ? 'edit' : 'see'
  if (k in LOOK) return 'see'
  if (k === 'chat' || k === 'brain') return 'edit'
  if (k === 'guide' && n < 3) return 'see'
  if (n >= 3) return 'edit'
  return n === 1 && r.keys.length === 1 && k !== 'teamclock' && k !== 'staff' && !READ_OWN.includes(k) && g['view:' + k] !== 1 ? 'edit' : 'see'
}
/** Whose records are open: null where the question does not come up. */
export const everyone = (r: PageRow, g: Grants): boolean | null => (!PERSONAL.includes(r.key) || !at(g, r.key) ? null : at(g, r.key) >= 2)
export const canSwitch = (r: PageRow, g: Grants) => everyone(r, g) !== null && !(READ_OWN.includes(r.key) && choiceOf(r, g) === 'edit')

/** The levels for a choice. `was` is what is saved now: going back to it gives back exactly that. */
export function setChoice(r: PageRow, c: Choice, g: Grants, was: Grants, all = false): Grants {
  const next = { ...g }
  if (c === choiceOf(r, was) && (c === 'hidden' || !PERSONAL.includes(r.key) || everyone(r, was) === all || !canSwitch(r, was))) {
    for (const k of r.keys) for (const x of [k, 'view:' + k]) next[x] = at(was, x)
    return next
  }
  if (r.key === 'tasks') return { ...next, tasks: c === 'edit' ? 4 : c === 'see' ? 1 : 0, 'view:tasks': 0 }
  for (const k of r.keys) {
    const own = PERSONAL.includes(r.key) && !all, reads = READ_OWN.includes(r.key)
    let level = 0, view = 0
    if (c === 'see') {
      if (k in LOOK) level = own ? 1 : LOOK[k]!
      else if (k === 'teamclock' || k === 'staff' || k === 'guide') level = 1
      else { level = own ? 1 : 2; view = own ? 1 : 0 }
    }
    if (c === 'edit') level = k in TOOL ? TOOL[k]! : own && !reads ? 1 : 3
    next[k] = level
    next['view:' + k] = view
  }
  return next
}
/** The same choice, for their own records or for everyone's. */
export const setScope = (r: PageRow, all: boolean, g: Grants, was: Grants): Grants => (canSwitch(r, g) ? setChoice(r, choiceOf(r, g), g, was, all) : g)

/** What a choice really opens, in a few words, where the choice alone would not say it. */
export function meaning(r: PageRow, g: Grants): string {
  const c = choiceOf(r, g), all = everyone(r, g)
  if (r.key === 'calendar') return c === 'edit' ? 'Adds meetings and chooses who sees each one' : c === 'see' ? 'What is posted for everyone or for them, days off, holidays and birthdays' : ''
  if (r.key === 'documents') return c === 'edit' ? 'Attaches, changes and removes documents' : c === 'see' ? 'Reads and downloads documents' : ''
  if (r.key === 'tasks') return c === 'edit' ? 'Gives tasks to people, and sees and changes everybody’s' : c === 'see' ? 'Sees the tasks given to them, says they have seen them and marks them completed' : ''
  if (r.key === 'teamclock') return c === 'edit' ? 'Clocks in, and can correct everyone’s times' : c === 'see' ? 'Clocks in and sees who is working' : ''
  if (r.key === 'staff') return c === 'edit' ? 'Private details of the whole team' : c === 'see' ? 'Names, photos and job titles only' : ''
  if (r.key === 'scoreboard') return all === null ? '' : all ? 'Every number of every setter' : 'The rankings, and the details of their own numbers only'
  return all === null ? '' : all ? 'Everyone’s' : 'Only their own'
}
// ---------- choices inside a page ----------
/** One thing inside a page that can be opened or closed on its own. It is saved as part:<key>: 1 hidden, 2 the smaller choice, 3 the full one.
 *  Nothing saved means it goes along with `follows`, the page the information comes from, so nobody's access changes until somebody chooses.
 *  layer: a kind of pin on the map. field: private details, seen or edited. show: only ever hides something. */
export type Part = { key: string; label: string; follows: string; way: 'layer' | 'field' | 'show'; own?: boolean; help?: string }
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1)
export const PARTS: Record<string, { title: string; parts: Part[] }> = {
  map: { title: 'What they see on the map', parts: [
    { key: 'map.clients', label: 'Clients', follows: 'clients', way: 'layer', own: true }, { key: 'map.proposals', label: 'Proposals', follows: 'proposals', way: 'layer', own: true },
    { key: 'map.staff', label: 'Staff', follows: 'staff', way: 'layer', own: true, help: 'Exact homes show only to executives and admins. Everybody else sees the area.' }, { key: 'map.applicants', label: 'Applicants', follows: 'candidates', way: 'layer' },
    { key: 'map.leads', label: 'Leads', follows: 'leads', way: 'layer' }, { key: 'map.data', label: 'Data sheets', follows: 'sheets', way: 'layer' } ] },
  stats: { title: 'Which statistics they see', parts: [...RESOURCES.map((r) => ({ key: 'stats.' + r.key, label: cap(r.many), follows: r.module as string, way: 'show' as const })), { key: 'stats.sheets', label: 'Data sheets', follows: 'sheets', way: 'show' as const }, { key: 'stats.calls', label: 'Calls', follows: 'calls', way: 'show' as const }] },
  ops_stats: { title: 'What they see in Business numbers', parts: [{ key: 'business.projections', label: 'Projections', follows: 'ops_stats', way: 'show', help: 'They also need Client payments and the Payment tracker, because projections show both.' }] },
  staff: { title: 'Private details on this page', parts: [{ key: 'staff.pay', label: 'Salary and bank details', follows: 'staff_payments', way: 'field', help: 'An executive’s salary shows only to executives and admins.' }, { key: 'staff.papers', label: 'Signed agreements', follows: 'staff', way: 'show' }] },
  clients: { title: 'Private details on this page', parts: [{ key: 'clients.fee', label: 'What each client pays', follows: 'client_payments', way: 'field' }] },
  calls: { title: 'What they get with each call', parts: [{ key: 'calls.recordings', label: 'Recordings and what was said', follows: 'calls', way: 'show' }] },
}
const PART = new Map(Object.values(PARTS).flatMap((x) => x.parts.map((p) => [p.key, p] as [string, Part])))
export const PART_KEYS = new Set(PART.keys())
/** What a part gets from the page it follows: 1 nothing, 2 the smaller choice, 3 everything. */
function given(p: Part, g: Grants, admin = false): number {
  const n = at(g, p.follows)
  if (p.way === 'show') return 3
  if (p.way === 'field') return n >= 3 ? 3 : n === 2 ? 2 : 1
  if (p.key === 'map.staff') return n >= 3 || (admin && n >= 2) ? 3 : n ? 2 : 1
  if (p.key === 'map.leads' || p.key === 'map.data') return n >= 2 ? 3 : 1
  return n >= 2 ? 3 : n ? 2 : 1
}
export const partSaved = (g: Grants, key: string) => at(g, 'part:' + key) > 0
export const partAt = (g: Grants, key: string, admin = false): number => at(g, 'part:' + key) || given(PART.get(key)!, g, admin)
export const partChoices = (p: Part, now: number): [string, string][] => {
  if (p.way === 'field') return [['1', 'Hidden'], ['2', 'Can see'], ['3', 'Can edit']]
  if (p.way === 'show') return [['1', 'Hidden'], ['3', 'Can see']]
  return [['1', 'Hidden'], ...(p.own || now === 2 ? [['2', 'Only their own'] as [string, string]] : []), ['3', p.own ? 'Everyone’s' : 'Can see']]
}
/** Choosing what the page already gives removes the separate setting, so the two stay together from then on. */
export const setPart = (p: Part, v: number, g: Grants, admin = false): Grants => ({ ...g, ['part:' + p.key]: v === given(p, g, admin) ? 0 : v })
/** The parts worth showing for somebody. A part that can only hide something is left out when they cannot open the page it comes from. */
export function partsOf(r: PageRow, g: Grants): Part[] {
  const c = choiceOf(r, g)
  if (c === 'hidden' || (r.key === 'staff' && c !== 'edit')) return []
  return (PARTS[r.key]?.parts ?? []).filter((p) => p.way !== 'show' || partSaved(g, p.key) || at(g, p.follows) >= (p.follows === 'sheets' || p.follows === 'leads' ? 2 : 1))
}

/** Lists where somebody who edits everything can also be allowed to delete other people's records and download the list. */
const FULL = new Set<string>([...RESOURCES.map((r) => r.module as string), 'calls', 'sheets'])
export const hasFull = (r: PageRow, g: Grants) => r.key !== 'tasks' && FULL.has(r.key) && at(g, r.key) >= 3
export const isFull = (r: PageRow, g: Grants) => at(g, r.key) >= 4
export const setFull = (r: PageRow, on: boolean, g: Grants): Grants => ({ ...g, [r.key]: on ? 4 : 3 })
/** Switch every open page of personal work between their own and everyone's. Private pages stay as they are. */
export const scopeAll = (all: boolean, g: Grants, was: Grants, groups = PAGE_GROUPS): Grants => groups.flatMap((x) => x[1]).filter((r) => !PRIVATE.includes(r.key)).reduce((x, r) => setScope(r, all, x, was), g)

/** Whether most of what somebody opens is everyone's work rather than their own. */
export const mostly = (g: Grants) => { const L = PAGE_GROUPS.flatMap((x) => x[1]).filter((r) => !PRIVATE.includes(r.key)).map((r) => everyone(r, g)); return L.filter((x) => x === true).length > L.filter((x) => x === false).length }
/** One choice for a whole group. Private pages are only ever hidden this way, never opened. */
export const setGroup = (rows: PageRow[], c: Choice, g: Grants, was: Grants, all: boolean): Grants => rows.reduce((x, r) => {
  if (c !== 'hidden' && PRIVATE.includes(r.key)) return x
  const can = choicesOf(r).map((y) => y[0]), to = can.includes(c) ? c : c === 'edit' ? 'see' : null
  return to ? setChoice(r, to, x, was, all) : x
}, g)

export function tally(g: Grants, groups = PAGE_GROUPS) {
  const rows = groups.flatMap((x) => x[1]), n = (c: Choice) => rows.filter((r) => choiceOf(r, g) === c).length
  return { hidden: n('hidden'), see: n('see'), edit: n('edit'), total: rows.length }
}
/** Only what differs, ready to save. */
export const changed = (was: Grants, g: Grants): Grants => Object.fromEntries([...new Set([...Object.keys(was), ...Object.keys(g)])].filter((k) => at(was, k) !== at(g, k)).map((k) => [k, at(g, k)]))
