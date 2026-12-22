// The three levels of the Nigerian team and what each one may see about the others.
import { one } from './db.ts'
import { isAdmin, part, partChosen, type Actor } from './auth.ts'

const RANK: Record<string, number> = { Agent: 1, Commander: 2, Executive: 3 }
/** Admins rank above every level. People without a level rank 0. */
export const tierOf = (a: Actor) => (isAdmin(a) ? 9 : a.staffId ? RANK[one('SELECT tier FROM staff WHERE id=?', a.staffId)?.tier ?? ''] ?? 0 : 0)
/** Executives see every salary and home address. Commanders see the salaries of agents and of people with no level. Everybody sees their own. What an admin chose for somebody under "Salary and bank details" comes before their level. People who see everybody's payments and have no level see every salary but an executive's. */
export function sees(a: Actor, row: { id: string; tier?: string | null }, mine = tierOf(a)) {
  const own = !!a.staffId && a.staffId === row.id, t = RANK[row.tier ?? ''] ?? 0, chosen = isAdmin(a) ? 0 : partChosen(a, 'staff.pay')
  return { pay: own || (chosen !== 1 && (mine >= 3 || (mine === 2 && t <= 1) || (t < 3 && (chosen >= 2 || (mine === 0 && part(a, 'staff.pay') >= 2))))), home: own || mine >= 3 }
}
