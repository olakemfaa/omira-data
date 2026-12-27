// The first card on Business numbers: revenue and labor cost fill in by themselves, and expenses are added right here.
import { useState, type FormEvent, type ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { api, can, monthName, ngn, num, stale, useAct, usd } from './lib.ts'
import { A, Button, Card, Seg, Text } from './ui.tsx'
import { Detail } from './records.tsx'

export const moneyChanged = () => stale('/api/business', '/api/projections', '/api/dashboard', '/api/r/expenses', '/api/stats')
const whole = (n: number) => usd(Math.round(n))
export function MonthMoney({ b }: { b: any }) {
  const x = b.thisMonth, now = b.trend[b.trend.length - 1], [open, setOpen] = useState<string | null>(null), L = x.labor, list = (x.list ?? []) as any[], rate = b.fx?.rate, naira = (v: number) => (rate ? ngn(Math.round(v * rate)) : '')
  const usual = b.mrr - b.payroll - x.costs, parts = L ? [[L.team, 'Office team'], [L.clients, 'Assistants with clients'], [L.waiting, 'Assistants waiting for a client']].filter(([v]) => (v as number) > 0) as [number, string][] : []
  const row = (name: ReactNode, a: ReactNode, c: ReactNode, cls = '') => <tr className={cls}><th scope="row">{name}</th><td>{a}</td><td>{c}</td></tr>
  return <Card title="Money this month" text="Revenue and labor cost fill in by themselves. Add anything else the business pays for." className="mm">
    <table><thead><tr><th scope="col"><span className="sr">Line</span></th><th scope="col">Every month</th><th scope="col">{monthName(x.month).split(' ')[0]} so far</th></tr></thead>
      <tbody>
        {row(<><A to="/r/clients?f.status=Active">Revenue</A><small>{b.clients.active ? `Fees from ${num(b.clients.active)} active ${b.clients.active === 1 ? 'client' : 'clients'}, and what has arrived` : 'Fills in when a client is marked Active with a monthly fee'}</small></>, whole(b.mrr), whole(now.collected), 'sum')}
        {row(<><A to="/r/staff_payments">Labor cost</A><small>Salaries on the team pages, and what has been sent</small></>, <>{whole(b.payroll)}<small>{naira(b.payroll)}</small></>, <>{whole(now.payroll)}<small>{now.payroll ? naira(now.payroll) : ''}</small></>, 'sum')}
        {parts.length > 1 && parts.map(([v, t]) => <tr key={t} className="part"><th scope="row">{t}</th><td>{whole(v)}</td><td /></tr>)}
        {row(<><A to="/r/expenses">Expenses</A><small>Costs you add, company work and processing fees</small></>, whole(x.costs), whole(now.expenses), 'sum')}
        {list.map((e) => <tr key={e.id} className="part"><th scope="row"><button type="button" className="link" onClick={() => setOpen(e.id)}>{e.name}</button></th><td>{e.repeats ? usd(e.amount) : ''}</td><td>{usd(e.amount)}</td></tr>)}
        {x.companyWork > 0 && <tr className="part"><th scope="row"><A to="/r/staff_payments?f.category=Company%20work">Company work, from the payment tracker</A></th><td /><td>{usd(x.companyWork)}</td></tr>}
        {x.fees > 0 && <tr className="part"><th scope="row">Processing fees</th><td /><td>{usd(x.fees)}</td></tr>}
        {row('Left', <b className={usual < 0 ? 'down' : ''}>{whole(usual)}</b>, <b className={now.profit < 0 ? 'down' : ''}>{whole(now.profit)}</b>, 'sum end')}
      </tbody></table>
    {x.noFee > 0 && <p className="soft">{x.noFee === 1 ? '1 active client has' : `${num(x.noFee)} active clients have`} no monthly fee filled in, so revenue is too low.</p>}
    {can('expenses', 3) && <AddExpense month={x.month} />}
    {open && <Detail resource="expenses" id={open} onClose={() => { setOpen(null); moneyChanged() }} />}
  </Card>
}
function AddExpense({ month }: { month: string }) {
  const [name, setName] = useState(''), [amount, setAmount] = useState(''), [how, setHow] = useState<'every' | 'once'>('every'), [busy, act] = useAct(), ready = !!name.trim() && Number(amount) > 0
  const send = (e: FormEvent) => { e.preventDefault(); if (ready) act(async () => { await api('POST', '/api/r/expenses', { name: name.trim(), amount: Number(amount), month, repeats: how === 'every' }); setName(''); setAmount(''); moneyChanged() }, 'Expense added') }
  return <form className="mm-add" onSubmit={send}><Text label="Add an expense" placeholder="Software, phone lines, ads" value={name} onChange={setName} maxLength={120} /><Text label="Dollars" type="number" inputMode="decimal" min={0} step="0.01" value={amount} onChange={setAmount} /><div className="mm-how"><Seg label="How often" value={how} options={[['every', 'Every month'], ['once', 'Just this month']]} onChange={setHow} /><Button kind="main" type="submit" icon={Plus} busy={busy} disabled={!ready}>Add</Button></div><p className="faint">Leave salaries out. They are already in labor cost.</p></form>
}
