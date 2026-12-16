// Changes an admin makes to the app without touching its code: new fields, new choices, new names, hidden fields and the brand color.
// They are kept as a list, so any one of them can be undone. The server and the screens apply the same list.
import { RESOURCES, byKey, type Field, type FieldType, type Resource } from './schema.ts'

export const NEW_TYPES: Partial<Record<FieldType, string>> = { text: 'Short text', long: 'Long text', select: 'Choose one', multi: 'Choose several', bool: 'Yes or no', date: 'Date', int: 'Whole number', num: 'Number', usd: 'Dollars', percent: 'Percent', rating: 'Stars', phone: 'Phone', email: 'Email', url: 'Link' }
export type Change =
  | { do: 'add_field'; section: string; key: string; label: string; type: FieldType; options?: string[]; list?: boolean }
  | { do: 'rename_field'; section: string; field: string; label: string } | { do: 'add_option'; section: string; field: string; option: string }
  | { do: 'menu_order'; move: string; next_to: string; after?: boolean }
  | { do: 'hide_field' | 'show_field'; section: string; field: string } | { do: 'rename_section'; section: string; one: string; many: string } | { do: 'color'; value: string }
const FRESH: Resource[] = structuredClone(RESOURCES)
/** The sections of the menu that can change places. */
export const MENU: Record<string, string> = { sales: 'Sales', data: 'Data', ops: 'Operations', team: 'Team', money: 'Money', admin: 'Admin' }
export const look = { color: '', menu: Object.keys(MENU) }
/** Starts from the original app every time, then applies the changes in order. */
export function applyChanges(list: Change[]) {
  look.color = ''; look.menu = Object.keys(MENU); FRESH.forEach((r, i) => { const t = RESOURCES[i]!; t.one = r.one; t.many = r.many; t.fields = structuredClone(r.fields) })
  for (const c of list) {
    if (c.do === 'color') { look.color = c.value; continue }
    if (c.do === 'menu_order') { if (c.move === c.next_to || !look.menu.includes(c.move) || !look.menu.includes(c.next_to)) continue; const L = look.menu.filter((k) => k !== c.move); L.splice(L.indexOf(c.next_to) + (c.after ? 1 : 0), 0, c.move); look.menu = L; continue }
    const r = byKey[c.section]; if (!r) continue
    if (c.do === 'rename_section') { r.one = c.one; r.many = c.many; continue }
    if (c.do === 'add_field') { if (!r.fields.some((f) => f.k === c.key)) r.fields.push({ k: c.key, label: c.label, t: c.type, ...(c.options?.length ? { opts: c.options } : {}), ...(c.list ? { list: true } : {}), ...(c.type === 'long' ? { wide: true } : {}) } as Field); continue }
    const f = r.fields.find((x) => x.k === c.field); if (!f) continue
    if (c.do === 'rename_field') f.label = c.label
    if (c.do === 'add_option' && f.opts && !f.opts.includes(c.option)) f.opts = [...f.opts, c.option]
    if (c.do === 'hide_field') f.hide = true
    if (c.do === 'show_field') f.hide = false
  }
}
const name = (k: string) => { const r = byKey[k]; return r ? r.many[0]!.toUpperCase() + r.many.slice(1) : k }, label = (s: string, f: string) => byKey[s]?.fields.find((x) => x.k === f)?.label ?? f
export const changeText = (c: Change): string =>
  c.do === 'color' ? `Use ${c.value} as the main color`
  : c.do === 'menu_order' ? `Put ${MENU[c.move]} ${c.after ? 'after' : 'before'} ${MENU[c.next_to]} in the menu`
  : c.do === 'add_field' ? `Add the field "${c.label}" (${NEW_TYPES[c.type]}) to ${name(c.section)}`
  : c.do === 'rename_field' ? `Rename "${label(c.section, c.field)}" to "${c.label}" in ${name(c.section)}`
  : c.do === 'add_option' ? `Add the choice "${c.option}" to ${label(c.section, c.field)} in ${name(c.section)}`
  : c.do === 'rename_section' ? `Rename ${name(c.section)} to ${c.many}`
  : `${c.do === 'hide_field' ? 'Hide' : 'Show'} "${label(c.section, c.field)}" in ${name(c.section)}`
