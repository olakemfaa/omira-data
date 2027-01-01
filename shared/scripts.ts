// A call script as the app understands it: parts (the gatekeeper, the decision maker, one for each objection) made of lines that somebody says.
// The words always come from the file itself. The AI only says where a part starts, who speaks, and what to listen for afterwards.
export type Who = 'you' | 'them' | 'cue'
export type Line = { who: Who; text: string; /** "If you have DM name": when this line is for. */ when?: string }
export type Part = { title: string; kind: 'talk' | 'objection'; lines: Line[] }
/** One thing the AI listens for after the call. */
export type Step = { id: string; part: string; name: string; listen: string }
export type Told = { parts: Part[]; steps: Step[] }
/** One paragraph of the file, before it is put into parts. */
export type Para = { text: string; who: Who | 'head'; when?: string; kind?: 'objection'; title?: string }

const YOU = /^(you|caller|agent|rep|me|setter|appointment setter|sdr|va)\s*(\([^)]*\))?\s*:\s*/i, THEM = /^(prospect|them|customer|client|owner|gatekeeper|dm|decision maker|receptionist|lead|business)\s*(\([^)]*\))?\s*:\s*/i, LABEL = /^([A-Z][\w’' ]{1,18}):\s+(?=\S)/, WHEN = /^\(((?:if|when|only)\b[^)]*)\)\s*:?\s*/i, QUOTED = /^["“”][^"“”]{3,110}["“”][.:]?$/
const bare = (t: string) => t.replace(/\([^)]*\)/g, '').trim(), loud = (t: string) => { const b = bare(t); return b.length > 2 && b.length <= 110 && !/[a-z]/.test(b) && (b.match(/[A-Z]/g)?.length ?? 0) >= 4 }
const unclosed = (t: string) => (t.match(/\(/g)?.length ?? 0) > (t.match(/\)/g)?.length ?? 0)
/** "INFORMATION GATHERING" reads as "Information gathering". */
export const calm = (t: string) => { const b = t.replace(/^["“”]|["“”][.:]?$/g, '').replace(/[:\s]+$/, '').trim(); if (/[a-z]/.test(b.replace(/\([^)]*\)/g, ''))) return b; const l = b.toLowerCase(); return (l.charAt(0).toUpperCase() + l.slice(1)).replace(/\b(dm|va|vas|icl|ceo|u\.?s)\b/gi, (w) => (w.toLowerCase() === 'vas' ? 'VAs' : w.toUpperCase())).replace(/\bomira\b/gi, 'Omira') }

/** Lines as they are printed on a page become paragraphs again. `right` is how far a line reaches (0 to 1), `gap` the room above it compared with a usual line. */
export function paragraphs(lines: { text: string; right?: number; gap?: number }[]): string[] {
  const out: string[] = []; let before: { right?: number } | null = null
  for (const l of lines) {
    const t = l.text.replace(/[\u00a0\u2002-\u200a\u202f]/g, ' ').replace(/\s+/g, ' ').trim(); if (!t || /^(page )?\d{1,3}( of \d+)?$/i.test(t)) continue
    const last = out.at(-1), fresh = !last || YOU.test(t) || THEM.test(t) || LABEL.test(t) || /^(\d{1,2}[.:)]|[-•●▪*]\s)/.test(t) || /^["“]/.test(t) || (/^\(?if\b/i.test(t) && (loud(t) || /^\(?if response\b/i.test(t) || t.startsWith('('))) || loud(t) !== loud(last) || (before?.right ?? 1) < 0.72 || (l.gap ?? 1) > 1.9
    if (last && unclosed(last) && !YOU.test(t) && !THEM.test(t)) out[out.length - 1] = `${last} ${t}`; else if (fresh) out.push(t); else out[out.length - 1] = `${last} ${t}`
    before = l
  }
  return out
}

