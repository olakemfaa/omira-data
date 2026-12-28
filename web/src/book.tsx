// icL Digital Services' client book and proposals: one list per service (websites, ads, virtual assistants), each with its own numbers and charts.
import { useRef } from 'react'
import { FileText, Paperclip } from 'lucide-react'
import { api, can, isIcl, monthName, num, profileUrl, qs, stale, useAct, useGet, useParams, useUser, usd } from './lib.ts'
import { openFile } from './peek.tsx'
import { Button, Figures, Tabs } from './ui.tsx'
import { Bars, ChartCard, Columns, Ring } from './charts.tsx'
import { Records } from './records.tsx'
import { ProposalNext } from './nextstep.tsx'
import { ProposalRecordings } from './talks.tsx'
import { ClientTeam } from './clientteam.tsx'

const year = (s?: string | null) => (s ? String(s).slice(0, 4) : null)
/** The service shown, from the address: f.service=Website, or every service. */
const bare = (q: Record<string, string>) => !Object.keys(q).some((k) => k.startsWith('f.') || k === 'q' || k === 'all')
const shown = (q: Record<string, string>) => (bare(q) ? 'Website' : q.all ? '' : q['f.service'] ?? '')

const CLIENT_TABS: [string, string, string][] = [['Website', 'Website clients', 'Every website we built or look after: who they are, what they paid and what we did.'], ['Ads', 'Ads clients', 'Every business we run ads for: their fee, their ad spend and the platforms.'], ['', 'All clients', 'Every client of icL Digital Services, whatever they bought.']]
const PROPOSAL_TABS: [string, string, string][] = [['wait', 'Waiting on decision', 'People you met who have not said yes or no yet. Keep the next step and the date they said they would decide.'], ['Website', 'Website', 'Website proposals.'], ['Ads', 'Ads', 'Ads proposals.'], ['Virtual assistant', 'Virtual assistant', 'Virtual assistant proposals.'], ['', 'All proposals', 'Every proposal, from draft to won or lost.']]
const to = (base: string, k: string) => (k === 'wait' ? `${base}?f.status=Waiting%20on%20decision` : k ? `${base}${qs({ 'f.service': k })}` : `${base}?all=1`)

function ClientNumbers({ service }: { service: string }) {
  const d = useGet<any>(can('clients', 2) ? `/api/book/clients${qs({ service: service || undefined })}` : null), x = d.data
  if (!x) return null
  return <div className="stack" style={{ marginBottom: 16 }}>
    <Figures items={[{ label: 'Clients', value: num(x.n), note: x.first ? `Since ${year(x.first)}` : undefined }, { label: 'Active now', value: num(x.active), note: `${num(x.ended)} ended` }, can('client_payments', 2) && { label: 'Paid us in total', value: usd(x.paid), note: x.n ? `${usd(Math.round(x.avg))} a client on average` : undefined }, can('client_payments', 2) && { label: 'Monthly from active clients', value: usd(x.monthly) }, can('client_payments', 2) && service !== 'Ads' && { label: 'One-time prices', value: usd(x.projects) }]} />
    {x.n > 0 && <div className="cols">
      {can('client_payments', 2) && x.top.length > 0 && <ChartCard className="s6" title="Paid the most" head={['Client', 'Paid']} rows={x.top.map((r: any) => [r.name, usd(r.total_paid)])}><Bars pct={false} u="usd" max={8} rows={x.top.map((r: any) => ({ k: r.name, n: r.total_paid }))} /></ChartCard>}
      <ChartCard className="s6" title="Where they stand" head={['Status', 'Clients']} rows={x.statuses.map((r: any) => [r.k, num(r.n)])}><Ring rows={x.statuses.map((r: any) => ({ k: r.k, n: r.n }))} label="clients" /></ChartCard>
      {x.years.length > 0 && <ChartCard className="s6" title="New clients by year" head={['Year', 'Clients', 'Paid']} rows={x.years.map((r: any) => [r.k, num(r.n), usd(r.total)])}><Columns rows={x.years.map((r: any) => ({ k: r.k, n: r.n }))} /></ChartCard>}
      <ChartCard className="s6" title="Type of business" head={['Industry', 'Clients', 'Paid']} rows={x.industries.map((r: any) => [r.k, num(r.n), usd(r.total)])}><Bars pct={false} max={8} rows={x.industries.map((r: any) => ({ k: r.k, n: r.n }))} /></ChartCard>
      {x.services.length > 1 && <ChartCard className="s6" title="By service" head={['Service', 'Clients', 'Paid']} rows={x.services.map((r: any) => [r.k, num(r.n), usd(r.total)])}><Ring rows={x.services.map((r: any) => ({ k: r.k, n: r.n }))} label="clients" /></ChartCard>}
    </div>}
  </div>
}

