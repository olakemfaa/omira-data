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
    await box.getByRole('button', { name: 'Scrape this' }).click(); await p.waitForURL(/data\/finder/); await p.waitForFunction(() => (document.getElementById('ask') as HTMLTextAreaElement)?.value.includes('Jewelry stores in all 50 states')); await p.getByText(/Alabama/).first().waitFor({ state: 'attached' }); await k.shot(p, `research-scrape-${what}`)
    await p.goto(k.url + '/data/research?find=cabinet%20makers'); await p.getByRole('button', { name: 'Count it' }).waitFor(); await k.fits(p, what + ' own words'); await k.shot(p, `research-own-${what}`)
  }
  assert.deepEqual(k.errors, []); k.state.passed = true; console.log('industry research: PASS')
} finally { await k.stop() }
