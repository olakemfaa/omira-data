// Checks the lead scraper's contact finding with made-up websites, a made-up mail server and made-up businesses.
// No real website, mail server or prospect list is touched.
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'omira-scraper-')); Object.assign(process.env, { OMIRA_DATA: dir, NODE_ENV: 'test', LOG_LEVEL: 'error', LLAMA_SERVER: '', WHISPER_SERVER: '' })
const trust = await import('../server/trust.ts'), { checkDomain, meaning } = await import('../server/mailbox.ts'), worker = await import('../server/finder-worker.ts'), kinds = await import('../server/kinds.ts')

// ---------- how sure ----------
test('a name only matches whole parts of an address', () => {
  assert.equal(trust.namesPerson('joanne@shop.com', 'Ann Lee'), false)
  assert.equal(trust.namesPerson('ann@shop.com', 'Ann Lee'), true)
  assert.equal(trust.namesPerson('alee@shop.com', 'Ann Lee'), true)
  assert.equal(trust.namesPerson('ann.lee@shop.com', 'Ann Lee'), true)
})
test('guesses and registered agents stay under 70, whatever was learned', () => {
  const guess = trust.emailScore({ email: 'ann@shop.com', from: trust.GUESSED, website: 'shop.com', check: 'ok', person: 'Ann Lee', learned: { [trust.GUESSED]: 100 } })!
  assert.ok(guess < 70, `guess scored ${guess}`)
  assert.ok(trust.emailScore({ email: 'ann@shop.com', from: trust.GUESSED, website: 'shop.com', check: 'bad' })! <= 5)
  const agent = trust.personScore({ person: 'Pat Doe', from: 'Florida business registry', title: 'Registered agent', learned: { 'Florida business registry': 100 } })!
  assert.ok(agent <= 60, `agent scored ${agent}`)
  assert.ok(trust.personScore({ person: 'Pat Doe', from: 'Florida business registry', title: 'Possible match (filed in Miami): Owner' })! <= 50)
  // a guess made from a name does not back up that name
  const plain = trust.personScore({ person: 'Ann Lee', from: 'Their website', title: 'Owner' })!
  assert.equal(trust.personScore({ person: 'Ann Lee', from: 'Their website', title: 'Owner', email: 'ann@shop.com', emailFrom: trust.GUESSED }), plain)
  assert.ok(trust.personScore({ person: 'Ann Lee', from: 'Their website', title: 'Owner', email: 'ann@shop.com', emailFrom: 'Their website' })! > plain)
  assert.ok(trust.emailScore({ email: 'info@shop.com', from: 'Their website', website: 'https://www.shop.com' })! >= 70)
})

// ---------- the same business, and official lists ----------
test('the same business is known by its phone, website, name or address, and different ones are not mixed up', async () => {
  const { keysOf, Known } = await import('../server/samebusiness.ts'), a = { business_name: 'Golden Oaks Adult Day Care, Inc.', phone_norm: '2155550101', website: 'https://www.goldenoaks.test/about', town: 'Mt. Airy', zip_code: '19119', address: '12 Elm Street, Suite 4' }, k = new Known<string>(); k.add(a, 'first')
  const same = (x: any) => k.find({ business_name: 'Other Name', ...x }) === 'first'
  assert.ok(same({ phone: '(215) 555-0101', town: 'Elsewhere' }), 'phone'); assert.ok(same({ phone_others: '(215) 555-0101 (Their website)' }), 'another phone'); assert.ok(same({ website: 'goldenoaks.test', town: 'Mount Airy' }), 'website in the same town'); assert.ok(same({ business_name: 'Golden Oaks Adult Day Care LLC', town: 'Mount Airy Township' }), 'name and town'); assert.ok(same({ business_name: 'GOLDEN OAKS ADULT DAY CARE', zip_code: '19119' }), 'name and ZIP'); assert.ok(same({ business_name: 'Golden Oaks', zip_code: '19119', address: '12 Elm St' }), 'address and start of the name')
  assert.ok(!same({ phone: '215-555-0102', town: 'Mount Airy', zip_code: '19119', address: '12 Elm Street' }), 'a neighbor in the same building'); assert.ok(!same({ business_name: 'Golden Oaks Adult Day Care', town: 'Reading', zip_code: '19601', address: '9 Main St' }), 'another branch'); assert.deepEqual(keysOf({ business_name: '', phone: '555' }), [])
})
test('a licensed business is confirmed whatever its name, and a side line on the health list is looked at first', () => {
  const kind = kinds.KINDS.find((k) => k.key === 'adult_daycare')!, base = { town: 'Reading', zip: '19601', state: 'PA', fit: 'official' as const, kind: 0 }
  const rows = worker.merge([{ ...base, src: 'state', name: 'Maple Center', phone: '6105550101', licensed: true, person: 'Ann Lee', title: 'Director' }, { ...base, src: 'npi', name: 'Birch Home Care LLC', phone: '6105550102', weak: true }, { ...base, src: 'npi', name: 'Cedar Adult Day Services', phone: '6105550103', weak: true }, { ...base, src: 'npi', name: 'MAPLE CENTER INC', phone: '6105550101' }], { kinds: [kind] as any, big: 'zzz' }), by = (n: RegExp) => rows.find((r) => n.test(r.business_name))!
  assert.equal(rows.length, 3); assert.deepEqual([by(/Maple/).level, by(/Maple/).why, by(/Maple/).person], ['Confirmed', 'On the official license list', 'Ann Lee']); assert.equal(by(/Birch/).level, 'Check'); assert.equal(by(/Cedar/).level, 'Confirmed'); assert.ok(worker.OFFICIAL.PA!.some((o) => o.kind === kind.label), 'the list is tied to the type of business')
  for (const l of Object.values(worker.OFFICIAL)) for (const o of l) assert.ok(kinds.KINDS.some((k) => k.label === o.kind), o.name)
})

