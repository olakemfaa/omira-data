// Local-only browser verification with isolated sessions and synthetic records.
import { chromium } from 'playwright-core'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const dir = mkdtempSync(join(tmpdir(), 'omira-style-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts')
const { closeDb, saveSetting, insert, run, uuid, now, update } = await import('../server/db.ts')
const { createUser, openSession } = await import('../server/auth.ts')
const { settle } = await import('./ready.ts')
const app = await build()
const url = await app.listen({host:'127.0.0.1', port:0})
const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true})
try {
  const errors: string[] = []
  const assistant = createUser({ role:'member', email:uuid()+'@example.test', name:'Demo assistant', hash:'unused' })
  saveSetting('executive_admin_id',assistant)
  for (const role of ['owner','assistant','hr','member'] as const) {
    const id = role === 'assistant' ? assistant : createUser({ role, email:uuid()+'@example.test', name:'Demo '+role, hash:'unused' })
    if (role === 'member') update('users',id,{ grants:{ staff:2 } })
    insert('staff',{ id:uuid(),user_id:id,name:'Demo '+role, status:'Working', created_at:now(),updated_at:now(), country:'Nigeria', pay_ngn:431820, address:'Private '+role, birthday:'1990-05-04' })
    run("UPDATE staff SET gender='Female', work_days='[\"Mon\",\"Tue\",\"Wed\",\"Thu\",\"Fri\"]', work_start='08:00', work_end='16:00', work_zone='America/New_York', emergency_name='Kin Person', emergency_phone='2015550199', emergency_relation='Parent', city='Enugu', state='Enugu', lat=6.45, lon=7.5, pinned=1, telegram='@demo', phone='2015550188'")
    settle()
    const session = openSession(id)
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
    await page.clock.setFixedTime(new Date('2026-12-22T12:00:00Z'))
    const capture = async (name:string) => {
      if (process.env.THEME_PREVIEWS) await page.screenshot({path:join(process.env.THEME_PREVIEWS,name+'.png')})
    }
    const button = (name:string) => page.getByRole('button',{name,exact:true})
    const tab = (name:string) => page.getByRole('group',{name:'Personalization'}).getByRole('button',{name,exact:true}).click()
    const field = (name:string) => page.getByLabel(name,{exact:true})
    const select = (name:string,value:string) => field(name).selectOption(value)
    const save = async () => {
      await page.locator('dialog').getByRole('button',{name:'Save changes',exact:true}).click()
      await page.locator('.personal-editor').waitFor({state:'hidden'})
    }
    try {
      if (role === 'owner') {
        await page.goto(url+'/team/permissions')
        await button('Enable executive appearance for both').click()
        await page.getByText('Executive appearance enabled for both accounts.').waitFor()
      }
      await page.goto(url+'/me')
      await button('Personalize').click()
      await page.locator('.personal-editor').waitFor()
      const executive = role==='assistant'||role==='owner'
      assert.equal(await field('Executive appearance').count(),executive?1:0)
      assert.equal(await field('Preferred name').inputValue(),'')
      if (executive) {
        assert.ok(await field('Executive appearance').isChecked())
        assert.equal(await button('Champagne gold').getAttribute('aria-pressed'),'true')
        await button(role === 'owner' ? 'Emerald' : 'Lavender').click()
        await field('Preferred name').fill(role === 'owner' ? 'Ayo' : 'Toni')
        await select('Avatar border','Metallic')
        await select('Profile cover','Waves')
        await tab('Home')
        if(role==='owner') await select('Dashboard artwork','Lagos bridge')
        await select('Ambient effect','Stars')
        await field('Adjust lighting to my time of day').check()
        await field('Personal motto').fill('Build a team people want to stay on.')
        await select('Daily quote','My own')
        await field('My quote').fill('One good conversation at a time.')
        await tab('Moments')
        await select('Animation style','Smooth')
        await page.locator('.personal-editor [role=switch]').first().check()
        await field('Celebrate tasks, bookings and client milestones').check()
        await field('Celebrate my birthday').check()
        await field('Birthday override (MM-DD)').fill('12-22')
        await field('Celebrate my work anniversary').check()
        await field('Start date override').fill('2023-12-22')
        await tab('Sounds')
        for (const k of ['Messages','Appointments','Completed tasks']) await select(k,'Chime')
        await button('Listen').first().click()
        await page.locator('html[data-tone=played]').waitFor()
        if (role === 'owner') {
          const task = await context.request.post(url+'/api/r/tasks',{headers:{'x-csrf':session.csrf},data:{title:'Sample task',assignee_id:id}})
          assert.equal(task.status(),200)
        }
        await save()
        await page.locator('.personal-cover').waitFor()
        await page.locator('.personal-moment').waitFor()
        await page.goto(url+'/')
        await page.locator('.personal-hero[data-gold] .tenure').waitFor()
        assert.equal(await page.locator('.personal-hero').evaluate(el => getComputedStyle(el).getPropertyValue('--personal').trim()),role==='owner'?'#66dfaf':'#c7abff')
        assert.match(await page.locator('.personal-hero').innerText(),/3 years/)
        assert.match(await page.locator('.personal-hero h1').innerText(),/Happy birthday/)
        assert.equal(await page.locator('.personal-art').first().getAttribute('data-scene'),role==='owner'?'Lagos bridge':'Arc')
        await page.waitForTimeout(650)
        await capture('personal-'+role)
        if (role === 'owner') {
          await button('Mark "Sample task" as done').click()
          await page.locator('.personal-moment').filter({hasText:'Task completed'}).waitFor()
          await page.locator('html[data-tone=played]').waitFor()
          await page.goto(url+'/me')
          await button('Personalize').click()
          await page.setViewportSize({width:390,height:844})
          await tab('Home')
          for (const scene of ['Woven','Architecture','Mountains','Waves','Lagos bridge']) {
            await select('Dashboard artwork',scene)
            await page.locator('.personal-editor [data-scene="'+scene+'"]').waitFor()
          }
          for (const effect of ['Rain','Reflections','Particles','Stars']) await select('Ambient effect',effect)
          await capture('personal-mobile')
          await button('Reset').click()
          await save()
          await page.goto(url+'/')
          await page.getByText('Today at a glance',{exact:true}).waitFor()
        }
      } else {
        await button('Emerald').click()
        await select('Avatar border','Glow')
        await tab('Home')
        await select('Dashboard artwork','Woven')
        await tab('Moments')
        await select('Animation style','Minimal')
        await save()
        await page.goto(url+'/')
        await page.locator('html[data-motion="Minimal"] .personal-hero [data-scene="Woven"]').waitFor()
      }
      if (role==='hr'||role==='assistant') {
        const rid = uuid()
        insert('account_requests',{id:rid,email:rid+'@example.test',name:'Test Join',password_hash:'unused',status:'pending',created_at:now()})
        await page.goto(url+'/')
        await page.getByText('Requests & invites (1)',{exact:true}).first().click()
        await button('Accept team member').waitFor()
        await button('Invite team member').click()
        await button('Make the link').click()
        await button('Copy link').waitFor()
        await page.keyboard.press('Escape')
        await button('Accept team member').click()
        await page.getByText('No pending requests').waitFor()
      }
      if (role==='member') {
        await page.goto(url+'/r/staff')
        await page.locator('.person-card').first().waitFor()
        await page.locator('.person-card').filter({hasText:'Demo owner'}).click()
        assert.doesNotMatch(await page.locator('dialog').innerText(),/Private owner|Monthly salary|Home address/)
        await page.keyboard.press('Escape')
        await page.locator('.person-card').filter({hasText:'Demo member'}).click()
        await page.locator('dialog').getByText('Private member',{exact:false}).waitFor()
      }
      console.log(role, 'passed')
    } catch(e) { await capture('personal-error'); throw e }
    await context.close()
  }
  assert.deepEqual(errors,[])
} finally { await browser.close(); await app.close(); closeDb(); rmSync(dir,{recursive:true,force:true}) }
