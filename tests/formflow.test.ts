import { test } from 'node:test'
import assert from 'node:assert/strict'
import { minutes, pages, shownFace, steps, type Item } from '../shared/forms.ts'

const q = (id: string, more: Partial<Item> = {}): Item => ({ id, type: 'text', label: id, ...more }) as Item
test('one screen for each question, with the text before it on the same screen', () => {
  const P = pages([q('a'), q('n', { type: 'note' }), q('b'), q('m', { type: 'note' })]); const s = steps(P, {})
  assert.deepEqual(s.map((x) => [x.key, x.notes.map((n) => n.id)]), [['a', []], ['b', ['n']], ['m', ['m']]]); assert.equal(s[2]!.q, null)
})
test('a question that only shows after some answer comes and goes', () => {
  const P = pages([q('has', { type: 'yesno' }), q('which', { show: { q: 'has', op: 'is', v: 'Yes' } as any }), q('end')])
  assert.deepEqual(steps(P, {}).map((x) => x.key), ['has', 'end']); assert.deepEqual(steps(P, { has: 'Yes' }).map((x) => x.key), ['has', 'which', 'end'])
})
test('the time is a whole number of minutes and never zero', () => { assert.equal(minutes([q('a', { type: 'yesno' })]), 1); assert.ok(minutes(Array.from({ length: 5 }, (_x, i) => q('l' + i, { type: 'long' }))) === 5) })
test('the card shows a picture of a face, never an ID', () => {
  const pic = (label: string, kinds = ['picture']) => shownFace(q('p', { type: 'file', label, kinds } as any))
  assert.ok(pic('Attach a CLEAR picture of your FULL face')); assert.ok(!pic('Attach a CLEAR picture of your NIN SLIP or DRIVERS LICENSE')); assert.ok(!pic('A photo of your face beside your ID card')); assert.ok(!pic('Attach your CV', ['document', 'picture'])); assert.ok(!pic('Attach a picture of your desk'))
})
