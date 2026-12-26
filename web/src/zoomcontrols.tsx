import { useEffect, useId, useRef } from 'react'
import { Ellipsis, Grip, PhoneOff, X } from 'lucide-react'
import { oops } from './lib.ts'
import { Button, Icon } from './ui.tsx'
import { showZoom, useZoomLine, waitForZoom, zoomTone } from './zoomphone.ts'

const labels = ['','','ABC','DEF','GHI','JKL','MNO','PQRS','TUV','WXYZ']
export function ZoomControls({ id, full = false, hang }: { id:string; full?:boolean; hang?:()=>void }) {
  const line = useZoomLine(), pad = useRef<HTMLDivElement>(null), name = useId()
  const bound = line.id === id && line.bound && line.ready
  const enabled = bound && line.connected && !line.ending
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
  if (!line.ready || line.id !== id) return <div className="row wrap">
    <Button onClick={showZoom}>Zoom Phone controls</Button><small className="soft">Omira call controls unavailable in this tab.</small>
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
