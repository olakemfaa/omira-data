// The Telegram updates: the ~2-hourly pulse, the end-of-day report, and that they are sent (and not resent) on schedule.
// A tiny local server stands in for Telegram; everything else — the counts, the timing, the sending — is real.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'omira-tg-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', PUBLIC_URL: '', SETUP_CODE: '', LOG_LEVEL: 'error' })
const { build } = await import('../server/main.ts')
const { insert, now, uuid, saveSetting, setting } = await import('../server/db.ts')
const { createUser } = await import('../server/auth.ts')
const { config, seal } = await import('../server/config.ts')
const { today } = await import('../server/time.ts') // The company's day, not the day in London, or this fails after 7 PM Eastern.
const { pulseText, reportText, telegramBeat } = await import('../server/telegram.ts')

const sent: any[] = []
const stub = createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { if (req.url?.endsWith('/sendMessage')) sent.push(JSON.parse(b || '{}')); res.end('{"ok":true,"result":{}}') }) })
await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r))
const app = await build()
config.telegramApi = `http://127.0.0.1:${(stub.address() as any).port}`
saveSetting('telegram', { token: seal('TESTTOKEN'), chat: '98765' })

const st = { created_at: now(), updated_at: now() }
test('end of a working day: the counts, the report, and sending on schedule', async () => {
  // Today's activity.
  const owner = createUser({ name: 'Olive Owner', role: 'owner', hash: 'x', email: 'olive@tg.test' } as any)
  const quinn = createUser({ name: 'Quinn Caller', role: 'setter', hash: 'x', email: 'quinn@tg.test' } as any)
  createUser({ name: 'Nia Newby', role: 'setter', hash: 'x', email: 'nia@tg.test' } as any) // a setter who has not sent a report
  const sheet = uuid(); insert('sheets' as any, { id: sheet, name: 'Test (NJ)', state: 'NJ', created_by: owner, ...st } as any)
  for (let i = 0; i < 10; i++) insert('leads' as any, { id: uuid(), sheet_id: sheet, business_name: `Biz ${i}`, phone_norm: '201555' + (1000 + i), state: 'NJ', stage: 'New lead', ...st } as any)
  for (let i = 0; i < 5; i++) insert('calls' as any, { id: uuid(), user_id: quinn, lead_id: uuid(), title: 'Biz', direction: 'Outbound', started_at: now(), ended_at: now(), outcome: i < 3 ? 'Spoke to decision maker' : 'No answer', human: i < 3 ? 1 : 0, dm_reached: i < 2 ? 1 : 0, got_booking: i === 0 ? 1 : 0, seconds: 30, ...st } as any)
  insert('meetings' as any, { id: uuid(), title: 'Oak', lead_id: uuid(), starts_at: now(), setter_id: quinn, status: 'Scheduled', ...st } as any)
  insert('meetings' as any, { id: uuid(), title: 'Pine', lead_id: uuid(), starts_at: now(), setter_id: quinn, status: 'Held', ...st } as any)
  insert('proposals' as any, { id: uuid(), name: 'Oak', lead_id: uuid(), status: 'Sent', monthly: 400, sent_on: today(), owner_id: owner, ...st } as any)
  insert('clients' as any, { id: uuid(), name: 'Client One', status: 'Active', monthly_fee: 600, ...st } as any)
  insert('client_payments' as any, { id: uuid(), client_id: uuid(), month: today().slice(0, 7), expected: 600, actual: 600, status: 'Paid', paid_on: today(), ...st } as any)

  // The pulse: what has happened today.
  const pulse = pulseText()
  assert.match(pulse, /Calls today: 5 \(3 answered, 2 decision-makers\)/, pulse)
  assert.match(pulse, /Meetings booked today: 2/)
  assert.match(pulse, /New businesses added today: 10/)

  // The report: the fuller summary.
  const rep = reportText()
  assert.match(rep, /end-of-day report/i)
  assert.match(rep, /Calls: 5 — 3 answered, 2 decision-makers, 1 booked/)
  assert.match(rep, /2 booked today; 1 of 2 scheduled/)
  assert.match(rep, /Proposals sent: 1/)
  assert.match(rep, /New businesses added: 10/)
  assert.match(rep, /Payments received: \$600/)
  assert.match(rep, /No report yet from: Nia Newby/)

  // The schedule: with the window open and the report hour reached, one beat sends both — and a second beat sends neither again.
  config.test = false; config.telegramQuietFrom = 0; config.telegramQuietTo = 24; config.telegramReportHour = 0
  saveSetting('tg_update_at', ''); saveSetting('tg_report_on', '')
  telegramBeat()
  await new Promise((r) => setTimeout(r, 400))
  assert.equal(sent.length, 2, 'the pulse and the report were both sent')
  assert.ok(sent.every((m) => m.chat_id === '98765'), 'sent to the configured chat')
  assert.ok(sent.some((m) => /end-of-day report/i.test(m.text)) && sent.some((m) => /Calls today/.test(m.text)), 'one update and one report')

  telegramBeat()
  await new Promise((r) => setTimeout(r, 400))
  assert.equal(sent.length, 2, 'nothing is sent again within the same window or day')

  config.test = true; stub.close()
})

test.after(() => { try { rmSync(dir, { recursive: true, force: true }) } catch { /* temp */ } })
