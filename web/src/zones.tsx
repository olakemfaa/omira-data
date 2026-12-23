// Time zones on screen: each person's own zone, and the zone of whoever is on the other side.
import { useSyncExternalStore, type ReactNode } from 'react'
import { Check as Tick, Clock3, Globe2 } from 'lucide-react'
import { callMoment, dayIn, sameClock, theirTime, timeIn, zoneName } from '../../shared/zones.ts'
import { TIMEZONES } from '../../shared/schema.ts'
import { api, day, num, refresh, refreshAll, time, useAct, useUser, zone } from './lib.ts'
import { Pop, Tag } from './ui.tsx'
import './zones.css'

// ---------- one clock for the whole page, that turns with the minute ----------
let turn: ReturnType<typeof setTimeout> | undefined
const ears = new Set<() => void>(), arm = () => { turn = setTimeout(() => { for (const f of [...ears]) f(); arm() }, 60_050 - (Date.now() % 60_000)) }
const hear = (f: () => void) => { ears.add(f); if (!turn) arm(); return () => { ears.delete(f); if (!ears.size) { clearTimeout(turn); turn = undefined } } }
/** The current minute. Whatever uses it is drawn again when the minute changes. */
export const useNow = () => useSyncExternalStore(hear, () => Math.floor(Date.now() / 60_000) * 60_000)
const device = () => Intl.DateTimeFormat().resolvedOptions().timeZone
/** The time zones people can choose, by name. */
export const ZONE_PICKS = TIMEZONES.map((z) => [z, zoneName(z)] as [string, string])

// ---------- saying a moment in both zones ----------
/** 2:00 PM Eastern (11:00 AM Pacific for them). Without their zone only the person's own time is given. */
export const bothTime = (at: string | null | undefined, tz?: string | null) => (at ? `${time(at)} ${zoneName(zone())}${tz ? ` (${theirTime(at, zone(), tz)})` : ''}` : '')
/** The same with the day in front. */
export const bothWhen = (at: string | null | undefined, tz?: string | null) => (at ? `${day(at)}, ${bothTime(at, tz)}` : '')
/** A moment on two lines: ours, and under it theirs. */
export function When2({ at, tz }: { at?: string | null; tz?: string | null }) { return !at ? null : <span className="when2"><span>{day(at)}, {time(at)}{tz ? ` ${zoneName(zone())}` : ''}</span>{tz && <small>{theirTime(at, zone(), tz)}</small>}</span> }
/** What to write under a date and time field. */
export const zoneHint = (at: string | null | undefined, tz?: string | null) => `In your time zone, ${zoneName(zone())}.${tz ? (at ? ` That is ${theirTime(at, zone(), tz).replace(/ for them$/, '')} for them.` : ` They are on ${zoneName(tz)} time.`) : ''}`

/** The time where a business is, right now, and the person's own time beside it. */
export function NowThere({ tz, place, from, to }: { tz?: string | null; place?: string; from?: string; to?: string }) {
  const t = useNow(); if (!tz) return null; const m = callMoment(tz, t, from, to), same = sameClock(t, zone(), tz)
  return <span className="now-there"><Clock3 size={17} aria-hidden /><span><b>{timeIn(t, tz)} {zoneName(tz)}</b> {place ? `now in ${place}` : 'for them now'}<small className={same ? 'same' : undefined}>{same ? 'The same time as you' : `${timeIn(t, zone())} ${zoneName(zone())} for you`}</small></span><Tag tone={m.ok ? 'good' : 'warn'}>{m.say}</Tag></span>
}

