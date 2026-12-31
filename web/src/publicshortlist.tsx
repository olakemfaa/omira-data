// What a prospect sees: the assistants we picked for them, each with a full profile, CV and intro video, and one button to interview them.
// Also the small page behind "If you do not want emails from us".
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { BadgeCheck, CalendarCheck, Check as Tick, Clock, FileText, Headset, MapPin, Play } from 'lucide-react'
import './shortlist.css'
import { api, day, oops, paint, useAct, useGet } from './lib.ts'
import { lift } from './lift.ts'
import { LoudVideo } from './loudvideo.tsx'
import { PickInterview, saysInterview } from './pickinterview.tsx'
import { Alert, Button, Dialog, Empty, Pulse } from './ui.tsx'

/** These pages are always in Omira's own black, red and white, whatever colors, team or holiday the staff app shows on this device. */
const OURS = ['data-team', 'data-nigerian', 'data-holiday', 'data-celebration', 'data-preview']
function useOurColors() {
  useEffect(() => { const d = document.documentElement, keep = () => { if (d.dataset.theme !== 'dark') d.dataset.theme = 'dark'; for (const x of OURS) if (d.hasAttribute(x)) d.removeAttribute(x) }; keep(); const w = new MutationObserver(keep); w.observe(d, { attributes: true }); return () => { w.disconnect(); paint() } }, [])
}
function Paper({ children, company, top }: { children: ReactNode; company?: string; top?: ReactNode }) {
  useOurColors()
  return <div className="pick-page"><header className="pick-top"><div className="pick-in"><img className="logo" src="/logo-dark.svg" alt={company ?? 'Omira Staffing'} />{top}</div></header>{children}<footer className="pick-foot"><div className="pick-in">{company ?? 'Omira Staffing'}. Virtual assistants for U.S. businesses that want time back.</div></footer></div>
}
const list = (x: any[]) => (x.length > 1 ? `${x.slice(0, -1).join(', ')} and ${x.at(-1)}` : x[0] ?? '')
const Row = ({ k, children }: { k: string; children: ReactNode }) => (children ? <div><dt>{k}</dt><dd>{children}</dd></div> : null)
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const goTo = (n: number) => document.getElementById('person-' + n)?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' })
const time = (v: any) => (v.availability === 'Full time or part time' ? 'Full or part time' : v.availability)
const starts = (v: any) => (v.can_start && v.can_start > new Date().toISOString().slice(0, 10) ? day(v.can_start) : 'Now')

/** Some pictures have no background. Those people are measured and stood on the stage, big enough to fill it. The picture itself is never changed. */
function standing(i: HTMLImageElement, tall: number): CSSProperties | null {
  try {
    const S = 64, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(i, 0, 0, S, S); const d = g.getImageData(0, 0, S, S).data, at = (x: number, y: number) => d[(y * S + x) * 4 + 3]!
    if (at(1, 1) > 20 || at(S - 2, 1) > 20) return null
    let l = S, r = -1, t = S, b = -1; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (at(x, y) > 60) { l = Math.min(l, x); r = Math.max(r, x + 1); t = Math.min(t, y); b = Math.max(b, y + 1) }
    if (r - l < S / 8 || b - t < S / 8) return null
    const w = (r - l) / S, h = ((b - t) / S) * (i.naturalHeight / i.naturalWidth), mid = (l + r) / 2 / S, k = Math.min(1.02 / w, (0.9 * tall) / h)
    return { transformOrigin: `${mid * 100}% ${(b / S) * 100}%`, transform: `translate(${(0.5 - mid) * 100}%, ${(1 - b / S) * 100}%) scale(${k.toFixed(3)})` }
  } catch { return null }
}
/** Pictures whose plain white background was taken away, kept while the page is open. Every other picture is null and shows as it came. */
const lifted = new Map<string, Promise<string | null>>()
const clear = (src: string, i: HTMLImageElement) => { let p = lifted.get(src); if (!p) { p = new Promise((r) => { try { const c = lift(i); if (c) c.toBlob((b) => r(b && URL.createObjectURL(b)), 'image/png'); else r(null) } catch { r(null) } }); lifted.set(src, p) } return p }
function Stage({ v, base, film, children, small }: { v: any; base: string; film?: boolean; small?: boolean; children?: ReactNode }) {
  const [cut, setCut] = useState<CSSProperties | null>(null), box = useRef<HTMLSpanElement>(null), src = `${base}/photo/${v.n}`, [free, setFree] = useState<string | null>(null)
  const seen = (i: HTMLImageElement) => { const b = box.current; if (!b) return; const s = standing(i, b.clientHeight / Math.max(1, b.clientWidth)); setCut(s); if (!s && !free) void clear(src, i).then((u) => { if (u && box.current) setFree(u) }) }
  return <span ref={box} className={`pick-stage ${cut ? 'cut' : ''} ${film ? 'film' : ''}`}>{v.photo ? <img src={free ?? src} alt={small ? '' : v.name} style={cut ?? undefined} onLoad={(e) => seen(e.currentTarget)} /> : <span className="letter" aria-hidden>{v.first.slice(0, 1)}</span>}{children}</span>
}

