// The phone that stays with you on every page: the call you are on, and the calls that still need a result.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, LoaderCircle, Phone, PhoneCall, PhoneMissed, PhoneOff } from 'lucide-react'
import { ApiError, api, can, clock, oops, stale, toast, useAct, useGet, when } from './lib.ts'
import { A, Alert, Button, Dialog, Icon } from './ui.tsx'
import { NowThere } from './zones.tsx'
import { askClock, useTick } from './clockcard.tsx'
import { dialRingCentral, phoneError, readyClient, RingCentralWindow } from './ringcentral.tsx'
import { WrapUp } from './wrapup.tsx'
import { LogGate } from './loggate.tsx'

import { ZoomControls, ZoomSilent } from './zoomcontrols.tsx'
import { askInline, saveZoomCancellation, checkZoomIdle, clearZoom, confirmOther, confirmZoomEnded, confirmZoomIdle, releaseNumber, syncZoom, startZoom, useZoomLine, zoomLoaded, zoomMessage, zoomOrigin as ZOOM } from './zoomphone.ts'
const FRESH = ['/api/call', '/api/dashboard', '/api/setting', '/api/calls', '/api/sheets', '/api/r/leads', '/api/r/followups', '/api/r/meetings', '/api/hub', '/api/alerts']
export type PhoneEvent = { event: 'ringing' | 'connected' | 'ended' | 'missed'; id?: string }
/** Always use the provider and call record returned by the server for this dial. */
export function ring(number: string, state: any, campaign = false) {
  if (state.provider === 'ringcentral') return dialRingCentral({ number, id: campaign ? state.call.id : state.live.id, campaign })
  const n = number.replace(/[^\d+]/g, ''); if (state.provider === 'zoom') startZoom(campaign ? state.call.id : state.live.id, n, campaign, !!(campaign ? state.call : state.live).zoom_caution, state.priorLines); else location.href = `tel:${n}` }
/** An appointment setter who is not clocked in is asked to, and what they wanted to do goes on afterwards. */
export const clockFirst = (e: unknown, again: () => unknown) => { if (!(e instanceof ApiError) || e.code !== 'clock_in') return false; dispatchEvent(new CustomEvent('clock-first', { detail: again })); return true }
function ClockFirst() { useEffect(() => { const f = (e: Event) => { toast('Clock in first, so this call counts for today.'); askClock('in', (e as CustomEvent).detail) }; addEventListener('clock-first', f); return () => removeEventListener('clock-first', f) }, []); return null }
export async function callNow(o: { leadId?: string; number?: string; title?: string }): Promise<void> { try { checkZoomIdle(); const r = await api('POST', '/api/call/start', { ...o, rcClient: readyClient() }); stale('/api/call', '/api/alerts'); if (r.provider !== 'ringcentral' && r.provider !== 'zoom') dispatchEvent(new Event('call-open')); ring(r.dial, r) } catch (e) { if (e instanceof ApiError && e.code === 'log_first') { dispatchEvent(new Event('log-first')); return } phoneError(e); if (!clockFirst(e, () => callNow(o))) oops(e) } }
/** A phone number with a Call button. People without the dialer get a plain link. */
export function CallButton({ leadId, number, title, small = true }: { leadId?: string; number?: string; title?: string; small?: boolean }) { const [busy, act] = useAct(); if (!number || !can('dialer', 3)) return null; return <Button size={small ? 'small' : undefined} kind={small ? undefined : 'main'} className={small ? 'call-btn' : ''} icon={Phone} busy={busy} aria-label={`Call ${title ?? number}`} onClick={(e) => { e.stopPropagation(); void act(() => callNow({ leadId, number, title })) }}>Call</Button> }

/** What the form after a call starts with, from what the AI heard. */
export const heard = (c: any) => { const p = c.proposal; return p ? { outcome: p.outcome, notes: p.notes ?? '', dmReached: p.dmReached, dmName: p.dmName || c.lead?.dm_name || '', dmTitle: p.dmTitle ?? '', email: p.email || c.lead?.email || '', callbackAt: p.callback?.at ?? null, callbackReason: p.nextStep ?? '', meeting: p.meeting ? { starts_at: p.meeting.at, reason: (p.pain ?? []).join('. ') } : null } : undefined }
const told = (c: any) => c.proposal ? c.proposal.outcome === 'Meeting booked' && !c.proposal.meeting?.at ? 'Meeting booked. When is it?' : c.proposal.outcome === 'Callback requested' && (!c.proposal.callback?.at || c.proposal.ask?.length) ? 'Follow up. On what date?' : `Check: ${c.proposal.outcome}` : ['waiting', 'working'].includes(c.ai_state) ? 'The AI is listening to it' : c.ai_state === 'failed' ? 'The AI could not write it up. How did it go?' : ''

