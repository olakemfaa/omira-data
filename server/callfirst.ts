// A callback that is due belongs to the appointment setter who promised it until the call is made.
import { AppError } from './config.ts'
import { one } from './db.ts'
import { isAdmin, type Actor } from './auth.ts'
import { countsAsSetter, LEADER_BADGE } from '../shared/schema.ts'

/** Appointment setters and their leader cannot close what they still have to do. Admins and everybody else can. */
export function mustCall(a: Actor): boolean {
  if (isAdmin(a)) return false
  const s = one('SELECT job_title, badge FROM staff WHERE user_id=? AND deleted_at IS NULL', a.userId)
  return s?.badge === LEADER_BADGE || countsAsSetter(a.role, s?.job_title, s?.badge)
}
/** Stops a setter from finishing, postponing, giving away or deleting their own due callback without a call. `set` is null when it is deleted. */
export function callFirst(a: Actor, set: any | null, old: any | null) {
  if (!old || old.status !== 'Open' || old.deleted_at || old.owner_id !== a.userId || Date.parse(old.due_at) > Date.now()) return
  const away = set === null || ('status' in set && set.status !== 'Open') || ('due_at' in set && !(Date.parse(set.due_at) <= Date.parse(old.due_at))) || ('owner_id' in set && set.owner_id !== old.owner_id) || ('lead_id' in set && set.lead_id !== old.lead_id)
  if (!away || !mustCall(a)) return
  const l = one('SELECT phone_norm, do_not_call FROM leads WHERE id=? AND deleted_at IS NULL', old.lead_id ?? '-'); if (!l?.phone_norm || l.do_not_call) return
  if (one("SELECT 1 x FROM calls WHERE lead_id=? AND user_id=? AND direction='Outbound' AND deleted_at IS NULL AND (zoom_recovery IS NULL OR zoom_recovery='resolved') AND started_at>=?", old.lead_id, a.userId, new Date(Date.parse(old.due_at) - 12 * 36e5).toISOString())) return
  throw new AppError(409, 'call_first', 'Make the call first. The callback finishes by itself when the call has a result.')
}
