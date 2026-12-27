import { useEffect, useLayoutEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { CalendarDays, Crown, Diamond, Sparkles } from 'lucide-react'
import { accents, occasions, personal, type Personal } from '../../shared/personal.ts'
import { get, isOmira, useUser } from './lib.ts'
import { Avatar } from './ui.tsx'
import { Artwork, Ambience } from './personal-art.tsx'
import { armSound, win } from './personal-events.ts'
import './personal.css'

export function mine() {
  const s = get().session, u = s?.user
  return personal(!isOmira() ? undefined : u?.prefs?.personal, !!u && (u.role === 'owner' || u.id === s?.executiveId))
}
const collections: Record<string,string[]> = {
  Motivational: ['A single good call can turn a day around.', 'Make the next step small enough to take today.', 'Start where you are. Leave it better.'],
  Business: ['A promise kept is a reason to come back.', 'Good service starts with a better question.', 'Leave every client clear about what happens next.'],
  Inspirational: ['A little patience gives good ideas room to grow.', 'Someone remembers the kindness you hardly noticed.', 'A team grows one thoughtful conversation at a time.'],
  'Faith-based': ['Walk by faith, one decision at a time.', 'Begin with gratitude. Work with grace.', 'Let your work be an act of service.']
}
export function tint(p: Personal) {
  return { '--personal': accents[(p.executive ? p.executiveAccent : p.accent) as keyof typeof accents] } as CSSProperties
}
function useClock(zone?: string | null) {
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick(v => v + 1), 60000)
    return () => clearInterval(timer)
  }, [])
  const t = new Date(), timeZone = zone || undefined
  const day = t.toLocaleDateString('sv-SE',{timeZone})
  const h = Number(new Intl.DateTimeFormat('en-US',{timeZone,hour:'numeric',hourCycle:'h23'}).format(t))
  return { day, hi: h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening', period: h < 6 || h >= 18 ? 'night' : h < 12 ? 'sunrise' : 'afternoon' }
}
export function Portrait({ size, draft }: { size?: 'small'|'big'; draft?: Personal }) {
  const u = useUser(), p = draft ?? mine(), special = occasions(p,useClock(u.timezone).day,u.personalDates)
  const av = <Avatar size={size} name={p.name || u.name} src={u.avatar} />
  if (p.frame === 'Standard' && !p.executive && !special.birthday && p.accent === 'Standard') return av
  return <span className="portrait" style={tint(p)} data-frame={p.frame === 'Standard' && p.executive ? 'Metallic' : p.frame} data-birthday={special.birthday || undefined}>{av}</span>
}
export function Identity({ small, role }: { small?: boolean; role: string }) {
  const u = useUser(), p = mine()
  return <><Portrait size={small ? 'small' : undefined}/><span className={'identity' + (small ? '' : ' grow')} style={tint(p)} data-gold={p.executive || undefined}>
    {(!small || p.name) && <b>{p.name || u.name}</b>}
    {small && !p.name && !p.executive ? role : <small>{p.executive && (u.role === 'owner' ? <Crown size={14}/> : <Diamond size={14}/>)}{role}</small>}
  </span></>
}
export function Cover({ draft }: { draft?: Personal }) {
  const p = draft ?? mine()
  if (p.cover === 'None') return null
  return <div style={tint(p)} className="personal-cover"><Artwork scene={p.cover}/></div>
}

