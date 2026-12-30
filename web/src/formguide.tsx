// A guide that opens and closes on a form: what to do and what to avoid, with a small drawing where one helps.
// Written as a note: a line with a number starts a part, a line with "-" is something to do, a line with "x" is something to avoid.
import { useId, useRef, useState, type ReactNode } from 'react'
import { BookOpen, Check, Mic, Pause, ChevronDown, Image as Wall, ListChecks, MessageCircle, Shirt, Smartphone, Sun, X } from 'lucide-react'
import { guideParts, type Item } from '../../shared/forms.ts'

const SKIN = '#8a5a3c', HAIR = '#1d1512', SUIT = '#22314a'
/** Somebody from the chest up, the way a video shows them. */
const Person = ({ casual, her }: { casual?: boolean; her?: boolean }) => <g>{her && <path d="M88 112c-8-20-4-40-2-54 3-22 17-32 34-32s31 10 34 32c2 14 6 34-2 54-10 6-54 6-64 0z" fill={HAIR} />}
  <path d="M66 150c0-31 22-44 54-44s54 13 54 44z" fill={casual ? '#d9772b' : SUIT} />{casual ? <path d="M104 107q16 15 32 0l-4-6h-24z" fill={SKIN} /> : <><path d="M101 107l19 43 19-43-8-5h-22z" fill="#fff" />{!her && <path d="M120 116l5 7-3 27h-4l-3-27z" fill="#0b7a45" />}<path d="M101 107l-11 5 24 38h6zM139 107l11 5-24 38h-6z" fill="#18243a" /></>}
  <path d="M109 88h22v18q-11 9-22 0z" fill="#7a4d32" /><ellipse cx="120" cy="66" rx="25" ry="30" fill={SKIN} /><path d="M94 64c-4-31 13-39 26-39s30 8 26 39c-3-15-8-21-26-21s-23 6-26 21z" fill={HAIR} />
  {casual ? <><path d="M91 48c0-22 14-28 29-28s29 6 29 28z" fill="#b3261e" /><path d="M88 46h50q22 1 26 8H88z" fill="#8f1d17" /><path d="M98 60h19v9q-9 6-19 0zM123 60h19v9q-10 6-19 0zM116 62h8v2h-8z" fill="#111" /></> : <><circle cx="110" cy="66" r="2.6" fill={HAIR} /><circle cx="130" cy="66" r="2.6" fill={HAIR} /></>}
  <path d={casual ? 'M112 84h16' : 'M110 80q10 9 20 0'} fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" /></g>
