// The weekly report for each client: what their assistant finished that week. It is checked here, sent by a person, and kept on the client and the assistant.
import { useEffect, useState } from 'react'
import { Check as Tick, ChevronLeft, ChevronRight, Copy, FileCheck2, Mail, Pencil, Printer, RefreshCw, RotateCcw, Send } from 'lucide-react'
import { api, copy, day, go, many, num, stale, useAct, useGet, useParams, usePage } from './lib.ts'
import { A, Alert, Button, Card, Check, Empty, Figures, Head, Icon, Load, Tag, Text, Wide } from './ui.tsx'
import { Bars, ChartCard, Columns, Line } from './charts.tsx'
import { Records } from './records.tsx'
import { openEmail } from './nextstep.tsx'
import { paper } from './setterstats.tsx'

const h = (n: number) => `${num(Math.round(n * 100) / 100)} ${n === 1 ? 'hour' : 'hours'}`, short = (w: string) => day(w)
const lines = (t: string) => t.split(/\r?\n/).map((x) => x.replace(/^[\s•*-]+/, '').trim()).filter(Boolean)
const TONE: Record<string, any> = { Draft: 'warn', Approved: 'info', Sent: 'good' }

export function ClientReports({ id }: { id?: string }) {
  const [q] = useParams(); if (id) return <Report key={id} id={id} />
  // "See all" on a client or an assistant opens the list of only their reports.
  return Object.keys(q).some((k) => k.startsWith('f.') || k === 'q' || k === 'trash') ? <Records resource="client_reports" title="Weekly client reports" text="Every report we made." acts={<Button onClick={() => go('/r/client_reports')}>Reports by week</Button>} /> : <Week />
}
function Week() {
  usePage('Weekly client reports'); const [q, put] = useParams(), d = useGet<any>(`/api/client-reports${q.week ? `?week=${q.week}` : ''}`, 60), [busy, act] = useAct()
  const make = (week: string) => act(async () => { const r = await api('POST', '/api/client-reports/make', { week }); stale('/api/client-reports'); await d.reload(); return r })
  return <div className="page"><Head title="Weekly client reports" text="Every Saturday a report is prepared for each client from the work their assistant wrote down. Check it, send it, then mark it sent.">{d.data?.canEdit && <Button icon={RefreshCw} busy={busy} onClick={() => make(d.data.week)}>Prepare missing reports</Button>}</Head>
    <Load of={d}>{(x) => { const L = x.rows as any[], n = (s: string) => L.filter((r) => r.status === s).length, hours = L.reduce((a, r) => a + Number(r.hours ?? 0), 0), W = x.weeks.filter((w: any) => w.n), last = W.at(-1); return <div className="stack">
      <div className="tools"><div className="row"><Icon icon={ChevronLeft} label="The week before" onClick={() => put({ week: x.earlier })} /><b className="week-name">{x.label}</b><Icon icon={ChevronRight} label="The week after" disabled={!x.later} onClick={() => put({ week: x.later })} /></div></div>
      <Figures items={[{ label: 'Reports this week', value: num(L.length) }, { label: 'To check', value: num(n('Draft')), note: n('Approved') ? `${num(n('Approved'))} ready to send` : undefined }, { label: 'Sent', value: num(n('Sent')), note: L.length ? `of ${num(L.length)}` : undefined }, { label: 'Hours reported', value: num(Math.round(hours * 100) / 100) }, { label: 'Sent on time', value: x.totals.n ? `${Math.round((x.totals.onTime / x.totals.n) * 100)}%` : 'None yet', note: 'Last 12 weeks, by the Monday after' }]} />
      <Card flush>{L.length ? <Wide><table className="tap"><thead><tr><th>Client</th><th>Assistant</th><th className="n">Hours</th><th className="n">Days</th><th className="n">Notes of work</th><th>Status</th><th>Email</th></tr></thead><tbody>{L.map((r) => <tr key={r.id} onClick={() => go(`/r/client_reports/${r.id}`)}><td className="lead-cell"><A to={`/r/client_reports/${r.id}`}>{r.client}</A></td><td>{r.team.join(', ') || <span className="faint">Nobody</span>}</td><td className="n">{num(r.hours)}</td><td className="n">{num(r.days_worked)}</td><td className="n">{r.entries ? num(r.entries) : <Tag tone="warn">None</Tag>}</td><td><Tag tone={TONE[r.status]}>{r.status === 'Draft' ? 'To check' : r.status}</Tag>{r.sent_on && <small className="faint"> {day(r.sent_on)}</small>}</td><td>{r.email ?? <Tag tone="warn">Missing</Tag>}</td></tr>)}</tbody></table></Wide> : <Empty icon={FileCheck2} title="No reports for this week" text="A report needs a client with an assistant, or work written down for that client. They are prepared on Saturday morning." />}</Card>
      {last && <div className="cols"><ChartCard className="s6" title="Hours reported each week" head={['Week', 'Hours']} rows={W.map((w: any) => [short(w.week), num(w.hours)])}><Columns rows={W.map((w: any) => ({ k: short(w.week), n: Math.round(w.hours * 10) / 10 }))} /></ChartCard>
        <ChartCard className="s6" title="Reports made and sent" head={['Week', 'Made', 'Sent', 'On time']} rows={W.map((w: any) => [short(w.week), num(w.n), num(w.sent), num(w.onTime)])}><Line keys={W.map((w: any) => w.week)} series={[{ name: 'Made', values: W.map((w: any) => w.n), color: 'var(--c0)' }, { name: 'Sent', values: W.map((w: any) => w.sent), color: 'var(--c4)' }]} /></ChartCard>
        {x.byClient.length > 0 && <ChartCard className="s6" title="Hours by client, last 12 weeks" head={['Client', 'Hours', 'Reports']} rows={x.byClient.map((c: any) => [c.k, num(c.n), num(c.reports)])}><Bars pct={false} rows={x.byClient.map((c: any) => ({ k: c.k, n: Math.round(c.n * 10) / 10 }))} /></ChartCard>}{x.byStaff.length > 0 && <ChartCard className="s6" title="Hours by assistant, last 12 weeks" head={['Assistant', 'Hours']} rows={x.byStaff.map((c: any) => [c.k, num(c.n)])}><Bars pct={false} rows={x.byStaff.map((c: any) => ({ k: c.k, n: Math.round(c.n * 10) / 10 }))} /></ChartCard>}</div>}
    </div> }}</Load></div>
}

