import { useEffect, useState } from 'react'
import { FlaskConical, Phone, PhoneOff } from 'lucide-react'
import { OUTCOMES } from '../../shared/schema.ts'
import { Button, Dialog, Tag } from './ui.tsx'

// Deliberately isolated from the phone, API, user preferences and real leads.
// Closing the dialog unmounts all practice state, including pending timers.
const samples = ['Avery · Sample Studio', 'Morgan · Demo Dental', 'Sam · Example Services']
type Phase = 'ready' | 'ringing' | 'connected' | 'ended' | 'next' | 'done'

export function DialPractice({ auto = false }: { auto?: boolean }) {
  const [open, setOpen] = useState(false)
  return <>
    <Button icon={FlaskConical} onClick={() => setOpen(true)}>Test mode</Button>
    {open && <Practice auto={auto} close={() => setOpen(false)} />}
  </>
}

function Practice({ auto, close }: { auto: boolean; close: () => void }) {
  const [phase, setPhase] = useState<Phase>('ready')
  const [running, setRunning] = useState(auto)
  const [results, setResults] = useState<string[]>([])
  const [keys, setKeys] = useState('')
  const [notes, setNotes] = useState('')
  const [delay, setDelay] = useState(1)
  const index = results.length
  const active = phase === 'ringing' || phase === 'connected'
  useEffect(() => {
    if (phase !== 'next') return
    const timer = setTimeout(() => setPhase('ringing'), delay * 1000)
    return () => clearTimeout(timer)
  }, [phase, delay])
  function outcome(label: string) {
    setResults([...results, label])
    setKeys('')
    setNotes('')
    setPhase(index + 1 === samples.length ? 'done' : running ? 'next' : 'ready')
  }
  return <Dialog title={auto ? 'Test mode · Auto dialer' : 'Test mode · Manual dial'}
    text="Practice with fictional contacts. No calls, recordings or results are saved. Zoom stays disconnected from this exercise."
    onClose={close} foot={<Button onClick={close}>Exit test mode</Button>}>
    <div className="stack">
      <div className="row wrap">
        <Tag tone="good">Simulation only</Tag>
        <span className="grow">{index} of {samples.length} completed</span>
        {auto && phase !== 'done' && <Button size="small" onClick={() => {
          if (phase === 'next') setPhase('ready')
          setRunning(!running)
        }}>{running ? 'Stop auto-dial' : 'Resume auto-dial'}</Button>}
      </div>
      {phase !== 'done' && <>
        <div aria-live="polite">
          <h3>{samples[index]}</h3>
          <p>(202) 555-010{index + 1} · {({ready:'Ready', ringing:'Ringing', connected:'Connected', ended:'Call ended', next:'Next call queued'})[phase]}</p>
        </div>
        {phase === 'ready' && <>
          {auto && <label>Delay between practice calls<select className="in" value={delay} onChange={e=>setDelay(Number(e.target.value))}>
            {[0,1,2,3].map(n=><option key={n} value={n}>{n ? n+' second'+(n===1?'':'s') : 'Instant'}</option>)}
          </select></label>}
          <Button kind="main" icon={Phone} onClick={() => setPhase('ringing')}>Simulate call</Button>
        </>}
        {active && <div className="row wrap">
          {phase === 'ringing' && <Button kind="main" onClick={() => setPhase('connected')}>Simulate answer</Button>}
          <Button icon={PhoneOff} onClick={() => setPhase('ended')}>Hang up</Button>
        </div>}
        {phase === 'connected' && <>
          <output>Keypad · {keys || 'Try a phone menu'}</output>
          <div className="manual-keys">{[...'123456789*0#'].map(k =>
            <Button key={k} onClick={()=>setKeys(v=>(v+k).slice(-24))}>{k}</Button>)}</div>
        </>}
        {(active || phase === 'ended') && <>
          <label>Practice notes<input className="in" autoComplete="off" value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Discarded after this result" /></label>
          <b>Choose a result</b>
          <div className="row wrap">{OUTCOMES.map(label=><Button key={label} size="small" onClick={()=>outcome(label)}>{label}</Button>)}</div>
        </>}
      </>}
      {results.length > 0 && <ul className="list">{results.map((result,i)=><li key={i}><span className="grow">{samples[i]}</span>{result}</li>)}</ul>}
      {phase === 'done' && <Button onClick={()=>{setResults([]);setPhase('ready')}}>Practice again</Button>}
    </div>
  </Dialog>
}
