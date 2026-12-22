// Use with a production build in a throwaway test database. No external requests.
import { chromium } from 'playwright-core'
import { join } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const dir = mkdtempSync(join(tmpdir(),'icl-screens-'))
Object.assign(process.env,{OMIRA_DATA:dir,NODE_ENV:'test',LOG_LEVEL:'error',PUBLIC_URL:'',SETUP_CODE:''})
const { build } = await import('../server/main.ts')
const { closeDb } = await import('../server/db.ts')
const app=await build(), url=await app.listen({host:'127.0.0.1',port:0})
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true})
try {
  const context=await browser.newContext({serviceWorkers:'block', viewport:{width:1360,height:920}})
  await context.route('**/*',r=>r.request().url().startsWith(url+'/')?r.continue():r.abort())
  const setup=await context.request.post(url+'/api/setup',{data:{name:'Demo Owner',email:'owner@example.test',password:'test profile password 12'}})
  assert.equal(setup.status(),200)
  const page=await context.newPage()
  const errors:string[]=[]
  page.setDefaultTimeout(7000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{if(r.status()>=500) errors.push(r.status()+' '+r.url())})
  const pick=page.getByLabel('Switch business profile')
  const snap=async(name:string)=>{
    await page.waitForTimeout(450)
    if(process.env.PROFILE_PREVIEWS) await page.screenshot({path:join(process.env.PROFILE_PREVIEWS,name+'.png')})
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,name)
  }
  await page.goto(url)
  await pick.click()
  await page.getByRole('button',{name:/icL Digital Services/}).click()
  await page.getByRole('heading',{name:'icL Digital Services'}).waitFor()
  await snap('desktop')
  assert.equal(await page.locator('.rail-group > button').allTextContents().then(v=>v.includes('Team')),false)
  await pick.click()
  await page.getByText('Who can use icL, and its pages').click()
  await page.getByText('Visible tabs',{exact:true}).click()
  await page.getByRole('switch',{name:'Team members',exact:true}).check({force:true})
  await page.getByText('Save changes',{exact:true}).click()
  await page.locator('.rail-group > button').filter({hasText:'Team'}).waitFor()
  for(const path of ['/sales/hub','/sales/log','/sales/dialer','/sales/pipeline','/sales/setting','/sales/calendar','/sales/calls','/data','/data/finder','/r/clients','/r/tasks']){
    await page.goto(url+path)
    await pick.waitFor()
    await page.waitForTimeout(220)
    assert.equal(await page.locator('html').getAttribute('data-workspace'),'icl')
    assert.ok(!/Something went wrong|Please try again later/.test(await page.locator('body').innerText()),path)
  }
  await page.setViewportSize({width:390,height:844})
  await page.goto(url)
  await pick.waitFor()
  await snap('mobile')
  await pick.click()
  await snap('picker')
  await page.getByRole('button',{name:'Omira Data',exact:true}).click()
  await page.locator('html[data-workspace=omira]').waitFor({state:'attached'})
  await page.getByRole('heading',{name:'Dashboard',exact:true}).waitFor()
  assert.deepEqual(errors,[])
  console.log('Desktop, visible tabs, 11 routes, mobile, switch back passed.')
} finally { await browser.close();await app.close(); closeDb();rmSync(dir,{recursive:true,force:true}) }
