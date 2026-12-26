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
  clearTitle?: () => void
  ending?: { done: (error?: unknown) => void; result: Promise<void> }
  interference?: boolean
  lostControls?: boolean
  keypadFailed?: boolean
  terminal?: 'ended' | 'missed'
  saving?: Promise<void>
  timeout?: number
}
let frame: Window | null = null
let current: Dial | undefined
const ended = new Set<string>()
const otherLines = new Set<string>()
let cancelled: {number:string; zoomId?:string} | undefined
function rememberEnd(id:string) {
  ended.add(id)
  if (ended.size>128) ended.delete(ended.values().next().value!)
}
export function checkZoomIdle() {
  if (otherLines.size || cancelled || current?.terminal) {
    if (!current?.terminal) showZoom()
    throw new Error(current?.terminal ? 'Save the previous call end first.' : 'Check the phone inside Omira before dialing again.')
  }
}
export function confirmZoomIdle() {
  if (current || otherLines.size || cancelled?.zoomId) return
  cancelled=undefined
  publish()
  window.dispatchEvent(new Event('zoom-collapse'))
}
const digits = (s: string) => s.replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'')
const refresh = () => stale('/api/call','/api/dialer','/api/setting','/api/dashboard','/api/alerts','/api/sheets','/api/hub')
let changes = Promise.resolve()

