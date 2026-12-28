import { useSyncExternalStore } from 'react'
import { api, oops, stale, toast } from './lib.ts'

export const zoomOrigin = 'https://applications.zoom.us'
export const showZoom = () => window.dispatchEvent(new CustomEvent('call-open', {detail:'zoom'}))
// Dialing pages show questions about earlier calls themselves. Other pages have no
// place for them, so there the phone panel still opens.
let inline=0
export function askInline() { inline++; return () => { inline-- } }
const showQuestion=()=>{ if(!inline) showZoom() }
type Dial = {
  id: string
  number: string
  campaign: boolean
  zoomId?: string
  connected: boolean
  clearTitle?: () => void
  ending?: { done: (error?: unknown) => void; result: Promise<void> }
  person?: boolean
  interference?: boolean
  previous?:string[]
  caution?: boolean
  lostControls?: boolean
  keypadFailed?: boolean
  terminal?: 'ended' | 'missed'
  saving?: Promise<void>
  timeout?: number
  silent?: boolean
}
let frame: Window | null = null
let current: Dial | undefined
const seenEvents=new Set<string>()
const ended = new Set<string>()
const otherLines = new Map<string,string>()
type Recovery = {started_at?:string;can_clear?:number;id:string;number:string;provider_id?:string;zoom_recovery?:string;end_source?:string}
const recovery=new Map<string,Recovery>()
let writing=0
const waiting=(c:Recovery)=>!!c.zoom_recovery && c.zoom_recovery!=='idle'
const blocked=()=>otherLines.size>0 || [...recovery.values()].some(waiting)
export function syncZoom(rows:Recovery[]) {
  if (writing || current?.person) return
  recovery.clear()
  for (const c of rows) {
    recovery.set(c.id,c)
    // Only replay for an attempt on this caller's current recovery list.
    let pending:string|null=null
    try { pending=sessionStorage.getItem('omira-end:'+c.id) } catch {}
    if(pending && (!c.provider_id || pending===c.provider_id)) evidence(c,'ended',pending)
  }
  publish()
}
function pause() { window.dispatchEvent(new Event('zoom-pause')) }
// Only explicit confirmation can release a missing end. Serialize late
// evidence behind any in-flight confirmation.
function evidence(c:Recovery,kind:string,providerId?:string) {
  const key='omira-end:'+c.id
  const retry=kind==='ended' && providerId
  let failed=false
  if(retry) try { sessionStorage.setItem(key,providerId) } catch {}
  writing++
  changes=changes.then(async()=>{
    const send=()=>api('POST','/api/call/'+c.id+'/evidence',{evidence:kind,providerId})
    const r=await send().catch(err=>{
      if(!retry || (err.status && err.status<500)) throw err
      return send()
    })
    if(retry) try { sessionStorage.removeItem(key) } catch {}
    const latest=r.recovery.find((x:Recovery)=>x.id===c.id)
    if (latest) recovery.set(c.id,latest)
    else {
      recovery.delete(c.id)
      if(providerId) rememberEnd(providerId)
    }
    if (!current && !blocked() && writing===1) window.dispatchEvent(new Event('zoom-collapse'))
  }).catch(error=>{
    pause()
    oops(error)
    if(retry) {
      if(error.status && error.status<500 && error.status!==429) {
        try { sessionStorage.removeItem(key) } catch {}
      } else {
        failed=true
        window.setTimeout(refresh,5000)
      }
    }
  }).finally(()=>{writing--;publish();if(!failed) refresh()})
}
function rememberEnd(id:string) {
  ended.add(id)
  if (ended.size>128) ended.delete(ended.values().next().value!)
}
export function checkZoomIdle() {
  if (blocked() || writing || current?.terminal) {
    if (!current?.terminal) showQuestion()
    throw new Error(current?.terminal ? 'Save the previous call end first.' : 'Check the phone inside Omira before dialing again.')
  }
}
export function confirmZoomIdle(id:string,providerId?:string) {
  const c=recovery.get(id)
  if (!c || !waiting(c) || (c.provider_id || undefined)!==providerId || writing) return
  pause()
  evidence(c,'idle',providerId)
  publish()
}
export function releaseNumber(id:string,kind:'not_placed'|'rang'|'reviewed') {
  const c=recovery.get(id)
  if(!c || writing || current) return
  pause()
  evidence(c,kind,c.provider_id || undefined)
  publish()
}
export function confirmOther(id:string) {
  if(!otherLines.has(id)) return
  pause()
  otherLines.delete(id)
  publish()
}
const digits = (s: string) => s.replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'')
const refresh = () => stale('/api/call','/api/dialer','/api/setting','/api/dashboard','/api/alerts','/api/sheets','/api/hub')
let changes = Promise.resolve()

