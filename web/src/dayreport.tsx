// The report at the end of a setter's day. It opens by itself when they sign out or clock out, and every day keeps its own page.
import { useEffect, useState, type ReactNode } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, LogOut, Sparkles, ThumbsUp, TrendingDown } from 'lucide-react'
import { MOST } from '../../shared/kpis.ts'
import { api, can, clock, day, many, num, stale, time, useAct, useGet, useParams, usePage } from './lib.ts'
import { A, Alert, Button, Card, Dialog, Figures, Head, Icon, Load, Pick, Tag } from './ui.tsx'
import { ChartCard, Line } from './charts.tsx'
import './dayreport.css'

type Show = { report: any; leave: boolean }
let open: ((x: Show) => void) | null = null
/** True when the report is on the screen. Anybody who is not a setter, or made no calls, simply goes on. */
export async function dayEnds(leave = false): Promise<boolean> {
  if (!open || !can('dialer', 3)) return false
  try { const r = await Promise.race([api('POST', '/api/day-report', {}), new Promise<any>((_, no) => setTimeout(() => no(new Error('slow')), 8000))]); if (!r?.report || !open) return false; stale('/api/day-report'); open({ report: r.report, leave }); return true } catch { return false }
}
const url = (d: string, user?: string) => '/api/day-report?' + new URLSearchParams({ day: d, ...(user ? { user } : {}) })
const moving = (x: any) => !!x && (x.writing || x.pending > 0)

/** Waits on every page for the end of the day. */
export function DayHost({ leave }: { leave: () => Promise<void> }) {
  const [on, setOn] = useState<Show | null>(null), [fast, setFast] = useState(true), [busy, act] = useAct(), d = useGet<any>(on ? url(on.report.day) : null, fast ? 5 : 0), x = d.data ?? on?.report
  useEffect(() => { open = (s) => { setFast(true); setOn(s) }; return () => { open = null } }, [])
  useEffect(() => { if (d.data) setFast(moving(d.data)) }, [d.data]); if (!on) return null
  return <Dialog wide title="Your report for today" text={day(x.day, { weekday: 'long', month: 'long' })} onClose={() => setOn(null)} foot={on.leave ? <><Button onClick={() => setOn(null)}>Stay signed in</Button><Button kind="main" icon={LogOut} busy={busy} onClick={() => void act(leave)}>Sign out</Button></> : <Button kind="main" onClick={() => setOn(null)}>Done</Button>}>
    <Report x={x} />{on.leave && <p className="soft day-later">You can sign out now. The full report is also sent to your notifications, so you can read it again later.</p>}</Dialog>
}

