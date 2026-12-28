import { AppError, log } from './config.ts'
import { now, all, one, update, run } from './db.ts'
import { inIcl } from './workspace-db.ts'
import { phoneNorm } from './crud.ts'

// Line verification, permission to redial and provider identity are independent.
export function recoveries(user:string) {
  return all(`SELECT id, number, provider_id, zoom_recovery, end_source, started_at,
      (connected_at IS NULL AND file_id IS NULL AND media_url IS NULL AND provider_id IS NULL AND confirmed_at IS NULL) can_clear FROM calls
    WHERE user_id=? AND provider='zoom' AND deleted_at IS NULL
    AND (zoom_recovery IN ('check','idle','ringing','active','recheck') OR (end_source='person' AND zoom_cleared_at IS NULL))`,user)
}
export function guardZoom(user:string, number:string) {
  for (const c of recoveries(user)) {
    if (c.zoom_recovery && c.zoom_recovery!=='idle')
      throw new AppError(409,'line','Check the previous line in the Omira phone before continuing.')
    if ((!c.provider_id || c.zoom_recovery==='idle') && phoneNorm(c.number)===phoneNorm(number))
      throw new AppError(409,'unresolved','An earlier call to this number was never closed. Say how it ended, then call again.')
  }
  // An untimed Smart Embed event cannot distinguish a released attempt
  // from a redial. Use explicit controls for ten minutes after the
  // old attempt started, as long as its late events are accepted. Later calls to the number work as usual.
  return all("SELECT number FROM calls WHERE user_id=? AND zoom_cleared_at IS NOT NULL AND started_at>? AND provider_id IS NULL AND end_source<>'unsent'",user,new Date(Date.now()-600000).toISOString())
    .some(c=>phoneNorm(c.number)===phoneNorm(number))
}
// Include only identifiers already filed for this caller at this destination.
export function priorLines(c:any) {
  if(c?.provider!=='zoom' || c.provider_id) return []
  return all("SELECT number,provider_id FROM calls WHERE user_id=? AND provider='zoom' AND id<>? AND provider_id IS NOT NULL",c.user_id,c.id)
    .filter(x=>phoneNorm(x.number)===phoneNorm(c.number)).map(x=>x.provider_id)
}
export function holdZoom(key:string, id:string, reason:string, details:object) {
  run('INSERT OR IGNORE INTO main.zoom_holds(key,provider_id,at,reason,evidence) VALUES(?,?,?,?,?)',key,id,now(),reason,details)
}
export function conflict(reason:string):never {
  log('warn','Zoom event held for review',{reason})
  throw new AppError(409,'zoom_conflict','Zoom could not uniquely match this call. Check the phone and confirm the line manually.')
}
export function zoomIdentity(c:any, providerId?:string) {
  if(!c || !providerId) return {}
  if(c.provider==='ringcentral') {
    if(c.provider_id && c.provider_id!==providerId) conflict('different RingCentral line')
    return {}
  }
  if(!c.provider_id && (c.zoom_caution || c.zoom_cleared_at)) {
    holdZoom('embed:'+c.id+':'+providerId,providerId,'unverified redial',{attempt:c.id,workspace:inIcl()?'icl':'omira'})
    conflict('unverified redial')
  }
  if ((c.provider_id && c.provider_id!==providerId) ||
      one('SELECT id FROM main.calls WHERE provider_id=? AND id<>? UNION ALL SELECT id FROM main.icl_calls WHERE provider_id=? AND id<>?',providerId,c.id,providerId,c.id)) conflict('provider ID already in use')
  if (!c.provider_id && recoveries(c.user_id).some(x=>x.id!==c.id && !x.provider_id && phoneNorm(x.number)===phoneNorm(c.number)))
    conflict('unresolved attempt at same destination')
  return { provider_id:providerId, provider:'zoom' }
}
export function cancelAttempt(c:any, unsent?:boolean) {
  if (c.provider==='zoom' && !unsent) {
    if (!c.zoom_recovery) update('calls',c.id,{zoom_recovery:'check'})
  } else {
    const t=now()
    update('calls',c.id,{zoom_recovery:'not_placed',zoom_cleared_at:t,zoom_cleared_by:c.user_id,ended_at:t,end_source:'unsent'})
  }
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
  if (c.deleted_at || c.zoom_recovery==='not_placed') return
  if (c.ended_at && c.end_source!=='person') {
    if(c.end_source==='zoom' && c.seconds==null && seconds!=null && end && Date.parse(end)===Date.parse(c.ended_at))
      update('calls',c.id,{seconds})
    return
  }
  const duration=seconds==null ? null : Math.max(0,Number(seconds)||0)
  const at=(end && Date.parse(end)) || (duration==null ? Date.now() : Date.parse(c.started_at)+duration*1000)
  if(!Number.isFinite(at) || at<Date.parse(c.started_at)) conflict('invalid provider end')
  update('calls',c.id,{ended_at:new Date(at).toISOString(), seconds:duration, end_source:'zoom',
    ...(c.zoom_recovery ? {zoom_recovery:'resolved'} : {})})
}
export function evidence(c:any, kind:string, providerId?:string, details?:{eventType?:string;eventId?:string;dateTime?:string|number}) {
  if(kind==='disputed' && providerId && c.provider==='zoom') {
    holdZoom('dispute:'+JSON.stringify([c.id,providerId,details?.eventType,details?.eventId]),providerId,
      'conflicting browser identity',{attempt:c.id,eventType:details?.eventType,eventId:details?.eventId,dateTime:details?.dateTime})
    return
  }
  if (c.provider!=='zoom' || (!c.zoom_recovery && !c.zoom_checked_at)) conflict('no recoverable line')
  if(kind==='not_placed' || kind==='rang' || kind==='reviewed') {
    if(c.zoom_cleared_at) return
    const t=now(), audit={zoom_cleared_at:t,zoom_cleared_by:c.user_id}
    if(kind==='reviewed') {
      if(!c.ended_at || c.end_source!=='person' || c.zoom_recovery || c.provider_id) conflict('verify the ended call first')
      update('calls',c.id,audit)
      return
    }
    if(c.zoom_recovery!=='idle' || !c.zoom_checked_at || c.ended_at || c.connected_at || c.confirmed_at ||
      c.outcome || c.media_url || c.file_id || (c.provider_id || undefined)!==providerId ||
      (kind==='not_placed' && c.provider_id)) conflict('evidence changed, check the phone again')
    update('calls',c.id,{...audit,zoom_recovery:kind==='rang'?'resolved':'not_placed',
      end_source:kind==='rang'?'person':'not_placed',ended_at:c.zoom_checked_at,seconds:null})
    return
  }
  if (kind==='idle') {
    if(c.zoom_cleared_at) return
    if (!c.zoom_recovery || c.zoom_recovery==='resolved' || c.zoom_recovery==='idle') return
    if ((c.provider_id || undefined)!==providerId) conflict('line changed during verification')
    if (c.zoom_recovery==='recheck') update('calls',c.id,{zoom_recovery:null})
    else if (c.connected_at) update('calls',c.id,{...personEnd(c),zoom_recovery:null})
    else update('calls',c.id,{zoom_recovery:'idle',zoom_checked_at:now()})
    return
  }
  if (!providerId) conflict('missing provider ID')
  if(c.zoom_cleared_at && !c.provider_id || !c.provider_id && Date.now()-Date.parse(c.started_at)>600000) {
    holdZoom('late:'+c.id+':'+providerId+':'+kind,providerId,'untimed late evidence',{attempt:c.id,kind})
    return
  }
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