function ProposalNumbers({ service }: { service: string }) {
  const d = useGet<any>(can('proposals', 2) ? `/api/book/proposals${qs({ service: service || undefined })}` : null), x = d.data
  if (!x) return null
  return <div className="stack" style={{ marginBottom: 16 }}>
    <Figures items={[{ label: 'Monthly revenue in proposals', value: usd(x.pipe_monthly), note: `${num(x.pipe)} not won or lost yet` }, { label: `Quoted in ${monthName(x.month)}`, value: usd(x.month_monthly), note: `${num(x.month_n)} ${x.month_n === 1 ? 'proposal' : 'proposals'} a month${x.avg_monthly ? `, ${usd(x.avg_monthly)} on average` : ''}` }, { label: `Won in ${monthName(x.month)}`, value: usd(x.month_won_monthly), note: `${num(x.month_won)} won, a month` }, { label: 'Won, all time', value: usd(x.won_monthly), note: 'a month' }, { label: 'Lost', value: usd(x.lost_monthly), note: `${num(x.lost)} lost, a month` }]} />
    <Figures items={[{ label: 'Waiting on decision', value: num(x.waiting), note: x.late ? `${num(x.late)} past the date they gave` : 'Met, no answer yet' }, { label: 'Open', value: num(x.open), note: `${usd(x.open_monthly)} a month, ${usd(x.open_once)} one-time` }, { label: 'Won', value: num(x.won), note: `${usd(x.won_monthly)} a month, ${usd(x.won_once)} one-time` }, { label: 'Win rate', value: x.rate === null ? 'None yet' : `${x.rate}%`, note: `${num(x.won)} won, ${num(x.lost)} lost` }, { label: 'Proposals', value: num(x.n) }]} />
    {x.n > 0 && <div className="cols">
      <ChartCard className="s6" title="Where they stand" head={['Status', 'Proposals', 'Value']} rows={x.statuses.map((r: any) => [r.k, num(r.n), usd(r.total)])}><Bars pct={false} max={8} rows={x.statuses.map((r: any) => ({ k: r.k, n: r.n }))} /></ChartCard>
      {x.quoted?.length > 0 && <ChartCard className="s6" title="Monthly revenue quoted, by month" text="What we quoted each month, added up per month of service." head={['Month', 'Proposals', 'Quoted a month', 'Won a month']} rows={x.quoted.map((r: any) => [monthName(r.k), num(r.n), usd(r.quoted), usd(r.won)])}><Columns rows={x.quoted.map((r: any) => ({ k: r.k, n: r.quoted }))} /></ChartCard>}
      {x.biggest?.length > 0 && <ChartCard className="s6" title="Biggest open proposals" head={['Proposal', 'Status', 'A month', 'Decision by']} rows={x.biggest.map((r: any) => [r.name, r.status, usd(r.monthly), r.decision_by ?? ''])}><Bars pct={false} max={8} to={(k) => { const r = x.biggest.find((b: any) => b.name === k); return r ? `/r/proposals/${r.id}` : null }} rows={x.biggest.map((r: any) => ({ k: r.name, n: Number(r.monthly), value: usd(r.monthly) }))} /></ChartCard>}
      {x.months.length > 0 && <ChartCard className="s6" title="Proposals by month" head={['Month', 'Proposals', 'Won']} rows={x.months.map((r: any) => [r.k, num(r.n), num(r.total)])}><Columns rows={x.months.map((r: any) => ({ k: r.k, n: r.n }))} /></ChartCard>}
      {x.services.length > 1 && <ChartCard className="s6" title="By service" head={['Service', 'Proposals', 'Won']} rows={x.services.map((r: any) => [r.k, num(r.n), num(r.total)])}><Ring rows={x.services.map((r: any) => ({ k: r.k, n: r.n }))} label="proposals" /></ChartCard>}
    </div>}
  </div>
}

