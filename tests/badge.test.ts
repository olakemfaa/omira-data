// Android draws the small notification icon from its see-through parts only, so a filled picture shows as a white box.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { inflateSync } from 'node:zlib'

test('the small notification icon is see-through around the logo', () => {
  const name = /badge: '\/([\w.-]+\.png)'/.exec(readFileSync('web/public/sw.js', 'utf8'))?.[1]; assert.ok(name, 'the notification has a small icon')
  const png = readFileSync(`web/public/${name}`); assert.equal(png.readUInt32BE(16), 96); assert.equal(png.readUInt32BE(20), 96); assert.equal(png[25], 6, 'it has a see-through layer')
  const parts: Buffer[] = []; for (let at = 8; at < png.length; ) { const n = png.readUInt32BE(at); if (png.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + n)); at += n + 12 }
  // The first pixel of the first row has no neighbours, so it is stored as it is whatever the row's filter.
  assert.equal(inflateSync(Buffer.concat(parts))[4], 0, 'the corner is empty')
})