// ---------- the mailbox check, against a stand-in mail server ----------
let mode: 'reject' | 'accept' | 'temp' = 'reject'
const smtp = createServer((s) => {
  s.write('220 fake.test ready\r\n'); let buf = ''
  s.on('data', (d) => { buf += d; let i: number; while ((i = buf.indexOf('\r\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 2)
    if (/^EHLO/i.test(line)) s.write('250-fake.test\r\n250 SIZE 1000\r\n')
    else if (/^MAIL FROM/i.test(line)) s.write('250 OK\r\n')
    else if (/^RCPT TO/i.test(line)) { const local = /<([^@]+)@/.exec(line)![1]!
      if (local === 'jane') s.write('250 OK\r\n'); else if (local === 'gone') s.write('550 5.1.1 User unknown\r\n'); else if (local === 'policy') s.write('550 Access denied by policy\r\n'); else if (local === 'plain') s.write('550 Requested action not taken\r\n')
      else s.write(mode === 'accept' ? '250 OK\r\n' : mode === 'temp' ? '451 4.3.0 Try again later\r\n' : '550 5.1.1 No such user here\r\n') }
    else if (/^QUIT/i.test(line)) { s.write('221 bye\r\n'); s.end() } } })
  s.on('error', () => null)
})
await new Promise<void>((ok) => smtp.listen(0, '127.0.0.1', ok)); const port = (smtp.address() as any).port, ask = (l: string[]) => checkDomain('shop.test', l, { helo: 'omiradata.com', from: 'check@omiradata.com', ms: 8000, port, hosts: ['127.0.0.1'] })
test('the mail server answers mean what they say, and no more', async () => {
  mode = 'reject'; let r = await ask(['jane@shop.test', 'gone@shop.test', 'policy@shop.test', 'plain@shop.test'])
  assert.deepEqual(r.res, { 'jane@shop.test': 'ok', 'gone@shop.test': 'bad', 'policy@shop.test': 'unknown', 'plain@shop.test': 'unknown' }); assert.equal(r.any, false)
  mode = 'accept'; r = await ask(['jane@shop.test']); assert.equal(r.res['jane@shop.test'], 'any'); assert.equal(r.any, true)
  // a made-up address that gets "try again later" proves nothing, so a yes stays unknown
  mode = 'temp'; r = await ask(['jane@shop.test']); assert.equal(r.res['jane@shop.test'], 'unknown'); assert.equal(r.any, null)
  assert.equal(meaning(undefined), 'unknown'); assert.equal(meaning([550, '550 blocked by spamhaus']), 'unknown')
})

// ---------- reading websites ----------
const site = async (home: string, pages: Record<string, string>) => {
  const calls: string[] = [], was = globalThis.fetch
  globalThis.fetch = (async (url: any) => { const path = new URL(String(url)).pathname; calls.push(path); const html = path === '/' ? home : pages[path]; return { ok: html !== undefined, status: html === undefined ? 404 : 200, url: String(url), headers: new Headers({ 'content-type': path.endsWith('.xml') ? 'application/xml' : 'text/html' }), body: [Buffer.from(html ?? '')] } }) as any
  try { return { ...(await worker.checkSite('https://pineprint.com/', /print/i)), calls } } finally { globalThis.fetch = was }
}
test('contacts only on other pages are found, within a small number of visits', async () => {
  const o = await site('<h1>Pine Print</h1><a href="/contact">Contact us</a> <a href="/about">About</a> <a href="/our-team">Our Team</a>', { '/contact': '<p>Write to jane@pineprint.com</p>', '/about': '<p>Since 1990</p>', '/our-team': '<p>Jane Smith, Owner</p><p>Raj Patel, General Manager</p>' })
  assert.deepEqual(o.emails, ['jane@pineprint.com']); assert.equal(o.person, 'Jane Smith'); assert.deepEqual(o.people?.map((x) => x.person), ['Jane Smith', 'Raj Patel'])
  assert.ok(o.calls.length <= 6, `made ${o.calls.length} visits: ${o.calls.join(' ')}`)
})
test('a link named Team counts, whatever its address', async () => {
  const o = await site('<a href="/people">Team</a>', { '/people': 'Jane Smith, Owner' }); assert.equal(o.person, 'Jane Smith'); assert.ok(o.calls.includes('/people'))
  const p = await site('<a href="/team">Team</a>', { '/team': 'Jane Smith, Owner' }); assert.equal(p.person, 'Jane Smith')
})
test('site maps sent as XML, and site map indexes, are read', async () => {
  const o = await site('<h1>Company</h1>', { '/sitemap.xml': '<urlset><url><loc>https://pineprint.com/leadership</loc></url></urlset>', '/leadership': 'Jane Smith, Owner' }); assert.equal(o.person, 'Jane Smith')
  const p = await site('<h1>Company</h1>', { '/sitemap.xml': '<sitemapindex><sitemap><loc>https://pineprint.com/page-sitemap.xml</loc></sitemap></sitemapindex>', '/page-sitemap.xml': '<urlset><url><loc>https://pineprint.com/contact-us</loc></url></urlset>', '/contact-us': 'mail: sales@pineprint.com' }); assert.deepEqual(p.emails, ['sales@pineprint.com'])
  const q = await site('<h1>Company</h1>', { '/sitemap.xml': '<urlset><url><loc>broken' }); assert.equal(q.ok, true) // a broken map is not an error
})
test('a home page with an email and an owner still leads to the contact page', async () => {
  const o = await site('John Smith, Owner <a href="mailto:info@pineprint.com">Email</a> <a href="/contact">Contact</a>', { '/contact': 'john@pineprint.com' })
  assert.deepEqual(o.emails.sort(), ['info@pineprint.com', 'john@pineprint.com']); assert.equal(o.person, 'John Smith')
})
test('real addresses survive, placeholders do not', () => {
  assert.equal(worker.mailOk('john@pineprint.com'), 'john@pineprint.com'); assert.equal(worker.mailOk('owner@studio.photography'), 'owner@studio.photography')
  for (const e of ['johndoe@gmail.com', 'you@example.com', 'name@domain.com', 'noreply@shop.com']) assert.equal(worker.mailOk(e), '', e)
})

// ---------- one business, one location ----------
test('two branches of one brand in two states stay two businesses', () => {
  const k = [kinds.kindOf('gym')!], raw = [{ name: 'Peak Fitness', town: 'New York', state: 'NY', phone: '2125671234', address: '123 City Ave' }, { name: 'Peak Fitness', town: 'Newark', state: 'NJ', phone: '9735672255', address: '77 Broad St' }].map((r) => ({ ...r, website: 'https://peakfitness.com', src: 'map', kind: 0, fit: 'type' as const }))
  assert.equal(worker.merge(raw as any, { kinds: k, big: kinds.bigFor(k) }).length, 2)
})
test('every email and phone of a business is kept, not just the first', () => {
  const k = [kinds.kindOf('gym')!], raw = [{ name: 'Iron Den Gym', town: 'Trenton', state: 'NJ', phone: '6095551234', emails: ['front@ironden.com'], src: 'map' }, { name: 'Iron Den Gym', town: 'Trenton', state: 'NJ', phone: '6095551234', emails: ['owner@ironden.com'], src: 'fsq' }, { name: 'Iron Den Gym', town: 'Trenton', state: 'NJ', phone: '6095559999', emails: [], src: 'fsq', person: 'Mia Ross', title: 'Owner' }].map((r) => ({ ...r, website: 'https://ironden.com', kind: 0, fit: 'type' as const }))
  const [row] = worker.merge(raw as any, { kinds: k, big: kinds.bigFor(k) }), c = row!.cands!
  assert.deepEqual(c.filter((x) => x.t === 'email').map((x) => x.v).sort(), ['front@ironden.com', 'owner@ironden.com'])
  assert.deepEqual([...new Set(c.filter((x) => x.t === 'phone').map((x) => x.v))].sort(), ['6095551234', '6095559999'])
  assert.ok(c.some((x) => x.t === 'person' && x.v === 'Mia Ross'))
})

// ---------- reading what was asked ----------
test('regions and long state lists keep every state', () => {
  assert.equal(kinds.readAsk('commercial cleaning in all 50 states').states.length, 50)
  // Ola's rule: the Northeast means every East Coast state, and D.C. only when it is named
  assert.deepEqual(kinds.readAsk('all gyms in the northeastern states').states.sort(), ['CT', 'DE', 'FL', 'GA', 'MA', 'MD', 'ME', 'NC', 'NH', 'NJ', 'NY', 'PA', 'RI', 'SC', 'VA', 'VT'])
  assert.deepEqual(kinds.readAsk('commercial cleaning companies in FL, GA, CT, WA, NC, NJ, NY, MA, PA, MD, VA, OH').states, ['FL', 'GA', 'CT', 'WA', 'NC', 'NJ', 'NY', 'MA', 'PA', 'MD', 'VA', 'OH'])
  const nyc = kinds.readAsk('Gyms in New York City and New Jersey'); assert.equal(nyc.townState, 'NY'); assert.deepEqual(nyc.states.sort(), ['NJ', 'NY'])
  assert.deepEqual(kinds.readAsk('gyms in the west side of Chicago, IL').states, ['IL'])
  assert.deepEqual(kinds.readAsk('cleaning companies in Washington DC').states, ['DC'])
})

test('words run together, adult day cares and misspelled types are understood', () => {
  const said = (t: string) => { const w = kinds.readAsk(t); return [w.kinds.map((k) => k.key).join('+'), w.states.join('+')] }
  for (const t of ['nevada adultdaycare', 'nevada adult day care', 'Adult daycares in Nevada', 'adult day health centers in NV', 'senior daycare nevada', 'adult care centers in Nevada', 'daycares for adults in Nevada']) assert.deepEqual(said(t), ['adult_daycare', 'NV'], t)
  assert.deepEqual(said('daycares in Nevada'), ['daycare', 'NV']); assert.deepEqual(said('child care centers in Ohio'), ['daycare', 'OH'])
  assert.deepEqual(said('daycares and adult daycares in Texas'), ['daycare+adult_daycare', 'TX'])
  assert.deepEqual(said('medspas in texas'), ['medspa', 'TX']); assert.deepEqual(said('printshops in ohio'), ['print_shop', 'OH']); assert.deepEqual(said('carwash in florida'), ['car_wash', 'FL']); assert.deepEqual(said('lawfirms in Utah'), ['law_firm', 'UT'])
  assert.equal(said('piano tuners in Ohio')[0], 'own')
  const like = (t: string) => kinds.alike(t).map((k) => k.key)
  assert.ok(like('hotls').includes('hotel')); assert.ok(like('resturants').includes('restaurant')); assert.ok(like('adult daycre').includes('adult_daycare')); assert.deepEqual(like('piano tuner'), [])
  // A search saved with somebody's own words uses the ready-made type when it is run again.
  assert.equal(kinds.typeOf('own:Adultdaycare')!.key, 'adult_daycare'); assert.equal(kinds.typeOf('own:Piano tuner')!.own, true); assert.equal(kinds.typeOf('hotel')!.key, 'hotel')
})
test('adult day care names are told apart from child care, stores and home care', () => {
  const K = kinds.kindOf('adult_daycare')!, word = (s: string) => new RegExp(`(?<![a-z0-9])(?:${s})(?![a-z0-9])`, 'i'), yes = (n: string) => word(K.name).test(n) && !word(K.not!).test(n)
  for (const n of ['Arcadia Garden Twain Adult Daycare', 'Aloha Adult Day Healthcare Center', 'Sunny Senior Day Care', 'A Next Generation ADHC LLC', 'Golden Medical Day Care', 'Evergreen Adult Day Services', 'Happy Days Adult Medical Day Care Center']) assert.equal(yes(n), true, n)
  for (const n of ['Little Stars Daycare', 'Pediatric Medical Day Care', 'Adult Store', 'Smith Adult Family Home', 'Doggie Day Care', 'Comfort Home Care']) assert.equal(yes(n), false, n)
})

// ---------- moving into a sheet ----------
test('a business already in the sheet gets the new details, and nothing is lost', async () => {
  const { build } = await import('../server/main.ts'), db = await import('../server/db.ts'), { addRows } = await import('../server/sheets.ts'), { others } = await import('../server/finder.ts')
  const app = await build(); try {
    const sheet = { id: db.uuid(), name: 'Gym (NJ) test', state: 'NJ', industry: 'Gyms' }; db.insert('sheets', { ...sheet, created_at: db.now(), updated_at: db.now() })
    const first = addRows(null, sheet, [{ business_name: 'Iron Den Gym', phone: '6095551234', town: 'Trenton', email: 'front@ironden.com', email_from: 'Overture Maps directory' }])
    assert.equal(first.added, 1)
    const again = addRows(null, sheet, [{ business_name: 'Iron Den Gym', phone: '6095551234', town: 'Trenton', email: 'owner@ironden.com', email_from: 'Their website', email_score: 90, dm_name: 'Mia', dm_from: 'Their website', email_others: 'mia.ross@ironden.com (Guessed from the DM\'s name, 60% sure)' }, { business_name: '' }])
    assert.equal(again.added, 0); assert.equal(again.duplicates, 1); assert.equal(again.merged, 1); assert.equal(again.ids[0], first.ids[0]); assert.equal(again.ids[1], null)
    const l = db.one('SELECT * FROM leads WHERE id=?', first.ids[0])!
    assert.equal(l.email, 'front@ironden.com'); assert.equal(l.dm_name, 'Mia'); assert.match(l.email_others, /owner@ironden\.com/); assert.match(l.email_others, /mia\.ross@ironden\.com/)
    // the same copy a second time changes nothing
    assert.equal(addRows(null, sheet, [{ business_name: 'Iron Den Gym', phone: '6095551234', town: 'Trenton', email: 'owner@ironden.com', email_from: 'Their website' }]).merged, 0)
    // more than ten contacts, two phones and an unsure email all reach the Other fields
    const cands = [...Array.from({ length: 11 }, (_, i) => ({ t: 'email', v: `p${i}@ironden.com`, from: 'Their website', score: 40 + i })), { t: 'phone', v: '6095551234', from: 'Overture Maps directory' }, { t: 'phone', v: '6095559999', from: 'Foursquare directory' }, { t: 'person', v: 'Mia Ross', from: 'Their website', title: 'Owner', score: 80 }]
    const o = others({ cands: JSON.stringify(cands) }, { email: 'p0@ironden.com', person: 'Mia Ross', phone: '6095551234' })
    assert.equal(o.email_others.split('; ').length, 10); assert.equal(o.phone_others, '(609) 555-9999 (Foursquare directory)'); assert.equal(o.dm_others, '')
    // A late mailbox answer never writes over an email somebody changed, or over Bounced
    const mc = await import('../server/mailcheck.ts'), [x, y] = addRows(null, sheet, [{ business_name: 'Stale Test Gym', phone: '6095550001', town: 'Camden', email: 'old@stale.test' }, { business_name: 'Bounce Test Gym', phone: '6095550002', town: 'Camden', email: 'gone@bounce.test' }]).ids as string[]
    db.run("UPDATE leads SET email='new@stale.test' WHERE id=?", x); db.run("UPDATE leads SET email_status='Bounced' WHERE id=?", y)
    mc.save({ domain: 'stale.test', found: [], leads: [{ id: x!, email: 'old@stale.test', was: 'old@stale.test' }], guesses: [] }, { 'old@stale.test': 'ok' })
    mc.save({ domain: 'bounce.test', found: [], leads: [{ id: y!, email: 'gone@bounce.test', was: 'gone@bounce.test' }], guesses: [] }, { 'gone@bounce.test': 'ok' })
    assert.equal(db.one('SELECT email_status FROM leads WHERE id=?', x)!.email_status ?? null, null); assert.equal(db.one('SELECT email_status FROM leads WHERE id=?', y)!.email_status, 'Bounced')
    // Guesses are kept as other emails even when nobody may ask the mail server; the email column is untouched
    const g = addRows(null, sheet, [{ business_name: 'Guess Test Gym', phone: '6095550003', town: 'Camden', website: 'https://guessgym.test', dm_name: 'Mia', notes: 'Contact: Mia Ross.' }]).ids[0]!
    assert.ok(mc.makeGuesses() >= 1); const gl = db.one('SELECT email, email_others, guess FROM leads WHERE id=?', g)!
    assert.equal(gl.email ?? null, null); assert.equal(gl.guess, 'done'); assert.match(gl.email_others, /mia\.ross@guessgym\.test \(Guessed from the DM's name, not checked\)/)
    // A set-but-unscorable field drains instead of being rewritten on every pass (which pinned the event loop).
    const stuck = addRows(null, sheet, [{ business_name: 'No At Gym', phone: '6095550004', town: 'Camden' }]).ids[0]!
    db.run("UPDATE leads SET email='see our website', email_score=NULL, dm_name=NULL, dm_score=NULL WHERE id=?", stuck) // email has no "@": unscorable
    mc.scoreLeads(); assert.equal(db.one('SELECT email_score FROM leads WHERE id=?', stuck)!.email_score, 0) // floored to 0, so the row no longer matches the to-score query
    mc.scoreLeads(); assert.equal(db.one('SELECT email_score FROM leads WHERE id=?', stuck)!.email_score, 0) // and stays drained on the next pass
    db.run("UPDATE leads SET dm_name='   ', dm_score=NULL WHERE id=?", stuck) // a name that is only spaces is unscorable too
    mc.scoreLeads(); assert.equal(db.one('SELECT dm_score FROM leads WHERE id=?', stuck)!.dm_score, 0)
    // A corrected email is sent to Mailstream again; an old send with no recorded email is left alone (no mass re-send).
    const { unsent } = await import('../server/mailstream.ts')
    const ms = { id: db.uuid(), name: 'Mail Test (NJ)', state: 'NJ', industry: 'Gyms' }; db.insert('sheets', { ...ms, created_at: db.now(), updated_at: db.now() })
    const mids = addRows(null, ms,[{ business_name: 'A Gym', phone: '6095550101', town: 'Newark', email: 'a@agym.test' }, { business_name: 'B Gym', phone: '6095550102', town: 'Newark', email: 'b@bgym.test' }, { business_name: 'C Gym', phone: '6095550103', town: 'Newark', email: 'c@cgym.test' }]).ids as string[]
    const [a, b, c] = mids
    assert.equal(unsent(ms.id).length, 3) // none sent yet → all three waiting
    db.run('INSERT INTO mail_sent (lead_id, import_id, email) VALUES (?,?,?)', a, 'imp1', 'a@agym.test') // A sent at its current email
    db.run('INSERT INTO mail_sent (lead_id, import_id, email) VALUES (?,?,?)', b, 'imp1', 'old-b@bgym.test') // B sent at an email since corrected
    db.run('INSERT INTO mail_sent (lead_id, import_id, email) VALUES (?,?,?)', c, 'imp1', null) // C sent before emails were recorded
    const todo = new Set(unsent(ms.id).map((r: any) => r.id))
    assert.ok(!todo.has(a), 'A: same email, not re-sent')
    assert.ok(todo.has(b), 'B: corrected email, re-sent')
    assert.ok(!todo.has(c), 'C: legacy row with no recorded email, left alone')
    // Once B is re-recorded at its current email, it drains and is not sent in an endless loop.
    db.run('UPDATE mail_sent SET email=? WHERE lead_id=?', 'b@bgym.test', b)
    assert.ok(!new Set(unsent(ms.id).map((r: any) => r.id)).has(b), 'B drains after being re-recorded')
  } finally { await app.close() }
})

after(async () => { smtp.close(); const { closeDb } = await import('../server/db.ts'); closeDb(); rmSync(dir, { recursive: true, force: true }) })