let port: MessagePort | undefined, ready = false, seq = 0
const listeners = new Set<() => void>()
let outdated=false
const details=()=>({outdated, controls:ready, campaign:!!current?.campaign, number:current?.number, verifying:!!writing,
  reviews:[...recovery.values()].filter(c=>c.zoom_recovery==='idle' || (!c.zoom_recovery && !c.provider_id && c.end_source==='person')),
  checks:[...recovery.values()].filter(waiting), others:[...otherLines.entries()]})
let status = { ...details(), ready, id: '', bound: false, connected: false, ending: false, blocked:false, retry:false, saving:false, keypadFailed:false, silent:false }
function publish() {
  const flags = { ...details(), blocked: blocked(), retry: !!current?.terminal, saving: !!current?.saving, keypadFailed:!!current?.keypadFailed, silent:!!current?.silent && !current.zoomId }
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
    if (data?.ready === true) { outdated=!/^1\.0\.([2-9]|[1-9]\d+)$/.test(String(data.version)); ready=!outdated; publish(); return }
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
  seenEvents.clear()
  ended.clear()
  otherLines.clear()
  recovery.clear()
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
export function startZoom(id:string,number:string,campaign:boolean,caution=false,previous:string[]=[]) {
  zoomReadyToDial()
  if ([...recovery.values()].some(c=>(!c.provider_id || c.zoom_recovery==='idle') && digits(c.number)===digits(number)))
    throw new Error('The earlier call to this number is still unresolved.')
  window.dispatchEvent(new Event('zoom-collapse'))
  const call:Dial={id,number,campaign,connected:false,lostControls:caution,caution,previous}
  if(caution) {
    pause()
    toast('You called this number a few minutes ago. Use End call & keypad to finish this one.')
    showQuestion()
  }
  if (document.hasFocus()) markLaunch(call)
  current=call
  publish()
  call.timeout=window.setTimeout(()=>{
    // A cautious redial never takes Zoom's events, so silence says nothing about it.
    if(current !== call || call.zoomId || call.caution) return
    // Say so where the caller is. The Zoom panel stays in the background unless they open it.
    call.silent=true
    publish()
    toast('Zoom has not started this call. Check that Zoom Workplace is open and signed in.',{bad:true})
  },8000)
  try { frame!.postMessage({type:'zp-make-call',data:{number,autoDial:true}},zoomOrigin) }
  catch (error) { cancelZoom(id,false); throw error }
}
// Opening the phone can start a GET before cancellation reaches the server.
// Keep the local hold and queue late provider events behind the write.
export function saveZoomCancellation<T>(id:string, save:()=>Promise<T>) {
  cancelZoom(id)
  writing++
  publish()
  const task=changes.then(save).finally(()=>{
    writing--
    stale('/api/call')
    publish()
  })
  changes=task.then(()=>{},()=>{})
  return task
}
function cancelZoom(id:string, sent=true) {
  if(current?.id!==id) return
  if(current.zoomId) {
    showZoom()
    throw new Error('This call reached Zoom Phone. End it in the panel first.')
  }
  if (sent) {
    recovery.set(id,{id,number:current.number,zoom_recovery:'check'})
    pause()
  }
  clearTimeout(current.timeout)
  current.clearTitle?.()
  current=undefined
  publish()
  if (sent) showQuestion()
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

function disputed(call:Dial,error:unknown) {
  if ((error as {code?:string})?.code!=='zoom_conflict' || current!==call) return
  pause()
  interfere(call)
  // The provider ID belongs elsewhere. Never retry it against this call.
  call.zoomId=undefined
  call.terminal=undefined
  call.connected=false
  call.lostControls=true
  showZoom()
  publish()
}
function interfere(call:Dial) {
  if (call.zoomId) port?.postMessage({ action:'clear', id:call.zoomId })
  call.interference=true
  call.clearTitle?.()
  call.ending?.done(new Error('Another line connected. Check your call before continuing.'))
}
// Bind outbound events to the exact Omira attempt, including across navigation.
// A second tab, an unrelated extension or a delayed end event must not advance it.
export function zoomMessage(event:MessageEvent) {
  if(!frame || event.source!==frame || event.origin!==zoomOrigin) return
  const type=event.data?.type, data=event.data?.data
  if(!['zp-call-ringing-event','zp-call-connected-event','zp-call-ended-event'].includes(type) ||
     !data?.callId) return
  const eventId=event.data.id
  if(typeof eventId==='string' && eventId) {
    if(seenEvents.has(eventId)) return
    seenEvents.add(eventId)
    if(seenEvents.size>512) seenEvents.delete(seenEvents.values().next().value!)
  }
  const providerId=String(data.callId)
  if(ended.has(providerId)) return
  const dest=digits(String(data.callee?.phoneNumber || ''))
  const outbound=data.direction==='outbound'
  if(outbound && dest && current?.zoomId===providerId && digits(current.number)!==dest) {
    pause()
    interfere(current)
    publish()
    return
  }
  const match=[...recovery.values()].filter(c=>c.provider_id ? c.provider_id===providerId && outbound && (!dest || digits(c.number)===dest) : outbound && digits(c.number)===dest)
  if(match.length) {
    const c=match[0]!
    if(match.length!==1 || (!c.provider_id && current && digits(current.number)===dest)) {
      pause()
      if(current) interfere(current)
      publish()
      return
    }
    c.provider_id=providerId
    if(type!=='zp-call-ended-event') {
      c.zoom_recovery='recheck'
      pause()
      if(current) interfere(current)
    }
    evidence(c,type==='zp-call-ended-event'?'ended':type==='zp-call-connected-event'?'connected':'ringing',providerId)
    publish()
    return
  }
  if(outbound && current?.previous?.includes(providerId)) return
  if(!current || !outbound || otherLines.has(providerId) ||
      (current.zoomId ? current.zoomId!==providerId : dest!==digits(current.number))) {
    if(type==='zp-call-ended-event') {
      otherLines.delete(providerId)
      rememberEnd(providerId)
      publish()
    } else if(type==='zp-call-connected-event') {
      const incoming=data.direction==='inbound'
      otherLines.set(providerId,(incoming?'Incoming ':'Outgoing ')+String((incoming?data.caller:data.callee)?.phoneNumber || 'line'))
      if (current) interfere(current)
      publish()
    }
    return
  }
  const call=current
  if(call.terminal) return
  if(call.caution) {
    void api('POST','/api/call/'+call.id+'/evidence',{evidence:'disputed',providerId,eventType:type,eventId,dateTime:data.dateTime}).catch(oops)
    return
  }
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
    call.terminal=!call.connected && !call.ending && data.result==='missed'?'missed':'ended'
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
  }).then(refresh,error=>{ disputed(call,error); oops(error); refresh() })
}

