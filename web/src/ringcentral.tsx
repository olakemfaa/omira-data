import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { ApiError, api, oops, stale, toast } from './lib.ts'
import { PrivacyButton } from './privacy.tsx'
import { Button, Icon } from './ui.tsx'

const ORIGIN = 'https://apps.ringcentral.com'
const appUrl = (id: string) => ORIGIN + '/integration/ringcentral-embeddable/' + (id ? '3.0.0' : 'latest') + '/app.html'
const digits = (n: string) => n.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
type Dial = { number: string; id: string; campaign: boolean }
type Outbound = Dial & { session?: string; answered: boolean }
let widget: { ready: () => string | undefined; dial: (d: Dial) => void; hangup: (id: string) => boolean } | undefined
export const readyClient = () => widget?.ready()
export const hangup = (id: string) => widget?.hangup(id)
export const openPhone = () => dispatchEvent(new CustomEvent('call-open', { detail: 'ringcentral' }))
export function phoneError(e: unknown) {
  if (e instanceof ApiError && e.code === 'rc_phone') openPhone()
}
export function dialRingCentral(d: Dial) {
  openPhone()
  if (!widget || widget.ready() === undefined) {
    toast('RingCentral is no longer ready. Check the phone before trying again.', { bad: true })
    return
  }
  widget.dial(d)
}

// Send steps in order, even on a short call or after the caller leaves the campaign page.
// Never send the browser session as providerId. The importer associates the actual recording.
async function fileStep(dial: Dial, step: 'connected' | 'ended' | 'missed') {
  const url = dial.campaign ? '/api/dialer/' + step : '/api/call/' + dial.id + '/' + step
  try {
    await api('POST', url, dial.campaign ? { callId: dial.id } : {})
    if (step === 'missed') toast('No answer. Filed.')
  } finally {
    stale('/api/call', '/api/dialer', '/api/dashboard', '/api/setting', '/api/hub', '/api/sheets', '/api/r/leads')
  }
}

export function RingCentralWindow({ clientId, shown, details, minimize, showDetails, onActive }: {
  clientId: string; shown: boolean; details: boolean; minimize: () => void; showDetails: () => void
  onActive: (client: string | null) => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [status, setStatus] = useState('Sign in to call')
  useLayoutEffect(() => {
    let loggedIn = false, ready = false, browser = true, offline = false
    let outbound: Outbound | undefined
    let timer: ReturnType<typeof setTimeout> | undefined, steps = Promise.resolve()
    const sessions = new Set<string>()
    const available = () => loggedIn && ready && browser && !offline && !outbound && !sessions.size
    const refresh = () => {
      onActive(sessions.size || outbound ? clientId : null)
      setStatus(sessions.size || outbound ? 'Call in progress' : !loggedIn ? 'Sign in to call' : !browser ? 'Select Browser in calling settings' : offline ? 'Disconnected' : ready ? 'Ready' : 'Connecting…')
    }
    widget = {
      ready: () => available() ? clientId : undefined,
      hangup: id => {
        if (outbound?.id !== id || !outbound.session) return false
        frame.current?.contentWindow?.postMessage({ type: 'rc-adapter-control-call', callAction: 'hangup', callId: outbound.session }, ORIGIN)
        return true
      },
      dial: d => {
        const n = digits(d.number)
        outbound = { ...d, answered: false }
        refresh()
        frame.current?.contentWindow?.postMessage({ type: 'rc-adapter-new-call', phoneNumber: d.number.trim().startsWith('+') ? '+' + d.number.replace(/\D/g, '') : (n.length === 10 ? '+1' : '+') + n, toCall: true }, ORIGIN)
        timer = setTimeout(() => {
          if (!outbound || outbound.session) return
          outbound = undefined
          refresh()
          toast('RingCentral did not confirm the call. Check the phone and cancel the entry if it did not dial.', { bad: true })
        }, 15000)
      }
    }
    const receive = (e: MessageEvent) => {
      if (e.origin !== ORIGIN || !frame.current || e.source !== frame.current.contentWindow) return
      const data = e.data, type = data?.type
      if (type === 'rc-login-status-notify') { loggedIn = data.loggedIn === true; if (!loggedIn) ready = false }
      else if (type === 'rc-dialer-status-notify') ready = data.ready === true
      else if (type === 'rc-calling-settings-notify') browser = data.callWith === 'browser'
      else if (type === 'rc-webphone-connection-status-notify') offline = data.connectionStatus === 'connectionStatus-disconnected'
      else {
        const call = data?.call, id = String(call?.id ?? call?.callId ?? '')
        if (type === 'rc-call-ring-notify') {
          if (id) sessions.add(id)
          openPhone()
        } else if (type === 'rc-call-init-notify') {
          if (!id) return
          sessions.add(id)
          if (outbound && !outbound.session && !/^in/i.test(call.direction) && digits(String(call.to?.phoneNumber ?? call.toNumber ?? call.to ?? '')) === digits(outbound.number)) {
            outbound.session = id
            clearTimeout(timer)
          }
        } else if (id && (type === 'rc-call-start-notify' || type === 'rc-call-end-notify')) {
          const ended = type === 'rc-call-end-notify'
          if (ended) sessions.delete(id)
          else sessions.add(id)
          // An inbound, manually dialed or unrelated call must never finish an Omira lead.
          if (outbound?.session === id && !/^in/i.test(call.direction) && (ended || !outbound.answered)) {
            const dial = outbound
            const step = ended ? dial.answered ? 'ended' : 'missed' : 'connected'
            if (ended) outbound = undefined
            else dial.answered = true
            steps = steps.then(() => fileStep(dial, step)).catch(oops)
          }
        } else return
      }
      refresh()
    }
    addEventListener('message', receive)
    return () => {
      clearTimeout(timer)
      widget = undefined
      removeEventListener('message', receive)
    }
  }, [clientId, onActive])
  const params = new URLSearchParams({ defaultCallWith: 'browser', disableMessages: '1', disableMeeting: '1', disableMinimize: '1' })
  if (clientId) params.set('clientId', clientId)
  return <section className="rc-phone" aria-label="RingCentral phone" hidden={!shown}>
    <header className="row">
      <div className="grow"><b>RingCentral</b><small role="status">{status}</small></div>
      {details && <Button size="small" onClick={showDetails}>Call details</Button>}
      <PrivacyButton /><Icon icon={ChevronDown} label="Minimize RingCentral" onClick={minimize} />
    </header>
    <iframe ref={frame} title="RingCentral" src={appUrl(clientId) + '?' + params} allow={`microphone ${ORIGIN}; autoplay ${ORIGIN}`} />
  </section>
}
