// Run after npm run build. Synthetic events only, no sign-in, audio or real calls.
import { chromium } from 'playwright-core'
import { mkdtempSync, rmSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { Settings } from 'luxon'
import { unzipSync } from 'fflate'

const dir = mkdtempSync(join(tmpdir(), 'omira-browser-phone-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts')
const { closeDb, one, count, insert, now, uuid, saveSetting } = await import('../server/db.ts')
const app = await build()
const url = await app.listen({ host: '127.0.0.1', port: 0 })
// --fixture-only runs the exact controls script in the fake phone, without loading an extension.
const fixtureOnly = process.argv.includes('--fixture-only')
const controls = readFileSync('phone-controls/controls.js','utf8').replace('https://omiradata.com',url)
const ext = join(dir,'controls')
if (!fixtureOnly) {
  mkdirSync(ext)
  for (const file of ['manifest.json','focus.js']) copyFileSync('phone-controls/'+file,join(ext,file))
  writeFileSync(join(ext,'controls.js'),controls)
}
const browser = await chromium.launchPersistentContext(join(dir,'profile'), {
  executablePath: process.env.CHROME_PATH || chromium.executablePath(),
  headless:true, serviceWorkers:fixtureOnly ? 'block' : 'allow', args:['--disable-background-networking', ...(fixtureOnly
    ? ['--disable-extensions']
    : ['--disable-extensions-except='+ext,'--load-extension='+ext])],
  viewport:{width:1360,height:860}
})
try {
  const context = browser
  const origin='https://applications.zoom.us'
  await context.route('**/*',route=>{
    const src=route.request().url()
    if(src.startsWith(url+'/')) return route.continue()
    if(src.startsWith(origin+'/')) return route.fulfill({contentType:'text/html',body:`<section><p id="number"></p><button title="End call" onclick="window.hangs++">End call</button>
      <button onclick="document.getElementById('pad').hidden=false">Keypad</button>
      <div id="pad" hidden></div></section><script>
      ${fixtureOnly ? controls : ''}
      window.logs=[];window.hangs=0;window.keys='';
      for(const n of '123456789*0#') {
        const b=document.createElement('button');b.textContent=n;b.onclick=()=>window.keys+=n;document.getElementById('pad').append(b)
      }
      onmessage=e=>{logs.push(e.data);if(e.data.type==='zp-make-call')document.getElementById('number').textContent=e.data.data.number}
      </script>`})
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
  const helper = async () => {
    const setupLink=page.getByText('Keep Omira in front on Windows',{exact:true})
    if (!await page.evaluate(()=>/Windows/i.test(navigator.userAgent))) {
      assert.equal(await setupLink.count(),0)
      return
    }
    await setupLink.click()
    assert.equal(await page.getByText('Download Windows helper').getAttribute('href'),'/omira-dialer-helper.zip')
    await setupLink.click()
  }
  await helper()
  const archive=await context.request.get(url+'/omira-dialer-helper.zip')
  assert.equal(archive.status(),200)
  const files=unzipSync(await archive.body())
  assert.deepEqual(Object.keys(files).sort(),['Focus.cs','Install.cmd','Read me.txt','Tray.cs'])
  for(const [file,body] of Object.entries(files)) {
    assert.equal(Buffer.from(body).toString().replaceAll('\r',''), readFileSync('scripts/dialer-helper/'+file,'utf8').replaceAll('\r',''))
  }
  const signal = 'Dialing with Zoom | OMIRA DATA'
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
  assert.equal(await page.title(),signal)
  await zoomHidden()
  assert.equal(firstNumber,'2015550112')
  await event('ended','unrelated',firstNumber,'inbound')
  await event('ended','wrong','2015550100')
  await event('connected','manual',firstNumber)
  const hangs = () => frame.evaluate(()=>(window as any).hangs)
  const keys = () => frame.evaluate(()=>(window as any).keys)
  const sendDigit = (n:string) => page.getByRole('button',{ name:'Send '+n, exact:true }).first().click()
  const extension = browser.serviceWorkers().some(worker=>worker.url().endsWith('/focus.js'))
  if (fixtureOnly) assert.equal(extension,false)
  console.log('Extension loaded:', extension)
  const displayed = (number:string) => frame.locator('#number').evaluate((e,s)=>{e.textContent=s},number)
  await displayed('2015550100')
  await sendDigit('1')
  await page.getByText(/Could not use the in-call keypad/).first().waitFor()
  assert.equal(await keys(),'')
  await page.getByRole('button',{name:'Hang up',exact:true}).first().click()
  await page.getByText(/Could not confirm the active phone controls/).first().waitFor()
  assert.equal(await hangs(),0)
  await displayed('(201) 555-0112')
  await sendDigit('2')
  await page.keyboard.press('3')
  await sendDigit('*')
  await sendDigit('#')
  await frame.waitForFunction(()=>(window as any).keys.length===4,undefined,{polling:50})
  assert.equal(await keys(),'23*#')
  await page.getByRole('button',{name:'Hang up',exact:true}).first().click()
  await frame.waitForFunction(()=>(window as any).hangs===1,undefined,{polling:50})
  assert.equal(one("SELECT ended_at FROM calls WHERE provider_id='manual'")?.ended_at,null)
  await zoomHidden()
  await event('ended','manual',firstNumber)
  await event('ended','manual',firstNumber)
  await until(()=>!!one("SELECT id FROM calls WHERE provider='zoom' AND provider_id='manual' AND connected_at IS NOT NULL AND ended_at IS NOT NULL"))
  assert.equal(count('SELECT COUNT(*) FROM calls'),1)
  await page.locator('.dock-pill').filter({hasText:'to finish'}).waitFor()
  assert.equal(await page.title(),'Manual dial | OMIRA DATA')
  await zoomHidden()
  await page.locator('.dock-pill').click()
  await page.getByRole('heading',{name:'Calls to finish'}).waitFor()
  await zoomHidden()
  console.log('Manual call matched and ended once. Zoom stayed hidden through result review.')
  frame=await open('/sales/dialer')
  await helper()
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
  console.log('Owner check simulated one dial and stopped without touching the campaign.')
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
  assert.equal(await page.title(),signal)
  await event('ringing','auto1',number)
  await event('connected','auto1',number)
  await until(()=>current().state==='talking')
  const premature=await context.request.post(url+'/api/dialer/wrap',{headers:{'x-csrf':(await setup.json()).csrf},data:{callId:current().call_id,wrap:{outcome:'Voicemail'}}})
  assert.equal(premature.status(),409)
  assert.equal(current().state,'talking')
  await btn('Keypad').click()
  await page.keyboard.press('9')
  await sendDigit('0')
  await frame.waitForFunction(()=>(window as any).keys==='90',undefined,{polling:50})
  assert.equal(current().state,'talking')
  await btn('Close keypad').click()
  await page.getByRole('button',{name:/^Voicemail/}).first().click()
  await frame.waitForFunction(()=>(window as any).hangs===1,undefined,{polling:50})
  assert.equal(await hangs(),1)
  await event('ended','late',number)
  await page.waitForTimeout(400)
  assert.equal(current().state,'talking')
  await zoomHidden()
  await event('ended','auto1',number)
  await until(()=>one("SELECT outcome FROM calls WHERE provider_id='auto1'")?.outcome==='Voicemail')
  const second=await dialed(2)
  assert.equal(await page.title(),signal)
  assert.notEqual(second,number)
  await event('ended','auto1',number)
  await event('ringing','auto2',second)
  await event('connected','auto2',second)
  await until(()=>current().state==='talking')
  await page.getByRole('button',{name:/^Gatekeeper/}).first().click()
  await frame.waitForFunction(()=>(window as any).hangs===2,undefined,{polling:50})
  await btn('Stop auto-dial').click()
  await event('ended','auto2',second)
  await until(()=>current().state==='ready')
  assert.equal(await page.title(),'Dialer | OMIRA DATA')
  await page.waitForTimeout(3400)
  assert.equal(one("SELECT outcome FROM calls WHERE provider_id='auto2'").outcome,'Gatekeeper')
  assert.equal(count('SELECT count(*) FROM calls WHERE campaign_id=?',campaignId),2)
  assert.deepEqual(errors,[])
  console.log('Campaign outcome, hangup, advance, keypad, duplicate events, answered outcome and stop during hang-up passed.')
} finally { await browser.close(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) }