/** Clients: in icL, website clients and ads clients each have their own list. */
export function Clients({ id }: { id?: string }) {
  const [q] = useParams()
  if (!isIcl()) return <Records key="clients" resource="clients" id={id} extra={(row) => <ClientTeam row={row} />} />
  const s = shown(q), tab = CLIENT_TABS.find(([k]) => k === s) ?? CLIENT_TABS[2]!
  return <Records key={`clients-${s}`} resource="clients" id={id} title={tab[1]} text={tab[2]} defaults={{ 'f.service': 'Website' }} head={<><Tabs tabs={CLIENT_TABS.map(([k, t]) => [to('/r/clients', k), t])} at={to('/r/clients', tab[0])} /><ClientNumbers service={s} /></>} />
}

type Pdfs = Record<string, { id: string; name: string; count: number }>
/** The proposal's PDF: open it, or attach one. Shown as a column in the list and at the top of an open proposal. */
function ProposalPdf({ row, pdfs, done, big }: { row: any; pdfs?: Pdfs; done: () => void; big?: boolean }) {
  const me = useUser(), pick = useRef<HTMLInputElement>(null), [busy, act] = useAct(), pdf = pdfs?.[row.id], edit = can('proposals', 3) || (can('proposals', 1) && row.owner_id === me.id)
  const send = (f?: File) => f && act(async () => {
    if (!/\.pdf$/i.test(f.name)) throw Error('Choose a PDF file.')
    const d = new FormData(); d.append('file', f); await api('POST', `/api/r/proposals/${row.id}/files`, d); stale('/api/book/proposal-pdfs'); done()
  }, 'PDF attached')
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation()
  return <span className="row wrap" style={{ gap: 8 }} onClick={stop}>
    {pdf && <Button size="small" icon={FileText} onClick={() => openFile(`/api/files/${pdf.id}`, pdf.name)}>{big ? `Open ${pdf.name}` : 'Open PDF'}</Button>}
    {edit && <Button size="small" kind={pdf ? undefined : 'main'} icon={Paperclip} busy={busy} onClick={() => pick.current?.click()}>{pdf ? (big ? 'Attach a newer PDF' : 'Replace') : 'Attach PDF'}</Button>}
    {!pdf && !edit && <span className="faint">No PDF</span>}
    {big && pdf && pdf.count > 1 && <small className="soft">{pdf.count} PDFs on this proposal. Older ones are under Files.</small>}
    <input ref={pick} hidden type="file" accept="application/pdf,.pdf" aria-label="Proposal PDF" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void send(f) }} />
  </span>
}

/** Proposals: in icL, one list for people waiting on a decision, then one per service. Every proposal, in both businesses, has its PDF in a column. */
export function Proposals({ id }: { id?: string }) {
  const [q] = useParams(), pdfs = useGet<Pdfs>(can('proposals', 1) ? '/api/book/proposal-pdfs' : null, 60)
  const column = { label: 'Proposal PDF', cell: (row: any) => <ProposalPdf row={row} pdfs={pdfs.data} done={() => void pdfs.reload()} /> }
  const extra = (row: any, reload: () => void) => <><ProposalNext row={row} reload={reload} /><section className="card row wrap" style={{ gap: 12, alignItems: 'center' }}><b className="grow">Proposal PDF</b><ProposalPdf big row={row} pdfs={pdfs.data} done={() => { void pdfs.reload(); reload() }} /></section><ProposalRecordings row={row} reload={reload} /></>
  if (!isIcl()) return <Records key="proposals" resource="proposals" id={id} column={column} extra={extra} head={<ProposalNumbers service="" />} />
  const s = bare(q) ? 'wait' : q.all ? '' : q['f.status'] === 'Waiting on decision' && !q['f.service'] ? 'wait' : q['f.service'] ?? '', tab = PROPOSAL_TABS.find(([k]) => k === s) ?? PROPOSAL_TABS[4]!
  return <Records key={`proposals-${s}`} resource="proposals" id={id} column={column} extra={extra} title={tab[0] && tab[0] !== 'wait' ? `${tab[1]} proposals` : tab[1]} text={tab[2]} defaults={{ 'f.status': 'Waiting on decision' }} head={<><Tabs tabs={PROPOSAL_TABS.map(([k, t]) => [to('/r/proposals', k), t])} at={to('/r/proposals', tab[0])} /><ProposalNumbers service={s === 'wait' ? '' : s} /></>} />
}
