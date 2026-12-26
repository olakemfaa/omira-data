import { conflict, holdZoom } from './zoom-recovery.ts'
import { all, one } from './db.ts'
import { phoneNorm } from './crud.ts'

// Our conservative policy, not a Zoom clock guarantee. Without an exact
// identifier we never borrow time before a dial or after a verified stop.
export const linkWindowMs=10*60_000
export function zoomMatch(key:string, phone?:string, at?:string, uid?:string|null, outbound=true) {
  const norm=phoneNorm(phone??''), time=Date.parse(at??'')
  const reject=(reason:string):never=>{
    holdZoom('match:'+JSON.stringify([key,norm,at,uid,outbound]),key,reason,{norm,at,uid,outbound})
    return conflict(reason)
  }
  if(!key || key==='undefined' || key==='null' || (at!=null && !Number.isFinite(time))) reject('missing ID or invalid time')
  if(one("SELECT 1 FROM main.zoom_holds WHERE provider_id=? AND key LIKE 'match:%'",key)) conflict('provider already held for review')
  const tables=['calls','icl_calls'] as const
  const exact=tables.flatMap(table=>all(`SELECT * FROM main.${table} WHERE provider_id=?`,key)
    .map(c=>({...c,icl:table==='icl_calls'})))
  if(exact.length>1) reject('duplicate provider ID')
  const c=exact[0]
  // Whole-second timestamps describe a bucket, not a precise millisecond.
  // Count every candidate intersecting it, even if two were created in that second.
  const last=time+(/T\d\d:\d\d:\d\dZ$/.test(at??'') ? 999 : 0)
  const fits=(r:any)=>last>=Date.parse(r.started_at) && time<=Date.parse(r.started_at)+linkWindowMs
    && (!r.ended_at || time<=Date.parse(r.ended_at))
    && (!r.zoom_checked_at || time<=Date.parse(r.zoom_checked_at))
  if(c) {
    if(c.provider!=='zoom' || (c.direction && (c.direction==='Outbound')!==outbound) ||
      (norm && phoneNorm(c.number)!==norm) || (at && !fits(c)) ||
      (uid && c.user_id && uid!==c.user_id && (!norm || !at))) reject('provider metadata mismatch')
    return c
  }
  if(!outbound) return
  if(!norm || !Number.isFinite(time)) reject('no reliable outbound start or destination')
  // Look across callers and both workspaces BEFORE considering owner identity.
  const rows=tables.flatMap(table=>all(`SELECT c.*,l.phone_norm FROM main.${table} c LEFT JOIN main.leads l ON l.id=c.lead_id
      WHERE c.provider_id IS NULL AND c.deleted_at IS NULL AND c.direction='Outbound'
      AND c.provider IN ('manual','zoom') AND (c.started_at BETWEEN ? AND ? OR c.zoom_recovery IS NOT NULL OR c.end_source='person')`,
      new Date(time-linkWindowMs).toISOString(),new Date(time+linkWindowMs).toISOString())
    .filter(r=>(phoneNorm(r.number??'')||r.phone_norm)===norm)
    .map(r=>({...r,icl:table==='icl_calls'})))
  const hits=rows.filter(fits)
  if(hits.length>1) reject('multiple possible callers or workspaces')
  const hit=hits[0]
  if(hit) {
    if(hit.zoom_caution || hit.zoom_recovery==='not_placed' || (uid && hit.user_id && hit.user_id!==uid))
      reject('recording contradicts caller or cancellation')
    return hit
  }
  if(rows.length) reject('no matching start for this destination')
}
// Provider events arrive out of band. Prefer an existing provider identifier,
// then an outbound call made from the app. An unlinked incoming call keeps
// Omira's original routing, regardless of the open profile of a syncing admin.
export function callProfile(key:string, phone?:string, at?:string, uid?:string|null, meetingId?:string) {
  if(!phone && !at && !meetingId && !uid) return one("SELECT id FROM main.icl_calls WHERE provider_id=?",key) ? "icl" : "omira"
  if(!meetingId && !key.startsWith('rc:')) {
    const found=zoomMatch(key,phone,at,uid,!!phone)
    return found?.icl?'icl':'omira'
  }
  if (one('SELECT 1 FROM main.icl_calls WHERE provider_id=?',key)) return 'icl'
  if (one('SELECT 1 FROM main.calls WHERE provider_id=?',key)) return 'omira'
  if (meetingId && /^\d+$/.test(meetingId)) {
    const link='%/j/'+meetingId+'%'
    return one('SELECT 1 FROM main.icl_meetings WHERE deleted_at IS NULL AND link LIKE ?',link)
      && !one('SELECT 1 FROM main.meetings WHERE deleted_at IS NULL AND link LIKE ?',link) ? 'icl' : 'omira'
  }
  const norm=phoneNorm(phone??''), instant=Date.parse(at??'')
  if(!norm || !Number.isFinite(instant)) return 'omira'
  const candidates = ['calls','icl_calls'].flatMap(table=>all(
    `SELECT c.started_at,c.number,l.phone_norm,c.user_id FROM main.${table} c
      LEFT JOIN main.leads l ON l.id=c.lead_id
      WHERE (c.started_at BETWEEN ? AND ? OR c.zoom_recovery IS NOT NULL OR c.end_source='person') AND c.deleted_at IS NULL AND c.provider_id IS NULL
      AND c.direction='Outbound' AND c.provider IN ('manual', ?) AND (? IS NULL OR c.user_id=? OR c.user_id IS NULL)`,
    new Date(instant-600000).toISOString(),new Date(instant+600000).toISOString(),key.startsWith('rc:')?'ringcentral':'zoom',uid??null,uid??null)
    .filter(r=>(phoneNorm(r.number??'')||r.phone_norm)===norm)
    .map(r=>({icl:table==='icl_calls',delta:Math.abs(Date.parse(r.started_at)-instant)})))
  candidates.sort((a,b)=>a.delta-b.delta)
  return candidates[0]?.icl ? 'icl' : 'omira'
}
