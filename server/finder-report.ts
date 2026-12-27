import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { PDFDocument, PDFHexString, PDFName, StandardFonts, degrees, drawText, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { config } from './config.ts'
import type { ZipArea } from './finder-zips.ts'

export type Listing = { business_name: string; industry?: string; address?: string; town?: string; state?: string; zip_code?: string; phone?: string; website?: string; person?: string; dm_title?: string; email?: string; level?: string }
type Report = { client?: string; kinds: string[]; region: string; areas: ZipArea[]; rows: Listing[]; compact?:boolean }

export async function finderReport({client,kinds,region,areas,rows,compact=false}:Report) {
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
  let page!:PDFPage, y=0
  const box=(x:number,top:number,width:number,height:number,color=white)=>
    page.drawRectangle({x,y:H-top-height,width,height,color})
  // Keep the thousands of text operators for a large export in compressed
  // page streams. Each page reuses the same two font entries.
  const zero=degrees(0)
  const commands:string[]=[]
  const text=(value:string,x:number,top:number,size=10,font=regular,color=ink)=>{
    const ops=drawText(font.encodeText(clean(value)),{
      x,y:H-top-size,font:font===bold?'Bold':'Regular',size,color,rotate:zero,xSkew:zero,ySkew:zero
    })
    commands.push(ops.join('\n'))
  }
  function finishText(){
    if(!commands.length)return
    const stream=doc.context.stream(deflateSync(commands.join('\n')+'\n'),{Filter:'FlateDecode'})
    page.node.addContentStream(doc.context.register(stream))
    commands.length=0
  }
  const fields = [
    ['No.',40],['Business name',250],['Location',112],['Phone number',100],['Email',220],
    ['DM name',138],['Website',228],['Job title',110],['Street address',205],['State',45],['ZIP',60],
    ['Industry',130],['Confidence',90]
  ] as const
  const values=(r:Listing,i:number)=>[String(i+1),r.business_name||'Unnamed business',r.town,r.phone,r.email,
    r.person,r.website,r.dm_title,r.address,r.state,r.zip_code,r.industry,r.level==='Check'?'Needs verification':r.level]
  const {csv}=await import('./http.ts')
  await doc.attach(csv([fields.map(([label])=>label),...rows.map(values)]),'icL-directory.csv',{
    mimeType:'text/csv',description:'All directory rows in table order'
  })
  // The reading layout gives the main contact fields more space. Both
  // layouts attach the same complete spreadsheet in the same order.
  const visible=compact ? fields.map((_,i)=>i) : [0,1,2,10,3,4,5,6]
  const widths=[48,178,120,63,125,200,122,182]
  const columns=visible.map((i,k)=>[fields[i][0],compact?fields[i][1]:widths[k]] as const)
  const left=compact?36:20, width=columns.reduce((n,c)=>n+c[1],0), W=width+2*left, H=compact?1440:875
  const rowHeight=compact?12:24, leading=compact?10:16, headHeight=compact?23:29
  const pageRows=compact?100:25, maxLines=compact?120:42
  const metrics=[
    [rows.length,'BUSINESSES'],[rows.filter(r=>r.phone).length,'WITH PHONE'],
    [rows.filter(r=>r.email).length,'WITH EMAIL'],[new Set(rows.map(r=>r.zip_code).filter(Boolean)).size,'ZIP CODES']
  ] as const
  let count=0
  function start() {
    finishText()
    page=doc.addPage([W,H])
    page.node.setFontDictionary(PDFName.of('Regular'),regular.ref)
    page.node.setFontDictionary(PDFName.of('Bold'),bold.ref)
    box(0,0,W,80,black)
    page.drawImage(logo,{x:left,y:H-80,width:80,height:80})
    box(0,80,W,3,blue)
    text('icL DIGITAL SERVICES     /     BUSINESS DIRECTORY',140,14,10,bold,rgb(.45,.72,1))
    const title=lines(kinds.join(' / '),W-left-710,bold,22)
    text(title.length===1?title[0]:'Business directory',140,33,22,bold,white)
    metrics.forEach(([n,label],i)=>{
      const x=W-left-560+140*i
      text(n.toLocaleString('en-US'),x,15,22,bold,white)
      text(label,x,47,compact?9:11,bold,rgb(.59,.77,1))
    })
    count=0
    y=95
  }
  function section(label:string,value:string) {
    const wrap=lines(value,width-150,regular,compact?11:13)
    for(let i=0;i<wrap.length;i++){
      if(y+19>H-40)start()
      if(i===0)text(label,left,y,compact?10:11,bold,blue)
      text(wrap[i]!,left+150,y,compact?11:13)
      y+=compact?15:17
    }
    y+=3
  }
  const bookmarks:{title:string;page:PDFPage;top:number}[]=[]
  function header(){
    box(left,y,width,headHeight,ink)
    let x=left
    for(const [name,w] of columns){
      text(name.toUpperCase(),x+5,y+(compact?6:7),compact?9:11,bold,white)
      x+=w
    }
    y+=headHeight
  }
  start()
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
  if(groups.size)section('REQUESTED ZIPS',[...groups].sort(([a],[b])=>a.localeCompare(b,'en'))
    .map(([city,codes])=>(town?'':city+'  /  ')+codes.join(', ')).join('    •    '))
  y+=5
  let current=''
  for(const [index,r] of rows.entries()){
    if(index%75===74)await new Promise<void>(resolve=>setImmediate(resolve))
    const data=values(r,index)
    if(!compact)data[2]=[r.town,r.state].filter(Boolean).join(', ')
    const cells=visible.map((field,i)=>{
      const value=data[field]
      const font=i===1?bold:regular
      const space=columns[i][1]-10
      const content=clean(value||'')
      const size=compact?Math.max(7.5,Math.min(9,space/Math.max(.01,font.widthOfTextAtSize(content,1)))):13.5
      return {font,size,parts:lines(content,space,font,size)}
    })
    const area=[r.town,r.state].filter(Boolean).join(', ') || 'Location unavailable'
    const key=area.toLowerCase()
    const n=Math.max(...cells.map(c=>c.parts.length))
    for(let offset=0;offset<n;offset+=maxLines){
      const height=rowHeight+leading*(Math.min(maxLines,n-offset)-1)
      if(count>=pageRows || y+height+(count?0:headHeight)>H-40)start()
      if(!count)header()
      if(key!==current){
        bookmarks.push({title:area,page,top:H-y+headHeight})
        current=key
      }
      if(index%2===0)box(left,y,width,height,pale)
      if(index%10===0 && count)box(left,y,width,.55,rgb(.71,.8,.93))
      let x=left
      cells.forEach(({parts,font,size},i)=>{
        parts.slice(offset,offset+maxLines).forEach((line,j)=>
          text(line,x+5,y+(compact?1:4)+leading*j,size,font,i===0?blue:i===1 || !compact?ink:muted))
        x+=columns[i][1]
      })
      y+=height
      count++
    }
  }
  finishText()
  // A PDF outline lets readers jump straight to each city, even in a
  // directory hundreds of pages long. Destinations point to the first listing in each city.
  if(bookmarks.length>1){
    const ctx=doc.context, root=ctx.nextRef(), refs=bookmarks.map(()=>ctx.nextRef())
    ctx.assign(root,ctx.obj({Type:'Outlines',Count:refs.length,First:refs[0],Last:refs.at(-1)}))
    bookmarks.forEach(({title,page,top},i)=>{
      ctx.assign(refs[i],ctx.obj({
        Title:PDFHexString.fromText(title),Parent:root,
        ...(i>0?{Prev:refs[i-1]}:{}),...(i+1<refs.length?{Next:refs[i+1]}:{}),
        Dest:[page.ref,'XYZ',null,top,null]
      }))
    })
    doc.catalog.set(PDFName.of('Outlines'),root)
  }
  const pages=doc.getPages()
  pages.forEach((p,i)=>{
    page=p
    box(left,H-33,width,1,pale)
    text('icL Digital Services   /   Business directory',left,H-24,10,bold,muted)
    text('Full details in attached CSV   /   icL-directory.csv',left+295,H-24,10,regular,muted)
    text(date,W-left-300,H-24,10,regular,muted)
    const number='Page '+(i+1)+' of '+pages.length
    text(number,W-left-bold.widthOfTextAtSize(number,10),H-24,10,bold,blue)
    finishText()
  })
  return doc.save()
}
