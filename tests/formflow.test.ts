import { test } from 'node:test'
import assert from 'node:assert/strict'
import { guideParts } from '../shared/forms.ts'
import { aboutOther, pages, shownFace, steps, type Item } from '../shared/forms.ts'

const q = (id: string, more: Partial<Item> = {}): Item => ({ id, type: 'text', label: id, ...more }) as Item
test('one screen for each question, with the text before it on the same screen', () => {
  const P = pages([q('a'), q('n', { type: 'note' }), q('b'), q('m', { type: 'note' })]); const s = steps(P, {})
  assert.deepEqual(s.map((x) => [x.key, x.notes.map((n) => n.id)]), [['a', []], ['b', ['n']], ['m', ['m']]]); assert.equal(s[2]!.q, null)
})
test('a question that only shows after some answer comes and goes', () => {
  const P = pages([q('has', { type: 'yesno' }), q('which', { show: { q: 'has', op: 'is', v: 'Yes' } as any }), q('end')])
  assert.deepEqual(steps(P, {}).map((x) => x.key), ['has', 'end']); assert.deepEqual(steps(P, { has: 'Yes' }).map((x) => x.key), ['has', 'which', 'end'])
})
test('the card shows a picture of a face, never an ID', () => {
  const pic = (label: string, kinds = ['picture']) => shownFace(q('p', { type: 'file', label, kinds } as any))
  assert.ok(pic('Attach a CLEAR picture of your FULL face')); assert.ok(!pic('Attach a CLEAR picture of your NIN SLIP or DRIVERS LICENSE')); assert.ok(!pic('A photo of your face beside your ID card')); assert.ok(!pic('Attach your CV', ['document', 'picture'])); assert.ok(!pic('Attach a picture of your desk'))
})
test('a guarantor or a reference is never taken for the applicant', () => {
  const pic = (label: string) => q('f', { type: 'file', kinds: ['picture'], label })
  assert.equal(shownFace(pic("Attach a CLEAR picture of your guarantor's FULL face")), false); assert.equal(shownFace(pic('Attach a CLEAR picture of your FULL face')), true)
  assert.equal(aboutOther(q('a', { label: "What is your reference's phone number?" })), true); assert.equal(aboutOther(q('b', { label: 'Phone number for normal calls' })), false)
})

test('the text of a guide becomes parts with what to do and what to avoid', () => {
  assert.deepEqual(guideParts('Read this first.\n\n1. Your light\n- Face a window.\nx In the dark.\nX-ray lamps are fine.\n2) Your phone\nStand it up.'), { lead: ['Read this first.'], parts: [{ title: 'Your light', yes: ['Face a window.', 'X-ray lamps are fine.'], no: ['In the dark.'] }, { title: 'Your phone', yes: ['Stand it up.'], no: [] }] })
})
