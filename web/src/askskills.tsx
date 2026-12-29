// Skills from people who applied before the form asked. The page they open, and the box where our team sends the links.
import { useDeferredValue, useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, Check, Copy, Link2, ListChecks, MessageCircle } from 'lucide-react'
import { FORM_GREEN, OTHER, type Item } from '../../shared/forms.ts'
import { Scene } from './formscene.tsx'
import { api, can, copy, day, go, num, stale, useAct, useGet } from './lib.ts'
import { Question } from './publicform.tsx'
import { A, Alert, Button, Dialog, Empty, Figures, Load, Pulse, Tag } from './ui.tsx'

// ---------- what an applicant sees ----------
export function SkillsPage({ token }: { token?: string }) { return token ? <Choose key={token} token={token} /> : <Who /> }
function Shell({ part, children }: { part: number; children: React.ReactNode }) {
  useEffect(() => { const r = document.documentElement.style; r.setProperty('--flow-back', FORM_GREEN); return () => { r.removeProperty('--flow-back') } }, [])
  return <div className="flow fl-solo" style={{ '--fc': FORM_GREEN } as any}><Scene color={FORM_GREEN} light={false} part={part} /><header className="fl-top"><img src="/naijomi-logo-white.svg" alt="Naijomi. The Opportunities Are Endless" width={1280} height={447} /></header><main className="fl-main"><div className="fl-stage" key={part}>{children}</div></main><footer className="fl-foot">Naijomi uses your answers only to match you with work. To keep the site safe, your visit, IP address, rough location and device are recorded. Never send passwords or card numbers here.</footer></div>
}
function Who() {
  const [email, setEmail] = useState(''), [phone, setPhone] = useState(''), [wrong, setWrong] = useState(''), [busy, act] = useAct()
  const send = (e: FormEvent) => { e.preventDefault(); if (!email.trim() || !phone.trim()) return setWrong('Enter your email address and your WhatsApp number.'); void act(async () => { try { const r = await api('POST', '/api/skills', { email, phone }); go('/skills/' + r.token) } catch (x) { setWrong((x as Error).message) } }) }
  return <Shell part={0.15}><h1>Tell us your skills</h1><p className="fl-lead">Use the same email and WhatsApp number you applied with, so we can find your application.</p>
    <form noValidate onSubmit={send} className="sk-who"><label><span>Email address</span><input className="in" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => { setWrong(''); setEmail(e.target.value) }} /></label><label><span>WhatsApp number</span><input className="in" type="tel" autoComplete="tel" value={phone} onChange={(e) => { setWrong(''); setPhone(e.target.value) }} /></label>{wrong && <p className="fl-wrong" role="alert">{wrong}</p>}<div className="fl-acts"><button type="submit" className="fl-go" disabled={busy}>{busy ? 'Looking' : 'Continue'}<ArrowRight size={20} /></button></div></form></Shell>
}
function Choose({ token }: { token: string }) {
  const d = useGet<{ first: string; staff: boolean; item: Item; value: string[] }>(`/api/skills/${token}`), x = d.data, [v, setV] = useState<string[] | null>(null), [done, setDone] = useState<string[] | null>(null), [wrong, setWrong] = useState(''), [busy, act] = useAct(), now = v ?? x?.value ?? []
  if (d.error) return <Shell part={0}><h1>This link does not work</h1><p className="fl-lead">Check that you opened the whole link, or find your application with your email and WhatsApp number.</p><div className="fl-acts"><button type="button" className="fl-go" onClick={() => go('/skills')}>Find my application<ArrowRight size={20} /></button></div></Shell>
  if (!x) return <Pulse full />
  const send = (e: FormEvent) => { e.preventDefault(); if (!now.length) return setWrong('Tap at least one skill.'); void act(async () => { try { await api('POST', `/api/skills/${token}`, { skills: now }); setDone(now); scrollTo(0, 0) } catch (y) { setWrong((y as Error).message) } }) }
  if (done) return <Shell part={1}><h1>{`Thank you${x.first ? `, ${x.first}` : ''}`}</h1><p className="fl-lead" role="status">Your skills are saved with your application. There is nothing else to do.</p><ul className="sk-mine">{done.map((s) => <li key={s}><Check size={17} strokeWidth={3} aria-hidden />{s.replace(OTHER, '')}</li>)}</ul><div className="fl-acts"><button type="button" className="fl-plain" onClick={() => setDone(null)}>Change my skills</button></div></Shell>
  return <Shell part={now.length ? 0.6 : 0.3}><form noValidate onSubmit={send}>{x.staff && <p className="fl-note">You are signed in, so this is a preview. Nothing you tap is saved.</p>}{x.first && <p className="fl-lead sk-hi">{`Hello ${x.first}. Your application is already with us. This is the only thing we still need.`}</p>}
    <Question i={x.item} value={now} onChange={(y) => { setWrong(''); setV(Array.isArray(y) ? (y as string[]) : []) }} wrong={wrong || undefined} slug="" positions={[]} files={[]} onFiles={() => undefined} />
    <div className="fl-acts"><button type="submit" className="fl-go" disabled={busy || x.staff}>{busy ? 'Saving' : 'Save my skills'}<Check size={20} /></button></div></form></Shell>
}

