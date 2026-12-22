// The world clock: the countries, the two clocks nobody can change, and the time differences. No internet, no saved data.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { COMMON, FIXED, MOST_OWN, PLAIN_LOOK, PLACES, apart, clockAt, daytime, findPlaces, clockLook, clockPlaces, shortZone } from '../shared/places.ts'
import { E, NIGERIA, P } from '../shared/zones.ts'

const jan = Date.parse('2027-01-12T17:05:00Z'), jul = Date.parse('2027-07-13T17:05:00Z')
test('every place has a real time zone, a name and its own id', () => {
  assert.ok(PLACES.length > 280, String(PLACES.length)); assert.equal(new Set(PLACES.map((p) => p.id)).size, PLACES.length); assert.ok(new Set(PLACES.map((p) => p.country)).size > 240)
  for (const p of PLACES) { const c = clockAt(jan, p.tz); assert.ok(p.label && p.country && c.h >= 0 && c.h < 24 && c.ahead >= -720 && c.ahead <= 840, p.id) } assert.equal(COMMON.length, 10)
})
test('Nigeria and US Eastern always stand first and cannot be saved away', () => {
  assert.deepEqual(FIXED.map((p) => [p.tz, p.label]), [[NIGERIA, 'Nigeria'], [E, 'US']]); assert.deepEqual([shortZone(jan, NIGERIA), shortZone(jul, NIGERIA), shortZone(jan, E), shortZone(jul, E)], ['WAT', 'WAT', 'EST', 'EDT'])
  const names = (v: unknown) => clockPlaces(v).map((p) => p.label); for (const v of [undefined, null, 'x', {}, [], ['nowhere', null, 7]]) assert.deepEqual(names(v), ['Nigeria', 'US'])
  assert.deepEqual(names(['GB:Europe/London', 'GB:Europe/London', 'nowhere']), ['Nigeria', 'US', 'UK']); assert.equal(clockPlaces(PLACES.map((p) => p.id)).length, MOST_OWN + 2)
})
test('every clock can stand where a person wants it, the fixed two as well', () => {
  const [ng, us] = FIXED.map((p) => p.id), names = (v: unknown) => clockPlaces(v).map((p) => p.label); assert.deepEqual(names([us, ng]), ['US', 'Nigeria']); assert.deepEqual(names(['GB:Europe/London', us, 'GH:Africa/Accra', ng]), ['UK', 'US', 'Ghana', 'Nigeria']); assert.deepEqual(names(['GB:Europe/London', us]), ['Nigeria', 'UK', 'US'])
})
test('a saved look is kept, and anything unknown becomes the usual look', () => {
  for (const v of [undefined, null, 'x', [], {}, { face: 'nope', tone: 5, h24: 'yes', line: 'x', each: 'x' }]) assert.deepEqual(clockLook(v), PLAIN_LOOK)
  const mine = { face: 'roman', tone: 'gold', h24: true, sec: true, line: 'date', cards: true, each: { 'GB:Europe/London': { name: 'Head office', tone: 'blue' } } }; assert.deepEqual(clockLook(mine), mine)
  assert.deepEqual(clockLook({ each: { [FIXED[0]!.id]: { name: 'Mars', tone: 'green' }, nowhere: { name: 'x' }, 'GB:Europe/London': { name: 'x'.repeat(50), tone: 'nope' } } }).each, { [FIXED[0]!.id]: { tone: 'green' }, 'GB:Europe/London': { name: 'x'.repeat(16) } })
})
test('the difference is right in winter, in summer, with half hours and over midnight', () => {
  assert.deepEqual([apart(jan, E, NIGERIA), apart(jul, E, NIGERIA), apart(jan, NIGERIA, E), apart(jan, E, E)], ['6h ahead', '5h ahead', '6h behind', 'Your time']); assert.equal(apart(jan, E, P), '3h behind'); assert.equal(apart(jan, NIGERIA, 'Africa/Douala'), 'Your time')
  assert.equal(apart(jan, E, 'Asia/Calcutta'), '10h 30m ahead'); assert.equal(apart(jan, E, 'Asia/Manila'), 'Wed, +13h'); assert.equal(apart(Date.parse('2027-01-13T02:00:00Z'), NIGERIA, P), 'Tue, -9h')
  assert.deepEqual(clockAt(jan, NIGERIA), { h: 18, m: 5, ahead: 60 }); assert.deepEqual([daytime(5), daytime(6), daytime(17), daytime(18)], [false, true, true, false])
})
test('a country is found by its name, a city or what people call it', () => {
  const first = (q: string) => findPlaces(q)[0]?.country; for (const [q, c] of [['uk', 'United Kingdom'], ['Ghana', 'Ghana'], ['dubai', 'United Arab Emirates'], ['UAE', 'United Arab Emirates'], ['mumbai', 'India'], ['cote d', 'Ivory Coast'], ['toronto', 'Canada'], ['sao paulo', 'Brazil'], ['niger', 'Niger'], ['houston', 'United States'], ['reunion', 'Réunion']] as const) assert.equal(first(q), c, q)
  assert.equal(findPlaces('canada').length, 7); assert.deepEqual(findPlaces('zzzz'), []); assert.deepEqual(findPlaces('  '), [])
})
