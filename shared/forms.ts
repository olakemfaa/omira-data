// How forms work: the kinds of question, the rules for an answer, which page comes next and how a quiz is marked.
// The form page and the server both use this file, so what a person sees and what is accepted can never differ.
import { DEFAULT_QUESTIONS, SKILLS } from './schema.ts'

export const ITEM_TYPES = {
  text: 'Short answer', long: 'Paragraph', select: 'Multiple choice', multi: 'Checkboxes', dropdown: 'Dropdown', yesno: 'Yes or no', picture: 'Picture choice', scale: 'Linear scale', rating: 'Rating', slider: 'Slider', nps: 'How likely, 0 to 10', grid: 'Multiple choice grid', checkgrid: 'Checkbox grid', rank: 'Put in order',
  number: 'Number', email: 'Email', phone: 'Phone', url: 'Web address', date: 'Date', time: 'Time', datetime: 'Date and time', duration: 'Length of time', file: 'File upload', voice: 'Voice recording', sign: 'Signature', consent: 'Agreement', position: 'Open positions',
  section: 'Section', note: 'Title and text', image: 'Picture', video: 'Video',
} as const
export type ItemType = keyof typeof ITEM_TYPES
/** How long unfinished answers are kept, counted from the last one. */
export const KEPT_HOURS = 12
/** The green a form has until somebody chooses another color for it. */
export const FORM_GREEN = '#053d2a'
export const LAYOUT: ItemType[] = ['section', 'note', 'image', 'video']
export const CHOICE: ItemType[] = ['select', 'multi', 'dropdown', 'yesno', 'picture', 'position']
export const NUMERIC: ItemType[] = ['scale', 'rating', 'slider', 'nps', 'number']
export const FILES: ItemType[] = ['file', 'voice', 'sign']
export const FILE_KINDS = { any: 'Any kind', document: 'Documents', picture: 'Pictures', audio: 'Audio', video: 'Video', sheet: 'Spreadsheets' } as const
export const KIND_EXT: Record<string, string[]> = { document: ['pdf', 'doc', 'docx', 'txt', 'pptx'], picture: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'heic'], audio: ['mp3', 'm4a', 'wav', 'ogg', 'opus', 'aac', 'webm'], video: ['mp4', 'mov', 'webm'], sheet: ['csv', 'xls', 'xlsx'] }
export const RULES = { num_gt: 'Number greater than', num_lt: 'Number less than', num_between: 'Number between', num_whole: 'Whole number', has: 'Text contains', hasnt: 'Text does not contain', min_len: 'At least this many characters', max_len: 'At most this many characters', min_words: 'At least this many words', pattern: 'Matches a pattern', pick_min: 'Choose at least', pick_max: 'Choose at most', pick_exact: 'Choose exactly' } as const
export type Rule = { kind: keyof typeof RULES; a?: string; b?: string; message?: string }
export type Show = { q: string; op: 'is' | 'not' | 'filled' | 'empty' | 'more' | 'less'; v?: string }
export type Item = {
  id: string; type: ItemType; label: string; help?: string; required?: boolean; image?: string
  options?: string[]; other?: boolean; shuffle?: boolean; pics?: Record<string, string>; go?: Record<string, string>
  rows?: string[]; oneEach?: boolean; min?: number; max?: number; step?: number; low?: string; high?: string; icon?: 'star' | 'heart' | 'thumb'
  files?: number; mb?: number; kinds?: (keyof typeof FILE_KINDS)[]; rule?: Rule; show?: Show
  points?: number; correct?: string[]; right?: string; wrong?: string; url?: string; /** On a video: one uploaded to this form, in place of YouTube. */ film?: string; next?: string; maps?: string
  /** On a section: people only find out about this part once everything before it is answered. */ after?: boolean; /** On a note: a rule nobody should miss, shown big and in color. */ loud?: boolean; /** On a note: a guide that opens and closes, see guideParts. */ fold?: boolean; /** On a note: words people read out loud, shown large. Every line stays its own line, and // is a short pause. */ script?: boolean; /** On a short answer: a list to search while typing. Something that is not in it can still be typed. */ list?: 'schools'; /** On a file question: the longest video, in seconds. */ secs?: number; /** And the shortest one. */ least?: number; /** Set by the server: when this question became one people must answer. */ since?: string
}
/** The text of a guide: a line with a number starts a part, "-" is something to do, "x" is something to avoid. Lines before the first part are always shown. */
export function guideParts(text: string) {
  const lead: string[] = [], parts: { title: string; yes: string[]; no: string[] }[] = []
  for (const l of text.split('\n').map((x) => x.trim()).filter(Boolean)) { const t = /^\d+[.)]\s*(.+)$/.exec(l), y = /^[-•]\s*(.+)$/.exec(l), n = /^x\s+(.+)$/i.exec(l), p = parts.at(-1); if (t) parts.push({ title: t[1]!, yes: [], no: [] }); else if (!p) lead.push(l); else if (n) p.no.push(n[1]!); else p.yes.push(y?.[1] ?? l) }
  return { lead, parts }
}
export type Settings = {
  color?: string; /** A second color for the buttons, the choices, the badge and the sky. Without it the form is all one color. */ accent?: string; header?: string; thanks?: string; another?: boolean; edit?: boolean; summary?: boolean; progress?: boolean; /** Everything on one page, instead of one question at a time. */ onePage?: boolean; shuffle?: boolean; email?: boolean; once?: boolean; team?: boolean
  opens?: string | null; closes?: string | null; max?: number | null; closed?: string; redirect?: string; notify?: string[]; position?: string | null
  quiz?: boolean; release?: 'now' | 'later'; missed?: boolean; answers?: boolean; pass?: number | null
}
export type Answer = any
export type Answers = Record<string, Answer>
/** A question that only takes a video, such as an intro video. */
export const asksVideo = (i: Item) => i.type === 'file' && i.kinds?.length === 1 && i.kinds[0] === 'video'
export const isQuestion = (i: Item) => !LAYOUT.includes(i.type)
export const choicesOf = (i: Item) => (i.type === 'yesno' ? ['Yes', 'No'] : i.options ?? [])
export const OTHER = 'Other: '
export const empty = (v: Answer): boolean => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.values(v).some((x) => !empty(x)))
const list = (v: Answer): string[] => (Array.isArray(v) ? v.map(String) : empty(v) ? [] : [String(v)])
const num = (v: any) => Number(String(v).replace(/[$₦,\s]/g, ''))

