import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, Grip, Mic, MicOff, Pause, Phone, PhoneOff, Play } from 'lucide-react'
import { create } from 'zustand'
import { ApiError, api, oops, stale, toast } from './lib.ts'
import { PrivacyButton } from './privacy.tsx'
import { A, Button, Icon } from './ui.tsx'

const ORIGIN = 'https://apps.ringcentral.com'
const appUrl = (id: string) => ORIGIN + '/integration/ringcentral-embeddable/' + (id ? '3.0.0' : 'latest') + '/app.html'
const digits = (n: string) => n.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
type Dial = { number: string; id: string; campaign: boolean }
type Outbound = Dial & { session?: string; answered: boolean }
type Line = {
  id: string; campaignId?: string; number: string; phase: 'Incoming' | 'Calling' | 'Connected'
  muted: boolean; held: boolean
}
type Command = 'answer' | 'reject' | 'hangup' | 'hold' | 'unhold' | 'mute' | 'unmute' | 'dtmf'
const useLines = create<{ lines: Line[] }>(() => ({ lines: [] }))
let widget: { control: (line: string, command: Command, tone?: string) => void; ready: () => string | undefined; dial: (d: Dial) => void; endCampaign: (id: string) => Promise<void>; active: (id: string) => boolean } | undefined
export const readyClient = () => widget?.ready()
export const activeCampaign = (id: string) => widget?.active(id)
export async function endCampaign(id: string) {
  if (!widget) throw new Error('RingCentral is unavailable. Open the phone to check this call.')
  await widget.endCampaign(id)
}
export const openPhone = () => dispatchEvent(new CustomEvent('call-open', { detail: 'ringcentral' }))
export function phoneError(e: unknown) {
  if (e instanceof ApiError && e.code === 'rc_phone') openPhone()
}
export function dialRingCentral(d: Dial) {
  if (!d.campaign) openPhone()
  if (!widget || widget.ready() === undefined) {
    toast('RingCentral is no longer ready. Check the phone before trying again.', { bad: true })
    return
  }
  widget.dial(d)
}

