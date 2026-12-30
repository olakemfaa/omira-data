import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import {getDocumentProxy,extractText} from 'unpdf'

const dir=mkdtempSync(join(tmpdir(),'omira-ids-'))
Object.assign(process.env,{OMIRA_DATA:dir,NODE_ENV:'test',PUBLIC_URL:'',SETUP_CODE:'',LOG_LEVEL:'error'})
const {build}=await import('../server/main.ts')
const {one,closeDb,insert,update,uuid,now}=await import('../server/db.ts')
const {createUser,openSession,makeToken}=await import('../server/auth.ts')
const {store}=await import('../server/files.ts')
const app=await build()
after(async()=>{await app.close();closeDb();rmSync(dir,{recursive:true,force:true})})
const person=(role:'owner'|'member')=>{
  const id=createUser({name:'Example User',email:uuid()+'@example.test',role,hash:'unused'})
  return {id,...openSession(id)}
}
const owner=person('owner'), peer=person('member'), member=person('member')
const photo=await sharp({create:{width:350,height:300,channels:3,background:'#116633'}}).png().toBuffer()
const req=(who:typeof owner|null,url:string,payload?:any)=>app.inject({url,method:payload?'POST':'GET',payload,
  headers:{host:'127.0.0.1:4780',...(who?{cookie:'omira_session='+who.token,'x-csrf':who.csrf}:{})}})
test('active staff can view public fields only, self and admin have correctly sized print files',async()=>{
  const id=uuid()
  insert('staff',{id,user_id:member.id,name:'Sample Team',birthday:'1994-02-18',start_date:'2023-12-04',
    job_title:'Sales Assistant',pay_ngn:993311,address:'Private lane',phone:'555123456',created_at:now(),updated_at:now(),
    photo:store({name:'face.png',data:photo},{resource:'avatar',recordId:member.id}).id})
  const url='/api/staff-ids/'+id+'/pdf'
  assert.equal((await req(null,url)).statusCode,401)
  const directory=await req(peer,'/api/staff-ids')
  assert.equal(directory.statusCode,200)
  assert.doesNotMatch(directory.body,/Private lane|555123456|1994|993311|example.test/)
  assert.ok(directory.json().rows.some((r:any)=>r.id===id&&!r.print))
  const view=await req(peer,url)
  assert.equal(view.statusCode,200)
  assert.match(String(view.headers['cache-control']),/no-store/)
  const doc=await getDocumentProxy(new Uint8Array(view.rawPayload))
  assert.equal(doc.numPages,2)
  const page=await doc.getPage(1)
  assert.ok(Math.abs(page.view[2]*25.4/72-53.98)<.01)
  assert.ok(Math.abs(page.view[3]*25.4/72-85.6)<.01)
  const text=(await extractText(doc)).text.join(' ')
  for(const field of ['2027','Sample Team','18 February','2023','Sales Assistant','Naijomi on WhatsApp'])assert.ok(text.includes(field),field)
  assert.doesNotMatch(text,/Private lane|555123456|1994|993311|example.test/)
  await doc.loadingTask.destroy()
  assert.equal((await req(peer,url+'?format=a4')).statusCode,403)
  assert.equal((await req(peer,url+'?format=download')).statusCode,403)
  const paper=await req(owner,url+'?format=a4')
  const a4=await getDocumentProxy(new Uint8Array(paper.rawPayload))
  assert.equal(a4.numPages,1)
  const size=(await a4.getPage(1)).view
  assert.ok(Math.abs(size[2]*25.4/72-210)<.01 && Math.abs(size[3]*25.4/72-297)<.01)
  await a4.loadingTask.destroy()
  assert.match(String((await req(member,url+'?format=download')).headers['content-disposition']),/attachment/)
  update('staff',id,{job_title:'Updated role'})
  assert.ok((await extractText(new Uint8Array((await req(peer,url)).rawPayload))).text.join(' ').includes('Updated role'))
  update('staff',id,{status:'Former'})
  assert.equal((await req(peer,url)).statusCode,404)
  assert.equal((await req(member,'/api/staff-ids')).statusCode,403)
})
test('ordinary invite requires a real image and valid birthday before token use, then issues an ID',async()=>{
  const email='invited@example.test'
  const url='/api/invite/'+makeToken('invite',{email,by:owner.id,role:'member',hours:1})
  const body={name:'Sample Invite',password:'Sample-pass-0726!',birthday:'1992-04-15',photo:'data:image/png;base64,'+photo.toString('base64')}
  for(const bad of [{birthday:undefined},{birthday:'1999-02-29'},{photo:undefined},{photo:'data:image/jpeg;base64,/9j/'}]){
    assert.equal((await req(null,url,{...body,...bad})).statusCode,422)
    assert.ok(!one('SELECT id FROM users WHERE email=?',email))
  }
  assert.equal((await req(null,url,body)).statusCode,200)
  const user=one('SELECT id,card_day FROM users WHERE email=?',email)
  assert.equal(user.card_day,'04-15')
  assert.equal((await req(peer,'/api/staff-ids/'+user.id+'/pdf')).statusCode,200)
})