/** Whether a question is showing, given what has been answered so far. */
export function shown(i: Item, a: Answers): boolean {
  const s = i.show; if (!s?.q) return true; const v = a[s.q], l = list(v).map((x) => x.toLowerCase()), w = String(s.v ?? '').toLowerCase()
  return s.op === 'filled' ? !empty(v) : s.op === 'empty' ? empty(v) : s.op === 'is' ? l.includes(w) : s.op === 'not' ? !l.includes(w) : s.op === 'more' ? !empty(v) && num(v) > num(s.v) : !empty(v) && num(v) < num(s.v)
}
/** In a team preview every question can be looked at, so one that waits for an answer nobody gave yet is shown as well. */
export const meets = (i: Item, a: Answers, every = false) => shown(i, a) || (every && !!i.show && empty(a[i.show.q]))
export type Page = { id: string; section: Item | null; items: Item[] }
export function pages(items: Item[]): Page[] { const out: Page[] = [{ id: 'start', section: null, items: [] }]; for (const i of items) if (i.type === 'section') out.push({ id: i.id, section: i, items: [] }); else out[out.length - 1]!.items.push(i); if (!out[0]!.items.length && out.length > 1) out.shift(); return out }
/** The page after this one. A choice that jumps to a section wins over the order of the pages. */
export function nextPage(P: Page[], at: number, a: Answers): number | null {
  const p = P[at]!; let to: string | undefined = p.section?.next; for (const i of p.items) if (i.go && ['select', 'dropdown', 'yesno', 'picture'].includes(i.type) && shown(i, a)) { const g = i.go[String(a[i.id] ?? '')] ?? (String(a[i.id] ?? '').startsWith(OTHER) ? i.go.Other : undefined); if (g && g !== 'next') to = g }
  if (to === 'submit') return null; if (to && to !== 'next') { const n = P.findIndex((x) => x.id === to); if (n > at) return n } return at + 1 < P.length ? at + 1 : null
}
/** The questions a person actually meets on their way through. Anything they skipped past does not count. */
export function route(items: Item[], a: Answers): Item[] { const P = pages(items), out: Item[] = []; let at: number | null = 0; while (at !== null) { out.push(...P[at]!.items.filter((i) => isQuestion(i) && shown(i, a))); at = nextPage(P, at, a) } return out }