/** Everybody on one stage. The light moves from one to the next until somebody is pointed at, and a press goes to that person. */
function LineUp({ vas, base }: { vas: any[]; base: string }) {
  const n = vas.length, [at, setAt] = useState(0), [held, setHeld] = useState(false), live = n > 1 && !calm()
  useEffect(() => { if (!live || held) return; const t = setInterval(() => { if (!document.hidden) setAt((x) => (x + 1) % n) }, 3200); return () => clearInterval(t) }, [live, held, n])
  const look = (i: number) => { setHeld(true); setAt(i) }
  return <ul className={`pick-line ${live ? 'live' : ''} ${n === 1 ? 'solo' : ''} ${n > 3 ? 'crowd' : ''} ${n === 4 ? 'fours' : ''}`} style={{ '--n': n, '--at': live ? at : (n - 1) / 2 } as CSSProperties} onPointerLeave={() => setHeld(false)}>
    <li className="pick-light" aria-hidden />
    {vas.map((v, i) => <li key={v.n}><button type="button" className={`pick-one ${i === at ? 'on' : ''}`} aria-label={`Meet ${v.name}`} onPointerEnter={() => look(i)} onFocus={() => look(i)} onBlur={() => setHeld(false)} onClick={() => goTo(v.n)}><Stage v={v} base={base} small /><span><b>{v.first}</b>{v.experience && v.experience !== 'None yet' && <small>{v.experience} of experience</small>}</span></button></li>)}
  </ul>
}

/** True once the person has been reached. That is when their light comes on, and it stays on. */
function useLit() {
  const r = useRef<HTMLElement>(null), [lit, setLit] = useState(() => !('IntersectionObserver' in window))
  useEffect(() => { if (lit || !r.current) return; const o = new IntersectionObserver((E) => { if (E.some((e) => e.isIntersecting)) setLit(true) }, { rootMargin: '0px 0px -35% 0px' }); o.observe(r.current); return () => o.disconnect() }, [lit])
  return [r, lit] as const
}
/** The first sentence stands out, so a long introduction is easy to start reading. */
const split = (x: string): [string, string] => { const m = /^([^\n]{20,150}?[.!?])\s+(\S[\s\S]*)$/.exec(x.trim()); return m ? [m[1]!, m[2]!] : ['', x.trim()] }

