import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { citySelection, matchCity, ZIP_LIMIT } from '../shared/postal-cities.ts'
import { US_STATES } from '../shared/schema.ts'
import { postalCities, withinZips, zipAreas } from '../server/finder-zips.ts'

const dir=mkdtempSync(join(tmpdir(),'icl-directory-'))
Object.assign(process.env,{OMIRA_DATA:dir,NODE_ENV:'test',PUBLIC_URL:'',SETUP_CODE:'',LOG_LEVEL:'error'})
const {build}=await import('../server/main.ts')
const {createUser,openSession}=await import('../server/auth.ts')
const {closeDb,one,run}=await import('../server/db.ts')
const app=await build()
after(async()=>{await app.close();closeDb();rmSync(dir,{recursive:true,force:true})})
const session=openSession(createUser({name:'Sample owner',role:'owner',email:'owner@example.test',hash:'unused'}))
const headers={cookie:'omira_session='+session.token,host:'127.0.0.1:4780','x-csrf':session.csrf}
async function req(path:string,body?:any,expected=200,icl=true) {
  const r=await app.inject({method:body?'POST':'GET',url:'/api/finder'+path,headers:{...headers,...(icl?{'x-workspace':'icl'}:{})},payload:body})
  assert.equal(r.statusCode,expected,path+' '+r.body.slice(0,150))
  return r.json()
}
test('ZIPs retain leading zeros, support ZIP+4 and never infer matches from a town alone',()=>{
  const rows=['07102-1234','071021234','07102X','08608',''].map(zip=>({zip,name:'Oak Plumbing',state:'NJ',src:'map',fit:'type' as const,kind:0}))
  assert.equal(withinZips(rows),rows)
  assert.deepEqual(withinZips([...rows,{...rows[0]!,state:'NY'}],['07102']).map(r=>[r.town,r.zip]),[['Newark','07102'],['Newark','07102']])
  assert.equal(zipAreas(['07102','07102']).length,1)
})

