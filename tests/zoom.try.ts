// Run after npm run build. Synthetic events only, no sign-in, audio or real calls.
import { chromium } from 'playwright-core'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { Settings } from 'luxon'

const dir = mkdtempSync(join(tmpdir(), 'omira-browser-phone-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts')
const { closeDb, one, count, insert, now, uuid, saveSetting } = await import('../server/db.ts')
const app = await build()
const url = await app.listen({ host: '127.0.0.1', port: 0 })
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
try {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1360, height: 860 } })
  const origin='https://applications.zoom.us'
  await context.route('**/*',route=>{
    const src=route.request().url()
    if(src.startsWith(url+'/')) return route.continue()
    if(src.startsWith(origin+'/')) return route.fulfill({contentType:'text/html',body:'<script>window.logs=[]; onmessage=e=>logs.push(e.data)</script>'})
    return route.abort()
  })
  const setup = await context.request.post(url + '/api/setup', { data: { name: 'Pilot Owner', email: 'pilot@example.test', password: 'example password 24' } })
  const owner = one("SELECT id FROM users WHERE role='owner'").id
  const created = await context.request.post(url + '/api/r/leads', { headers: { 'x-csrf': (await setup.json()).csrf }, data: { business_name: 'Pilot Shop', phone: '201-555-0111' } })
  const lead = (await created.json()).row.id
  saveSetting('zoom_embed',true)
  const page=await context.newPage()
  page.setDefaultTimeout(6500)
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{if(r.status()>=400) console.log(r.status(),r.url())})
  const open=async(path:string)=>{
    await page.goto(url+path)
    const f=(await (await page.locator('#zoom-embeddable-phone-iframe').elementHandle())!.contentFrame())!
    await f.waitForURL(origin+'/**')
    await f.waitForFunction(()=> (window as any).logs?.some((x:any)=>x.type==='zp-init-config'),undefined,{polling:80})
    return f
  }
  let frame=await open('/sales/manual')
  await page.locator('.dock-pill').filter({hasText:'Zoom Phone'}).click()
  await page.locator('#zoom-embeddable-phone-iframe').waitFor({state:'visible'})
  await page.getByRole('button',{name:'Minimize Zoom Phone'}).click()
  await page.locator('.dock-pill').waitFor({state:'visible'})
  const dialed=async(n:number)=>{
    await frame.waitForFunction(n=>(window as any).logs.filter((x:any)=>x.type==='zp-make-call').length===n,n,{polling:80,timeout:12000}).catch(async e=>{console.log(errors, (await page.locator("body").innerText()).slice(-600),await frame.evaluate(()=>(window as any).logs));throw e})
    const cmd=await frame.evaluate(()=> (window as any).logs.filter((x:any)=>x.type==='zp-make-call').at(-1))
    assert.equal(cmd.data.autoDial,true)
    return cmd.data.number.replace(/^\+?1(?=\d{10}$)/,'')
  }
  const event=(kind:string,id:string,number:string,direction='outbound')=>frame.evaluate(m=>parent.postMessage(m,'*'),{
    type:'zp-call-'+kind+'-event',data:{callId:id,direction,callee:{phoneNumber:'+1'+number},result:kind==='ended'?(id==='auto2'?'missed':'ended'):undefined}
  })
  const until=async(fn:()=>boolean)=>{
    for(let i=0;i<120;i++){if(fn()) return; await page.waitForTimeout(40)}
    throw Error('Timeout '+fn.toString()+' '+(await page.locator('body').innerText()).slice(-550))
  }
  await page.getByRole('textbox',{name:'Phone number'}).fill('(201) 555-0112')
  await page.locator('.manual-dial button[type="submit"]').click()
  const zoomHidden=async()=>assert.equal(await page.locator('.zoom-box').getAttribute('aria-hidden'),'true')
  const firstNumber=await dialed(1)
  await zoomHidden()
  assert.equal(firstNumber,'2015550112')
  await event('ended','unrelated',firstNumber,'inbound')
  await event('ended','wrong','2015550100')
  await event('connected','manual',firstNumber)
  await event('ended','manual',firstNumber)
  await event('ended','manual',firstNumber)
  await until(()=>!!one("SELECT id FROM calls WHERE provider='zoom' AND provider_id='manual' AND connected_at IS NOT NULL AND ended_at IS NOT NULL"))
  assert.equal(count('SELECT COUNT(*) FROM calls'),1)
  await page.locator('.dock-pill').filter({hasText:'to finish'}).waitFor()
  await zoomHidden()
  await page.locator('.dock-pill').click()
  await page.getByRole('heading',{name:'Calls to finish'}).waitFor()
  await zoomHidden()
  console.log('Manual call matched and ended once. Zoom stayed hidden through result review.')
  frame=await open('/sales/dialer')
  await page.getByText('Test auto dialer',{exact:true}).click()
  await page.getByLabel('Test number').fill('2015550119')
  await page.getByRole('button',{name:'Start one test call'}).click()
  assert.equal(await dialed(1),'2015550119')
  await zoomHidden()
  await event('connected','check','2015550119')
  await event('ended','check','2015550119')
  await page.getByRole('button',{name:'File test and stop'}).click()
  await until(()=>!one('SELECT id FROM dial_sessions WHERE ended_at IS NULL'))
  assert.equal(one("SELECT outcome FROM calls WHERE provider_id='check' AND lead_id IS NULL").outcome,'Other')
  assert.equal(count('SELECT COUNT(*) FROM leads'),1)
  console.log('Owner check placed exactly one test call and stopped without touching leads.')
  Settings.now = () => Date.parse('2026-12-21T15:00:00Z')
  const sheet = uuid(), campaignId = uuid()
  insert('sheets', { id: sheet, name: 'Test list' })
  insert('campaigns', { id: campaignId, name: 'Test campaign', sheet_id: sheet, status: 'Running' })
  for (let i = 0; i < 9; i++) {
    const number = '201555013' + i
    insert('leads', { id: uuid(), sheet_id: sheet, business_name: 'Sample lead ' + i, state: 'NJ', phone: number, phone_norm: number, stage: 'New', attempts: 0, row_no: i })
  }
  insert('dial_sessions', { id: uuid(), campaign_id: campaignId, user_id: owner, lead_id: lead, state: 'ready', started_at: now(), state_at: now() })
  frame=await open('/sales/dialer')
  const current=()=>one('SELECT * FROM dial_sessions WHERE user_id=? AND ended_at IS NULL',owner)
  const btn=(name:string)=>page.getByRole('button',{name,exact:true}).first()
  await btn('Call now').click()
  const number=await dialed(1)
  await event('ringing','auto1',number)
  await event('connected','auto1',number)
  await until(()=>current().state==='talking')
  await page.getByRole('button',{name:/^Voicemail/}).first().click()
  await event('ended','late',number)
  await page.waitForTimeout(400)
  assert.equal(current().state,'talking')
  await zoomHidden()
  await event('ended','auto1',number)
  await until(()=>one("SELECT outcome FROM calls WHERE provider_id='auto1'")?.outcome==='Voicemail')
  const second=await dialed(2)
  assert.notEqual(second,number)
  await event('ended','auto1',number)
  await event('ringing','auto2',second)
  await btn('Stop auto-dial').click()
  await event('ended','auto2',second)
  await until(()=>current().state==='ready')
  await page.waitForTimeout(3400)
  assert.equal(one("SELECT outcome FROM calls WHERE provider_id='auto2'").outcome,'No answer')
  assert.equal(count('SELECT count(*) FROM calls WHERE campaign_id=?',campaignId),2)
  assert.deepEqual(errors,[])
  console.log('Campaign outcome, hangup, advance, duplicate events, missed call and stop passed.')
} finally { await browser.close(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) }
