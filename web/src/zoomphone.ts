import { api, oops, stale, toast } from './lib.ts'

export const zoomOrigin = 'https://applications.zoom.us'
export const showZoom = () => window.dispatchEvent(new CustomEvent('call-open', {detail:'zoom'}))
type Dial = {
  id: string
  number: string
  campaign: boolean
  zoomId?: string
  connected: boolean
  ending?: () => void
  timeout?: number
}
let frame: Window | null = null
let current: Dial | undefined
const ended = new Set<string>()
const digits = (s: string) => s.replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'')
const refresh = () => stale('/api/call','/api/dialer','/api/setting','/api/dashboard','/api/alerts','/api/sheets','/api/hub')
let changes = Promise.resolve()

export function zoomLoaded(source:Window) {
  frame=source
  source.postMessage({type:'zp-init-config',data:{enableSavingLog:true,enableAutoLog:true,enableContactSearching:false,enableContactMatching:false}},zoomOrigin)
}

export function clearZoom() {
  frame=null
  if(current) clearTimeout(current.timeout)
  current=undefined
  ended.clear()
}

export function zoomReadyToDial() {
  if (!frame || current) {
    showZoom()
    throw new Error(current ? 'Finish the current call in Zoom Phone first.' : 'Open Zoom Phone and sign in before dialing.')
  }
}
export function startZoom(id:string,number:string,campaign:boolean) {
  zoomReadyToDial()
  const call:Dial={id,number,campaign,connected:false}
  current=call
  call.timeout=window.setTimeout(()=>{
    if(current !== call || call.zoomId) return
    showZoom()
    toast('Zoom has not confirmed the call. Check sign-in and Zoom Workplace. Cancel the attempt if no call started.',{bad:true})
  },8000)
  frame!.postMessage({type:'zp-make-call',data:{number,autoDial:true}},zoomOrigin)
}
export function cancelZoom(id:string) {
  if(current?.id!==id) return
  if(current.zoomId) {
    showZoom()
    throw new Error('This call reached Zoom Phone. Hang up in Zoom first.')
  }
  clearTimeout(current.timeout)
  current=undefined
}

// Smart Embed exposes hangup in its own controls. Never release a queued
// outcome or start another call on a timer while Zoom still has the line.
export async function waitForZoom(id:string) {
  const call=current
  if(!call || call.id!==id) {
    await changes
    return
  }
  showZoom()
  if(!call.zoomId) throw new Error('Zoom has not confirmed this call. Check Zoom Phone before logging a result.')
  await new Promise<void>((resolve,reject)=>{
    const timeout=window.setTimeout(()=>{
      call.ending=undefined
      reject(new Error('Still waiting for Zoom to end the call. Hang up, then save the result again.'))
    },90000)
    call.ending=()=>{clearTimeout(timeout);resolve()}
  })
}

// Bind outbound events to the exact Omira attempt, including across navigation.
// A second tab, an unrelated extension or a delayed end event must not advance it.
export function zoomMessage(event:MessageEvent) {
  if(!frame || event.source!==frame || event.origin!==zoomOrigin || !current) return
  const type=event.data?.type, data=event.data?.data
  if(!['zp-call-ringing-event','zp-call-connected-event','zp-call-ended-event'].includes(type) ||
     data?.direction!=='outbound' || !data.callId) return
  const call=current, providerId=String(data.callId)
  if(ended.has(providerId) || (call.zoomId && call.zoomId!==providerId)) return
  const dest=digits(String(data.callee?.phoneNumber || ''))
  if(!call.zoomId && dest!==digits(call.number)) return
  clearTimeout(call.timeout)
  call.zoomId=providerId
  if(type==='zp-call-ringing-event') return
  const connected=type==='zp-call-connected-event'
  if(connected && call.connected) return
  const step=connected?'connected':call.connected || call.ending || data.result==='ended'?'ended':'missed'
  if(connected) call.connected=true
  else {
    if(call.campaign) window.dispatchEvent(new Event('zoom-collapse'))
    ended.add(providerId)
    if(ended.size>128) ended.delete(ended.values().next().value!)
    current=undefined
  }
  // Serialize even a very short call. The app may still be saving 'connected'
  // when 'ended' arrives, or the caller may have navigated off the dialer.
  changes=changes.then(async()=>{
    const path=call.campaign?'/api/dialer/'+step:'/api/call/'+call.id+'/'+step
    await api('POST',path,{callId:call.id,providerId})
    if (step==='missed') toast('No answer. Filed.')
  }).catch(oops).finally(()=>{
    if(!connected && call.ending) call.ending()
    else refresh()
  })
}