let port: MessagePort | undefined, ready = false, seq = 0
const listeners = new Set<() => void>()
let status = { ready, id: '', bound: false, connected: false, ending: false, blocked:false, confirmIdle:false, retry:false, saving:false, keypadFailed:false }
function publish() {
  const flags = { blocked: !!otherLines.size || !!cancelled, confirmIdle: !!cancelled && !cancelled.zoomId && !otherLines.size, retry: !!current?.terminal, saving: !!current?.saving, keypadFailed:!!current?.keypadFailed }
  status = { ...flags, ready: ready && !flags.blocked && !flags.retry && !current?.interference && !current?.lostControls, id: current?.id || '', bound: !!current?.zoomId, connected: !!current?.connected, ending: !!current?.ending }
  for (const notify of listeners) notify()
}
const subscribe = (notify: () => void) => { listeners.add(notify); return () => { listeners.delete(notify) } }
export const useZoomLine = () => useSyncExternalStore(subscribe, () => status)
const pending = new Map<number, (ok:boolean) => void>()
function control(call: Dial, action: 'tone' | 'end', digit?: string) {
  if (current !== call || !status.ready || !port || !call.zoomId) return Promise.resolve(false)
  const id = call.zoomId, request = ++seq
  return new Promise<boolean>(resolve => {
    const timeout = setTimeout(() => finish(false), 2200)
    function finish(ok:boolean) { clearTimeout(timeout); pending.delete(request); resolve(ok) }
    pending.set(request, finish)
    port!.postMessage({ id, seq:request, action, digit })
  })
}
export function resetKeypad(id:string) {
  if (!current || current.id!==id || !current.keypadFailed || !status.ready) return
  port?.postMessage({action:'reset-keypad',id:current.zoomId})
  current.keypadFailed=false
  publish()
}
export async function zoomTone(id:string, digit:string) {
  const call=current
  if (!call || call.id!==id || !call.connected || call.ending || !/^[0-9*#]$/.test(digit)) return
  if (call.keypadFailed) return
  if (!await control(call,'tone',digit) && current===call && !call.ending && !call.terminal && !call.keypadFailed && !call.interference) {
    call.keypadFailed=true
    publish()
    showZoom()
    throw new Error('Could not use the in-call keypad. Check the number and use the keypad in the panel.')
  }
}
function disconnect() {
  port?.close()
  port = undefined
  ready = false
  for (const finish of pending.values()) finish(false)
}
export function zoomLoaded(source:Window) {
  // A new document can confirm it is installed, but never saw this dial.
  // Keep receiving provider events and use the embedded controls for this call.
  if (current && !current.terminal) {
    current.lostControls = true
    showZoom()
  }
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
  otherLines.clear()
  cancelled=undefined
  publish()
}

export function zoomReadyToDial() {
  checkZoomIdle()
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
  const stop = () => call.clearTitle?.()
  const timer = window.setTimeout(stop, 1800)
  window.addEventListener('call-open',stop)
  call.clearTitle = () => {
    window.removeEventListener('call-open',stop)
    window.clearTimeout(timer)
    if (document.title === signal) document.title = title
    call.clearTitle = undefined
  }
}
export function startZoom(id:string,number:string,campaign:boolean) {
  zoomReadyToDial()
  window.dispatchEvent(new Event('zoom-collapse'))
  const call:Dial={id,number,campaign,connected:false}
  if (document.hasFocus()) markLaunch(call)
  current=call
  publish()
  call.timeout=window.setTimeout(()=>{
    if(current !== call || call.zoomId) return
    toast('Zoom has not confirmed the call. Check the Phone tab in Zoom Workplace for a permission prompt.',{bad:true})
  },15000)
  try { frame!.postMessage({type:'zp-make-call',data:{number,autoDial:true}},zoomOrigin) }
  catch (error) { cancelZoom(id,false); throw error }
}
export function cancelZoom(id:string, sent=true) {
  if(current?.id!==id) return
  if(current.zoomId) {
    showZoom()
    throw new Error('This call reached Zoom Phone. End it in the panel first.')
  }
  if (sent) cancelled={number:digits(current.number)}
  clearTimeout(current.timeout)
  current.clearTitle?.()
  current=undefined
  publish()
  if (sent) showZoom()
}

// A control click is only a request. The matching end event AND server write
// must complete before an outcome can release the next lead.
export async function waitForZoom(id:string, outcome=true) {
  const call=current
  if(!call) { await changes; return }
  if(call.id===id && call.terminal) return saveEnd(call)
  if(call.id!==id || call.interference) {
    showZoom()
    throw new Error('Check the active line before continuing.')
  }
  if(!call.zoomId) {
    showZoom()
    throw new Error('Waiting for the phone to confirm this number. Try again in a moment.')
  }
  if(call.ending) {
    if (!status.ready) showZoom()
    return call.ending.result
  }
  if(!status.ready && !outcome) { showZoom(); return }
  const { promise:result, resolve, reject } = Promise.withResolvers<void>()
  const timeout=window.setTimeout(()=>{
    if (current===call) showZoom()
    done(new Error('Hang-up is unconfirmed. Check the line before continuing.'))
  },status.ready ? 10000 : 90000)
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
  if(status.ready) void control(call,'end').then(ok=>{
    if(!ok && current===call && !call.terminal && !call.lostControls && call.ending?.result===result) {
      showZoom()
      done(new Error('Could not confirm the active phone controls. Your next call is on hold.'))
    }
  })
  else showZoom()
  return result
}

// Bind outbound events to the exact Omira attempt, including across navigation.
// A second tab, an unrelated extension or a delayed end event must not advance it.
export function zoomMessage(event:MessageEvent) {
  if(!frame || event.source!==frame || event.origin!==zoomOrigin) return
  const type=event.data?.type, data=event.data?.data
  if(!['zp-call-ringing-event','zp-call-connected-event','zp-call-ended-event'].includes(type) ||
     !data?.callId) return
  const providerId=String(data.callId)
  if(ended.has(providerId)) return
  const dest=digits(String(data.callee?.phoneNumber || ''))
  const outbound=data.direction==='outbound'
  if(cancelled && (cancelled.zoomId ? cancelled.zoomId===providerId : outbound && cancelled.number===dest)) {
    if(type==='zp-call-ended-event') {
      rememberEnd(providerId)
      cancelled=undefined
      if (!otherLines.size) window.dispatchEvent(new Event('zoom-collapse'))
    } else cancelled.zoomId=providerId
    publish()
    return
  }
  if(!current || !outbound || otherLines.has(providerId) ||
      (current.zoomId ? current.zoomId!==providerId : dest!==digits(current.number))) {
    if(type==='zp-call-ended-event') {
      otherLines.delete(providerId)
      rememberEnd(providerId)
      publish()
    } else if(type==='zp-call-connected-event') {
      otherLines.add(providerId)
      if (!current) { publish(); return }
      // Cancel any queued keypad work for the old panel immediately.
      if (current.zoomId) port?.postMessage({ action:'clear', id:current.zoomId })
      current.interference=true
      current.clearTitle?.()
      current.ending?.done(new Error('Another line connected. Check your call before continuing.'))
      publish()
    }
    return
  }
  const call=current
  if(call.terminal) return
  clearTimeout(call.timeout)
  if(!call.zoomId && !call.interference && !call.lostControls) port?.postMessage({ action:'bind', number:call.number, id:providerId })
  call.zoomId=providerId
  if (type!=='zp-call-ringing-event') call.clearTitle?.()
  publish()
  if(type==='zp-call-ringing-event') return
  const connected=type==='zp-call-connected-event'
  if(connected && call.connected) return
  if(connected) {
    call.connected=true
    port?.postMessage({ action:'connected', id:providerId })
    publish()
  }
  else {
    call.clearTitle?.()
    window.dispatchEvent(new Event('zoom-collapse'))
    rememberEnd(providerId)
    port?.postMessage({ action:'clear', id:providerId })
    call.terminal=call.connected || call.ending || data.result==='ended'?'ended':'missed'
    void saveEnd(call).catch(error=>{
      if (call.ending) call.ending.done(error)
      else oops(error)
    })
    return
  }
  // Serialize even a very short call. The app may still be saving 'connected'
  // when 'ended' arrives, or the caller may have navigated off the dialer.
  changes=changes.then(async()=>{
    const path=call.campaign?'/api/dialer/connected':'/api/call/'+call.id+'/connected'
    await api('POST',path,{callId:call.id,providerId})
  }).then(refresh,error=>{ oops(error); refresh() })
}

// Keep the original attempt and terminal step until the server acknowledges it.
// A retry never clicks the phone again or submits a different call's result.
function saveEnd(call:Dial) {
  if (call.saving) return call.saving
  const path=call.campaign?'/api/dialer/'+call.terminal:'/api/call/'+call.id+'/'+call.terminal
  const task=changes.then(async()=>{
    const write=()=>api('POST',path,{callId:call.id,providerId:call.zoomId})
    // A dropped response can mean the database already committed. The
    // original call ID makes this single retry safe even if the queue moved.
    try { await write() }
    catch (error) {
      if (current!==call || (error as {code?:string})?.code!=='offline') throw error
      await write()
    }
    if(current===call) current=undefined
    if(call.terminal==='missed') toast('No answer. Filed.')
    call.ending?.done()
  }).finally(()=>{
    call.saving=undefined
    publish()
    refresh()
  })
  call.saving=task
  changes=task.catch(()=>{})
  publish()
  return task
}

export async function confirmZoomEnded(id:string,campaign:boolean) {
  if (current || !frame) throw new Error('Check the active phone before continuing.')
  checkZoomIdle()
  await api('POST',campaign?'/api/dialer/ended':'/api/call/'+id+'/ended',{callId:id})
  refresh()
}