test('one 2,400-business PDF with every filtered row exactly once, continuous pages and city bookmarks',async()=>{
  const {insert,tx}=await import('../server/db.ts')
  const id='sample-directory'
  insert('finds',{id,state:'Done',title:'Sample plumbers',states:'["NJ"]',kinds:'["plumbing"]',prepared_for:'Example Company',zip_codes:'["07102","08540"]',total:2400})
  tx(()=>{
    for(let k=2401;k>0;k--){
      const first=k<=1200
      run(`INSERT INTO found (find_id,k,business_name,town,state,zip_code,industry,phone,email,address,level,chain,person,dm_title,website)
        VALUES (?,?,?,?,'NJ',?,'Plumbing','2015550101',?,?,'Confirmed','','Jordan Lee','Owner','www.example.test')`,
        id,k,'Sample '+String(k).padStart(4,'0'),first?'Newark':'Princeton',first?'07102':'08540',
        k===2401?'':'team'+k+'@example.test',k+' Example Street')
    }
  })
  const url='/api/finder/'+id+'/export.pdf?workspace=icl&show=all&has=email'
  const pdf=await app.inject({method:'GET',headers,url:url+'&layout=compact'})
  assert.equal(pdf.statusCode,200)
  assert.match(String(pdf.headers['content-disposition']),/Example Company - Sample plumbers\.pdf/)
  const {getDocumentProxy,extractText}=await import('unpdf')
  const doc=await getDocumentProxy(new Uint8Array(pdf.rawPayload))
  try {
    const marks=await doc.getOutline()
    assert.deepEqual(marks.map(m=>m.title),['Newark, NJ','Princeton, NJ'])
    const second=await doc.getPageIndex((marks[1].dest as any[])[0])
    const {text}=await extractText(doc)
    assert.equal(text.length,24)
    assert.equal(second,12)
    assert.ok(text[second].includes('Sample 1201'))
    const files=await doc.getAttachments()
    const sheet=files?.get('icL-directory.csv')
    assert.ok(sheet)
    const content=sheet.content ?? await doc.getAttachmentContent('icL-directory.csv')
    assert.ok(content)
    const csvRows=new TextDecoder().decode(content).split('\r\n')
    assert.equal(csvRows.length,2401)
    assert.equal(csvRows[0],'No.,Business name,Location,Phone number,Email,DM name,Website,Job title,Street address,State,ZIP,Industry,Confidence')
    assert.equal(csvRows[1].split(',')[2],'Newark')
    assert.match(csvRows[1],/team1@example.test,Jordan Lee,www.example.test,Owner,1 Example Street,NJ,07102,Plumbing,Confirmed$/)
    assert.match(csvRows[2400],/^2400,Sample 2400,/)
    assert.ok(!csvRows.some(line=>line.includes('Sample 2401')))
    assert.ok(text[0].includes('2,400'))
    for(const [index,page] of text.entries()){
      assert.ok(page.includes('Page '+(index+1)+' of '+text.length))
      for(const label of ['BUSINESS NAME','LOCATION','PHONE NUMBER','EMAIL','DM NAME','WEBSITE','STREET ADDRESS'])assert.ok(page.includes(label),label)
      assert.equal(page.match(/Sample \d{4}/g)?.length,100)
      assert.doesNotMatch(page,/Part \d+ of/)
    }
    const numbers=Array.from(text.join(' ').matchAll(/Sample (\d{4})/g),m=>Number(m[1]))
    assert.deepEqual(numbers,Array.from({length:2400},(_,i)=>i+1))
  }finally{await doc.loadingTask.destroy()}
  const large=await app.inject({method:'GET',headers,url})
  const readable=await getDocumentProxy(new Uint8Array(large.rawPayload))
  try {
    const first=await readable.getPage(1)
    const {items}=await first.getTextContent()
    const entry=items.find(i=>'str' in i && i.str.includes('Sample 0001'))
    assert.ok(entry && 'height' in entry && entry.height>=13)
    const {text}=await extractText(readable)
    assert.ok(text[1].includes('07102') && text[1].includes('ZIP'))
    assert.equal(text.length,96)
    assert.equal(text[0].match(/Sample \d{4}/g)?.length,25)
    assert.ok(text.at(-1)?.includes('Sample 2400'))
    for(const label of ['BUSINESS NAME','LOCATION','PHONE NUMBER','EMAIL','DM NAME','WEBSITE'])assert.ok(text[0].includes(label))
    const data=await readable.getAttachmentContent('icL-directory.csv')
    assert.ok(data && new TextDecoder().decode(data).includes('Jordan Lee,www.example.test,Owner,1 Example Street'))
  }finally{await readable.loadingTask.destroy()}
  const empty=await app.inject({method:'GET',headers,url:url+'&zip=00000'})
  assert.equal(empty.statusCode,422)
})
test('the whole postal directory round-trips through city search, including large cities',()=>{
  for(const state of Object.keys(US_STATES)){
    const cities=postalCities(state)
    assert.ok(cities.length,state)
    assert.deepEqual(cities.map(t=>t.city),cities.map(t=>t.city).sort((a,b)=>a.localeCompare(b,'en')))
    assert.ok(citySelection(cities,cities,'').codes.length<=ZIP_LIMIT,state)
    for(const town of cities){
      assert.ok(town.codes.length && town.codes.length<=ZIP_LIMIT,town.city)
      assert.deepEqual(town.codes,[...new Set(town.codes)].sort())
      for(const area of zipAreas(town.codes)){
        assert.equal(area.state,state)
        assert.equal(area.city,town.city)
      }
    }
  }
  assert.equal(matchCity(postalCities('MO'),'St. Louis').match?.city,'Saint Louis')
})
test('city lookup is scoped to icL and suggests without submitting partial or wrong-state matches',async()=>{
  const {cities}=await req('/city-zips?state=NJ')
  const partial=matchCity(cities,'Newar')
  assert.equal(partial.match,undefined)
  assert.ok(partial.suggestions.some(t=>t.city==='Newark'))
  const newark=matchCity(cities,'  neWarK ').match!
  assert.ok(newark.codes.includes('07102') && newark.codes.includes('07199'))
  assert.equal(newark.codes.length,20)
  assert.ok(!newark.codes.includes('08540'))
  assert.equal(matchCity(cities,'Zzzz').match,undefined)
  const de=matchCity((await req('/city-zips?state=DE')).cities,'Newark').match!
  assert.ok(de.codes.every(code=>!newark.codes.includes(code)))
  const dc=matchCity((await req('/city-zips?state=DC')).cities,'Washington').match!
  assert.ok(dc.codes.length>200)
  assert.equal((await req('/zip-areas',{codes:dc.codes})).areas.length,dc.codes.length)
  await req('/city-zips?state=NJ',undefined,404,false)
  await req('/city-zips?state=ZZ',undefined,422)
  await req('/city-zips',undefined,422)
  await req('/zip-areas',{codes:Array(ZIP_LIMIT+1).fill('07102')},422)
})
test('combine typed and picked cities once, and flag incomplete lists',()=>{
  const cities=postalCities('NJ')
  const {towns,codes}=citySelection(cities,[],'Newark, Princeton; NEWARK')
  assert.deepEqual(towns.map(t=>t.city),['Newark','Princeton'])
  assert.equal(codes.length,25)
  assert.equal(new Set(codes).size,25)
  const mixed=citySelection(cities,[towns[0]!],'Princeton')
  assert.deepEqual(mixed.codes,codes)
  assert.ok(!mixed.incomplete && !mixed.unknown.length)
  assert.deepEqual(citySelection(cities,towns,'').codes,codes)
  assert.deepEqual(citySelection(cities,towns.slice(1),'').codes,towns[1]!.codes)
  assert.deepEqual(citySelection(cities,towns,'Bad name, Trenton').unknown,['Bad name'])
  assert.equal(citySelection(cities,towns,'Tren').incomplete,true)
  assert.ok(citySelection(cities,towns,'Tren').suggestions.some(t=>t.city==='Trenton'))
})
const target={kinds:['plumbing'],states:['NJ'],zipCodes:['07102','08540','07102'],preparedFor:'Example Company'}
test('icL preview resolves towns and rejects malformed, unknown, wrong-state or conflicting requests',async()=>{
  const r=await req('/zip-areas',{codes:['07102','08540','10001','00000']})
  assert.deepEqual(r.areas.map((a:any)=>[a.city,a.state]),[['Newark','NJ'],['Princeton','NJ'],['New York','NY'],['','']])
  for(const invalid of [{zipCodes:['10001']},{zipCodes:['00000']},{zipCodes:['7102']},{zipCodes:[]},{states:['NJ','NY']},{spot:[40,-74]},{add:true}])
    await req('',{...target,...invalid},422)
  await req('',target,404,false)
  await req('/zip-areas',{codes:['07102']},404,false)
})
async function finished(id:string){
  for(let i=0;i<240;i++){
    const r=await req('/'+id+'?show=all')
    if(r.find.state==='Done') return r
    assert.notEqual(r.find.state,'Failed',r.find.error)
    await new Promise(resolve=>setTimeout(resolve,100))
  }
  throw Error('Timed out waiting for local directory')
}
test('offline scraper, rerun, filtered PDF, CSV and profile isolation',async()=>{
  const {DuckDBInstance}=await import('@duckdb/node-api')
  const box=join(dir,'finder'); mkdirSync(box,{recursive:true})
  const db=await DuckDBInstance.create(':memory:'),c=await db.connect()
  const path=join(box,'map_NJ.parquet').replaceAll('\\','/').replaceAll("'","''")
  await c.run(`COPY (SELECT * FROM (VALUES
    ('Oak Plumbing','plumbing',['drain_cleaning'],0.9,'open',['oak.example.test'],['+12015550110'],['oak@example.test'],[''],NULL,'1 Main St','Newark','07102',-74.17,40.73),
    ('Hill Plumbing','plumbing',NULL,0.9,'open',NULL,['+12015550111'],NULL,NULL,NULL,'2 Main St',NULL,'08540',-74.65,40.36),
    ('Outside Plumbing','plumbing',NULL,0.9,'open',NULL,['+12015550112'],NULL,NULL,NULL,'3 Main St','Trenton','08608',-74.76,40.22))
    t(name,cat,alt,sure,open,websites,phones,emails,socials,brand,address,town,zip,lon,lat)) TO '${path}' (FORMAT parquet)`)
  c.closeSync();db.closeSync()
  const {id}=await req('',target), result=await finished(id)
  assert.deepEqual(result.rows.map((x:any)=>x.zip_code).sort(),['07102','08540'])
  assert.equal(result.rows.find((x:any)=>x.zip_code==='08540').town,'Princeton')
  assert.equal(result.find.prepared_for,target.preparedFor)
  assert.equal((await req('')).unsent.length,0)
  assert.equal((await req('',undefined,200,false)).rows.length,0)
  await req('/'+id,undefined,404,false)
  assert.equal(one('SELECT COUNT(*) n FROM sheets').n,0)
  const rerun=await finished((await req('/'+id+'/again',{})).id)
  assert.equal(rerun.total,2)
  assert.deepEqual(rerun.find.areas,result.find.areas)
  assert.equal(rerun.find.prepared_for,target.preparedFor)
  run("UPDATE found SET have='-',level='Likely' WHERE find_id=?",id)
  assert.equal((await req('/'+id)).total,2)
  const file=(ext:string,query='')=>app.inject({method:'GET',headers,url:'/api/finder/'+id+'/export.'+ext+'?workspace=icl&show=all'+query})
  const pdf=await file('pdf','&zip=07102')
  assert.equal(pdf.statusCode,200)
  assert.match(pdf.headers['content-type'] as string,/application\/pdf/)
  const {extractText}=await import('unpdf')
  const text=(await extractText(new Uint8Array(pdf.rawPayload))).text.join(' ')
  for (const label of ['Example Company','New Jersey','Plumb','Newark','07102','Oak Plumbing','icL Digital Services']) assert.ok(text.includes(label),label+' missing')
  assert.doesNotMatch(text,/Outside Plumbing|Hill Plumbing|Princeton/)
  const csv=await file('csv')
  assert.match(csv.body,/Hill Plumbing/);assert.doesNotMatch(csv.body,/Outside Plumbing/)
  await req('/'+id+'/export.pdf',undefined,404,false)
  const town=matchCity((await req('/city-zips?state=NJ')).cities,'Newark').match!
  const cityResult=await finished((await req('',{...target,zipCodes:town.codes})).id)
  assert.deepEqual(cityResult.rows.map((r:any)=>r.zip_code),['07102'])
  assert.deepEqual(cityResult.find.areas.map((a:any)=>a.zip),town.codes)
  const townFile=await app.inject({method:'GET',headers,url:'/api/finder/'+cityResult.find.id+'/export.pdf?workspace=icl&show=all'})
  assert.equal(townFile.statusCode,200)
  const directory=(await extractText(new Uint8Array(townFile.rawPayload))).text.join(' ')
  assert.match(directory,/Newark, New Jersey/)
  for(const code of town.codes)assert.ok(directory.includes(code),code)
  assert.doesNotMatch(directory,/Hill Plumbing|Outside Plumbing/)
  const multiple=citySelection(postalCities('NJ'),[town],'Princeton')
  const combined=await finished((await req('',{...target,zipCodes:multiple.codes})).id)
  assert.deepEqual(combined.rows.map((r:any)=>r.zip_code).sort(),['07102','08540'])
  assert.deepEqual(combined.find.areas.map((a:any)=>a.zip),multiple.codes)
  const list=await app.inject({method:'GET',headers,url:'/api/finder/'+combined.find.id+'/export.pdf?workspace=icl&show=all'})
  const grouped=(await extractText(new Uint8Array(list.rawPayload))).text.join(' ')
  assert.match(grouped,/Newark\s+\/\s+07101, 07102/)
  assert.match(grouped,/Princeton\s+\/\s+08540, 08541/)
  assert.doesNotMatch(grouped,/08608|Outside Plumbing/)
  const normal=await finished((await req('',{kinds:['plumbing'],states:['NJ']},200,false)).id)
  assert.equal(normal.total,3)
  const limited=await finished((await req('',{kinds:['plumbing'],states:['NJ'],zipCodes:['07102']})).id)
  assert.equal(limited.total,1)
  assert.equal(limited.find.prepared_for,null)
  assert.equal(limited.rows[0].zip_code,'07102')
  const other=await req('',undefined,200,false)
  assert.deepEqual(other.rows.map((r:any)=>r.id),[normal.find.id])
  assert.equal(other.stats.found.n,3)
  const regular=await app.inject({method:'GET',headers,url:'/api/finder/'+normal.find.id+'/export.pdf?workspace=icl&show=all'})
  assert.equal(regular.statusCode,200)
  const denied=await app.inject({method:'GET',url:'/api/finder/'+normal.find.id+'/export.pdf?workspace=icl'})
  assert.ok([401,403].includes(denied.statusCode))
  assert.equal(normal.find.prepared_for,null)
})