/** Settles earlier calls right where the number is dialed, so nobody has to open the Zoom panel for it. */
export function CloseEarlier({ number }: { number:string }) {
  const line=useZoomLine(), plain=(n:string)=>n.replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'')
  const old=line.id || !plain(number) ? [] : line.reviews.filter(c=>plain(c.number)===plain(number))
  useEffect(askInline,[])
  return <><LineChecks />{old.map(c=><div key={c.id} className="alert warn" data-sensitive><div>
    <b>Your earlier call to this number was never closed.</b> {c.started_at && new Date(c.started_at).toLocaleString()}. How did it end? The record stays saved.
    <div className="row wrap" style={{marginTop:8}}>{c.zoom_recovery==='idle' ? <>
      <Button size="small" disabled={line.verifying} onClick={()=>releaseNumber(c.id,'rang')}>It rang and is over</Button>
      {!!c.can_clear && <Button size="small" disabled={line.verifying} onClick={()=>releaseNumber(c.id,'not_placed')}>It never rang</Button>}
    </> : <Button size="small" disabled={line.verifying} onClick={()=>releaseNumber(c.id,'reviewed')}>That call is over</Button>}</div>
  </div></div>)}</>
}
function LineChecks() {
  const line=useZoomLine()
  return line.blocked && <div className="zoom-end-hint" role="status">Dialing paused. Check each line in Zoom before confirming.
      {line.checks.map(c=><div key={c.id}>Outgoing · {c.number}
        <Button size="small" disabled={line.verifying} onClick={()=>confirmZoomIdle(c.id,c.provider_id || undefined)}>I confirmed the phone is idle</Button></div>)}
      {line.others.map(([id,label])=><div key={id}>{label}
        <Button size="small" onClick={()=>confirmOther(id)}>I checked this other line ended</Button></div>)}
    </div>
}
function RecoveryPanel() {
  const line=useZoomLine()
  return <>
    <LineChecks />
    {!line.id && line.reviews.map(c=><details key={c.id} className="zoom-end-hint" data-sensitive>
      <summary>Review redial · {c.number}</summary>
      <p>{c.started_at && new Date(c.started_at).toLocaleString()} · Close any pending prompt and check Zoom history first. The record stays saved. Auto-dial stays paused.</p>
      {c.zoom_recovery==='idle' ? <>
        {!!c.can_clear && <Button size="small" disabled={line.verifying} onClick={()=>releaseNumber(c.id,'not_placed')}>Zoom never placed this</Button>}
        <Button size="small" disabled={line.verifying} onClick={()=>releaseNumber(c.id,'rang')}>It rang, then ended</Button>
      </> : <Button size="small" disabled={line.verifying} onClick={()=>releaseNumber(c.id,'reviewed')}>I checked the history. Allow redial</Button>}
    </details>)}
  </>
}
/** Zoom's own phone window. One copy stays open for the whole visit, so a call is never cut off by changing pages. */
function ZoomWindow({ shown }: { shown: boolean }) {
  const r = useRef<HTMLIFrameElement>(null)
  const line = useZoomLine()
  useEffect(() => {
    addEventListener('message', zoomMessage)
    return () => { removeEventListener('message', zoomMessage); clearZoom() }
  }, [])
  return <div className={shown ? 'zoom-box' : 'zoom-box away'} aria-hidden={!shown} inert={!shown}>
    <div className="row"><strong>{line.id ? 'End call & keypad' : 'Zoom Phone'}</strong><Icon icon={ChevronDown} label="Minimize Zoom Phone" onClick={()=>window.dispatchEvent(new Event('zoom-collapse'))} /></div>
    {line.id && <small className="zoom-end-hint" role="status">{line.ending ? 'Check the number, then press the red phone below to finish. Omira waits for the call to end.' : 'Check the number before using the keypad or the red phone below.'}</small>}
    {line.silent && <div className="zoom-end-hint"><ZoomSilent /></div>}
    {line.outdated && <small role="alert">Use a compatible Omira Call Controls extension (1.0.2 or later in 1.0). Use the panel until then.</small>}
    {line.id && !line.retry && <details className="zoom-end-hint" key={line.id}>
      <summary>Already ended in Zoom?</summary>
      <p>Outgoing · {line.number}. Only confirm after checking this line. Auto-dial will pause.</p>
      <Button size="small" onClick={()=>void confirmZoomEnded(line.id,line.campaign).catch(oops)}>I checked Zoom, this line ended</Button>
    </details>}
    <RecoveryPanel />
    <iframe ref={r} tabIndex={shown ? 0 : -1} id="zoom-embeddable-phone-iframe" title="Zoom Phone" src={ZOOM + '/integration/phone/embeddablephone/home'}
      allow={`clipboard-read; clipboard-write ${ZOOM}; microphone ${ZOOM}`}
      onLoad={() => { if (r.current?.contentWindow) zoomLoaded(r.current.contentWindow) }} />
  </div>
}
export function PhoneDock() {
  const layer = useRef<HTMLDialogElement>(null), [raise, setRaise] = useState(0)
  const [pinned, setPinned] = useState<string | null>(null)
  const may = can('dialer', 2), d = useGet<any>(may ? '/api/call' : null, 15, true), [open, setOpen] = useState(false), [pad, setPad] = useState(false), [edit, setEdit] = useState<any>(null), [busy, act] = useAct(), x = d.data, live = x?.live, client = pinned ?? x?.rcClient, rc = client !== undefined, zoom = !rc && x?.provider === 'zoom', waiting: any[] = x?.waiting ?? [], need = waiting.filter((c) => !(x.ai && !c.proposal && !['failed'].includes(c.ai_state) && Date.now() - Date.parse(c.ended_at ?? c.started_at) < 20 * 60_000)), was = useRef(0); useTick(!!live)
  useEffect(()=>{ if (zoom && x?.recovery) syncZoom(x.recovery) },[zoom,x?.recovery])
  const step = (s: string, id = live?.id, providerId?: string, person?: boolean) => act(async () => { const send = () => api('POST', `/api/call/${id}/${s}`, { providerId, person }); d.put(await (zoom && s === 'cancel' ? saveZoomCancellation(id,send) : send())); stale('/api/call/recent', ...FRESH.slice(1)) })
  useEffect(()=>{
    const collapse=()=>{setPad(false); setOpen(false)}
    addEventListener('zoom-collapse',collapse)
    return ()=>removeEventListener('zoom-collapse',collapse)
  },[])
  useEffect(() => { const f = (e: Event) => { setOpen(true); if ((e as CustomEvent).detail === 'zoom') setPad(true); if ((e as CustomEvent).detail === 'ringcentral') { setPad(true); setRaise(n => n + 1) }; void d.reload() }; addEventListener('call-open', f); return () => removeEventListener('call-open', f) })
  useEffect(() => { const f = () => void d.reload(); addEventListener('log-first', f); return () => removeEventListener('log-first', f) })
  useEffect(() => { const f = (e: Event) => { const p = (e as CustomEvent<PhoneEvent>).detail; if (!live) return; if (p.event === 'connected' && !live.connected_at) void step('connected', live.id, p.id); if (p.event === 'missed' || (p.event === 'ended' && !live.connected_at)) void step('missed', live.id, p.id).then(() => { if (!x.mustLog) toast(`${live.title}: no answer. Filed.`) }); else if (p.event === 'ended') void step('ended', live.id, p.id) }; addEventListener('phone', f); return () => removeEventListener('phone', f) })
  // The box that asks for the result comes first, so the phone steps aside for it.
  useEffect(() => { if (x?.lock) { setOpen(false); setPad(false) } }, [x?.lock?.id])
  useEffect(() => { if (!zoom && !x?.lock && need.length > was.current) { setOpen(true); if (rc && pinned === null) setPad(false) } was.current = need.length }, [need.length, rc, pinned, zoom])
  // Record drawers are native modal dialogs. Raise the same phone above one without
  // moving its iframe in the DOM, which would reload it and drop the call.
  useLayoutEffect(() => {
    const el = layer.current
    if (!el) return
    if (open && document.querySelector('dialog:modal:not(.rc-layer)')) {
      if (!el.matches(':modal')) { el.close(); el.showModal() }
    } else {
      if (el.matches(':modal')) el.close()
      el.open = true
    }
  }, [rc, zoom, open, raise])
  if (!may || !x) return null; const showPhone = rc && open && (pad || (!live && !waiting.length)), shown = open && !showPhone && (!!live || waiting.length > 0 || pad) , secs = live ? (Date.now() - Date.parse(live.connected_at ?? live.started_at)) / 1000 : 0
  const file = (c: any, w: any) => act(async () => { await api('POST', `/api/calls/${c.id}/result`, w); stale(...FRESH); await d.reload(); setEdit(null) }, w.outcome === 'Meeting booked' ? 'Saved. The meeting is in the calendar.' : 'Saved')
  const dock = <div className={`dock ${shown || showPhone ? 'open' : ''} ${zoom && shown && pad ? 'with-zoom' : ''}`}>
      {zoom && <ZoomWindow shown={shown && pad} />}
      {rc && <RingCentralWindow key={client} clientId={client} shown={showPhone} details={!!live || !!waiting.length}
        onActive={setPinned} minimize={() => setOpen(false)} showDetails={() => setPad(false)} />}
      {showPhone || (zoom && shown && pad) ? null : shown ? <section className="card" aria-label="Phone"><header><h2>{live ? live.connected_at ? 'On a call' : 'Calling' : waiting.length ? 'Calls to finish' : 'Phone'}</h2>{rc && <Button size="small" onClick={() => setPad(true)}>RingCentral</Button>}<Icon icon={ChevronDown} label="Make the phone small" onClick={() => { setOpen(false); setPad(false) }} /></header>
      {zoom && <RecoveryPanel />}
      {live && <div className="stack tight"><div><A to={live.lead ? live.lead.lead_at || !live.lead.sheet_id ? `/r/leads/${live.lead.id}` : `/data/${live.lead.sheet_id}?lead=${live.lead.id}` : '/sales/calls'} style={{ fontWeight: 700, fontSize: 17, textDecoration: 'none' }}>{live.title}</A><p className="soft">{[live.number, live.lead?.dm_name].filter(Boolean).join(', ')}</p></div><b className="dock-time" role="timer">{clock(secs)}</b>{live.lead?.state && <NowThere tz={live.lead.tz} />}
        <div className="row wrap">{zoom ? <ZoomControls id={live.id} /> : !live.connected_at ? <><Button kind="main" icon={PhoneCall} busy={busy} onClick={() => step('connected')}>They answered</Button><Button icon={PhoneMissed} busy={busy} onClick={() => step('missed', live.id, undefined, true)}>Nobody answered</Button></> : <Button kind="main" icon={PhoneOff} busy={busy} onClick={() => step('ended')}>Call ended</Button>}</div>{live.lead?.notes && <p className="pre soft dock-notes">{live.lead.notes}</p>}{!live.connected_at && <button className="link" style={{ justifySelf: 'start' }} onClick={() => step('cancel')}>I did not place this call</button>}</div>}
      {waiting.length > 0 && <ul className="list dock-list">{waiting.map((c) => { const t = told(c); return <li key={c.id}><span className="grow"><b>{c.title}</b><small>{when(c.started_at)}{c.seconds ? `, ${clock(c.seconds)}` : ''}</small><small className="row">{!t && x.ai && !need.includes(c) ? <><LoaderCircle size={13} className="spin" />Waiting for the recording</> : t || 'Choose what happened'}</small></span>{!c.ended_at && !c.connected_at ? <Button size="small" busy={busy} onClick={() => step('missed', c.id, undefined, true)}>No answer</Button> : null}<Button size="small" kind={need.includes(c) ? 'main' : undefined} onClick={() => setEdit(c)}>{c.proposal ? 'Finish' : 'Result'}</Button></li> })}</ul>}
      {!live && !waiting.length && <p className="soft">{zoom ? 'Sign in here and keep Zoom Workplace open for audio.' : 'Every call has a result.'}</p>}
      {zoom && !x.records && <p className="soft">Zoom recording sync is off. Calls won’t be scored automatically.</p>}
      {x.from?.account && <p className="faint">Calls go out from {x.from.number ? `${x.from.number} (${x.from.account})` : x.from.account}.</p>}{!zoom && !rc && live && <p className="faint">The call is in this device's phone app. Connect Zoom Phone in Connections to call inside OMIRA DATA.</p>}</section>
      : live || waiting.length || zoom || rc ? <button className={`dock-pill ${live ? 'live' : ''}`} onClick={() => { setOpen(true); setPad((rc && pinned !== null) || (!live && !waiting.length)) }}><Phone size={17} />{live ? `${live.connected_at ? 'On a call' : 'Calling'}, ${clock(secs)}` : waiting.length ? `${waiting.length} to finish` : rc ? 'RingCentral' : zoom ? 'Zoom Phone' : 'Phone'}<ChevronUp size={15} /></button> : null}</div>
  return <><ClockFirst />{x.lock && <LogGate key={x.lock.id} call={x.lock} closers={x.closers} done={async () => { stale(...FRESH, '/api/dialer', '/api/outbox'); await d.reload() }} />}
    {rc || zoom ? <dialog ref={layer} className="rc-layer" aria-label="Phone dock" onCancel={e => { e.preventDefault(); setOpen(false) }}>{dock}</dialog> : dock}
    {edit && <Dialog side title={edit.title} text={`Called ${when(edit.started_at)}${edit.seconds ? `, ${clock(edit.seconds)}` : ''}`} onClose={() => setEdit(null)}><div className="stack">{edit.proposal ? <Alert>{edit.proposal.ask?.length ? edit.proposal.ask.join(' ') : 'This is what the AI heard. Check it and save.'}</Alert> : x.ai && edit.ai_state !== 'failed' ? <Alert>The AI fills this in once the recording arrives. You can also choose the result now.</Alert> : null}{edit.proposal?.summary && <p className="soft">{edit.proposal.summary}</p>}<WrapUp draftKey={'call:'+edit.id} key={edit.id} lead={edit.lead} leadId={edit.lead_id} closers={x.closers} busy={busy} yes="Save the result" start={heard(edit)} onSave={(w) => file(edit, w)} /></div></Dialog>}</>
}
