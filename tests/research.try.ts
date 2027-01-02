// A walk through Industry research on a computer and a phone, with made-up numbers.
import assert from 'node:assert/strict'
import { start } from './kit.ts'
import { KINDS, STATES } from '../server/kinds.ts'
const k = await start('research')
try {
  const owner = k.user('Olive Owner', 'owner'), codes = Object.keys(STATES), at = k.now(); let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const more = ['Jewelry stores', 'Furniture and home stores', 'Bars and nightclubs', 'Coffee shops and cafes', 'Arts, crafts and hobby stores', 'Tattoo shops', 'Golf courses'].map((l) => ['cat:' + l.toLowerCase().replace(/[^a-z]+/g, '_'), l])
  k.tx(() => { for (const [key, label] of [...KINDS.map((x) => [x.key, x.label]), ...more] as [string, string][]) { const size = 40 + rnd() * 900; for (const s of codes) { const n = Math.round(size * (0.3 + rnd() * 2)); k.run('INSERT INTO research (kind,state,label,n,phones,sites,emails,at) VALUES (?,?,?,?,?,?,?,?)', key, s, label, n, Math.round(n * 0.9), Math.round(n * 0.6), Math.round(n * (0.25 + rnd() * 0.3)), at) } } })
  k.run("INSERT INTO research_runs (id,at,total,left_states,failed,finished_at) VALUES ('a',?,51,'[]','[]',?)", at, at)
  const sheets: [string, string, number][] = [['Gym (NJ)', 'NJ', 150], ['Plumber (NJ)', 'NJ', 140], ['Gym (NY)', 'NY', 130]]; let n = 0
  k.tx(() => { for (const [name, state, c] of sheets) { const id = k.uuid(); k.insert('sheets', { id, name, state, ...k.st }); for (let i = 0; i < c; i++) k.insert('leads', { id: 'l' + ++n, business_name: 'Shop ' + n, phone_norm: String(2015550000 + n), state, zip_code: state === 'NJ' ? '07102' : '10001', email: i % 3 ? `a${n}@b.test` : null, dm_name: i % 5 ? null : 'Pat Doe', sheet_id: id, row_no: i, stage: 'New lead', attempts: 0, ...k.st }) } })
  for (const [what, size, look] of [['computer', k.desk, 'dark'], ['phone', k.phone, 'light']] as const) {
    const p = await k.page(owner.id, size, look); await p.goto(k.url + '/data/research'); await p.getByRole('heading', { name: 'Industry research', exact: true }).waitFor(); await p.locator('table.research tbody tr').first().waitFor(); await k.fits(p, what); await k.shot(p, `research-${what}`, true); await p.locator('table.research').scrollIntoViewIfNeeded(); await p.locator('table.research thead').evaluate((e) => e.scrollIntoView({ block: 'start' })); await k.shot(p, `research-table-${what}`)
    const first = async () => (await p.locator('table.research tbody tr .lead-cell b').first().innerText()); const most = await first()
    await p.goto(k.url + '/data/research?sort=emails-up'); await p.locator('table.research tbody tr').first().waitFor(); assert.notEqual(await first(), most)
    await p.goto(k.url + '/data/research?show=ours'); await p.locator('table.research tbody tr').first().waitFor(); assert.equal(await p.locator('table.research tbody tr').count(), 2)
    await p.goto(k.url + '/data/research'); await p.getByRole('textbox', { name: 'Search an industry' }).or(p.getByRole('searchbox', { name: 'Search an industry' })).first().fill('jewelry'); await p.waitForFunction(() => document.querySelectorAll('table.research tbody tr').length === 1); assert.match(await first(), /Jewelry stores/)
    await p.locator('table.research tbody tr .lead-cell button').click(); const box = p.locator('dialog[open]'); await box.getByText('State by state').waitFor(); assert.equal(await box.locator('table.research tbody tr').count(), 51); await k.fits(p, what + ' one industry'); await k.shot(p, `research-one-${what}`)
    // Choosing the states. What would be sent is caught here, so that no real search starts.
    const sent: any[] = []; await p.route('**/api/finder/list', async (r) => { sent.push(r.request().postDataJSON()); await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'x', queued: sent.at(-1).items[0].states.length, into: [], fresh: 1, busy: [] }) }) })
    await box.getByRole('button', { name: 'Choose states and scrape' }).click(); await box.getByRole('button', { name: 'All states' }).waitFor(); assert.equal(await box.locator('.states-all button').count(), 51); assert.ok(await box.getByRole('button', { name: 'Choose a state' }).isDisabled())
    await box.getByRole('button', { name: /^New Jersey/ }).click(); await box.getByRole('button', { name: /^Texas/ }).click(); await box.getByRole('button', { name: 'Scrape 2 states' }).waitFor(); await box.getByRole('button', { name: /^Texas/ }).click(); await box.getByRole('button', { name: 'Scrape New Jersey' }).waitFor(); await k.shot(p, `research-states-${what}`)
    await box.getByRole('button', { name: 'All states' }).click(); await k.fits(p, what + ' choosing states'); await k.shot(p, `research-all-${what}`); await box.getByRole('button', { name: 'Scrape all states' }).click(); await p.waitForURL(/data\/finder$/)
    assert.equal(sent[0].items[0].states.length, 51); assert.deepEqual(sent[0].items[0].kinds, ['own:Jewelry stores']); assert.equal(sent[0].items[0].big, false)
    // An industry we have in two states: only the other 49.
    await p.goto(k.url + '/data/research?scrape=gym'); await box.getByRole('button', { name: /^Not scraped yet/ }).click(); await box.getByRole('button', { name: 'Scrape 49 states' }).click(); await p.waitForURL(/data\/finder$/); assert.ok(!sent[1].items[0].states.includes('NJ') && !sent[1].items[0].states.includes('NY')); assert.deepEqual(sent[1].items[0].kinds, ['gym'])
    await p.goto(k.url + '/data/research?state=FL&scrape=plumber'); await box.getByRole('button', { name: 'Scrape Florida' }).waitFor()
    // The same choice in the lead scraper.
    await p.goto(k.url + '/data/finder'); await p.locator('#ask').fill('Plumbers in Florida'); await p.getByRole('button', { name: 'Remove Florida' }).waitFor(); await p.getByRole('button', { name: 'All states', exact: true }).click(); await p.getByRole('button', { name: 'Start 51 searches' }).waitFor(); await p.getByRole('button', { name: 'Choose states' }).click(); await box.getByRole('button', { name: 'Clear' }).click(); await box.getByRole('button', { name: /^Ohio/ }).click(); await box.getByRole('button', { name: /^Utah/ }).click(); await box.getByRole('button', { name: 'Use 2 states' }).click(); await p.getByRole('button', { name: 'Remove Utah' }).waitFor(); await p.getByRole('button', { name: 'Start 2 searches' }).waitFor(); await k.fits(p, what + ' finder'); await k.shot(p, `research-finder-${what}`)
    await p.goto(k.url + '/data/research?find=cabinet%20makers'); await p.getByRole('button', { name: 'Count it' }).waitFor(); await k.fits(p, what + ' own words'); await k.shot(p, `research-own-${what}`)
  }
  assert.deepEqual(k.errors, []); k.state.passed = true; console.log('industry research: PASS')
} finally { await k.stop() }
