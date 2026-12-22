// Local-only browser verification with isolated sessions and synthetic records.
import { chromium } from 'playwright-core'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const dir = mkdtempSync(join(tmpdir(), 'omira-style-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts')
const { closeDb, saveSetting, insert, uuid, now, update } = await import('../server/db.ts')
const { createUser, openSession } = await import('../server/auth.ts')
const { settle } = await import('./ready.ts')
const app = await build()
const url = await app.listen({host:'127.0.0.1', port:0})
const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true})
try {
  const errors: string[] = []
  const owner=createUser({role:'owner',name:'Demo Owner',email:uuid()+'@example.test',hash:'unused'})
  const staff=createUser({role:'member',name:'Demo Staff',email:uuid()+'@example.test',hash:'unused'})
  insert('staff',{id:uuid(),user_id:staff,name:'Demo staff',tier:'Agent',status:'Working',pay_usd:25,created_at:now(),updated_at:now()})
  const sheet=uuid()
  insert('sheets',{id:sheet,name:'Example',created_at:now()})
  insert('leads',{id:uuid(),business_name:'Sample business',created_at:now(),lead_at:now(),sheet_id:sheet})
  settle()
  const session=openSession(owner)
  saveSetting('fx_manual',1500)
    const context = await browser.newContext({serviceWorkers:'block',viewport:{width:1440,height:940},reducedMotion:'no-preference'})
    await context.route('**/*',r => r.request().url().startsWith(url+'/') ? r.continue() : r.abort())
    await context.addCookies([{name:'omira_session',value:session.token,url}])
    const page = await context.newPage()
    await page.addInitScript(() => {
      const start = OscillatorNode.prototype.start
      OscillatorNode.prototype.start = function(when?: number) {
        document.documentElement.dataset.tone = 'played'
        start.call(this,when)
      }
    })
    page.on('pageerror',e => errors.push(e.message))
    page.setDefaultTimeout(5000)

  const button=(name:string)=>page.getByRole('button',{name,exact:true}).first()
  const visit=async(path:string,label:string)=>{
    await page.goto(url+path)
    try{await page.getByText(label,{exact:true}).first().waitFor()}
    catch(e){console.log(errors,(await page.locator('body').innerText()).slice(-560));throw e}
    console.log('Opened',path)
  }
  await visit('/r/staff_payments','Record salaries')
  await button('Record salaries').click()
  await page.getByText('Amount in naira').waitFor()
  await button('Cancel').click()
  await visit('/team/join','Onboarding progress')
  await page.getByText('Onboarding progress').click()
  await page.getByText('First clock-in',{exact:true}).waitFor()
  await visit('/team/permissions','Demo Staff')
  await button('Permissions for Demo Staff').click()
  await page.locator('.perms').waitFor()
  await button('Cancel').click()
  await visit('/admin/settings','Service health')
  await visit('/r/leads','Saved views')
  await button('Saved views').click()
  await page.getByLabel('View name').fill('Test filter')
  await button('Save current view').click()
  await page.reload()
  await page.getByText('★ Test filter').waitFor()
  await page.setViewportSize({width:390,height:844})
  await page.locator('.mobile-record summary').first().click()
  assert.equal(await page.locator('.mobile-record details').first().getAttribute('open'),'')
  await visit('/r/staff_payments','Pay and bank details')
  await visit('/team/reports','Your report for today')
  const input=page.getByLabel(/What did you finish today/).first()
  await input.fill('Synthetic draft only')
  await page.reload()
  await page.getByText('Draft restored').first().waitFor()
  assert.equal(await input.inputValue(),'Synthetic draft only')
  assert.deepEqual(errors,[])
  console.log('Mobile, permissions, named views, payroll and draft recovery passed.')
} finally { await browser.close();await app.close();closeDb();rmSync(dir,{recursive:true,force:true}) }
