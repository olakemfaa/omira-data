// The categories of the company calendar: any name, any color, added and deleted by the main admins.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { MOST_LABELS, PALETTE } from '../../shared/calendar.ts'
import { api, stale, useAct } from './lib.ts'
import { Button, Dialog, Icon, Text } from './ui.tsx'
import type { Setup } from './calendar-form.tsx'

type Hsv = [number, number, number]
const edge = (n: number, most = 1) => Math.min(most, Math.max(0, n))
export function toHex([h, s, v]: Hsv) { const f = (n: number) => { const k = (n + h / 60) % 6; return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, '0') }; return `#${f(5)}${f(3)}${f(1)}` }
export function toHsv(hex: string): Hsv { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Hsv, v = Math.max(r, g, b), c = v - Math.min(r, g, b), h = !c ? 0 : v === r ? ((g - b) / c) % 6 : v === g ? (b - r) / c + 2 : (r - g) / c + 4; return [(h * 60 + 360) % 360, v ? c / v : 0, v] }

/** Any color at all: ready ones to tap, a square to drag in, a rainbow bar, and its code. */
export function ColorPick({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const [at, setAt] = useState<Hsv>(() => toHsv(value)), [code, setCode] = useState(value), sent = useRef(value.toLowerCase())
  useEffect(() => { if (value.toLowerCase() !== sent.current) { sent.current = value.toLowerCase(); setAt(toHsv(value)); setCode(value) } }, [value])
  const put = (n: Hsv) => { const c = toHex(n); setAt(n); setCode(c); sent.current = c; onChange(c) }, pick = (c: string) => { sent.current = c.toLowerCase(); setAt(toHsv(c)); setCode(c); onChange(c) }
  const drag = (f: (x: number, y: number) => void) => { const go = (e: PointerEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); f(edge((e.clientX - r.left) / r.width), edge((e.clientY - r.top) / r.height)) }; return { onPointerDown: (e: PointerEvent<HTMLDivElement>) => { e.currentTarget.setPointerCapture(e.pointerId); go(e) }, onPointerMove: (e: PointerEvent<HTMLDivElement>) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) go(e) } } }
  const keys = (f: (x: number, y: number) => Hsv) => (e: KeyboardEvent) => { const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[e.key]; if (d) { e.preventDefault(); put(f(...d)) } }
  const [h, s, v] = at
  return <div className="cal-pick">
    <div className="cal-palette" role="group" aria-label="Ready colors">{PALETTE.map((c) => <button key={c} type="button" style={{ background: c }} aria-label={`Color ${c}`} aria-pressed={value.toLowerCase() === c} onClick={() => pick(c)} />)}</div>
    <div className="cal-square" role="slider" tabIndex={0} aria-label="How strong and how bright" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(s * 100)} aria-valuetext={`${Math.round(s * 100)}% strong, ${Math.round(v * 100)}% bright`} style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${h} 100% 50%))` }} {...drag((x, y) => put([h, x, 1 - y]))} onKeyDown={keys((x, y) => [h, edge(s + x * 0.04), edge(v + y * 0.04)])}><i style={{ left: `${s * 100}%`, top: `${(1 - v) * 100}%`, background: toHex(at) }} /></div>
    <div className="cal-hue" role="slider" tabIndex={0} aria-label="Color" aria-valuemin={0} aria-valuemax={359} aria-valuenow={Math.round(h)} {...drag((x) => put([x * 359.9, s < 0.05 ? 0.7 : s, v < 0.1 ? 0.8 : v]))} onKeyDown={keys((x, y) => [(h + (x + y) * 5 + 360) % 360, s, v])}><i style={{ left: `${(h / 360) * 100}%`, background: `hsl(${h} 100% 50%)` }} /></div>
    <label className="cal-code"><span>Color code</span><input className="in small" value={code} maxLength={7} spellCheck={false} autoCapitalize="none" onChange={(e) => { const t = e.target.value.trim(), c = (t.startsWith('#') ? t : '#' + t).toLowerCase(); setCode(e.target.value); if (/^#[0-9a-f]{6}$/.test(c)) { sent.current = c; setAt(toHsv(c)); onChange(c) } }} onBlur={() => setCode(value)} /></label>
  </div>
}

type Row = { id?: string; name: string; color: string; k: string }
const unused = (L: { color: string }[]) => PALETTE.find((c) => !L.some((x) => x.color.toLowerCase() === c)) ?? PALETTE[0]!
const saveAll = async (L: { id?: string; name: string; color: string }[]) => { const s = await api<Setup>('PATCH', '/api/company-calendar/setup', { labels: L.map(({ id, name, color }) => ({ id, name: name.trim(), color })) }); stale('/api/company-calendar'); return s }

/** All of them in one list. Nothing changes until Save. */
export function Categories({ setup, onClose }: { setup: Setup; onClose: () => void }) {
  const n = useRef(0), [L, setL] = useState<Row[]>(() => setup.labels.map((l) => ({ ...l, k: l.id }))), [gone, setGone] = useState<string[]>([]), [open, setOpen] = useState(''), [busy, act] = useAct()
  const put = (k: string, o: Partial<Row>) => setL((x) => x.map((r) => (r.k === k ? { ...r, ...o } : r))), names = L.map((x) => x.name.trim().toLowerCase())
  const wrong = names.includes('') ? 'Give every category a name.' : new Set(names).size !== names.length ? 'Two categories have the same name.' : ''
  const add = () => { const k = 'new' + ++n.current; setL([...L, { k, name: '', color: unused(L) }]); setOpen(k); setTimeout(() => document.getElementById('cat-' + k)?.focus(), 40) }
  return <Dialog title="Categories" text="Tap a color to change it. Events change with their category." onClose={onClose} foot={<><span className="grow soft" aria-live="polite">{wrong}</span><Button onClick={onClose}>Cancel</Button><Button kind="main" busy={busy} disabled={!!wrong} onClick={() => act(async () => { await saveAll(L); onClose() }, 'Categories saved')}>Save</Button></>}>
    <div className="stack tight">
      {L.map((x) => <div key={x.k} className="cal-color">
        <button type="button" className="cal-swatch" style={{ background: x.color }} aria-label={`Change the color of ${x.name || 'this category'}`} aria-expanded={open === x.k} onClick={() => setOpen(open === x.k ? '' : x.k)} />
        <input id={'cat-' + x.k} className="in" aria-label="Category name" value={x.name} maxLength={40} placeholder="Training" onChange={(e) => put(x.k, { name: e.target.value })} />
        <Icon icon={Trash2} label={`Delete ${x.name || 'this category'}`} onClick={() => { setL(L.filter((r) => r.k !== x.k)); if (x.id) setGone([...gone, x.name]) }} />
        {open === x.k && <ColorPick value={x.color} onChange={(color) => put(x.k, { color })} />}
      </div>)}
      {!L.length && <p className="soft">No categories. Events can still be added without one.</p>}
      {L.length < MOST_LABELS && <div><Button icon={Plus} onClick={add}>Add a category</Button></div>}
      {gone.length > 0 && <p className="cal-sum" aria-live="polite">{gone.join(', ')} {gone.length === 1 ? 'is' : 'are'} deleted when you press Save. The events stay on the calendar without a category.</p>}
    </div>
  </Dialog>
}

/** A new one, made while adding an event. */
export function NewCategory({ setup, onClose, onAdded }: { setup: Setup; onClose: () => void; onAdded: (s: Setup, id: string) => void }) {
  const [name, setName] = useState(''), [color, setColor] = useState(() => unused(setup.labels)), [busy, act] = useAct(), twice = setup.labels.some((l) => l.name.toLowerCase() === name.trim().toLowerCase())
  return <section className="cal-add stack tight">
    <Text label="New category" value={name} autoFocus maxLength={40} placeholder="Training" wrong={twice ? 'There is already a category with this name.' : undefined} onChange={setName} />
    <ColorPick value={color} onChange={setColor} />
    <div className="row"><Button onClick={onClose}>Cancel</Button><Button kind="main" busy={busy} disabled={!name.trim() || twice} onClick={() => act(async () => { const s = await saveAll([...setup.labels, { name, color }]); onAdded(s, s.labels.at(-1)!.id) }, 'Category added')}>Add category</Button></div>
  </section>
}
