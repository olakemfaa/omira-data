// Companies that clean homes and nothing else: one that also cleans offices is never let in. Pure checks, no database, no internet.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bigFor, KINDS, readAsk } from '../server/kinds.ts'
import { merge } from '../server/finder-worker.ts'
import { belongs, commercialName, customersOf, LISTED, nearby, NOT_HOMES, NOT_THEIRS, PROVEN, SAID, settled, SHOWS, TELLING, UNPROVEN, verdict } from '../server/homesonly.ts'

const home = KINDS.find((k) => k.key === 'house_cleaning')!, big = bigFor([home]), more = ' We have served families in the area for many years and every visit is done by the same friendly team with our own supplies.'.repeat(3)
const page = (body: string, head = '') => `<html><head><title>Demo Shine</title>${head}</head><body><p>${body}</p><p>${more}</p></body></html>`, see = (body: string, head = '') => verdict(customersOf(page(body, head)), { named: false, cleans: false, phone: true, own: true })
let n = 0
const row = (name: string, o: any = {}) => { const r = { name, phone: '212555' + String(1000 + n++), town: 'Town ' + n, zip: '', state: 'NY', address: '', website: '', emails: [], social: [], lat: 0, lon: 0, fit: 'type', kind: 0, weak: false, ...o }; return merge(['map', 'fsq'].map((src) => ({ ...r, src })) as any, { kinds: [home] as any, big })[0] }

