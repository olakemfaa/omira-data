// What a prospect sees: the assistants we picked for them, each with a full profile, CV and intro video, and one button to interview them.
// Also the small page behind "If you do not want emails from us".
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BadgeCheck, CalendarCheck, Check as Tick, Clock, FileText, Headset, MapPin, Play } from 'lucide-react'
import { api, day, oops, useAct, useGet } from './lib.ts'
import { LoudVideo } from './loudvideo.tsx'
import { PickInterview, saysInterview } from './pickinterview.tsx'
import { Alert, Button, Dialog, Empty, Pulse, Tag } from './ui.tsx'

/** These pages are always light and in Omira's own colours, whatever the staff app looks like on this device. */
function Paper({ children, company }: { children: ReactNode; company?: string }) {
  useEffect(() => { const d = document.documentElement, was = d.dataset.theme; d.dataset.theme = 'light'; delete d.dataset.team; return () => { d.dataset.theme = was } }, [])
  return <div className="pick-page"><header className="pick-top"><img src="/logo-light.svg" alt={company ?? 'Omira Staffing'} /></header>{children}<footer className="pick-foot">{company ?? 'Omira Staffing'}. Virtual assistants for U.S. businesses that want time back.</footer></div>
}
const list = (x: any[]) => (x.length > 1 ? `${x.slice(0, -1).join(', ')} and ${x.at(-1)}` : x[0] ?? '')
const Row = ({ k, children }: { k: string; children: ReactNode }) => (children ? <div><dt>{k}</dt><dd>{children}</dd></div> : null)

