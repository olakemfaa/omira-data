import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { all, update } from './db.ts'
import { fileRow, local } from './files.ts'
import { AppError, denied, notFound } from './config.ts'
import { sendFile, type Route } from './http.ts'
import { isAdmin, level } from './auth.ts'
import { ROLES, type Role } from '../shared/schema.ts'
import { makeID, portrait, printID, edition } from './id-design.ts'

// Only this projection can reach the renderer. Never pass through a staff record.
function day(raw:string){
  const md=raw?.slice(-5)
  if(!/^\d\d-\d\d$/.test(md))return ''
  const date=new Date('2000-'+md+'T00:00Z')
  if(!Number.isFinite(+date)||date.toISOString().slice(5,10)!==md)return ''
  return date.toLocaleDateString('en-GB',{day:'numeric',month:'long',timeZone:'UTC'})
}
export function checkBirthday(v:unknown){
  const s=String(v??'')
  if(!/^\d{4}-\d\d-\d\d$/.test(s)||!day(s)||new Date(s).toISOString().slice(0,10)!==s||+new Date(s)>=Date.now())
    throw new AppError(422,'birthday','Enter your birthday for your staff ID.')
  return s.slice(5)
}
export async function checkPending(r:any){
  checkBirthday(r.birthday)
  const f=r.photo && fileRow(r.photo)
  if(!f || f.resource!=='avatar' || f.record_id!==r.id)throw new AppError(422,'photo','A new request with a photo is required.')
  await portrait(await readFile(await local(f.sha)))
}
function directory(){
  const rows=all(`SELECT s.id sid,s.user_id uid,s.name,s.job_title,s.birthday,s.start_date,s.created_at,
    coalesce(s.photo,u.avatar) photo,u.role,u.card_day FROM staff s LEFT JOIN users u ON u.id=s.user_id
    WHERE s.deleted_at IS NULL AND coalesce(s.status,'') NOT IN ('Former','Left')
    AND (s.user_id IS NULL OR u.status='active')
    UNION ALL SELECT NULL,u.id,u.name,NULL,NULL,NULL,u.created_at,u.avatar,u.role,u.card_day
    FROM users u WHERE u.status='active' AND NOT EXISTS(SELECT 1 FROM staff s WHERE s.user_id=u.id)
    ORDER BY name COLLATE NOCASE`)
  return rows.map(r=>{
    const person={name:String(r.name||'').trim(),position:r.job_title?.trim()||ROLES[r.role as Role]||'',
      birthday:day(r.birthday)||day(r.card_day),joined:(r.start_date||r.created_at||'').slice(0,4)}
    const missing=[!r.photo && 'photo',!person.name && 'name',!person.position && 'position',!person.birthday && 'birthday',!/^\d{4}$/.test(person.joined) && 'start year'].filter(Boolean)
    return {id:r.sid||r.uid,sid:r.sid,uid:r.uid,photo:r.photo,person,missing}
  })
}
type RecordID=ReturnType<typeof directory>[number]
// Cache completed cards privately, with current staff eligibility checked on every read.
const cards=new Map<string,Promise<Uint8Array>>()
async function generate(r:RecordID){
  if(r.missing.length)throw new AppError(422,'incomplete','Complete your '+r.missing.join(', ')+' first.')
  const f=fileRow(r.photo)
  if(f.resource!=='avatar'||!f.record_id||![r.sid,r.uid].includes(f.record_id))throw notFound('Photo')
  const key=JSON.stringify([r.id,f.sha,r.person])
  let task=cards.get(key)
  if(!task){
    task=local(f.sha).then(path=>readFile(path)).then(portrait).then(photo=>makeID(r.person,photo))
    cards.set(key,task)
    if(cards.size>40)cards.delete(cards.keys().next().value!)
    task.catch(()=>cards.delete(key))
  }
  return task
}
export function prepareID(id:string){
  setImmediate(async()=>{
    try{
      const row=directory().find(r=>r.uid===id||r.sid===id)
      if(row && !row.missing.length)await generate(row)
    }catch{ /* A download retries if the photo store was unavailable. */ }
  })
}
export function staffIDs(route:Route){
  route('POST','/api/staff-ids/birthday',{body:z.object({birthday:z.string().max(10)})},(a,q)=>{
    const row=directory().find(r=>r.uid===a.userId)
    if(!row?.missing.includes('birthday'))throw denied()
    update('users',a.userId,{card_day:checkBirthday(q.body.birthday)})
    prepareID(a.userId)
    return {ok:true}
  })
  route('GET','/api/staff-ids',{},a=>{
    const rows=directory(), own=rows.find(r=>r.uid===a.userId)
    if(!own)throw denied()
    return {edition,missing:own.missing,rows:rows.filter(r=>!r.missing.length).map(r=>({
      id:r.id,name:r.person.name,position:r.person.position,me:r===own,print:r===own||isAdmin(a)||level(a,'staff')>=3
    }))}
  })
  route('GET','/api/staff-ids/:id/pdf',{kind:'download',about:'Opened a Naijomi staff ID'},async(a,q)=>{
    const rows=directory()
    if(!rows.some(r=>r.uid===a.userId))throw denied()
    const r=rows.find(r=>r.id===q.params.id)
    if(!r)throw notFound('Staff ID')
    const paper=q.query.format==='a4',save=q.query.format==='download'
    if((paper||save)&&r.uid!==a.userId&&!isAdmin(a)&&level(a,'staff')<3)throw denied()
    const card=await generate(r)
    q.note({target:r.id})
    return sendFile(q.reply,paper?await printID(card):card,'application/pdf',
      save?{download:'Naijomi-ID-'+edition+'.pdf'}:{headers:{'Content-Disposition':'inline'}})
  })
}
