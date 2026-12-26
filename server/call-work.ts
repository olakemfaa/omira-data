import { z } from 'zod'
import { AppError, denied, notFound } from './config.ts'
import { all, one, now, json, run, tx, update, uuid } from './db.ts'
import { level, grantsFor, type Actor } from './auth.ts'
import { leaders } from './setters.ts'
import { notify } from './notify.ts'
import { rowZone, zoneOf } from './geo.ts'
import { DateTime } from './time.ts'
import { callMoment } from '../shared/zones.ts'
import type { Route } from './http.ts'

/** Once (Ola, December 22, 2026): meetings and callbacks still to come say the time zone their business really keeps, not the Eastern they started with. The moment itself does not change. */
function rightZones() {
  if (one("SELECT 1 x FROM settings WHERE key='right_zones_v1'")) return
  tx(() => { let n = 0; for (const [t, live] of [['meetings', "status IN ('Scheduled','Confirmed')"], ['followups', "status='Open'"]]) for (const r of all(`SELECT f.id, f.timezone was, l.state, l.zip_code, l.town FROM ${t} f JOIN leads l ON l.id=f.lead_id WHERE f.${live} AND f.deleted_at IS NULL AND COALESCE(l.state,'')<>''`)) { const tz = zoneOf(r.state, r.zip_code, r.town); if (tz !== r.was) { update(t!, r.id, { timezone: tz }); n++ } }
    run("INSERT OR REPLACE INTO settings (key, value) VALUES ('right_zones_v1', ?)", JSON.stringify({ at: now(), changed: n })) })
}
/** Calls can be made at any time (Ola, December 23, 2026). Their own clock only decides who comes up first: businesses at work right now, then everybody else. */
export const atWork = (tz:string) => callMoment(tz).ok
// Same-number rows remain on the sheet. Only the first active copy enters the ordinary queue.
// Keep the correlated lookup on leads_phone. Unary + disqualifies the sheet
// index here (also through the icL view), avoiding a sheet scan per phone.
export const duplicate = `EXISTS (SELECT 1 FROM leads z WHERE z.phone_norm=l.phone_norm AND +z.sheet_id=l.sheet_id AND z.deleted_at IS NULL AND (COALESCE(z.row_no,0),z.id)<(COALESCE(l.row_no,0),l.id))`
export const reserved = `EXISTS (SELECT 1 FROM leads p JOIN followups f ON f.lead_id=p.id WHERE p.phone_norm=l.phone_norm AND p.deleted_at IS NULL AND f.status='Open' AND f.deleted_at IS NULL)`
export const occupied = `EXISTS (SELECT 1 FROM leads p JOIN lead_leases k ON k.lead_id=p.id WHERE p.phone_norm=l.phone_norm AND k.until>strftime('%Y-%m-%dT%H:%M:%fZ','now'))`
export const blocked = `EXISTS (SELECT 1 FROM leads z WHERE COALESCE(l.phone_norm,'')<>'' AND z.phone_norm=l.phone_norm AND z.do_not_call=1)`
/** Every data sheet a campaign calls. The first one is the main one. */
export const sheetsOf = (c:any):string[] => [...new Set([c?.sheet_id,...json<string[]>(c?.sheets,[])].filter(Boolean) as string[])]
export const marks = (l:unknown[]) => l.map(()=>'?').join(',')
export type Area = { lat?: number; lon?: number; miles?: number; box?: [number, number, number, number]; states?: string[]; industries?: string[]; towns?: string[]; stages?: string[]; zones?: string[]; has?: string[] }
/** Miles for one degree north, and for one degree east on the equator. */
export const LAT = 69.05, LON = 69.17
// ---------- a campaign for one area ----------
/** The part of a query that keeps a campaign inside the area it was made for. Nothing when it has none. */
export function areaSql(c: any, al = 'l'): string {
  const A = json<Area | null>(c?.area, null); if (!A || typeof A !== 'object') return ''
  const w: string[] = [], f = (v: any) => { const x = Number(v); return Number.isFinite(x) ? `(${x})` : '(0)' }, t = (l: string[]) => l.map((x) => `'${String(x).replaceAll("'", "''")}'`).join(',')
  if (A.miles && A.lat !== undefined && A.lon !== undefined) { const k = Math.cos((A.lat * Math.PI) / 180) * LON; w.push(`((${al}.lat-${f(A.lat)})*${LAT})*((${al}.lat-${f(A.lat)})*${LAT})+((${al}.lon-${f(A.lon)})*${f(k)})*((${al}.lon-${f(A.lon)})*${f(k)})<=${f(A.miles * A.miles)}`) }
  if (A.box) w.push(`${al}.lon BETWEEN ${f(A.box[0])} AND ${f(A.box[2])} AND ${al}.lat BETWEEN ${f(A.box[1])} AND ${f(A.box[3])}`)
  if (A.states?.length) w.push(`UPPER(TRIM(${al}.state)) IN (${t(A.states)})`); if (A.industries?.length) w.push(`(${al}.industry COLLATE NOCASE) IN (${t(A.industries)})`); if (A.has?.includes('email')) w.push(`COALESCE(${al}.email,'')<>''`); if (A.has?.includes('dm')) w.push(`COALESCE(${al}.dm_name,'')<>''`); if (A.has?.includes('site')) w.push(`COALESCE(${al}.website,'')<>''`); if (A.has?.includes('nosite')) w.push(`COALESCE(${al}.website,'')=''`); if (A.has?.includes('noemail')) w.push(`COALESCE(${al}.email,'')=''`)
  if (A.towns?.length) w.push(`LOWER(TRIM(${al}.town)||', '||TRIM(${al}.state)) IN (${t(A.towns.map((x) => x.toLowerCase()))})`); if (A.stages?.length) w.push(`${al}.stage IN (${t(A.stages)})`); if (A.zones?.length) w.push(`tz_of(${al}.state,${al}.zip_code,${al}.town) IN (${t(A.zones)})`)
  return w.length ? ` AND ${w.map((x) => `(${x})`).join(' AND ')}` : ''
}
/** What another sheet already taught us about this number: a client or a deal, a clear no, a wrong number, all tries used, or somebody who was just called. */
export const known = (max:number) => `EXISTS (SELECT 1 FROM leads z WHERE z.phone_norm=l.phone_norm AND +z.id<>l.id AND z.deleted_at IS NULL AND (z.stage IN ('Won','Lost','Meeting booked','Proposal sent','Negotiation')
  OR ((COALESCE(z.last_called_at,''),z.id)>(COALESCE(l.last_called_at,''),l.id) AND (z.flag='Wrong number' OR z.last_outcome='Not interested' OR COALESCE(z.attempts,0)>=${Math.max(1,Math.round(Number(max)||4))} OR (COALESCE(z.attempts,0)>0 AND z.last_called_at>strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days'))))))`
