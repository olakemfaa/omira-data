// Rating an application from 1 to 10 with the reason for it: the button in a list, the box it opens, the card on the application, the filter and the statistics.
import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { BANDS, NOT_RATED, TEN, bandOf, ratingText, valuesOf, wanted } from '../../shared/rating.ts'
import { api, can, day, go, num, stale, useAct, useGet, when } from './lib.ts'
import { Button, Card, Dialog, Figures, Pick, Text, Wide } from './ui.tsx'
import { ChartCard, Columns, Line } from './charts.tsx'

export type Person = { id: string; name: string; position?: string | null; review: number | null; review_why?: string | null; review_by?: string | null; review_on?: string | null; review_at?: string | null; updated_at?: string }
const rated = (p: Person) => p.review !== null && p.review !== undefined
export const Rated = ({ v }: { v: number }) => <span className={`rated-chip ${bandOf(v).key}`} aria-label={`Rated ${num(v)} out of 10`}><b>{num(v)}</b>/10</span>

/** The time it was given, or only the day for a rating from before the time was kept. */
const given = (p: Person) => (p.review_at ? when(p.review_at) : p.review_on ? day(p.review_on) : '')
const By = ({ p }: { p: Person }) => (rated(p) && (p.review_by || given(p)) ? <small className="rate-by"><b>{p.review_by}</b><span>{given(p)}</span></small> : null)

/** What somebody picked or typed but has not saved, so going to the next person and back never loses it. */
const kept = new Map<string, { n: number | null; why: string }>()
function useRating(p: Person, done: () => void) {
  const [v, setV] = useState(() => kept.get(p.id) ?? { n: p.review, why: p.review_why ?? '' }), [busy, act] = useAct(), put = (o: Partial<typeof v>) => { const x = { ...v, ...o }; kept.set(p.id, x); setV(x) }
  const send = (review: number | null, why: string | null, said: string) => act(async () => { await api('PATCH', `/api/r/applicants/${p.id}`, { review, review_why: why, _was: p.updated_at }); kept.delete(p.id); stale('/api/r/applicants', '/api/forms', '/api/stats', '/api/dashboard', '/api/ratings'); done() }, said)
  return { v, put, busy, save: () => send(v.n, v.why.trim() || null, 'Rating saved'), clear: () => { void send(null, null, 'Rating removed').then((ok) => { if (ok) setV({ n: null, why: '' }) }) }, forget: () => kept.delete(p.id) }
}
function Fields({ r }: { r: ReturnType<typeof useRating> }) {
  return <div className="stack tight"><div className="ten" role="group" aria-label="Rating, 1 to 10">{TEN.map((n) => <button key={n} type="button" aria-label={`${n} out of 10`} aria-pressed={r.v.n === n} onClick={() => r.put({ n })}>{n}</button>)}</div><div className="ten-ends"><span>Poor</span><span>Excellent</span></div>
    <Text label="Why this rating" long maxLength={2000} placeholder="What stood out in their answers, CV or voice note" value={r.v.why} onChange={(why) => r.put({ why })} /></div>
}
function RateBox({ p, onClose }: { p: Person; onClose: () => void }) {
  const r = useRating(p, onClose); return <Dialog title={`Rate ${p.name}`} text={p.position ?? undefined} onClose={onClose} foot={<>{rated(p) && <Button kind="plain" busy={r.busy} onClick={r.clear}>Remove rating</Button>}<Button onClick={() => { r.forget(); onClose() }}>Cancel</Button><Button kind="main" busy={r.busy} disabled={r.v.n === null} onClick={r.save}>Save rating</Button></>}><Fields r={r} />{rated(p) && p.review_by && <p className="faint">Rated {num(p.review!)} by {p.review_by}{given(p) ? `, ${given(p)}` : ''}</p>}</Dialog>
}
/** The rating beside a name in any list. Whoever may change applications can press it. */
export function RateCell({ p, edit }: { p: Person; edit: boolean }) {
  const [open, setOpen] = useState(false); if (!edit) return rated(p) ? <span className="rate-with" title={p.review_why ?? undefined}><Rated v={p.review!} /><By p={p} /></span> : <span className="faint">{NOT_RATED}</span>
  return <span className="rate-cell" onClick={(e) => e.stopPropagation()}><button type="button" className={rated(p) ? 'rate-has' : 'rate-none'} title={p.review_why ?? undefined} aria-label={rated(p) ? `Change the rating of ${p.name}, now ${num(p.review!)} out of 10` : `Rate ${p.name}`} onClick={() => setOpen(true)}>{rated(p) ? <Rated v={p.review!} /> : 'Rate'}</button><By p={p} />{open && <RateBox p={p} onClose={() => setOpen(false)} />}</span>
}
/** The same thing beside the answers while reading an application. */
export function RatingCard({ p, edit }: { p: Person; edit: boolean }) {
  const [open, setOpen] = useState(kept.has(p.id)), show = edit && (open || !rated(p)); if (!edit && !rated(p)) return null
  return <section className="card rating-card" data-q="rating">{show ? <Editing p={p} onDone={() => setOpen(false)} /> : <><div className="row between"><h3>Rating</h3>{edit && <Button size="small" icon={Pencil} onClick={() => setOpen(true)}>Change rating</Button>}</div><p className="rating-big"><Rated v={p.review!} /><span className="soft">{[p.review_by && `by ${p.review_by}`, given(p)].filter(Boolean).join(', ')}</span></p>{p.review_why ? <p className="pre">{p.review_why}</p> : <p className="faint">No reason was written.</p>}</>}<Before id={p.id} at={p.updated_at} /></section>
}
/** Every rating this application was given before, when there was more than one. */
function Before({ id, at }: { id: string; at?: string }) {
  const d = useGet<any>(!can('candidates', 2) ? null : `/api/ratings/of/${id}?v=${encodeURIComponent(at ?? '')}`), L = d.data?.rows ?? []; if (L.length < 2) return null
  return <details className="rate-log"><summary className="link">Every rating ({num(L.length)})</summary><ul>{L.map((r: any, i: number) => <li key={i}><span>{r.kind === 'first' ? `Rated ${num(r.to)}` : r.kind === 'changed' ? `Changed ${num(r.from)} to ${num(r.to)}` : r.kind === 'removed' ? `Removed the rating of ${num(r.from)}` : 'Changed the reason'}</span><small className="soft">{r.name}, {r.at ? when(r.at) : r.day ? day(r.day) : 'date not saved'}</small></li>)}</ul></details>
}
function Editing({ p, onDone }: { p: Person; onDone: () => void }) {
  const r = useRating(p, onDone); return <div className="stack tight"><h3>{rated(p) ? 'Change the rating' : 'Rate this application'}</h3><Fields r={r} /><div className="row wrap"><Button kind="main" busy={r.busy} disabled={r.v.n === null} onClick={r.save}>Save rating</Button>{rated(p) && <Button onClick={() => { r.forget(); onDone() }}>Cancel</Button>}{rated(p) && <Button kind="plain" busy={r.busy} onClick={r.clear}>Remove rating</Button>}</div></div>
}

