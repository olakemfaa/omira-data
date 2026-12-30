import assert from 'node:assert/strict'
import { test } from 'node:test'
import { APPLICATION, read, route, schoolAfter } from '../shared/forms.ts'
import { bare, findSchools, schoolOf, SCHOOLS } from '../shared/schools.ts'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.OMIRA_DATA ??= mkdtempSync(join(tmpdir(), 'omira-schools-'))
const { readerOf } = await import('../server/same.ts')

test('the list has each school once, and short names find the right one', () => {
  assert.ok(SCHOOLS.length > 500); assert.equal(new Set(SCHOOLS.map((s) => bare(s.name))).size, SCHOOLS.length)
  for (const [q, n] of [['unilag', 'University of Lagos'], ['UI', 'University of Ibadan'], ['O.A.U', 'Obafemi Awolowo University'], ['yabatech', 'Yaba College of Technology'], ['the university of  lagos', 'University of Lagos'], ['covenant university', 'Covenant University, Ota']] as const) assert.equal(schoolOf(q), n)
  assert.equal(findSchools('lasu')[0]!.name, 'Lagos State University'); assert.ok(findSchools('ibadan poly').some((s) => s.name === 'The Polytechnic, Ibadan')); assert.equal(findSchools('').length, SCHOOLS.length); assert.equal(findSchools('zzzz').length, 0)
})
test('a school we cannot be sure of stays the way it was written', () => { for (const s of ['BU', 'Harvard', 'Federal University', 'University of Ghana', 'Harvard University']) assert.equal(schoolOf(s), s) })
test('only a graduate is asked, and must answer', () => {
  const items: any[] = [{ id: 'g', type: 'yesno', label: 'Are you a graduate?', required: true }, schoolAfter('g', 's'), { id: 'n', type: 'text', label: 'Next' }], ids = (g: string) => route(items, { g }).map((i) => i.id)
  assert.deepEqual(ids('Yes'), ['g', 's', 'n']); assert.deepEqual(ids('No'), ['g', 'n']); assert.ok(read(items[1], '').error); assert.equal(read(items[1], 'University of Ghana').v, 'University of Ghana'); assert.equal(readerOf(items[1])!.read('unilag'), 'University of Lagos')
  const at = APPLICATION.findIndex((i) => i.id === 'q_graduate'); assert.ok(at > 0); assert.equal(APPLICATION[at + 1]!.list, 'schools')
})
