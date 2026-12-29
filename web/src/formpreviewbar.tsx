// The bar over a form's preview: out of the preview in one press, back and next, and a list that goes straight to any question.
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronDown, X } from 'lucide-react'
import { leavePreview } from './lib.ts'

export type Spot = { key: string; label: string; n?: number; hint?: string; on?: boolean }
export type Part = { label: string; rows: Spot[] }
export function PreviewBar({ here, parts, back, next, go, gone = 0, clear }: { /** What is on the screen now. */ here?: string; parts?: Part[]; back?: () => void; next?: () => void; go?: (key: string) => void; /** Questions an answer took away. */ gone?: number; clear?: () => void }) {
  const [open, setOpen] = useState(false)
  return <div className="pv-bar"><button type="button" className="pv-shut" onClick={leavePreview}><X size={20} aria-hidden />Close preview</button>
    {parts && go && <><button type="button" className="pv-list" aria-haspopup="dialog" onClick={() => setOpen(true)}><span>{here}</span><ChevronDown size={20} aria-hidden /></button>
      <div className="pv-turn"><button type="button" aria-label="Back to the previous question" disabled={!back} onClick={back}><ArrowLeft size={20} aria-hidden />Back</button><button type="button" aria-label="On to the next question" disabled={!next} onClick={next}>Next<ArrowRight size={20} aria-hidden /></button></div>
      {open && <Places parts={parts} gone={gone} clear={clear} onClose={() => setOpen(false)} go={(k) => { setOpen(false); go(k) }} />}</>}
  </div>
}
function Places({ parts, go, gone, clear, onClose }: { parts: Part[]; go: (key: string) => void; gone: number; clear?: () => void; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null); useEffect(() => { box.current?.showModal(); const b = box.current?.querySelector<HTMLElement>('[aria-current]'); b?.scrollIntoView({ block: 'center' }); b?.focus({ preventScroll: true }) }, [])
  return <dialog ref={box} className="pv-box" aria-label="Go to a question" onClose={onClose} onClick={(e) => { if (e.target === box.current) onClose() }}><div>
    <header><h2>Go to a question</h2><button type="button" className="pv-x" aria-label="Close this list" onClick={onClose}><X size={22} aria-hidden /></button></header>
    <div className="pv-rows">{parts.map((p, i) => <section key={i}>{p.label && <h3>{p.label}</h3>}{p.rows.map((r) => <button type="button" key={r.key} aria-current={r.on || undefined} onClick={() => go(r.key)}><i>{r.n ?? ''}</i><span>{r.label}{r.hint && <small>{r.hint}</small>}</span>{r.on && <Check size={20} aria-hidden />}</button>)}</section>)}
      {gone > 0 && clear && <p>{gone === 1 ? 'One question is' : `${gone} questions are`} left out because of an answer you gave. <button type="button" onClick={() => { clear(); onClose() }}>Clear my answers</button></p>}</div>
  </div></dialog>
}
