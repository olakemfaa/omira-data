// The world clock on the dashboard: Nigeria and US Eastern for everybody, beside them the countries a person adds, in the order and the look that person likes.
import { useMemo, useState, type CSSProperties } from 'react'
import { ArrowDown, ArrowUp, Check as Tick, GripVertical, Lock, Plus, SlidersHorizontal, X } from 'lucide-react'
import { COMMON, FACES, FIXED, LONGEST_NAME, MOST_OWN, PLAIN_LOOK, TONES, apart, clockAt, clockLook, clockPlaces, daytime, findPlaces, shortZone, type FaceName, type Look, type Place, type Tone } from '../../shared/places.ts'
import { dayIn, timeIn } from '../../shared/zones.ts'
import { api, refresh, useAct, useUser, zone } from './lib.ts'
import { Button, Dialog, Icon, SearchBox, Seg, Switch } from './ui.tsx'
import { useNow } from './zones.tsx'
import './worldclock.css'

const round = (n: number, each: (deg: number) => React.ReactNode) => Array.from({ length: n }, (_, i) => each((i * 360) / n)), at2 = (n: number) => String(n).padStart(2, '0')
/** Designs that bring their own colours or have no dial. */
const OWN_COLOURS: FaceName[] = ['sky', 'digital'], timeText = (t: number, tz: string, h24: boolean) => { if (!h24) return timeIn(t, tz); const { h, m } = clockAt(t, tz); return `${at2(h)}:${at2(m)}` }
const toneOf = (look: Look, p: Place): Tone => look.each[p.id]?.tone ?? look.tone

/** The hand for the seconds. It starts at the right second every minute, so it never drifts. */
function Seconds({ at }: { at: number }) { const delay = useMemo(() => -(Date.now() % 60_000) / 1000, [at]); return <path key={at} className="sec" d="M24 28.5V8" style={{ animationDelay: `${delay}s` } as CSSProperties} /> }

/** A small clock face with the real time. */
function Face({ at, tz, face, tone, sec }: { at: number; tz: string; face: FaceName; tone: Tone; sec?: boolean }) {
  const { h, m } = clockAt(at, tz), day = daytime(h), cls = `wc-face ${day ? 'day' : 'night'} f-${face} t-${OWN_COLOURS.includes(face) ? 'auto' : tone}`
  if (face === 'sky') { const hour = h + m / 60, way = ((day ? hour - 6 : (hour + 6) % 24) / 12) * Math.PI, x = 24 - Math.cos(way) * 14, y = 31 - Math.sin(way) * 18, low = day && (hour < 8 || hour >= 16.5); return <svg className={`${cls} ${low ? 'low' : ''}`} viewBox="0 0 48 48" aria-hidden><circle className="dial" cx="24" cy="24" r="22.5" />{!day && <g className="stars"><circle cx="13" cy="15" r=".9" /><circle cx="34" cy="12" r=".7" /><circle cx="24" cy="21" r=".6" /><circle cx="37" cy="23" r=".8" /></g>}<circle className="sun" cx={x} cy={y} r="5.2" />{!day && <circle className="bite" cx={x + 2.6} cy={y - 1.6} r="4.4" />}<path className="land" d="M2.9 32a22.5 22.5 0 0 0 42.2 0Q34 27.5 24 31T2.9 32Z" /></svg> }
  const words = face === 'numbers' ? ['12', '3', '6', '9'] : face === 'roman' ? ['XII', 'III', 'VI', 'IX'] : null, gone = ((h * 60 + m) / 1440) * 100
  return <svg className={cls} viewBox="0 0 48 48" aria-hidden>{face === 'square' ? <rect className="dial" x="2.5" y="2.5" width="43" height="43" rx="12" /> : <circle className="dial" cx="24" cy="24" r={face === 'ring' ? 17.5 : 22.5} />}
    {face === 'ring' && <><circle className="track" cx="24" cy="24" r="21.5" /><circle className="gone" cx="24" cy="24" r="21.5" pathLength="100" strokeDasharray={`${gone} 100`} transform="rotate(-90 24 24)" /></>}
    {(face === 'classic' || face === 'square') && round(4, (r) => <path key={r} className="tick" d="M24 5.5v3" transform={`rotate(${r} 24 24)`} />)}
    {face === 'dots' && round(12, (r) => <circle key={r} className="mark" cx="24" cy="6.3" r={r % 90 ? 0.9 : 1.7} transform={`rotate(${r} 24 24)`} />)}
    {words && words.map((w, i) => <text key={w} x={[24, 39.4, 24, 8.6][i]} y={[8.8, 24.2, 39.6, 24.2][i]}>{w}</text>)}
    <g className={face === 'ring' ? 'small-hands' : ''}><path className="hour" d={face === 'numbers' || face === 'roman' ? 'M24 25V16' : 'M24 25V14.5'} transform={`rotate(${(h % 12) * 30 + m / 2} 24 24)`} /><path className="min" d={face === 'numbers' || face === 'roman' ? 'M24 25V11.5' : 'M24 25V9.5'} transform={`rotate(${m * 6} 24 24)`} />{sec && <Seconds at={at} />}</g><circle className="pin" cx="24" cy="24" r="2.2" /></svg>
}
const where = (p: Place) => (p.many ? `${p.country}, ${p.city}` : p.country)

