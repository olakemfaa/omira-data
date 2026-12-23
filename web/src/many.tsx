// Choosing any number of things from a list. Nothing ticked means all of them.
import { useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { num } from './lib.ts'
import { Check, Pop, SearchBox } from './ui.tsx'

export type Opt = { k: string; t?: string; n?: number }
const word = (o: Opt | undefined, k: string) => o?.t ?? o?.k ?? k
/** "Daycare and Gym", or "5 industries". */
export const said = (value: string[], options: Opt[], any: string, more: string) => (!value.length ? any : value.length < 3 ? value.map((k) => word(options.find((o) => o.k === k), k)).join(' and ') : `${value.length} ${more}`)

function Ticks({ any, options, value, onChange, find }: { any: string; options: Opt[]; value: string[]; onChange: (v: string[]) => void; find: string }) {
  const [q, setQ] = useState(''), all = [...options, ...value.filter((k) => !options.some((o) => o.k === k)).map((k) => ({ k }) as Opt)], L = all.filter((o) => word(o, o.k).toLowerCase().includes(q.trim().toLowerCase()))
  return <>{all.length > 8 && <SearchBox label={find} value={q} onChange={setQ} />}<div className="many-list">{!q && <Check label={<b>{any}</b>} value={!value.length} onChange={() => onChange([])} />}{L.slice(0, 400).map((o) => <Check key={o.k} label={<span className="many-row"><span>{word(o, o.k)}</span>{o.n !== undefined && <em>{num(o.n)}</em>}</span>} value={value.includes(o.k)} onChange={(y) => onChange(y ? [...value, o.k] : value.filter((k) => k !== o.k))} />)}{!L.length && <p className="soft">Nothing matches.</p>}</div></>
}
const Shell = ({ label, text, inline, children, open, onOpen }: { label: string; text: string; inline?: boolean; children: ReactNode; open?: boolean; onOpen?: () => void }) => inline
  ? <div className="many"><span className="many-name">{label}</span><button type="button" className="in many-btn" aria-label={`${label}: ${text}`} aria-expanded={!!open} onClick={onOpen}><span>{text}</span><ChevronDown size={18} aria-hidden /></button>{open && <div className="many-in">{children}</div>}</div>
  : <Pop label={label} button={(o) => <button type="button" className="in many-btn" aria-label={`${label}: ${text}`} {...o}><span>{text}</span><ChevronDown size={18} aria-hidden /></button>}>{() => <div className="many-pop">{children}</div>}</Pop>
type Frame = { inline?: boolean; open?: boolean; onOpen?: () => void }

export function Many({ label, any, more, find, options, value, onChange, ...f }: { label: string; any: string; more: string; find: string; options: Opt[]; value: string[]; onChange: (v: string[]) => void } & Frame) {
  return <Shell label={label} text={said(value, options, any, more)} {...f}><Ticks any={any} find={find} options={options} value={value} onChange={onChange} /></Shell>
}

// ---------- positions ----------
export type Jobs = 'office' | 'all' | string[]
export type Kind = { k: string; office: boolean }
const EVERY = 'All positions', OFFICE = 'Office jobs'
export function jobsSaid(v: Jobs, kinds: Kind[]): string { if (v === 'all') return EVERY; if (v === 'office') return OFFICE; const o = kinds.filter((x) => x.office).map((x) => x.k), extra = v.filter((k) => !o.includes(k)); return o.every((k) => v.includes(k)) ? `${OFFICE} and ${extra.length} more` : v.length < 3 ? v.join(' and ') : `${v.length} kinds of job` }
export function Positions({ kinds, value, onChange, count, ...f }: { kinds: Kind[]; value: Jobs; onChange: (v: Jobs) => void; count?: Map<string, number> } & Frame) {
  const office = kinds.filter((x) => x.office).map((x) => x.k), on = value === 'all' ? [] : value === 'office' ? office : value, whole = value !== 'all' && office.every((k) => on.includes(k))
  const put = (L: string[]) => onChange(!L.length || L.length === kinds.length ? 'all' : L.length === office.length && office.every((k) => L.includes(k)) ? 'office' : L), row = (x: Kind) => <Check key={x.k} label={<span className="many-row"><span>{x.k}</span>{count && <em>{num(count.get(x.k) ?? 0)}</em>}</span>} value={on.includes(x.k)} onChange={(y) => put(y ? [...on, x.k] : on.filter((k) => k !== x.k))} />
  return <Shell label="Positions" text={jobsSaid(value, kinds)} {...f}><div className="many-list"><Check label={<b>{EVERY}</b>} value={value === 'all'} onChange={(y) => onChange(y ? 'all' : 'office')} /><Check label={<b>{OFFICE}</b>} help="What a virtual assistant can do" value={whole} onChange={(y) => put(y ? [...new Set([...on, ...office])] : on.filter((k) => !office.includes(k)))} /><div className="many-under">{kinds.filter((x) => x.office).map(row)}</div><b className="many-head">Other positions</b>{kinds.filter((x) => !x.office).map(row)}</div></Shell>
}