function Person({ v, base, saw, chosen, at, busy, pick }: { v: any; base: string; saw: (x: string) => void; chosen: boolean; at?: string; busy: boolean; pick: () => void }) {
  const [play, setPlay] = useState(false), [bad, setBad] = useState(false), [cv, setCv] = useState(false), [more, setMore] = useState(false), [box, lit] = useLit(), [lead, rest] = split(v.intro ?? '')
  const facts = ([['Experience', v.experience === 'None yet' ? null : v.experience], ['English', v.english], ['Availability', time(v)], ['U.S. hours', v.us_hours ? 'Yes' : null]] as const).filter((x) => x[1])
  const setup = [v.computer && `Computer: ${v.computer}`, v.internet && `Internet: ${v.internet}`, v.power && `Backup power: ${v.power}`, v.headset && 'Headset', v.webcam && 'Working camera', v.quiet_place && 'A quiet place to work'].filter(Boolean) as string[]
  const meet = chosen && at ? null : !v.taken && <Button kind="main" icon={CalendarCheck} busy={busy} className="pick-meet" onClick={() => { setPlay(false); pick() }}>{chosen ? `Pick a time to interview ${v.first}` : `I'd like to interview ${v.first}`}</Button>
  return <article ref={box} className={`pick-person ${chosen ? 'chosen' : ''} ${lit ? 'lit' : ''}`} id={`person-${v.n}`}><div className="pick-in">
    <div className="pick-face"><Stage v={v} base={base} film={!!(v.video || v.video_link)}>{v.video ? <button type="button" className="pick-play" onClick={() => { setPlay(true); saw(`video:${v.n}`) }}><Play size={19} aria-hidden />Watch the intro video</button> : v.video_link ? <a className="pick-play" href={v.video_link} target="_blank" rel="noopener noreferrer" onClick={() => saw(`video:${v.n}`)}><Play size={19} aria-hidden />Watch the intro video</a> : null}</Stage></div>
    <div className="pick-main">
      {chosen && <div className="pick-chosen" role="status"><span><Tick size={19} aria-hidden /> Selected for an interview</span>{at && <b>{saysInterview(at)}</b>}</div>}
      <header><h2>{v.name}</h2>{v.place && <p className="row"><MapPin size={17} aria-hidden />{v.place}</p>}{(v.age || v.gender) && <p>{[v.age && `${v.age} years old`, v.gender].filter(Boolean).join(', ')}</p>}</header>
      {v.taken && <Alert tone="warn">{v.first} has just started with another client. Ask us about somebody similar.</Alert>}
      {facts.length > 0 && <dl className="pick-facts">{facts.map(([k, x]) => <Row key={k} k={k}>{x}</Row>)}</dl>}
      {v.note && <blockquote><b>Why we picked {v.first}</b><p className="pre">{v.note}</p></blockquote>}
      {rest && <div className="pick-intro">{lead && <p className="lead">{lead}</p>}<p className="pre">{rest}</p></div>}
      {(v.interviewed || v.id_checked || v.references_checked) && <p className="pick-checks">{[v.interviewed && 'Interviewed by us', v.id_checked && 'ID checked', v.references_checked && 'References checked'].filter(Boolean).map((x) => <span key={x as string}><BadgeCheck size={19} aria-hidden />{x}</span>)}</p>}
      {chosen && at && <p>We will send you the meeting link before the interview. To change the time, reply to our message.</p>}
      <div className="pick-acts">{meet}{v.cv?.pages > 0 && <Button icon={FileText} onClick={() => { setCv(true); saw(`cv:${v.n}`) }}>Read the CV</Button>}<Button aria-expanded={more} onClick={() => { setMore(!more); if (!more) saw(`profile:${v.n}`) }}>{more ? 'Hide the full profile' : 'See the full profile'}</Button></div>
      {v.skills.length > 0 && <div className="pick-skills"><h3>Skills</h3><ul>{(more ? v.skills : v.skills.slice(0, 10)).map((x: string) => <li key={x}>{x}</li>)}{!more && v.skills.length > 10 && <li className="plain">and {v.skills.length - 10} more</li>}</ul>{more && v.other_skills && <p>{v.other_skills}</p>}</div>}
      {more && <div className="pick-more"><dl><Row k="Tools">{list(v.tools)}</Row><Row k="Languages">{list(v.languages)}</Row><Row k="Education">{v.education}</Row><Row k="Has worked with">{list(v.industries)}</Row><Row k="Days">{v.days.length === 7 ? 'Every day' : list(v.days)}</Row><Row k="Hours a week">{v.hours_week ? `Up to ${v.hours_week}` : null}</Row><Row k="Can start">{starts(v)}</Row><Row k="Samples of work">{v.portfolio ? <a href={v.portfolio} target="_blank" rel="noopener noreferrer">Open</a> : null}</Row></dl>
        {v.work_history && <section><h3>Past work</h3><p className="pre">{v.work_history}</p></section>}{setup.length > 0 && <section><h3>How {v.first} works</h3><p className="pick-setup"><Headset size={19} aria-hidden /><span>{setup.join('. ')}.</span></p></section>}</div>}
    </div></div>
    {play && <Dialog full title={`Meet ${v.first}`} onClose={() => setPlay(false)} foot={<><Button onClick={() => setPlay(false)}>Close</Button>{meet}</>}><div className="pick-cinema">{bad ? <Alert tone="warn" acts={<a className="btn small" href={`${base}/video/${v.n}`} download>Download the video</a>}>This browser cannot play this video.</Alert> : <LoudVideo className="va-video" autoPlay src={`${base}/video/${v.n}`} aria-label={`Intro video of ${v.name}`} onError={() => setBad(true)} />}</div></Dialog>}
    {cv && <Dialog full title={`${v.name}, CV`} onClose={() => setCv(false)} foot={<Button kind="main" onClick={() => setCv(false)}>Close</Button>}><div className="cv-pages">{Array.from({ length: v.cv.pages }, (_, i) => <img key={i} src={`${base}/cv/${v.n}/${i + 1}`} alt={`CV of ${v.name}, page ${i + 1} of ${v.cv.pages}`} loading={i ? 'lazy' : 'eager'} />)}</div></Dialog>}
  </article>
}

