import { AppError, log } from './config.ts'
import { now, all, one, update } from './db.ts'
import { phoneNorm } from './crud.ts'

// A sent attempt survives cancellation. "idle" clears the physical-line check,
// but its destination is still reserved until a matching provider end arrives.
export function recoveries(user:string) {
  return all(`SELECT id, number, provider_id, zoom_recovery, end_source FROM calls
    WHERE user_id=? AND provider='zoom' AND deleted_at IS NULL
    AND (zoom_recovery IN ('check','idle','ringing','active','recheck') OR end_source='person')`,user)
}
export function guardZoom(user:string, number:string) {
  for (const c of recoveries(user)) {
    if (c.zoom_recovery && c.zoom_recovery!=='idle')
      throw new AppError(409,'line','Check the previous line in the Omira phone before continuing.')
    if ((!c.provider_id || c.zoom_recovery==='idle') && phoneNorm(c.number)===phoneNorm(number))
      throw new AppError(409,'unresolved','This number has an unresolved Zoom attempt. Check its call history before redialing. You can call another number.')
  }
}
export function conflict(reason:string):never {
  log('warn','Zoom event held for review',{reason})
  throw new AppError(409,'zoom_conflict','Zoom could not uniquely match this call. Check the phone and confirm the line manually.')
}
export function zoomIdentity(c:any, providerId?:string) {
  if (!providerId || !c || c.provider==='ringcentral') return {}
  if ((c.provider_id && c.provider_id!==providerId) ||
      one('SELECT id FROM main.calls WHERE provider_id=? AND id<>? UNION ALL SELECT id FROM main.icl_calls WHERE provider_id=? AND id<>?',providerId,c.id,providerId,c.id)) conflict('provider ID already in use')
  if (!c.provider_id && recoveries(c.user_id).some(x=>x.id!==c.id && !x.provider_id && phoneNorm(x.number)===phoneNorm(c.number)))
    conflict('unresolved attempt at same destination')
  return { provider_id:providerId, provider:'zoom' }
}
export function cancelAttempt(c:any, unsent?:boolean) {
  if (c.provider==='zoom' && !unsent) {
    if (!c.zoom_recovery) update('calls',c.id,{zoom_recovery:'check'})
  } else update('calls',c.id,{deleted_at:now()})
}
export function personEnd(c:any) {
  if (c.provider!=='zoom') throw new AppError(409,'line','Check the current phone first.')
  if (c.ended_at) return {}
  const t=now()
  return {end_source:'person',zoom_checked_at:t,ended_at:t,seconds:null}
}
// A true end can correct a human estimate once. Never file an outcome or
// move the queue here. No answer time means the talk duration is unknown.
export function providerEnd(c:any,seconds?:number,end?:string) {
  if (c.deleted_at || (c.ended_at && c.end_source!=='person')) return
  const duration=seconds==null ? null : Math.max(0,Number(seconds)||0)
  const at=(end && Date.parse(end)) || (duration==null ? Date.now() : Date.parse(c.started_at)+duration*1000)
  update('calls',c.id,{ended_at:new Date(at).toISOString(), seconds:duration, end_source:'zoom',
    ...(c.zoom_recovery ? {zoom_recovery:'resolved'} : {})})
}
export function evidence(c:any, kind:string, providerId?:string) {
  if (c.provider!=='zoom' || (!c.zoom_recovery && !c.zoom_checked_at)) conflict('no recoverable line')
  if (kind==='idle') {
    if (!c.zoom_recovery || c.zoom_recovery==='resolved' || c.zoom_recovery==='idle') return
    if ((c.provider_id || undefined)!==providerId) conflict('line changed during verification')
    if (c.zoom_recovery==='recheck') update('calls',c.id,{zoom_recovery:null})
    else if (c.connected_at) update('calls',c.id,{...personEnd(c),zoom_recovery:null})
    else update('calls',c.id,{zoom_recovery:'idle',zoom_checked_at:now()})
    return
  }
  if (!providerId) conflict('missing provider ID')
  const identity=zoomIdentity(c,providerId)
  if (!c.provider_id && all(`SELECT number FROM calls WHERE id<>? AND user_id=? AND direction='Outbound'
    AND provider='zoom' AND provider_id IS NULL AND deleted_at IS NULL AND (started_at>=? OR ended_at IS NULL)`,c.id,c.user_id,c.started_at)
    .some(other=>phoneNorm(other.number)===phoneNorm(c.number)))
    conflict('possible redial')
  if (c.end_source==='zoom' || c.zoom_recovery==='resolved') return
  if (kind==='ended') {
    update('calls',c.id,identity)
    providerEnd(c,undefined,now())
  } else {
    const state=c.end_source==='person' ? 'recheck' : kind==='connected' || c.connected_at ? 'active' : 'ringing'
    update('calls',c.id,{...identity,zoom_recovery:state,...(kind==='connected' && !c.connected_at ? {connected_at:now()} : {})})
  }
}
