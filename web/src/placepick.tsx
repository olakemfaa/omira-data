// Where a proposal's business is: type an address or a business name and town, choose from the suggestions, and the pin lands on the Omira map.
// Suggestions come from OpenStreetMap (through our own server), free and open source. The pin can be dragged when it is a little off.
import { useEffect, useRef, useState } from 'react'
import 'maplibre-gl/dist/maplibre-gl.css'
import mapWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { Check as Tick, MapPin, Search, X } from 'lucide-react'
import { api, useApp } from './lib.ts'
import { Alert } from './ui.tsx'

export type Place = { name: string; address: string; town: string; state: string; zip: string; lat: number; lon: number; kind: string }
export type Spot = { address: string; town: string; state: string; zip: string; lat: number | null; lon: number | null }
const line = (p: Place) => [p.address, p.town, [p.state, p.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')

/** The search box, its suggestions, and a small map with the results and the chosen pin. */
export default function PlacePick({ v, put, hint, onName }: { v: Spot; put: (o: Partial<Spot>) => void; hint?: string; onName?: (name: string) => void }) {
  const theme = useApp((s) => s.theme), [q, setQ] = useState(''), [rows, setRows] = useState<Place[]>([]), [busy, setBusy] = useState(false), [bad, setBad] = useState(''), [open, setOpen] = useState(false), [at, setAt] = useState(-1), [auto, setAuto] = useState(false)
  const box = useRef<HTMLDivElement>(null), map = useRef<any>(null), lib = useRef<any>(null), marks = useRef<any[]>([]), pin = useRef<any>(null), [ready, setReady] = useState(false), say = useRef(put); say.current = put
  const pinned = v.lat !== null && v.lon !== null, show = pinned || rows.length > 0
  const find = async (text: string, quiet?: boolean) => { if (text.trim().length < 3) { setRows([]); return } setBusy(true); setBad(''); try { const r: any = await api('GET', `/api/places/search?q=${encodeURIComponent(text)}${pinned ? `&near=${v.lat},${v.lon}` : ''}`); setRows(r.rows ?? []); setOpen(true); setAt(-1); if (!r.rows?.length && !quiet) setBad('Nothing found. Try the street and town, or the business name and town.') } catch (e) { if (!quiet) setBad((e as Error).message) } finally { setBusy(false) } }
  // Typing searches after a short pause.
  useEffect(() => { if (!q.trim()) return; const t = setTimeout(() => void find(q), 400); return () => clearTimeout(t) }, [q])
  // When the proposal already knows an address or a name and town, offer matches without being asked.
  useEffect(() => { if (pinned || !hint || hint.trim().length < 6) return; const t = setTimeout(() => { setAuto(true); void find(hint, true) }, 700); return () => clearTimeout(t) }, [hint])
  const choose = (p: Place) => { say.current({ address: p.address || (p.name ? p.name : v.address), town: p.town, state: p.state, zip: p.zip, lat: p.lat, lon: p.lon }); if (p.name) onName?.(p.name); setOpen(false); setQ(''); setRows([]); setAuto(false); setBad(''); map.current?.easeTo({ center: [p.lon, p.lat], zoom: 16 }) }
  const clear = () => { say.current({ lat: null, lon: null }); setRows([]) }

  // The map: loads only once there is something to show.
  useEffect(() => { if (!show) return; let gone = false; setReady(false); void (async () => { try { const M = (await import('maplibre-gl')) as any; lib.current = M.default ?? M; (M.setWorkerUrl ?? lib.current.setWorkerUrl)(mapWorker); if (gone || !box.current) return
    const m = new lib.current.Map({ container: box.current, style: `https://tiles.openfreemap.org/styles/${theme === 'dark' ? 'dark' : 'bright'}`, center: pinned ? [v.lon, v.lat] : [rows[0]!.lon, rows[0]!.lat], zoom: pinned ? 16 : 11, attributionControl: { compact: true } }); m.addControl(new lib.current.NavigationControl({ showCompass: false }), 'top-right'); map.current = m; m.on('load', () => !gone && setReady(true))
    m.on('error', (e: any) => { if (/Failed to fetch|NetworkError|AJAX/i.test(e.error?.message ?? '')) setBad('The map could not be loaded. The address is still saved.') }) } catch { setBad('This browser cannot show the map. The address is still saved.') } })(); return () => { gone = true; pin.current = null; marks.current = []; map.current?.remove(); map.current = null } }, [show, theme])
  // Every suggestion is a grey dot on the map; tapping one chooses it.
  useEffect(() => { const m = map.current; if (!ready || !m) return; for (const x of marks.current) x.remove(); marks.current = []; if (!rows.length) return; const b = new lib.current.LngLatBounds()
    for (const p of rows) { const el = document.createElement('button'); el.type = 'button'; el.className = 'place-dot'; el.title = p.name || line(p); el.setAttribute('aria-label', `Choose ${p.name || line(p)}`); el.onclick = (e) => { e.stopPropagation(); choose(p) }; marks.current.push(new lib.current.Marker({ element: el }).setLngLat([p.lon, p.lat]).addTo(m)); b.extend([p.lon, p.lat]) }
    if (pinned) b.extend([v.lon, v.lat]); m.fitBounds(b, { padding: 40, maxZoom: 15, duration: 400 }) }, [ready, rows])
  // The chosen spot is the brand pin, and it can be dragged.
  useEffect(() => { const m = map.current; if (!ready || !m) return; if (!pinned) { pin.current?.remove(); pin.current = null; return } if (!pin.current) { pin.current = new lib.current.Marker({ draggable: true, color: getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() || '#dc0505' }).setLngLat([v.lon, v.lat]).addTo(m); pin.current.on('dragend', () => { const p = pin.current.getLngLat(); say.current({ lat: Number(p.lat.toFixed(6)), lon: Number(p.lng.toFixed(6)) }) }) } else pin.current.setLngLat([v.lon, v.lat]) }, [ready, v.lat, v.lon])

  const key = (e: React.KeyboardEvent) => { if (!open || !rows.length) return; if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i) => Math.min(rows.length - 1, i + 1)) } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(0, i - 1)) } else if (e.key === 'Enter' && at >= 0) { e.preventDefault(); choose(rows[at]!) } else if (e.key === 'Escape') setOpen(false) }
  return <div className="stack tight placepick">
    {pinned && <p className="pinsay set" role="status"><Tick size={17} /><span className="grow">{[v.address, v.town, [v.state, v.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ') || 'Pin set'}. It shows on the Omira map. Drag the pin if it is a little off.</span><button type="button" className="link" onClick={clear}>Remove pin</button></p>}
    <div className="place-search"><Search size={17} className="soft" aria-hidden /><input className="in" role="combobox" aria-expanded={open && rows.length > 0} aria-controls="place-list" aria-autocomplete="list" aria-label="Search an address or business" placeholder={pinned ? 'Search again to change it' : "Address, or business and town, like McDonald's Monmouth Junction"} value={q} autoComplete="off" onChange={(e) => { setQ(e.target.value); setAuto(false) }} onKeyDown={key} onFocus={() => rows.length && setOpen(true)} />{busy ? <span className="soft small">Looking</span> : q && <button type="button" className="icon-btn" aria-label="Clear the search" onClick={() => { setQ(''); setRows([]) }}><X size={16} /></button>}</div>
    {open && rows.length > 0 && <div className="stack tight">{auto && <small className="soft">From what this proposal already says. Is it one of these?</small>}<ul id="place-list" role="listbox" className="place-list">{rows.map((p, i) => <li key={`${p.lat},${p.lon},${i}`} role="option" aria-selected={i === at} className={i === at ? 'on' : ''} onMouseDown={(e) => { e.preventDefault(); choose(p) }}><MapPin size={16} aria-hidden /><span><b>{p.name || p.address || p.town}</b><small className="soft">{line(p)}{p.kind && p.name ? `, ${p.kind}` : ''}</small></span></li>)}</ul></div>}
    {bad && <Alert tone="warn">{bad}</Alert>}
    {show && <div ref={box} className="pinmap" role="application" aria-label="Map of the address" />}
    {!pinned && !rows.length && <small className="soft"><MapPin size={14} aria-hidden /> Choose a match so the proposal shows on the Omira map.</small>}
  </div>
}