// The browser phone stays mounted as the audio engine. These Omira controls
// address one specific phone session, never whichever line happens to be active.
function LineControls({ line, inline }: { line: Line; inline?: boolean }) {
  const [pad, setPad] = useState(false)
  const send = (action: Command, tone?: string) => widget?.control(line.id, action, tone)
  const connected = line.phase === 'Connected'
  return <div className="omira-line stack tight" onKeyDown={event => {
    if (!connected || !pad || line.held || event.ctrlKey || event.altKey || event.metaKey || !/^[0-9*#]$/.test(event.key)) return
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat) send('dtmf', event.key)
  }}>
    {!inline && <div className="row wrap between"><b>{line.held ? 'On hold' : line.phase}</b><span data-sensitive>{line.number}</span></div>}
    <div className="row wrap">
      {line.phase === 'Incoming' && <>
        <Button kind="main" icon={Phone} onClick={() => send('answer')}>Answer</Button>
        <Button icon={PhoneOff} onClick={() => send('reject')}>Decline</Button>
      </>}
      {connected && <>
        <Button icon={Grip} aria-expanded={pad} on={pad} onClick={() => setPad(!pad)}>Keypad</Button>
        <Button icon={line.muted ? MicOff : Mic} on={line.muted} onClick={() => send(line.muted ? 'unmute' : 'mute')}>{line.muted ? 'Unmute' : 'Mute'}</Button>
        <Button icon={line.held ? Play : Pause} on={line.held} onClick={() => send(line.held ? 'unhold' : 'hold')}>{line.held ? 'Resume' : 'Hold'}</Button>
      </>}
      {!inline && line.phase !== 'Incoming' && <Button icon={PhoneOff} onClick={() => send('hangup')}>End call</Button>}
    </div>
    {connected && pad && <div className="tone-pad">
      <small className="soft">{line.held ? 'Resume the call to send tones.' : 'Press a key to respond to a phone menu.'}</small>
      <div className="manual-keys" role="group" aria-label="In-call keypad">
        {[...'123456789*0#'].map(key => <Button key={key} disabled={line.held} onClick={() => send('dtmf', key)}>{key}</Button>)}
      </div>
    </div>}
  </div>
}

export function CampaignControls({ callId }: { callId: string }) {
  const line = useLines(state => state.lines.find(l => l.campaignId === callId))
  return line?.phase === 'Connected' ? <LineControls key={line.id} line={line} inline /> : null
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
  const lines = useLines(s => s.lines)
  const [settings, setSettings] = useState(false)
  useLayoutEffect(() => {
    let loggedIn = false, ready = false, browser = true, offline = false
    let outbound: Outbound | undefined
    let timer: ReturnType<typeof setTimeout> | undefined, steps = Promise.resolve()
    const sessions = new Map<string, Line>()
    const track = (id: string, call: any, phase: Line['phase']) => {
      const existing = sessions.get(id)
      const target = /^in/i.test(call.direction) || phase === 'Incoming' ? call.from : call.to
      sessions.set(id, {
        id, number: existing?.number || String(target?.phoneNumber ?? (typeof target === 'string' ? target : '')),
        campaignId: outbound?.campaign && outbound.session === id ? outbound.id : existing?.campaignId,
        phase: existing?.phase === 'Connected' ? 'Connected' : phase,
        muted: existing?.muted ?? !!call.isOnMute, held: existing?.held ?? false
      })
    }
    let ending: { id: string; resolve: () => void; reject: (error: Error) => void } | undefined
    let lastEnded: string | undefined
    const missed = new Map<string, number>()
    // End one phone session: drop its line and, when it is the Omira outbound dial,
    // file the result exactly as rc-call-end-notify does. Idempotent (guards on the
    // live session), so the sync safety net below and a real end event never double-file.
    const endSession = (id: string, direction: string) => {
      if (!sessions.has(id)) return
      sessions.delete(id)
      missed.delete(id)
      // An inbound, manually dialed or unrelated call must never finish an Omira lead.
      if (outbound?.session === id && !/^in/i.test(direction)) {
        const dial = outbound
        lastEnded = dial.id
        outbound = undefined
        // The pending Omira action owns this result. Don't also auto-file
        // "No answer" or move to another lead before its result is saved.
        if (ending?.id === dial.id) { ending.resolve(); ending = undefined }
        else steps = steps.then(() => fileStep(dial, dial.answered ? 'ended' : 'missed')).catch(oops)
      }
    }
    const available = () => loggedIn && ready && browser && !offline && !outbound && !sessions.size
    const refresh = () => {
      useLines.setState({ lines: [...sessions.values()] })
      if (sessions.size || outbound) setSettings(false)
      onActive(sessions.size || outbound ? clientId : null)
      setStatus(sessions.size || outbound ? 'Call in progress' : !loggedIn ? 'Sign in to call' : !browser ? 'Select Browser in calling settings' : offline ? 'Disconnected' : ready ? 'Ready' : 'Connecting…')
    }
    widget = {
      ready: () => available() ? clientId : undefined,
      control: (id, command, tone) => {
        const line = sessions.get(id)
        if (!line || (ending && ending.id === line.campaignId)) return
        if (command === 'dtmf' && (line.phase !== 'Connected' || line.held || !tone || !/^[0-9*#]$/.test(tone))) return
        frame.current?.contentWindow?.postMessage({
          type: 'rc-adapter-control-call', callId: id, callAction: command,
          ...(command === 'dtmf' ? { options: { dtmf: tone } } : {})
        }, ORIGIN)
      },
      active: id => outbound?.id === id && !!outbound.session,
      endCampaign: async id => {
        // A natural hangup may just have arrived while the result was being submitted.
        if (lastEnded === id) return steps
        const phone = frame.current?.contentWindow
        if (!phone || !outbound?.campaign || outbound.id !== id || !outbound.session || ending)
          throw new Error('Could not match this call to RingCentral. Check the phone before continuing.')
        const callId = outbound.session
        await new Promise<void>((resolve, reject) => {
          const timeout = setTimeout(() => {
            ending = undefined
            reject(new Error('RingCentral has not confirmed the hangup. Check the phone or try again.'))
          }, 10000)
          ending = {
            id,
            resolve: () => { clearTimeout(timeout); resolve() },
            reject: error => { clearTimeout(timeout); reject(error) }
          }
          phone.postMessage({ type: 'rc-adapter-control-call', callAction: 'hangup', callId }, ORIGIN)
        })
        await steps
      },
      dial: d => {
        if (d.campaign) minimize()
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
          if (!id) return
          track(id, call, 'Incoming')
          openPhone()
        } else if (type === 'rc-call-init-notify') {
          if (!id) return
          if (outbound && !outbound.session && !/^in/i.test(call.direction) && digits(String(call.to?.phoneNumber ?? call.toNumber ?? call.to ?? '')) === digits(outbound.number)) {
            outbound.session = id
            clearTimeout(timer)
          }
          track(id, call, /^in/i.test(call.direction) ? 'Incoming' : 'Calling')
        } else if (id && ['rc-call-mute-notify', 'rc-call-hold-notify', 'rc-call-resume-notify'].includes(type)) {
          const line = sessions.get(id)
          if (!line) return
          if (type === 'rc-call-mute-notify') sessions.set(id, { ...line, muted: !!call.isOnMute })
          else sessions.set(id, { ...line, held: type === 'rc-call-hold-notify' })
        } else if (type === 'rc-control-call-error') {
          toast('RingCentral could not perform that action. Check the call and try again.', { bad: true })
        } else if (id && type === 'rc-call-end-notify') {
          endSession(id, String(call.direction ?? ''))
        } else if (id && type === 'rc-call-start-notify') {
          track(id, call, 'Connected')
          // An inbound, manually dialed or unrelated call must never finish an Omira lead.
          if (outbound?.session === id && !/^in/i.test(call.direction) && !outbound.answered) {
            outbound.answered = true
            const dial = outbound
            steps = steps.then(() => fileStep(dial, 'connected')).catch(oops)
          }
        } else if (type === 'rc-webphone-sessions-sync') {
          // Safety net for a call that ends on the RingCentral side. The browser phone
          // drops the session, but rc-call-end-notify does not always reach us, so the
          // dock would otherwise stay "Call in progress" and block the next dial. This is
          // RingCentral's own list of live browser calls; clear any tracked session it no
          // longer lists. Two misses in a row are required, so a reply that raced a
          // brand-new call can never end it by mistake.
          const live = new Set((Array.isArray(data.calls) ? data.calls : []).map((c: any) => String(c?.id ?? c?.callId ?? '')))
          for (const sid of [...sessions.keys()]) {
            if (live.has(sid)) { missed.delete(sid); continue }
            const n = (missed.get(sid) ?? 0) + 1
            if (n >= 2) endSession(sid, 'out')
            else missed.set(sid, n)
          }
        } else return
      }
      refresh()
    }
    addEventListener('message', receive)
    // While a call is up, ask the browser phone for its live call list every few
    // seconds. The reply (handled above) recovers the dock if an end event was missed.
    const reconcile = setInterval(() => {
      if (!(sessions.size || outbound?.session) || !browser || offline) return
      frame.current?.contentWindow?.postMessage({ type: 'rc-adapter-webphone-sessions-sync' }, ORIGIN)
    }, 2500)
    return () => {
      clearInterval(reconcile)
      clearTimeout(timer)
      ending?.reject(new Error('RingCentral disconnected before confirming the hangup.'))
      useLines.setState({ lines: [] })
      widget = undefined
      removeEventListener('message', receive)
    }
  }, [clientId, onActive])
  const setup = !lines.length && status !== 'Call in progress' && (settings || status !== 'Ready')
  const params = new URLSearchParams({ defaultCallWith: 'browser', disableMessages: '1', disableMeeting: '1', disableMinimize: '1' })
  if (clientId) params.set('clientId', clientId)
  return <section className="rc-phone" aria-label="RingCentral phone" hidden={!shown}>
    <header className="row">
      <div className="grow"><b>RingCentral</b><small role="status">{status}</small></div>
      {details && !lines.length && status !== 'Call in progress' && <Button size="small" onClick={showDetails}>Call details</Button>}
      <PrivacyButton /><Icon icon={ChevronDown} label="Minimize RingCentral" onClick={() => { setSettings(false); minimize() }} />
    </header>
    {shown && !setup && <div className="omira-lines stack">
      {lines.map(line => <LineControls key={line.id} line={line} />)}
      {!lines.length && (status === 'Ready'
        ? <><A className="btn main" to="/sales/manual" onClick={minimize}>Manual dial</A>
          <Button onClick={() => setSettings(true)}>Phone settings</Button></>
        : <p role="status">Starting call…</p>)}
    </div>}
    <iframe hidden={!setup} ref={frame} title="RingCentral" src={appUrl(clientId) + '?' + params} allow={`microphone ${ORIGIN}; autoplay ${ORIGIN}`} />
  </section>
}
