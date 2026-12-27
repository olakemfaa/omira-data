// Where the projections start: today's clients, fees, pay and costs, each with a note that says where it came from.
// Saved projections keep their own rows, so real results can be laid beside what was expected.
import { z } from 'zod'
import { AppError, denied, notFound } from './config.ts'
import { count, now, one, saveSetting, setting, uuid } from './db.ts'
import { level, part, type Actor } from './auth.ts'
import type { Route } from './http.ts'
import { rate } from './rules.ts'
import { payRules } from './setters.ts'
import { business, laborNow, plannedCosts } from './stats.ts'
import { month } from './time.ts'
import { price, USUAL_WAGE } from '../shared/desk.ts'
import { GOAL, nextMonth, PLANS, project, type Costs, type Plan } from '../shared/projection.ts'

const KEEP = 20, round = (n: number) => Math.round(n * 100) / 100
type Saved = { id: string; name: string; at: string; by: string; won: number; months: number; plan: Plan; rows: ReturnType<typeof project> }

function base(a: Actor) {
  const b: any = business(a), T = b.trend as any[], m = month(), fx = rate().rate ?? 0, L = laborNow(), pay = payRules(), full = T.slice(-4, -1), told: Record<string, string> = {}, avg = (k: string) => full.reduce((n, t) => n + Number(t[k] ?? 0), 0) / 3
  const withFee = b.perClient.filter((c: any) => c.status === 'Active' && c.revenue > 0).length, real = withFee > 0, list = price(160), wages = { ...USUAL_WAGE, ...setting<Partial<typeof USUAL_WAGE>>('va_wage', {}) }
  const fee = real ? round(b.mrr / withFee) : list.total; told.fee = real ? `The average of ${withFee} active ${withFee === 1 ? 'client' : 'clients'}.` : `From your price list: 160 hours at $${list.rate}. No active client has a fee yet.`
  const vaReal = real && L.clients > 0, vaNgn = Math.round(vaReal ? (L.clients * fx) / Math.max(1, b.clients.active) : wages.full * 160); told.vaNgn = vaReal ? 'What the assistants with clients earn now, for each client.' : `The usual wage: 160 hours at ₦${wages.full.toLocaleString('en-US')}.`
  const teamNgn = Math.round((L.team + L.waiting) * fx); told.teamNgn = L.waiting ? `Everybody on salary without a client. It includes ${L.waitingN} ${L.waitingN === 1 ? 'assistant who is' : 'assistants who are'} waiting for one.` : 'Everybody on salary who does not work for a client.'
  const since = nextMonth(m, -3) + '-01', held = count("SELECT COUNT(*) n FROM meetings WHERE deleted_at IS NULL AND status='Held' AND starts_at>=? AND starts_at<?", since, m + '-01'), won = full.reduce((n, t) => n + t.newClients, 0), each = won ? Math.max(1, held / won) : 1, winNgn = Math.round(each * (pay.setter + pay.leader))
  told.winNgn = won ? `Commission for ${round(each)} held ${each === 1 ? 'meeting' : 'meetings'}, the average for each client you won in the last 3 months.` : `Commission for one held meeting. Raise it if it takes several meetings to win a client.`
  const lost = Number(one("SELECT COUNT(*) n FROM clients WHERE status='Ended' AND deleted_at IS NULL AND COALESCE(end_date, SUBSTR(updated_at,1,10))>=?", nextMonth(m, -6) + '-01')!.n), held6 = T.slice(-7, -1).reduce((n, t) => n + t.clients, 0), leavePct = held6 ? Math.round((lost / held6) * 1000) / 10 : 0
  told.leavePct = held6 ? `${lost} left in the last 6 months.` : 'No history yet, so it starts at 0. Try 5 to be careful.'
  const got = T.reduce((n, t) => n + t.collected, 0), fees = Number(one("SELECT COALESCE(SUM(fee),0) n FROM client_payments WHERE deleted_at IS NULL AND month>=?", T[0].month)!.n), feePct = got ? Math.round((fees / got) * 1000) / 10 : 0; told.feePct = got ? 'From the payments of the last 12 months.' : 'No payments yet, so it starts at 0.'
  const company = (x: string) => Number(one("SELECT COALESCE(SUM(amount_usd),0) n FROM staff_payments WHERE deleted_at IS NULL AND status IN ('Sent','Confirmed') AND category='Company work' AND COALESCE(period, SUBSTR(paid_on,1,7))=?", x)!.n), once = (x: string) => Number(one('SELECT COALESCE(SUM(amount),0) n FROM expenses WHERE deleted_at IS NULL AND COALESCE(repeats,0)=0 AND month=?', x)!.n), extra = full.map((t) => company(t.month) + once(t.month)), seen = extra.some((n) => n > 0), here = company(m) + once(m)
  const other = round(seen ? extra.reduce((x, y) => x + y, 0) / 3 : here); told.other = seen ? 'One-time costs and company work, averaged over the last 3 months.' : here ? 'One-time costs and company work this month so far.' : 'Nothing beside the expenses you listed.'
  told.clients = 'Active clients right now.'; told.rate = rate().rate ? 'The rate used across the app.' : 'There is no rate yet. Type the one you get.'
  const plan: Plan = { first: nextMonth(m), clients: b.clients.active, fee, vaNgn, teamNgn, winNgn, rate: round(fx), leavePct, feePct, other }, costs: Costs = Object.fromEntries(Array.from({ length: 24 }, (_x, i) => [nextMonth(m, i + 1), plannedCosts(nextMonth(m, i + 1))]))
  return { month: m, plan, told, costs, pace: Math.round(avg('newClients') * 10) / 10, plans: PLANS, goal: { ...GOAL, now: b.clients.active }, noFee: b.clients.active - withFee, noPay: L.noPay, results: T, saved: setting<Saved[]>('projections', []), change: level(a, 'ops_stats') >= 3 }
}
const open = (a: Actor) => { if (level(a, 'client_payments') < 2 || level(a, 'staff_payments') < 2 || part(a, 'business.projections') === 1) throw denied('Projections are not open to your account. Ask an admin.') }
const n = (max: number) => z.number().finite().min(0).max(max)
const PLAN = z.object({ first: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), clients: n(5000), fee: n(1e6), vaNgn: n(1e9), teamNgn: n(1e10), winNgn: n(1e9), rate: n(1e6), leavePct: n(100), feePct: n(100), other: n(1e7) })
export function projectionRoutes(route: Route) {
  route('GET', '/api/projections', { needs: ['ops_stats', 2] }, (a) => { open(a); return base(a) })
  route('POST', '/api/projections', { needs: ['ops_stats', 3], about: 'Saved a projection', body: z.object({ name: z.string().trim().min(1, 'Give it a name.').max(60), won: n(500), months: z.number().int().min(1).max(24), plan: PLAN }) }, (a, q) => {
    open(a); const { name, won, months, plan } = q.body, costs: Costs = Object.fromEntries(Array.from({ length: months }, (_x, i) => [nextMonth(plan.first, i), plannedCosts(nextMonth(plan.first, i))])), row: Saved = { id: uuid(), name, at: now(), by: a.name, won, months, plan, rows: project(plan, won, months, costs) }
    const kept = setting<Saved[]>('projections', []); if (kept.length >= KEEP) throw new AppError(422, 'full', `There are already ${KEEP} saved projections. Delete one you no longer need first.`)
    saveSetting('projections', [row, ...kept]); q.note({ target: name }); return { id: row.id }
  })
  route('DELETE', '/api/projections/:id', { needs: ['ops_stats', 3], about: 'Deleted a saved projection' }, (a, q) => { open(a); const L = setting<Saved[]>('projections', []), x = L.find((s) => s.id === q.params.id); if (!x) throw notFound('That projection'); saveSetting('projections', L.filter((s) => s !== x)); q.note({ target: x.name }); return { ok: true } })
}
