// Turns the text of a daily report into headings, points and paragraphs. People write them by hand or paste them from a chat, sometimes with every line run together.
export type Block = { kind: 'head'; text: string } | { kind: 'text'; text: string } | { kind: 'list'; items: { mark: string; label: string; text: string }[] }
const EMOJI = '(?:✅|☑️?|✔️?|❌|⚠️?|⏳|🔜|👉)', DOT = '[•▪◦‣●]'
const ITEM = new RegExp(`^(${EMOJI}|${DOT}|[-–*](?=\\s)|\\d{1,2}[.)](?=\\s))\\s*(.+)$`, 'u'), INLINE = new RegExp(`[ \\t]+(?=(?:${EMOJI}|${DOT})\\s*\\S)`, 'gu'), LAST = /^(.+[.!?])\s+([^.!?:]{1,40}:)$/

export function layout(text: string): Block[] {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').replace(INLINE, '\n').split('\n').map((x) => x.trim()), out: Block[] = []
  // "… admin.naijomi.com. Next: • Test it" holds a heading at the end of the line before.
  const L = lines.flatMap((x, i) => { const m = lines[i + 1] && ITEM.test(lines[i + 1]!) ? LAST.exec(x) : null; return m ? [m[1]!, m[2]!] : [x] }), next = (i: number) => L.slice(i + 1).find(Boolean) ?? ''
  let gap = true
  L.forEach((x, i) => {
    if (!x) { gap = true; return }
    const item = ITEM.exec(x), last = out.at(-1)
    if (item) {
      const lead = /^((?:[^:.!?]|[.!?](?=\S)){2,40}):\s+(\S.*)$/.exec(item[2]!), mark = new RegExp(`^${DOT}$|^[-–*]$`, 'u').test(item[1]!) ? '•' : item[1]!, point = { mark, label: lead?.[1] ?? '', text: lead?.[2] ?? item[2]! }
      if (last?.kind === 'list') last.items.push(point); else out.push({ kind: 'list', items: [point] })
    } else if (x.length <= 80 && !/[.!?]$/.test(x) && (x.endsWith(':') || (i === L.findIndex(Boolean) && ITEM.test(next(i))))) out.push({ kind: 'head', text: x.replace(/:$/, '') })
    else if (last?.kind === 'text' && !gap) last.text += '\n' + x; else out.push({ kind: 'text', text: x })
    gap = false
  })
  return out
}
