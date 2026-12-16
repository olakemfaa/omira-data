// Copies the saved MIRODATA sheets into OMIRA DATA. Safe to run twice: a sheet that is already here is left alone.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { config } from '../server/config.ts'
import { all, database, insert, now, one, run, tx, uuid } from '../server/db.ts'
import { addRows } from '../server/sheets.ts'

database()
const j = JSON.parse(readFileSync(process.argv[2] ?? join(config.home, 'imports', 'mirodata-sheets.json'), 'utf8')) as { columns: string[]; sheets: any[][]; rows: any[][] }, at = Object.fromEntries(j.columns.map((c, i) => [c, i])) as Record<string, number>
const FLAG: [RegExp, string][] = [[/DUPLICATE/i, 'Possible duplicate'], [/PHONE/i, 'Check the phone number'], [/STATE|LOCATION/i, 'Wrong state'], [/EMAIL/i, 'Check the email'], [/NAME/i, 'Check the name']], flagOf = (r: any[]) => { const f = String(r[at.flags!] || ''); if (f) return FLAG.find(([k]) => k.test(f.split(':')[0]!))?.[1] ?? (f.split(':')[0]!.replace(/_/g, ' ').toLowerCase().replace(/^./, (x) => x.toUpperCase()).slice(0, 60)); return r[at.status!] ? 'Needs a check' : null }
const known = new Set(j.sheets.map((s) => s[0])), left = j.rows.filter((r) => !known.has(r[at.sheet!])).length; let want = 0, got = 0, bad = 0
for (const [id, name, state, industry] of j.sheets) {
  const rows = j.rows.filter((r) => r[at.sheet!] === id), source = `mirodata:${id}`; want += rows.length
  const here = one('SELECT s.id, COUNT(l.id) n FROM sheets s LEFT JOIN leads l ON l.sheet_id=s.id WHERE s.source=? GROUP BY s.id', source); if (here) { got += here.n; console.log(`${name}: already here, ${here.n} rows`); continue }
  const n = tx(() => {
    const s = { id: uuid(), name, state, industry, pinned: 0, source, created_at: now(), updated_at: now() }; insert('sheets', s)
    const list = rows.map((r) => { const o: Record<string, any> = {}; for (const c of ['business_name', 'phone', 'town', 'zip_code', 'email', 'dm_name', 'website', 'instagram', 'facebook', 'linkedin', 'curator_name']) { const v = r[at[c]!]; o[c] = v === 0 || v === null || v === undefined ? '' : String(v) } o.state = r[at.state!] || state; o.flag = flagOf(r); if (!o.business_name.trim() || /^(n\/?a|none|null|-|unknown)$/i.test(o.business_name.trim())) { o.business_name = 'No business name'; o.flag = 'Business name is missing' } return o })
    return addRows(null, s, list, { dupes: 'flag' }).added
  })
  got += n; if (n !== rows.length) { bad++; console.log(`DIFFERENT COUNT in ${name}: ${rows.length} in MIRODATA, ${n} here`) } else console.log(`${name}: ${n}`)
}
run('ANALYZE'); console.log(`Total: ${want} expected, ${got} here. ${bad ? `${bad} sheets differ.` : 'Every sheet matches.'} ${left} rows belong to no listed sheet and were left out.`)
console.log('Flags:', all("SELECT flag, COUNT(*) n FROM leads WHERE flag IS NOT NULL GROUP BY flag ORDER BY n DESC").map((x) => `${x.flag} ${x.n}`).join(', ')); console.log('On the map:', one('SELECT COUNT(*) n FROM leads WHERE lat IS NOT NULL')!.n, ' With a phone:', one("SELECT COUNT(*) n FROM leads WHERE phone_norm<>''")!.n)
process.exit(bad ? 1 : 0)