function Person({ v, base, saw, chosen, at, busy, pick }: { v: any; base: string; saw: (x: string) => void; chosen: boolean; at?: string; busy: boolean; pick: () => void }) {
  const [play, setPlay] = useState(false), [bad, setBad] = useState(false), [cv, setCv] = useState(false), [more, setMore] = useState(false)
  const quick = [v.experience && (v.experience === 'None yet' ? null : `${v.experience} of experience`), v.english && `${v.english} English`, v.availability && (v.availability === 'Full time or part time' ? 'Full or part time' : v.availability), v.us_hours && 'Works U.S. hours'].filter(Boolean) as string[]
  const setup = [v.computer && `Computer: ${v.computer}`, v.internet && `Internet: ${v.internet}`, v.power && `Backup power: ${v.power}`, v.headset && 'Headset', v.webcam && 'Working camera', v.quiet_place && 'A quiet place to work'].filter(Boolean) as string[]
  return <article className={`pick-person ${chosen ? 'chosen' : ''}`} id={`person-${v.n}`}>
    <div className="pick-face">{v.photo ? <img src={`${base}/photo/${v.n}`} alt={v.name} /> : <span aria-hidden>{v.first.slice(0, 1)}</span>}</div>
    <div className="pick-main">
      {chosen && <div className="pick-chosen" role="status"><Tag tone="good"><Tick size={15} aria-hidden /> Selected for an interview</Tag>{at && <b>{saysInterview(at)}</b>}</div>}
      <header><h2>{v.name}</h2>{v.place && <p className="row"><MapPin size={16} aria-hidden />{v.place}</p>}{(v.age || v.gender) && <p>{[v.age && `${v.age} years old`, v.gender].filter(Boolean).join(', ')}</p>}</header>
      {v.taken && <Alert tone="warn">{v.first} has just started with another client. Ask us about somebody similar.</Alert>}
      {quick.length > 0 && <ul className="pick-quick">{quick.map((x) => <li key={x}>{x}</li>)}</ul>}
      {v.note && <blockquote><b>Why we picked {v.first}</b><p className="pre">{v.note}</p></blockquote>}
      {v.intro && <p className="pre pick-intro">{v.intro}</p>}
      {(v.interviewed || v.id_checked || v.references_checked) && <p className="pick-checks">{[v.interviewed && 'Interviewed by us', v.id_checked && 'ID checked', v.references_checked && 'References checked'].filter(Boolean).map((x) => <span key={x as string}><BadgeCheck size={17} aria-hidden />{x}</span>)}</p>}
      {v.video && (play ? bad ? <Alert tone="warn" acts={<a className="btn small" href={`${base}/video/${v.n}`} download>Download the video</a>}>This browser cannot play this video.</Alert> : <LoudVideo className="va-video" autoPlay src={`${base}/video/${v.n}`} aria-label={`Intro video of ${v.name}`} onError={() => setBad(true)} /> : null)}
      <div className="pick-acts">{v.video && !play && <Button icon={Play} onClick={() => { setPlay(true); saw(`video:${v.n}`) }}>Watch the intro video</Button>}{v.video_link && <a className="btn" href={v.video_link} target="_blank" rel="noopener noreferrer" onClick={() => saw(`video:${v.n}`)}><Play size={17} />Watch the intro video</a>}{v.cv?.pages > 0 && <Button icon={FileText} onClick={() => { setCv(true); saw(`cv:${v.n}`) }}>Read the CV</Button>}<Button aria-expanded={more} onClick={() => { setMore(!more); if (!more) saw(`profile:${v.n}`) }}>{more ? 'Hide the full profile' : 'See the full profile'}</Button></div>
      {v.skills.length > 0 && <div className="pick-skills"><h3>Skills</h3><ul>{(more ? v.skills : v.skills.slice(0, 8)).map((x: string) => <li key={x}>{x}</li>)}{!more && v.skills.length > 8 && <li className="plain">and {v.skills.length - 8} more</li>}</ul>{more && v.other_skills && <p>{v.other_skills}</p>}</div>}
      {more && <div className="pick-more"><dl><Row k="Tools">{list(v.tools)}</Row><Row k="Languages">{list(v.languages)}</Row><Row k="Education">{v.education}</Row><Row k="Has worked with">{list(v.industries)}</Row><Row k="Days">{v.days.length === 7 ? 'Every day' : list(v.days)}</Row><Row k="Hours a week">{v.hours_week ? `Up to ${v.hours_week}` : null}</Row><Row k="Can start">{v.can_start && v.can_start > new Date().toISOString().slice(0, 10) ? day(v.can_start) : 'Now'}</Row><Row k="Samples of work">{v.portfolio ? <a href={v.portfolio} target="_blank" rel="noopener noreferrer">Open</a> : null}</Row></dl>
        {v.work_history && <section><h3>Past work</h3><p className="pre">{v.work_history}</p></section>}{setup.length > 0 && <section><h3>How {v.first} works</h3><p className="pick-setup"><Headset size={18} aria-hidden /><span>{setup.join('. ')}.</span></p></section>}</div>}
      {chosen && at ? <p className="soft">We will send you the meeting link before the interview. To change the time, reply to our message.</p> : !v.taken && <Button kind="main" icon={CalendarCheck} busy={busy} className="pick-meet" onClick={pick}>{chosen ? `Pick a time to interview ${v.first}` : `I'd like to interview ${v.first}`}</Button>}
    </div>
    {cv && <Dialog full title={`${v.name}, CV`} onClose={() => setCv(false)} foot={<Button kind="main" onClick={() => setCv(false)}>Close</Button>}><div className="cv-pages">{Array.from({ length: v.cv.pages }, (_, i) => <img key={i} src={`${base}/cv/${v.n}/${i + 1}`} alt={`CV of ${v.name}, page ${i + 1} of ${v.cv.pages}`} loading={i ? 'lazy' : 'eager'} />)}</div></Dialog>}
  </article>
}
export function PublicShortlist({ token }: { token: string }) {
  const base = `/api/shortlist/${token}`, d = useGet<any>(base), x = d.data, [ask, setAsk] = useState<number | null>(null), [local, setLocal] = useState<number[]>([]), [saving, setSaving] = useState<number | null>(null), visit = useRef<string | null>(null), looked = useRef(new Set<string>()), at = useRef(Date.now())
  // Every hook stays above the first return. Below it, the page crashes as soon as its data arrives.
  const tell = () => { if (visit.current) void fetch(`${base}/seen`, { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: visit.current, seconds: Math.min(7200, Math.round((Date.now() - at.current) / 1000)), saw: [...looked.current] }) }).catch(() => undefined) }
  useEffect(() => { if (!x || x.staff) return; const t = setTimeout(() => void api('POST', `${base}/open`, {}).then((r) => { visit.current = r.id }).catch(() => undefined), 1500), beat = setInterval(tell, 30_000), bye = () => { if (document.visibilityState === 'hidden') tell() }; document.addEventListener('visibilitychange', bye); return () => { clearTimeout(t); clearInterval(beat); document.removeEventListener('visibilitychange', bye); tell() } }, [!!x])
  if (d.error) return <Paper><main className="pick-wrap"><Empty icon={Clock} title="This page is closed" text={(d.error as any).status === 429 ? d.error.message : 'It was only open for a while. Reply to our email and we will open it again for you.'} /></main></Paper>
  if (!x) return <Pulse full />
  const saw = (k: string) => { looked.current.add(k); tell() }, picked: number[] = x.staff ? local : x.picked, when = (n: number): string | undefined => x.interviews.find((m: any) => m.n === n)?.at
  // The first press saves the choice and tells our team. Picking the time comes after, so a choice is never lost on the way.
  const save = async (n: number, on: boolean) => { if (x.staff) { setLocal((L) => (on ? [...L.filter((y) => y !== n), n] : L.filter((y) => y !== n))); return true } setSaving(n); try { await api('POST', `${base}/choose`, { n, on }); await d.reload(); return true } catch (e) { oops(e); return false } finally { setSaving(null) } }
  const pick = async (n: number) => { if (picked.includes(n) || (await save(n, true))) setAsk(n) }
  const people = x.vas.filter((v: any) => picked.includes(v.n)), booked = people.filter((v: any) => when(v.n)), open = people.filter((v: any) => !when(v.n) && !v.taken), asked = x.vas.find((v: any) => v.n === ask)
  return <Paper company={x.company}><main className="pick-wrap">
    <section className="pick-hello"><h1>{!x.vas.length ? `${x.contact ? `${x.contact}, your` : 'Your'} virtual assistants` : <>{x.contact ? `${x.contact}, meet` : 'Meet'} {x.vas.length === 1 ? 'your virtual assistant' : `the ${x.vas.length} virtual assistants we picked`}</>}{x.business ? ` for ${x.business}` : ''}</h1>{x.message && <p className="pre">{x.message}</p>}{x.until && <p className="soft">This page is only for you and stays open until {day(x.until, { month: 'long' })}.</p>}{x.staff && <Alert>You are signed in, so this is a preview. Your visit is not counted.</Alert>}</section>
    {booked.length > 0 && <Alert tone="good"><b>{booked.length > 1 ? 'Your interviews are booked' : 'Your interview is booked'}</b><ul className="pick-booked">{booked.map((v: any) => <li key={v.n}>{v.first}: {saysInterview(when(v.n)!)}</li>)}</ul></Alert>}
    {x.vas.length ? x.vas.map((v: any) => <Person key={v.n} v={v} base={base} saw={saw} chosen={picked.includes(v.n)} at={when(v.n)} busy={saving === v.n} pick={() => void pick(v.n)} />) : x.waiting ? <Empty icon={Clock} title="We are still choosing" text="The people we pick for you will be on this page. Reply to our email if you have a question." /> : <Empty title="These assistants are no longer available" text="Reply to our email and we will pick others for you." />}
  </main>
    {open.length > 0 && ask === null && <div className="pick-bar" role="status"><p>You chose <b>{list(open.map((v: any) => v.first))}</b></p><Button kind="main" onClick={() => setAsk(open[0].n)}>Pick a time</Button></div>}
    {asked && <PickInterview key={asked.n} base={base} v={asked} preview={x.staff} onClose={() => setAsk(null)} onDone={() => { setAsk(null); void d.reload() }} onUndo={() => void save(asked.n, false).then((ok) => { if (ok) setAsk(null) })} />}
  </Paper>
}

export function StopEmails({ token }: { token: string }) {
  const d = useGet<any>(`/api/stop/${token}`), [done, setDone] = useState(false), [busy, act] = useAct(), x = d.data
  if (!x && !d.error) return <Pulse full />
  return <Paper company={x?.company}><main className="pick-wrap"><section className="pick-hello">{d.error ? <><h1>This link does not work</h1><p>Reply "stop" to the email and we will not write to you again.</p></> : done || x.done ? <><h1>We will not email you again</h1><p>{x.email} is off our list.</p></> : <><h1>Stop our emails?</h1><p>We will not send any more emails to {x.email}.</p><Button kind="main" busy={busy} onClick={() => void act(async () => { await api('POST', `/api/stop/${token}`, {}); setDone(true) })}>Stop the emails</Button></>}</section></main></Paper>
}
