// What the coming months could look like. Plain sums, so the server and the page always agree. Every amount is in dollars unless its name says naira.

/** The client goal: 40 or more paying clients at the same time (raised from 35 on December 25, 2026). */
export const GOAL = { target: 40, by: 'December 2027', last: '2027-12' }
/** The two plans Ola set beside the current pace: at least 3 new clients a month, ideally 4. */
export const PLANS = { least: 3, ideal: 4 }

export type Plan = {
  /** The first month that is projected, as 2027-01. */ first: string
  clients: number
  /** What one client pays in a month. */ fee: number
  /** What the assistants of one client earn in a month, in naira. */ vaNgn: number
  /** Everybody who is paid whether or not there is a client, in naira a month. */ teamNgn: number
  /** Commission to win one client, in naira. */ winNgn: number
  /** Naira for one dollar. */ rate: number
  /** Clients who leave in a month, out of every 100. */ leavePct: number
  /** Card and transfer fees, as a share of what clients pay. */ feePct: number
  /** Costs beside the ones listed under Expenses. */ other: number
}
export type Costs = Record<string, number>
export type Line = { month: string; clients: number; won: number; lost: number; revenue: number; labor: number; expenses: number; profit: number; total: number }

export const nextMonth = (m: string, n = 1) => { const [y = 0, k = 1] = m.split('-').map(Number), t = y * 12 + (k - 1) + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}` }
export const monthsTo = (from: string, to: string) => { const at = (m: string) => { const [y = 0, k = 1] = m.split('-').map(Number); return y * 12 + k }; return at(to) - at(from) + 1 }
const cents = (n: number) => Math.round(n * 100) / 100

/** Month by month. Clients who start or leave count for half of that month, because they come and go all through it. */
export function project(p: Plan, won: number, months: number, costs: Costs = {}): Line[] {
  const out: Line[] = [], usd = (ngn: number) => (p.rate > 0 ? ngn / p.rate : 0); let clients = p.clients, total = 0
  for (let i = 0; i < months; i++) {
    const month = nextMonth(p.first, i), lost = (clients * p.leavePct) / 100, end = clients + won - lost, usual = (clients + end) / 2, revenue = usual * p.fee, labor = usual * usd(p.vaNgn) + usd(p.teamNgn) + won * usd(p.winNgn), expenses = (costs[month] ?? 0) + p.other + (revenue * p.feePct) / 100, profit = revenue - labor - expenses
    total += profit; clients = end
    out.push({ month, clients: cents(end), won, lost: cents(lost), revenue: cents(revenue), labor: cents(labor), expenses: cents(expenses), profit: cents(profit), total: cents(total) })
  }
  return out
}
/** Clients needed before a month stops losing money. Null when each client costs as much as they pay. */
export function breakEven(p: Plan, cost: number): number | null {
  if (!(p.rate > 0)) return null
  const each = p.fee * (1 - p.feePct / 100) - p.vaNgn / p.rate, fixed = p.teamNgn / p.rate + p.other + cost
  return each > 0 ? Math.ceil(fixed / each - 1e-9) : fixed > 0 ? null : 0
}
/** New clients a month that reach the goal in time, with the clients who leave on the way. */
export function neededFor(p: Plan, target: number, last: string): number | null {
  const k = monthsTo(p.first, last); if (k < 1) return null
  const stay = 1 - p.leavePct / 100, kept = p.clients * stay ** k, each = stay === 1 ? k : (1 - stay ** k) / (1 - stay)
  return Math.max(0, Math.ceil(((target - kept) / each) * 10 - 1e-9) / 10)
}
