// The report of a data sheet update: every new business and every new detail it found, sheet by sheet.
import { useState } from 'react'
import { Download } from 'lucide-react'
import { A, Alert, Button, Card, Empty, Figures, Head, Load, Tag, Wide } from './ui.tsx'
import { Bars, ChartCard, Ring } from './charts.tsx'
import { api, can, day, download, go, num, oops, qs, refresh, useApp, useGet, useParams, usePage, when } from './lib.ts'

const found = (t: any) => [[t?.added, 'new business', 'new businesses'], [t?.emails, 'new email', 'new emails'], [t?.names, 'new DM name', 'new DM names'], [t?.phones, 'new phone number', 'new phone numbers']].filter(([n]) => Number(n) > 0).map(([n, a, b]) => `${num(Number(n))} ${n === 1 ? a : b}`).join(', ') || 'nothing new'

/** An update is counted in sheets, a scrape list in searches. */
const parts = (r: any, n: number) => (r.kind === 'list' || r.kind === 'send' ? (n === 1 ? 'search' : 'searches') : n === 1 ? 'sheet' : 'sheets')
/** On the Data sheets page: the latest update, running or finished, with a way into its report.
 *  Closing it is remembered for that person on every device. A closed update that was still running shows once more when it finishes. */
export function LastUpdate() {
  const d = useGet<any>(can('sheets', 2) ? '/api/sheet-updates' : null, 30), r = d.data?.rows?.[0], saved = useApp((s) => s.session?.user?.prefs?.closedUpdate), [shut, setShut] = useState('')
  const key = r ? `${r.id}${r.done_at ? ' done' : ''}` : '', close = async () => { setShut(key); try { await api('PATCH', '/api/me', { prefs: { closedUpdate: key } }); await refresh() } catch (e) { setShut(''); oops(e) } }
  if (!r || shut === key || saved === key || (r.done_at && Date.now() - Date.parse(r.done_at) > 7 * 864e5)) return null
  return r.done_at
    ? <Alert tone="good" onClose={close} acts={<><Button size="small" kind="main" onClick={() => go(`/data/updates/${r.id}`)}>See the report</Button>{d.data.rows.length > 1 && <Button size="small" kind="plain" onClick={() => go('/data/updates')}>Earlier updates</Button>}</>}>{`${r.title} finished ${day(r.done_at)}: ${found(r.totals)}, ${r.kind === 'list' || r.kind === 'send' ? 'from' : 'in'} ${num(r.sheets)} ${parts(r, r.sheets)}.`}</Alert>
    : <Alert onClose={close} acts={<Button size="small" onClick={() => go(`/data/updates/${r.id}`)}>See what it found so far</Button>}>{`${r.title}: ${num(r.finished)} of ${num(r.sheets)} ${parts(r, 2)} done. You will get a notification with the report when the last one finishes.`}</Alert>
}

/** Every update run, newest first. */
export function Updates() {
  usePage('Update reports'); const d = useGet<any>('/api/sheet-updates', 30)
  return <div className="page"><Head back={['/data', 'Data sheets']} title="Update reports" text="Every time sheets were updated, and everything each update found." /><Load of={d}>{() => !d.data.rows.length ? <Card><Empty title="No updates yet" text="Press Update sheets on the Data sheets page. A report shows up here when it starts." /></Card>
    : <Card flush><Wide><table className="tap"><thead><tr><th>Update</th><th>Started</th><th>Sheets</th><th className="n">New businesses</th><th className="n">New emails</th><th className="n">New DM names</th><th className="n">New phones</th><th>Status</th></tr></thead><tbody>{d.data.rows.map((r: any) => <tr key={r.id} onClick={() => go(`/data/updates/${r.id}`)}><td className="lead-cell"><A to={`/data/updates/${r.id}`}>{r.title}</A></td><td>{when(r.at)}</td><td>{num(r.sheets)}</td><td className="n">{num(r.totals.added ?? 0)}</td><td className="n">{num(r.totals.emails ?? 0)}</td><td className="n">{num(r.totals.names ?? 0)}</td><td className="n">{num(r.totals.phones ?? 0)}</td><td>{r.done_at ? <Tag tone="good">Finished</Tag> : <Tag tone="warn">{`${num(r.finished)} of ${num(r.sheets)} done`}</Tag>}</td></tr>)}</tbody></table></Wide></Card>}</Load></div>
}

