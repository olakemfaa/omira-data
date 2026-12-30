import { test } from 'node:test'
import assert from 'node:assert/strict'
import { layout } from '../shared/report.ts'

const run = 'Naijomi update, 30 December ✅ One website: naijomi.com is now our only real website. The old link now sends people there. ✅ New in the app: "Explore the globe" in Opportunity Radar. ✅ Admin: the team now has its own address, admin.naijomi.com. Next: • Test the globe on real phones • Check if anyone has an account only on the old link.'
const shape = [
  { kind: 'head', text: 'Naijomi update, 30 December' },
  { kind: 'list', items: [{ mark: '✅', label: 'One website', text: 'naijomi.com is now our only real website. The old link now sends people there.' }, { mark: '✅', label: 'New in the app', text: '"Explore the globe" in Opportunity Radar.' }, { mark: '✅', label: 'Admin', text: 'the team now has its own address, admin.naijomi.com.' }] },
  { kind: 'head', text: 'Next' }, { kind: 'list', items: [{ mark: '•', label: '', text: 'Test the globe on real phones' }, { mark: '•', label: '', text: 'Check if anyone has an account only on the old link.' }] }]
test('a report reads the same with its lines or with everything run together', () => {
  assert.deepEqual(layout(run), shape); assert.deepEqual(layout(run.replace(/ (✅|•|Next:)/g, '\n\n$1')), shape); assert.deepEqual(layout(run.replace(/ (✅|•|Next:)/g, '\r\n$1')), shape)
})
test('ordinary writing stays as it was written', () => {
  assert.deepEqual(layout('Called 80 shops. Booked 2 - both for Friday.\nSent the emails.\n\nSee https://omiradata.com at 9:30.'), [{ kind: 'text', text: 'Called 80 shops. Booked 2 - both for Friday.\nSent the emails.' }, { kind: 'text', text: 'See https://omiradata.com at 9:30.' }])
  assert.deepEqual(layout('1. Calls\n2) Emails\n- Notes\n-5 leads'), [{ kind: 'list', items: [{ mark: '1.', label: '', text: 'Calls' }, { mark: '2)', label: '', text: 'Emails' }, { mark: '•', label: '', text: 'Notes' }] }, { kind: 'text', text: '-5 leads' }]); assert.deepEqual(layout('80 dials'), [{ kind: 'text', text: '80 dials' }]); assert.deepEqual(layout(''), [])
  assert.deepEqual(layout('✅ New app version 1.2.3: lighter'), [{ kind: 'list', items: [{ mark: '✅', label: 'New app version 1.2.3', text: 'lighter' }] }])
})
