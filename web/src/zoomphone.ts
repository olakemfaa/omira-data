import { useSyncExternalStore } from 'react'
import { api, oops, stale, toast } from './lib.ts'

export const zoomOrigin = 'https://applications.zoom.us'
export const showZoom = () => window.dispatchEvent(new CustomEvent('call-open', {detail:'zoom'}))
type Dial = {
  id: string
  number: string
  campaign: boolean
  zoomId?: string
  connected: boolean
  restore?: () => void
  clearTitle?: () => void
  ending?: { done: (error?: unknown) => void; result: Promise<void> }
  interference?: boolean
  timeout?: number
}
let frame: Window | null = null
let current: Dial | undefined
const ended = new Set<string>()
const digits = (s: string) => s.replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'')
const refresh = () => stale('/api/call','/api/dialer','/api/setting','/api/dashboard','/api/alerts','/api/sheets','/api/hub')
let changes = Promise.resolve()

let port: MessagePort | undefined, ready = false, seq = 0
const listeners = new Set<() => void>()
let status = { ready, id: '', bound: false, connected: false, ending: false }
function publish() {
  status = { ready: ready && !current?.interference, id: current?.id || '', bound: !!current?.zoomId, connected: !!current?.connected, ending: !!current?.ending }
  for (const notify of listeners) notify()
}
const subscribe = (notify: () => void) => { listeners.add(notify); return () => { listeners.delete(notify) } }
export const useZoomLine = () => useSyncExternalStore(subscribe, () => status)
const pending = new Map<number, (ok:boolean) => void>()
function control(call: Dial, action: 'tone' | 'end', digit?: string) {
  if (current !== call || call.interference || !ready || !port || !call.zoomId) return Promise.resolve(false)
  const id = call.zoomId, request = ++seq
  return new Promise<boolean>(resolve => {
    const timeout = setTimeout(() => finish(false), 2200)
    function finish(ok:boolean) { clearTimeout(timeout); pending.delete(request); resolve(ok) }
    pending.set(request, finish)
    port!.postMessage({ id, seq:request, action, digit })
  })
}
export async function zoomTone(id:string, digit:string) {
  const call=current
  if (!call || call.id!==id || !call.connected || call.ending || !/^[0-9*#]$/.test(digit)) return
  if (!await control(call,'tone',digit) && current===call && !call.ending)
    throw new Error('Could not use the in-call keypad. Check the phone controls before continuing.')
}
function disconnect() {
  port?.close()
  port = undefined
  ready = false
  for (const finish of pending.values()) finish(false)
}
export function zoomLoaded(source:Window) {
  disconnect()
  frame=source
  const channel = new MessageChannel()
  port = channel.port1
  port.onmessage = ({ data }) => {
    if (channel.port1 !== port) return
    if (data?.ready === true) { ready=true; publish(); return }
    if (current?.zoomId && data?.id === current.zoomId) pending.get(data.seq)?.(data.ok === true)
  }
  publish()
  source.postMessage({type:'omira-phone-controls-v1'},zoomOrigin,[channel.port2])
  source.postMessage({type:'zp-init-config',data:{enableSavingLog:true,enableAutoLog:true,enableContactSearching:false,enableContactMatching:false}},zoomOrigin)
}

export function clearZoom() {
  disconnect()
  current?.clearTitle?.()
  current?.ending?.done(new Error('Phone disconnected. Check the call before continuing.'))
  frame=null
  if(current) clearTimeout(current.timeout)
  current=undefined
  ended.clear()
  publish()
}

export function zoomReadyToDial() {
  if (!frame || current) {
    throw new Error(current ? 'Finish the current call in Zoom Phone first.' : 'Open Zoom Phone and sign in before dialing.')
  }
}
// A short, data-free launch signal for the optional Windows tray app.
// Leave a new page title alone if the caller navigates while dialing.
function markLaunch(call: Dial) {
  const title = document.title
  const signal = 'Dialing with Zoom | OMIRA DATA'
  if (!title.endsWith(' | OMIRA DATA')) return
  document.title = signal
  const timer = window.setTimeout(() => call.clearTitle?.(), 4500)
  call.clearTitle = () => {
    window.clearTimeout(timer)
    if (document.title === signal) document.title = title
    call.clearTitle = undefined
  }
}
export function startZoom(id:string,number:string,campaign:boolean) {
  zoomReadyToDial()
  window.dispatchEvent(new Event('zoom-collapse'))
  const call:Dial={id,number,campaign,connected:false}
  if (document.hasFocus()) {
    markLaunch(call)
    const ac = new AbortController()
    // Zoom can take focus just before or after ringing. Only try once at launch.
    call.restore = () => {
      if (ac.signal.aborted || current!==call || !call.zoomId || document.hasFocus()) return
      ac.abort()
      port?.postMessage({ action:'refocus', id:call.zoomId })
    }
    window.addEventListener('blur',call.restore,{signal:ac.signal})
    window.setTimeout(()=>ac.abort(),1800)
  }
  current=call
  publish()
  call.timeout=window.setTimeout(()=>{
    if(current !== call || call.zoomId) return
    toast('Zoom has not confirmed the call. Check the Phone tab in Zoom Workplace for a permission prompt.',{bad:true})
  },15000)
  try { frame!.postMessage({type:'zp-make-call',data:{number,autoDial:true}},zoomOrigin) }
  catch (error) { cancelZoom(id); throw error }
}
export function cancelZoom(id:string) {
  if(current?.id!==id) return
  if(current.zoomId) {
    throw new Error('This call reached Zoom Phone. Hang up in Zoom first.')
  }
  clearTimeout(current.timeout)
  current.clearTitle?.()
  current=undefined
  publish()
}

// A control click is only a request. The matching end event AND server write
// must complete before an outcome can release the next lead.
export async function waitForZoom(id:string, outcome=true) {
  const call=current
  if(!call) { await changes; return }
  if(call.id!==id || call.interference) throw new Error('Check the active line before continuing.')
  if(!call.zoomId) throw new Error('Waiting for the phone to confirm this number. Try again in a moment.')
  if(call.ending) return call.ending.result
  if(!ready && !outcome) throw new Error('Call controls are unavailable on this browser.')
  const { promise:result, resolve, reject } = Promise.withResolvers<void>()
  const timeout=window.setTimeout(()=>done(new Error('Hang-up is unconfirmed. Check the line before continuing.')),ready ? 10000 : 90000)
  function done(error?:unknown) {
    clearTimeout(timeout)
    if(call!.ending?.result !== result) return
    call!.ending=undefined
    publish()
    if(error) reject(error)
    else resolve()
  }
  call.ending={done,result}
  publish()
  if(ready) void control(call,'end').then(ok=>{
    if(!ok && current===call) done(new Error('Could not confirm the active phone controls. Your next call is on hold.'))
  })
  else toast('End this call in the phone controls. Omira will then save the result.')
  return result
}

// Bind outbound events to the exact Omira attempt, including across navigation.
// A second tab, an unrelated extension or a delayed end event must not advance it.
export function zoomMessage(event:MessageEvent) {
  if(!frame || event.source!==frame || event.origin!==zoomOrigin || !current) return
  const type=event.data?.type, data=event.data?.data
  if(!['zp-call-ringing-event','zp-call-connected-event','zp-call-ended-event'].includes(type) ||
     !data?.callId) return
  if(data.direction!=='outbound' || (current.zoomId && current.zoomId!==String(data.callId))) {
    if(type==='zp-call-connected-event' && !ended.has(String(data.callId))) {
      current.interference=true
      current.ending?.done(new Error('Another line connected. Check your call before continuing.'))
      publish()
    }
    return
  }
  const call=current, providerId=String(data.callId)
  if(ended.has(providerId) || (call.zoomId && call.zoomId!==providerId)) return
  const dest=digits(String(data.callee?.phoneNumber || ''))
  if(!call.zoomId && dest!==digits(call.number)) return
  clearTimeout(call.timeout)
  if(!call.zoomId) port?.postMessage({ action:'bind', number:call.number, id:providerId })
  call.zoomId=providerId
  call.restore?.()
  publish()
  if(type==='zp-call-ringing-event') return
  const connected=type==='zp-call-connected-event'
  if(connected && call.connected) return
  const step=connected?'connected':call.connected || call.ending || data.result==='ended'?'ended':'missed'
  if(connected) {
    call.connected=true
    port?.postMessage({ action:'connected', id:providerId })
    publish()
  }
  else {
    call.clearTitle?.()
    window.dispatchEvent(new Event('zoom-collapse'))
    ended.add(providerId)
    if(ended.size>128) ended.delete(ended.values().next().value!)
    port?.postMessage({ action:'clear', id:providerId })
    current=undefined
    publish()
  }
  // Serialize even a very short call. The app may still be saving 'connected'
  // when 'ended' arrives, or the caller may have navigated off the dialer.
  changes=changes.then(async()=>{
    const path=call.campaign?'/api/dialer/'+step:'/api/call/'+call.id+'/'+step
    await api('POST',path,{callId:call.id,providerId})
    if (step==='missed') toast('No answer. Filed.')
  }).then(()=>{
    if(!connected) call.ending?.done()
    refresh()
  },error=>{
    if(!connected && call.ending) call.ending.done(error)
    else oops(error)
    refresh()
  })
}
