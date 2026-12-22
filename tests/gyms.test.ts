// Gym searches: real gyms go through, gyms inside something else and franchises do not. Pure checks, no database, no internet.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bigFor, KINDS } from '../server/kinds.ts'
import { merge } from '../server/finder-worker.ts'

const gym = KINDS.find((k) => k.key === 'gym')!, big = bigFor([gym])
let n = 0
/** One place, listed as a gym in both directories. */
const judge = (name: string) => { const phone = '212555' + String(1000 + n++), r = { name, phone, town: 'Town ' + n, zip: '', state: 'NY', address: '', website: '', emails: [], social: [], lat: 0, lon: 0, fit: 'type', kind: 0, weak: false }; return merge([{ ...r, src: 'map' }, { ...r, src: 'fsq' }] as any, { kinds: [gym] as any, big })[0]! }

test('independent gyms and studios are kept', () => {
  for (const x of ['Lift Lab', 'Church Street Yoga', 'Hilton Head Fitness', 'College Station CrossFit', 'Orange County Strength', "Kim's School of Taekwondo", 'Krav Maga University', 'Sun State Martial Arts & Fitness', 'Southpoint CrossFit', 'Shine Dance Fitness', 'Iron House Gym', 'Fort Worth Barbell', 'Inner Strength Yoga', 'Army Strong Fitness'.replace('Army Strong', 'Strong'), 'Crossroads Pilates', 'Body Curve Pilates']) { const r = judge(x); assert.equal(r.level, 'Confirmed', `${x}: ${r.why}`); assert.equal(r.chain, '', x) }
})
test('gyms inside a school, city, hotel or building are kept as unsure', () => {
  for (const x of ['Sheraton Fitness Center', 'Summerville High School Big Gym', 'Slaughter Recreation Center', 'Bladen County Parks and Recreation', 'Chetola Rec Center', 'Amberly Master Property Owners Association', 'Bermuda Apartments Gym', 'Simon Family JCC', 'Boys And Girls Club', 'Sunrise Beach Resort Gym', 'Sir Richard Branson Virgin Home Gymnasium', 'University of Nowhere Gym', 'First Baptist Church Gym', 'City of Newark Gym', 'Casa Blanca Neighborhood Center']) { const r = judge(x); assert.equal(r.level, 'Check', x); assert.match(r.why, /^Part of/, x) }
})
test('gym franchises are marked, also when they are written a little differently', () => {
  for (const x of ['[solidcore] South End Charlotte', 'The Bar Method', 'F45 Training Cary', 'Club Pilates', 'CycleBar', 'Orange Theory Fitness', 'Planet Fitness', "Gold's Gym", 'UFC GYM Raleigh', "Barry's", 'Jazzercise Fitness Center', 'Title Boxing Club', '9Round', 'Fit Body Boot Camp', 'CorePower Yoga', 'YogaSix']) assert.equal(judge(x).chain, 'Franchise or national company', x)
})
test('the gym names stay out of other searches', () => { const print = KINDS.find((k) => k.key === 'print_shop')!; assert.ok(!/row \?house/.test(bigFor([print]))); assert.ok(/planet fitness/.test(bigFor([print]))) })
