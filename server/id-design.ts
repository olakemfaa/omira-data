import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import QRCode from 'qrcode'
import { PDFDocument, StandardFonts, rgb, pushGraphicsState, popGraphicsState, rectangle, clip, endPath, type PDFPage } from 'pdf-lib'
import { AppError, config } from './config.ts'

export const channel='https://whatsapp.com/channel/0029Vb6gzhAKWEKhdjbiUY3Z'
export const edition='2027'
export const mm=72/25.4, width=53.98*mm, height=85.6*mm
export type Identity={ name:string; position:string; birthday:string; joined:string }
export async function portrait(data:Buffer){
  try {
    const img=sharp(data,{limitInputPixels:40000000,failOn:'error'})
    const m=await img.metadata()
    if(!['jpeg','png','webp'].includes(m.format) || Math.min(m.width,m.height)<120)throw Error()
    return await img.rotate().resize(600,600,{fit:'cover',position:'centre'}).flatten({background:'#ffffff'}).jpeg({quality:92}).toBuffer()
  }catch{throw new AppError(422,'photo','Choose a readable JPG, PNG or WebP portrait at least 120 pixels wide and tall.')}
}
async function artwork(){
  const asset=(name:string)=>readFile(join(config.root,'web/public',name))
  return Promise.all([
    sharp(await asset('naijomi-logo-white.svg')).resize(880).png().toBuffer(),
    sharp(await asset('logo-full-light.svg')).resize(660).png().toBuffer(),
    sharp(await asset('icl-digital.jpeg')).trim({background:'#000000',threshold:18}).resize(660).png().toBuffer(),
    QRCode.toBuffer(channel,{errorCorrectionLevel:'Q',margin:4,scale:14,color:{dark:'#003925',light:'#ffffff'}})
  ])
}
let assets:ReturnType<typeof artwork>|undefined
export async function makeID(person:Identity,photo:Buffer){
  const doc=await PDFDocument.create()
  doc.setTitle('Naijomi staff ID · '+edition)
  const regular=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold)
  const [brand,omira,icl,qr]=await Promise.all((await (assets??=artwork())).map(b=>doc.embedPng(b)))
  const face=await doc.embedJpg(photo)
  const dark=rgb(0,.19,.14),green=rgb(0,.478,.247),lime=rgb(.72,.97,.51),mist=rgb(.94,.98,.95),white=rgb(1,1,1)
  let p:PDFPage
  const box=(x:number,t:number,w:number,h:number,color=white)=>p.drawRectangle({x,y:570-t-h,width:w,height:h,color})
  const image=(im:typeof brand,x:number,t:number,w:number)=>p.drawImage(im,{x,y:570-t-w*im.height/im.width,width:w,height:w*im.height/im.width})
  const label=(s:string,x:number,t:number,size:number,color=dark,font=bold,center=false)=>{
    const v=s.trim().replace(/\s+/g,' ')
    p.drawText(v,{x:x-(center?font.widthOfTextAtSize(v,size)/2:0),y:570-t-size,size,font,color})
  }
  async function fit(s:string,t:number,h:number,max:number,color=dark){
    const v=s.trim().replace(/\s+/g,' ')
    if([...v].some(c=>!bold.getCharacterSet().includes(c.codePointAt(0)!))){
      const {createCanvas,GlobalFonts}=await import('@napi-rs/canvas')
      if(!GlobalFonts.has('StaffID'))GlobalFonts.registerFromPath(join(config.root,'web/public/fonts/Poppins-700.woff2'),'StaffID')
      const canvas=createCanvas(1264,4*h),ctx=canvas.getContext('2d')
      ctx.font=4*max+'px StaffID, sans-serif'
      ctx.fillStyle=color===green?'#007a3f':'#003024'
      ctx.textAlign='center'
      ctx.textBaseline='middle'
      ctx.fillText(v,632,2*h,1264)
      image(await doc.embedPng(canvas.toBuffer('image/png')),22,t,316)
      return
    }
    for(let size=max;size>=8;size-=.5){
      const rows=['']
      for(const w of v.split(' ')){
        const last=rows.length-1, next=(rows[last]+' '+w).trim()
        if(bold.widthOfTextAtSize(next,size)<=316)rows[last]=next
        else for(const [i,c] of [...w].entries()){
          if(i===0 || bold.widthOfTextAtSize(rows.at(-1)!+c,size)>316)rows.push('')
          rows[rows.length-1]+=c
        }
      }
      const lines=rows.filter(Boolean)
      if(lines.length*size*1.11>h)continue
      lines.forEach((line,i)=>label(line,180,t+(h-lines.length*size*1.11)/2+i*size*1.11,size,color,bold,true))
      return
    }
    throw new AppError(422,'name','Shorten the name or position to fit the card.')
  }
  function base(){
    p=doc.addPage([width,height])
    box(0,0,360,570,mist)
    box(0,0,360,214,dark)
    p.pushOperators(pushGraphicsState(),rectangle(0,356,360,214),clip(),endPath())
    for(let i=0;i<12;i++)p.drawEllipse({x:370,y:358,xScale:90+i*12,yScale:90+i*12,borderColor:green,borderWidth:2,borderOpacity:.45})
    p.pushOperators(popGraphicsState())


    image(brand,23,19,151)
    label('STAFF ID',262,27,15,white)
    label(edition+'  /  NG',262,49,12,lime)
  }
  base()
  box(70,95,220,220,white)
  image(face,78,103,204)
  box(70,315,220,5,lime)
  await fit(person.name,333,68,30)
  await fit(person.position,405,45,19,green)
  box(0,472,360,98,dark)
  box(0,472,360,5,lime)
  box(179,497,1,49,green)
  label('BIRTHDAY',90,494,12,lime,bold,true)
  label('JOINED',270,494,12,lime,bold,true)
  label(person.birthday,90,514,20,white,bold,true)
  label(person.joined,270,514,20,white,bold,true)
  doc.getPage(0).scaleContent(width/360,height/570)
  base()
  box(73,96,214,214,green)
  image(qr,77,100,206)
  label('Naijomi on WhatsApp',180,321,22,dark,bold,true)
  label('Scan to follow our channel',180,353,15,green,regular,true)
  label('OUR US COMPANIES',180,400,12,green,bold,true)
  box(0,431,180,139,white)
  box(180,431,180,139,rgb(0,0,0))
  image(omira,19,462,142)
  image(icl,202,500-68*icl.height/icl.width,136)
  doc.getPage(1).scaleContent(width/360,height/570)
  return doc.save()
}
export async function printID(data:Uint8Array){
  const doc=await PDFDocument.create(),sheet=doc.addPage([210*mm,297*mm])
  const [front,back]=await doc.embedPdf(data,[0,1])
  const font=await doc.embedFont(StandardFonts.Helvetica)
  const line=(x:number,y:number,u:number,v:number)=>sheet.drawLine({start:{x,y},end:{x:u,y:v},thickness:.5})
  const text=(s:string,x:number,y:number,size=10)=>sheet.drawText(s,{x,y,font,size})
  text('Naijomi   /   Staff ID     '+edition,42,774,18)
  text('A4   /   Print at actual size (100%). Turn off Fit to page. Cut along the crop marks.',42,748)
  text('Place the two blank sides together with both logos upright, then laminate.',42,730)
  for(const [i,card] of [front,back].entries()){
    const x=(210*mm-2*width-40)/2+i*(width+40),y=410
    text(i?'BACK':'FRONT',x,y+height+20)
    sheet.drawPage(card,{x,y,width,height})
    for(const a of [-1,1])for(const b of [-1,1]){
      const l=x+(a>0?width:0),t=y+(b>0?height:0)
      line(l+3*a,t,l+11*a,t);line(l,t+3*b,l,t+11*b)
    }
  }
  text('53.98 x 85.60 mm per side   /   Check that this line measures 50 mm before cutting.',42,355)
  line(42,335,42+50*mm,335);for(const x of [42,42+50*mm])line(x,331,x,339)
  return doc.save()
}
