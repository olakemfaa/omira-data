// The skills question on an application: everything an assistant can do, in groups, to tap. What they choose becomes the skills on their profile.
import { useState } from 'react'
import { Briefcase, Check, Headphones, type LucideIcon, Megaphone, MonitorCog, PhoneCall, Plus, Search, Sparkles, Users, Wallet, X } from 'lucide-react'
import { OTHER, type Item } from '../../shared/forms.ts'
import { SKILL_GROUPS, SKILLS } from '../../shared/schema.ts'

const LOOK: Record<string, LucideIcon> = { 'Calls and sales': PhoneCall, 'Customer service': Headphones, 'Office and admin': Briefcase, Money: Wallet, 'Marketing and creative': Megaphone, 'Websites and tech': MonitorCog, 'People and industry': Users }
/** What people call it, when our own word is another one. */
const ALSO: Record<string, string> = { 'Customer support': 'customer service care', 'Email and calendar': 'inbox management diary', 'Cold calling': 'telemarketing outbound', 'Appointment setting': 'booking appointments', 'Social media': 'facebook instagram tiktok', 'Graphic design': 'canva photoshop', Spreadsheets: 'excel google sheets', Writing: 'copywriting content blog', 'Search engine optimization': 'seo', 'Working with AI tools': 'chatgpt claude', 'Website building': 'wordpress web design', 'Online store management': 'shopify ecommerce', 'Hiring and HR': 'recruitment human resources', 'Invoicing and billing': 'invoice', Bookkeeping: 'accounting quickbooks', 'Lead research': 'lead generation', 'CRM updates': 'hubspot salesforce', 'Executive assistance': 'personal assistant' }
/** A question that fills in the skills, with enough of our own skills in it to be worth groups. */
export const asksSkills = (i: Item) => i.type === 'multi' && i.maps === 'skills' && (i.options ?? []).filter((x) => SKILLS.includes(x)).length > 7

export function SkillChoice({ i, value, onChange, id }: { i: Item; value: any; onChange: (v: any) => void; id: string }) {
  const [q, setQ] = useState(''), v: string[] = Array.isArray(value) ? value : [], opts = i.options ?? [], mine = v.filter((x) => !x.startsWith(OTHER)), more = v.find((x) => x.startsWith(OTHER))?.slice(OTHER.length) ?? '', s = q.trim().toLowerCase(), own = opts.filter((x) => !SKILLS.includes(x))
  const groups = [...SKILL_GROUPS, ...(own.length ? [['More', own] as [string, string[]]] : [])].map(([g, l]) => { const all = l.filter((x) => opts.includes(x)); return { g, all, on: all.filter((x) => mine.includes(x)).length, l: all.filter((x) => !s || `${x} ${g} ${ALSO[x] ?? ''}`.toLowerCase().includes(s)) } }).filter((x) => x.l.length)
  const flip = (o: string) => onChange(v.includes(o) ? v.filter((x) => x !== o) : [...v, o])
  return <div className="sk" role="group" aria-labelledby={id + '-l'}>
    <div className="sk-top"><label className="sk-find"><Search size={19} aria-hidden /><input type="search" value={q} aria-label="Search skills" placeholder="Search skills" enterKeyHint="search" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); e.stopPropagation(); const l = groups.flatMap((x) => x.l); if (s && l.length === 1) { if (!v.includes(l[0]!)) flip(l[0]!); setQ('') } }} />{q && <button type="button" aria-label="Clear the search" onClick={() => setQ('')}><X size={18} /></button>}</label><b className="sk-count" role="status">{mine.length ? `${mine.length} chosen` : 'None yet'}</b></div>
    {groups.map(({ g, l, on }) => { const I = LOOK[g] ?? Sparkles; return <section key={g} className="sk-group" role="group" aria-label={g}><h3><I size={20} aria-hidden /><span>{g}</span>{on > 0 && <small>{on}</small>}</h3><div>{l.map((o) => { const has = v.includes(o); return <button key={o} type="button" className="sk-chip" aria-pressed={has} onClick={() => flip(o)}>{has ? <Check size={17} strokeWidth={3} aria-hidden /> : <Plus size={17} aria-hidden />}{o}</button> })}</div></section> })}
    {!groups.length && <p className="sk-none">{i.other ? `"${q.trim()}" is not in the list. Write it in the box below.` : `"${q.trim()}" is not in the list.`}</p>}
    {i.other && <label className="sk-more"><span>Anything else you are good at?</span><input className="in" value={more} maxLength={280} placeholder="Write it here" onChange={(e) => { const rest = v.filter((x) => !x.startsWith(OTHER)), t = e.target.value; onChange(t.trim() ? [...rest, OTHER + t] : rest) }} /></label>}
  </div>
}