/** One clock with its name, time and the small line under it. */
function One({ p, t, look }: { p: Place; t: number; look: Look }) {
  const s = FIXED.includes(p) ? shortZone(t, p.tz) : '', name = look.each[p.id]?.name ?? p.label
  return <li title={`${where(p)}: ${timeText(t, p.tz, look.h24)}, ${dayIn(t, p.tz)}`}>{look.face !== 'digital' && <Face at={t} tz={p.tz} face={look.face} tone={toneOf(look, p)} sec={look.sec} />}<span><span className="wc-name">{s ? `${name}, ${s}` : name}</span><b>{timeText(t, p.tz, look.h24)}</b>{look.line !== 'none' && <small>{look.line === 'date' ? dayIn(t, p.tz) : apart(t, zone(), p.tz)}</small>}</span></li>
}

export function WorldClock() {
  const t = useNow(), prefs = useUser().prefs, L = clockPlaces(prefs?.clocks), look = clockLook(prefs?.clockLook), [edit, setEdit] = useState(false)
  return <><section className={`wclock ${look.cards ? 'cards' : ''} f-${look.face}`} aria-label="World clock"><ul>{L.map((p) => <One key={p.id} p={p} t={t} look={look} />)}</ul>
    {L.length === FIXED.length && <button type="button" className="wc-edit first" onClick={() => setEdit(true)}><Plus size={17} /><span>Add a country</span></button>}
    <button type="button" className="wc-edit" title="Change your clocks" aria-label="Change your clocks" onClick={() => setEdit(true)}><SlidersHorizontal size={17} /></button></section>
    {edit && <Change start={L} from={look} onClose={() => setEdit(false)} />}</>
}

function Change({ start, from, onClose }: { start: Place[]; from: Look; onClose: () => void }) {
  const [tab, setTab] = useState<'clocks' | 'look'>('clocks'), [L, setL] = useState(start), [look, setLook] = useState(from), [busy, act] = useAct()
  const save = () => act(async () => { const each = Object.fromEntries(Object.entries(look.each).filter(([id]) => L.some((p) => p.id === id))); await api('PATCH', '/api/me', { prefs: { clocks: L.map((p) => p.id), clockLook: clockLook({ ...look, each }) } }); await refresh(); onClose() }, 'Your world clock is saved')
  return <Dialog title="World clock" text="Only you see your changes." onClose={onClose} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="main" busy={busy} onClick={save}>Save</Button></>}>
    <div className="wc-pick"><Seg label="What to change" value={tab} onChange={setTab} options={[['clocks', 'Clocks and order'], ['look', 'Design']]} />{tab === 'clocks' ? <Order L={L} setL={setL} look={look} /> : <Design L={L} look={look} set={(x) => setLook({ ...look, ...x })} />}</div>
  </Dialog>
}

/** Which clocks, and in which order. */
function Order({ L, setL, look }: { L: Place[]; setL: (L: Place[]) => void; look: Look }) {
  const t = useNow(), mine = zone(), [q, setQ] = useState(''), [held, setHeld] = useState<Place | null>(null), full = L.length >= FIXED.length + MOST_OWN, face = look.face === 'digital' ? 'classic' : look.face
  const found = q.trim() ? findPlaces(q).slice(0, 40) : COMMON, has = (p: Place) => L.includes(p), put = (p: Place, to: number) => { const o = L.filter((x) => x !== p); o.splice(to, 0, p); setL(o) }
  const line = (p: Place, own = false) => <><Face at={t} tz={p.tz} face={face} tone={own ? toneOf(look, p) : look.tone} /><span className="grow">{(own && look.each[p.id]?.name) || p.country}<small>{[p.many && p.city, FIXED.includes(p) && shortZone(t, p.tz), apart(t, mine, p.tz)].filter(Boolean).join(', ').replace(', Your', ', your')}</small></span><b>{timeText(t, p.tz, look.h24)}</b></>
  return <><ul className="wc-rows" aria-label="On your dashboard">{L.map((p, i) => <li key={p.id} draggable className={held === p ? 'held' : ''} onDragStart={(e) => { setHeld(p); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p.id) }} onDragOver={(e) => { if (!held) return; e.preventDefault(); const b = e.currentTarget.getBoundingClientRect(), now = L.indexOf(held); if (held !== p && (now < i ? e.clientY > b.top + b.height / 2 : e.clientY < b.top + b.height / 2)) put(held, i) }} onDrop={(e) => e.preventDefault()} onDragEnd={() => setHeld(null)}><GripVertical className="wc-grip" size={16} aria-hidden />{line(p, true)}<span className="wc-acts"><Icon small icon={ArrowUp} label={`Move ${where(p)} up`} disabled={!i} onClick={() => put(p, i - 1)} /><Icon small icon={ArrowDown} label={`Move ${where(p)} down`} disabled={i === L.length - 1} onClick={() => put(p, i + 1)} />{FIXED.includes(p) ? <span className="wc-lock" title="Everybody on the team has this clock. You can move it, but not remove it."><Lock size={15} aria-label="Always shown" /></span> : <Icon small icon={X} label={`Remove ${where(p)}`} onClick={() => setL(L.filter((x) => x !== p))} />}</span></li>)}</ul>
    <div className="wc-find"><SearchBox value={q} onChange={setQ} label="Search a country or city" /><p className="soft" aria-live="polite">{full ? `You have added ${MOST_OWN}, which is the most that fits. Remove one to add another.` : q.trim() ? (found.length ? '' : 'No country or city with that name.') : `Add up to ${MOST_OWN}. Often chosen:`}</p>
      {!full && <div className="wc-rows wc-found">{found.map((p) => <button key={p.id} type="button" disabled={has(p)} aria-label={has(p) ? `${where(p)} is on your dashboard` : `Add ${where(p)}`} onClick={() => { setL([...L, p]); setQ('') }}>{line(p)}<span className="wc-add">{has(p) ? <Tick size={16} /> : <Plus size={16} />}</span></button>)}</div>}</div></>
}

