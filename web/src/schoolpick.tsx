// The question about somebody's school: a list to choose from that gets shorter as they type. A school that is not in it is simply typed.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown, GraduationCap } from 'lucide-react'
import type { School } from '../../shared/schools.ts'

type Lib = typeof import('../../shared/schools.ts')
export function SchoolPick({ id, value, onChange, wrong }: { id: string; value: any; onChange: (v: string) => void; wrong?: string }) {
  const [lib, setLib] = useState<Lib | null>(null), [open, setOpen] = useState(false), [at, setAt] = useState(-1), [typed, setTyped] = useState(false), box = useRef<HTMLDivElement>(null), pop = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), v = String(value ?? '')
  useEffect(() => { let on = true; void import('../../shared/schools.ts').then((x) => { if (on) setLib(x) }, () => undefined); return () => { on = false } }, [])
  // Opened with a school already chosen, the whole list shows. It gets shorter once they type.
  const rows: School[] = lib ? lib.findSchools(typed ? v : '') : [], own = v.trim(), known = rows.some((s) => s.name === own), last = rows.length + (typed && own && !known ? 1 : 0)
  const shut = () => { setOpen(false); setAt(-1); setTyped(false) }, choose = (n: string) => { onChange(n); shut() }, leave = () => { if (lib && own) { const n = lib.schoolOf(own); if (n !== v) onChange(n) } shut() }
  useEffect(() => { if (!open) return; const f = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) leave() }; document.addEventListener('pointerdown', f); return () => document.removeEventListener('pointerdown', f) })
  useEffect(() => { pop.current?.querySelector('[data-at]')?.scrollIntoView({ block: 'nearest' }) }, [at])
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!open) return setOpen(true); if (last) setAt((at + (e.key === 'ArrowDown' ? 1 : at < 0 ? 0 : -1) + last) % last) }
    else if (e.key === 'Enter' && open) { /* With nothing marked, what they typed is the answer and the form goes on. */ if (at < 0) return leave(); e.preventDefault(); e.stopPropagation(); choose(rows[at]?.name ?? own) }
    else if (e.key === 'Escape' && open) { e.stopPropagation(); shut() } else if (e.key === 'Tab' && open) leave()
  }
  const row = (n: number, name: string, small: string) => <button key={name + n} id={`${id}-o${n}`} type="button" role="option" tabIndex={-1} aria-selected={name === own} data-at={at === n || undefined} onClick={() => choose(name)}><span>{name}{small && <small>{small}</small>}</span>{name === own && !typed && <Check size={19} aria-hidden />}</button>
  return <div ref={box} className="sch"><GraduationCap size={22} className="sch-cap" aria-hidden /><input ref={input} id={id} className="in" role="combobox" autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={200} aria-expanded={open} aria-controls={id + '-pop'} aria-autocomplete="list" aria-activedescendant={at >= 0 ? `${id}-o${at}` : undefined} aria-invalid={!!wrong} aria-describedby={wrong ? id + '-w' : undefined} placeholder="Start typing" value={v} onClick={() => setOpen(true)} onChange={(e) => { onChange(e.target.value); setTyped(true); setAt(-1); setOpen(true) }} onKeyDown={key} />
    <button type="button" className="sch-drop" tabIndex={-1} aria-label={open ? 'Close the list' : 'Show all schools'} onClick={() => { if (open) leave(); else { setOpen(true); input.current?.focus() } }}><ChevronDown size={22} aria-hidden /></button>
    {open && lib && <div ref={pop} id={id + '-pop'} className="sch-pop" role="listbox" aria-label="Schools">{typed && own && !rows.length && <p>Your school is not in the list. That is fine, we will use what you typed.</p>}{rows.map((s, n) => row(n, s.name, s.short))}{typed && own && !known && <button key="own" id={`${id}-o${rows.length}`} type="button" role="option" tabIndex={-1} aria-selected={false} className="sch-own" data-at={at === rows.length || undefined} onClick={() => choose(own)}><span>Use "{own}"</span></button>}</div>}</div>
}
