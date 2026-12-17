// Copies the saved Nigerian payments from MIRODATA, with their receipts, into the payment archive. Safe to run twice: a payment that is already here is left alone, and only a receipt that is missing is added.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { config } from '../server/config.ts'
import { all, database, insert, now, one, run, tx, uuid } from '../server/db.ts'
import { pathOf, store } from '../server/files.ts'

database()
const dir = process.argv[2] ?? join(config.home, 'imports', 'mirodata-payments'), read = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8')), pay = read('payments.json') as any[], files = read('manifest.json') as Record<string, { file: string; size: number; sha: string }>
const tidy = (v: any) => String(v ?? '').replace(/\s+/g, ' ').trim(), cap = (v: string) => v.charAt(0).toUpperCase() + v.slice(1), LABEL: Record<string, string> = { contractor_fee: 'Contractor fee', data_allowance: 'Data allowance' }, GROUP: Record<string, string> = { team_member: 'Team member', former_team_member: 'Former team member', project_work: 'Project work', misc: 'Miscellaneous' }
// A former member's name is sometimes only on another of their payments.
const former = new Map(pay.filter((p) => p.formerTeamMemberId && tidy(p.formerTeamMemberName)).map((p) => [String(p.formerTeamMemberId), tidy(p.formerTeamMemberName)]))
const nameOf = (p: any) => tidy(p.teamMemberName) || tidy(p.formerTeamMemberName) || tidy(p.outsiderName) || former.get(String(p.formerTeamMemberId)) || (p.formerTeamMemberId ? 'Former team member (name not saved)' : 'Name not saved')
let added = 0, pics = 0; const odd: string[] = []
tx(() => { for (const p of pay) {
  let row = one('SELECT id, file_id FROM old_payments WHERE old_id=?', p.id)
  if (!row) { const kind = String(p.recipientType); if (!GROUP[kind]) odd.push(`${p.id}: group ${kind}`); row = { id: uuid(), file_id: null }; insert('old_payments', { id: row.id, old_id: p.id, paid_on: String(p.date).slice(0, 10), person: nameOf(p), group_name: GROUP[kind] ?? cap(kind.replace(/_/g, ' ')), category: LABEL[p.category] ?? cap(String(p.category).replace(/_/g, ' ')), amount_ngn: Number(p.amount), reason: tidy(p.reason), notes: String(p.notes ?? '').trim(), logged_by: tidy(p.loggedByName), logged_at: p.createdAt, added_at: now() }); added++ }
  const f = files[p.id]; if (f && !row.file_id) { const data = readFileSync(join(dir, 'receipts', f.file)); if (createHash('sha256').update(data).digest('hex') !== f.sha) { odd.push(`${p.id}: the receipt file was changed`); continue } const r = store({ name: `Receipt ${p.id}.${f.file.split('.').pop()}`, data }, { resource: 'old_payments', recordId: row.id }); run('UPDATE old_payments SET file_id=? WHERE id=?', r.id, row.id); pics++ }
} })
// Compare every payment and every receipt with what was saved from MIRODATA.
const here = new Map(all('SELECT p.*, f.sha, f.size FROM old_payments p LEFT JOIN files f ON f.id=p.file_id').map((r) => [r.old_id, r])); let wrong = 0
for (const p of pay) { const r = here.get(p.id), f = files[p.id], bad = !r || r.amount_ngn !== Number(p.amount) || r.paid_on !== String(p.date).slice(0, 10) || (!!f !== !!r.file_id) || (f && (r.sha !== f.sha || !existsSync(pathOf(r.sha)) || createHash('sha256').update(readFileSync(pathOf(r.sha))).digest('hex') !== f.sha)) || (p.hasReceipt && !f); if (bad) { wrong++; console.log(`DIFFERENT: payment ${p.id}`) } }
const want = pay.reduce((n, p) => n + Number(p.amount), 0), got = one('SELECT COUNT(*) n, SUM(amount_ngn) t, SUM(file_id IS NOT NULL) f FROM old_payments')!
console.log(`Added ${added} payments and ${pics} receipts. In MIRODATA: ${pay.length} payments, ${want} naira, ${pay.filter((p) => p.hasReceipt).length} receipts. Here: ${got.n} payments, ${got.t} naira, ${got.f} receipts. ${wrong ? `${wrong} differ.` : 'Every payment and receipt matches.'}`)
if (odd.length) console.log('Look at:', odd.join('; ')); console.log(all('SELECT group_name k, COUNT(*) n, SUM(amount_ngn) t FROM old_payments GROUP BY 1').map((x) => `${x.k} ${x.n} (${x.t})`).join(', ')); console.log(all('SELECT category k, COUNT(*) n, SUM(amount_ngn) t FROM old_payments GROUP BY 1 ORDER BY 3 DESC').map((x) => `${x.k} ${x.n} (${x.t})`).join(', ')); console.log('People:', one('SELECT COUNT(DISTINCT person COLLATE NOCASE) n FROM old_payments')!.n, 'Names not saved:', all("SELECT old_id, person FROM old_payments WHERE person LIKE '%not saved%'").map((x) => x.old_id).join(', ') || 'none')
process.exit(wrong || odd.length ? 1 : 0)