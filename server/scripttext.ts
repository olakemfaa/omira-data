// The words of a script file, line by line as they stand on the page: a PDF, a Word file or plain text.
type Printed = { text: string; right?: number; gap?: number }
/** `open` is unpdf's getDocumentProxy. Lines keep how far they reach and the room above them, which tells where a paragraph ends. */
export async function linesOf(open: (d: Uint8Array) => Promise<any>, data: Buffer): Promise<Printed[]> {
  const d: any = await open(new Uint8Array(data)), all: { text: string; x: number; end: number; y: number; page: number }[] = []
  try {
    for (let n = 1; n <= Math.min(d.numPages, 60); n++) {
      const items: any[] = ((await (await d.getPage(n)).getTextContent()).items as any[]).filter((i) => typeof i.str === 'string' && i.transform), rows: { y: number; of: any[] }[] = []
      for (const i of items) { if (!i.str) continue; const y = i.transform[5], r = rows.find((w) => Math.abs(w.y - y) < 3); if (r) r.of.push(i); else rows.push({ y, of: [i] }) }
      for (const r of rows.sort((a, b) => b.y - a.y)) {
        const of = r.of.sort((a, b) => a.transform[4] - b.transform[4]); let text = '', end = 0
        for (const i of of) { const x = i.transform[4], size = Math.abs(i.transform[0]) || 10; if (text && !/\s$/.test(text) && !/^\s/.test(i.str) && x - end > size * 0.18) text += ' '; text += i.str; end = x + (i.width ?? 0) }
        if (text.trim()) all.push({ text, x: of[0].transform[4], end, y: r.y, page: n })
      }
    }
  } finally { await d.destroy?.() }
  if (!all.length) return []
  const gaps = all.flatMap((l, i) => (i && all[i - 1]!.page === l.page ? [all[i - 1]!.y - l.y] : [])).sort((a, b) => a - b), usual = gaps[Math.floor(gaps.length / 2)] || 1, left = Math.min(...all.map((l) => l.x)), wide = Math.max(...all.map((l) => l.end)) - left || 1
  return all.map((l, i) => ({ text: l.text, right: (l.end - left) / wide, gap: i && all[i - 1]!.page === l.page ? (all[i - 1]!.y - l.y) / usual : 1 }))
}
