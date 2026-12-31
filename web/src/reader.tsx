// Reading one application or one form answer: the person on the left, their answers in clear groups on the right.
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { BookUser, Check as Yes, ChevronLeft, ChevronRight, ExternalLink, FileText, IdCard, ListOrdered, MonitorCheck, Quote, ScanFace, Shapes, TriangleAlert, UserRound, X as No, BriefcaseBusiness, Paperclip, type LucideIcon } from 'lucide-react'
import { FILES, aboutOther, say, type Item } from '../../shared/forms.ts'
import { can, day, num, oops, size, when } from './lib.ts'
import { A, Avatar, Button, Pick, Seg, Tag } from './ui.tsx'
import { LoudVideo } from './loudvideo.tsx'
import { RatingCard } from './rating.tsx'

// ---------- moving from one to the next ----------
type Mark = { q?: string; y: number; end?: boolean; top: number }
type Place = { body?: Mark; side?: Mark; stop?: () => void }
const reading = () => { const body = document.querySelector<HTMLElement>('.full-page[open] > .lay > .body'), side = body?.querySelector<HTMLElement>('.reader > aside'); return { body, side: side && getComputedStyle(side).overflowY === 'auto' ? side : null } }
const marks = (box: HTMLElement, not?: HTMLElement | null) => [...box.querySelectorAll<HTMLElement>('[data-q]')].filter((e) => !not?.contains(e) && e.getClientRects().length)
/** Where somebody is reading: the question nearest the middle of the screen, and how far down the screen it stands. Nothing moved since the last step: still the same question, so ten steps never drift. */
function markOf(box: HTMLElement | null | undefined, was?: Mark, not?: HTMLElement | null): Mark | undefined {
  if (!box) return was; const L = marks(box, not), top = box.scrollTop; if (was && (!L.length || Math.abs(top - was.top) <= 2)) return was
  if (top < 24) return { y: 0, top }; if (box.scrollHeight - box.clientHeight - top <= 8) return { y: 0, end: true, top }
  const b = box.getBoundingClientRect(), mid = b.top + b.height / 2, far = (e: HTMLElement) => { const r = e.getBoundingClientRect(); return r.top > mid ? r.top - mid : r.bottom < mid ? mid - r.bottom : 0 }, e = L.sort((x, y) => far(x) - far(y))[0]
  // A long answer that began above the screen: the next one starts at its beginning.
  return { q: e?.dataset.q, y: e ? Math.max(14, e.getBoundingClientRect().top - b.top) : 0, top }
}
/** Puts the same question back in the same place. False while it is not on the screen yet. */
function putBack(box: HTMLElement | null | undefined, m?: Mark, not?: HTMLElement | null) {
  if (!m) return true; if (!box) return false; const L = marks(box, not); if (!L.length) return false; const e = m.q ? L.find((x) => x.dataset.q === m.q) : undefined
  const to = m.end ? box.scrollHeight : e ? box.scrollTop + e.getBoundingClientRect().top - box.getBoundingClientRect().top - m.y : m.top; if (Math.abs(to - box.scrollTop) > 1) box.scrollTo({ top: to, behavior: 'instant' }); m.top = box.scrollTop; return true
}
/** Remembers the place, and keeps it while the next one loads. It lets go as soon as somebody scrolls. */
function holdPlace(p: Place) {
  p.stop?.(); const now = reading(); p.side = markOf(now.side, p.side); p.body = markOf(now.body, p.body, now.side); const began = performance.now(); let since = 0, frame = 0, tall = -1, stood = 0
  const keys = /^(Page(Up|Down)|Home|End|Arrow(Up|Down)| )$/, moved = (e: Event) => { if ((e.target as Element)?.closest?.('.full-page .body')) stop() }, key = (e: KeyboardEvent) => { if (keys.test(e.key)) stop() }
  const stop = () => { cancelAnimationFrame(frame); for (const t of ['wheel', 'touchmove', 'pointerdown']) removeEventListener(t, moved, true); removeEventListener('keydown', key, true); p.stop = undefined }
  const step = (t: number) => { const { body, side } = reading(); if (body && tall === body.scrollHeight && Math.abs(body.scrollTop - stood) > 1) return stop(); const a = putBack(body, p.body, side), b = !side || putBack(side, p.side); tall = body?.scrollHeight ?? -1; stood = body?.scrollTop ?? 0; if (!a || !b) since = 0; else since ||= t; if ((since && t - since > 1500) || t - began > 20_000) return stop(); frame = requestAnimationFrame(step) }
  for (const t of ['wheel', 'touchmove', 'pointerdown']) addEventListener(t, moved, { capture: true, passive: true }); addEventListener('keydown', key, true); p.stop = stop; frame = requestAnimationFrame(step)
}
export type Steps = { at: number; total: number; prev?: () => void; next?: () => void }
/** Steps through a list, page after page. When a decision takes somebody out of the list, "next" is whoever took their place. */
export function useSteps(o: { on: boolean; rows: any[]; id?: string; page: number; size: number; total: number; more: boolean; open: (id: string, page?: number) => void; read: (page: number) => Promise<any[]> }): Steps | undefined {
  const last = useRef(-1), busy = useRef(false), place = useRef<Place>({}), i = o.rows.findIndex((r) => r.id === o.id); useEffect(() => { if (!o.on) { last.current = -1; place.current.stop?.(); place.current = {} } else if (i >= 0) last.current = i }); useEffect(() => () => place.current.stop?.(), [])
  if (!o.on) return undefined; const gone = i < 0 && last.current >= 0, n = i >= 0 ? i + 1 : gone ? last.current : -1, p = i >= 0 ? i - 1 : gone ? last.current - 1 : -1, pages = Math.ceil(o.total / o.size)
  const show = (id: string, page?: number) => { holdPlace(place.current); o.open(id, page) }, turn = (page: number, end: boolean) => () => { if (busy.current) return; busy.current = true; o.read(page).then((L) => { const x = end ? L.at(-1) : L[0]; if (x) show(x.id, page) }, oops).finally(() => { busy.current = false }) }
  return { at: i >= 0 ? (o.page - 1) * o.size + i + 1 : 0, total: o.total, next: n < 0 ? undefined : o.rows[n] ? () => show(o.rows[n].id) : o.more && o.page < pages ? turn(o.page + 1, false) : undefined, prev: p >= 0 && o.rows[p] ? () => show(o.rows[p].id) : (i === 0 || gone) && o.more && o.page > 1 ? turn(o.page - 1, true) : undefined }
}
/** The left and right arrow keys, unless somebody is typing. */
export function useArrows(s?: Steps) { const r = useRef(s); r.current = s; useEffect(() => { const f = (e: KeyboardEvent) => { const t = e.target as HTMLElement; if (e.altKey || e.ctrlKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT|AUDIO|VIDEO)$/.test(t.tagName) || t.isContentEditable) return; const go = e.key === 'ArrowRight' ? r.current?.next : e.key === 'ArrowLeft' ? r.current?.prev : undefined; if (go) { e.preventDefault(); go() } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, []) }
export const StepBar = ({ steps: s }: { steps?: Steps }) => (s && (s.next || s.prev || s.at) ? <div className="steps"><span className="soft">{s.at ? `${num(s.at)} of ${num(s.total)}` : `${num(s.total)} left in this list`}</span><Button size="small" disabled={!s.prev} onClick={s.prev} aria-label="Previous" title="Left arrow key"><ChevronLeft size={17} /><span className="hide-s">Previous</span></Button><Button size="small" kind="main" disabled={!s.next} onClick={s.next} aria-label="Next" title="Right arrow key"><span className="hide-s">Next</span><ChevronRight size={17} /></Button></div> : null)

export const ReadPage = ({ side, tabs, children }: { side: ReactNode; tabs?: ReactNode; children: ReactNode }) => <div className="reader"><aside>{side}</aside><div className="read-main">{tabs}{children}</div></div>

/** Who they are, where they stand, and anything worth a second look. */
export function PersonSide({ row, sent, canEdit, busy, stages, set, extra }: { row: any; sent?: any; files: any[]; canEdit: boolean; busy: boolean; stages: readonly string[]; set: (o: any, said: string) => void; extra?: ReactNode }) {
  const quick = ([['Shortlisted', 'Shortlist'], ['Talent pool', 'Talent pool'], ['Rejected', 'Reject']] as const).filter(([k]) => k !== row.stage && !['Approved', 'Hired'].includes(row.stage) && (k !== 'Shortlisted' || !can('approved_vas', 3))), about = [row.gender, row.experience && `${row.experience === 'None yet' ? 'No experience yet' : `${row.experience} of experience`}`].filter(Boolean).join(', ')
  return <><section className="card person"><div className="row"><Avatar size="big" name={row.name} /><div className="grow"><b className="who">{row.age ? `${num(row.age)} years old` : 'Age not known'}</b><p>{[...new Set([row.city, row.state, row.country === 'Nigeria' && row.state ? null : row.country].filter(Boolean))].join(', ') || 'Place not known'}</p>{about && <p className="soft">{about}</p>}</div></div>
    <div className="stage-now"><span className="soft">Stage</span><Tag v={row.stage} /></div>{canEdit && <>{quick.length > 0 && <div className="quick">{quick.map(([k, t]) => <Button key={k} size="small" busy={busy} onClick={() => set({ stage: k }, `Moved to ${k}`)}>{t}</Button>)}</div>}<Pick small label="Change the stage" value={row.stage ?? ''} options={stages.filter((s) => s !== 'Approved' || row.stage === s)} onChange={(v) => set({ stage: v }, `Moved to ${v}`)} /></>}</section>
    {extra && <div className="stack person-extra">{extra}</div>}
    <RatingCard key={row.id} p={row} edit={canEdit} />
    {sent?.checks?.length > 0 && <section className="card watch"><h3><TriangleAlert size={17} />Worth checking</h3><ul>{sent.checks.map((x: string) => <li key={x}>{x}</li>)}</ul></section>}
    {sent?.again?.length > 0 && <section className="card"><h3>Also applied {sent.again.length === 1 ? 'one other time' : `${num(sent.again.length)} other times`}</h3><div className="list">{sent.again.map((x: any) => <A key={x.id} to={`/r/applicants/${x.id}`}><span className="grow">{day(x.at)}</span><Tag v={x.stage} /></A>)}</div></section>}</>
}

// ---------- the answers ----------
const none = (v: any) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length), drive = (u: any) => /^https:\/\/(drive|docs)\.google\.com\//.test(String(u))
const docIcon = (t: string): [LucideIcon, string | null] => (/\b(cv|resume|curriculum)\b/i.test(t) ? [FileText, 'CV'] : /\b(nin|licen[cs]e|passport|id card|identity)\b/i.test(t) ? [IdCard, 'ID'] : /\b(face|photo|picture|selfie|headshot)\b/i.test(t) ? [ScanFace, 'Photo'] : [Paperclip, null])
const isFilm = (i: Item, x: any) => !x.url && !!x.id && i.type === 'file' && (/^video\//.test(x.type ?? '') || /\.(mp4|mov)$/i.test(x.name ?? '') || (i.kinds?.length === 1 && i.kinds[0] === 'video'))
/** One answer, shown the way that suits it: a file opens, a number can be called, a recording plays. */
export function Answer({ i, v }: { i: Item; v: any }) {
  if (none(v)) return <span className="faint">No answer</span>
  if (FILES.includes(i.type) && !Array.isArray(v)) v = [{ name: i.label, url: String(v) }]
  if (FILES.includes(i.type)) return <div className="stack tight">{v.map((x: any) => (isFilm(i, x) ? <LoudVideo key={x.id} className="va-video" src={`/api/files/${x.id}`} aria-label={i.label} /> : x.url ? <a key={x.url} className="link" href={x.url} target="_blank" rel="noopener noreferrer">{drive(x.url) ? 'Open in Google Drive' : 'Open'}</a> : i.type === 'sign' ? <img key={x.id} src={`/api/files/${x.id}`} alt="Signature" className="signed" /> : i.type === 'voice' || /\.(mp3|m4a|wav|ogg|opus|webm|aac)$/i.test(x.name) ? <audio key={x.id} controls preload="none" src={`/api/files/${x.id}`} style={{ width: '100%' }} /> : <a key={x.id} className="link" href={`/api/files/${x.id}`} target="_blank" rel="noopener">{x.name} ({size(x.size)})</a>))}</div>
  const t = say(v), n = t.replace(/[^\d+]/g, ''); if (i.type === 'email' && /^\S+@\S+$/.test(t)) return <a className="link" href={`mailto:${t}`}>{t}</a>; if (i.type === 'phone' && n.length >= 8) return <a className="link" href={`tel:${n}`}>{t}</a>; if (/^https?:\/\/\S+$/.test(t)) return <a className="link" href={t} target="_blank" rel="noopener noreferrer">{t}</a>
  if (v && typeof v === 'object' && !Array.isArray(v)) return <dl className="pairs">{Object.entries(v).map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{Array.isArray(x) ? x.join(', ') : String(x)}</dd></div>)}</dl>; if (Array.isArray(v) && i.type !== 'rank') return <span className="chips">{v.map((x: any) => <Tag key={String(x)} tone="idle">{String(x)}</Tag>)}</span>; return <span className="pre">{t}</span>
}
const GROUPS: [string, string, LucideIcon][] = [['ready', 'Ready to work', MonitorCheck], ['work', 'Work and education', BriefcaseBusiness], ['words', 'In their own words', Quote], ['docs', 'Documents', Paperclip], ['ref', 'Reference', BookUser], ['about', 'About them', UserRound], ['more', 'Other answers', Shapes]]
const TOOLS = /\b(computer|laptop|internet|wi-?fi|smart ?phone|headset|power|electricity|generator|inverter)\b/i, NEED = /full[ -]?time|u\.?s\.? hours|night shift|weekends?/i
/** Which group a question belongs to. Every question lands in exactly one. */
function groupOf(i: Item, v: any) {
  const l = i.label; if (FILES.includes(i.type)) return 'docs'; if (aboutOther(i) || /\bvouch\b/i.test(l)) return 'ref'; if (i.type === 'long' || (['text', 'other'].includes(i.type) && say(v).length > 110)) return 'words'
  if (['computer', 'internet', 'power', 'us_hours', 'can_start'].includes(i.maps ?? '') || TOOLS.test(l) || NEED.test(l) || /how soon|when (can|could|will|would) you (start|begin|resume)|to start\b/i.test(l)) return 'ready'
  if (['experience', 'education', 'school', 'skills', 'position', 'pay_expected'].includes(i.maps ?? '') || /experience|employ|graduate|degree|school|youth service|nysc|educat|skill|job|salary|\bpay\b|worked/i.test(l)) return 'work'
  if (['name', 'birthday', 'gender', 'email', 'phone', 'whatsapp', 'address', 'city', 'state', 'country'].includes(i.maps ?? '') || ['email', 'phone'].includes(i.type) || /marital|married|children|telegram|birth|live in/i.test(l)) return 'about'; return 'more'
}
/** The answers. Applications are grouped by topic, unless their form has parts of its own; other forms keep their own order and sections. */
export function AnswerSheet({ x, files = [], apply, mark, film }: { x: any; files?: any[]; apply?: boolean; mark?: (i: Item) => ReactNode; /** What stands in the place of the intro video. */ film?: ReactNode }) {
  const parted = new Set(Object.values(x.parts ?? {})).size > 2, [by, setBy] = useState(() => (apply && !parted ? localStorage.getItem('reader.by') ?? 'topic' : 'form')), items: Item[] = film && x.film?.extra ? [...x.items, x.film.extra] : x.items, G: { k: string; title: string; icon: LucideIcon; items: Item[] }[] = []
  if (by === 'topic') for (const [k, title, icon] of GROUPS) { const L = items.filter((i) => groupOf(i, x.answers[i.id]) === k); if (L.length) G.push({ k, title, icon, items: L }) }
  if (by !== 'topic') for (const i of items) { const t = x.parts?.[i.id] ?? 'Their answers'; if (G.at(-1)?.title === t) G.at(-1)!.items.push(i); else G.push({ k: 'form' + G.length, title: t, icon: ListOrdered, items: [i] }) }
  const has = (i: Item) => x.answers[i.id], wordy = (i: Item) => i.type === 'long' || FILES.includes(i.type) || (has(i) && typeof has(i) === 'object' && !Array.isArray(has(i))) || say(has(i)).length > 110 || i.label.length > 130, no = new Map(items.map((i, n) => [i.id, n + 1]))
  const part = (g: (typeof G)[number]) => { if (g.k === 'docs') return <div className="docs">{g.items.map((i) => (film && i.id === x.film?.item ? <Fragment key={i.id}>{film}</Fragment> : <Doc key={i.id} i={i} v={has(i)} files={files} />))}</div>
    const ticks = g.k === 'ready' ? g.items.filter((i) => /^(yes|no)$/i.test(say(has(i)))) : [], rest = g.items.filter((i) => !ticks.includes(i)), L: Item[][] = []; for (const i of rest) if (!wordy(i) && L.length && !wordy(L.at(-1)![0]!)) L.at(-1)!.push(i); else L.push([i])
    return <>{ticks.length > 0 && <ul className="ready">{ticks.map((i) => { const ok = /^yes$/i.test(say(has(i))); return <li key={i.id} data-q={i.id} className={ok ? 'ok' : 'not'}>{ok ? <Yes size={18} /> : <No size={18} />}<span>{i.label}</span><b>{ok ? 'Yes' : 'No'}</b>{mark?.(i)}</li> })}</ul>}{L.map((l) => (wordy(l[0]!) ? <article key={l[0]!.id} data-q={l[0]!.id} className="said-it"><h3>{by !== 'topic' && <i>{no.get(l[0]!.id)}</i>}{l[0]!.label}</h3><div>{film && l[0]!.id === x.film?.item ? film : <Answer i={l[0]!} v={has(l[0]!)} />}</div>{mark?.(l[0]!)}</article> : <dl key={l[0]!.id} className="cells">{l.map((i) => <div key={i.id} data-q={i.id}><dt>{by !== 'topic' && <i>{no.get(i.id)}</i>}{i.label}</dt><dd><Answer i={i} v={has(i)} /></dd>{mark?.(i)}</div>)}</dl>))}</> }
  return <div className="sheet-read">{apply && <div className="row between wrap"><span className="soft">{num(x.items.length)} questions{x.seconds ? `, took ${Math.max(1, Math.round(x.seconds / 60))} min` : ''}</span><Seg label="Order of the answers" value={by} onChange={(v) => { setBy(v); if (!parted) localStorage.setItem('reader.by', v) }} options={[['topic', 'By topic'], ['form', 'In form order']]} /></div>}{G.map((g) => <section key={g.k} className="group"><header><span><g.icon size={18} /></span><h2>{g.title}</h2></header>{part(g)}</section>)}</div>
}
function Doc({ i, v, files }: { i: Item; v: any; files: any[] }) {
  const [I, short] = docIcon(i.label), L: any[] = none(v) ? [] : Array.isArray(v) ? v : [{ name: i.label, url: String(v) }], title = short ?? i.label; if (!L.length) return <div className="doc none" data-q={i.id}><I size={22} /><span><b>{title}</b><small>Not attached</small></span></div>
  return <>{L.map((x, n) => { const f = x.url ? null : files.find((y) => y.id === x.id) ?? x, t = L.length > 1 ? `${title} ${n + 1}` : title, pic = f && (/^image\//.test(f.type ?? '') || /\.(png|jpe?g|webp)$/i.test(f.name ?? '')); if (f && isFilm(i, f)) return <div key={f.id} data-q={i.id} className="doc play"><b>{/video/i.test(i.label) ? 'Video' : t}</b><LoudVideo className="va-video" src={`/api/files/${f.id}`} aria-label={i.label} /><a className="link" href={`/api/files/${f.id}?download=1`}>Download{f.size ? ` (${size(f.size)})` : ''}</a></div>; if (f && (i.type === 'voice' || /\.(mp3|m4a|wav|ogg|opus|webm|aac)$/i.test(f.name ?? ''))) return <div key={f.id} data-q={i.id} className="doc play"><b>{t}</b><audio controls preload="none" src={`/api/files/${f.id}`} /></div>
    return <a key={x.url ?? f.id} data-q={i.id} className="doc" title={i.label} href={x.url ?? `/api/files/${f.id}`} target="_blank" rel="noopener noreferrer">{pic ? <img src={`/api/files/${f.id}`} alt="" loading="lazy" /> : <I size={22} />}<span><b>{t}</b><small>{x.url ? (drive(x.url) ? 'Opens in Google Drive' : 'Opens in a new tab') : `${f.name}${f.size ? `, ${size(f.size)}` : ''}`}</small></span><ExternalLink size={16} /></a> })}</>
}
export const sentLine = (x: any) => [when(x.at), x.seconds ? `took ${Math.max(1, Math.round(x.seconds / 60))} min` : ''].filter(Boolean).join(', ')