// ---------- your own time zone ----------
function ZoneList({ onDone }: { onDone?: () => void }) {
  const u = useUser(), t = useNow(), [busy, act] = useAct(), here = device(), L: [string, string][] = [['', here], ...TIMEZONES.map((z) => [z, z] as [string, string])]
  const pick = (v: string, tz: string) => act(async () => { await api('PATCH', '/api/me', { timezone: v || null }); await refresh(); void refreshAll(); onDone?.() }, `Times now show in ${zoneName(tz)} time`)
  return <div className="zone-list" role="listbox" aria-label="Your time zone">{L.map(([v, tz]) => { const on = (u.timezone ?? '') === v; return <button key={v || 'device'} type="button" role="option" aria-selected={on} disabled={busy} onClick={() => { if (on) onDone?.(); else void pick(v, tz) }}><span className="grow">{v ? zoneName(tz) : 'Same as this device'}{!v && <small>{zoneName(tz)}</small>}</span><span>{timeIn(t, tz)}</span>{on ? <Tick size={16} aria-label="Chosen" /> : <i />}</button> })}</div>
}
/** The person's own time in the top bar. Pressing it changes the time zone. */
export function MyClock() {
  const t = useNow(), z = zone()
  return <Pop end label="Your time zone" button={(o) => <button type="button" className="my-clock hide-s" title="Your time zone. Press to change it." {...o}><Globe2 size={17} aria-hidden /><b>{timeIn(t, z)}</b><span>{zoneName(z)}</span></button>}>{(close) => <><p className="zone-head"><b>Your time zone</b>Every time in the app shows in it.</p><ZoneList onDone={close} /></>}</Pop>
}
/** The same choice as a wide row, for the phone's More page. */
export function MyZoneRow() {
  const t = useNow(), z = zone()
  return <Pop label="Your time zone" button={(o) => <button type="button" className="zone-row" {...o}><Globe2 size={19} aria-hidden /><span className="grow"><b>{timeIn(t, z)} {zoneName(z)}</b><small>Your time zone</small></span><span className="link">Change</span></button>}>{(close) => <><p className="zone-head"><b>Your time zone</b>Every time in the app shows in it.</p><ZoneList onDone={close} /></>}</Pop>
}
/** On the profile: the zone in use, and every other one with its time. */
export function MyZoneCard() {
  const t = useNow(), z = zone()
  return <section className="card"><header><h2>Your time zone</h2><p>Every time in the app shows in it. When you call or meet somebody, their time shows beside yours.</p></header><p className="zone-big"><b>{timeIn(t, z)}</b> {zoneName(z)}, {dayIn(t, z)}</p><ZoneList /></section>
}

// ---------- the zones of a data sheet ----------
export type SheetZone = { tz: string; total: number; called?: number }
/** The bar at the top of a data sheet: which time zone the businesses keep, what time it is there, and the person's own time. */
export function ZoneBar({ zones, at, onPick, all = 'Every time zone' }: { zones: SheetZone[]; at?: string; onPick?: (tz: string | null) => void; all?: ReactNode }) {
  const t = useNow(), mine = zone(); if (!zones.length) return null; const many = zones.length > 1 && !!onPick
  return <section className={`zone-bar ${zones.length > 3 ? 'many' : ''}`} aria-label="Time zones">
    {zones.map((x) => { const m = callMoment(x.tz, t), in_ = <><span className="zb-top"><b>{zoneName(x.tz)} time</b><Tag tone={m.ok ? 'good' : 'warn'}>{m.say}</Tag></span><span className="zb-time">{timeIn(t, x.tz)}</span><small>{dayIn(t, x.tz) !== dayIn(t, mine) ? `${dayIn(t, x.tz)}. ` : ''}{x.total ? `${num(x.total)} ${x.total === 1 ? 'business' : 'businesses'}` : ''}{x.total && x.called ? `, ${num(x.called)} called` : ''}{!x.total && dayIn(t, x.tz) === dayIn(t, mine) ? dayIn(t, x.tz) : ''}</small></>
      return many ? <button key={x.tz} type="button" className="zb" aria-pressed={at === x.tz} title={at === x.tz ? 'Show every time zone' : `Show only ${zoneName(x.tz)}`} onClick={() => onPick(at === x.tz ? null : x.tz)}>{in_}</button> : <div key={x.tz} className="zb">{in_}</div> })}
    <div className="zb zb-me"><span className="zb-top"><b>Your time, {zoneName(mine)}</b></span><span className="zb-time">{timeIn(t, mine)}</span><small>{at ? <button type="button" className="link" onClick={() => onPick?.(null)}>{all}</button> : dayIn(t, mine)}. <Pop end label="Your time zone" button={(o) => <button type="button" className="link" {...o}>Change yours</button>}>{(close) => <><p className="zone-head"><b>Your time zone</b>Every time in the app shows in it.</p><ZoneList onDone={close} /></>}</Pop></small></div>
  </section>
}
/** Pacific, 11:05 AM now. For table cells and filters. */
export function ZoneNow({ zones }: { zones: SheetZone[] }) { const t = useNow(); return !zones.length ? <span className="faint">Not known</span> : <span className="when2"><span>{zones.slice(0, 2).map((z) => zoneName(z.tz)).join(' and ')}{zones.length > 2 ? ` and ${zones.length - 2} more` : ''}</span><small>{zones.slice(0, 2).map((z) => timeIn(t, z.tz)).join(' and ')} now</small></span> }
/** The time in one row's zone. */
export function TimeThere({ tz }: { tz?: string }) { const t = useNow(); if (!tz) return null; const m = callMoment(tz, t); return <span title={m.say} className={m.ok ? undefined : 'faint'}>{timeIn(t, tz)} {zoneName(tz)}</span> }
/** Eastern 2:05 PM, Central 1:05 PM */
export function ZonesLine({ zones }: { zones?: string[] }) { const t = useNow(); return !zones?.length ? null : <>{zones.slice(0, 4).map((z) => `${zoneName(z)} ${timeIn(t, z)}`).join(', ')}{zones.length > 4 ? ` and ${zones.length - 4} more` : ''} now</> }