/** The same number on other sheets, for the caller and the lead page. */
export const alsoOn = (l:any) => l?.phone_norm ? all(`SELECT z.id,z.business_name name,z.stage,z.last_outcome,z.last_called_at,COALESCE(z.attempts,0) attempts,z.flag,COALESCE(z.do_not_call,0) do_not_call,s.name sheet
  FROM leads z LEFT JOIN sheets s ON s.id=z.sheet_id WHERE z.phone_norm=? AND z.id<>? AND z.deleted_at IS NULL ORDER BY z.last_called_at DESC LIMIT 6`,l.phone_norm,l.id) : []
export const eligible = `l.stage NOT IN ('Won','Lost','Meeting booked','Proposal sent','Negotiation') AND COALESCE(l.attempts,0)<?`
export function available(closer:string, at:string, minutes=30, omit='') {
  return !one(`SELECT 1 FROM meetings WHERE closer_id=? AND deleted_at IS NULL AND id<>?
    AND status IN ('Scheduled','Confirmed') AND julianday(starts_at)<julianday(?)+?/1440.0
    AND julianday(starts_at)+COALESCE(minutes,30)/1440.0>julianday(?) LIMIT 1`,closer,omit,at,minutes,at)
}
const canCover = (a:Actor) => level(a,'followups')>=3 || leaders().includes(a.userId)
const setters = () => all("SELECT id,name,role,grants FROM users WHERE status='active' ORDER BY name")
  .filter(u=>grantsFor(u).dialer>=3 && grantsFor(u).followups>=1).map(({id,name})=>({id,name}))
