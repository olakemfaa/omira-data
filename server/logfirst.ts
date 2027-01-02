// An appointment setter cannot call the next business until the call before it has a result that they chose themselves.
// This holds for the auto dialer, the manual dialer and every Call button. Calls from before the rule began are not held against anybody.
import { AppError } from './config.ts'
import { now, one, saveSetting, setting } from './db.ts'
import type { Actor } from './auth.ts'

export const mustLog = (a: { role?: string } | null | undefined) => a?.role === 'setter'
/** When the rule began. It is written down once, the first time it is needed or when the app starts. */
export function startLogFirst() { let t = setting<string | null>('log_first_from', null); if (!t) saveSetting('log_first_from', t = now()); return t }
const from = startLogFirst
/** The oldest finished call of this person without a result. The call on the auto dialer's own screen is not one of them: that screen asks for it. */
export const unlogged = (a: Actor) => !mustLog(a) ? null : one(`SELECT c.* FROM calls c WHERE c.user_id=? AND c.deleted_at IS NULL AND c.confirmed_at IS NULL AND c.ended_at IS NOT NULL AND c.direction='Outbound' AND c.provider<>'upload' AND c.started_at>=? AND (c.zoom_recovery IS NULL OR c.zoom_recovery='resolved') AND NOT EXISTS (SELECT 1 FROM dial_sessions s WHERE s.call_id=c.id AND s.ended_at IS NULL) ORDER BY c.started_at LIMIT 1`, a.userId, from()) ?? null
export function logFirst(a: Actor) { const c = unlogged(a); if (c) throw new AppError(409, 'log_first', `Log the result of your call with ${c.title || c.number} first. Then you can go on.`) }
/** True for a call whose result only the setter who made it may choose, so nothing files it on its own. */
export const theirsToLog = (c: any) => !!c?.user_id && !c.confirmed_at && c.direction === 'Outbound' && c.started_at >= from() && mustLog(one('SELECT role FROM users WHERE id=?', c.user_id) as any)
