// Run after npm run build. Synthetic events only, no sign-in, audio or real calls.
import { chromium } from 'playwright-core'
import { mkdtempSync, rmSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { Settings } from 'luxon'
import { unzipSync } from 'fflate'

// On GitHub only the last line of a failed step is public. This puts the reason beside it. Made-up numbers only.
if (process.env.GITHUB_ACTIONS) process.on('uncaughtExceptionMonitor', (e) => console.log('::error title=Zoom dialer check::' + String(e?.stack ?? e).slice(0, 1500).replaceAll('%', '%25').replaceAll('\r', '').replaceAll('\n', '%0A')))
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
  copyFileSync('phone-controls/manifest.json',join(ext,'manifest.json'))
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
  let simulateControls = fixtureOnly
  await context.route('**/*',route=>{
    const src=route.request().url()
    // Taking a stand-in away while a request is on its way can hand that request over twice. It was answered already, so only that is ignored.
    if(src.startsWith(url+'/')) return route.continue().catch(e=>{if(!/already handled/i.test(String(e?.message))) throw e})
    if(src.startsWith(origin+'/')) return route.fulfill({contentType:'text/html',body:`<section><p id="number"></p><button title="End call" onclick="window.hangs++">End call</button>
      <button onclick="document.getElementById('pad').hidden=false">Keypad</button>
      <div id="pad" hidden></div></section><script>
      ${simulateControls ? controls.replace("version: '1.0.2'","version: '1.0.3'") : ''}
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
  page.setDefaultTimeout(15000)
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
  const addon=unzipSync(await (await context.request.get(url+'/omira-call-controls.zip')).body())
  for(const file of ['manifest.json','controls.js']) assert.equal(Buffer.from(addon[file]!).toString(),readFileSync('phone-controls/'+file,'utf8'))
  const signal = 'Dialing with Zoom | OMIRA DATA'
  await page.locator('.dock-pill').filter({hasText:'Zoom Phone'}).click()
  await page.locator('#zoom-embeddable-phone-iframe').waitFor({state:'visible'})
  await page.getByRole('button',{name:'Minimize Zoom Phone'}).click()
  await page.locator('.dock-pill').waitFor({state:'visible'})
  let dialFormat='',eventFormat=''
  const dialed=async(n:number)=>{
    await frame.waitForFunction(n=>(window as any).logs.filter((x:any)=>x.type==='zp-make-call').length===n,n,{polling:80,timeout:12000}).catch(async e=>{console.log(errors, (await page.locator("body").innerText()).slice(-600),await frame.evaluate(()=>(window as any).logs));throw e})
    const cmd=await frame.evaluate(()=> (window as any).logs.filter((x:any)=>x.type==='zp-make-call').at(-1))
    assert.equal(cmd.data.autoDial,true)
    dialFormat=cmd.data.number
    return cmd.data.number.replace(/^\+?1(?=\d{10}$)/,'')
  }
  const event=(kind:string,id:string,number:string,direction='outbound')=>frame.evaluate(m=>parent.postMessage(m,'*'),{
    type:'zp-call-'+kind+'-event',data:{callId:id,direction,callee:{phoneNumber:(eventFormat='+1'+number)},result:kind==='ended'?(['auto2','auto4','own-missed'].includes(id)?'missed':'ended'):undefined}
  })
  const until=async(fn:()=>boolean)=>{
    for(let i=0;i<120;i++){if(fn()) return; await page.waitForTimeout(40)}
    console.error({dialFormat,eventFormat,lines:await page.locator('.zoom-box .zoom-end-hint').allTextContents()})
    throw Error('Timeout '+fn.toString()+' '+(await page.locator('body').innerText()).slice(-550))
  }
  async function practice(auto:boolean) {
    const before=count('SELECT COUNT(*) FROM calls')
    const writes:string[]=[]
    const track=(req:import('playwright-core').Request)=>{
      if(req.method()!=='GET' && /\/api\/(call|dialer|r\/leads|meetings)/.test(req.url())) writes.push(req.url())
    }
    page.on('request',track)
    const launch=page.getByRole('button',{name:'Test mode',exact:true})
    await launch.click()
    const box=page.locator('dialog[open]:not(.rc-layer)').filter({hasText:'Simulation only'})
    const click=(name:string)=>box.getByRole('button',{name,exact:true}).click()
    await click('Simulate call')
    await click('Simulate answer')
    await click('1')
    await box.getByText('Keypad · 1').waitFor()
    await box.getByLabel('Practice notes').fill('discard simulation')
    if (!auto) await click('Hang up')
    await click('Voicemail')
    await box.getByText('Morgan · Demo Dental').waitFor()
    if(auto) {
      await box.getByText(/Ringing/).waitFor()
      await click('Stop auto-dial')
      await click('No answer')
      await box.getByText(/Ready/).waitFor()
    }
    await click('Exit test mode')
    await launch.click()
    await box.getByText('0 of 3 completed').waitFor()
    await click('Simulate call')
    assert.equal(await box.getByLabel('Practice notes').inputValue(),'')
    await click('Exit test mode')
    page.off('request',track)
    assert.deepEqual(writes,[])
    assert.equal(count('SELECT COUNT(*) FROM calls'),before)
    assert.equal(await frame.evaluate(()=>(window as any).logs.filter((x:any)=>x.type==='zp-make-call').length),0)
    console.log('Practice cleared with no call requests or records:',auto?'auto':'manual')
  }
  await practice(false)
  await page.getByRole('textbox',{name:'Phone number'}).fill('(201) 555-0112')
  await page.locator('.manual-dial button[type="submit"]').click()
  const zoomHidden=async()=>assert.equal(await page.locator('.zoom-box').getAttribute('aria-hidden'),'true')
  const firstNumber=await dialed(1)
  assert.equal(await page.title(),signal)
  await zoomHidden()
  assert.equal(firstNumber,'2015550112')
  await event('ended','unrelated',firstNumber,'inbound')
  await event('ended','wrong','2015550100')
  // Zoom stays silent, as it does with no signed-in device. The page says what to do and the panel stays away.
  const silent=page.getByRole('alert').filter({hasText:'Zoom has not started this call'})
  await silent.waitFor({state:'visible',timeout:10000})
  await zoomHidden()
  await event('connected','manual',firstNumber)
  await silent.waitFor({state:'detached'})
  await page.waitForFunction(()=>document.title==='Manual dial | OMIRA DATA')
  const hangs = () => frame.evaluate(()=>(window as any).hangs)
  const keys = () => frame.evaluate(()=>(window as any).keys)
  const sendDigit = (n:string) => page.getByRole('button',{ name:'Send '+n, exact:true }).first().click()
  const btn=(name:string)=>page.getByRole('button',{name,exact:true}).first()
  const dials=()=>frame.evaluate(()=>(window as any).logs.filter((x:any)=>x.type==='zp-make-call').length)
  const testKeys=async()=>{
    // Same-turn burst so all four commands are queued before the first fails.
    const burst=()=>page.evaluate(()=>{for (const n of '425#') document.querySelector<HTMLButtonElement>('button[aria-label="Send '+n+'"]')!.click()})
    await frame.getByText('Keypad',{exact:true}).evaluate(b=>{
      b.onclick=()=>{ setTimeout(()=>document.getElementById('pad')!.hidden=false,700) }
    })
    await burst()
    await frame.locator('#pad').waitFor({state:'visible'})
    await page.waitForTimeout(150)
    assert.ok(['','425#'].includes(await keys()))
    const reset=async()=>{
      if(await panel.isVisible()) await collapse()
      if(await btn('Reset keypad').isVisible()) await btn('Reset keypad').click()
      if(await btn('Keypad').isVisible() && !await btn('Close keypad').isVisible() && !await btn('Send 4').isVisible()) await btn('Keypad').click()
    }
    await reset()
    await frame.evaluate(()=>{
      ;(window as any).keys=''
      document.querySelectorAll<HTMLButtonElement>('#pad button')[1]!.hidden=true
    })
    await burst()
    await panel.waitFor()
    await page.waitForTimeout(150)
    assert.equal(await keys(),'4')
    await reset()
    await frame.evaluate(()=>{
      ;(window as any).keys=''
      document.querySelectorAll<HTMLButtonElement>('#pad button')[1]!.hidden=false
    })
    console.log('Slow keypad sent the whole burst or nothing. Missing second digit stopped the suffix after 4.')
  }
  const failOnce=async(path:string,drop=false)=>{
    const attempts:string[]=[]
    await page.route(url+path,async route=>{
      attempts.push(route.request().postData()!)
      if(attempts.length>1) return route.continue()
      if(drop) { await route.fetch(); return route.abort() }
      await route.fulfill({status:503,json:{error:{code:'test',message:'Simulated save failure'}}})
    })
    return attempts
  }
  // Questions about an earlier call belong on the dialing page, never in the Zoom panel.
  const held=async()=>{
    await page.locator('.zoom-end-hint:visible',{hasText:'Dialing paused'}).first().waitFor()
    await zoomHidden()
  }
  // Reproduce a phone refresh that started before cancellation but arrives
  // after the POST. A stale empty recovery list must not unblock a redial.
  const cancelWithStaleRead=async(path:string)=>{
    const before=await context.request.get(url+'/api/call')
    assert.equal(before.status(),200)
    const saved=page.waitForResponse(r=>r.url()===url+path && r.request().method()==='POST')
    const read=page.waitForResponse(r=>r.url()===url+'/api/call' && r.headers()['x-test-stale']==='yes')
    await page.route(url+'/api/call',async route=>{
      await saved
      await route.fulfill({response:before,headers:{'content-type':'application/json','x-test-stale':'yes'}})
    },{times:1})
    await btn('I did not place this call').click()
    assert.equal((await saved).status(),200)
    await (await read).finished()
    await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
    await held()
    await btn('I confirmed the phone is idle').waitFor()
    console.log('Stale pre-cancel response kept the line blocked:',path.includes('dialer')?'auto':'manual')
  }
  const clickEmbeddedEnd=async()=>{
    // The cross-origin frame moves from off-screen after minimizing. Wait for
    // Chrome to route pointer input to it before making exactly one real click.
    const end=frame.getByTitle('End call')
    await panel.locator('iframe').waitFor()
    // One movement can land while the panel is still settling on a slow machine,
    // and nothing moves the pointer again. Keep moving it, as a hand would.
    const under=frame.locator('button[title="End call"]:hover')
    for(let i=0;;i++){
      await end.hover({position:{x:6+i%4,y:6}})
      if(await under.waitFor({timeout:700}).then(()=>true,()=>false)) break
      assert.ok(i<9,'The pointer never reached the embedded end button')
    }
    await end.click()
    assert.equal(await hangs(),1,'The embedded end button must receive exactly one click')
  }
  const reloadPanel=async()=>{
    await frame.goto(frame.url())
    await frame.waitForFunction(()=>(window as any).logs?.some((x:any)=>x.type==='zp-init-config'))
    await panel.getByText(/red phone below/).waitFor()
    await collapse()
    assert.equal(await page.getByRole('button',{name:'Hang up',exact:true}).count(),0)
  }
  assert.equal(browser.serviceWorkers().some(worker=>worker.url().endsWith('/focus.js')),false)
  console.log('Simulated Zoom. Fixture only:',fixtureOnly)
  const displayed = (number:string) => frame.locator('#number').evaluate((e,s)=>{e.textContent=s},number)
  await displayed('2015550100')
  await sendDigit('1')
  await page.getByText(/Could not use the in-call keypad/).first().waitFor()
  const panel = page.locator('.zoom-box[aria-hidden=false]')
  const collapse = async () => {
    await panel.getByRole('button',{name:'Minimize Zoom Phone'}).click()
    await page.locator('.zoom-box[aria-hidden=true]').waitFor({state:'attached'})
  }
  await collapse()
  assert.equal(await keys(),'')
  await btn('Reset keypad').click()
  await page.getByRole('button',{name:'Hang up',exact:true}).first().click()
  await page.getByText(/Could not confirm the active phone controls/).first().waitFor()
  await collapse()
  assert.equal(await hangs(),0)
  await displayed('(201) 555-0112')
  await testKeys()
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
  if (fixtureOnly) {
    const repeatManual=async()=>{
      frame=await open('/sales/manual')
      await page.getByRole('textbox',{name:'Phone number'}).fill(firstNumber)
      await page.locator('.manual-dial button[type="submit"]').click()
      assert.equal(await dialed(1),firstNumber)
    }
    await repeatManual()
    await event('ringing','repeat',firstNumber)
    await event('connected','repeat',firstNumber)
    await until(()=>!!one("SELECT id FROM calls WHERE provider_id='repeat' AND connected_at IS NOT NULL"))
    // Keep the keypad opening while another line arrives. Once the old panel
    // becomes visible again, no old digit may reach the new line.
    await frame.getByText('Keypad',{exact:true}).evaluate(b=>{
      b.onclick = () => { b.dataset.opening='yes' }
    })
    await sendDigit('7')
    await frame.locator('[data-opening=yes]').waitFor({state:'attached'})
    await event('connected','other-line',firstNumber,'inbound')
    await page.getByRole('button',{name:'End call & keypad',exact:true}).first().waitFor()
    await frame.locator('#pad').evaluate(p=>p.removeAttribute('hidden'))
    await page.waitForTimeout(550)
    assert.equal(await keys(),'')
    assert.equal(await hangs(),0)
    await event('ended','other-line',firstNumber,'inbound')
    await event('ended','repeat',firstNumber)
    await until(()=>!!one("SELECT ended_at FROM calls WHERE provider_id='repeat'")?.ended_at)
    // Same number with a new ID, without reloading Omira.
    await page.getByRole('textbox',{name:'Phone number'}).fill(firstNumber)
    await page.locator('.manual-dial button[type="submit"]').click()
    assert.equal(await dialed(2),firstNumber)
    await event('ended','repeat',firstNumber)
    await event('connected','repeat',firstNumber)
    await event('connected','redial',firstNumber)
    await until(()=>!!one("SELECT id FROM calls WHERE provider_id='redial' AND connected_at IS NOT NULL"))
    await event('ended','repeat',firstNumber)
    await sendDigit('4')
    await frame.waitForFunction(()=>(window as any).keys==='4')
    assert.equal(await hangs(),0)
    await reloadPanel()
    await btnPanel()
    await event('ended','redial',firstNumber)
    await until(()=>!!one("SELECT ended_at FROM calls WHERE provider_id='redial'")?.ended_at)
    console.log('Interrupted keypad, repeated number, late connect/end events and phone-frame reload passed.')
    async function btnPanel() {
      await page.getByRole('button',{name:'End call & keypad',exact:true}).first().click()
      await panel.getByText(/red phone below/).waitFor()
      assert.equal(await hangs(),0)
      await clickEmbeddedEnd()
    }
    simulateControls=false
    await repeatManual()
    await event('connected','manual-panel',firstNumber)
    await until(()=>!!one("SELECT id FROM calls WHERE provider_id='manual-panel' AND connected_at IS NOT NULL"))
    await zoomHidden()
    await btnPanel()
    await event('ended','manual-panel',firstNumber)
    await until(()=>!!one("SELECT ended_at FROM calls WHERE provider_id='manual-panel'")?.ended_at)
    await zoomHidden()
    simulateControls=true
    console.log('Manual dial without extension opens the phone inside Omira and files the matching end.')
    await repeatManual()
    await page.locator('.dock-pill.live').click()
    await cancelWithStaleRead('/api/call/'+one("SELECT id FROM calls WHERE ended_at IS NULL ORDER BY started_at DESC LIMIT 1").id+'/cancel')
    await zoomHidden()
    await page.getByRole('textbox',{name:'Phone number'}).fill(firstNumber)
    await page.locator('.manual-dial button[type="submit"]').click()
    await held()
    assert.equal(await dials(),1)
    await btn('I confirmed the phone is idle').click()
    await page.locator('.zoom-end-hint:visible',{hasText:'Dialing paused'}).first().waitFor({state:'hidden'})
    await page.locator('.manual-dial button[type="submit"]').click()
    await page.getByText(/never closed/).first().waitFor()
    assert.equal(await dials(),1)
    await event('ringing','cancelled',firstNumber)
    await event('connected','cancelled',firstNumber)
    await event('ended','cancelled',firstNumber)
    await until(()=>!!one("SELECT id FROM calls WHERE provider_id='cancelled' AND ended_at IS NOT NULL"))
    await page.locator('.zoom-box[aria-hidden=true]').waitFor({state:'attached'})
    await page.locator('.manual-dial button[type="submit"]').click()
    await dialed(2)
    await event('connected','cancelled',firstNumber)
    await event('ended','cancelled',firstNumber)
    await event('connected','after-cancel',firstNumber)
    await until(()=>!!one("SELECT id FROM calls WHERE provider_id='after-cancel'"))
    await event('connected','inbound-up',firstNumber,'inbound')
    await event('ended','after-cancel',firstNumber)
    await page.getByRole('textbox',{name:'Phone number'}).fill(firstNumber)
    await page.locator('.manual-dial button[type="submit"]').click()
    await held()
    assert.equal(await dials(),2)
    assert.equal(count("SELECT COUNT(*) FROM calls WHERE provider_id='cancelled' AND zoom_recovery='resolved' AND deleted_at IS NULL"),1)
    await event('ended','inbound-up',firstNumber,'inbound')
    await zoomHidden()
    console.log('Manual cancel and redial, late events and inbound line still connected passed.')
    for(const mode of ['missing','failed','lost','refresh','ring-reload','hang-reload']){
      await repeatManual()
      await event('ringing',mode,firstNumber)
      if(mode==='ring-reload') await reloadPanel()
      await event('connected',mode,firstNumber)
      await until(()=>!!one('SELECT id FROM calls WHERE provider_id=?',mode))
      const id=one('SELECT id FROM calls WHERE provider_id=?',mode).id
      const path='/api/call/'+id+'/ended'
      const attempts=['failed','lost','missing'].includes(mode)?await failOnce(path,mode==='lost'):null
      if(mode==='missing') {
        await reloadPanel()
        await event('connected','lost-secondary',firstNumber,'inbound')
        await btn('End call & keypad').first().click()
        await btn('I checked this other line ended').click()
        assert.equal(one('SELECT ended_at FROM calls WHERE id=?',id).ended_at,null)
        await panel.locator('summary').click()
        await btn('I checked Zoom, this line ended').click()
        await collapse()
        await btn('Retry saving call end').click()
        await until(()=>one('SELECT end_source FROM calls WHERE id=?',id).end_source==='person')
        await event('connected',mode,firstNumber)
        await until(()=>one('SELECT zoom_recovery FROM calls WHERE id=?',id).zoom_recovery==='recheck')
        await event('ended',mode,firstNumber)
        await until(()=>one('SELECT end_source FROM calls WHERE id=?',id).end_source==='zoom')
      } else if(mode==='refresh') {
        frame=await open('/sales/manual')
        await page.locator('.dock-pill.live').click()
        await btn('I confirmed the call ended').click()
      } else {
        if(mode==='hang-reload'){
          await btn('Hang up').click()
          await frame.waitForFunction(()=>(window as any).hangs===1)
          await reloadPanel()
        }
        await event('ended',mode,firstNumber)
        if(mode==='failed') await btn('Retry saving call end').click()
      }
      await until(()=>!!one('SELECT ended_at FROM calls WHERE id=?',id).ended_at)
      if(attempts) {
        await until(()=>attempts.length===2)
        assert.equal(attempts[0],attempts[1])
      }
      await page.getByRole('textbox',{name:'Phone number'}).waitFor()
      assert.equal(one('SELECT outcome FROM calls WHERE id=?',id).outcome,null)
      console.log('Manual recovery passed:',mode)
    }
    await repeatManual()
    await page.locator('.dock-pill.live').click()
    await btn('I did not place this call').click()
    await btn('I confirmed the phone is idle').waitFor()
    const pending=one("SELECT id FROM calls WHERE zoom_recovery='check'").id
    const path=url+'/api/call/'+pending+'/evidence'
    let saves=0
    await page.route(path,async route=>{
      saves++
      if(saves<3) await route.fulfill({status:503,json:{error:{code:'test',message:'Synthetic outage'}}})
      else await route.continue()
    })
    await event('ended','replayed-late',firstNumber)
    await until(()=>saves===2)
    frame=await open('/sales/manual')
    await until(()=>!!one("SELECT id FROM calls WHERE id=? AND provider_id='replayed-late' AND zoom_recovery='resolved'",pending))
    assert.equal(saves,3)
    await page.unroute(path)
    console.log('Cancelled late end survived two failed saves and page reload. Compatible controls 1.0.3 passed.')
    const again='2015550155', count1=()=>count('SELECT COUNT(*) FROM calls WHERE number LIKE ?','%'+again.slice(-4))
    await page.getByRole('textbox',{name:'Phone number'}).fill(again)
    await page.locator('.manual-dial button[type="submit"]').click()
    assert.equal(await dialed(1),again)
    await page.locator('.dock-pill.live').click()
    await btn('I did not place this call').click()
    await held()
    await btn('I confirmed the phone is idle').click()
    await page.getByRole('textbox',{name:'Phone number'}).fill(again)
    await page.getByText(/was never closed/).first().waitFor()
    await btn('It never rang').click()
    await until(()=>!!one("SELECT id FROM calls WHERE zoom_recovery='not_placed' AND zoom_cleared_at IS NOT NULL AND number LIKE ?",'%'+again.slice(-4)))
    await page.getByText(/was never closed/).first().waitFor({state:'hidden'})
    await page.locator('.manual-dial button[type="submit"]').click()
    assert.equal(await dialed(2),again)
    await page.waitForTimeout(8600)
    await zoomHidden()
    assert.equal(await page.getByText('Zoom has not started this call.').count(),0)
    assert.equal(count1(),2)
    await btn('End call & keypad').click()
    await panel.getByText('Already ended in Zoom?').click()
    await btn('I checked Zoom, this line ended').click()
    await until(()=>!one('SELECT id FROM calls WHERE ended_at IS NULL'))
    console.log('Earlier call closed on the dial page. Quick redial kept the Zoom panel hidden.')
  }
  frame=await open('/sales/dialer')
  await helper()
  await practice(true)
  await page.getByText('Real Zoom test call',{exact:true}).click()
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
  const samples=Array.from({length:20},(_,i)=>'20155501'+(30+i))
  assert.equal(new Set(samples).size,samples.length)
  for(const number of samples) assert.match(number,/^\d{10}$/)
  console.log('Validated 20 unique ten-digit sample numbers.')
  for (const [i,number] of samples.entries()) {
    insert('leads', { id: uuid(), sheet_id: sheet, business_name: 'Sample lead ' + i, state: 'NJ', phone: number, phone_norm: number, stage: 'New', attempts: 0, row_no: i })
  }
  insert('dial_sessions', { id: uuid(), campaign_id: campaignId, user_id: owner, lead_id: lead, state: 'ready', started_at: now(), state_at: now() })
  frame=await open('/sales/dialer')
  const current=()=>one('SELECT * FROM dial_sessions WHERE user_id=? AND ended_at IS NULL',owner)
  await btn('Call now').click()
  const number=await dialed(1)
  assert.equal(await page.title(),signal)
  await event('ringing','auto1',number)
  await event('connected','auto1',number)
  await page.waitForFunction(()=>document.title==='Dialer | OMIRA DATA')
  await until(()=>current().state==='talking')
  const premature=await context.request.post(url+'/api/dialer/wrap',{headers:{'x-csrf':(await setup.json()).csrf},data:{callId:current().call_id,wrap:{outcome:'Voicemail'}}})
  assert.equal(premature.status(),409)
  assert.equal(current().state,'talking')
  await btn('Keypad').click()
  await testKeys()
  if(!await btn('Close keypad').isVisible()) await btn('Keypad').click()
  await page.keyboard.press('9')
  await sendDigit('0')
  await frame.waitForFunction(()=>(window as any).keys==='90',undefined,{polling:50})
  assert.equal(current().state,'talking')
  await btn('Close keypad').click()
  const notes=page.getByRole('textbox',{name:'Notes',exact:true}).first()
  await notes.fill('Test 425#')
  assert.equal(await keys(),'90')
  const wraps=await failOnce('/api/dialer/wrap')
  await page.getByRole('button',{name:/^Voicemail/}).first().click()
  await frame.waitForFunction(()=>(window as any).hangs===1,undefined,{polling:50})
  assert.equal(await hangs(),1)
  await event('ended','late',number)
  await page.waitForTimeout(400)
  assert.equal(current().state,'talking')
  await zoomHidden()
  await event('ended','auto1',number)
  await page.getByText('Simulated save failure',{exact:true}).first().waitFor()
  assert.equal(current().state,'wrapping')
  assert.equal(await dials(),1)
  assert.equal(await notes.inputValue(),'Test 425#')
  await page.getByRole('button',{name:/^Voicemail/}).first().click()
  await until(()=>one("SELECT outcome FROM calls WHERE provider_id='auto1'")?.outcome==='Voicemail')
  assert.equal(wraps.length,2)
  console.log('Result failure held the next call, retained notes and allowed one retry.')
  const second=await dialed(2)
  assert.equal(await page.title(),signal)
  assert.notEqual(second,number)
  await event('ended','auto1',second)
  await event('connected','auto1',second)
  await event('ringing','auto2',second)
  await event('connected','auto2',second)
  await until(()=>current().state==='talking')
  await event('ended','auto1',second)
  assert.equal(await hangs(),1)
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
  if (fixtureOnly) {
    simulateControls=false
    frame=await open('/sales/dialer')
    await btn('Call now').click()
    const third=await dialed(1)
    await event('ringing','auto3',third)
    await zoomHidden()
    await btn('End call & keypad').click()
    await panel.getByText(/red phone below/).waitFor()
    await collapse()
    await event('connected','auto3',third)
    await until(()=>current().state==='talking')
    await page.getByRole('button',{name:/^Voicemail/}).first().click()
    await panel.getByText(/Omira waits/).waitFor()
    assert.equal(await hangs(),0)
    await clickEmbeddedEnd()
    await event('ended','wrong-line',third)
    assert.equal(current().state,'talking')
    await event('ended','auto3',third)
    const fourth=await dialed(2)
    assert.notEqual(fourth,third)
    await zoomHidden()
    assert.equal(one("SELECT outcome FROM calls WHERE provider_id='auto3'").outcome,'Voicemail')
    await btn('Stop auto-dial').click()
    await event('ended','auto4',fourth)
    assert.equal(await hangs(),1)
    assert.deepEqual(errors,[])
    console.log('Without an extension, embedded hang-up opens on request or outcome, waits for the correct end and advances once.')
    await until(()=>current().state==='ready')
    simulateControls=true
    const startAuto=async()=>{
      frame=await open('/sales/dialer')
      await btn('Call now').click()
      return dialed(1)
    }
    const cancelled=await startAuto()
    await cancelWithStaleRead('/api/dialer/cancel')
    await until(()=>current().state==='ready')
    await zoomHidden()
    await btn('Call now').click()
    await held()
    assert.equal(await dials(),1)
    await btn('I confirmed the phone is idle').click()
    await page.locator('.zoom-end-hint:visible',{hasText:'Dialing paused'}).first().waitFor({state:'hidden'})
    await btn('Call now').click()
    await page.getByText(/never closed/).first().waitFor()
    assert.equal(await dials(),1)
    await event('ringing','stale',cancelled)
    await event('ended','stale',cancelled)
    await until(()=>!!one("SELECT id FROM calls WHERE provider_id='stale' AND ended_at IS NOT NULL"))
    await page.locator('.zoom-box[aria-hidden=true]').waitFor({state:'attached'})
    await btn('Call now').click()
    assert.equal(await dialed(2),cancelled)
    await event('connected','stale',cancelled)
    await event('ended','stale',cancelled)
    await event('ringing','own-missed',cancelled)
    await event('connected','incoming',firstNumber,'inbound')
    await btn('Resume auto-dial').waitFor()
    await event('ended','own-missed',cancelled)
    await until(()=>current().state==='ready')
    await btn('Call now').click()
    await held()
    assert.equal(await dials(),2)
    await event('ended','incoming',firstNumber,'inbound')
    await zoomHidden()
    assert.equal(count("SELECT COUNT(*) FROM calls WHERE provider_id='stale' AND zoom_recovery='resolved' AND deleted_at IS NULL"),1)
    console.log('Campaign cancellation, stale same-number events and second line held past our end passed.')
    for(const mode of ['auto-missing','auto-failed','auto-lost','auto-refresh','auto-panel','auto-ring','auto-hang']) {
      const n=await startAuto()
      await event('ringing',mode,n)
      if(mode==='auto-ring') await reloadPanel()
      await event('connected',mode,n)
      await until(()=>current().state==='talking')
      if(mode==='auto-panel') await reloadPanel()
      const attempts=['auto-missing','auto-failed','auto-lost'].includes(mode)?await failOnce('/api/dialer/ended',mode!=='auto-failed'):null
      if(mode==='auto-missing') {
        await page.getByRole('button',{name:/^Voicemail/}).first().click()
        await frame.waitForFunction(()=>(window as any).hangs===1)
        await reloadPanel()
        await btn('End call & keypad').first().click()
        await panel.locator('summary').click()
        await btn('I checked Zoom, this line ended').click()
        await btn('Resume auto-dial').waitFor()
        await until(()=>current().state==='wrapping')
        assert.equal(one('SELECT end_source FROM calls WHERE provider_id=?',mode).end_source,'person')
        assert.equal(one('SELECT outcome FROM calls WHERE provider_id=?',mode).outcome,null)
        assert.equal(await dials(),0)
      } else if(mode==='auto-refresh') {
        frame=await open('/sales/dialer')
        await btn('I confirmed the call ended').click()
      } else {
        if(mode==='auto-hang'){
          await btn('Hang up').click()
          await frame.waitForFunction(()=>(window as any).hangs===1)
          await reloadPanel()
        }
        await event('ended',mode,n)
        if(mode==='auto-failed') {
          await btn('Retry saving call end').waitFor()
          assert.equal(current().state,'talking')
          assert.equal(await dials(),1)
          await btn('Retry saving call end').click()
        }
      }
      await until(()=>current().state==='wrapping')
      if(attempts) {
        await until(()=>attempts.length===2)
        assert.equal(attempts[0],attempts[1])
        await page.unroute(url+'/api/dialer/ended')
      }
      if(await btn('Stop auto-dial').isVisible()) await btn('Stop auto-dial').click()
      const stamp=one('SELECT ended_at FROM calls WHERE provider_id=?',mode).ended_at
      await page.getByRole('button',{name:/^Voicemail/}).first().click()
      await until(()=>current().state==='ready')
      const record=one('SELECT ended_at,outcome FROM calls WHERE provider_id=?',mode)
      assert.equal(record.ended_at,stamp)
      assert.equal(record.outcome,'Voicemail')
      assert.equal(await dials(),mode==='auto-missing'||mode==='auto-refresh'||mode==='auto-panel'||mode==='auto-ring'||mode==='auto-hang'?0:1)
      if(mode==='auto-missing') {
        const next={...current()}
        const unchanged=async()=>{
          await btn('Resume auto-dial').waitFor()
          assert.equal(current().lead_id,next.lead_id)
          assert.equal(current().call_id,next.call_id)
          assert.equal(current().state,'ready')
          assert.equal(one('SELECT outcome FROM calls WHERE provider_id=?',mode).outcome,'Voicemail')
          assert.equal(await dials(),0)
        }
        await event('connected',mode,n)
        await until(()=>one('SELECT zoom_recovery FROM calls WHERE provider_id=?',mode).zoom_recovery==='recheck')
        await unchanged()
        await event('ended',mode,n)
        await until(()=>one('SELECT end_source FROM calls WHERE provider_id=?',mode).end_source==='zoom')
        await unchanged()
        console.log('Late connected and ended replay left auto-dial paused, outcome and next lead unchanged.')
      }
      console.log('Campaign recovery passed:',mode)
    }
    await context.request.patch(url+'/api/me',{headers:{'x-csrf':(await setup.json()).csrf},data:{prefs:{dialDelay:2}}})
    for (const stop of ['inbound','countdown','inflight']) {
      frame=await open('/sales/dialer')
      const gate=Promise.withResolvers<void>()
      let requests=0
      await page.route(url+'/api/dialer/dial',async route=>{
        requests++
        await gate.promise
        await route.continue()
      })
      await btn('Stop auto-dial').click()
      await btn('Resume auto-dial').click()
      if(stop==='inflight') await until(()=>requests===1)
      else await page.getByText(/Calling in [12]/).first().waitFor()
      if(stop==='inbound') await event('connected','between',firstNumber,'inbound')
      else await btn('Stop auto-dial').click()
      await btn('Resume auto-dial').waitFor()
      gate.resolve()
      await page.waitForTimeout(2300)
      assert.equal(await dials(),0)
      assert.equal(requests,stop==='inflight'?1:0)
      assert.equal(current().state,'ready')
      if(stop==='inbound') await event('ended','between',firstNumber,'inbound')
      await page.unroute(url+'/api/dialer/dial')
      console.log('Campaign held before any dial reached the phone:',stop)
    }
    assert.deepEqual(errors,[])
  }
} finally { await browser.close(); await app.close(); closeDb(); rmSync(dir, { recursive: true, force: true }) }