export function Hero({ today, quote, children, draft, goal }: { today: string; quote?: {text:string;by?:string}; children?:ReactNode; draft?:Personal; goal?:{now:number;target:number;by:string} }) {
  const u = useUser(), p = draft ?? mine(), {day,hi,period} = useClock(u.timezone)
  const {birthday,years} = occasions(p,day,u.personalDates), owner = u.role === 'owner'
  const art = p.executive && p.art === 'Original' ? owner ? 'Crown' : 'Arc' : p.art
  const list = collections[p.collection]
  const line = p.collection === 'My own' ? p.quote : list?.[Math.floor(Date.parse(day)/86400000)%list.length]
  const styled = p.executive || p.name || p.motto || art !== 'Original' || birthday || years
  useEffect(() => {
    if (draft || !goal || !goal.target || goal.now < goal.target || !p.victories) return
    const key = 'goal:' + u.id + ':' + goal.by + ':' + goal.target
    if (localStorage.getItem(key)) return
    localStorage.setItem(key,'1')
    win('Omira reached its client goal')
  }, [goal?.now, goal?.target, goal?.by, u.id, p.victories, draft])
  return <section className="hero personal-hero" aria-label={draft ? 'Preview' : 'Today'} style={tint(p)}
    data-art={art !== 'Original' || undefined} data-gold={p.executive || undefined}
    data-tint={p.accent !== 'Standard' || p.executive || undefined} data-light={p.lighting ? period : undefined}>
    <Artwork scene={art}/><Ambience effect={p.ambient}/>
    <p className="when">{draft && <Portrait draft={p}/>}
      {p.executive ? owner ? <Crown size={17}/> : <Diamond size={17}/> : <CalendarDays size={17}/>}{today}</p>
    {styled ? <>
      <h1>{birthday ? 'Happy birthday' : hi}, {p.name || u.name.split(' ')[0]}</h1>
      {years > 0 && <p className="tenure">Happy work anniversary! Thank you for {years} {years === 1 ? 'year' : 'years'} with Omira.</p>}
      {p.motto && <p data-sensitive>{p.motto}</p>}
    </> : <><h1>Today at a glance</h1><p>{hi}, {u.name.split(' ')[0]}. Sales, team and operations in one place.</p></>}
    {p.collection === 'Standard' && quote && <figure className="quote"><blockquote>{quote.text}</blockquote>{quote.by && <figcaption>{quote.by}</figcaption>}</figure>}
    {line && <blockquote className="daily-line" data-sensitive={p.collection === 'My own' || undefined}>{line}</blockquote>}
    {children}
  </section>
}

export function PersonalEffects() {
  const u = useUser(), p = mine(), {day} = useClock(u.timezone), {birthday,years} = occasions(p,day,u.personalDates)
  const [message, show] = useState(''), [event, bump] = useState(0)
  const audible = [p.messages,p.tasks,p.appointments].some(x => x !== 'Silent')
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.motion = p.motion
    return () => { delete root.dataset.motion }
  },[p.motion])
  useEffect(() => {
    if (!audible) return
    window.addEventListener('pointerdown',armSound)
    window.addEventListener('keydown',armSound)
    return () => { window.removeEventListener('pointerdown',armSound); window.removeEventListener('keydown',armSound) }
  },[audible])
  useEffect(() => {
    const receive = (e: Event) => {
      if (!mine().victories) return
      show((e as CustomEvent<string>).detail)
      bump(n => n+1)
    }
    window.addEventListener('omira-win',receive)
    return () => window.removeEventListener('omira-win',receive)
  },[])
  useEffect(() => {
    const tag = birthday ? 'Happy birthday' : years ? 'Happy work anniversary' : p.welcome ? 'Welcome back' : ''
    if (!tag) { show(''); return }
    const key = 'greeting:' + u.id + ':' + tag
    if (localStorage.getItem(key) === day) return
    localStorage.setItem(key,day)
    show(tag + ', ' + (p.name || u.name.split(' ')[0]))
    bump(n => n+1)
  },[birthday,years,p.welcome,day,u.id])
  useEffect(() => {
    if (!message) return
    const id = setTimeout(() => show(''), 3200)
    return () => clearTimeout(id)
  },[message,event])
  return message ? <aside key={event} role="status" className="personal-moment" data-gold={p.executive || undefined} style={tint(p)}>
    <Portrait/><b>{message}</b><Sparkles size={20}/></aside> : null
}
