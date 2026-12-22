// The QR code of a form in Naijomi green, with the "na" mark in the middle (Ola's choice: the forms are for people in Nigeria).
// It is drawn with the highest error correction (H), so the part under the mark is worked out by the phone that scans it.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import QRCode from 'qrcode'
import { config } from './config.ts'

const GREEN = '#007A3F', QUIET = 4
let mark: string | null = null
/** The mark without its ids and title, so it can sit inside another drawing. */
const naijomi = () => (mark ??= readFileSync(join(config.root, 'web/public/naijomi-mark.svg'), 'utf8').replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/<title>[\s\S]*?<\/title>/, '').replace(/ id="[^"]*"/g, ''))

export function brandQr(text: string): string {
  const m = QRCode.create(text, { errorCorrectionLevel: 'H' }).modules, n = m.size, all = n + QUIET * 2
  // An odd number of squares, a little over a fifth of the width, is left free for the mark.
  let hole = Math.floor(n * 0.23); if (hole % 2 === 0) hole--
  const from = (n - hole) / 2, to = from + hole, eye = (x: number, y: number) => (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7)
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < n && y < n && !eye(x, y) && !(x >= from && x < to && y >= from && y < to) && !!m.get(y, x)
  let d = ''
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (on(x, y)) {
    // A corner is round only where nothing touches it, so squares in a row run together.
    const u = on(x, y - 1), r = on(x + 1, y), b = on(x, y + 1), l = on(x - 1, y), c = (free: boolean) => (free ? 0.42 : 0), tl = c(!u && !l), tr = c(!u && !r), br = c(!b && !r), bl = c(!b && !l), X = x + QUIET, Y = y + QUIET, a = (k: number, dx: number, dy: number) => (k ? `a${k} ${k} 0 0 1 ${dx} ${dy}` : '')
    d += `M${X + tl} ${Y}h${1 - tl - tr}${a(tr, tr, tr)}v${1 - tr - br}${a(br, -br, br)}h${-(1 - br - bl)}${a(bl, -bl, -bl)}v${-(1 - bl - tl)}${a(tl, tl, -tl)}z`
  }
  const eyes = [[0, 0], [n - 7, 0], [0, n - 7]].map(([x, y]) => `<rect x="${x! + QUIET + 0.5}" y="${y! + QUIET + 0.5}" width="6" height="6" rx="1.5" fill="none" stroke="#000" stroke-width="1"/><rect x="${x! + QUIET + 2}" y="${y! + QUIET + 2}" width="3" height="3" rx=".7" fill="${GREEN}"/>`).join(''), at = from + QUIET + 0.35, size = hole - 0.7
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 ${all} ${all}"><rect width="${all}" height="${all}" fill="#fff"/><path d="${d}" fill="#000"/>${eyes}<svg x="${at}" y="${at}" width="${size}" height="${size}" viewBox="119 119 842 842">${naijomi()}</svg></svg>`
}
