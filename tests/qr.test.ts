// The branded QR code has to scan: it is drawn, turned into a picture, damaged a little and read back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import QRCode from 'qrcode'
import sharp, { type Sharp } from 'sharp'
import { readQr } from './qrread.ts'
process.env.OMIRA_DATA = mkdtempSync(join(tmpdir(), 'omira-qr-')); process.env.NODE_ENV = 'test'
const { brandQr } = await import('../server/qr.ts')
const read = async (img: Sharp) => { const { data, info } = await img.flatten({ background: '#fff' }).toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true }), g = new Uint8Array(info.width * info.height); for (let i = 0; i < g.length; i++) g[i] = 0.299 * data[i * 3]! + 0.587 * data[i * 3 + 1]! + 0.114 * data[i * 3 + 2]!; return readQr(g, info.width, info.height) }
const LINKS = ['https://omiradata.com/apply', 'https://omiradata.com/f/virtual-assistant', 'https://omiradata.com/f/a', 'https://omiradata.com/f/' + 'a-very-long-form-link-'.repeat(3).slice(0, 60), 'http://127.0.0.1:4780/f/test-survey']

test('the reader itself reads a plain code', async () => { for (const l of LINKS) { const r = await read(sharp(Buffer.from(await QRCode.toString(l, { type: 'svg', margin: 4, errorCorrectionLevel: 'M' }))).resize(600)); assert.equal(r.text, l); assert.equal(r.fixed, 0) } })
test('the branded code opens the right link, with room to spare under the logo', async () => {
  for (const l of LINKS) {
    const svg = Buffer.from(brandQr(l)), r = await read(sharp(svg)); assert.equal(r.text, l); assert.equal(r.level, 'H'); assert.ok(r.fixed > 0, 'the logo really covers part of it'); assert.ok(r.spare >= 3, `${l}: only ${r.spare} spare`)
    console.log(`  ${l}: version ${r.version}, ${r.fixed} repaired, room for ${r.spare} more`)
    assert.equal((await read(sharp(await sharp(svg).resize(260).png().toBuffer()))).text, l, 'small'); assert.equal((await read(sharp(await sharp(svg).blur(5).png().toBuffer()))).text, l, 'out of focus')
    assert.equal((await read(sharp(await sharp(svg).rotate(9, { background: '#fff' }).png().toBuffer()))).text, l, 'tilted'); assert.equal((await read(sharp(await sharp(svg).resize(420).jpeg({ quality: 35 }).toBuffer()))).text, l, 'squeezed by a chat app')
  }
})
test('it has the logo and green of Naijomi, and nothing that could clash with the page', () => { const s = brandQr(LINKS[0]!); assert.match(s, /#007A3F/); assert.match(s, /#007a3f/); assert.ok(!/#DC0505|#F50808/i.test(s), 'nothing red'); assert.ok(!/ id="/.test(s)); assert.ok(!/<script|<title/.test(s)) })