// Keep the original attempt and terminal step until the server acknowledges it.
// A retry never clicks the phone again or submits a different call's result.
function saveEnd(call:Dial) {
  if (call.saving) return call.saving
  const path=call.campaign?'/api/dialer/'+call.terminal:'/api/call/'+call.id+'/'+call.terminal
  const terminal=call.terminal, expected=call.zoomId
  const task=changes.then(async()=>{
    if (terminal!==call.terminal || expected!==call.zoomId) throw new Error("Check the line before saving.")
    const write=()=>api('POST',path,{callId:call.id,providerId:call.zoomId,person:call.person})
    // A dropped response can mean the database already committed. The
    // original call ID makes this single retry safe even if the queue moved.
    try { await write() }
    catch (error) {
      if (current!==call || (error as {code?:string})?.code!=='offline') throw error
      await write()
    }
    if(current===call) {
      current=undefined
      if (call.person && !blocked()) window.dispatchEvent(new Event('zoom-collapse'))
    }
    if(call.terminal==='missed') toast('No answer. Filed.')
    call.ending?.done()
  }).catch(error=>{disputed(call,error); throw error}).finally(()=>{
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
  if (!frame || (current && (current.id!==id || current.campaign!==campaign || current.terminal)))
    throw new Error('Check the active phone before continuing.')
  pause()
  if (!current) {
    checkZoomIdle()
    await api('POST',campaign?'/api/dialer/ended':'/api/call/'+id+'/ended',{callId:id,person:true})
    refresh()
    return
  }
  const call=current
  call.ending?.done(new Error('Automatic dialing paused. Review and save your result.'))
  clearTimeout(call.timeout)
  call.clearTitle?.()
  if(call.zoomId) port?.postMessage({action:'clear',id:call.zoomId})
  call.terminal='ended'
  call.person=true
  recovery.set(id,{id,number:call.number,provider_id:call.zoomId,end_source:'person'})
  await saveEnd(call)
}
