// Picking states to scrape: press All states once, or tap the ones you want. Used by Industry research and the Lead scraper.
import { useState, type ReactNode } from 'react'
import { Check as Tick, Radar } from 'lucide-react'
import { api, go, many, num, qs, stale, toast, useAct, useGet } from './lib.ts'
import { personalKey } from './drafts.tsx'
import { Alert, Button, Dialog, Load, Switch } from './ui.tsx'
import './statepick.css'

type Three = [number, number, number]
export type Spot = { state: string; name: string; likely?: Three; dms?: Three; sites?: number; done?: boolean; going?: boolean }
/** An estimate is rounded, so that nobody reads it as an exact count. */
export const about = (v: number) => { const p = v >= 10_000 ? 1000 : v >= 1000 ? 100 : v >= 100 ? 10 : 1; return Math.round(v / p) * p }
const same = (a: string[], b: Set<string>) => a.length > 0 && a.length === b.size && a.every((s) => b.has(s))

export function StatePick({ of, on, set, children }: { of: Spot[]; on: string[]; set: (s: string[]) => void; /** Shown between the quick choices and the long list of states. */ children?: ReactNode }) {
  const picked = new Set(on), free = of.filter((s) => !s.going), all = free.map((s) => s.state), fresh = free.filter((s) => !s.done).map((s) => s.state), top = free.some((s) => s.likely?.[1]) ? [...free].filter((s) => !s.done).sort((a, b) => (b.likely?.[1] ?? 0) - (a.likely?.[1] ?? 0)).slice(0, 10).map((s) => s.state) : [], some = fresh.length > 0 && fresh.length < all.length
  const quick = (text: string, L: string[]) => <button type="button" className="chip" aria-pressed={same(L, picked)} onClick={() => set(same(L, picked) ? [] : L)}>{text}</button>
  return <div className="states"><div className="chips" role="group" aria-label="Choose many at once">{quick('All states', all)}{some && quick(`Not scraped yet (${fresh.length})`, fresh)}{top.length === 10 && quick('10 states with the most emails', top)}{on.length > 0 && <button type="button" className="link" onClick={() => set([])}>Clear</button>}</div>{children}
    <div className="states-all" role="group" aria-label="States">{of.map((s) => { const yes = picked.has(s.state); return <button key={s.state} type="button" aria-pressed={yes} disabled={s.going} onClick={() => set(yes ? on.filter((x) => x !== s.state) : [...on, s.state])}><i aria-hidden="true">{yes && <Tick size={14} />}</i><span><b>{s.name}</b>{(s.going || s.done || s.likely) && <small>{s.going ? 'Being scraped now' : s.done ? `Scraped, ${many(s.likely?.[1] ?? 0, 'email')}` : s.likely ? `About ${many(about(s.likely[1]), 'email')}` : ''}</small>}</span></button> })}</div></div>
}
/** The same picker in a box of its own, for a page that already knows what to look for. */
export function ChooseStates({ of, now, onSave, onClose }: { of: Spot[]; now: string[]; onSave: (s: string[]) => void; onClose: () => void }) {
  const [on, set] = useState(now); return <Dialog wide title="Choose states" onClose={onClose} foot={<Button kind="main" disabled={!on.length} onClick={() => onSave(of.filter((s) => on.includes(s.state)).map((s) => s.state))}>{on.length === of.length ? 'Use all states' : on.length ? `Use ${many(on.length, 'state')}` : 'Choose a state'}</Button>}><StatePick of={of} on={on} set={set} /></Dialog>
}

const long = (s: number) => { const m = s / 60; return m < 50 ? `${Math.max(5, Math.ceil(m / 5) * 5)} minutes` : m < 36 * 60 ? many(Math.max(1, Math.round(m / 60)), 'hour') : many(Math.round(m / 1440), 'day') }
/** Scrape one industry: choose the states, see what to expect, and start. */
export function ScrapeStates({ id, state, onClose }: { id: string; state?: string; onClose: () => void }) {
  const d = useGet<any>(`/api/research/plan${qs({ key: id })}`), x = d.data, [on, set] = useState<string[]>(state ? [state] : []), [busy, act] = useAct(), [big, setBig] = useState(false), [auto, setAuto_] = useState(() => localStorage.getItem(personalKey('omira.listauto')) === '1'), setAuto = (v: boolean) => { setAuto_(v); localStorage.setItem(personalKey('omira.listauto'), v ? '1' : '') }
  const S: (Spot & { left: number })[] = x?.states ?? [], L = S.filter((s) => on.includes(s.state) && !s.going), n = L.length, sum = (f: (s: Spot) => number) => L.reduce((t, s) => t + f(s), 0), old = L.filter((s) => s.done).length, secs = x ? Math.max(sum((s) => s.sites ?? 0) / x.pace / Math.min(x.at, n || 1), ...L.map((s) => (s.sites ?? 0) / x.pace)) : 0, whole = n > 1 && n === S.filter((s) => !s.going).length
  const start = () => act(async () => { const r = await api('POST', '/api/finder/list', { items: [{ kinds: [x.kind], states: L.map((s) => s.state), big }], auto }); stale('/api/finder', '/api/sheets', '/api/research'); toast(`${many(r.queued, 'search', 'searches')} started${r.busy.length ? `. ${many(r.busy.length, 'was', 'were')} already running` : ''}`); go('/data/finder') })
  return <Dialog wide title={x ? `Scrape ${x.label}` : 'Scrape'} text="Press All states, or tap the states you want." onClose={onClose} foot={x && <div className="states-foot"><p aria-live="polite">{n ? <><b>{whole ? 'All states' : many(n, 'state')}</b><span>{`About ${num(about(sum((s) => s.likely?.[1] ?? 0)))} emails and ${num(about(sum((s) => s.dms?.[1] ?? 0)))} DM names, in roughly ${long(secs)}`}</span></> : <span>No state chosen yet</span>}</p><Button kind="main" size="big" icon={Radar} busy={busy} disabled={!n} onClick={start}>{!n ? 'Choose a state' : whole ? 'Scrape all states' : n === 1 ? `Scrape ${L[0]!.name}` : `Scrape ${n} states`}</Button></div>}>
    <Load of={d}>{(r: any) => <div className="stack"><StatePick of={r.states} on={on} set={set}><div className="states-how"><Switch label="Send everything to the sheets automatically" value={auto} onChange={setAuto} /><small className="soft">{auto ? 'Each state goes into its own sheet as soon as it is done.' : 'When they are done, one button in the Lead scraper sends them to their sheets.'}</small><Switch label="Include franchises and big companies" value={big} onChange={setBig} /></div></StatePick>
      {r.own && <Alert>{`It looks for “${r.looks}” in business names and categories, because this is not one of the ready-made types.`}</Alert>}
      {old > 0 && <p className="soft">{`${old === 1 ? 'One of these states was' : `${old} of these states were`} scraped before. Only businesses you do not have yet are added.`}</p>}
      <small className="soft">{`Emails, names and time are estimates. ${n > r.at ? `Up to ${r.at} states run at once and the rest wait their turn. ` : ''}You can close the app while it works.`}</small></div>}</Load></Dialog>
}