/** The same person from the side, looking at a phone. */
const Side = ({ arm }: { arm?: boolean }) => <g><path d="M12 150c0-30 12-46 36-46s36 14 38 46z" fill={SUIT} /><path d="M38 86h20v22q-10 6-20 0z" fill="#7a4d32" /><path d="M24 62c0-20 12-31 28-31s26 12 26 27l7 11-7 2c0 14-6 22-18 22-24 0-36-10-36-31z" fill={SKIN} /><path d="M22 66c-5-26 10-41 31-41 14 0 24 7 26 20-14-3-24 0-29 7-4 6-3 16-10 22-7 4-14 0-18-8z" fill={HAIR} /><circle cx="70" cy="58" r="2.6" fill={HAIR} />{arm && <path d="M52 128q38 12 82-4" fill="none" stroke={SUIT} strokeWidth="15" strokeLinecap="round" />}</g>
const Pic = ({ children, back }: { children: ReactNode; back: string }) => <svg viewBox="0 0 240 150" aria-hidden><rect width="240" height="150" fill={back} />{children}</svg>
const plant = <g><path d="M196 122h24l-4 28h-16z" fill="#c9793f" /><path d="M208 122c-3-22-17-26-20-38 14 2 20 12 20 24 0-16 6-28 18-32 0 18-12 24-15 46z" fill="#2f7d4f" /></g>
const blocks = <g stroke="#6f6a63" strokeWidth="3">{[0, 30, 60, 90, 120].flatMap((y, r) => [-30, 30, 90, 150, 210].map((x) => <rect key={`${x}-${y}`} x={x + (r % 2 ? 30 : 0)} y={y} width="60" height="30" fill={(x + y) % 4 ? '#a8a299' : '#9a948b'} />))}</g>
const PICS: Record<string, [ReactNode, ReactNode]> = {
  wall: [<Pic back="#e6ece8"><rect x="26" y="26" width="42" height="32" rx="2" fill="#fff" stroke="#b8a27c" strokeWidth="4" /><path d="M33 52l10-14 8 9 5-5 7 10z" fill="#8fb6a0" />{plant}<Person /></Pic>, <Pic back="#a8a299">{blocks}<path d="M0 0h84l-12 22 9 16-20 18 5 20-26 10-12 28-28 6z" fill="#79a7b5" /><path d="M196 0v30l8 8v14" fill="none" stroke="#222" strokeWidth="3" /><Person /></Pic>],
  light: [<Pic back="#e6ece8"><path d="M0 14L96 40v74L0 132z" fill="#fff3c4" /><path d="M0 14h12v118H0z" fill="#ffc83d" />{plant}<Person her /></Pic>, <Pic back="#4b4338">{plant}<Person her /><rect width="240" height="150" fill="#080604" opacity=".74" /><path d="M186 0v22" stroke="#8d8577" strokeWidth="3" /><circle cx="186" cy="31" r="22" fill="#e0a02d" opacity=".25" /><circle cx="186" cy="31" r="9" fill="#e0a02d" /></Pic>],
  phone: [<Pic back="#e6ece8"><Side /><path d="M84 58h78" stroke="#0b7a45" strokeWidth="3" strokeDasharray="6 6" /><rect x="140" y="132" width="100" height="18" fill="#a9764a" /><rect x="154" y="116" width="66" height="16" rx="2" fill="#0b7a45" /><rect x="160" y="101" width="58" height="15" rx="2" fill="#d9772b" /><rect x="156" y="87" width="62" height="14" rx="2" fill="#35527d" /><path d="M176 87l18-10v10z" fill="#666" /><rect x="168" y="32" width="10" height="55" rx="4" fill="#111" /></Pic>, <Pic back="#e6ece8"><Side arm /><path d="M80 61l52 42" stroke="#b3261e" strokeWidth="3" strokeDasharray="6 6" /><g transform="rotate(-38 146 116)"><rect x="140" y="88" width="10" height="56" rx="4" fill="#111" /></g><circle cx="138" cy="124" r="9" fill={SKIN} /><path d="M170 84q9 8 5 19M184 76q14 13 8 31M150 146q14 2 22-6" fill="none" stroke="#b3261e" strokeWidth="4" strokeLinecap="round" /></Pic>],
  look: [<Pic back="#e6ece8"><Person her /><path d="M34 40V16h26M180 16h26v24M34 116v22h26M180 138h26v-22" fill="none" stroke="#0b7a45" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /></Pic>, <Pic back="#e6ece8"><g transform="translate(62 14) rotate(9 120 90)"><Person casual /></g><path d="M34 40V16h26M180 16h26v24M34 116v22h26M180 138h26v-22" fill="none" stroke="#b3261e" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /></Pic>],
}
const about = (t: string): [typeof Sun, string] => /\b(background|wall|room)\b/i.test(t) ? [Wall, 'wall'] : /\blight(ing)?\b/i.test(t) ? [Sun, 'light'] : /\b(phone|camera)\b/i.test(t) ? [Smartphone, 'phone'] : /\b(look|wear|dress|clothes)\b/i.test(t) ? [Shirt, 'look'] : /\b(talk|speak|voice|say)\b/i.test(t) ? [MessageCircle, ''] : [ListChecks, '']

export function Guide({ i }: { i: Item }) {
  const [open, setOpen] = useState(false), id = useId(), top = useRef<HTMLElement>(null), btn = useRef<HTMLButtonElement>(null), { lead, parts } = guideParts(i.help ?? '')
  const shut = () => { setOpen(false); requestAnimationFrame(() => { btn.current?.focus({ preventScroll: true }); top.current?.scrollIntoView({ block: 'start' }) }) }
  return <section ref={top} className="gd" data-open={open || undefined}>
    <div className="gd-top"><BookOpen size={36} aria-hidden /><div><h2>{i.label}</h2>{lead.map((l) => <p key={l}>{l}</p>)}</div><button ref={btn} type="button" className="gd-btn" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{open ? 'Close the guide' : 'Open the guide'}<ChevronDown size={20} aria-hidden /></button></div>
    <div id={id} hidden={!open} className="gd-in">{open && <>{parts.map((p) => { const [I, k] = about(p.title), two = PICS[k]; return <div key={p.title} className="gd-part"><h3><I size={24} aria-hidden />{p.title}</h3>
      <div className={p.no.length ? 'gd-two' : undefined}>{([['yes', p.yes, 'Do this', Check], ['no', p.no, 'Not this', X]] as [string, string[], string, typeof Check][]).map(([c, L, word, M], n) => (L.length ? <div key={c} className={`gd-${c}`}>{two && <div className="gd-pic">{two[n]}</div>}<h4><M size={18} strokeWidth={3.2} aria-hidden />{word}</h4><ul>{L.map((x) => <li key={x}>{x}</li>)}</ul></div> : null))}</div></div> })}
      <div className="gd-shut"><button type="button" className="gd-btn" onClick={shut}><X size={20} aria-hidden />Close the guide</button></div></>}</div>
  </section>
}

/** Words people read out loud, such as a call script for a video. Large, one line for each line that was written, with // shown as a short pause. */
export function Script({ i }: { i: Item }) {
  return <section className="sc"><h2><Mic size={22} aria-hidden />{i.label}</h2>{(i.help ?? '').split('\n').map((l) => l.trim()).filter(Boolean).map((l, n) => <p key={n}>{l.split('//').map((w, k) => <span key={k}>{k > 0 && <span className="sc-wait"><Pause size={15} fill="currentColor" aria-hidden />Short pause</span>}{w}</span>)}</p>)}</section>
}