/** One screen of a form: a question, with any text or picture that comes just before it. */
export type Step = { key: string; page: number; notes: Item[]; q: Item | null }
/** The screens somebody meets with the answers they have given so far, in order. */
export function steps(P: Page[], a: Answers, every = false): Step[] {
  const out: Step[] = []; let at: number | null = P.length ? 0 : null
  while (at !== null) { let notes: Item[] = []; for (const i of P[at]!.items) { if (!meets(i, a, every)) continue; if (!isQuestion(i)) notes.push(i); else { out.push({ key: i.id, page: at, notes, q: i }); notes = [] } } if (notes.length) out.push({ key: notes[0]!.id, page: at, notes, q: null }); at = nextPage(P, at, a) }
  return out
}
/** Whether an application is for assistant work. Another job, such as a driver, has no use for assistant skills or Approved VAs. */
export const forAssistant = (position?: string | null) => !position || /assistant/i.test(position)
/** A question about somebody else: their guarantor or a reference. Never taken for the applicant. */
export const aboutOther = (i: Item) => /\b(guarantor|referee|reference)s?\b/i.test(i.label)
/** A question about where to pay somebody. Its answers stay on the form's own pages: the Brain never reads them. */
export const aboutBank = (i: Pick<Item, 'label'>) => /\b(bank|account (name|number|no))\b/i.test(i.label)
/** How long a video may be, in words. */
export const lengthRule = (i: Item) => (i.least && i.secs ? `From ${i.least} to ${i.secs} seconds` : i.least ? `At least ${i.least} seconds` : i.secs ? `Up to ${i.secs} seconds` : '')
/** The question that asks for a picture of the person, never one that asks for an ID or for somebody else. */
export const shownFace = (i: Item) => i.type === 'file' && !aboutOther(i) && (i.kinds ?? []).length > 0 && i.kinds!.every((k) => k === 'picture') && /\b(face|selfie|headshot|passport photo|(photo|picture) of (you|yourself))\b/i.test(i.label) && !/\b(id|nin|licen[cs]e|slip)\b/i.test(i.label)