const fail = (msg:string) => new AppError(409,'changed',msg)
export function callWork(route:Route) {
  rightZones()
  route('GET','/api/booking-check',{},(a,q)=>{
    if(level(a,'calls')<1 && level(a,'dialer')<3 && level(a,'meetings')<1) throw denied()
    const {at,closer,lead}=q.query
    const l = lead ? one('SELECT state, zip_code, town FROM leads WHERE id=?',lead) : null, state = l?.state
    const tz = rowZone(l), d = DateTime.fromISO(at || '').setZone(tz)
    if(!d.isValid) throw fail('Choose a valid date.')
    if(closer && !one("SELECT 1 FROM users WHERE status='active' AND role IN ('owner','admin','sales_manager') AND id=?",closer)) throw denied()
    const slots:string[]=[]
    if(closer) for(let i=1; i<=336 && slots.length<3; i++){
      const next=d.plus({minutes:i*30}), iso=next.toUTC().toISO()!
      if(next.weekday<=5 && next.hour>=9 && next.hour<17 && next.toMillis()>Date.now() && available(closer,iso)) slots.push(iso)
    }
    return {tz, assumed:!state, weekend:d.weekday>5, conflict:!!closer && !available(closer,d.toUTC().toISO()!), slots}
  })
  route('GET','/api/dialer/readiness/:id', {needs:['dialer',3]}, (a,q)=>{
    const c=one("SELECT * FROM campaigns WHERE id=? AND deleted_at IS NULL AND status='Running'",q.params.id)
    if(!c) throw notFound('Campaign')
    const team=json<string[]>(c.setters,[])
    if(team.length && !team.includes(a.userId) && level(a,'campaigns')<3) throw denied()
    const clock=DateTime.now()
    const S=sheetsOf(c)
    const sql=`SELECT l.id,l.business_name, CASE
      WHEN l.do_not_call=1 OR ${blocked} THEN 'Do not call'
      WHEN COALESCE(l.phone_norm,'')='' THEN 'Missing number'
      WHEN ${occupied} OR ${reserved} THEN 'Assigned'
      WHEN ${duplicate} THEN 'Repeats'
      WHEN ${known(c.max_attempts||4)} THEN 'Known from another sheet'
      WHEN NOT COALESCE((${eligible}),0) OR (? AND COALESCE(l.dm_name,'')='')
        OR NOT ((COALESCE(l.attempts,0)=0 AND l.next_call_at IS NULL) OR COALESCE(l.next_call_at,'z')<=?) THEN 'Resting or excluded'
      ELSE 'Callable' END AS bucket FROM leads l WHERE l.deleted_at IS NULL AND l.sheet_id IN (${marks(S)})${areaSql(c)}${c.hiring_only?" AND EXISTS (SELECT 1 FROM job_ads j WHERE j.lead_id=l.id AND j.state<>'Gone' AND j.way IS NOT NULL)":""}`
    const params=[c.max_attempts||4,c.dm_only?1:0,clock.toUTC().toISO(),...S]
    const page=Math.max(0,Number.parseInt(q.query.page||'0')||0)
    return {counts:Object.fromEntries(all('SELECT bucket,COUNT(*) n FROM ('+sql+') GROUP BY bucket',...params).map(r=>[r.bucket,r.n])),
      rows:q.query.bucket?all('SELECT id,business_name FROM ('+sql+') WHERE bucket=? ORDER BY id LIMIT 25 OFFSET ?',...params,q.query.bucket,page*25):[]}
  })
  route('GET','/api/leads/:id/also',{},(a,q)=>{
    if(level(a,'leads')<1 && level(a,'sheets')<1 && level(a,'dialer')<1) throw denied()
    return {rows:alsoOn(one('SELECT id,phone_norm FROM leads WHERE id=?',q.params.id))}
  })
  route('GET','/api/coverage',{},a=>{
    if(!canCover(a)) return {rows:[]}
    const rows=all(`SELECT f.id,f.owner_id,f.due_at,f.reason,f.notes,f.timezone,u.name owner,l.business_name,l.state,l.zip_code,l.town,
      (SELECT notes FROM calls WHERE lead_id=l.id AND deleted_at IS NULL AND notes<>'' ORDER BY started_at DESC LIMIT 1) recent
      FROM followups f JOIN leads l ON l.id=f.lead_id LEFT JOIN users u ON u.id=f.owner_id
      WHERE f.status='Open' AND f.deleted_at IS NULL AND f.due_at<=? AND l.deleted_at IS NULL AND COALESCE(l.do_not_call,0)=0 AND COALESCE(l.phone_norm,'')<>'' AND NOT ${blocked}
      ORDER BY f.due_at LIMIT 100`,now())
    return {rows:rows.map(r=>({...r,tz:rowZone(r)})),people:setters()}
  })
  route('POST','/api/coverage/:id',{about:'Handed off overdue callback',body:z.object({owner:z.string().nullable(),to:z.string()})},(a,q)=>tx(()=>{
    if(!canCover(a) || !setters().some(u=>u.id===q.body.to)) throw denied()
    const f=one(`SELECT f.* FROM followups f JOIN leads l ON l.id=f.lead_id WHERE f.id=? AND f.status='Open'
      AND f.deleted_at IS NULL AND f.due_at<=? AND l.deleted_at IS NULL AND COALESCE(l.do_not_call,0)=0 AND COALESCE(l.phone_norm,'')<>'' AND NOT ${occupied} AND NOT ${blocked}
      AND NOT EXISTS(SELECT 1 FROM dial_sessions d WHERE d.lead_id=l.id AND d.ended_at IS NULL AND d.state IN ('dialing','talking','wrapping'))`,q.params.id,now())
    if(!f || f.owner_id!==q.body.owner || f.owner_id===q.body.to) throw fail('This callback is in use or has changed. Refresh the queue.')
    update('followups',f.id,{owner_id:q.body.to,updated_at:now()})
    notify([q.body.to],{title:'Callback assigned to you',body:f.reason,kind:'sales',link:'/r/followups/'+f.id})
    return {ok:true}
  }))
  route('POST','/api/calls/:id/coach',{needs:['calls',1],about:'Updated call coaching',body:z.object({
    action:z.string().trim().min(1).max(1500).optional(),seconds:z.number().min(0).max(86400).optional(),
    revision:z.string().optional(),step:z.enum(['acknowledged','practiced']).optional()
  })},(a,q)=>tx(()=>{
    const c=one('SELECT * FROM calls WHERE id=? AND deleted_at IS NULL',q.params.id)
    if(!c?.user_id) throw notFound('Call')
    const b=q.body
    if(b.action && b.seconds!==undefined && level(a,'calls')>=3){
      if(!c.file_id && !c.media_url) throw fail('Wait for a recording first.')
      run('INSERT OR REPLACE INTO call_actions (id,revision,manager_id,seconds,action,created_at) VALUES (?,?,?,?,?,?)',c.id,uuid(),a.userId,b.seconds,b.action,now())
      notify([c.user_id],{title:'Review a coaching action',body:'Listen to the marked point in your call.',kind:'sales',link:'/sales/calls/'+c.id})
    }else{
      if(c.user_id!==a.userId || !b.step || b.action) throw denied()
      const row=one('SELECT * FROM call_actions WHERE id=? AND revision=?',c.id,b.revision||'')
      if(!row || (b.step==='practiced' && !row.acknowledged)) throw fail('Refresh and acknowledge the latest coaching first.')
      if(!row[b.step]) update('call_actions',c.id,{[b.step]:now()})
    }
    return {ok:true}
  }))
}
