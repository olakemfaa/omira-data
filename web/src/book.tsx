// icL Digital Services' client book and proposals: one list per service (websites, ads, virtual assistants), each with its own numbers and charts.
import { can, isIcl, num, qs, useGet, useParams, usd } from './lib.ts'
import { Figures, Tabs } from './ui.tsx'
import { Bars, ChartCard, Columns, Ring } from './charts.tsx'
import { Records } from './records.tsx'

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
    <Figures items={[{ label: 'Waiting on decision', value: num(x.waiting), note: x.late ? `${num(x.late)} past the date they gave` : 'Met, no answer yet' }, { label: 'Open', value: num(x.open), note: `${usd(x.open_monthly)} a month, ${usd(x.open_once)} one-time` }, { label: 'Won', value: num(x.won), note: `${usd(x.won_monthly)} a month, ${usd(x.won_once)} one-time` }, { label: 'Win rate', value: x.rate === null ? 'None yet' : `${x.rate}%`, note: `${num(x.won)} won, ${num(x.lost)} lost` }, { label: 'Proposals', value: num(x.n) }]} />
    {x.n > 0 && <div className="cols">
      <ChartCard className="s6" title="Where they stand" head={['Status', 'Proposals', 'Value']} rows={x.statuses.map((r: any) => [r.k, num(r.n), usd(r.total)])}><Bars pct={false} max={8} rows={x.statuses.map((r: any) => ({ k: r.k, n: r.n }))} /></ChartCard>
      {x.months.length > 0 && <ChartCard className="s6" title="Proposals by month" head={['Month', 'Proposals', 'Won']} rows={x.months.map((r: any) => [r.k, num(r.n), num(r.total)])}><Columns rows={x.months.map((r: any) => ({ k: r.k, n: r.n }))} /></ChartCard>}
      {x.services.length > 1 && <ChartCard className="s6" title="By service" head={['Service', 'Proposals', 'Won']} rows={x.services.map((r: any) => [r.k, num(r.n), num(r.total)])}><Ring rows={x.services.map((r: any) => ({ k: r.k, n: r.n }))} label="proposals" /></ChartCard>}
    </div>}
  </div>
}

/** Clients: in icL, website clients and ads clients each have their own list. */
export function Clients({ id }: { id?: string }) {
  const [q] = useParams()
  if (!isIcl()) return <Records key="clients" resource="clients" id={id} />
  const s = shown(q), tab = CLIENT_TABS.find(([k]) => k === s) ?? CLIENT_TABS[2]!
  return <Records key={`clients-${s}`} resource="clients" id={id} title={tab[1]} text={tab[2]} defaults={{ 'f.service': 'Website' }} head={<><Tabs tabs={CLIENT_TABS.map(([k, t]) => [to('/r/clients', k), t])} at={to('/r/clients', tab[0])} /><ClientNumbers service={s} /></>} />
}

/** Proposals: in icL, one list for people waiting on a decision, then one per service. */
export function Proposals({ id }: { id?: string }) {
  const [q] = useParams()
  if (!isIcl()) return <Records key="proposals" resource="proposals" id={id} />
  const s = bare(q) ? 'wait' : q.all ? '' : q['f.status'] === 'Waiting on decision' && !q['f.service'] ? 'wait' : q['f.service'] ?? '', tab = PROPOSAL_TABS.find(([k]) => k === s) ?? PROPOSAL_TABS[4]!
  return <Records key={`proposals-${s}`} resource="proposals" id={id} title={tab[0] && tab[0] !== 'wait' ? `${tab[1]} proposals` : tab[1]} text={tab[2]} defaults={{ 'f.status': 'Waiting on decision' }} head={<><Tabs tabs={PROPOSAL_TABS.map(([k, t]) => [to('/r/proposals', k), t])} at={to('/r/proposals', tab[0])} /><ProposalNumbers service={s === 'wait' ? '' : s} /></>} />
}
