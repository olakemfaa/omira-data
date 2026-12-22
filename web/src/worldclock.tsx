// The world clock on the dashboard: Nigeria and US Eastern for everybody, and beside them the countries a person adds.
import { useState } from 'react'
import { ArrowDown, ArrowUp, Check as Tick, Lock, Pencil, Plus, X } from 'lucide-react'
import { COMMON, FIXED, MOST_OWN, apart, clockAt, daytime, findPlaces, ownPlaces, shortZone, type Place } from '../../shared/places.ts'
import { dayIn, timeIn } from '../../shared/zones.ts'
import { api, refresh, useAct, useUser, zone } from './lib.ts'
import { Button, Dialog, Icon, SearchBox } from './ui.tsx'
import { useNow } from './zones.tsx'
import './worldclock.css'

/** A small clock face with the real time: light while it is day there, dark at night. */
function Face({ at, tz }: { at: number; tz: string }) {
  const { h, m } = clockAt(at, tz)
  return <svg className={`wc-face ${daytime(h) ? 'day' : 'night'}`} viewBox="0 0 48 48" aria-hidden><circle cx="24" cy="24" r="22.5" />{[0, 90, 180, 270].map((r) => <path key={r} className="tick" d="M24 5.5v3" transform={`rotate(${r} 24 24)`} />)}<path className="hour" d="M24 25V14.5" transform={`rotate(${(h % 12) * 30 + m / 2} 24 24)`} /><path className="min" d="M24 25V9.5" transform={`rotate(${m * 6} 24 24)`} /><circle className="pin" cx="24" cy="24" r="2.2" /></svg>
}
const where = (p: Place) => (p.many ? `${p.country}, ${p.city}` : p.country)

export function WorldClock() {
  const t = useNow(), mine = zone(), own = ownPlaces(useUser().prefs?.clocks), [edit, setEdit] = useState(false)
  return <><section className="wclock" aria-label="World clock"><ul>{[...FIXED, ...own].map((p) => { const s = FIXED.includes(p) ? shortZone(t, p.tz) : '', gap = apart(t, mine, p.tz); return <li key={p.id} title={`${where(p)}: ${timeIn(t, p.tz)}, ${dayIn(t, p.tz)}`}><Face at={t} tz={p.tz} /><span><span className="wc-name">{s ? `${p.label}, ${s}` : p.label}</span><b>{timeIn(t, p.tz)}</b><small>{gap}</small></span></li> })}</ul>
    <button type="button" className={`wc-edit ${own.length ? '' : 'first'}`} title={own.length ? 'Change your countries' : 'Add a country'} aria-label={own.length ? 'Change your countries' : 'Add a country'} onClick={() => setEdit(true)}>{own.length ? <Pencil size={16} /> : <><Plus size={17} /><span>Add a country</span></>}</button></section>
    {edit && <Pick start={own} onClose={() => setEdit(false)} />}</>
}
/** The list to choose from. */
function Pick({ start, onClose }: { start: Place[]; onClose: () => void }) {
  const t = useNow(), mine = zone(), [L, setL] = useState(start), [q, setQ] = useState(''), [busy, act] = useAct(), full = L.length >= MOST_OWN
  const found = q.trim() ? findPlaces(q).slice(0, 40) : COMMON, has = (p: Place) => L.includes(p) || FIXED.includes(p), move = (i: number, n: number) => { const o = [...L], [x] = o.splice(i, 1); o.splice(i + n, 0, x!); setL(o) }
  const line = (p: Place) => <><Face at={t} tz={p.tz} /><span className="grow">{p.country}<small>{[p.many && p.city, FIXED.includes(p) && shortZone(t, p.tz), apart(t, mine, p.tz)].filter(Boolean).join(', ').replace(', Your', ', your')}</small></span><b>{timeIn(t, p.tz)}</b></>
  return <Dialog title="World clock" text="Only you see the countries you add." onClose={onClose} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="main" busy={busy} onClick={() => act(async () => { await api('PATCH', '/api/me', { prefs: { clocks: L.map((p) => p.id) } }); await refresh(); onClose() }, 'Your world clock is saved')}>Save</Button></>}>
    <div className="wc-pick"><ul className="wc-rows" aria-label="On your dashboard">{FIXED.map((p) => <li key={p.id}>{line(p)}<span className="wc-lock" title="Everybody on the team has this clock"><Lock size={15} aria-label="Always shown" /></span></li>)}
      {L.map((p, i) => <li key={p.id}>{line(p)}<span className="wc-acts">{L.length > 1 && <><Icon small icon={ArrowUp} label={`Move ${where(p)} up`} disabled={!i} onClick={() => move(i, -1)} /><Icon small icon={ArrowDown} label={`Move ${where(p)} down`} disabled={i === L.length - 1} onClick={() => move(i, 1)} /></>}<Icon small icon={X} label={`Remove ${where(p)}`} onClick={() => setL(L.filter((x) => x !== p))} /></span></li>)}</ul>
      <div className="wc-find"><SearchBox value={q} onChange={setQ} label="Search a country or city" /><p className="soft" aria-live="polite">{full ? `You have added ${MOST_OWN}, which is the most that fits. Remove one to add another.` : q.trim() ? (found.length ? '' : 'No country or city with that name.') : `Add up to ${MOST_OWN}. Often chosen:`}</p>
        {!full && <div className="wc-rows wc-found">{found.map((p) => <button key={p.id} type="button" disabled={has(p)} aria-label={has(p) ? `${where(p)} is on your dashboard` : `Add ${where(p)}`} onClick={() => { setL([...L, p]); setQ('') }}>{line(p)}<span className="wc-add">{has(p) ? <Tick size={16} /> : <Plus size={16} />}</span></button>)}</div>}</div></div>
  </Dialog>
}
