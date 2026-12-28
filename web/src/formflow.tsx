// A form as people meet it: one question at a time, and a card beside it that fills itself in with what they say.
// For a job application the card is a badge on a strap, with their name, picture and a few facts. For every other form it is a slip with their latest answers.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Check, CornerDownLeft, UserRound } from 'lucide-react'
import { empty, minutes, read, say, shownFace, steps, type Answers, type Item, type Page, type Step } from '../../shared/forms.ts'
import { day, num } from './lib.ts'
import { Block, Question } from './publicform.tsx'

type Files = Record<string, File[]>
const nameOf = (items: Item[], A: Answers, app: boolean) => { const i = app ? items.find((x) => x.maps === 'name') : undefined; return i ? say(A[i.id]).trim() : '' }
const reply = (i: Item, A: Answers, files: Files) => (files[i.id]?.length ? files[i.id]!.map((x) => (['voice', 'sign'].includes(i.type) ? (i.type === 'sign' ? 'Signed' : 'Recorded') : x.name)).join(', ') : i.type === 'date' && !empty(A[i.id]) ? day(A[i.id]) : say(A[i.id]).replace(/^Other: $/, 'Other'))

export function Card({ f, A, files, done, of, sent, live = true }: { f: any; A: Answers; files: Files; done: number; of: number; sent?: string; live?: boolean }) {
  const items = f.items as Item[], app = f.kind === 'application', name = nameOf(items, A, app), face = items.find(shownFace), pic = face ? files[face.id]?.[0] : undefined, src = useMemo(() => (pic && /^image\/(png|jpe?g|webp|gif)$/.test(pic.type) ? URL.createObjectURL(pic) : ''), [pic]); useEffect(() => () => { if (src) URL.revokeObjectURL(src) }, [src])
  const find = (re: RegExp, m?: string) => items.find((i) => (m ? i.maps === m : re.test(i.label)) && ['text', 'number', 'select', 'dropdown', 'yesno'].includes(i.type)), years = find(/years? of experience/i), facts = ([['Lives in', find(/x/, 'state')], ['Experience', years], ['Can start', find(/how soon|when can you start/i)]] as [string, Item | undefined][]).filter((x): x is [string, Item] => !!x[1])
  const said = (i: Item) => { const v = say(A[i.id]).trim(); return i === years && /^\d{1,2}$/.test(v) ? `${v} ${v === '1' ? 'year' : 'years'}` : v }, latest = items.filter((i) => reply(i, A, files)).slice(-4), pct = of ? Math.min(1, done / of) : 0
  // The card swings a little each time something new is written on it.
  const mark = app ? [name, src, ...facts.map(([, i]) => said(i))].filter(Boolean).length : done
  return <div className={`fl-card ${app ? 'fl-badge' : 'fl-slip'} ${mark && live ? (mark % 2 ? 'sway-a' : 'sway-b') : ''}`} aria-hidden={live || undefined}>
    {app && <span className="fl-strap" />}
    <div className="fl-paper">
      <div className="fl-band"><img src="/naijomi-logo-white.svg" alt="" width={1280} height={447} />{app && <b>Applicant</b>}</div>
      {app ? <><div className="fl-face">{src ? <img src={src} alt="" /> : name ? <span>{name.split(/\s+/).slice(0, 2).map((x) => x[0]!.toUpperCase()).join('')}</span> : <UserRound size={54} strokeWidth={1.4} />}</div><p className={`fl-name ${name ? '' : 'blank'}`}>{name || 'Your name'}</p>
        {facts.length > 0 && <dl>{facts.map(([k, i]) => <div key={k}><dt>{k}</dt><dd className={said(i) ? 'in-ink' : 'blank'}>{said(i)}</dd></div>)}</dl>}</>
        : <><p className="fl-name">{f.title}</p>{latest.length > 0 && <dl className="long">{latest.map((i) => <div key={i.id}><dt>{i.label}</dt><dd className="in-ink">{reply(i, A, files)}</dd></div>)}</dl>}</>}
      {sent ? <div className="fl-stamp"><b>Received</b><span>{sent}</span></div> : <div className="fl-count"><div className="fl-meter"><i style={{ transform: `scaleX(${pct})` }} /></div><small>{num(done)} of {num(of)} answered</small></div>}
    </div>
  </div>
}