function Score({ x }: { x: any }) {
  const up = x.average !== null && x.before !== null ? Math.round((x.average - x.before) * 10) / 10 : null
  return <section className="day-score"><div><b>{x.average === null ? 'No score yet' : num(x.average)}{x.average !== null && <small>/{x.of}</small>}</b><span>{x.average === null ? 'No call of this day has been graded.' : `Average of ${many(x.graded, 'graded call')}`}</span></div>
    {up !== null && <p>{up === 0 ? 'The same as' : `${num(Math.abs(up))} ${up > 0 ? 'higher' : 'lower'} than`} your average of the 2 weeks before, {num(x.before)}.</p>}</section>
}
function CallCard({ c, good }: { c: any; good: boolean }) {
  const I = good ? ThumbsUp : TrendingDown
  return <section className={`day-call ${good ? 'good' : 'bad'}`}><header><I size={19} aria-hidden /><h3>{good ? 'Best call' : 'Worst call'}</h3><b>{num(c.total)}<small>/{c.of}</small></b></header>
    <p className="day-who"><b>{c.title}</b><span className="soft">{[time(c.at), clock(c.seconds), c.outcome].filter(Boolean).join(', ')}</span></p>
    {c.why && <><h4>{good ? 'Why it was your best' : 'Why it was your worst'}</h4><p className="pre">{c.why}</p></>}{c.instead && <><h4>Next time</h4><p>{c.instead}</p></>}{c.quote && <blockquote>{c.quote}</blockquote>}
    {can('calls', 1) && <A to={`/sales/calls/${c.id}`} className="link">Listen to this call</A>}</section>
}
/** The same report in the window at sign out and on its own page. */
export function Report({ x, children }: { x: any; children?: ReactNode }) {
  const n = x.numbers, w = x.words, K = x.kpis.filter((k: any) => k.average !== null)
  return <div className="stack day"><Score x={x} />
    {x.pending > 0 ? <Alert>{x.pending === 1 ? 'One call is still being listened to.' : `${x.pending} calls are still being listened to.`} The report changes by itself when {x.pending === 1 ? 'it is' : 'they are'} graded.</Alert> : x.writing && <Alert><span role="status">The AI is writing the feedback. It shows here in about a minute.</span></Alert>}
    {children}
    {(x.best || x.worst) && <div className="day-two">{x.best ? <CallCard c={x.best} good /> : <section className="day-call"><h3>Best call</h3><p className="soft">Every graded call of this day ended with somebody asking not to be called again, so there is no best call.</p></section>}{x.worst ? <CallCard c={x.worst} good={false} /> : x.best && <section className="day-call"><h3>Worst call</h3><p className="soft">{x.graded > 1 ? 'No other call scored lower, so there is no worst call for this day.' : 'Only one call was graded, so there is no worst call for this day.'}</p></section>}</div>}
    {w && <section className="day-words"><h3><Sparkles size={18} aria-hidden />Feedback on the whole day</h3><p>{w.overall}</p>
      <div className="day-two">{w.strengths.length > 0 && <div><h4>What went well</h4><ul>{w.strengths.map((s: string) => <li key={s}>{s}</li>)}</ul></div>}{w.work.length > 0 && <div><h4>What to work on</h4><ol>{w.work.map((s: any) => <li key={s.what}><b>{s.what}</b>{s.how && <span>{s.how}</span>}</li>)}</ol></div>}</div>
      {w.tomorrow && <p className="day-next"><ArrowRight size={18} aria-hidden /><span><b>First call tomorrow</b>{w.tomorrow}</span></p>}</section>}
    {K.length > 0 && <section><h3>Each part of your calls</h3><ul className="day-kpis">{K.map((k: any) => <li key={k.id}><span>{k.name}</span><i aria-hidden><em className={k.average < 1.5 ? 'low' : k.average < 2.25 ? 'mid' : ''} style={{ transform: `scaleX(${k.average / MOST})` }} /></i><b>{num(k.average)}<small>/{MOST}</small></b></li>)}</ul></section>}
    <section><h3>What you did</h3><Figures items={[{ label: 'Calls', value: num(n.dials) }, { label: 'Spoken to', value: num(n.spoken) }, { label: 'Decision makers', value: num(n.dms) }, { label: 'Emails', value: num(n.emails) }, { label: 'Callbacks', value: num(n.callbacks) }, { label: 'Meetings booked', value: num(n.bookings) }]} /><div className="mt"><Tag tone={x.goal.met ? 'good' : 'idle'}>{x.goal.met ? `Goal met: ${x.goal.reason}` : x.goal.reason}</Tag></div></section></div>
}

const shift = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10)
/** One day on its own page, also for whoever leads the setters. */
export function DayPage() {
  const [q, put] = useParams(), [fast, setFast] = useState(false), d = useGet<any>('/api/day-report?' + new URLSearchParams({ ...(q.day ? { day: q.day } : {}), ...(q.user ? { user: q.user } : {}) }), fast ? 5 : 0), x = d.data, [busy, act] = useAct(); usePage('Daily report')
  useEffect(() => { setFast(moving(x)) }, [x])
  return <div className="page"><Head title={x && !x.own ? `${x.name}'s daily report` : 'Your daily report'} text={x ? day(x.day, { weekday: 'long', month: 'long' }) : undefined}>{x && <div className="day-pick">{x.people?.length > 0 && <Pick label="Appointment setter" value={x.user} options={x.people.map((p: any) => [p.id, p.name])} onChange={(user) => put({ user })} />}<Icon icon={ChevronLeft} className="box" label="The day before" onClick={() => put({ day: shift(x.day, -1) })} /><Icon icon={ChevronRight} className="box" label="The day after" disabled={x.day >= x.today} onClick={() => put({ day: shift(x.day, 1) })} /></div>}</Head>
    <Load of={d}>{() => <div className="stack"><Card><Report x={x}>{x.canWrite && <Alert acts={<Button size="small" icon={Sparkles} busy={busy} onClick={() => void act(async () => { await api('POST', '/api/day-report', { user: x.user, day: x.day }); stale('/api/day-report') })}>Write the feedback</Button>}>{x.words ? 'Calls were graded after this feedback was written.' : 'The AI has not written feedback for this day yet.'}</Alert>}</Report></Card>
      <ChartCard title="Average score, last 14 days" head={['Day', 'Average out of 18', 'Graded calls']} rows={x.line.map((l: any) => [day(l.day), num(l.average), num(l.calls)])}><Line keys={x.line.map((l: any) => l.day)} series={[{ name: 'Average out of 18', values: x.line.map((l: any) => l.average) }]} /></ChartCard></div>}</Load></div>
}
