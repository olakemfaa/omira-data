// A form as people meet it: one question at a time, and a card beside it that fills itself in with what they say.
// For a job application the card is a badge on a strap, with their name, picture and a few facts. For every other form it is a slip with their latest answers.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Check, Clock, CornerDownLeft, Save, Share, UserRound } from 'lucide-react'
import { KEPT_HOURS, empty, read, say, shown, shownFace, steps, type Answers, type Item, type Page, type Step } from '../../shared/forms.ts'
import { copy, day, leavePreview, toast } from './lib.ts'
import { Block, Question, Rules } from './publicform.tsx'
import { Scene } from './formscene.tsx'
import { by, look, type Keeper, type Mine } from './formsave.ts'

type Files = Record<string, Mine[]>
const nameOf = (items: Item[], A: Answers, app: boolean) => { const i = app ? items.find((x) => x.maps === 'name') : undefined; return i ? say(A[i.id]).trim() : '' }
const reply = (i: Item, A: Answers, files: Files) => (files[i.id]?.length ? files[i.id]!.map((x) => (['voice', 'sign'].includes(i.type) ? (i.type === 'sign' ? 'Signed' : 'Recorded') : x.name)).join(', ') : i.type === 'date' && !empty(A[i.id]) ? day(A[i.id]) : say(A[i.id]).replace(/^Other: $/, 'Other'))

export function Card({ f, A, files, done, of, sent, live = true }: { f: any; A: Answers; files: Files; done: number; of: number; sent?: string; live?: boolean }) {
  const items = f.items as Item[], app = f.kind === 'application', name = nameOf(items, A, app), face = items.find(shownFace), pic = face ? files[face.id]?.[0] : undefined, [src, free] = useMemo(() => look(pic && /^image\/(png|jpe?g|webp|gif)$/.test(pic.type) ? pic : undefined), [pic]); useEffect(() => free, [src])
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
      {sent ? <div className="fl-stamp"><b>Received</b><span>{sent}</span></div> : <div className="fl-meter"><i style={{ transform: `scaleX(${pct})` }} /></div>}
    </div>
  </div>
}