const KIND_TONE: Record<string, 'good' | 'info' | 'warn' | 'idle'> = { added: 'good', filled: 'info', phone: 'info', closed: 'warn', missing: 'idle' }
/** One update's report. */
export function UpdateReport({ id }: { id: string }) {
  const [q, put] = useParams(), d = useGet<any>(`/api/sheet-updates/${id}${qs({ kind: q.kind, sheet: q.sheet })}`, 30), x = d.data; usePage(x?.title ?? 'Update report')
  return <div className="page"><Load of={d}>{() => { const t = x.totals ?? {}, live = !x.done_at; return <>
    <Head title={x.title} text={live ? `Started ${when(x.at)}. ${num(x.finished)} of ${num(x.sheets.length)} ${parts(x, 2)} are done; this report fills in as each one finishes.` : `Started ${when(x.at)}, finished ${when(x.done_at)}. Everything it added or filled in, sheet by sheet. Nothing was deleted or written over.`}><Button onClick={() => go('/data/updates')}>All update reports</Button>{can('sheets', 4) && <Button icon={Download} onClick={() => download(`/api/sheet-updates/${id}/csv`)}>Download</Button>}</Head>
    <div className="stack">
      {t.failed > 0 && <Alert tone="warn">{`${num(t.failed)} ${t.failed === 1 ? 'sheet' : 'sheets'} did not finish. They are marked below; update them again on their own.`}</Alert>}
      <Figures items={[{ label: 'New businesses', value: num(t.added ?? 0), note: 'Added to the sheets' }, { label: 'New emails', value: num(t.emails ?? 0) }, { label: 'New DM names', value: num(t.names ?? 0) }, { label: 'New phone numbers', value: num(t.phones ?? 0), note: t.phone ? `${num(t.phone)} of them are extra numbers for businesses you had` : undefined }, { label: 'New websites', value: num(t.websites ?? 0), note: t.socials ? `${num(t.socials)} social pages` : undefined }, { label: 'Businesses filled in', value: num(t.filled ?? 0), note: t.others ? `${num(t.others)} with other contacts kept` : undefined }, { label: 'May have closed', value: num(t.closed ?? 0), note: `${num(t.missing ?? 0)} not found again` }]} />
      {x.kinds.length > 0 && <div className="cols">
        <ChartCard className="s6" title="New details by type" head={['Detail', 'Businesses']} rows={x.fields.map((r: any) => [r.k, num(r.n)])}><Bars pct={false} max={10} rows={x.fields} /></ChartCard>
        <ChartCard className="s6" title="What happened" head={['Change', 'Businesses']} rows={x.kinds.map((r: any) => [r.k, num(r.n)])}><Ring rows={x.kinds} label="changes" /></ChartCard>
        <ChartCard className="s12" title="New businesses by sheet" head={['Sheet', 'New', 'Filled in']} rows={x.sheets.map((s: any) => [s.name, num(s.added ?? 0), num(s.filled ?? 0)])}><Bars pct={false} max={12} rows={x.sheets.map((s: any) => ({ k: s.name, n: s.added ?? 0 }))} to={(k) => { const s = x.sheets.find((y: any) => y.name === k); return s ? `/data/updates/${id}?sheet=${s.id}` : null }} /></ChartCard>
      </div>}
      <Card title="Sheets" flush><Wide><table className="tap"><thead><tr><th>Sheet</th><th>Status</th><th className="n">New businesses</th><th className="n">Filled in</th><th className="n">Extra phones</th><th className="n">May have closed</th><th className="n">Not found again</th></tr></thead><tbody>{x.sheets.map((s: any) => <tr key={s.id} onClick={() => put({ sheet: q.sheet === s.id ? null : s.id })} aria-selected={q.sheet === s.id || undefined}><td className="lead-cell">{s.name}</td><td>{s.step === 'Done' ? <Tag tone="good">Done</Tag> : s.error ? <Tag tone="bad">{s.error}</Tag> : <Tag tone="warn">{s.progress !== null ? `${s.step}, ${s.progress}%` : s.step}</Tag>}</td><td className="n">{num(s.added ?? 0)}</td><td className="n">{num(s.filled ?? 0)}</td><td className="n">{num(s.phones ?? 0)}</td><td className="n">{num(s.closed ?? 0)}</td><td className="n">{num(s.missing ?? 0)}</td></tr>)}</tbody></table></Wide></Card>
      <Card title={`Every change${q.sheet ? ` in ${x.sheets.find((s: any) => s.id === q.sheet)?.name ?? 'this sheet'}` : ''}`} text={x.count > x.changes.length ? `Showing ${num(x.changes.length)} of ${num(x.count)}. Download the report for all of them.` : `${num(x.count)} ${x.count === 1 ? 'change' : 'changes'}.`}>
        <div className="chips" style={{ marginBottom: 12 }}><button className="chip" aria-pressed={!q.kind} onClick={() => put({ kind: null })}>Everything</button>{x.kinds.map((k: any) => <button key={k.key} className="chip" aria-pressed={q.kind === k.key} onClick={() => put({ kind: k.key })}>{`${k.k} (${num(k.n)})`}</button>)}{q.sheet && <button className="chip" onClick={() => put({ sheet: null })}>Every sheet</button>}</div>
        {!x.changes.length ? <Empty title={live ? 'Nothing yet' : 'Nothing new'} text={live ? 'Changes show up here as each sheet finishes.' : 'This update found nothing to add.'} />
          : <Wide><table><thead><tr><th>Business</th><th>Sheet</th><th>What happened</th><th>New details</th></tr></thead><tbody>{x.changes.map((c: any, i: number) => <tr key={i}><td className="lead-cell"><A to={`/data/${c.sheet_id}?lead=${c.lead_id}`}>{c.business}</A></td><td>{c.sheet}</td><td><Tag tone={KIND_TONE[c.kind] ?? 'info'}>{c.what}</Tag></td><td>{c.fields.length ? c.fields.map((f: any) => <div key={f.k}><span className="soft">{f.k}: </span>{f.v}</div>) : <span className="faint">None</span>}</td></tr>)}</tbody></table></Wide>}
      </Card>
    </div></> }}</Load></div>
}