// ---------- the filter ----------
const join = (L: string[]) => L.join('|') || null
/** Always in view above a list of applications. */
export function RatingBar({ value, onChange, counts }: { value?: string; onChange: (v: string | null) => void; counts?: { k: string; n: number }[] }) {
  const on = wanted(value), n = (L: string[]) => (counts ? <span style={{ opacity: .7 }}>{num(counts.filter((c) => L.includes(c.k)).reduce((x, c) => x + c.n, 0))}</span> : null), G: [string, string[]][] = [...BANDS.map((b) => [b.label, valuesOf(b)] as [string, string[]]), [NOT_RATED, [NOT_RATED]]]
  return <div className="rating-bar"><b>Rating</b><div className="chips"><button className="chip" aria-pressed={!on.length} onClick={() => onChange(null)}>Any</button>{G.map(([t, L]) => { const all = L.every((x) => on.includes(x)); return <button key={t} className="chip" aria-pressed={all} onClick={() => onChange(join(all ? on.filter((x) => !L.includes(x)) : [...new Set([...on, ...L])]))}>{t} {n(L)}</button> })}</div><Pick small label="One exact rating" any="Exact rating" value={on.length === 1 && on[0] !== NOT_RATED ? on[0]! : ''} options={[...TEN].reverse().map((x) => [String(x), `${x} out of 10`] as [string, string]).concat([['0', '0 out of 10']])} onChange={(v) => onChange(v || null)} /></div>
}
/** Every number on its own, for the full filter panel. */
export const RatingChips = ({ value, onChange }: { value?: string; onChange: (v: string | null) => void }) => { const on = wanted(value); return <div className="chips">{[...[...TEN].reverse().map(String), '0', NOT_RATED].map((x) => <button key={x} type="button" className="chip" aria-pressed={on.includes(x)} onClick={() => onChange(join(on.includes(x) ? on.filter((y) => y !== x) : [...on, x]))}>{x}</button>)}</div> }
export { ratingText }

