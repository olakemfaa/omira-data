import { z } from 'zod'
import { AppError, denied, notFound } from './config.ts'
import { all, one, now, json, run, tx, update, uuid } from './db.ts'
import { level, grantsFor, type Actor } from './auth.ts'
import { leaders } from './setters.ts'
import { notify } from './notify.ts'
import { zoneOf } from './geo.ts'
import { DateTime } from './time.ts'
import type { Route } from './http.ts'

export function openNow(c:any, state:string, time=DateTime.now()) {
  const local = time.setZone(zoneOf(state)), hour = local.toFormat('HH:mm')
  return local.weekday <= 5 && hour >= (c.from_hour || '09:00') && hour < (c.to_hour || '17:00')
}
// Same-number rows remain on the sheet. Only the first active copy enters the ordinary queue.
// Keep the correlated lookup on leads_phone. Unary + disqualifies the sheet
// index here (also through the icL view), avoiding a sheet scan per phone.
export const duplicate = `EXISTS (SELECT 1 FROM leads z WHERE z.phone_norm=l.phone_norm AND +z.sheet_id=l.sheet_id AND z.deleted_at IS NULL AND (COALESCE(z.row_no,0),z.id)<(COALESCE(l.row_no,0),l.id))`
export const reserved = `EXISTS (SELECT 1 FROM leads p JOIN followups f ON f.lead_id=p.id WHERE p.phone_norm=l.phone_norm AND p.deleted_at IS NULL AND f.status='Open' AND f.deleted_at IS NULL)`
export const occupied = `EXISTS (SELECT 1 FROM leads p JOIN lead_leases k ON k.lead_id=p.id WHERE p.phone_norm=l.phone_norm AND k.until>strftime('%Y-%m-%dT%H:%M:%fZ','now'))`
export const blocked = `EXISTS (SELECT 1 FROM leads z WHERE COALESCE(l.phone_norm,'')<>'' AND z.phone_norm=l.phone_norm AND z.do_not_call=1)`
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
  route('GET','/api/booking-check',{},(a,q)=>{
    if(level(a,'calls')<1 && level(a,'dialer')<3 && level(a,'meetings')<1) throw denied()
    const {at,closer,lead}=q.query
    const state = lead && one('SELECT state FROM leads WHERE id=?',lead)?.state
    const tz = zoneOf(state), d = DateTime.fromISO(at || '').setZone(tz)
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
    const states=all("SELECT DISTINCT COALESCE(state,'') state FROM leads WHERE sheet_id=?",c.sheet_id)
      .filter(s=>openNow(c,s.state,clock)).map(s=>s.state)
    const sql=`SELECT l.id,l.business_name, CASE
      WHEN l.do_not_call=1 OR ${blocked} THEN 'Do not call'
      WHEN COALESCE(l.phone_norm,'')='' THEN 'Missing number'
      WHEN ${occupied} OR ${reserved} THEN 'Assigned'
      WHEN ${duplicate} THEN 'Repeats'
      WHEN NOT COALESCE((${eligible}),0) OR (? AND COALESCE(l.dm_name,'')='')
        OR NOT ((COALESCE(l.attempts,0)=0 AND l.next_call_at IS NULL) OR (l.attempts>0 AND COALESCE(l.next_call_at,'z')<=?)) THEN 'Resting or excluded'
      WHEN COALESCE(l.state,'') NOT IN (${states.map(()=>'?').join(',')}) THEN 'Outside hours'
      ELSE 'Callable' END AS bucket FROM leads l WHERE l.deleted_at IS NULL AND l.sheet_id=?`
    const params=[c.max_attempts||4,c.dm_only?1:0,clock.toUTC().toISO(),...states,c.sheet_id]
    const page=Math.max(0,Number.parseInt(q.query.page||'0')||0)
    return {counts:Object.fromEntries(all('SELECT bucket,COUNT(*) n FROM ('+sql+') GROUP BY bucket',...params).map(r=>[r.bucket,r.n])),
      rows:q.query.bucket?all('SELECT id,business_name FROM ('+sql+') WHERE bucket=? ORDER BY id LIMIT 25 OFFSET ?',...params,q.query.bucket,page*25):[]}
  })
  route('GET','/api/coverage',{},a=>{
    if(!canCover(a)) return {rows:[]}
    const rows=all(`SELECT f.id,f.owner_id,f.due_at,f.reason,f.notes,u.name owner,l.business_name,
      (SELECT notes FROM calls WHERE lead_id=l.id AND deleted_at IS NULL AND notes<>'' ORDER BY started_at DESC LIMIT 1) recent
      FROM followups f JOIN leads l ON l.id=f.lead_id LEFT JOIN users u ON u.id=f.owner_id
      WHERE f.status='Open' AND f.deleted_at IS NULL AND f.due_at<=? AND l.deleted_at IS NULL AND COALESCE(l.do_not_call,0)=0 AND COALESCE(l.phone_norm,'')<>'' AND NOT ${blocked}
      ORDER BY f.due_at LIMIT 100`,now())
    return {rows,people:setters()}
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
