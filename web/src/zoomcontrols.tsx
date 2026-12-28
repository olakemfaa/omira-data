import { useEffect, useId, useRef } from 'react'
import { Ellipsis, Grip, PhoneOff, X } from 'lucide-react'
import { oops } from './lib.ts'
import { Button, Icon } from './ui.tsx'
import { confirmZoomEnded, resetKeypad, showZoom, useZoomLine, waitForZoom, zoomTone } from './zoomphone.ts'

/** Zoom was asked to call and has said nothing, as happens without a signed-in desktop app. */
export function ZoomSilent() {
  return <div role="alert"><b>Zoom has not started this call.</b> Open Zoom Workplace on this computer, signed in to the same account as the Zoom panel. If its Phone tab asks to confirm the call, press Call there. It carries the sound, so keep it open. It can stay minimized.</div>
}
const labels = ['','','ABC','DEF','GHI','JKL','MNO','PQRS','TUV','WXYZ']
export function ZoomControls({ id, full = false, hang }: { id:string; full?:boolean; hang?:()=>void }) {
  const line = useZoomLine(), pad = useRef<HTMLDivElement>(null), name = useId()
  const bound = line.id === id && line.bound && line.ready
  const enabled = bound && line.connected && !line.ending && !line.keypadFailed
  const end = () => hang ? hang() : void waitForZoom(id, false).catch(oops)
  const press = (key:string) => void zoomTone(id,key).catch(oops)
  useEffect(() => {
    if (!enabled) return
    const send = (e:KeyboardEvent) => {
      if (!full && !pad.current?.matches(':popover-open')) return
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || !/^[0-9*#]$/.test(e.key)) return
      if ((e.target as HTMLElement).closest('input,select,textarea,[contenteditable=true]') || document.querySelector('dialog[open]:not(.rc-layer)')) return
      e.preventDefault()
      press(e.key)
    }
    addEventListener('keydown',send)
    return () => removeEventListener('keydown',send)
  },[enabled,full,id])
  const keypad = <div className="manual-keys" role="group" aria-label="In-call keypad">
    {Array.from('123456789*0#').map(key => <button type="button" key={key} className="btn" aria-label={'Send '+key}
      disabled={!enabled} onClick={()=>press(key)}>{key}<small aria-hidden>{labels[Number(key)]}</small></button>)}
  </div>
  const more = <Icon icon={Ellipsis} label="Open Zoom controls if the phone does not respond" onClick={showZoom} />
  const button = <Button icon={PhoneOff} className="omira-hang" busy={line.ending} disabled={!bound} onClick={end}>Hang up</Button>
  if (line.id===id && line.retry) return <div className="row wrap">
    <Button busy={line.saving} onClick={()=>void waitForZoom(id,false).catch(oops)}>
      {line.saving ? 'Saving call end…' : 'Retry saving call end'}
    </Button>
    {!line.saving && <small>Call ended. Save it before dialing again.</small>}
  </div>
  if (!line.ready || line.id !== id || !line.bound) return <div className="row wrap">
    {line.silent && line.id===id && <ZoomSilent />}
    <Button icon={PhoneOff} className="omira-hang" onClick={showZoom}
      title="Open the phone inside Omira, then press the red phone to hang up">End call &amp; keypad</Button>
    {full && <small className="soft">Use the red phone in the panel to hang up here.</small>}
    {!line.id && !line.blocked && <Button onClick={()=>void confirmZoomEnded(id,!!hang).catch(oops)}>I confirmed the call ended</Button>}
  </div>
  if (line.keypadFailed) return <div className="row wrap">
    <small>Keypad paused. Check which digits went through before continuing.</small>
    <Button onClick={()=>resetKeypad(id)}>Reset keypad</Button>{button}{more}
  </div>
  if (full) return <div className="stack"><b role="status">{line.ending ? 'Hanging up…' : enabled ? 'On a call' : 'Calling…'}</b>
    {keypad}<div className="row">{button}{more}</div></div>
  return <>
    <Button icon={Grip} disabled={!enabled} popoverTarget={name}>Keypad</Button>
    {button}{more}
    <div popover="auto" className="omira-tones" id={name} ref={pad}>
      <div className="row"><strong className="grow">In-call keypad</strong><Icon icon={X} label="Close keypad" onClick={()=>pad.current?.hidePopover()} /></div>
      {keypad}
    </div>
  </>
}