/** How the clocks look, with a preview that changes at once. */
function Design({ L, look, set }: { L: Place[]; look: Look; set: (x: Partial<Look>) => void }) {
  const t = useNow(), mine = zone(), hands = !OWN_COLOURS.includes(look.face), one = (p: Place, x: { name?: string; tone?: Tone }) => set({ each: { ...look.each, [p.id]: { ...look.each[p.id], ...x } } })
  return <><section className={`wclock wc-show ${look.cards ? 'split' : ''} f-${look.face}`} aria-label="Preview"><ul>{L.slice(0, 3).map((p) => <One key={p.id} p={p} t={t} look={look} />)}</ul></section>
    <div className="wc-part"><h3>Design</h3><div className="wc-faces" role="group" aria-label="Design">{FACES.map(([k, name]) => <button key={k} type="button" aria-pressed={look.face === k} onClick={() => set({ face: k })}>{k === 'digital' ? <b aria-hidden>{timeText(t, mine, look.h24).replace(/ .*/, '')}</b> : <Face at={t} tz={mine} face={k} tone={look.tone} />}<span>{name}</span></button>)}</div></div>
    <div className="wc-part"><h3>Color</h3>{hands ? <><div className="swatches wc-tones" role="group" aria-label="Color">{TONES.map(([k, name]) => <button key={k} type="button" className={`t-${k}`} title={name} aria-label={name} aria-pressed={look.tone === k} onClick={() => set({ tone: k })} />)}</div><p className="soft">{TONES.find((x) => x[0] === look.tone)![1]}</p></> : <p className="soft">{look.face === 'sky' ? 'The sky changes by itself: sunrise, day, sunset and night.' : 'This design shows only the time.'}</p>}</div>
    <div className="wc-part wc-set"><div><span>Time</span><Seg label="Time" value={look.h24 ? '24' : '12'} onChange={(v) => set({ h24: v === '24' })} options={[['12', '1:30 PM'], ['24', '13:30']]} /></div><div><span>Under the time</span><Seg label="Under the time" value={look.line} onChange={(line) => set({ line })} options={[['gap', 'Difference'], ['date', 'Date'], ['none', 'Nothing']]} /></div><div><span>Layout</span><Seg label="Layout" value={look.cards ? 'cards' : 'strip'} onChange={(v) => set({ cards: v === 'cards' })} options={[['strip', 'One strip'], ['cards', 'Separate cards']]} /></div>{hands && <Switch label="Moving second hand" value={look.sec} onChange={(sec) => set({ sec })} />}</div>
    {(hands || L.length > FIXED.length) && <div className="wc-part"><h3>Each clock</h3><ul className="wc-rows wc-each">{L.filter((p) => hands || !FIXED.includes(p)).map((p) => <li key={p.id}>{hands && <Face at={t} tz={p.tz} face={look.face} tone={toneOf(look, p)} />}{FIXED.includes(p) ? <span className="grow">{p.label}, {shortZone(t, p.tz)}</span> : <input className="in grow" value={look.each[p.id]?.name ?? ''} maxLength={LONGEST_NAME} placeholder={p.label} aria-label={`Your name for ${where(p)}`} onChange={(e) => one(p, { name: e.target.value || undefined })} />}{hands && <select className="in" aria-label={`Color of ${where(p)}`} value={look.each[p.id]?.tone ?? ''} onChange={(e) => one(p, { tone: (e.target.value || undefined) as Tone | undefined })}><option value="">Same color</option>{TONES.map(([k, name]) => <option key={k} value={k}>{k === 'auto' ? 'Day and night' : name}</option>)}</select>}</li>)}</ul></div>}
    <div><Button onClick={() => set(PLAIN_LOOK)}>Back to the first design</Button></div></>
}