/** The same facts about everybody in one table. A row only shows when at least one person has an answer. */
function SideBySide({ vas, base, picked, booked, busy, pick }: { vas: any[]; base: string; picked: number[]; booked: (n: number) => boolean; busy: number | null; pick: (n: number) => void }) {
  const few = (L: string[]) => (L.length > 4 ? `${L.slice(0, 4).join(', ')} and ${L.length - 4} more` : list(L))
  const rows = ([['Experience', (v) => (v.experience === 'None yet' ? '' : v.experience)], ['English', (v) => v.english], ['Availability', time], ['U.S. hours', (v) => (v.us_hours ? 'Yes' : '')], ['Can start', starts], ['Best at', (v) => few(v.skills)], ['Tools', (v) => few(v.tools)], ['Languages', (v) => list(v.languages)]] as [string, (v: any) => string][]).filter(([, f]) => vas.some((v) => f(v)))
  return <section className="pick-side"><div className="pick-in"><h2>Side by side</h2><div className="pick-table" style={{ '--n': vas.length } as CSSProperties}><table>
    <thead><tr><td />{vas.map((v) => <th key={v.n} scope="col"><span className="lit"><Stage v={v} base={base} small /></span>{v.first}</th>)}</tr></thead>
    <tbody>{rows.map(([k, f]) => <tr key={k}><th scope="row">{k}</th>{vas.map((v) => <td key={v.n}>{f(v) || 'Ask us'}</td>)}</tr>)}
      <tr><th scope="row">Interview</th>{vas.map((v) => <td key={v.n}>{booked(v.n) ? 'Booked' : v.taken ? 'Not available' : <Button kind="main" busy={busy === v.n} aria-label={`${picked.includes(v.n) ? 'Pick a time with' : 'Interview'} ${v.first}`} onClick={() => pick(v.n)}>{picked.includes(v.n) ? 'Pick a time' : 'Interview'}</Button>}</td>)}</tr></tbody>
  </table></div></div></section>
}