/** Checks one answer. Gives back the tidied answer, or a sentence saying what is wrong. */
export function read(i: Item, raw: Answer): { v?: Answer; error?: string } {
  const bad = (error: string) => ({ error }); if (empty(raw) || (i.type === 'consent' && raw !== 'Yes' && raw !== true)) return i.required ? bad(i.type === 'consent' ? 'Tick the box to continue.' : CHOICE.includes(i.type) ? 'Choose an answer.' : FILES.includes(i.type) ? 'Add a file.' : 'This question needs an answer.') : {}
  const opts = choicesOf(i), okOpt = (x: string) => opts.includes(x) || (!!i.other && x.startsWith(OTHER) && x.length > OTHER.length); let v: Answer = raw
  switch (i.type) {
    case 'text': case 'long': v = String(raw).trim().slice(0, i.type === 'long' ? 10_000 : 600); if (!v) return i.required ? bad('This question needs an answer.') : {}; break
    case 'email': v = String(raw).trim().toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v)) return bad('Enter a full email address.'); break
    case 'phone': v = String(raw).trim().slice(0, 40); if (v.replace(/\D/g, '').length < 7) return bad('Enter a full phone number.'); break
    case 'url': v = String(raw).trim().slice(0, 600); if (!/^https?:\/\//i.test(v)) v = 'https://' + v; if (!/^https?:\/\/[^\s/]+\.[^\s/]+/i.test(v)) return bad('Enter a web address, such as example.com.'); break
    case 'number': v = num(raw); if (!Number.isFinite(v)) return bad('Enter a number.'); if (i.min !== undefined && v < i.min) return bad(`Enter ${i.min} or more.`); if (i.max !== undefined && v > i.max) return bad(`Enter ${i.max} or less.`); break
    case 'scale': case 'rating': case 'slider': case 'nps': { v = num(raw); const [lo, hi] = range(i); if (!Number.isFinite(v) || v < lo || v > hi) return bad(`Choose from ${lo} to ${hi}.`); break }
    case 'date': v = String(raw); if (!/^\d{4}-\d\d-\d\d$/.test(v) || Number.isNaN(Date.parse(v))) return bad('Enter a real date.'); break
    case 'time': v = String(raw).slice(0, 5); if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) return bad('Enter a time.'); break
    case 'datetime': v = String(raw).slice(0, 16); if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v) || Number.isNaN(Date.parse(v))) return bad('Enter a date and a time.'); break
    case 'duration': v = String(raw); if (!/^\d{1,3}:[0-5]\d:[0-5]\d$/.test(v)) return bad('Enter hours, minutes and seconds.'); break
    case 'select': case 'dropdown': case 'yesno': case 'picture': case 'position': v = String(raw).slice(0, 400); if (!okOpt(v)) return bad('Choose one of the answers.'); break
    case 'multi': v = [...new Set(list(raw).map((x) => x.slice(0, 400)))]; if (!v.every(okOpt)) return bad('Choose from the answers shown.'); break
    case 'rank': v = list(raw); if (v.length !== opts.length || new Set(v).size !== v.length || !v.every((x: string) => opts.includes(x))) return bad('Put every item in order.'); break
    case 'grid': case 'checkgrid': { if (typeof raw !== 'object') return bad('Fill in the grid.'); const o: any = {}, used: string[] = []; for (const r of i.rows ?? []) { const x = list(raw[r]).filter((c) => opts.includes(c)); if (!x.length) { if (i.required) return bad(`Choose an answer for "${r}".`); continue } o[r] = i.type === 'grid' ? x[0] : x; used.push(...(i.type === 'grid' ? [x[0]!] : x)) } if (i.oneEach && new Set(used).size !== used.length) return bad('Each column can be chosen only once.'); if (empty(o)) return {}; v = o; break }
    case 'consent': v = 'Yes'; break
    case 'file': case 'voice': case 'sign': v = raw; break
  }
  const R = i.rule, l = Array.isArray(v) ? v.length : 0, t = String(v), A = num(R?.a ?? 0), B = num(R?.b ?? 0); if (R) { let ok = true, why = ''; switch (R.kind) { case 'num_gt': ok = num(v) > A; why = `Enter a number greater than ${R.a}.`; break; case 'num_lt': ok = num(v) < A; why = `Enter a number less than ${R.a}.`; break; case 'num_between': ok = num(v) >= A && num(v) <= B; why = `Enter a number from ${R.a} to ${R.b}.`; break; case 'num_whole': ok = Number.isInteger(num(v)); why = 'Enter a whole number.'; break; case 'has': ok = t.toLowerCase().includes(String(R.a ?? '').toLowerCase()); why = `The answer must contain "${R.a}".`; break; case 'hasnt': ok = !t.toLowerCase().includes(String(R.a ?? '').toLowerCase()); why = `The answer must not contain "${R.a}".`; break; case 'min_len': ok = t.length >= A; why = `Write at least ${R.a} characters.`; break; case 'max_len': ok = t.length <= A; why = `Write at most ${R.a} characters.`; break; case 'min_words': ok = t.split(/\s+/).filter(Boolean).length >= A; why = `Write at least ${R.a} words.`; break; case 'pattern': try { ok = new RegExp(`^(?:${String(R.a ?? '').slice(0, 200)})$`).test(t.slice(0, 500)) } catch { ok = true } why = 'Check the format of this answer.'; break; case 'pick_min': ok = l >= A; why = `Choose at least ${R.a}.`; break; case 'pick_max': ok = l <= A; why = `Choose at most ${R.a}.`; break; case 'pick_exact': ok = l === A; why = `Choose exactly ${R.a}.`; break } if (!ok) return bad(R.message || why) }
  return { v }
}
export const range = (i: Item): [number, number] => (i.type === 'nps' ? [0, 10] : i.type === 'rating' ? [1, i.max ?? 5] : i.type === 'slider' ? [i.min ?? 0, i.max ?? 100] : [i.min ?? 1, i.max ?? 5])
export const say = (v: Answer): string => (empty(v) ? '' : Array.isArray(v) ? v.map((x) => (typeof x === 'object' ? x.url ?? x.name : x)).join(', ') : typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k}: ${Array.isArray(x) ? x.join(', ') : x}`).join('; ') : String(v))

export type Mark = { got: number; of: number; right: boolean | null }
/** Marks a quiz. Questions without an answer key wait for a person to give the points. */
export function grade(items: Item[], a: Answers, given: Record<string, number> = {}) {
  const per: Record<string, Mark> = {}; let got = 0, of = 0, waiting = 0; for (const i of items) { if (!isQuestion(i) || !i.points) continue; const key = (i.correct ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean), v = list(a[i.id]).map((x) => x.trim().toLowerCase()); let right: boolean | null = null; if (key.length) right = i.type === 'multi' ? v.length === key.length && v.every((x) => key.includes(x)) : i.type === 'rank' ? v.join('|') === key.join('|') : v.length > 0 && key.includes(v[0]!); const g = given[i.id] !== undefined ? Math.min(i.points, Math.max(0, given[i.id]!)) : right ? i.points : 0; if (right === null && given[i.id] === undefined) waiting++; per[i.id] = { got: g, of: i.points, right: given[i.id] !== undefined ? g === i.points : right }; got += g; of += i.points } return { got, of, per, waiting }
}

let n = 0; const q = (type: ItemType, label: string, o: Partial<Item> = {}): Item => ({ id: `t${++n}`, type, label, required: !LAYOUT.includes(type), ...o })
/** Every question is compulsory unless somebody turned that off for it. */
export const compulsory = (i: Item): Item => (isQuestion(i) ? { ...i, required: i.required !== false } : i)
/** The application form Omira starts with, with the older list of questions turned into sections. */
/** Asked right after "Are you a graduate?", and only when the answer is yes. */
export const schoolAfter = (q: string, id: string): Item => ({ id, type: 'text', list: 'schools', label: 'Which school did you graduate from?', help: 'Search for it, or type the name if it is not in the list.', required: true, maps: 'school', show: { q, op: 'is', v: 'Yes' } })
export const APPLICATION: Item[] = (() => { const out: Item[] = []; let s = ''; for (const { section, ...x } of DEFAULT_QUESTIONS) { if (section && section !== s) { out.push({ id: 's_' + section.toLowerCase().replace(/\W+/g, '_'), type: 'section', label: section }); if (!s) out.push({ id: 'q_position', type: 'position', label: 'Which job are you applying for?', required: true, maps: 'position' }); s = section } out.push(x.id === 'q_voice' ? { ...x, type: 'voice', help: 'Press record and speak for about a minute, or attach a recording.' } : x.id === 'q_cv' ? { ...x, type: 'file', kinds: ['document'], files: 1 } : { ...x, type: x.type as ItemType }) } /* Every application asks which school a graduate went to. */ out.splice(out.findIndex((i) => i.id === 'q_edu') + 1, 0, { id: 'q_graduate', type: 'yesno', label: 'Are you a graduate?' }, schoolAfter('q_graduate', 'q_school')); return out.map((i) => (isQuestion(i) ? { ...i, required: true } : i)) })()
const AGREE = ['Strongly disagree', 'Disagree', 'Not sure', 'Agree', 'Strongly agree']
const NG_BANKS = ['Access Bank', 'Ecobank', 'FCMB', 'Fidelity Bank', 'First Bank', 'Globus Bank', 'GTBank', 'Jaiz Bank', 'Keystone Bank', 'Kuda', 'Lotus Bank', 'Moniepoint', 'OPay', 'PalmPay', 'Parallex Bank', 'Polaris Bank', 'PremiumTrust Bank', 'Providus Bank', 'Stanbic IBTC Bank', 'Standard Chartered Bank', 'Sterling Bank', 'TAJBank', 'UBA', 'Union Bank', 'Unity Bank', 'Wema Bank (ALAT)', 'Zenith Bank']
export type Template = { key: string; name: string; about: string; kind: 'application' | 'form'; title: string; intro: string; items: Item[]; settings?: Settings }
export const TEMPLATES: Template[] = [
  { key: 'blank', name: 'Blank form', about: 'Start from nothing.', kind: 'form', title: 'Untitled form', intro: '', items: [{ id: 'q1', type: 'select', label: 'Untitled question', options: ['Option 1'], required: true }] },
  { key: 'application', name: 'Job application', about: 'Feeds Applications, with CV and voice note.', kind: 'application', title: 'Work with Omira Staffing', intro: 'We match virtual assistants in Nigeria with businesses in the United States. Tell us about yourself. It takes about ten minutes.', items: APPLICATION, settings: { progress: true, thanks: 'Thank you. Your application is in. We read every one, and we will contact you by email or phone if there is a match.' } },
  { key: 'skills', name: 'Skills test', about: 'A quiz that marks itself.', kind: 'form', title: 'Virtual assistant skills test', intro: 'Answer on your own, without help. You can take it once.', settings: { quiz: true, release: 'later', once: true, email: true, progress: true, pass: 70 }, items: [q('text', 'Full name'), q('select', 'A client emails you an angry complaint. What do you do first?', { options: ['Ignore it until tomorrow', 'Reply calmly, confirm what happened and tell your manager', 'Explain why it was not your fault', 'Forward it without a note'], correct: ['Reply calmly, confirm what happened and tell your manager'], points: 2 }), q('select', 'It is 10:00 AM in New York in January. What time is it in Lagos?', { options: ['2:00 PM', '3:00 PM', '4:00 PM', '5:00 PM'], correct: ['4:00 PM'], points: 2 }), q('multi', 'Which of these belong in a call note?', { options: ['Who you spoke to', 'What they asked for', 'Your opinion of their voice', 'When to call back'], correct: ['Who you spoke to', 'What they asked for', 'When to call back'], points: 2 }), q('long', 'Write a short, friendly email asking a client for a missing invoice.', { points: 4 })] },
  { key: 'prayer', name: 'Prayer submission', about: 'Prayer videos for review, with who referred them and where to pay them.', kind: 'form', title: 'Mirola Prayer and Appreciation Initiative', settings: { progress: true, another: true, thanks: 'Thank you. Your prayer has been received. We review prayers every Saturday, so please be patient. Payment is made only after your prayer is approved.' },
    intro: 'Thank you for taking part in the Mirola Prayer and Appreciation Initiative. Use this form to send in your prayer video for review and approval.\n\nWhat you earn:\n- ₦1,000 for each approved prayer\n- ₦750 for every person you refer who sends in an approved prayer\n\nYour video must:\n- Be 30 seconds to 1 minute long\n- Include thanksgiving to God for Mirola Enterprises Nigeria\n- Show you clean, neat and presentable\n- Be clear and well lit, with nothing blurry or in the way\n- Have clear sound, so we can hear every word\n\nPrayers that do not follow these guidelines will not be approved or paid.\n\nWe review prayers every Saturday, so please be patient. If you sent in a prayer before and it was never posted, the instructions were not followed correctly. Feel free to send in a new one.',
    items: [
      { id: 'pr_s_you', type: 'section', label: 'About you' }, { id: 'pr_name', type: 'text', label: 'Full Name', required: true, maps: 'name' }, { id: 'pr_gender', type: 'select', label: 'Gender', options: ['Male', 'Female'], required: true, maps: 'gender' }, { id: 'pr_email', type: 'email', label: 'Email address', required: true, maps: 'email' }, { id: 'pr_whatsapp', type: 'phone', label: 'WhatsApp #', required: true, maps: 'whatsapp' },
      { id: 'pr_s_ref', type: 'section', label: 'Who referred you' }, { id: 'pr_referred', type: 'yesno', label: 'Were you referred by someone?', required: true }, { id: 'pr_ref_name', type: 'text', label: 'What is the full name of the person who referred you?', required: true, show: { q: 'pr_referred', op: 'is', v: 'Yes' } }, { id: 'pr_ref_phone', type: 'phone', label: 'What is the phone number of the person who referred you?', required: true, show: { q: 'pr_referred', op: 'is', v: 'Yes' } },
      { id: 'pr_s_pay', type: 'section', label: 'Where we pay you' }, { id: 'pr_bank', type: 'dropdown', label: 'Bank name', help: 'Choose Other if your bank is not in the list.', required: true, other: true, options: NG_BANKS }, { id: 'pr_acc_name', type: 'text', label: 'Account name', help: 'Write it exactly as it shows at your bank.', required: true }, { id: 'pr_acc_no', type: 'text', label: 'Account number', help: 'All 10 digits.', required: true, rule: { kind: 'pattern', a: '^\\d{10}$', message: 'Enter all 10 digits of your account number, with no spaces.' } },
      { id: 'pr_last', type: 'section', label: 'Last step: your prayer video', help: 'You have answered every question. Now attach your prayer video below.', after: true },
      { id: 'pr_time', type: 'note', label: '30 seconds to 1 minute', help: 'A shorter or longer video cannot be sent in.', loud: true }, { id: 'pr_thanks', type: 'note', label: 'Thank God for Mirola Enterprises Nigeria', help: 'Your prayer must include thanksgiving to God for Mirola Enterprises Nigeria.', loud: true }, { id: 'pr_loud', type: 'note', label: 'Speak loud and clear', help: 'We must hear every word. Record in a quiet place, and play it back before you send it.', loud: true },
      { id: 'pr_how', type: 'note', label: 'What your video must look like', help: '- Look clean, neat and presentable.\n- Record in a bright place, so we can see you easily.\n- Make sure nothing is blurry or blocking the camera.' }, { id: 'pr_more', type: 'note', label: 'You can add more', help: 'Other prayer points are allowed, as long as they are respectful and appropriate.' },
      { id: 'pr_video', type: 'file', label: 'Attach your prayer video', required: true, files: 1, mb: 300, least: 30, secs: 60, kinds: ['video'] }, { id: 'pr_ok_pay', type: 'consent', label: 'Payment', options: ['I understand that payment is made only after my prayer is reviewed and approved.'], required: true }, { id: 'pr_ok_use', type: 'consent', label: 'Permission', options: ['I give Mirola Enterprises Nigeria permission to use my prayer video on its platforms.'], required: true },
    ] },
  { key: 'onboard', name: 'New client questions', about: 'What we need before an assistant starts.', kind: 'form', title: 'Getting started with Omira Staffing', intro: 'A few questions so your assistant can start well.', items: [q('text', 'Business name'), q('text', 'Your name'), q('email', 'Email address'), q('phone', 'Phone number'), q('multi', 'What should your assistant handle?', { options: SKILLS.slice(0, 11), other: true }), q('multi', 'Which days do you need them?', { options: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] }), q('time', 'What time should they start?'), q('time', 'What time should they finish?'), q('long', 'Which software do you use? Please do not write passwords here.'), q('date', 'When would you like to begin?')] },
  { key: 'happy', name: 'Client satisfaction', about: 'Find problems before a client leaves.', kind: 'form', title: 'How are we doing?', intro: 'Two minutes. Your answers go straight to the people who can fix things.', items: [q('text', 'Business name'), q('nps', 'How likely are you to recommend Omira Staffing to another business owner?', { low: 'Not likely', high: 'Very likely' }), q('grid', 'How is your assistant doing?', { rows: ['Quality of work', 'Speed', 'Communication', 'Being on time'], options: ['Poor', 'Fair', 'Good', 'Excellent'] }), q('rating', 'Overall, how happy are you?', { icon: 'star', max: 5 }), q('long', 'What is one thing we should do better?'), q('yesno', 'Would you like a call from us?')] },
  { key: 'team', name: 'Team feedback', about: 'Hear how assistants feel.', kind: 'form', title: 'How is work going?', intro: 'Be honest. This helps us support you.', items: [q('scale', 'How are you feeling about work this month?', { min: 1, max: 5, low: 'Struggling', high: 'Great' }), q('grid', 'How much do you agree?', { rows: ['I know what is expected of me', 'I get help when I ask', 'My workload is fair', 'My client treats me with respect'], options: AGREE }), q('long', 'What is the hardest part of your work?'), q('long', 'What should we change?')] },
  { key: 'contact', name: 'Contact us', about: 'Name, contact details and a message.', kind: 'form', title: 'Contact Omira Staffing', intro: '', items: [q('text', 'Your name'), q('email', 'Email address'), q('phone', 'Phone number'), q('long', 'How can we help?')] },
  { key: 'event', name: 'Event sign-up', about: 'For trainings and community events.', kind: 'form', title: 'Save your place', intro: '', items: [q('text', 'Full name'), q('email', 'Email address'), q('phone', 'WhatsApp number'), q('select', 'Can you come?', { options: ['Yes, I will be there', 'Maybe', 'No, I cannot come'] }), q('text', 'Who are you bringing? Write "nobody" if you are coming alone.')] },
]