// ---------- what our team sees ----------
type Person = { id: string; name: string; stage: string; va: string | null; to: string | null; link: string; message: string; asked: string | null; opened: string | null; done?: boolean }
const chat = (p: Person) => { const n = String(p.to ?? '').replace(/\D/g, '').replace(/^0(?=\d{10}$)/, '234'); return n.length > 8 ? `https://wa.me/${n}?text=${encodeURIComponent(p.message)}` : '' }
const mark = (p: Person, then: () => void) => void api('POST', `/api/skill-asks/${p.id}`, {}).then(then, () => undefined)
const Ways = ({ p, then, main }: { p: Person; then: () => void; main?: boolean }) => <>{chat(p) && <a className={`btn small ${main ? 'main' : ''}`} href={chat(p)} target="_blank" rel="noopener noreferrer" aria-label={`Ask ${p.name} on WhatsApp`} onClick={() => mark(p, then)}><MessageCircle size={16} />WhatsApp</a>}<Button size="small" icon={Copy} aria-label={`Copy the message for ${p.name}`} onClick={() => { void copy(p.message, 'Message copied, with their own link'); mark(p, then) }}>Copy</Button></>
const where = (p: Person) => (p.opened ? `Opened the link ${day(p.opened)}` : p.asked ? `Asked ${day(p.asked)}` : 'Not asked yet')

/** On one application or profile that has no skills. */
export function AskThem({ id, name }: { id: string; name: string }) {
  const d = useGet<Person>(can('candidates', 3) ? `/api/skill-asks/${id}` : null), p = d.data; if (!p || p.done) return null
  return <Alert><b>No skills chosen yet.</b> {`The form did not ask when ${name.split(' ')[0]} applied. Send a private link where they tap their own skills, and they show up here by themselves.`} <span className="soft">{where(p)}.</span><span className="row wrap mt"><Ways p={p} main then={() => void d.reload()} /></span></Alert>
}
/** On the list of applications: everybody who still has no skills. */
export function AskEveryone() {
  const [open, setOpen] = useState(false), [q, setQ] = useState(''), find = useDeferredValue(q.trim()), d = useGet<any>(can('candidates', 3) ? '/api/skill-asks' + (find ? '?q=' + encodeURIComponent(find) : '') : null), old = useRef<any>(null), x = d.data ?? old.current; if (d.data) old.current = d.data; if (!x?.left && !open) return null
  const again = () => void d.reload(), shut = () => { setOpen(false); stale('/api/r/applicants') }
  return <><Button icon={ListChecks} onClick={() => setOpen(true)}>{`Ask for skills (${num(x.left)})`}</Button>
    {open && <Dialog wide title="Ask applicants for their skills" text="They applied before the form asked. What they tap shows on their application, their profile and every shortlist by itself." onClose={shut} foot={<Button kind="main" onClick={shut}>Done</Button>}>{x && <div className="stack">
      <Figures items={[{ label: 'Have skills', value: num(x.have), note: `of ${num(x.total)} people` }, { label: 'Still without', value: num(x.left) }, { label: 'Asked, no answer yet', value: num(x.asked) }, { label: 'Used the link', value: num(x.chose) }]} />
      <section className="stack tight"><h3>One link for everybody</h3><p className="soft">Post it in your WhatsApp group. Each person finds their application with the email and WhatsApp number they applied with.</p><p className="sl-link">{x.link}</p><div className="row wrap"><Button kind="main" icon={Copy} onClick={() => copy(x.group, 'Message copied')}>Copy the message</Button><Button icon={Link2} onClick={() => copy(x.link, 'Link copied')}>Copy only the link</Button></div></section>
      <section className="stack tight"><h3>Or ask one person</h3><p className="soft">WhatsApp opens with the message and their own private link in it. You press send.</p>{(x.left > 10 || q) && <input className="in" type="search" aria-label="Find somebody by name or email" placeholder="Find somebody by name or email" value={q} onChange={(e) => setQ(e.target.value)} />}{x.people.length ? <div className="ask-list">{x.people.map((p: Person) => <div key={p.id}><div><A className="link" to={`/r/applicants/${p.id}`}>{p.name}</A><small className="soft">{where(p)}</small></div><Tag v={p.stage} /><span className="row"><Ways p={p} then={again} /></span></div>)}</div> : <Empty icon={ListChecks} title={q ? 'Nobody by that name is still without skills' : 'Everybody has skills now'} />}{x.found > x.people.length && <p className="soft">Showing {num(x.people.length)} of {num(x.found)}. Type a name to find somebody else.</p>}</section></div>}</Dialog>}</>
}