export function PublicShortlist({ token }: { token: string }) {
  const base = `/api/shortlist/${token}`, d = useGet<any>(base), x = d.data, [ask, setAsk] = useState<number | null>(null), [local, setLocal] = useState<number[]>([]), [saving, setSaving] = useState<number | null>(null), visit = useRef<string | null>(null), looked = useRef(new Set<string>()), at = useRef(Date.now()), hero = useRef<HTMLElement>(null), [past, setPast] = useState(false)
  // Every hook stays above the first return. Below it, the page crashes as soon as its data arrives.
  const tell = () => { if (visit.current) void fetch(`${base}/seen`, { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: visit.current, seconds: Math.min(7200, Math.round((Date.now() - at.current) / 1000)), saw: [...looked.current] }) }).catch(() => undefined) }
  useEffect(() => { if (!x || x.staff) return; const t = setTimeout(() => void api('POST', `${base}/open`, {}).then((r) => { visit.current = r.id }).catch(() => undefined), 1500), beat = setInterval(tell, 30_000), bye = () => { if (document.visibilityState === 'hidden') tell() }; document.addEventListener('visibilitychange', bye); return () => { clearTimeout(t); clearInterval(beat); document.removeEventListener('visibilitychange', bye); tell() } }, [!!x])
  useEffect(() => { if (!hero.current || !('IntersectionObserver' in window)) return; const o = new IntersectionObserver((E) => setPast(!E.at(-1)!.isIntersecting), { rootMargin: '-160px 0px 0px 0px' }); o.observe(hero.current); return () => o.disconnect() }, [!!x])
  if (d.error) return <Paper><main><div className="pick-plain"><Clock size={40} aria-hidden /><h1>This page is closed</h1><p>{(d.error as any).status === 429 ? d.error.message : 'It was only open for a while. Reply to our email and we will open it again for you.'}</p></div></main></Paper>
  if (!x) return <Pulse full />
  const saw = (k: string) => { looked.current.add(k); tell() }, picked: number[] = x.staff ? local : x.picked, when = (n: number): string | undefined => x.interviews.find((m: any) => m.n === n)?.at
  // The first press saves the choice and tells our team. Picking the time comes after, so a choice is never lost on the way.
  const save = async (n: number, on: boolean) => { if (x.staff) { setLocal((L) => (on ? [...L.filter((y) => y !== n), n] : L.filter((y) => y !== n))); return true } setSaving(n); try { await api('POST', `${base}/choose`, { n, on }); await d.reload(); return true } catch (e) { oops(e); return false } finally { setSaving(null) } }
  const pick = async (n: number) => { if (picked.includes(n) || (await save(n, true))) setAsk(n) }
  const people = x.vas.filter((v: any) => picked.includes(v.n)), booked = people.filter((v: any) => when(v.n)), open = people.filter((v: any) => !when(v.n) && !v.taken), asked = x.vas.find((v: any) => v.n === ask), many = x.vas.length
  const steps = [['Choose who to meet', 'Press the interview button for anybody you like. We hear about it right away.', picked.length > 0], ['Pick a time', 'You see the free times for the next five business days.', booked.length > 0], ['Meet by video call', 'The interview takes 30 minutes. We send you the meeting link before it starts.', false]] as const
  return <Paper company={x.company} top={many > 0 && <nav className={`pick-jump ${past ? 'on' : ''} ${many > 4 ? 'crowd' : ''}`} aria-label="People on this page">{x.vas.map((v: any) => <button type="button" key={v.n} aria-label={`Go to ${v.first}`} onClick={() => goTo(v.n)}><Stage v={v} base={base} small />{picked.includes(v.n) && <i><Tick size={13} strokeWidth={3} aria-hidden /></i>}</button>)}</nav>}><main>
    <section ref={hero} className="pick-hero"><div className="pick-in" style={{ gap: 'inherit' }}>
      <h1>{!many ? `${x.contact ? `${x.contact}, your` : 'Your'} virtual assistants` : <>{x.contact ? `${x.contact}, meet` : 'Meet'} {many === 1 ? 'your virtual assistant' : `the ${many} virtual assistants we picked`}</>}{x.business ? ` for ${x.business}` : ''}</h1>
      {x.message && <p className="pre pick-say">{x.message}</p>}
      {x.staff && <Alert>You are signed in, so this is a preview. Your visit is not counted.</Alert>}
      {booked.length > 0 && <Alert tone="good"><b>{booked.length > 1 ? 'Your interviews are booked' : 'Your interview is booked'}</b><ul className="pick-booked">{booked.map((v: any) => <li key={v.n}>{v.first}: {saysInterview(when(v.n)!)}</li>)}</ul></Alert>}
      {many ? <LineUp vas={x.vas} base={base} /> : x.waiting ? <Empty icon={Clock} title="We are still choosing" text="The people we pick for you will be on this page. Reply to our email if you have a question." /> : <Empty title="These assistants are no longer available" text="Reply to our email and we will pick others for you." />}
      {x.until && <p className="pick-until">This page is only for you and stays open until {day(x.until, { month: 'long' })}.</p>}
    </div></section>
    {x.vas.map((v: any) => <Person key={v.n} v={v} base={base} saw={saw} chosen={picked.includes(v.n)} at={when(v.n)} busy={saving === v.n} pick={() => void pick(v.n)} />)}
    {many > 1 && <SideBySide vas={x.vas} base={base} picked={picked} booked={(n) => !!when(n)} busy={saving} pick={(n) => void pick(n)} />}
    {many > 0 && <section className="pick-next"><div className="pick-in"><div><h2>What happens next</h2>{open.length > 0 ? <button type="button" className="pick-go" onClick={() => setAsk(open[0].n)}>Pick a time with {open[0].first}</button> : !booked.length && <button type="button" className="pick-go" onClick={() => goTo(x.vas[0].n)}>Choose who to meet</button>}</div><ol>{steps.map(([t, say, ok], i) => <li key={t} className={ok ? 'done' : ''}><span>{ok ? <Tick size={22} strokeWidth={3} aria-label="Done" /> : i + 1}</span><h3>{t}</h3><p>{say}</p></li>)}</ol></div></section>}
  </main>
    {open.length > 0 && ask === null && <div className="pick-bar" role="status"><p>You chose <b>{list(open.map((v: any) => v.first))}</b></p><Button kind="main" onClick={() => setAsk(open[0].n)}>Pick a time</Button></div>}
    {asked && <PickInterview key={asked.n} base={base} v={asked} preview={x.staff} onClose={() => setAsk(null)} onDone={() => { setAsk(null); void d.reload() }} onUndo={() => void save(asked.n, false).then((ok) => { if (ok) setAsk(null) })} />}
  </Paper>
}

export function StopEmails({ token }: { token: string }) {
  const d = useGet<any>(`/api/stop/${token}`), [done, setDone] = useState(false), [busy, act] = useAct(), x = d.data
  if (!x && !d.error) return <Pulse full />
  return <Paper company={x?.company}><main><section className="pick-plain">{d.error ? <><h1>This link does not work</h1><p>Reply "stop" to the email and we will not write to you again.</p></> : done || x.done ? <><h1>We will not email you again</h1><p>{x.email} is off our list.</p></> : <><h1>Stop our emails?</h1><p>We will not send any more emails to {x.email}.</p><Button kind="main" busy={busy} onClick={() => void act(async () => { await api('POST', `/api/stop/${token}`, {}); setDone(true) })}>Stop the emails</Button></>}</section></main></Paper>
}