test('a website with any commercial work keeps the company out', () => {
  for (const x of ['House cleaning. Commercial Cleaning.', 'We offer residential and commercial cleaning.', 'House cleaning and office cleaning in Newark', 'Cleaning for homes and offices', 'Cleaning homes, condos, offices and more', 'We clean your home or business', 'House cleaning, janitorial services', 'We clean any home, and we also clean your office every night', 'Home cleaning and medical office visits. Retail cleaning too.', 'Maid service for homes and small businesses', 'House cleaning for businesses & homes', 'House cleaning. Building maintenance.']) { const v = see(x); assert.equal(v?.level, 'Check', x); assert.ok(v!.why.startsWith(SHOWS), `${x}: ${v!.why}`); assert.ok(settled(v!.why)) }
  // Only in a link, in what search engines read, or in the code of a page that draws its text later.
  assert.ok(see('House cleaning <a href="/commercial-cleaning">More</a>')!.why.startsWith(SHOWS)); assert.ok(see('House cleaning', '<meta name="description" content="House cleaning and office cleaning in Ohio">')!.why.startsWith(SHOWS)); assert.ok(see('House cleaning<script>var s={"name":"Commercial Cleaning"}</script>')!.why.startsWith(SHOWS))
})
test('a company that cleans homes only goes in', () => {
  for (const x of ['House cleaning you can trust.', 'We clean your home from top to bottom, kitchens and bathrooms too.', 'Residential cleaning only. We do not offer commercial cleaning.', 'House cleaning with commercial-grade vacuums. We carry commercial general liability insurance.', 'Maid service for busy families. Call our office. We appreciate your business.', 'We tidy your whole house, bathrooms and your home office.', 'House cleaning by a small family business. Business hours 8 to 5.', 'Home cleaning. No commercial jobs, please.']) { const v = see(x); assert.equal(v?.level, 'Confirmed', `${x}: ${v?.why}`); assert.equal(v!.why, PROVEN) }
})
test('a website that says little, or nothing about homes, proves nothing', () => {
  assert.equal(verdict(customersOf('<html><body>House cleaning</body></html>'), { named: true, cleans: false, phone: true, own: true }), null); assert.equal(verdict(undefined, { named: true, cleans: false, phone: true, own: true }), null); assert.equal(see('We repair bicycles.')?.why, NOT_HOMES)
  // Cleaners of windows, roofs and chimneys work on homes too, but they do not clean inside them.
  for (const [t, x] of [['Demo Window Cleaning', 'We keep the windows of your home sparkling clean. Kitchens too.'], ['Wicked Clean Homes', 'Roof Cleaning. Gutter Cleaning. Soft Washing. Pressure Washing. Deep cleaning for the outside of your home.'], ['Demo Chimney Sweep', 'Chimney cleaning for your home. House cleaning tips.']]) assert.equal(verdict(customersOf(page(x!).replace('Demo Shine', t!)), { named: false, cleans: false, phone: true, own: true })?.why, NOT_HOMES, t)
  const long = page('House cleaning<script>' + 'x'.repeat(1_200_000) + '</script> Commercial Cleaning for boutique offices'); assert.ok(verdict(customersOf(long), { named: true, cleans: false, phone: true, own: true })!.why.startsWith(SHOWS), 'a very long page is read to its end')
})
test('legal pages are not read as proof', () => {
  for (const x of ['/commercial-cleaning', '/our-services Services', '/faq', 'https://a.com/office\n Offices']) assert.ok(TELLING.test(x), x); for (const x of ['/terms-of-service Terms', '/privacy-policy', '/service Terms and Conditions']) assert.ok(!TELLING.test(x), x)
  assert.equal(see('House cleaning you can trust. Commercial Reuse of Services.')?.level, 'Confirmed')
})
test('a page that would not open leaves it unproven', () => {
  const c = customersOf(page('House cleaning you can trust.')), o = { named: true, cleans: true, phone: true, own: true }; assert.equal(verdict(c, o)?.level, 'Confirmed'); assert.equal(verdict({ ...c, missed: 1 }, o)?.level, 'Check'); assert.ok(!settled(verdict({ ...c, missed: 1 }, o)!.why), 'the deeper dive tries again')
})
test('names and directories: nobody goes in before the website is read', () => {
  for (const x of ['Rosa House Cleaning', 'Demo Maids', 'Shine Cleaning Services']) { const r = row(x)!; assert.equal(r.level, 'Check', x); assert.equal(r.why, UNPROVEN, x) }
  for (const x of ['Demo Janitorial', 'Demo Residential & Commercial Cleaning', 'Office Maids', 'Demo Building Maintenance and House Cleaning']) { assert.ok(commercialName(x), x); assert.equal(row(x)!.why, SAID, x) }
  assert.equal(row('Good Housekeeping of Demo Town')!.why, UNPROVEN)
  assert.equal(row('Shine Cleaning Services', { offices: true })!.why, LISTED); for (const x of ['Merry Maids of Newark', 'The Maids in Trenton', 'MaidPro', 'Molly Maid', 'The Cleaning Authority', 'Two Maids']) assert.ok(row(x)!.chain, x); for (const x of ['The Maids Next Door', 'Rosa and the Maids Team']) assert.ok(!row(x)!.chain, x)
  for (const x of ['Country Maid Ice Cream', 'Demo Carpet Cleaning', 'Demo Window Cleaning', 'Maid-Rite Diner', 'Demo BBQ Cleaning', 'Demo Turf Cleaning', 'Good Housekeeping', 'Rainbow Cleaning Systems']) assert.match(row(x)!.why, /different kind of business/, x)
})
test('asking for residential or house cleaning means homes only, and never fills a commercial sheet', () => {
  for (const x of ['residential cleaning companies in Ohio', 'house cleaning companies in Ohio', 'Residential Cleaning Company', 'maid services']) assert.deepEqual(readAsk(x).kinds.map((k) => k.key), ['house_cleaning'], x)
  for (const x of ['commercial cleaning companies', 'Commercial Cleaning Company', 'cleaning companies in Ohio']) assert.deepEqual(readAsk(x).kinds.map((k) => k.key), ['commercial_cleaning'], x)
  for (const k of KINDS) if (k.key !== 'house_cleaning') assert.ok(!k.only, k.key)
})
test('a website counts only when it is the company’s own', () => {
  for (const [n, h, t] of [['Uneeda Cleaning', 'uneedacleaning.com', ''], ["Rosa's Cleaning LLC", 'rosascleaning.services', ''], ['Philly Maid Green', 'example.com', 'Philly Maid Green'], ['Home Clean Home INC', 'hcleanhomeservices.com', 'Home Clean Home INC | house cleaning'], ['CJM Cleaning', 'cjmclean.com', 'CJM Cleaning Services']]) assert.ok(belongs(n!, h!, t!), n)
  for (const [n, h, t] of [["Garman's Cleaning", 'lnpmediagroup.voterfly.com', "Readers' Choice Awards 2026 Winners"], ['Rainbow Cleaning System', 'tjimpact.com', 'Environmental Impact LLC'], ['House Cleaning Services', 'walmart.com', 'Walmart']]) assert.ok(!belongs(n!, h!, t!), n)
  const c = customersOf(page('House cleaning you can trust.')); assert.equal(verdict(c, { named: true, cleans: false, phone: false, own: false })?.why, NOT_THEIRS); assert.equal(verdict(c, { named: true, cleans: false, phone: false, own: true })?.level, 'Confirmed'); assert.equal(verdict(customersOf(page('Wash and fold for your home, kitchens and bedrooms cleaned too.').replace('Demo Shine', 'Demo Laundry Service')), { named: false, cleans: false, phone: true, own: true })?.why, NOT_HOMES)
})
test('a company with the same name in another state is not this one', () => {
  const c = customersOf(page('House cleaning in Naples, FL.')), no = customersOf(page('House cleaning.')); assert.deepEqual(c.states, ['FL']); assert.deepEqual(no.states, []); assert.deepEqual(customersOf(page('Maid service in West Virginia or ME time')).states.includes('OR'), false)
  assert.ok(nearby('2395550100', 'FL', [], c)); assert.ok(nearby('2395550100', 'FL', ['2395550199'], no)); assert.ok(nearby('2395550100', 'FL', [], no)); assert.ok(!nearby('2395550100', 'FL', ['3605550100'], no)); assert.ok(!nearby('3605550100', 'WA', [], c))
})
test('a front page about other work is not a house cleaner', () => {
  const at = (title: string, body: string, name = '') => verdict(customersOf(page(body).replace('Demo Shine', title)), { named: false, cleans: !!name, phone: true, own: true })
  for (const [t, b] of [['Demo Heating & Energy | HVAC Service', 'We keep your home clean and warm, kitchens and bathrooms too.'], ['Demo Home Improvement', 'Bathroom remodeling. We leave your home clean.'], ['Demo Home Care', 'Companions help with light housekeeping.'], ['House Cleaning Tips For Everyone', 'House cleaning made easy.'], ['Demo Maid | Client Acquisition for Cleaning Companies', 'House cleaning leads.'], ['Demo Turf Cleaning', 'We clean the turf at your house. House cleaning too.'], ['Demo Toilet Cleaner', 'Subscribe & Save 10% on all tablets. House cleaning made easy.'], ['Demo Fireplaces', 'House cleaning. House cleaning. House cleaning.'], ['Bring out the beauty in floors', 'House cleaning. House cleaning. House cleaning.'], ['Demo Maid Premier Cleaning Services', 'This website contains adult-oriented content. House cleaning.'], ['Home - Demo Best', 'Housekeeping consulting services. House cleaning.']]) assert.equal(at(t!, b!)?.why, NOT_HOMES, t)
  // A plain title is fine when the name says it cleans, or the pages keep saying it.
  assert.equal(at('Home | My Site', 'House cleaning you can trust.', 'Demo Maids')?.level, 'Confirmed'); assert.equal(at('Home | My Site', 'We do house cleaning once.')?.why, NOT_HOMES); assert.equal(at('Home | My Site', 'House cleaning. Maid service. Residential cleaning.')?.level, 'Confirmed')
  assert.ok(see('House cleaning. Office and Small Business<br class="x">\nCleaning.')!.why.startsWith(SHOWS), 'a phrase over two lines')
})

test('an office in the same breath as a home counts as commercial work, a phone call to the office does not', () => {
  const said = (s: string) => customersOf('<title>Demo Maids</title><p>House cleaning. ' + s + '</p>').offices
  for (const s of ['Ensuring that your home or office is cleaned exactly to your preferences.', 'She cleans my office and the building it is in.']) assert.ok(said(s), s)
  for (const s of ['Your home or office is open for visits.', 'Please call our office after we clean.', 'We clean your home office.']) assert.equal(said(s), '', s)
})
