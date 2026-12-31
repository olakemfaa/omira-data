// Emails and texts after calls and meetings. Temporary folder, made-up businesses, and a pretend mail server on this computer: nothing leaves it.
import { createServer, type Socket } from 'node:net'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, mock, test } from 'node:test'
import assert from 'node:assert/strict'

// A Tuesday morning at 11:00 in New York, so working hours do not depend on when the test runs.
mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-16T15:00:00Z') })
const dir = mkdtempSync(join(tmpdir(), 'omira-desk-'))
Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'fatal', PUBLIC_URL: 'https://demo.example.test' })
const { build } = await import('../server/main.ts'),
  { all, closeDb, count, insert, now, one, run, uuid } = await import('../server/db.ts'),
  { createUser, openSession } = await import('../server/auth.ts'),
  { settle } = await import('../server/jobs.ts'),
  { sendWaiting, calledSay } = await import('../server/outbox.ts')
const app = await build(),
  got: { from: string; to: string; data: string }[] = []
let refuse = false,
  word = 'right-one'
const smtp = createServer((s: Socket) => {
  let mail: any = {},
    body = false,
    buf = ''
  s.on('error', () => undefined)
  s.write('220 pretend ready\r\n')
  s.on('data', (d) => {
    buf += d.toString('utf8')
    for (;;) {
      if (body) {
        const e = buf.indexOf('\r\n.\r\n')
        if (e < 0) return
        mail.data = buf
          .slice(0, e)
          .replace(/=\r\n/g, '')
          .replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
        buf = buf.slice(e + 5)
        body = false
        got.push(mail)
        mail = {}
        s.write('250 kept\r\n')
        continue
      }
      const i = buf.indexOf('\r\n')
      if (i < 0) return
      const l = buf.slice(0, i)
      buf = buf.slice(i + 2)
      if (/^EHLO/i.test(l)) s.write('250-pretend\r\n250 AUTH PLAIN\r\n')
      else if (/^AUTH PLAIN/i.test(l))
        s.write(
          Buffer.from(l.split(' ')[2] ?? '', 'base64')
            .toString()
            .endsWith('\0' + word)
            ? '235 in\r\n'
            : '535 wrong\r\n'
        )
      else if (/^MAIL FROM/i.test(l)) {
        mail.from = l
        s.write('250 ok\r\n')
      } else if (/^RCPT TO/i.test(l)) {
        mail.to = l.match(/<(.*)>/)?.[1]
        s.write(refuse ? '550 no such person\r\n' : '250 ok\r\n')
      } else if (/^DATA/i.test(l)) {
        body = true
        s.write('354 go\r\n')
      } else if (/^QUIT/i.test(l)) {
        s.end('221 bye\r\n')
      } else s.write('250 ok\r\n')
    }
  })
})
await new Promise<void>((yes) => smtp.listen(0, '127.0.0.1', yes))
const port = (smtp.address() as any).port
after(async () => {
  await settle()
  await app.close()
  smtp.close()
  closeDb()
  rmSync(dir, { recursive: true, force: true })
})
type Me = { cookie: string; csrf: string; id: string }
async function req(me: Me | null, method: string, url: string, body?: any) {
  mock.timers.tick(1000)
  const r = await app.inject({
    method: method as any,
    url,
    headers: {
      host: '127.0.0.1:4780',
      ...(me ? { cookie: me.cookie, 'x-csrf': me.csrf } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {})
    },
    payload: body !== undefined ? JSON.stringify(body) : undefined
  })
  let j: any
  try {
    j = r.json()
  } catch {
    j = r.body
  }
  return { s: r.statusCode, j }
}
const ok = (x: { s: number; j: any }) => {
  assert.equal(x.s, 200, JSON.stringify(x.j).slice(0, 400))
  return x.j
}
const user = (name: string, role: string, grants: any = {}): Me => {
  const id = createUser({ name, role, hash: 'unused', email: uuid() + '@example.test' } as any)
  run("UPDATE users SET avatar='made-up', grants=? WHERE id=?", JSON.stringify(grants), id)
  insert('staff', { id: uuid(), user_id: id, name, status: 'Working', kind: 'Omira staff', created_at: now(), updated_at: now() })
  const s: any = openSession(id)
  return { cookie: 'omira_session=' + s.token, csrf: s.csrf, id }
}
const boss = user('Demo Owner', 'owner'),
  sam = user('Demo Caller', 'setter', { dialer: 3, leads: 2, meetings: 1, calls: 1, followups: 1, outbox: 1, hiring_now: 2 }),
  viewer = user('Calendar Reader', 'member', { closing: 2 })