/** One report: the sheet the client gets, and what is left to do with it. */
function Report({ id }: { id: string }) {
  const d = useGet<any>(`/api/client-reports/${id}`), x = d.data, [edit, setEdit] = useState(false), [busy, act] = useAct(); usePage(x?.title ?? 'Weekly client report', { resource: 'client_reports', id })
  const to = (status: string, said: string) => act(async () => { d.put(await api('POST', `/api/client-reports/${id}/status`, { status })); stale('/api/client-reports', '/api/r/client_reports') }, said)
  return <div className="page wide client-report"><style>{'@page { size: A4; margin: 12mm }'}</style><Head back={[x ? `/r/client_reports?week=${x.week}` : '/r/client_reports', 'Reports of that week']} title={x ? x.client.name : 'Weekly client report'} text={x?.label}>{x && !edit && <><Button icon={Copy} onClick={() => copy(x.email.text, 'The report is copied')}>Copy as text</Button><Button icon={Printer} onClick={paper}>Print or save PDF</Button></>}</Head>
    <Load of={d}>{() => <div className="cols"><div className="s8">{edit ? <Edit x={x} onClose={() => setEdit(false)} onSaved={(r) => { d.put(r); setEdit(false); stale('/api/r/client_reports') }} /> : <Sheet x={x} />}</div>
      <aside className="s4 stack report-side"><Card title="What to do" acts={<Tag tone={TONE[x.status]}>{x.status === 'Draft' ? 'To check' : x.status}</Tag>}><div className="stack">
        {x.status === 'Draft' && <><p className="soft">Read it the way {x.client.contact_name || 'the client'} will. Fix the wording and hide anything they should not see.</p>{!x.lines.length && <Alert tone="warn">No work was written down for this week. Ask {x.team[0]?.name ?? 'the assistant'} to fill in the work log, then open this page again.</Alert>}</>}
        {x.status === 'Approved' && <p className="soft">It is ready. Send it to {x.email.to || 'the client'}, then press Mark as sent.</p>}
        {x.status === 'Sent' && <p className="soft">Sent {x.sent_on && day(x.sent_on)}{x.sent_to && ` to ${x.sent_to}`}{x.sent_by && `, by ${x.sent_by}`}.</p>}
        {!x.client.email && x.status !== 'Sent' && <Alert tone="warn" acts={<A className="link" to={`/r/clients/${x.client.id}`}>Open the client</A>}>This client has no email address filled in.</Alert>}
        {x.canEdit && !edit && <div className="stack tight">{x.status === 'Draft' && <Button kind="main" wide icon={Tick} busy={busy} disabled={!x.lines.length} onClick={() => to('Approved', 'Ready to send')}>It is good, approve it</Button>}
          {x.status === 'Approved' && <><Button kind="main" wide icon={Mail} onClick={() => openEmail(x.email)}>Open in email</Button><Button wide icon={Send} busy={busy} onClick={() => to('Sent', 'Marked sent')}>Mark as sent</Button></>}
          {x.status !== 'Sent' && <Button wide icon={Pencil} onClick={() => setEdit(true)}>Change the report</Button>}{x.status !== 'Draft' && <Button wide kind="plain" icon={RotateCcw} busy={busy} onClick={() => to('Draft', 'Opened again')}>Open it again to change it</Button>}</div>}
        <p className="faint">The app does not send emails to clients by itself. You send it, so nothing goes out unchecked.</p></div></Card>
        <Card title="Kept on"><div className="list"><A to={`/r/clients/${x.client.id}`}><span className="grow">{x.client.name}<small>Client</small></span></A>{x.team.map((t: any) => <A key={t.id} to={`/r/staff/${t.id}`}><span className="grow">{t.name}<small>{h(t.hours)}</small></span></A>)}</div></Card></aside></div>}</Load></div>
}
/** The sheet itself. It stays white in the dark look too, because this is what the client sees. */
function Sheet({ x }: { x: any }) {
  const diff = x.before ? Math.round((x.hours - x.before.hours) * 100) / 100 : null, tasks = x.days.reduce((n: number, d: any) => n + d.lines.reduce((m: number, l: any) => m + lines(l.text).length, 0), 0), several = x.team.length > 1
  return <article className="sheet-paper"><header><img src="/logo-light.svg" alt={x.company} onError={(e) => { e.currentTarget.style.display = 'none' }} /><div><h2>Weekly report</h2><p>{x.label}</p></div></header>
    <h3>{x.client.name}</h3><p className="intro">{x.intro}</p>
    <dl><div><dt>Hours worked</dt><dd>{num(x.hours)}{diff ? <small>{diff > 0 ? `${num(diff)} more` : `${num(-diff)} less`} than last week</small> : null}</dd></div><div><dt>Days worked</dt><dd>{num(x.days_worked)}</dd></div><div><dt>Items finished</dt><dd>{num(tasks)}</dd></div><div><dt>{several ? 'Your assistants' : 'Your assistant'}</dt><dd className="names">{x.team.map((t: any) => t.name).join(', ') || 'Not assigned'}</dd></div></dl>
    {x.wins.length > 0 && <section><h4>Main results</h4><ul>{x.wins.map((w: string, i: number) => <li key={i}>{w}</li>)}</ul></section>}
    {x.days.length > 0 ? <section><h4>Day by day</h4>{x.days.map((d: any) => <div key={d.day} className="day"><b>{d.name}<span>{h(d.hours)}</span></b><ul>{d.lines.flatMap((l: any) => lines(l.text).map((t: string, i: number) => <li key={l.id + i}>{several && <em>{l.staff.split(' ')[0]}: </em>}{t}</li>))}</ul></div>)}</section> : <p className="soft">No work is written down for this week yet.</p>}
    {x.next.length > 0 && <section><h4>Planned for next week</h4><ul>{x.next.map((w: string, i: number) => <li key={i}>{w}</li>)}</ul></section>}
    <footer>If you would like anything changed or added for next week, just let us know.<br />{x.company}</footer></article>
}
function Edit({ x, onClose, onSaved }: { x: any; onClose: () => void; onSaved: (r: any) => void }) {
  const [v, setV] = useState({ ...x.own, lines: x.lines.map((l: any) => ({ ...l })) }), [busy, act] = useAct(), put = (o: any) => setV((y: any) => ({ ...y, ...o })), line = (id: string, o: any) => put({ lines: v.lines.map((l: any) => (l.id === id ? { ...l, ...o } : l)) })
  useEffect(() => { document.getElementById('main')?.scrollTo(0, 0) }, [])
  const save = () => act(async () => onSaved(await api('PUT', `/api/client-reports/${x.id}`, { intro: v.intro, highlights: v.highlights, next_week: v.next_week, lines: v.lines.map(({ id, text, hide }: any) => ({ id, text, hide: !!hide })) })), 'Saved')
  return <Card title="Change the report" text="Only this report changes. The work log stays as the assistant wrote it."><div className="stack">
    <Text long label="Opening line" value={v.intro} onChange={(intro) => put({ intro })} placeholder={x.intro} /><Text long label="Main results, one on each line" value={v.highlights} onChange={(highlights) => put({ highlights })} help="Three at most reads best. Only what really happened." /><Text long label="Planned for next week, one on each line" value={v.next_week} onChange={(next_week) => put({ next_week })} />
    <h3>Work done</h3>{!v.lines.length && <p className="soft">Nothing was written down for this week.</p>}{v.lines.map((l: any) => <div key={l.id} className="report-line" style={l.hide ? { opacity: .55 } : undefined}><div className="row between"><b>{day(l.day, { weekday: 'long' })}, {l.staff}<small className="soft"> {h(l.hours)}</small></b><Check label="Show the client" value={!l.hide} onChange={(on) => line(l.id, { hide: !on })} /></div><textarea className="in" rows={Math.min(8, Math.max(2, Math.ceil(l.text.length / 80)))} aria-label={`Work on ${day(l.day)}`} disabled={!!l.hide} value={l.text} onChange={(e) => line(l.id, { text: e.target.value })} /></div>)}
    <div className="row"><Button onClick={onClose}>Cancel</Button><Button kind="main" busy={busy} onClick={save}>Save the report</Button></div></div></Card>
}
void many
