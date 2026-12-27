// What the coming months could look like, starting from today's clients, fees, pay and expenses. Estimates, never results.
import { useMemo, useState } from 'react'
import { RotateCcw, Save, Trash2 } from 'lucide-react'
import { api, day, monthName, ngn, num, stale, useAct, useGet, usePage, usd } from './lib.ts'
import { Alert, Button, Card, Confirm, Dialog, Figures, Head, Icon, Load, Seg, Text, Wide } from './ui.tsx'
import { ChartCard, Line } from './charts.tsx'
import { breakEven, neededFor, project, type Line as Row, type Plan } from '../../shared/projection.ts'

type Key = 'pace' | 'least' | 'ideal'
const COLOR: Record<Key, string> = { pace: 'var(--c1)', least: 'var(--c2)', ideal: 'var(--c4)' }
const FIELDS: { k: keyof Plan; label: string; unit: 'usd' | 'ngn' | '%' | ''; step?: string }[] = [
  { k: 'clients', label: 'Clients to start with', unit: '' }, { k: 'fee', label: 'Each client pays a month', unit: 'usd' }, { k: 'vaNgn', label: 'Assistant pay for each client', unit: 'ngn' }, { k: 'teamNgn', label: 'Team pay without a client', unit: 'ngn' },
  { k: 'other', label: 'Other costs a month', unit: 'usd' }, { k: 'winNgn', label: 'Commission to win a client', unit: 'ngn' }, { k: 'leavePct', label: 'Clients who leave each month', unit: '%', step: '0.1' }, { k: 'feePct', label: 'Card and transfer fees', unit: '%', step: '0.1' }, { k: 'rate', label: 'Naira for one dollar', unit: 'ngn' }]
const whole = (n: number) => usd(Math.round(n)), last = <T,>(l: T[]) => l[l.length - 1]!, one = (n: number) => num(Math.round(n * 10) / 10)