type P = {
  f: any; P: Page[]; A: Answers; files: Files; order: Record<string, string[]>; email: string; setEmail: (v: string) => void; put: (id: string, v: any) => void; putFiles: (id: string, l: Mine[]) => void; keep: Keeper; /** Counts up when their time ran out. */ over: number
  busy: boolean; send: () => void; onPage: (n: number) => void; kept: boolean; restart: () => void; preview: boolean; /** The team going through a preview: nothing has to be answered. */ walk: boolean; editing: boolean; trap: string; setTrap: (v: string) => void; style: CSSProperties; light: boolean; done?: ReactNode; foot: ReactNode
}
/** Text with lines that start with a number or a dash, set as proper lists. */
export function Lines({ text }: { text: string }) {
  const out: ReactNode[] = []; let ul: string[] = []; const flush = () => { if (ul.length) { out.push(<ul key={out.length}>{ul.map((x) => <li key={x}>{x}</li>)}</ul>); ul = [] } }
  for (const l of text.split('\n').map((x) => x.trim()).filter(Boolean)) { const b = /^[-•]\s*(.+)$/.exec(l), n = /^(\d+)[.)]\s*(.+)$/.exec(l); if (b) ul.push(b[1]!); else { flush(); out.push(n ? <h3 key={out.length}><i>{n[1]}</i>{n[2]}</h3> : <p key={out.length}>{l}</p>) } } flush(); return <>{out}</>
}
/** Their time to come back, with a private link for finishing on another device. */
function Later({ keep, preview, onClose }: { keep: Keeper; preview: boolean; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), [state, setState] = useState<'wait' | 'ok' | 'bad'>(preview ? 'ok' : 'wait'); useEffect(() => { box.current?.showModal(); if (!preview) void keep.now().then(() => setState('ok'), () => setState('bad')) }, [])
  const link = keep.link(), can = typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches
  return <dialog ref={box} className="fl-box" aria-labelledby="fl-later" onClose={onClose} onClick={(e) => { if (e.target === box.current) box.current.close() }}><div><h2 id="fl-later">{state === 'wait' ? 'Saving your progress' : 'Your progress is saved'}</h2>
    <p>Come back before <b>{by(preview ? Date.now() + KEPT_HOURS * 36e5 : keep.until)}</b> to finish. After that your answers are deleted and you will have to start again.</p>
    {state === 'bad' ? <p>We could not reach the internet, so for now your answers are saved on this device only. Open this page here to carry on.</p> : <><p>Open this page again on this device, or use your private link to finish on another one. Anyone with the link can see your answers, so keep it to yourself.</p>{!preview && <div className="fl-box-acts">{can && <button type="button" className="fl-dark" disabled={state !== 'ok'} onClick={() => void navigator.share({ title: document.title, url: link }).catch(() => undefined)}><Share size={18} />Send myself the link</button>}<button type="button" className={can ? 'fl-ghost' : 'fl-dark'} disabled={state !== 'ok'} onClick={() => void copy(link, 'Link copied')}>Copy my link</button></div>}</>}
    <button type="button" className="fl-ghost" onClick={() => box.current?.close()}>Keep going now</button></div></dialog>
}
const onlyIf = (i: Item, items: Item[]) => { const q = `"${items.find((y) => y.id === i.show!.q)?.label ?? 'an earlier question'}"`; return i.show!.op === 'is' ? `People only see this question if they answer "${i.show!.v}" to ${q}.` : `People only see this question for some answers to ${q}.` }
const TAP = ['select', 'yesno', 'picture', 'scale', 'nps', 'rating'], OPEN = ['note', 'image', 'video']
export function Flow(x: P) {
  const { f, A, files, editing } = x, app = f.kind === 'application', mail = !!f.settings.email, all: Answers = { ...A, ...Object.fromEntries(Object.entries(files).filter(([, l]) => l.length).map(([k, l]) => [k, l.map((y) => ({ name: y.name }))])) }
  const every = steps(x.P, all, x.walk), isLate = (s: Step) => !!x.P[s.page]?.section?.after, late = every.filter(isLate), L: Step[] = [...(mail ? [{ key: 'your-email', page: 0, notes: [], q: null }] : []), ...every.filter((s) => !isLate(s))], badMail = mail && !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(x.email.trim()) ? 'Enter your email address.' : undefined
  const wrongOf = (s: Step) => (x.walk && (s.q ? empty(all[s.q.id]) : !x.email.trim()) ? undefined : s.key === 'your-email' ? badMail : s.q ? read(s.q, all[s.q.id]).error : undefined), asks = L.filter((s) => s.q || s.key === 'your-email'), done = asks.filter((s) => (s.key === 'your-email' ? !badMail : !empty(all[s.q!.id]))).length
  const [cur, setCur] = useState<string>(editing ? 'check' : 'start'), [wrong, setWrong] = useState(''), [checked, setChecked] = useState(editing), depth = useRef(0), box = useRef<HTMLDivElement>(null), tap = useRef(0), first = useRef(true), [later, setLater] = useState(false), [miss, setMiss] = useState<Record<string, string>>({})
  const at = L.findIndex((s) => s.key === cur), s = L[at], chapters = x.P.filter((p) => p.items.length && !p.section?.after), page = s ? x.P[s.page] : undefined, last = useRef(at); if (at >= 0) last.current = at
  // An answer can take the question they were on away. They carry on from the same place.
  useEffect(() => { if (at < 0 && !['start', 'check', 'late'].includes(cur)) setCur(L[Math.min(last.current, L.length - 1)]?.key ?? 'check') }, [at, cur])
  const to = (k: string) => { setWrong(''); if (k === cur) return; depth.current++; history.pushState({ ...history.state, step: k }, ''); setCur(k); const n = k === 'late' ? late[0] : L.find((y) => y.key === k); if (n) x.onPage(n.page) }
  const back = () => { setWrong(''); if (depth.current > 0) history.back(); else setCur(at > 0 ? L[at - 1]!.key : cur === 'check' && L.length ? L[L.length - 1]!.key : 'start') }
  useEffect(() => { const r = document.documentElement.style; r.setProperty('--flow-back', (x.style as any)['--fc']); return () => { r.removeProperty('--flow-back') } }, [])
  useEffect(() => { history.replaceState({ ...history.state, step: cur }, ''); const f = () => { const k = history.state?.step; if (k) { depth.current = Math.max(0, depth.current - 1); setWrong(''); setCur(k) } }; addEventListener('popstate', f); return () => removeEventListener('popstate', f) }, [])
  useEffect(() => { if (first.current) { first.current = false; return } scrollTo(0, 0); const b = box.current, i = b?.querySelector<HTMLElement>(':is(input, textarea, select).in:not(.sk *)'); (i ?? b?.querySelector<HTMLElement>('[data-head]'))?.focus({ preventScroll: true }) }, [cur, !!x.done])
  useEffect(() => { if (x.over) { setChecked(false); setMiss({}); setCur('start') } }, [x.over])
  // The form gained a question while they were filling it in. Take them to it.
  const form = useRef(f); useEffect(() => { if (form.current === f) return; form.current = f; if (stop && ['check', 'late'].includes(cur)) to(stop.key) }, [f])
  const finish = () => { if (stop) return to(stop.key); const m = Object.fromEntries(late.flatMap((y) => { const e = y.q && wrongOf(y); return e ? [[y.q!.id, y.q!.type === 'file' && y.q!.kinds?.[0] === 'video' ? 'Add your video to finish.' : e]] : [] })) as Record<string, string>; setMiss(m); const k = Object.keys(m)[0]; if (k) document.getElementById(`q-${k}-box`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); else x.send() }
  const next = () => { if (!s) return; const w = wrongOf(s); if (w) { setWrong(w); box.current?.querySelector<HTMLElement>(':is(input, textarea, select):not(.sk *)')?.focus({ preventScroll: true }); return } if (checked) { const more = L.find((y) => wrongOf(y)); to(more ? more.key : 'check'); return } if (at + 1 < L.length) to(L[at + 1]!.key); else { setChecked(true); to('check') } }
  const latest = useRef(next), here = useRef(cur); latest.current = next; here.current = cur
  // A tap on one choice is enough to move on. Arrow keys only move the choice, so nobody is carried away while reading.
  const choose = (i: Item, v: any) => { setWrong(''); x.put(i.id, v); if (Date.now() - tap.current < 900 && TAP.includes(i.type) && !empty(v) && !String(v).startsWith('Other: ')) { const k = cur; setTimeout(() => { if (here.current === k) latest.current() }, 380) } }
  const keys = (e: React.KeyboardEvent) => { const el = e.target as HTMLElement, typing = el.matches('input:not([type=radio]):not([type=checkbox]), textarea, select'); if (e.key === 'Enter' && el.matches('textarea') && (e.ctrlKey || e.metaKey)) { e.preventDefault(); next(); return } if (typing || e.ctrlKey || e.metaKey || e.altKey || !s?.q || !['select', 'yesno', 'multi', 'picture'].includes(s.q.type) || !/^[1-9]$/.test(e.key)) return; const b = box.current?.querySelectorAll<HTMLElement>('.pick input[type=radio], .pick input[type=checkbox]')[Number(e.key) - 1]; if (b) { e.preventDefault(); tap.current = Date.now(); b.click(); b.focus() } }
  const hidden = new Set(x.P.filter((p) => p.section?.after).flatMap((p) => p.items.map((i) => i.id))), need = (f.items as Item[]).filter((i) => i.type === 'file' && i.required && !i.show && !hidden.has(i.id)).map((i) => i.label.replace(/^(please )?(attach|upload|add) /i, '').replace(/[.?]$/, '').replace(/^./, (c) => c.toUpperCase())), name = nameOf(f.items, A, app), stop = L.find((y) => wrongOf(y)), begun = done > 0 && !editing, on = Object.values(files).flat().map((y) => x.keep.going(y)).find((g) => g && g.state !== 'ok' && g.state !== 'bad'), up = on ? on.pct : null
  const card = <Card f={f} A={A} files={files} done={done} of={asks.length} sent={x.done ? day(new Date().toISOString().slice(0, 10)) : undefined} live={!x.done} />
  const shut = <button type="button" className="fl-plain fl-later" onClick={leavePreview}><ArrowLeft size={18} />Close preview</button>, pos = at >= 0 ? at : L.length
  const top = <header className="fl-top"><img src={x.light ? '/naijomi-logo.svg' : '/naijomi-logo-white.svg'} alt="Naijomi. The Opportunities Are Endless" width={1280} height={447} />{x.preview && (x.done || cur === 'start') && shut}{!x.done && cur !== 'start' && <div className="fl-right">{s && page?.section?.label && <b>{page.section.label}</b>}{!editing && done > 0 && <button type="button" className="fl-plain fl-later" onClick={() => setLater(true)}><Save size={18} />Finish later</button>}{x.preview && shut}</div>}</header>
  const bar = f.settings.progress !== false && !x.done && cur !== 'start' && <div className="fl-bar" role="progressbar" aria-label="How far along you are" aria-valuemin={0} aria-valuemax={asks.length} aria-valuenow={done}>{chapters.map((p) => { const own = asks.filter((y) => x.P[y.page] === p), got = own.filter((y) => (x.walk ? L.indexOf(y) < pos : y.key === 'your-email' ? !badMail : !empty(all[y.q!.id]))).length; return <span key={p.id} style={{ flexGrow: Math.max(1, p.items.length) }}><i style={{ transform: `scaleX(${own.length ? got / own.length : 0})` }} /></span> })}</div>
  return <div className={`flow ${x.light ? 'light' : ''} ${x.done ? 'fl-sent' : cur === 'start' ? 'fl-cover' : cur === 'check' ? 'fl-check' : cur === 'late' ? 'fl-check fl-late' : 'fl-ask'}`} style={x.style} onPointerDown={() => { tap.current = Date.now() }} onKeyDown={x.done ? undefined : keys}>
    <Scene color={(x.style as any)['--fc']} light={x.light} part={x.done ? 1 : asks.length ? done / asks.length : 0} />
    {top}{bar}{later && <Later keep={x.keep} preview={x.preview} onClose={() => setLater(false)} />}
    <main className="fl-main"><div className="fl-stage" ref={box} key={x.done ? 'done' : cur}>
      {x.preview && <p className="fl-note">{x.done ? 'Preview. This is what they see at the end. Nothing was sent.' : x.walk ? 'Preview. Answers are not sent. Just press Next, no need to answer.' : 'Preview. Answers are not sent.'}</p>}
      {x.walk && !x.done && s?.q?.show && !shown(s.q, all) && <p className="fl-note">{onlyIf(s.q, f.items)}</p>}
      {x.done ? <>{x.done}{x.walk && <div className="fl-acts"><button type="button" className="fl-go" onClick={() => location.reload()}>Go through it again<ArrowRight size={20} /></button></div>}</> : cur === 'start' ? <>
        <h1 data-head tabIndex={-1}>{f.title}</h1>
        {x.kept && begun && <p className="fl-lead">Welcome back{name ? `, ${name}` : ''}. You can carry on where you stopped.</p>}{x.over > 0 && !begun && <p className="fl-lead" role="status">Your saved answers were deleted after {KEPT_HOURS} hours. Please start again.</p>}
        <div className="fl-acts"><button type="button" className="fl-go" onClick={() => to(begun ? (stop?.key ?? (late.length ? 'late' : 'check')) : L[0]?.key ?? 'check')}>{begun ? 'Carry on' : 'Start'}<ArrowRight size={20} /></button>{begun && <button type="button" className="fl-plain" onClick={x.restart}>Start again</button>}</div>
        {!editing && <p className="fl-keep"><Clock size={20} /><span>{begun ? <>Your progress is saved until <b>{by(x.preview ? Date.now() + KEPT_HOURS * 36e5 : x.keep.until)}</b>. Finish before then, or you will have to start again.</> : <>Your progress is saved for <b>{KEPT_HOURS} hours</b>. If you stop, come back within {KEPT_HOURS} hours to finish, or you will have to start again.</>}</span></p>}
        {need.length > 0 && <div className="fl-need"><h2>Have these ready</h2><ul>{need.map((n) => <li key={n}>{n}</li>)}</ul></div>}
        {f.intro && <p className="fl-intro pre">{f.intro}</p>}
      </> : cur === 'check' ? <>
        <h1 data-head tabIndex={-1}>{stop ? 'Almost there' : 'Confirm your answers'}</h1><p className="fl-lead">{stop ? 'One or more questions still need an answer.' : 'Press Change beside anything that is not right.'}</p>
        <ul className="fl-list">{asks.map((y) => { const w = wrongOf(y), v = y.q ? reply(y.q, A, files) || (y.q && !empty(all[y.q.id]) ? say(all[y.q.id]) : '') : x.email; return <li key={y.key} className={w ? 'miss' : ''}><div><span>{y.q ? y.q.label : 'Your email'}</span><b className="pre">{w && !v ? 'No answer yet' : v || (x.walk ? 'Not answered' : 'Skipped')}</b></div><button type="button" className="fl-plain" aria-label={`Change: ${y.q ? y.q.label : 'Your email'}`} onClick={() => { setChecked(true); to(y.key) }}>{w ? 'Answer' : 'Change'}</button></li> })}</ul>
        <div className="fl-acts"><button type="button" className="fl-go" disabled={x.busy} onClick={() => (stop ? to(stop.key) : late.length ? to('late') : x.send())}>{x.busy ? 'Sending' : stop ? 'Finish the questions' : late.length ? 'Continue' : editing ? 'Save my answers' : app ? 'Send application' : 'Send'}{stop || late.length ? <ArrowRight size={20} /> : <Check size={20} />}</button><button type="button" className="fl-plain" onClick={back}><ArrowLeft size={18} />Back</button></div>
      </> : cur === 'late' ? <form noValidate onSubmit={(e) => { e.preventDefault(); finish() }}>
        {late.map((y, n) => { const sec = x.P[y.page]!.section!, opens = !n || late[n - 1]!.page !== y.page; return <div key={y.key} className="fl-part">{opens && (n ? <h2>{sec.label}</h2> : <h1 data-head tabIndex={-1}>{sec.label}</h1>)}{opens && sec.help && <p className="fl-lead pre">{sec.help}</p>}
          {y.notes.some((i) => i.loud) && <Rules L={y.notes.filter((i) => i.loud)} />}{y.notes.some((i) => !i.loud) && <div className="fl-guide">{y.notes.filter((i) => !i.loud).map((i) => (i.type === 'note' ? <section key={i.id}><h2>{i.label}</h2><Lines text={i.help ?? ''} /></section> : <Block key={i.id} i={i} slug={f.slug} />))}</div>}
          {y.q && <Question i={y.q} value={A[y.q.id]} onChange={(v) => { setMiss({}); x.put(y.q!.id, v) }} wrong={miss[y.q.id]} slug={f.slug} positions={f.positions} order={x.order[y.q.id]} files={files[y.q.id]} onFiles={(l) => { setMiss({}); x.putFiles(y.q!.id, l) }} going={x.keep.going} />}</div> })}
        {!editing && <p className="fl-keep"><Clock size={20} /><span>Need more time? Your progress is saved until <b>{by(x.preview ? Date.now() + KEPT_HOURS * 36e5 : x.keep.until)}</b>. Come back before then, or you will have to start again.</span></p>}
        <div className="fl-acts"><button type="submit" className="fl-go" disabled={x.busy}>{x.busy ? (up !== null ? `Uploading ${up}%` : 'Sending') : editing ? 'Save my answers' : app ? 'Send application' : 'Send'}<Check size={20} /></button><button type="button" className="fl-plain" onClick={back}><ArrowLeft size={18} />Back</button></div>
      </form> : s ? <form noValidate onSubmit={(e) => { e.preventDefault(); next() }}>
        {page?.section?.help && L.findIndex((y) => y.page === s.page) === at && <p className="fl-lead pre">{page.section.help}</p>}
        {s.notes.map((i) => <Block key={i.id} i={i} slug={f.slug} />)}
        {s.key === 'your-email' ? <div className="q"><label className="lab" htmlFor="q-email">Your email</label><div className="fl-body"><input id="q-email" className="in" type="email" autoComplete="email" value={x.email} aria-invalid={!!wrong} onChange={(e) => { setWrong(''); x.setEmail(e.target.value) }} /></div>{wrong && <p className="fl-wrong" role="alert">{wrong}</p>}</div>
          : s.q ? <Question i={s.q} value={A[s.q.id]} onChange={(v) => choose(s.q!, v)} wrong={wrong || undefined} slug={f.slug} positions={f.positions} order={x.order[s.q.id]} files={files[s.q.id]} onFiles={(l) => { setWrong(''); x.putFiles(s.q!.id, l) }} going={x.keep.going} /> : <span data-head tabIndex={-1} />}
        <div className="fl-acts"><button type="submit" className="fl-go">{checked ? 'Back to my answers' : at + 1 < L.length ? s.q && !s.q.required && empty(all[s.q.id]) ? 'Skip' : 'Next' : 'Confirm answers'}<ArrowRight size={20} /></button><button type="button" className="fl-plain" onClick={back}><ArrowLeft size={18} />Back</button>{s.q && <span className="fl-key">{s.q.type === 'long' ? 'Ctrl + Enter' : <>Enter <CornerDownLeft size={14} /></>}</span>}</div>
      </form> : null}
      <div className="sr" aria-hidden><label>Leave this empty<input tabIndex={-1} autoComplete="off" value={x.trap} onChange={(e) => x.setTrap(e.target.value)} /></label></div>
    </div><aside className="fl-side">{card}</aside></main>
    <footer className="fl-foot">{x.foot}</footer>
  </div>
}
/** A small picture of a file they chose, so they can see it is the right one. */
export function Thumb({ file }: { file: Mine }) { const [src, free] = useMemo(() => look(/^image\/(png|jpe?g|webp|gif)$/.test(file.type) ? file : undefined), [file]); useEffect(() => free, [src]); return src ? <img className="fl-thumb" src={src} alt="" /> : null }
