// A CV that came as a Word file, drawn as pages, so it opens the same way as a PDF: in the app, on a phone and on a prospect's page.
// It shows the words with their headings, bullets and bold text. The columns, colors and pictures of the original are left out, and the file itself stays as it was.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8 } from 'fflate'
import { config } from './config.ts'
import { office, unxml } from './unpack.ts'

export const isWord = (f: { name: string; type?: string | null }) => /\.docx$/i.test(f.name) || /wordprocessingml\.document/.test(f.type ?? '')
type Run = { t: string; b: boolean; s: number | null }
type Para = { runs: Run[]; head: number; bullet: boolean; at: 'left' | 'center' | 'right'; newPage: boolean }
const W = 612, H = 792, EDGE = 54, SCALE = 1.8
/** Only what the app's own font can draw. Bullets from Word's symbol fonts become plain ones. */
const plain = (t: string) => t.replace(/[\uf000-\uf8ff\u2713\u2714\u25aa\u25a0\u25cf\u27a2\u2756]/g, '\u2022').replace(/\u20a6/g, 'NGN ').replace(/[\u1e00-\u1eff]/g, (c) => c.normalize('NFD').replace(/[\u0300-\u036f]/g, '')).replace(/[\u00a0\u2002-\u200a\u202f]/g, ' ').replace(/[^\n\t\u0020-\u007e\u00a1-\u024f\u2010-\u2026\u20ac\u2122\u2022]/g, '')

function read(data: Buffer): Para[] {
  const f = office(data, /^word\/document\.xml$/)['word/document.xml']; if (!f) return []
  const x = strFromU8(f).replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, ''), out: Para[] = [], open: Para[] = []; let run: Run = { t: '', b: false, s: null }, inRun = false, inText = false, brk = false
  for (const [w] of x.matchAll(/<[^>]+>|[^<]+/g)) {
    const p = open.at(-1); if (w[0] !== '<') { if (inText) run.t += unxml(w); continue }
    const tag = /^<(\/?[\w:]+)/.exec(w)?.[1], val = /w:val="([^"]*)"/.exec(w)?.[1], self = w.endsWith('/>')
    if (tag === 'w:p') { const n: Para = { runs: [], head: 0, bullet: false, at: 'left', newPage: brk }; brk = false; if (self) out.push(n); else open.push(n) } else if (tag === '/w:p') { const d = open.pop(); if (d) out.push(d) }
    else if (tag === 'w:r') { run = { t: '', b: false, s: null }; inRun = !self } else if (tag === '/w:r') { if (run.t && p) p.runs.push({ ...run, t: plain(run.t) }); run = { t: '', b: false, s: null }; inRun = false }
    else if (tag === 'w:t') inText = !self; else if (tag === '/w:t') inText = false
    else if (tag === 'w:b' && inRun) run.b = !['0', 'false', 'off'].includes(val ?? '1'); else if (tag === 'w:sz' && inRun && val) run.s = Number(val) / 2
    else if (tag === 'w:tab' && inRun && val === undefined) run.t += '\t'; else if ((tag === 'w:br' || tag === 'w:cr') && inRun) { if (/w:type="page"/.test(w)) brk = true; else run.t += '\n' }
    else if (tag === 'w:pStyle' && p) { p.head = /^title/i.test(val ?? '') ? 1 : /^heading\s*1/i.test(val ?? '') ? 2 : /^heading/i.test(val ?? '') ? 3 : 0; if (/bullet/i.test(val ?? '')) p.bullet = true } else if (tag === 'w:numPr' && p) p.bullet = true
    else if (tag === 'w:jc' && p) p.at = val === 'center' ? 'center' : val === 'right' || val === 'end' ? 'right' : 'left'
  }
  return out
}

/** The words of a Word file, one paragraph each. */
export const wordLines = (data: Buffer) => read(data).map((p) => p.runs.map((r) => r.t).join('')).flatMap((t) => t.split('\n'))

let fonts: Promise<any> | null = null
const canvas = () => (fonts ??= import('@napi-rs/canvas').then((c) => { const dir = [join(config.root, 'web/dist/fonts'), join(config.root, 'web/public/fonts')].find((d) => existsSync(join(d, 'Poppins-400.woff2'))); if (!dir) throw new Error('The font for Word files is missing'); c.GlobalFonts.registerFromPath(join(dir, 'Poppins-400.woff2'), 'CvText'); c.GlobalFonts.registerFromPath(join(dir, 'Poppins-600.woff2'), 'CvBold'); return c }))

/** Every page as a picture, at most `max`. Nothing comes back when the file has no words in it. */
export async function wordPages(data: Buffer, max: number): Promise<Buffer[]> {
  const P = read(data); if (!P.some((p) => p.runs.some((r) => r.t.trim()))) return []
  const { createCanvas } = await canvas(), done: Buffer[] = []; let page: any, c: any, y = 0
  const start = () => { page = createCanvas(W * SCALE, H * SCALE); c = page.getContext('2d'); c.scale(SCALE, SCALE); c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, H); c.fillStyle = '#1b1f23'; c.textBaseline = 'alphabetic'; y = EDGE }, close = () => done.push(page.toBuffer('image/png')); start()
  let gap = false
  for (const p of P) {
    if (done.length >= max) break; const text = p.runs.map((r) => r.t).join(''); if (p.newPage && y > EDGE) { close(); if (done.length >= max) break; start() } if (!text.trim()) { gap = true; continue }
    const base = [10, 20, 14, 12][p.head]!, left = EDGE + (p.bullet ? 14 : 0), wide = W - EDGE - left; type Word = { t: string; font: string; s: number; w: number }; const lines: Word[][] = [[]]; let used = 0
    for (const r of p.runs) for (const t of r.t.split(/(\n|\t| +)/)) {
      if (!t) continue; if (t === '\n') { lines.push([]); used = 0; continue } const s = Math.min(24, Math.max(8.5, r.s ? r.s * 0.92 : base)), font = `${s}px ${r.b || p.head ? 'CvBold' : 'CvText'}`; c.font = font; const say = t === '\t' ? '    ' : t
      let w = c.measureText(say).width; if (used + w > wide && used > 0) { lines.push([]); used = 0; if (!say.trim()) continue } if (!say.trim() && !used) continue
      // One very long word, such as a link, is cut where the page ends.
      let rest = say; while (w > wide) { let n = rest.length - 1; while (n > 1 && c.measureText(rest.slice(0, n)).width > wide) n--; lines.at(-1)!.push({ t: rest.slice(0, n), font, s, w: wide }); lines.push([]); rest = rest.slice(n); w = c.measureText(rest).width }
      lines.at(-1)!.push({ t: rest, font, s, w }); used += w
    }
    if (y > EDGE) y += (p.head ? 9 : gap ? 7 : 2); gap = false
    for (const [i, l] of lines.entries()) {
      const s = Math.max(...l.map((w) => w.s), l.length ? 0 : base), high = s * 1.5; if (y + high > H - EDGE) { close(); if (done.length >= max) return done; start() }
      const long = l.reduce((n, w) => n + w.w, 0); let at = p.at === 'center' ? left + (wide - long) / 2 : p.at === 'right' ? left + wide - long : left; const line = y + s * 1.08
      if (p.bullet && !i) { c.font = `${s}px CvText`; c.fillText('\u2022', left - 11, line) } for (const w of l) { c.font = w.font; c.fillText(w.t, at, line); at += w.w } y += high
    }
  }
  if (done.length < max && y > EDGE) close(); return done
}
