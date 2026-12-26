import { conflict } from './zoom-recovery.ts'
import { all, one } from './db.ts'
import { phoneNorm } from './crud.ts'

// Provider events arrive out of band. Prefer an existing provider identifier,
// then an outbound call made from the app. An unlinked incoming call keeps
// Omira's original routing, regardless of the open profile of a syncing admin.
export function callProfile(key:string, phone?:string, at?:string, uid?:string|null, meetingId?:string) {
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
  if (!key.startsWith('rc:') && candidates.length>1) conflict('ambiguous Zoom event across possible calls')
  candidates.sort((a,b)=>a.delta-b.delta)
  return candidates[0]?.icl ? 'icl' : 'omira'
}