/** Reads each paragraph by its own signs: "You:", "Prospect:", capitals, quotes. Works without any AI. */
export function sort(texts: string[]): Para[] {
  const P: Para[] = []; let who: Who = 'you'
  for (const [i, raw] of texts.entries()) {
    const t = raw.trim(), next = texts[i + 1] ?? ''; let m: RegExpExecArray | null
    if ((m = YOU.exec(t)) && t.slice(m[0].length)) { const say = t.slice(m[0].length).trim(), stage = /^\*[^*]*\*$/.test(say); who = 'you'; P.push({ text: stage ? say.replace(/\*/g, '') : say, who: stage ? 'cue' : 'you', ...(m[2] ? { when: calm(m[2].slice(1, -1)) } : {}) }); continue }
    if ((m = THEM.exec(t)) && t.slice(m[0].length)) { who = 'them'; P.push({ text: t.slice(m[0].length).trim(), who: 'them', ...(m[2] ? { when: calm(m[2].slice(1, -1)) } : {}) }); continue }
    if (QUOTED.test(t) && (YOU.test(next) || THEM.test(next))) { who = 'you'; P.push({ text: t, who: 'head', kind: 'objection', title: calm(t).replace(/(?<!\.)\.$/, '') }); continue }
    if (loud(t) && !t.startsWith('(') && !/^IF\b.*:$/.test(bare(t))) { who = 'you'; const extra = /\(([^)]*)\)\s*:?$/.exec(t); P.push({ text: t, who: 'head', title: calm(bare(t)) }); if (extra) P.push({ text: extra[1]!.trim(), who: 'cue' }); continue }
    if (/^\(.*\)[.:]?$/.test(t) || /^if\b/i.test(t) && (loud(t) || /\b(go|proceed|say this|ask|move|skip)\b/i.test(t))) { who = 'you'; P.push({ text: calm(t.replace(/^\((.*)\)[.:]?$/, '$1')), who: 'cue' }); continue }
    const numbered = /^\d{1,2}[.:)]\s*/.exec(t), rest = numbered ? t.slice(numbered[0].length) : t
    if ((m = WHEN.exec(rest))) { who = 'you'; P.push({ text: rest.slice(m[0].length).trim() || calm(m[1]!), who: rest.slice(m[0].length).trim() ? 'you' : 'cue', ...(rest.slice(m[0].length).trim() ? { when: calm(m[1]!) } : {}) }); continue }
    if (!numbered && (m = LABEL.exec(t))) { who = 'you'; P.push({ text: t.slice(m[0].length).trim(), who: 'you', when: calm(m[1]!) }); continue }
    if (numbered || P.at(-1)?.who === 'cue' || P.at(-1)?.who === 'head') who = 'you'
    P.push({ text: rest, who })
  }
  return P
}

/** Paragraphs put into their parts. A title with nothing under it is left out. */
export function assemble(P: Para[], first = 'The call'): Part[] {
  const out: Part[] = []; let at: Part | null = null
  for (const p of P) { if (p.who === 'head') { at = { title: p.title ?? calm(p.text), kind: p.kind ?? 'talk', lines: [] }; out.push(at); continue } if (!at) { at = { title: first, kind: 'talk', lines: [] }; out.push(at) } at.lines.push({ who: p.who, text: p.text, ...(p.when ? { when: p.when } : {}) }) }
  return out.filter((x) => x.lines.length)
}
export const partsOf = (body: string): Part[] => assemble(sort(paragraphs(body.split(/\r?\n/).map((text) => ({ text, right: 0 })))))
export const spoken = (p: Part) => p.lines.map((l) => `${l.who === 'you' ? 'You' : l.who === 'them' ? 'Prospect' : 'Note'}${l.when ? ` (${l.when})` : ''}: ${l.text}`).join('\n')

/** Puts the names in: (DM NAME), (NAME), (Business name), (morning/afternoon), and {name}, {business}, {town}. What we do not know stays as it was. */
export function fillIn(text: string, x: { me?: string | null; dm?: string | null; business?: string | null; town?: string | null; hour?: number | null }) {
  const put = (t: string, re: RegExp, v?: string | null) => (v ? t.replace(re, () => v) : t); let t = text
  t = put(t, /\{\{?\s*(your name|my name|caller)\s*\}?\}/gi, x.me); t = t.replace(/\{\{?\s*(name|dm|dm_name|first name)\s*\}?\}/gi, x.dm || 'there').replace(/\{\{?\s*(business|business_name|company)\s*\}?\}/gi, x.business || '').replace(/\{\{?\s*(town|city)\s*\}?\}/gi, x.town || '')
  t = put(t, /\((dm('s)? name|decision maker('s)? name|owner('s)? name|name if you have it)\)/gi, x.dm); t = put(t, /\((your name|my name|name)\)/gi, x.me); t = put(t, /\((business|company)( name)?\)/gi, x.business); t = put(t, /\((town|city)\)/gi, x.town)
  if (!x.dm) t = t.replace(/\s*\(name if you have it\)/gi, '')
  return typeof x.hour === 'number' ? t.replace(/\(?\bmorning\s*\/\s*(afternoon|evening)\b\)?/gi, x.hour < 12 ? 'morning' : x.hour < 17 ? 'afternoon' : 'evening') : t
}