export function Projections() {
  usePage('Projections'); const d = useGet<any>('/api/projections')
  return <div className="page"><Head title="Projections" text="What the coming months could look like, starting from today's numbers. These are estimates, not results." /><Load of={d}>{(x) => <Board key={x.month} x={x} />}</Load></div>
}
function Board({ x }: { x: any }) {
  const start = (p: Plan) => Object.fromEntries(FIELDS.map((f) => [f.k, String(p[f.k])])) as Record<string, string>
  const [typed, setTyped] = useState<Record<string, string>>({}), [pace, setPace] = useState<Record<Key, string>>({ pace: String(x.pace), least: String(x.plans.least), ideal: String(x.plans.ideal) }), [at, setAt] = useState<Key>(x.pace > 0 ? 'pace' : 'least'), [months, setMonths] = useState<'6' | '12' | '24'>('12'), [save, setSave] = useState(false)
  const shown: Record<string, string> = { ...start(x.plan), ...typed }, own = Object.keys(typed).length > 0, n = Number(months)
  const plan = useMemo(() => ({ ...x.plan, ...Object.fromEntries(Object.entries(typed).map(([k, v]) => [k, Math.max(0, Number(v) || 0)])) }) as Plan, [x.plan, typed])
  const NAMES: [Key, string, string][] = [['pace', 'Current pace', 'The average of the last 3 full months'], ['least', 'Minimum plan', 'Your target of at least 3'], ['ideal', 'Ideal plan', 'Your ideal of 4']]
  const all = useMemo(() => Object.fromEntries(NAMES.map(([k]) => [k, project(plan, Math.max(0, Number(pace[k]) || 0), n, x.costs)])) as Record<Key, Row[]>, [plan, pace, n, x.costs])
  const R = all[at], keys = R.map((r) => r.month), usual = Number(x.costs[plan.first] ?? 0), even = breakEven(plan, usual), need = neededFor(plan, x.goal.target, x.goal.last), name = NAMES.find(([k]) => k === at)![1], end = last(R), plus = R.find((r) => r.profit > 0)
  const each = plan.rate > 0 ? plan.fee * (1 - plan.feePct / 100) - plan.vaNgn / plan.rate : 0
  return <div className="stack proj">
    {!plan.rate && <Alert tone="warn">There is no naira rate yet, so pay counts as zero. Type a rate under What this assumes.</Alert>}
    <Figures items={[
      { label: 'Clients to break even', value: even === null ? 'Not possible' : num(even), note: even === null ? 'Each client costs as much as they pay' : `${num(plan.clients)} now. Each one leaves ${whole(each)} a month` },
      need !== null && { label: `New clients a month for ${num(x.goal.target)}`, value: one(need), note: `To reach the goal by ${x.goal.by}` },
      { label: `Left in ${monthName(end.month)}`, value: whole(end.profit), note: `${name}: ${one(end.clients)} clients` },
      { label: `Left over ${n} months`, value: whole(end.total), note: plus ? `First month above zero: ${monthName(plus.month)}` : 'No month above zero in this time' }]} />
    <Card title="Three ways it could go" text="Change how many new clients each one brings in. Press a name to see it below." acts={<Seg label="How far ahead" value={months} options={[['6', '6 months'], ['12', '12 months'], ['24', '24 months']]} onChange={setMonths} />}>
      <div className="proj-ways">{NAMES.map(([k, t, why]) => { const e = last(all[k]); return <section key={k} className={k === at ? 'on' : ''}><button type="button" aria-pressed={k === at} onClick={() => setAt(k)}><i style={{ background: COLOR[k] }} />{t}</button><Text label="New clients a month" type="number" inputMode="decimal" min={0} max={500} step="0.1" value={pace[k]} onChange={(v) => setPace((o) => ({ ...o, [k]: v }))} help={why} /><dl><div><dt>Clients by {monthName(e.month)}</dt><dd>{one(e.clients)}</dd></div><div><dt>Revenue that month</dt><dd>{whole(e.revenue)}</dd></div><div><dt>Labor cost</dt><dd>{whole(e.labor)}</dd></div><div><dt>Expenses</dt><dd>{whole(e.expenses)}</dd></div><div className="net"><dt>Left that month</dt><dd className={e.profit < 0 ? 'down' : ''}>{whole(e.profit)}</dd></div><div><dt>Left over {n} months</dt><dd className={e.total < 0 ? 'down' : ''}>{whole(e.total)}</dd></div></dl></section> })}</div>
    </Card>
    <div className="cols">
      <ChartCard className="s6" title="Left each month" text="Revenue minus labor cost and expenses." head={['Month', ...NAMES.map((v) => v[1])]} rows={keys.map((m, i) => [monthName(m), ...NAMES.map(([k]) => whole(all[k][i]!.profit))])}><Line u="usd" keys={keys} series={NAMES.map(([k, t]) => ({ name: t, color: COLOR[k], values: all[k].map((r) => r.profit) }))} /></ChartCard>
      <ChartCard className="s6" title="Clients" text={`The dotted line is the goal of ${x.goal.target}.`} head={['Month', ...NAMES.map((v) => v[1])]} rows={keys.map((m, i) => [monthName(m), ...NAMES.map(([k]) => one(all[k][i]!.clients))])}><Line goal={x.goal.target} keys={keys} series={NAMES.map(([k, t]) => ({ name: t, color: COLOR[k], values: all[k].map((r) => Math.round(r.clients * 10) / 10) }))} /></ChartCard>
      <ChartCard className="s12" title={`${name}: money in and out`} head={['Month', 'Revenue', 'Labor cost', 'Expenses']} rows={R.map((r) => [monthName(r.month), whole(r.revenue), whole(r.labor), whole(r.expenses)])}><Line u="usd" keys={keys} series={[{ name: 'Revenue', color: 'var(--c4)', values: R.map((r) => r.revenue) }, { name: 'Labor cost', color: 'var(--c3)', values: R.map((r) => r.labor) }, { name: 'Expenses', color: 'var(--c5)', values: R.map((r) => r.expenses) }]} /></ChartCard>
    </div>
    <Card title="What this assumes" text="Filled in from the app today. Change any number to see what happens. Nothing here changes your records." acts={own ? <Button size="small" icon={RotateCcw} onClick={() => setTyped({})}>Use today's numbers</Button> : undefined}>
      <div className="grid3">{FIELDS.map((f) => { const v = Number(shown[f.k]) || 0; return <Text key={f.k} label={f.label + (f.unit === 'usd' ? ' ($)' : f.unit === 'ngn' && f.k !== 'rate' ? ' (₦)' : f.unit === '%' ? ' (%)' : '')} type="number" inputMode="decimal" min={0} step={f.step ?? 'any'} value={shown[f.k]!} onChange={(t) => setTyped((o) => ({ ...o, [f.k]: t }))} help={<>{f.unit === 'ngn' && f.k !== 'rate' && plan.rate > 0 ? `${whole(v / plan.rate)}. ` : ''}{typed[f.k] !== undefined ? 'You changed this.' : x.told[f.k]}</>} /> })}</div>
      <p className="faint mt">Your listed expenses are added on top: {whole(usual)} in {monthName(plan.first)}. A client who starts or leaves counts for half of that month.{x.noPay ? ` ${num(x.noPay)} on the team ${x.noPay === 1 ? 'has' : 'have'} no salary filled in, so they count as zero.` : ''}</p>
    </Card>
    <Card flush title={`${name}, month by month`} acts={x.change ? <Button size="small" kind="main" icon={Save} onClick={() => setSave(true)}>Save this projection</Button> : undefined}><Wide><table><thead><tr><th>Month</th><th className="n">New</th><th className="n">Leave</th><th className="n">Clients</th><th className="n">Revenue</th><th className="n">Labor cost</th><th className="n">In naira</th><th className="n">Expenses</th><th className="n">Left</th><th className="n">Added up</th></tr></thead><tbody>{R.map((r) => <tr key={r.month}><td className="lead-cell">{monthName(r.month)}</td><td className="n">{one(r.won)}</td><td className="n">{one(r.lost)}</td><td className="n">{one(r.clients)}</td><td className="n">{whole(r.revenue)}</td><td className="n">{whole(r.labor)}</td><td className="n">{ngn(Math.round(r.labor * plan.rate))}</td><td className="n">{whole(r.expenses)}</td><td className={`n ${r.profit < 0 ? 'down' : ''}`}><b>{whole(r.profit)}</b></td><td className={`n ${r.total < 0 ? 'down' : ''}`}>{whole(r.total)}</td></tr>)}</tbody></table></Wide></Card>
    <Kept x={x} />
    {save && <Keep name={name} body={{ won: Math.max(0, Number(pace[at]) || 0), months: n, plan }} onClose={() => setSave(false)} />}
  </div>
}
function Keep({ name, body, onClose }: { name: string; body: any; onClose: () => void }) {
  const [v, setV] = useState(name), [busy, act] = useAct()
  return <Dialog title="Save this projection" text="It keeps today's estimate, so you can lay the real results beside it as the months pass." onClose={onClose} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="main" busy={busy} disabled={!v.trim()} onClick={() => act(async () => { await api('POST', '/api/projections', { name: v.trim(), ...body }); stale('/api/projections'); onClose() }, 'Projection saved')}>Save</Button></>}><Text label="Name" value={v} onChange={setV} maxLength={60} autoFocus /></Dialog>
}
/** Saved projections beside what really happened. The month we are in is not finished, so it is marked. */
function Kept({ x }: { x: any }) {
  const L = x.saved as any[], [id, setId] = useState(''), [gone, setGone] = useState<any>(null), s = L.find((v) => v.id === id) ?? L[0]; if (!s) return <Card title="Saved projections"><p className="soft">None yet. Save one above, and the real results show beside it month by month.</p></Card>
  const real = new Map((x.results as any[]).map((t) => [t.month, t])), rows = (s.rows as Row[]).map((r) => ({ r, t: r.month <= x.month ? real.get(r.month) : undefined })), pair = (a: number, b: number | undefined) => <>{b === undefined ? '' : whole(b)}<small className="faint"> {whole(a)}</small></>
  return <Card flush title="Saved projections" text={`Saved ${day(s.at)} by ${s.by}, with ${one(s.won)} new clients a month. The real result comes first, then what was expected.`} acts={<>{L.length > 1 && <Seg label="Saved projection" value={s.id} options={L.slice(0, 4).map((v) => [v.id, v.name])} onChange={setId} />}{x.change && <Icon icon={Trash2} label={`Delete ${s.name}`} onClick={() => setGone(s)} />}</>}>
    <div style={{ padding: '0 20px 12px' }}><Line u="usd" keys={rows.map((v) => v.r.month)} series={[{ name: 'Expected left', color: 'var(--c1)', values: rows.map((v) => v.r.profit) }, { name: 'Really left', color: 'var(--c4)', values: rows.map((v) => v.t?.profit ?? null) }]} /></div>
    <Wide><table><thead><tr><th>Month</th><th className="n">Clients</th><th className="n">Collected</th><th className="n">Labor cost</th><th className="n">Expenses</th><th className="n">Left</th></tr></thead><tbody>{rows.map(({ r, t }) => <tr key={r.month}><td className="lead-cell">{monthName(r.month)}{r.month === x.month ? ' so far' : ''}</td><td className="n">{t ? num(t.clients) : ''}<small className="faint"> {one(r.clients)}</small></td><td className="n">{pair(r.revenue, t?.collected)}</td><td className="n">{pair(r.labor, t?.payroll)}</td><td className="n">{pair(r.expenses, t?.expenses)}</td><td className="n">{pair(r.profit, t?.profit)}</td></tr>)}</tbody></table></Wide>
    {gone && <Confirm title={`Delete ${gone.name}?`} text="The saved estimate goes for good. Your records stay as they are." yes="Delete" risk onClose={() => setGone(null)} onYes={async () => { await api('DELETE', `/api/projections/${gone.id}`); stale('/api/projections'); setGone(null); setId('') }} />}
  </Card>
}
