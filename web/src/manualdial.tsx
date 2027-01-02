import { DialPractice } from './dialpractice.tsx'
import { useEffect, useRef, useState } from 'react'
import { Delete, LockKeyhole, Phone, PhoneCall } from 'lucide-react'
import { ago, useAct, useGet, usePage } from './lib.ts'
import { Button, Card, Empty, Head, Load, Seg, Tag } from './ui.tsx'
import { Objections } from './briefs.tsx'
import { ScriptPick, ScriptTalk, useFill } from './scripts.tsx'
import { usePrivacy } from './privacy.tsx'
import { callNow, CloseEarlier } from './phone.tsx'
import { ZoomControls } from './zoomcontrols.tsx'
import { CallControlsSetup, DialerHelper } from './dialerhelper.tsx'
import { askInline, showZoom, useZoomLine } from './zoomphone.ts'
import { openPhone } from './ringcentral.tsx'

type Recent = { id: string; number: string; title: string; started_at: string; ended_at: string | null; outcome: string | null }
const letters = ['', '', 'ABC', 'DEF', 'GHI', 'JKL', 'MNO', 'PQRS', 'TUV', 'WXYZ']

/** The script and the answers, for a call without a campaign. */
function HelpCard({ x, reload }: { x: any; reload: () => unknown }) {
  const fill = useFill(), [tab, setTab] = useState('script'); if (!x.scripts?.length) return null
  return <section className="card con-help manual-script"><header className="row wrap"><Seg label="Help beside the call" value={tab} onChange={setTab} options={[['script', 'Script'], ['no', 'Objections']]} /><ScriptPick x={x} onChange={reload} label="Which script are you using?" /></header>
    <div className="con-read">{tab === 'script' ? x.script && <ScriptTalk key={x.script.id} script={x.script} fill={fill} onObjections={() => setTab('no')} /> : x.objections.length ? <Objections items={x.objections} fill={fill} /> : <p className="soft">This script has no answers to objections.</p>}</div></section>
}

export default function ManualDial() {
  usePage('Manual dial')
  useEffect(askInline,[])
  const d = useGet('/api/call/recent', 15), [busy, act] = useAct(), [number, setNumber] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const digits = number.replace(/\D/g, '')
  const hidden = usePrivacy(), line = useZoomLine()
  const valid = !hidden && /^\+?[\d(). -]+$/.test(number) && (number.startsWith('+') ? /^[1-9]\d{6,14}$/.test(digits) : /^(1)?\d{10}$/.test(digits))
  const select = (value: string) => { setNumber(value); input.current?.focus() }
  return <div className="page">
    <Head title="Manual dial" text="Call a number without a campaign.">{!busy && !line.id && <DialPractice />}</Head>
    <Load of={d}>{({ provider, recent, mustLog, locked, ...help }) => <> <div className="manual-dial">
      {provider==='zoom' && line.id ? <Card title="In-call keypad"><ZoomControls key={line.id} id={line.id} full /></Card> : <Card title="Dial pad" acts={provider === 'ringcentral'
        ? <Button kind="plain" size="small" icon={PhoneCall} onClick={openPhone}>Open RingCentral</Button>
        : provider === 'zoom' ? <Button kind="plain" size="small" icon={PhoneCall} onClick={showZoom} title={line.ready ? 'Omira call controls connected. Open Zoom Phone settings.' : 'Sign in or check the phone connection.'}>{line.ready ? 'Controls connected' : 'Open Zoom Phone'}</Button> : <Tag tone="idle">Device phone</Tag>}>
        <form className="stack" onSubmit={e => {
          e.preventDefault()
          if (valid && !busy && !locked) void act(() => callNow({ number }))
        }}>
          {hidden && <p className="soft">Show sensitive information to dial a number.</p>}
          <div className="manual-number">
            <input className="in" aria-label="Phone number" ref={input} disabled={hidden} type="tel" autoComplete="off" placeholder="Enter or paste a number" maxLength={40}
              value={number} onChange={e => setNumber(e.target.value.trimStart())} />
            {number && <button type="button" className="link" onClick={() => select('')}>Clear</button>}
          </div>
          <small className="soft">Use 10 digits for the US or Canada. For other countries, start with + and the country code.</small>
          {provider === 'zoom' && <CloseEarlier number={number} />}
          <div className="manual-keys">
            {['1','2','3','4','5','6','7','8','9','+','0'].map(key =>
              <button type="button" className="btn" key={key} aria-label={key} disabled={hidden || (key === '+' ? !!number : digits.length >= 15)}
                onClick={() => setNumber(n => n + key)}>{key}<small aria-hidden>{letters[Number(key)]}</small></button>)}
            <button type="button" className="btn" aria-label="Delete last digit" disabled={!number} onClick={() => setNumber(n => n.slice(0,-1))}><Delete size={21} /></button>
          </div>
          {locked ? <Button wide size="big" kind="main" icon={LockKeyhole} onClick={() => dispatchEvent(new Event('log-first'))}>Log your last call first</Button>
            : <Button wide size="big" type="submit" kind="main" icon={Phone} disabled={!valid} busy={busy}>Call</Button>}
          {mustLog && <p className="log-rule"><LockKeyhole size={17} aria-hidden /><span>{locked ? <><b>Calling is locked.</b> Log your call with {locked}, then you can call again.</> : <><b>Every call needs a result.</b> When a call ends, calling locks until you log it.</>}</span></p>}
        </form>
        {provider === 'zoom' && <>{line.outdated && <small>Use a compatible Omira Call Controls extension (1.0.2 or later in 1.0).</small>}<CallControlsSetup /><DialerHelper /></>}
      </Card>}
      <Card title="Your recent calls" text="Select a number to put it on the dial pad.">
        {recent.length ? <div className="list">{recent.map((c: Recent) =>
          <button key={c.id} onClick={() => select(c.number)}>
            <span className="grow">{c.title || c.number}<small>{c.title !== c.number && c.number + ' · '}{ago(c.started_at)}</small></span>
            {c.outcome && <Tag v={c.outcome} />}
          </button>)}</div> : <Empty icon={PhoneCall} title="No recent calls" text="The last six numbers you call will appear here." />}
      </Card>
    </div><HelpCard x={help} reload={d.reload} /></>}</Load>
  </div>
}
