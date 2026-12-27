import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { config } from './config.ts'
import type { ZipArea } from './finder-zips.ts'

export type Listing = { business_name: string; industry?: string; address?: string; town?: string; state?: string; zip_code?: string; phone?: string; website?: string; person?: string; dm_title?: string; email?: string; level?: string }
type Report = { client?: string; kinds: string[]; region: string; areas: ZipArea[]; rows: Listing[]; part?: string }

export async function finderReport({client,kinds,region,areas,rows,part}:Report) {
  const doc = await PDFDocument.create()
  doc.setTitle('Business directory · ' + (client || region))
  doc.setAuthor('icL Digital Services')
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const logo = await doc.embedJpg(await readFile(join(config.root,'web/public/icl-digital.jpeg')))
  const blue = rgb(0.02,0.36,0.9), ink = rgb(.055,.11,.2), muted = rgb(.29,.36,.45)
  const pale = rgb(.945,.968,1), white = rgb(1,1,1), black = rgb(0,0,0)
  const date = new Date().toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'America/New_York'})
  const supported = new Set(regular.getCharacterSet())
  const clean = (s:string) => Array.from(s.normalize('NFC').replace(/\s+/g,' ').trim(), c =>
    supported.has(c.codePointAt(0)!) ? c : c.normalize('NFKD').replace(/[^\x20-\x7e]/g,'') || '?').join('')
  const lines = (value:string,width:number,font:PDFFont,size:number) => {
    const result:string[]=[]
    let line=''
    for(const word of clean(value).split(' ')){
      const next=line ? line+' '+word : word
      if(font.widthOfTextAtSize(next,size)<=width){line=next;continue}
      if(line)result.push(line)
      line=''
      for(const c of word){
        if(font.widthOfTextAtSize(line+c,size)>width){result.push(line);line=''}
        line+=c
      }
    }
    if(line)result.push(line)
    return result
  }
  let page:PDFPage, y=0
  const box=(x:number,top:number,width:number,height:number,color=white)=>
    page.drawRectangle({x,y:792-top-height,width,height,color})
  const text=(value:string,x:number,top:number,size=10,font=regular,color=ink)=>
    page.drawText(clean(value),{x,y:792-top-size,font,size,color})
  function start(first=false) {
    page=doc.addPage([612,792])
    const h=first?112:66
    box(0,0,612,h,black)
    page.drawImage(logo,{x:30,y:792-h,width:h,height:h})
    box(0,h,612,3,blue)
    text(first?'BUSINESS DIRECTORY':'icL DIGITAL SERVICES     /     BUSINESS DIRECTORY',first?161:112,first?22:15,9,bold,rgb(.45,.72,1))
    const title=lines(kinds.join(' / '),first?410:455,bold,first?19:12)
    text(title.length>1?'Business leads':title[0] || 'Business leads',first?161:112,first?40:33,first?19:12,bold,white)
    if(first)text('Prepared on '+date+(part?'    /    '+part:''),161,78,10,regular,white)
    y=h+21
  }
  function section(label:string,value:string) {
    const wrap=lines(value,409,regular,10)
    for(let i=0;i<wrap.length;i++){
      if(y+16>733)start()
      if(i===0)text(label,36,y,9,bold,blue)
      text(wrap[i]!,157,y,10)
      y+=14
    }
    y+=7
  }
  function header(){
    if(y+76>733)start()
    box(36,y,540,25,ink)
    text('BUSINESS  /  TYPE',46,y+8,8,bold,white)
    text('LOCATION',214,y+8,8,bold,white)
    text('CONTACT DETAILS',384,y+8,8,bold,white)
    y+=25
  }
  start(true)
  if(client)section('PREPARED FOR',client)
  section('BUSINESS TYPES',kinds.join('  /  '))
  const groups=new Map<string,string[]>()
  for(const area of areas){
    const key=area.city || 'Other'
    if(!groups.has(key))groups.set(key,[])
    groups.get(key)!.push(area.zip)
  }
  const town=groups.size===1 ? areas[0]?.city : ''
  section('SEARCH AREA',town && !region.includes(',') ? town+', '+region : region)
  for(const [city,codes] of [...groups].sort(([a],[b])=>a.localeCompare(b,'en'))){
    section('REQUESTED ZIPS',(town?'':city+'  /  ')+codes.join(', '))
  }
  if(y+52>733)start()
  const zips=new Set(rows.map(r=>r.zip_code).filter(Boolean))
  box(36,y+3,540,43,pale)
  const metrics = [[rows.length,rows.length===1?'business':'businesses'],[rows.filter(r=>r.phone).length,'with phone'],[rows.filter(r=>r.email).length,'with email'],[zips.size,zips.size===1?'ZIP code':'ZIP codes']] as const
  metrics.forEach(([n,label],i)=>{
    text(n.toLocaleString('en-US'),48+135*i,y+8,14,bold,blue)
    text(label,48+135*i,y+26,8,regular,muted)
  })
  y+=60
  header()
  for(const [index,r] of rows.entries()){
    if(index%75===74)await new Promise<void>(resolve=>setImmediate(resolve))
    const column=(s:string,w:number,strong=false)=>lines(s,w,strong?bold:regular,strong?10:9).map(value=>({value,strong}))
    const cols=[
      [...column(r.business_name||'Unnamed business',156,true),...column(r.industry||'',156),...column(r.level==='Check'?'Needs verification':r.level||'',156)],
      [...column([r.town,r.state].filter(Boolean).join(', '),156,true),...column(r.zip_code||'',156),...column(r.address||'',156)],
      [...column(r.phone||'',182,true),...column([r.person,r.dm_title].filter(Boolean).join(', '),182),...column(r.email||'',182),...column(r.website||'',182)]
    ]
    let offset=0
    const n=Math.max(...cols.map(c=>c.length))
    while(offset<n){
      if(y+18+Math.min(n-offset,45)*13>740){start();header()}
      const end=Math.min(n,offset+45)
      const height=18+(end-offset)*13
      if(index%2===0)box(36,y,540,height,rgb(.966,.978,.995))
      cols.forEach((col,i)=>col.slice(offset,end).forEach(({value,strong},j)=>
        text(value,[46,214,384][i]!,y+8+j*13,strong?10:9,strong?bold:regular,strong?ink:muted)))
      y+=height
      offset=end
    }
  }
  const pages=doc.getPages()
  pages.forEach((p,i)=>{
    page=p
    box(36,752,540,1,pale)
    text('icL Digital Services   /   Business directory',36,763,8,bold,muted)
    text(date,301,763,8,regular,muted)
    text('Page '+(i+1)+' of '+pages.length,499,763,8,bold,blue)
  })
  return doc.save()
}