const { price, monthHours } = await import('../shared/desk.ts')
test('VA tiers, flexible schedules and minimum', () => {
  assert.equal(price(79).valid, false)
  assert.equal(price(80).total, 380)
  assert.equal(price(159).total, 755.25)
  assert.equal(price(160).total, 600)
  assert.equal(price(monthHours('Schedule', 4, 5)).total, 411.67)
  assert.equal(price(monthHours('Schedule', 8, 5)).total, 650)
  assert.equal(monthHours('Week', 30, 0), 130)
})
test('calendar privacy, overlap, weekly DST and month end', async () => {
  const url = '/api/company-calendar',
    data = {
      title: 'Team',
      label: null,
      people: null,
      start: '2027-10-31T09:00',
      minutes: 30,
      notes: '',
      pattern: 'Weekly',
      until: '2027-11-07',
      series: false
    }
  assert.equal((await req(viewer, 'POST', url, data)).s, 403)
  const { color: _c, people: _p, ...older } = { ...data, color: '#aa2255' }
  assert.equal((await req(boss, 'POST', url, older)).s, 422, 'who sees it is never guessed')
  assert.equal(ok(await req(boss, 'POST', url, data)).count, 2)
  const interview = { ...data, label: 'interview', people: [boss.id], title: 'Candidate' }
  ok(await req(boss, 'POST', url, interview))
  assert.equal((await req(boss, 'POST', url, { ...interview, start: '2027-10-31T09:15' })).s, 409)
  const manual = (rows: any[]) => rows.filter((x) => !x.allDay)
  const rows = manual(ok(await req(viewer, 'GET', url + '?day=2027-10-25')))
  assert.equal(rows.length, 2)
  assert.equal(rows[0].local.slice(11), '09:00')
  assert.equal(rows[1].local.slice(11), '09:00')
  assert.notEqual(rows[0].starts.slice(11, 13), rows[1].starts.slice(11, 13))
  assert.equal(manual(ok(await req(boss, 'GET', url + '?day=2027-10-25'))).length, 4)
  assert.equal(ok(await req(boss, 'POST', url, { ...data, pattern: 'Monthly', start: '2027-01-31T09:00', until: '2027-03-31' })).count, 3)
  assert.equal(manual(ok(await req(boss, 'GET', url + '?day=2027-02-20')))[0].local, '2027-02-28T09:00')
  ok(await req(boss, 'POST', url + '/delete', { id: rows[0].id, series: true }))
  assert.equal(manual(ok(await req(viewer, 'GET', url + '?day=2027-10-25'))).length, 0)
})
test('sales appointments and callbacks are separate from internal meetings and interviews', async () => {
  const company = '/api/company-calendar'
  const day = '2029-05-07'
  const month = '2029-05'
  const sales = '/api/sales/calendar-calls?month=' + month
  const meeting = uuid()
  const start = day + 'T13:00:00.000Z'
  insert('meetings', {
    id: meeting,
    title: 'Client sale',
    mode: 'Phone',
    setter_id: sam.id,
    status: 'Scheduled',
    starts_at: start,
    next_step: 'Call them back'
  })
  const ids: string[] = []
  for (const [kind, owner, status] of [
    ['Callback', sam.id, 'Open'],
    ['Callback', boss.id, 'Open'],
    ['Email reply', sam.id, 'Open'],
    ['Callback', sam.id, 'Done'],
    ['Next step', sam.id, 'Open'],
    ['Rebook', sam.id, 'Open']
  ] as const) {
    const key = uuid()
    ids.push(key)
    insert('followups', { id: key, reason: 'Contact', kind, owner_id: owner, due_at: start, status, meeting_id: meeting })
  }
  for (const label of ['meeting', 'interview']) {
    ok(
      await req(boss, 'POST', company, {
        title: 'Internal ' + label,
        label,
        people: null,
        start: day + 'T10:30',
        minutes: 30,
        notes: '',
        pattern: 'Once',
        until: '',
        series: false
      })
    )
  }
  const rows = ok(await req(boss, 'GET', company + '?day=' + day))
  assert.deepEqual(
    rows
      .filter((x: any) => !x.allDay)
      .map((x: any) => x.title)
      .sort(),
    ['Internal interview', 'Internal meeting']
  )
  assert.ok(ok(await req(sam, 'GET', '/api/r/meetings')).rows.some((x: any) => x.id === meeting))
  assert.deepEqual(
    ok(await req(sam, 'GET', sales))
      .map((x: any) => x.id)
      .sort(),
    [ids[0], ids[4], ids[5]].sort()
  )
  assert.equal(ok(await req(boss, 'GET', sales)).length, 4)
  assert.equal((await req(viewer, 'GET', sales)).s, 403)
  const justMeetings = user('Meeting access', 'member', { meetings: 2 })
  assert.equal((await req(justMeetings, 'GET', sales)).s, 403)
  assert.equal((await req(boss, 'GET', '/api/sales/calendar-calls?month=bad')).s, 422)
  for (const x of rows.filter((x: any) => !x.allDay)) ok(await req(boss, 'POST', company + '/delete', { id: x.id, series: false }))
  run('DELETE FROM followups WHERE meeting_id=?', meeting)
  run('DELETE FROM meetings WHERE id=?', meeting)
})
test('weekday series skip weekends, preserve Eastern time and never replace a series with zero events', async () => {
  const url = '/api/company-calendar'
  const event = {
    title: 'Weekday check-in',
    label: null,
    people: null,
    start: '2027-03-12T09:15',
    minutes: 15,
    pattern: 'Weekdays',
    until: '2027-03-21',
    notes: '',
    series: false
  }
  const read = async () => (ok(await req(viewer, 'GET', url + '?day=2027-03-12')) as any[]).filter((x) => x.title === event.title)
  assert.equal((await req(viewer, 'POST', url, event)).s, 403)
  assert.equal(ok(await req(boss, 'POST', url, event)).count, 6)
  const rows = await read()
  assert.deepEqual(
    rows.map((x) => x.local),
    [12, 15, 16, 17, 18, 19].map((day) => '2027-03-' + day + 'T09:15')
  )
  assert.equal(rows[0].starts.slice(11, 16), '14:15')
  assert.equal(rows[1].starts.slice(11, 16), '13:15')
  assert.ok(rows.every((x) => x.pattern === 'Weekdays' && x.series === rows[0].series && x.origin === event.start))
  const edit = { ...event, id: rows[2].id, series: true, start: '2027-03-13T10:00' }
  assert.equal((await req(boss, 'POST', url, { ...edit, until: '2027-03-14' })).s, 422)
  assert.deepEqual(
    (await read()).map((x) => x.id),
    rows.map((x) => x.id)
  )
  const changed = ok(await req(boss, 'POST', url, { ...edit, until: '2027-03-16' }))
  assert.equal(changed.firstDay, '2027-03-15')
  assert.deepEqual(
    (await read()).map((x) => x.local),
    ['2027-03-15T10:00', '2027-03-16T10:00']
  )
  ok(await req(boss, 'POST', url + '/delete', { id: (await read())[0].id, series: true }))
  assert.equal((await read()).length, 0)
  assert.equal(ok(await req(boss, 'POST', url, { ...event, pattern: 'Daily', until: '2027-03-14' })).count, 3)
  ok(await req(boss, 'POST', url + '/delete', { id: (await read())[0].id, series: true }))
})
test('open-ended schedules choose the next Eastern time, support exceptions and stay editable years later', async () => {
  const url = '/api/company-calendar'
  const input = {
    title: 'Recurring standup',
    label: null,
    people: null,
    notes: '',
    minutes: 30,
    time: '09:00',
    pattern: 'Weekly',
    weekday: 2,
    series: false
  }
  const read = async (day: string) => (ok(await req(viewer, 'GET', url + '?day=' + day)) as any[]).filter((x) => x.title === input.title)
  const remove = async (id: string, series: boolean) => ok(await req(boss, 'POST', url + '/delete', { id, series }))
  // Today is Tuesday at 11 Eastern. The morning meeting should start next Tuesday.
  assert.deepEqual(ok(await req(boss, 'POST', url, input)), { firstDay: '2027-03-23', count: null })
  const rows = await read('2033-03-01')
  assert.equal(rows.length, 6)
  assert.ok(rows.every((x) => x.local.endsWith('T09:00') && !x.until_day))
  assert.equal((await req(viewer, 'POST', url + '/delete', { id: rows[0].id, series: true })).s, 403)
  assert.equal((await req(boss, 'POST', url + '/delete', { id: rows[0].series + '@2033-03-02', series: true })).s, 404)
  await remove(rows[0].id, false)
  assert.equal((await read('2033-03-01')).length, 5)
  ok(await req(boss, 'POST', url, { ...input, id: rows[1].id, pattern: 'Once', startDate: rows[1].local.slice(0, 10), time: '10:00' }))
  const changed = await read('2033-03-01')
  assert.equal(changed[0].local, rows[1].local.slice(0, 10) + 'T10:00')
  assert.equal(changed[1].id, rows[2].id)
  await remove(changed[0].id, false)
  const resaved = ok(await req(boss, 'POST', url, { ...input, id: changed[1].id, series: true, startDate: '2027-03-23', notes: 'New agenda' }))
  assert.equal(resaved.firstDay, '2027-03-23')
  const afterEdit = await read('2033-03-01')
  assert.deepEqual(
    afterEdit.map((x) => x.local),
    rows.slice(2).map((x) => x.local)
  )
  await remove(afterEdit[0].id, true)
  assert.equal((await read('2033-03-01')).length, 0)
  assert.equal(ok(await req(boss, 'POST', url, { ...input, time: '11:45', pattern: 'Daily', startDate: '' })).firstDay, '2027-03-16')
  await remove((await read('2027-03-16'))[0].id, true)
})
test('weekly, bi-weekly and monthly rules pick the right days and respect end dates', async () => {
  const url = '/api/company-calendar'
  const input = {
    title: 'Planning calendar',
    label: null,
    people: null,
    notes: '',
    minutes: 30,
    time: '08:00',
    weekday: 1,
    series: false,
    startDate: '2027-03-02'
  }
  const read = async (day: string) => (ok(await req(viewer, 'GET', url + '?day=' + day)) as any[]).filter((x) => x.title === input.title)
  for (const [pattern, ordinal, expected] of [
    ['Weekly', 0, ['03-08', '03-15', '03-22', '03-29', '04-05']],
    ['Biweekly', 0, ['03-08', '03-22', '04-05']],
    ['Monthly', 1, ['04-05']],
    ['Monthly', 2, ['03-08', '04-12']],
    ['Monthly', 5, ['03-29']],
    ['Monthly', 6, ['03-29']]
  ] as const) {
    const payload = { ...input, pattern, ordinal, until: pattern === 'Monthly' ? '2027-04-30' : '2027-04-05' }
    const result = ok(await req(boss, 'POST', url, payload))
    const events = await read('2027-03-02')
    assert.equal(result.firstDay, '2027-' + expected[0])
    assert.deepEqual(
      events.map((x) => x.local),
      expected.map((d) => '2027-' + d + 'T08:00')
    )
    if (ordinal === 5) assert.equal(result.count, 1)
    if (ordinal === 6) assert.equal(result.count, 2)
    ok(await req(boss, 'POST', url + '/delete', { id: events[0].id, series: true }))
  }
  const rule = { ...input, pattern: 'Monthly', monthDay: 31, startDate: '2027-02-01', until: '2032-02-29' }
  const result = ok(await req(boss, 'POST', url, rule))
  assert.equal(result.firstDay, '2027-02-28')
  assert.equal((await read('2027-03-01'))[0].local, '2027-03-31T08:00')
  const feb = await read('2032-02-01')
  assert.deepEqual(
    feb.map((x) => x.local),
    ['2032-02-29T08:00']
  )
  assert.equal((await req(boss, 'POST', url, { ...rule, weekday: 7 })).s, 422)
  assert.equal((await req(boss, 'POST', url, { ...rule, ordinal: 5, until: '2027-02-28' })).s, 422)
  ok(await req(boss, 'POST', url + '/delete', { id: feb[0].id, series: true }))
})
test('indefinite interview series reserve future slots and block intersecting one-off and repeating bookings', async () => {
  const { slots } = await import('../server/calendar.ts')
  const url = '/api/company-calendar'
  const input = {
    title: 'Long running interviews',
    label: 'interview',
    people: null,
    notes: '',
    minutes: 30,
    time: '10:00',
    startDate: '2031-03-01',
    pattern: 'Monthly',
    ordinal: 2,
    weekday: 1,
    series: false
  }
  const create = async (patch: object) => req(boss, 'POST', url, { ...input, ...patch })
  const first = ok(await create({})).firstDay
  assert.equal(first, '2031-03-10')
  assert.ok(!slots(first).some((x) => x.label === '10:00 AM'))
  assert.ok(slots(first).some((x) => x.label === '10:30 AM'))
  assert.equal((await create({ pattern: 'Once', startDate: '2036-03-10' })).s, 409)
  assert.equal((await create({ pattern: 'Weekly', time: '10:15' })).s, 409)
  ok(await create({ pattern: 'Daily', time: '10:30' }))
  const entries = (ok(await req(boss, 'GET', url + '?day=' + first)) as any[]).filter((x) => x.title === input.title)
  assert.equal(new Set(entries.map((x) => x.series)).size, 2)
  for (const pattern of ['Daily', 'Monthly'])
    ok(await req(boss, 'POST', url + '/delete', { id: entries.find((x) => x.pattern === pattern).id, series: true }))
  assert.ok(slots(first).some((x) => x.label === '10:00 AM'))
})
test('calendar defaults are read only, selective, live and omit birth years', async () => {
  const url = '/api/company-calendar?day=2026-12-20'
  const active = user('Sample Staff', 'member')
  const read = async (me: Me) => ok(await req(me, 'GET', url)) as any[]
  const marks = await read(active)
  assert.ok(marks.some((x) => x.title.includes('Christmas Day') && x.local === '2026-12-25T00:00'))
  assert.ok(marks.some((x) => x.title.startsWith('Boxing Day (observed)') && x.local.startsWith('2026-12-28')))
  assert.ok(marks.some((x) => x.title.startsWith('New Year') && x.local.startsWith('2027-01-01')))
  assert.ok(marks.every((x) => x.allDay))
  run("UPDATE staff SET birthday='1985-12-24' WHERE user_id=?", active.id)
  const b = (await read(sam)).filter((x) => x.category === 'birthdays')
  assert.equal(b.length, 1)
  assert.equal(b[0].local, '2026-12-24T00:00')
  assert.doesNotMatch(JSON.stringify(b), /1985|user_id|staff_id/)
  const hidden = user('Limited', 'member')
  ok(await req(boss, 'PATCH', '/api/team/' + hidden.id, { grants: { calendar: 0 } }))
  assert.equal((await req(hidden, 'GET', url)).s, 403)
  const only = user('Nobody special', 'member'), cakes = async () => (await read(only)).filter((x) => x.category === 'birthdays')
  assert.equal((await cakes()).length, 1)
  run("UPDATE staff SET status='Former' WHERE user_id=?", active.id)
  assert.deepEqual(await cakes(), [])
  run("UPDATE staff SET status='Working',birthday='2000-01-10' WHERE user_id=?", active.id)
  assert.equal((await cakes())[0].local, '2027-01-10T00:00')
  run('UPDATE staff SET deleted_at=? WHERE user_id=?', now(), active.id)
  assert.deepEqual(await cakes(), [])
  for (const [date, name] of [
    ['2026-03-19', 'Eid al-Fitr'],
    ['2027-10-01', 'Independence Day'],
    ['2027-03-26', 'Good Friday'],
    ['2027-11-25', 'Thanksgiving'],
    ['2027-12-31', 'New Year']
  ]) {
    const events = ok(await req(sam, 'GET', '/api/company-calendar?day=' + date))
    assert.ok(events.some((x: any) => x.title.startsWith(name) && x.local.startsWith(date)))
  }
})
const id = uuid()
test('contact corrections, lead tags, hot results, coach, handoff and 5 minute window', async () => {
  const was = now()
  insert('leads', { id, business_name: 'Demo', phone: '2125550101', created_at: was, updated_at: was })
  const b = { id, phone: '2125550102', dm_name: 'Demo Contact', email: 'demo@example.test', was }
  assert.equal((await req(sam, 'POST', '/api/desk/correct', b)).s, 403)
  insert('dial_sessions', { id: uuid(), user_id: sam.id, lead_id: id, state: 'talking', started_at: was })
  ok(await req(sam, 'POST', '/api/desk/correct', b))
  assert.equal(one('SELECT * FROM leads WHERE id=?', id)?.phone_norm, b.phone)
  ok(await req(sam, 'POST', '/api/desk/mark', { id, tag: 'Urgent', on: true }))
  assert.equal(ok(await req(sam, 'GET', '/api/desk/leads?list=Hot&tags=Urgent'))[0].dm_name, b.dm_name)
  assert.equal(ok(await req(sam, 'GET', '/api/desk/leads?list=All&tags=Hiring')).length, 0)
  ok(await req(sam, 'GET', '/api/desk/coach'))
  ok(await req(sam, 'POST', '/api/desk/transfer', { id, closer: boss.id, note: 'Pricing' }))
  const briefs = '/api/desk/briefs'
  assert.equal(ok(await req(boss, 'GET', briefs))[0].lead.email, b.email)
  assert.equal(ok(await req(sam, 'GET', briefs)).length, 0)
  insert('meetings', {
    id: uuid(),
    title: 'Coming up',
    lead_id: id,
    starts_at: new Date(Date.now() + 360000).toISOString(),
    minutes: 30,
    status: 'Scheduled',
    closer_id: boss.id
  })
  assert.equal(ok(await req(boss, 'GET', briefs)).length, 1)
  mock.timers.tick(61000)
  assert.equal(ok(await req(boss, 'GET', briefs)).length, 2)
})
test('mailbox boundaries, replies, PDF template, proposal and activity via a local mail sink', async () => {
  const acc = {
    host: '127.0.0.1',
    port,
    email: 'hello@demo.test',
    password: 'right-one',
    name: 'Demo',
    address: '1 Demo Street, New York, NY 10001'
  }
  ok(await req(boss, 'PUT', '/api/mail-account', acc))
  assert.equal((await req(sam, 'GET', '/api/letters?team=1')).s, 403)
  assert.equal((await req(sam, 'GET', '/api/letters?team=0')).s, 409)
  const { PDFDocument } = await import('pdf-lib'),
    pdf = await PDFDocument.create()
  pdf.addPage()
  const file = { name: 'demo.pdf', data: Buffer.from(await pdf.save()).toString('base64') }
  const msg = { subject: 'Demo proposal', text: 'As requested', to: 'demo@example.test' }
  ok(await req(boss, 'POST', '/api/letters', { ...msg, team: true, pdf: file, reply: '<123@example.test>' }))
  assert.match(got.at(-1)!.data, /application\/pdf/)
  assert.match(got.at(-1)!.data, /In-Reply-To: <123@example.test>/i)
  const tpl = ok(await req(boss, 'POST', '/api/pitches/template', file))
  const b = { ...msg, lead: id, template: tpl.id, business: 'Demo', contact: 'Pat', hours: 160, scope: 'Call back clients' }
  const doc = ok(await req(boss, 'POST', '/api/pitches', { ...b, preview: true }))
  assert.equal((await PDFDocument.load(Buffer.from(doc.pdf, 'base64'))).getPageCount(), 2)
  const x = ok(await req(boss, 'POST', '/api/pitches', b))
  assert.equal(one('SELECT * FROM proposals WHERE id=?', x.id)?.status, 'Sent')
  const url = '/api/quote/' + one('SELECT id FROM sales_files WHERE proposal=?', x.id)?.id
  ok(await req(null, 'GET', url))
  ok(await req(null, 'GET', url + '/download'))
  ok(await req(null, 'POST', url + '/request', {}))
  const row = ok(await req(boss, 'GET', '/api/pitches')).history[0]
  assert.ok(row.opened && row.downloaded && row.requested)
  assert.equal((await req(viewer, 'POST', '/api/desk/closing', { id: x.id, note: 'x', due: '' })).s, 403)
  ok(await req(boss, 'POST', '/api/desk/closing', { id: x.id, note: 'Follow up', due: '' }))
  assert.equal(ok(await req(viewer, 'GET', '/api/desk/closing')).deals[0].note, 'Follow up')
  assert.equal((await req(sam, 'GET', '/api/desk/closing')).s, 403)
})