type P = {
  f: any; P: Page[]; A: Answers; files: Files; order: Record<string, string[]>; email: string; setEmail: (v: string) => void; put: (id: string, v: any) => void; putFiles: (id: string, l: File[]) => void
  busy: boolean; send: () => void; onPage: (n: number) => void; kept: boolean; restart: () => void; preview: boolean; editing: boolean; trap: string; setTrap: (v: string) => void; style: CSSProperties; light: boolean; done?: ReactNode; foot: ReactNode
}
const TAP = ['select', 'yesno', 'picture', 'scale', 'nps', 'rating'], OPEN = ['note', 'image', 'video']
export function Flow(x: P) {
  const { f, A, files, editing } = x, app = f.kind === 'application', mail = !!f.settings.email, all: Answers = { ...A, ...Object.fromEntries(Object.entries(files).filter(([, l]) => l.length).map(([k, l]) => [k, l.map((y) => ({ name: y.name }))])) }
  const L: Step[] = [...(mail ? [{ key: 'your-email', page: 0, notes: [], q: null }] : []), ...steps(x.P, all)], badMail = mail && !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(x.email.trim()) ? 'Enter your email address.' : undefined
  const wrongOf = (s: Step) => (s.key === 'your-email' ? badMail : s.q ? read(s.q, all[s.q.id]).error : undefined), asks = L.filter((s) => s.q || s.key === 'your-email'), done = asks.filter((s) => (s.key === 'your-email' ? !badMail : !empty(all[s.q!.id]))).length
  const [cur, setCur] = useState<string>(editing ? 'check' : 'start'), [wrong, setWrong] = useState(''), [checked, setChecked] = useState(editing), depth = useRef(0), box = useRef<HTMLDivElement>(null), tap = useRef(0), first = useRef(true)
  const at = L.findIndex((s) => s.key === cur), s = L[at], place = s ? asks.indexOf(s) + 1 : 0, chapters = x.P.filter((p) => p.items.length), page = s ? x.P[s.page] : undefined, last = useRef(at); if (at >= 0) last.current = at
  // An answer can take the question they were on away. They carry on from the same place.
  useEffect(() => { if (at < 0 && !['start', 'check'].includes(cur)) setCur(L[Math.min(last.current, L.length - 1)]?.key ?? 'check') }, [at, cur])
  const to = (k: string) => { setWrong(''); if (k === cur) return; depth.current++; history.pushState({ ...history.state, step: k }, ''); setCur(k); const n = L.find((y) => y.key === k); if (n) x.onPage(n.page) }
  const back = () => { setWrong(''); if (depth.current > 0) history.back(); else setCur(at > 0 ? L[at - 1]!.key : cur === 'check' && L.length ? L[L.length - 1]!.key : 'start') }
  useEffect(() => { const r = document.documentElement.style; r.setProperty('--flow-back', (x.style as any)['--fc']); return () => { r.removeProperty('--flow-back') } }, [])
  useEffect(() => { history.replaceState({ ...history.state, step: cur }, ''); const f = () => { const k = history.state?.step; if (k) { depth.current = Math.max(0, depth.current - 1); setWrong(''); setCur(k) } }; addEventListener('popstate', f); return () => removeEventListener('popstate', f) }, [])
  useEffect(() => { if (first.current) { first.current = false; return } scrollTo(0, 0); const b = box.current, i = b?.querySelector<HTMLElement>('input.in, textarea.in, select.in'); (i ?? b?.querySelector<HTMLElement>('[data-head]'))?.focus({ preventScroll: true }) }, [cur, !!x.done])
  const next = () => { if (!s) return; const w = wrongOf(s); if (w) { setWrong(w); box.current?.querySelector<HTMLElement>('input, textarea, select')?.focus({ preventScroll: true }); return } if (checked) { const more = L.find((y) => wrongOf(y)); to(more ? more.key : 'check'); return } if (at + 1 < L.length) to(L[at + 1]!.key); else { setChecked(true); to('check') } }
  const latest = useRef(next), here = useRef(cur); latest.current = next; here.current = cur
  // A tap on one choice is enough to move on. Arrow keys only move the choice, so nobody is carried away while reading.
  const choose = (i: Item, v: any) => { setWrong(''); x.put(i.id, v); if (Date.now() - tap.current < 900 && TAP.includes(i.type) && !empty(v) && !String(v).startsWith('Other: ')) { const k = cur; setTimeout(() => { if (here.current === k) latest.current() }, 380) } }
  const keys = (e: React.KeyboardEvent) => { const el = e.target as HTMLElement, typing = el.matches('input:not([type=radio]):not([type=checkbox]), textarea, select'); if (e.key === 'Enter' && el.matches('textarea') && (e.ctrlKey || e.metaKey)) { e.preventDefault(); next(); return } if (typing || e.ctrlKey || e.metaKey || e.altKey || !s?.q || !['select', 'yesno', 'multi', 'picture'].includes(s.q.type) || !/^[1-9]$/.test(e.key)) return; const b = box.current?.querySelectorAll<HTMLElement>('.pick input[type=radio], .pick input[type=checkbox]')[Number(e.key) - 1]; if (b) { e.preventDefault(); tap.current = Date.now(); b.click(); b.focus() } }
  const need = (f.items as Item[]).filter((i) => i.type === 'file' && i.required && !i.show).map((i) => i.label.replace(/^(please )?(attach|upload|add) /i, '').replace(/[.?]$/, '').replace(/^./, (c) => c.toUpperCase())), mins = minutes(f.items), name = nameOf(f.items, A, app), stop = L.find((y) => wrongOf(y)), begun = done > 0 && !editing
  const card = <Card f={f} A={A} files={files} done={done} of={asks.length} sent={x.done ? day(new Date().toISOString().slice(0, 10)) : undefined} live={!x.done} />
  const top = <header className="fl-top"><img src={x.light ? '/naijomi-logo.svg' : '/naijomi-logo-white.svg'} alt="Naijomi. The Opportunities Are Endless" width={1280} height={447} />{s && !x.done && <p>{page?.section?.label && <b>{page.section.label}</b>}{f.settings.progress !== false && place > 0 && <span>{num(place)} of {num(asks.length)}</span>}</p>}</header>
  const bar = f.settings.progress !== false && !x.done && cur !== 'start' && <div className="fl-bar" role="progressbar" aria-label="How far along you are" aria-valuemin={0} aria-valuemax={asks.length} aria-valuenow={done}>{chapters.map((p) => { const own = asks.filter((y) => x.P[y.page] === p), got = own.filter((y) => (y.key === 'your-email' ? !badMail : !empty(all[y.q!.id]))).length; return <span key={p.id} style={{ flexGrow: Math.max(1, p.items.length) }}><i style={{ transform: `scaleX(${own.length ? got / own.length : 0})` }} /></span> })}</div>
  return <div className={`flow ${x.light ? 'light' : ''} ${x.done ? 'fl-sent' : cur === 'start' ? 'fl-cover' : cur === 'check' ? 'fl-check' : 'fl-ask'}`} style={x.style} onPointerDown={() => { tap.current = Date.now() }} onKeyDown={x.done ? undefined : keys}>
    {top}{bar}
    <main className="fl-main"><div className="fl-stage" ref={box} key={x.done ? 'done' : cur}>
      {x.preview && !x.done && <p className="fl-note">Preview. Answers are not sent.</p>}
      {x.done ? x.done : cur === 'start' ? <>
        <h1 data-head tabIndex={-1}>{f.title}</h1>
        <p className="fl-facts"><span>{num(asks.length)} {asks.length === 1 ? 'question' : 'questions'}</span><span>About {num(mins)} {mins === 1 ? 'minute' : 'minutes'}</span></p>
        {x.kept && begun && <p className="fl-lead">Welcome back{name ? `, ${name}` : ''}. Your answers on this device were kept.{need.length ? ' Files have to be added again.' : ''}</p>}
        <div className="fl-acts"><button type="button" className="fl-go" onClick={() => to(begun ? (stop?.key ?? 'check') : L[0]?.key ?? 'check')}>{begun ? 'Carry on' : 'Start'}<ArrowRight size={20} /></button>{begun && <button type="button" className="fl-plain" onClick={x.restart}>Start again</button>}</div>
        {need.length > 0 && <div className="fl-need"><h2>Have these ready</h2><ul>{need.map((n) => <li key={n}>{n}</li>)}</ul></div>}
        {f.intro && <p className="fl-intro pre">{f.intro}</p>}
      </> : cur === 'check' ? <>
        <h1 data-head tabIndex={-1}>{stop ? 'Almost there' : 'Check your answers'}</h1><p className="fl-lead">{stop ? 'One or more questions still need an answer.' : 'Press Change beside anything that is not right.'}</p>
        <ul className="fl-list">{asks.map((y) => { const w = wrongOf(y), v = y.q ? reply(y.q, A, files) || (y.q && !empty(all[y.q.id]) ? say(all[y.q.id]) : '') : x.email; return <li key={y.key} className={w ? 'miss' : ''}><div><span>{y.q ? y.q.label : 'Your email'}</span><b className="pre">{w && !v ? 'No answer yet' : v || 'Skipped'}</b></div><button type="button" className="fl-plain" aria-label={`Change: ${y.q ? y.q.label : 'Your email'}`} onClick={() => { setChecked(true); to(y.key) }}>{w ? 'Answer' : 'Change'}</button></li> })}</ul>
        <div className="fl-acts"><button type="button" className="fl-go" disabled={x.busy} onClick={() => (stop ? to(stop.key) : x.send())}>{x.busy ? 'Sending' : stop ? 'Finish the questions' : editing ? 'Save my answers' : app ? 'Send application' : 'Send'}{stop ? <ArrowRight size={20} /> : <Check size={20} />}</button><button type="button" className="fl-plain" onClick={back}><ArrowLeft size={18} />Back</button></div>
      </> : s ? <form noValidate onSubmit={(e) => { e.preventDefault(); next() }}>
        {page?.section?.help && L.findIndex((y) => y.page === s.page) === at && <p className="fl-lead pre">{page.section.help}</p>}
        {s.notes.map((i) => <Block key={i.id} i={i} slug={f.slug} />)}
        {s.key === 'your-email' ? <div className="q"><label className="lab" htmlFor="q-email">Your email</label><div className="fl-body"><input id="q-email" className="in" type="email" autoComplete="email" value={x.email} aria-invalid={!!wrong} onChange={(e) => { setWrong(''); x.setEmail(e.target.value) }} /></div>{wrong && <p className="fl-wrong" role="alert">{wrong}</p>}</div>
          : s.q ? <Question i={s.q} value={A[s.q.id]} onChange={(v) => choose(s.q!, v)} wrong={wrong || undefined} slug={f.slug} positions={f.positions} order={x.order[s.q.id]} files={files[s.q.id]} onFiles={(l) => { setWrong(''); x.putFiles(s.q!.id, l) }} /> : <span data-head tabIndex={-1} />}
        <div className="fl-acts"><button type="submit" className="fl-go">{checked ? 'Back to my answers' : at + 1 < L.length ? s.q && !s.q.required && empty(all[s.q.id]) ? 'Skip' : 'Next' : 'Check answers'}<ArrowRight size={20} /></button><button type="button" className="fl-plain" onClick={back}><ArrowLeft size={18} />Back</button>{s.q && <span className="fl-key">{s.q.type === 'long' ? 'Ctrl + Enter' : <>Enter <CornerDownLeft size={14} /></>}</span>}</div>
      </form> : null}
      <div className="sr" aria-hidden><label>Leave this empty<input tabIndex={-1} autoComplete="off" value={x.trap} onChange={(e) => x.setTrap(e.target.value)} /></label></div>
    </div><aside className="fl-side">{card}</aside></main>
    <footer className="fl-foot">{x.foot}</footer>
  </div>
}
/** A small picture of a file they chose, so they can see it is the right one. */
export function Thumb({ file }: { file: File }) { const src = useMemo(() => (/^image\/(png|jpe?g|webp|gif)$/.test(file.type) ? URL.createObjectURL(file) : ''), [file]); useEffect(() => () => { if (src) URL.revokeObjectURL(src) }, [src]); return src ? <img className="fl-thumb" src={src} alt="" /> : null }
