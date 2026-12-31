// A portrait on a plain white background, with that white taken away, so the person can stand on a dark page. Only the background changes, never the person,
// and only in this browser: the stored picture stays as it is. When anything looks unsure, the answer is null and the picture is shown as it came.
export function lift(i: HTMLImageElement): HTMLCanvasElement | null {
  const k = Math.min(1, 900 / Math.max(i.naturalWidth, i.naturalHeight)), w = Math.round(i.naturalWidth * k), h = Math.round(i.naturalHeight * k); if (w < 60 || h < 60) return null
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(i, 0, 0, w, h); const pic = g.getImageData(0, 0, w, h), d = pic.data
  const white = (p: number) => { const a = d[p * 4]!, b = d[p * 4 + 1]!, e = d[p * 4 + 2]!; return Math.min(a, b, e) >= 243 && Math.max(a, b, e) - Math.min(a, b, e) <= 9 && d[p * 4 + 3]! > 250 }
  // The whole top and the upper part of both sides have to be white, or it is a normal photo.
  let n = 0, of = 0; for (let x = 0; x < w; x++) { of++; if (white(x)) n++ } for (let y = 0; y < h * 0.35; y++) { of += 2; if (white(y * w)) n++; if (white(y * w + w - 1)) n++ } if (n / of < 0.97) return null
  // Everything white that touches the top or a side is background.
  const out = new Uint8Array(w * h), todo = new Int32Array(w * h); let t = 0; const add = (p: number) => { if (!out[p] && white(p)) { out[p] = 1; todo[t++] = p } }
  for (let x = 0; x < w; x++) add(x); for (let y = 0; y < h; y++) { add(y * w); add(y * w + w - 1) }
  let gone = 0; while (t) { const p = todo[--t]!, x = p % w; gone++; if (x) add(p - 1); if (x < w - 1) add(p + 1); if (p >= w) add(p - w); if (p < w * (h - 1)) add(p + w) }
  if (gone / out.length < 0.12 || gone / out.length > 0.85) return null
  // White clothes can run into a white background. Then there are holes in the lower part, or hardly anybody is left there.
  let holes = 0, wide = 0, rows = 0; for (let y = Math.floor(h * 0.7); y < h; y++) { let l = -1, r = -1, m = 0; for (let x = 0; x < w; x++) if (!out[y * w + x]) { if (l < 0) l = x; r = x; m++ } rows++; if (l >= 0) { holes += (r - l + 1 - m) / w; wide += m / w } } if (holes / rows > 0.06 || wide / rows < 0.35) return null
  // The edge goes in a little and turns soft, so no white line is left around hair and shoulders.
  let ring = out; for (const left of [0, 0, 0, 0.4, 0.8]) { const next = ring.slice(); for (let p = 0; p < out.length; p++) if (!ring[p]) { const x = p % w; if ((x && ring[p - 1]) || (x < w - 1 && ring[p + 1]) || (p >= w && ring[p - w]) || (p < w * (h - 1) && ring[p + w])) { next[p] = 1; d[p * 4 + 3] = 255 * left } } ring = next }
  for (let p = 0; p < out.length; p++) if (out[p]) d[p * 4 + 3] = 0
  g.putImageData(pic, 0, 0); return c
}