test('positive payments, source attribution, retention, permissions and job ad mode', async () => {
  const client = uuid(),
    month = now().slice(0, 7)
  insert('clients', {
    id: client,
    lead_id: id,
    name: 'Demo',
    status: 'Active',
    start_date: '2027-03-01',
    service: 'Virtual assistant',
    created_at: now()
  })
  const url = '/api/desk/closing'
  assert.equal(ok(await req(boss, 'GET', url)).active[0].paid, null)
  insert('client_payments', { id: uuid(), month, client_id: client, actual: 600, status: 'Paid', created_at: now() })
  assert.equal(ok(await req(viewer, 'GET', url)).active[0].first_paid, month)
  const report = ok(await req(boss, 'GET', '/api/desk/sources'))
  assert.equal(report[0].collected, 600)
  assert.equal(report[0].clients, 1)
  const lead = one('SELECT * FROM leads WHERE id=?', id)
  assert.equal(lead?.email, 'demo@example.test')
  ok(await req(boss, 'POST', '/api/letters/booking', { url: 'https://demo.example.test/book' }))
  const suggested = ok(await req(sam, 'GET', '/api/letters/info/' + id))
  assert.ok(suggested.body.includes('$380') && suggested.body.includes('$600') && suggested.body.includes('https://demo.example.test/book'))
  const check = { id: client, step: 'Day 3', rating: 2, note: 'Needs help' }
  assert.equal((await req(viewer, 'POST', '/api/desk/check', check)).s, 403)
  ok(await req(boss, 'POST', '/api/desk/check', check))
  const current = ok(await req(boss, 'GET', url)).active[0]
  assert.equal(current.risk, true)
  assert.equal(current.step, 'Day 7')
  insert('job_ads', {
    id: uuid(),
    lead_id: id,
    title: 'Receptionist',
    way: 'Remote',
    state: 'New',
    posted_on: month + '-01',
    found_at: now()
  })
  assert.equal(ok(await req(sam, 'GET', '/api/desk/leads?list=Hiring'))[0].job, 'Receptionist')
  assert.ok(all('PRAGMA table_info(campaigns)').some((x) => x.name === 'hiring_only'))
})
test('mail list and plain text reply use the selected provider without exposing credentials', async () => {
  const { ImapFlow } = await import('imapflow')
  const { seal } = await import('../server/config.ts'),
    { readInbox } = await import('../server/letters.ts')
  const demo = {
    host: 'smtp.gmail.com',
    port: 465,
    user: 'me@example.test',
    name: 'Example',
    from: 'me@example.test',
    address: '',
    at: now(),
    pass: seal('local-test')
  }
  const proto = ImapFlow.prototype as any
  const calls = ['connect', 'mailboxOpen', 'fetch', 'fetchOne', 'close']
  const old = calls.map((k) => proto[k])
  try {
    proto.connect = async () => {}
    proto.mailboxOpen = async () => ({ exists: 1 })
    proto.fetch = async function* () {
      yield { uid: 31, envelope: { from: [{ name: 'Demo' }], subject: 'Hello' }, flags: new Set() }
    }
    proto.fetchOne = async () => ({
      uid: 31,
      source: Buffer.from(
        'From: From <from@example.test>\r\nReply-To: reply@example.test\r\nMessage-ID: <test@example.test>\r\nSubject: Hello\r\n\r\nTesting'
      )
    })
    proto.close = () => {}
    const list: any = await readInbox(demo)
    assert.equal(list.rows[0].subject, 'Hello')
    assert.ok(list.rows[0].unread)
    const letter: any = await readInbox(demo, '31')
    assert.equal(letter.to, 'reply@example.test')
    assert.equal(letter.ref, '<test@example.test>')
    assert.equal(letter.text.trim(), 'Testing')
    const { PDFDocument } = await import('pdf-lib')
    const pdf = await PDFDocument.create()
    pdf.addPage().drawText('Sample')
    const data = Buffer.from(await pdf.save())
    proto.fetchOne = async () => ({
      uid: 31,
      source: Buffer.from(
        [
          'From: from@example.test',
          'MIME-Version: 1.0',
          'Content-Type: multipart/mixed; boundary="demo"',
          '',
          '--demo',
          'Content-Type: text/plain',
          '',
          'Hello',
          '--demo',
          'Content-Type: application/pdf',
          'Content-Disposition: attachment; filename="sample.pdf"',
          'Content-Transfer-Encoding: base64',
          '',
          data.toString('base64'),
          '--demo--',
          ''
        ].join('\r\n')
      )
    })
    const mail: any = await readInbox(demo, '31')
    assert.equal(mail.pdfs[0].name, 'sample.pdf')
    assert.equal(mail.pdfs[0].content, undefined)
    await assert.rejects(readInbox(demo, '31', 0, 'bad'))
    const attachment: any = await readInbox(demo, '31', 0, mail.pdfs[0].key)
    assert.deepEqual(attachment.content, data)
    const { previewPage } = await import('../server/letters.ts')
    const view = await previewPage(attachment.content, 1)
    assert.equal(view.pages, 1)
    assert.ok(view.image.startsWith('iVBOR'))
    // A valid PNG can still be blank on headless hosts. The attachment contains
    // only Helvetica text, so require actual dark glyph pixels on the page.
    assert.ok(import.meta.resolve('pdfjs-dist/package.json'))
    const { createCanvas, loadImage } = await import('@napi-rs/canvas')
    const page = await loadImage(Buffer.from(view.image, 'base64'))
    const ctx = createCanvas(page.width, page.height).getContext('2d')
    ctx.drawImage(page, 0, 0)
    const pixels = ctx.getImageData(0, 0, page.width, page.height).data
    let dark = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i]! < 120 && pixels[i + 1]! < 120 && pixels[i + 2]! < 120 && pixels[i + 3]! > 128) dark++
    }
    assert.ok(dark > 100, 'The rendered PDF must include visible text')
    await assert.rejects(previewPage(data, 2))
    assert.equal((await req(viewer, 'GET', '/api/letters/attachment/31/' + mail.pdfs[0].key + '?team=1')).s, 403)
  } finally {
    calls.forEach((k, i) => {
      proto[k] = old[i]
    })
  }
})

test('fillable proposal uses the original page and removes editable fields', async () => {
  const { PDFDocument } = await import('pdf-lib'),
    { personalized } = await import('../server/letters.ts')
  const doc = await PDFDocument.create(),
    p = doc.addPage()
  for (const [i, key] of ['business', 'total'].entries())
    doc
      .getForm()
      .createTextField('omira_' + key)
      .addToPage(p, { x: 20, y: 100 + i * 200, height: 160, width: 520 })
  const bytes = await personalized(
    {
      to: 'demo@example.test',
      business: 'Sample Office',
      scope: 'Scheduling',
      contact: 'Demo',
      subject: 'Plan',
      text: 'Preview',
      hours: 80
    },
    Buffer.from(await doc.save()).toString('base64')
  )
  const result = await PDFDocument.load(bytes)
  assert.equal(result.getPageCount(), 1)
  assert.equal(result.getForm().getFields().length, 0)
  assert.equal(result.getPage(0).node.Annots()?.size() || 0, 0)
  const { extractText } = await import('unpdf')
  const text = (await extractText(new Uint8Array(bytes))).text.join(' ')
  assert.match(text, /Sample Office/)
  assert.match(text, /\$380\.00/)
})