// ---------- the statistics ----------
const Table = ({ first, rows }: { first: string; rows: any[] }) => <Wide><table><thead><tr><th>{first}</th><th className="n">Rated</th><th className="n">Average</th><th className="n">8 to 10</th><th className="n">5 to 7</th><th className="n">0 to 4</th></tr></thead><tbody>{rows.map((r) => <tr key={r.name}><td>{r.name}</td><td className="n">{num(r.n)}</td><td className="n">{num(r.avg)}</td><td className="n">{num(r.high)}</td><td className="n">{num(r.mid)}</td><td className="n">{num(r.low)}</td></tr>)}</tbody></table></Wide>
export function RatingStats({ e }: { e: any }) {
  const list = (v: string) => `/r/applicants?f.review=${encodeURIComponent(v)}`, band = (k: string) => valuesOf(BANDS.find((b) => b.key === k)!).join('|')
  return <><div className="row between mt"><h2>Ratings</h2>{can('candidates', 2) && <Button size="small" onClick={() => go('/ratings')}>Who rated, by day and week</Button>}</div><Figures items={[{ label: 'Average rating', value: e.avg === null ? 'None yet' : num(e.avg), note: 'Out of 10' }, { label: 'Rated', value: num(e.rated), note: e.share !== null ? `${num(e.share)}% of applications` : undefined }, { label: 'Not rated yet', value: num(e.left), to: list(NOT_RATED) }, { label: 'Rated 8 to 10', value: num(e.high), to: list(band('high')) }, { label: 'Rated 5 to 7', value: num(e.mid), to: list(band('mid')) }, { label: 'Rated 0 to 4', value: num(e.low), to: list(band('low')) }]} />
    {e.rated > 0 && <><div className="cols"><ChartCard className={e.months.length > 1 ? 's6' : 's12'} title="How many got each rating" text="Press a bar to see them." head={['Rating', 'Applications']} rows={e.spread.map((r: any) => [r.k, num(r.n)])}><Columns rows={e.spread} onPick={(k) => go(list(k))} /></ChartCard>
      {e.months.length > 1 && <ChartCard className="s6" title="Average rating by month" text="By the day the rating was given." head={['Month', 'Average']} rows={e.months.map((m: any) => [m.month, num(m.avg)])}><Line keys={e.months.map((m: any) => m.month + '-01')} series={[{ name: 'Average rating', values: e.months.map((m: any) => m.avg) }]} /></ChartCard>}
      <ChartCard className="s12" title="What happened after the rating" head={['Rating', 'Applications', 'Shortlisted', 'Interviewed', 'Hired', 'Rejected']} rows={e.after.map((r: any) => [r.k, num(r.n), num(r.shortlisted), num(r.interviewed), num(r.hired), num(r.rejected)])}><Wide><table><thead><tr><th>Rating</th><th className="n">People</th><th className="n">Shortlisted</th><th className="n">Interviewed</th><th className="n">Hired</th><th className="n">Rejected</th></tr></thead><tbody>{e.after.map((r: any) => <tr key={r.k}><td>{r.k}</td><td className="n">{num(r.n)}</td><td className="n">{num(r.shortlisted)}</td><td className="n">{num(r.interviewed)}</td><td className="n">{num(r.hired)}</td><td className="n">{num(r.rejected)}</td></tr>)}</tbody></table></Wide></ChartCard></div>
      <div className="cols"><Card className="s12" title="By position"><Table first="Applied for" rows={e.positions} /></Card><Card className={e.months.length > 1 ? 's6' : 's12'} title="By who rated"><Table first="Rated by" rows={e.by} /></Card>
      {e.months.length > 1 && <ChartCard className="s6" title="Applications rated by month" head={['Month', 'Rated']} rows={e.months.map((m: any) => [m.month, num(m.n)])}><Line area keys={e.months.map((m: any) => m.month + '-01')} series={[{ name: 'Rated', values: e.months.map((m: any) => m.n) }]} /></ChartCard>}</div></>}</>
}
