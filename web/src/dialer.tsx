import { DialPractice } from './dialpractice.tsx'
import { Objections, Snapshot } from './briefs.tsx'
import { Readiness, Coverage } from './call-work.tsx'
// The auto dialer: one lead after another, the script beside the call, and the result saved with one or two clicks.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { missedSpot } from './outbox.tsx'
import { Clock3, Copy, Globe, LockKeyhole, Pause, Phone, PhoneCall, PhoneOff, Play, Settings2, SkipForward, Square, X } from 'lucide-react'
import { SETTER_DIALS } from '../../shared/schema.ts'
import { ago, ApiError, api, clock, copy, get, go, num, oops, set, stale, toast, useAct, useApp, useGet, usePage, useUser, when } from './lib.ts'
import { A, Button, Card, Dialog, Empty, Figures, Head, Icon, Load, Seg, Tag } from './ui.tsx'
import { NowThere, ZonesLine } from './zones.tsx'
import { useTick } from './clockcard.tsx'
import { ZoomControls } from './zoomcontrols.tsx'
import { CallControlsSetup, DialerHelper } from './dialerhelper.tsx'
import { saveZoomCancellation, showZoom, useZoomLine, waitForZoom, zoomReadyToDial } from './zoomphone.ts'
import { clockFirst, CloseEarlier, ring, type PhoneEvent } from './phone.tsx'
import { CampaignControls, activeCampaign, endCampaign, phoneError, readyClient } from './ringcentral.tsx'
import { CallResult, DialSettings, FixLast } from './results.tsx'
import { AlsoOn, HiringNote } from './clientteam.tsx'
import { Lesson, ScriptPick, ScriptTalk, useFill } from './scripts.tsx'

/** The calling screen is exactly as tall as the room under the top bar, so nobody scrolls between a call and its result. */
function useFit(on: boolean) {
  const box = useRef<HTMLDivElement>(null), fit = () => { const m = document.getElementById('main'), e = box.current; if (!m || !e) return; const h = Math.max(500, Math.floor(m.clientHeight - (e.getBoundingClientRect().top - m.getBoundingClientRect().top + m.scrollTop) - 14)) + 'px'; if (e.style.getPropertyValue('--con-h') !== h) e.style.setProperty('--con-h', h) }
  useLayoutEffect(() => { if (on) fit() }); useEffect(() => { if (!on) return; addEventListener('resize', fit); const t = setInterval(fit, 700); return () => { removeEventListener('resize', fit); clearInterval(t) } }, [on]); return box
}
const RESULT_OF: Record<string, string> = { sent: 'email sent', opened: 'email opened in their own app', failed: 'the email did not go', waiting: 'email on its way', sending: 'email on its way' }

export default function Dialer() {
  usePage('Dialer'); const d = useGet<any>('/api/dialer'), [busy, act] = useAct(), [pick, setPick] = useState(''), [count, setCount] = useState<number | null>(null), [tab, setTab] = useState('script'), [settings, setSettings] = useState(false), [fix, setFix] = useState<any>(null), x = d.data, s = x?.session, l = x?.lead, embedded = x?.provider === 'zoom' || x?.provider === 'ringcentral'; useTick(!!s)
  const user = useUser(), autoKey = 'autodial2:' + user.id
  const hold = useApp((v) => v.hold)
  // The next call starts by itself unless this person turned that off in the settings. Stop auto-dial only holds it for now.
  const [autoSet, setAutoSet] = useState(() => localStorage.getItem(autoKey) !== '0'), [held, setHeld] = useState(false), auto = autoSet && !held
  const setAuto = (v: boolean) => setHeld(!v)
  const [testNumber,setTestNumber] = useState('')
  const [phase,setPhase] = useState('')
  const [saving, savePreference] = useAct()
  const delay = [0, 1, 2, 3].includes(user.prefs?.dialDelay) ? Number(user.prefs.dialDelay) : embedded ? 0 : 3
  const changeDelay = (value: string) => {
    const dialDelay = Number(value)
    if (delay === dialDelay) return
    void savePreference(async () => {
      await api('PATCH', '/api/me', { prefs: { dialDelay } })
      set(state => {
        const session = state.session
        if (session?.user?.id !== user.id) return state
        return { session: { ...session, user: { ...session.user, prefs: { ...session.user.prefs, dialDelay } } } }
      })
    })
  }
  const stopped = useRef(false)
  const line = useZoomLine()
  useLayoutEffect(()=>{
    if (line.blocked || (line.retry && !line.saving)) {
      stopped.current=true
      setHeld(true)
      setCount(null)
      setArmed(false)
      setLeave(null)
    }
  },[line.blocked,line.retry,line.saving])
  useEffect(()=>{stopped.current=false; return ()=>{stopped.current=true}},[])
  useLayoutEffect(()=>{
    const hold=()=>{ stopped.current=true; broke.current=false; setHeld(true); setArmed(false); setCount(null); setLeave(null) }
    if (x?.call?.end_source==='person') hold()
    addEventListener('zoom-pause',hold)
    return ()=>removeEventListener('zoom-pause',hold)
  },[x?.call?.end_source])
  const toggleAuto = (v:boolean, keep = false) => {
    stopped.current = !v; broke.current = false
    if (keep || (v && !autoSet)) { localStorage.setItem(autoKey, v ? '1' : '0'); setAutoSet(v) }
    setHeld(!v); setArmed(v); setWaiting(false); setCount(null)
    if(!v) setLeave(null)
  }
  const [armed, setArmed] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const first = useRef(false), passed = useRef(0), broke = useRef(false), inCall = !!s && s.state !== 'paused' && s.state !== 'empty', box = useFit(inCall)
  useEffect(() => { if (!pick && x?.campaigns?.length === 1) setPick(x.campaigns[0].id) }, [x?.campaigns?.length])
  const to = async (a: string, body: any = {}): Promise<boolean> => {
    let blocked = false
    const ok = await act(async () => {
      try {
        if (x?.provider === 'zoom') {
          if (a === 'dial' || a === 'test') zoomReadyToDial()
          if (['dialing','talking'].includes(s?.state)) {
            if (a === 'ended' || a === 'missed') {
              setPhase('Hanging up')
              await waitForZoom(s.call_id,false)
              return
            }
            if (a === 'wrap') {
              setPhase('Waiting for hang-up')
              await waitForZoom(s.call_id)
            }
          }
        }
        if (x?.call?.provider === 'ringcentral' && ['dialing', 'talking'].includes(s?.state)) {
          if (a === 'cancel' && activeCampaign(s.call_id)) throw new Error('This call is active. End it before continuing.')
          if (['ended', 'missed', 'wrap'].includes(a)) {
            const callId = s.call_id
            setPhase('Ending previous call')
            await endCampaign(callId)
            body = { ...body, callId }
          }
        }
        if(a==='dial' && body.automatic && stopped.current) return
        setPhase(a === 'wrap' ? 'Saving result' : a === 'dial' ? 'Starting call' : 'Updating dialer')
        const send = () => api('POST', `/api/dialer/${a}`, body)
        const next = await (a === 'cancel' && x?.provider === 'zoom' ? saveZoomCancellation(body.callId, send) : send())
        first.current = a === 'start' || a === 'test'; if (a === 'dial') { passed.current = 0; /* A call that works again after an error brings the automatic dialing back. */ if (broke.current) { broke.current = false; stopped.current = false; setHeld(false) } }
        setArmed(!!next.session && !['pause', 'stop', 'cancel'].includes(a))
        setWaiting(false)
        if (a === 'dial' && body.automatic && stopped.current && ['ringcentral','zoom'].includes(next.call?.provider)) {
          d.put(await api('POST','/api/dialer/cancel',{callId:next.call.id,unsent:true}))
          return
        }
        d.put(next)
        if (a === 'dial') ring(String(next.lead.phone), next, true)
      } catch (e) {
        // Somebody else has this business, or it asked us to stop: take the next one instead of stopping the calls.
        if (a === 'dial' && body.automatic && !s?.test_number && e instanceof ApiError && ['dnc', 'assigned', 'stale'].includes(e.code) && passed.current++ < 5) { d.put(await api('POST', '/api/dialer/next', {})); return }
        // A call made outside the dialer still has no result. Its box opens, and dialing waits.
        if (e instanceof ApiError && e.code === 'log_first' && a !== 'later') { blocked = true; setArmed(false); dispatchEvent(new Event('log-first')); return }
        if (clockFirst(e, () => (a === 'dial' ? dial() : to(a, body)))) { blocked = true; setArmed(false); return }
        if (a === 'dial') { phoneError(e); stopped.current=true; broke.current = true; setAuto(false) }
        throw e
      }
      finally { setPhase('') }
      stale('/api/dashboard', '/api/setting', '/api/calls', '/api/hub', '/api/alerts')
    })
    if (!ok) { setArmed(false); void d.reload() }
    return ok && !blocked
  }
  const dial = async (automatic=false) => { setCount(null); if (l && s?.state === 'ready') await to('dial', { rcClient: readyClient(), automatic, expectedLead:l.id, expectedAt:s.state_at }) }
  // Zoom says when somebody picks up and when the call ends. Nobody answering is filed at once and the next business comes up.
  useEffect(() => { const f = (e: Event) => { const p = (e as CustomEvent<PhoneEvent>).detail; if (!s) return; if (p.event === 'connected' && s.state === 'dialing') void to('connected'); else if (s.state === 'dialing' && ['missed', 'ended'].includes(p.event)) void to('missed', { providerId: p.id }).then((ok) => { if (ok && !x.mustLog) toast(`${l?.business_name}: no answer. Filed.`) }); else if (s.state === 'talking' && ['missed', 'ended'].includes(p.event)) void to('ended', { providerId: p.id }) }; addEventListener('phone', f); return () => removeEventListener('phone', f) })
  // With automatic dialing on, the next call starts after a short countdown that can be stopped.
  // With recordings, a call that nobody sorts is left to the AI after half a minute, so the dialing goes on. Touching the form stops that.
  const [edited, setEdited] = useState<string>()
  const [leave, setLeave] = useState<number | null>(null)
  const keepResult = () => { setEdited(s?.call_id); setLeave(null) }
  const canDefer = !s?.test_number && s?.state === 'wrapping' && auto && armed && x?.ai && !x.mustLog && s.call_id !== edited
  useEffect(() => { setLeave(canDefer ? 30 : null) }, [canDefer, s?.call_id])
  useEffect(() => {
    if (leave === null || !canDefer || busy) return
    if (leave === 0) { setLeave(null); void to('later'); return }
    const t = setTimeout(() => setLeave(c => c === null ? null : c - 1), 1000)
    return () => clearTimeout(t)
  }, [leave, canDefer, busy])
  // Never dial on page load, from cached lead data or while a result is being edited.
  // One cancellable timer owns a ready lead, including the zero-delay case.
  useEffect(() => {
    setCount(null)
    if (!auto || !armed || waiting || saving || busy || hold || settings || fix || s?.state !== 'ready' || !l) return
    // The very first business can be read for a moment before the phone rings.
    const pause = first.current ? Math.max(3, delay) : delay; setCount(pause)
    const tick = setInterval(() => setCount(n => n === null ? null : Math.max(0, n - 1)), 1000)
    // Some extensions briefly report "not ready" after a hangup. Never send
    // the next number until that same phone is ready again.
    const deadline = Date.now() + pause * 1000 + 45000
    const start = () => {
      clearInterval(tick)
      if (x.provider === 'ringcentral' && readyClient() === undefined) {
        if (Date.now() >= deadline) {
          setWaiting(true)
          toast('RingCentral is not ready. Check the phone and press Call now to resume.', { bad: true })
        } else {
          setCount(0)
          next = setTimeout(start, 150)
        }
        return
      }
      if (!stopped.current) void dial(true)
    }
    let next = setTimeout(start, pause * 1000)
    return () => { clearInterval(tick); clearTimeout(next) }
  }, [auto, armed, waiting, saving, busy, delay, s?.state, s?.id, s?.state_at, l?.id, x?.provider, /* A closed box starts the countdown again. */ hold, settings, !!fix])
  useEffect(() => {
    // On a phone the business and every result fit on one screen, so each new business starts at the top of it.
    if (armed && s?.lead_id && matchMedia('(max-width: 1099px)').matches) box.current?.scrollIntoView({ block: 'start' })
  }, [s?.lead_id])
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.repeat || e.defaultPrevented || busy || document.querySelector('dialog[open]:not(.rc-layer)') || /INPUT|TEXTAREA|SELECT|BUTTON/.test((e.target as HTMLElement).tagName) || e.ctrlKey || e.metaKey) return; if (e.key === ' ' && s?.state === 'ready') { e.preventDefault(); void dial() } else if (e.key === ' ' && ['dialing', 'talking'].includes(s?.state)) { e.preventDefault(); void to(s.state === 'dialing' ? 'missed' : 'ended') } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f) })
  const status = phase || (s?.state === 'paused' ? 'Paused · press Keep calling' :
    s?.state === 'wrapping' ? x.mustLog ? 'Locked' : 'Call ended · log it' :
    s?.state === 'empty' ? 'Nobody to call right now' :
    s?.state === 'ready' ? waiting || !armed || !auto ? 'Ready · press Call now' : count ? 'Next call in ' + count + 's' : 'Waiting for the phone' :
    s?.state === 'dialing' ? 'Ringing' : s?.state === 'talking' ? 'On a call' : '')
  useEffect(() => {
    const stop = (e:KeyboardEvent) => { if (e.key==='Escape' && s && auto && !document.querySelector('dialog[open]:not(.rc-layer)')) toggleAuto(false) }
    addEventListener('keydown',stop)
    return () => removeEventListener('keydown',stop)
  })
  const t = x?.today, camp = x?.campaign, secs = s ? (Date.now() - Date.parse(s.state_at)) / 1000 : 0, fill = useFill(l && { dm: l.dm_name, business: l.business_name, town: l.town, tz: l.timezone })
  const rc = x?.call?.provider === 'ringcentral', about = (x?.past?.length ?? 0) + (x?.comments?.length ?? 0) + (l?.notes ? 1 : 0), last = x?.last, mail = x?.mail, onCall = ['dialing', 'talking'].includes(s?.state)
  const strip: [string, string, string][] = t ? [['Dials', num(t.dials), x.goal ? `of ${num(x.goal)}` : ''], ['Spoke', num(t.spoken), t.connectRate !== null ? `${num(t.connectRate)}%` : ''], ['DMs', num(t.dms), ''], ['DM names', num(t.dm_names), ''], ['Emails got', num(t.emails), ''], ['Callbacks', num(t.callbacks), ''], ['Booked', num(t.bookings), x.bookingGoal ? `of ${num(x.bookingGoal)}` : ''], ['Emails sent', num(mail?.sent ?? 0), ''], ['Talk time', clock(t.talk), '']] : []
  const set2 = <><DialSettings mail={mail} auto={auto} onAuto={(v) => toggleAuto(v, true)} delay={delay} onDelay={changeDelay} saving={saving} />
    {line.outdated && <small>Use a compatible Omira Call Controls extension (1.0.2 or later in 1.0).</small>}
    {x?.provider === 'zoom' && <><CallControlsSetup /><DialerHelper /></>}</>
  const numbers = <div className="stack">
      {t && <Figures items={[{ label: 'Dials', value: num(t.dials), note: x.goal ? `Campaign target · ${num(x.goal)}` : undefined }, { label: 'Spoke to someone', value: num(t.spoken), note: t.connectRate !== null ? `${num(t.connectRate)}% of dials` : undefined }, { label: 'Decision makers', value: num(t.dms) }, { label: 'Callbacks', value: num(t.callbacks) }, { label: 'Meetings booked', value: num(t.bookings), note: x.bookingGoal ? `Campaign target · ${num(x.bookingGoal)}` : undefined }, { label: 'Talk time', value: clock(t.talk) }]} />}
      {x?.setter && <div className="row wrap"><Tag tone={x.setter.met ? 'good' : 'idle'}>{x.setter.met ? 'Daily goal met' : 'Today'}</Tag>
        <b>{x.setter.reason}</b><small className="soft">Across all campaigns · {SETTER_DIALS} dials or one booking</small></div>}
      {t && x.goal > 0 && <div className="bar" aria-label={`${t.dials} of ${x.goal} dials`}><i style={{ transform: `scaleX(${Math.min(1, t.dials / x.goal)})` }} /></div>}
    </div>
  const lastLine = last && <div className="con-last"><span className="grow cut">Last: <b>{last.title}</b>, {last.outcome}{last.mail && RESULT_OF[last.mail.state] ? `, ${RESULT_OF[last.mail.state]}` : ''}</span>{last.mail?.state === 'waiting' && Date.parse(last.mail.send_at) - Date.now() > 5000 && <button type="button" className="link" onClick={() => void api('POST', `/api/outbox/${last.mail.id}/skip`).then(() => { stale('/api/outbox', '/api/dialer'); toast('That email will not go out') }).catch(oops)}>Stop the email</button>}<button type="button" className="link" onClick={() => setFix(last)}>Change</button></div>
  return <div className={`page${inCall ? ' con-page' : ''}${x?.mustLog && s?.state === 'wrapping' ? ' con-locked' : ''}`}>{inCall ? <h1 className="sr">Dialer</h1> : <Head title="Dialer" text={s ? camp?.name : 'Choose a campaign and press Start calling.'}>{x && !busy && !line.id && <DialPractice auto />}{s && <Button icon={Square} busy={busy} onClick={() => to('stop')}>Stop for today</Button>}</Head>}
    <Load of={d}>{() => inCall ? <div className="con" ref={box}>
      <div className="con-bar"><div className="con-now"><i className={`con-dot ${s.state}`} aria-hidden /><b role="status">{!auto ? 'Auto-dial off · ' + status : status}</b>{onCall && <b className="con-time" role="timer">{clock(secs)}</b>}<span className="soft cut">{camp?.name}</span></div>
        <dl className="con-strip" aria-label="Your numbers today">{strip.map(([k, v, n]) => <div key={k}><dt>{k}</dt><dd>{v}{n && <small>{n}</small>}</dd></div>)}</dl>
        <div className="con-acts"><Button size="small" icon={auto ? Square : Play} onClick={() => toggleAuto(!auto)}>{auto ? 'Stop auto-dial' : 'Resume auto-dial'}</Button><Icon icon={Settings2} label="Calling settings" onClick={() => setSettings(true)} /><Icon icon={Pause} label="Pause" disabled={s.state !== 'ready' || busy} onClick={() => void to('pause')} /><Icon icon={X} label="Stop for today" disabled={s.state !== 'ready' || busy} onClick={() => void to('stop')} /></div></div>
        {l && <section className="card con-lead" aria-label="The business"><div className="con-who"><div className="grow">{s.test_number ? <><h2>Zoom Phone test</h2><p>One call only. The dialer stops here.</p></> : <><h2><A to={`/r/leads/${l.id}`}>{l.business_name}</A></h2><p className="soft cut">{[l.dm_name && `${l.dm_name}${l.dm_title ? `, ${l.dm_title}` : ''}`, l.industry].filter(Boolean).join('. ') || 'No decision maker name yet'}</p><NowThere tz={l.timezone} place={[l.town, l.state].filter(Boolean).join(', ') || undefined} />{x.why && <Tag tone="info">{x.why}</Tag>}</>}</div></div>
          <div className="con-dial"><span className="con-num"><b>{l.phone}</b><Icon small icon={Copy} label="Copy the number" onClick={() => copy(l.phone)} /></span>
            {s.state === 'ready' && <><Button kind="main" size="big" icon={Phone} busy={busy} onClick={() => dial()}>{count !== null ? count ? `Calling in ${count}` : 'Waiting for phone…' : 'Call now'}</Button>{count !== null ? <Button size="big" onClick={() => { setWaiting(true); setCount(null) }}>Wait</Button> : <Button size="big" icon={SkipForward} busy={busy} onClick={() => to('skip', { reason: 'Skipped by the caller' })}>Skip</Button>}</>}
            {s.state === 'dialing' && !rc && x.provider !== 'zoom' && <Button size="big" icon={PhoneCall} busy={busy} onClick={() => to('connected')}>They answered</Button>}
            {onCall && x.provider === 'zoom' && <ZoomControls key={s.call_id} id={s.call_id} hang={()=>void to('ended')} />}
            {s.state === 'talking' && x.provider !== 'zoom' && <Button size="big" icon={PhoneOff} busy={busy} onClick={() => to('ended')}>End call</Button>}
            {rc && s.call_id && <CampaignControls callId={s.call_id} />}
            {l.website && <a className="btn plain" href={/^https?:/.test(l.website) ? l.website : `https://${l.website}`} target="_blank" rel="noopener noreferrer"><Globe size={17} />Website</a>}
            {s.state === 'dialing' && (rc || x.provider === 'zoom') && <Button kind="plain" busy={busy} onClick={() => { setAuto(false); void to('cancel', { callId: s.call_id }) }}>I did not place this call</Button>}</div>
          {x.provider === 'zoom' && <CloseEarlier number={s.state === 'ready' ? String(l.phone ?? '') : ''} />}
          {l.promise && <p className="con-promise"><Clock3 size={16} /><span><b>You promised to call.</b> {[when(l.promise.due_at), l.promise.reason, l.promise.tries ? `Tried ${num(l.promise.tries)} ${l.promise.tries === 1 ? 'time' : 'times'}` : ''].filter(Boolean).join('. ')}</span></p>}
        </section>}
      <div className="con-left">
        {s.test_number ? <section className="card stack"><h2>Test call</h2><p>Speak on both devices, then hang up. Check Calls for the recording and score.</p>
          {s.state==='wrapping' && <Button kind="main" busy={busy} onClick={()=>to('wrap',{callId:x.call.id,wrap:{outcome:'Other'}})}>File test and stop</Button>}
        </section> : <CallResult key={x.call?.id ?? 'none'} must={!!x.mustLog && s.state === 'wrapping'} call={x.call} lead={l} closers={x.closers} mail={mail} busy={busy} on={!!x.call && s.state !== 'ready'} oneTap={auto && x.provider === 'zoom'} live={onCall && embedded} wrapping={s.state === 'wrapping' || (onCall && !embedded)} auto={auto} onEdit={keepResult} onHang={() => { if (onCall) void to('ended') }} onSave={(w) => to('wrap', { callId: x.call.id, wrap: w })}>
          {s.state === 'wrapping' && x.ai && !x.mustLog && <div className="con-ai"><span className="soft" role="status">{leave !== null ? `The AI sets the result in ${leave} seconds.` : 'Or let the AI listen and set the result.'}</span>{leave !== null && <button type="button" className="link" onClick={keepResult}>I will do it</button>}<Button size="small" busy={busy} onClick={() => to('later')}>Let the AI do it, next call</Button></div>}
        </CallResult>}</div>
      <div className="con-right"><div className="missed-spot" ref={missedSpot} />{lastLine}<Lesson x={x.lesson} />
        <section className="card con-help"><header><Seg label="Help beside the call" value={tab} onChange={setTab} options={[['script', 'Script'], ['no', 'Objections'], ['about', about ? `About them (${about})` : 'About them']]} /></header><div className="con-read" key={`${l?.id}${tab}`} tabIndex={0} aria-label="Script and notes">
          {tab === 'script' ? <>{l&&!s.test_number&&<Snapshot lead={l} past={x.past} opener={!x.script} />}{l && !s.test_number && <HiringNote key={l.id} id={l.id} />}{l?.also?.length > 0 && <AlsoOn rows={l.also} />}{x.script ? <><div className="script-top"><ScriptPick x={x} onChange={d.reload} label="Script for your calls" />{!x.chosen && <small className="soft">{x.script.name}</small>}</div><ScriptTalk key={x.script.id} script={x.script} fill={fill} onObjections={() => setTab('no')} /></> : <p className="soft">No script yet. A manager can upload one in <A to="/sales/playbook" className="link">Scripts and rules</A>.</p>}</>
            : tab === 'no' ? x.objections.length ? <Objections call={x.call?.id} items={x.objections} fill={fill}/> : <p className="soft">No approved answers to objections yet.</p>
            : <>{l?.notes && <><h3>Lead notes</h3><p className="pre">{l.notes}</p></>}{(x.past.length > 0 || x.comments.length > 0) && <><h3>What happened before</h3><ul className="list">{x.past.map((p: any) => <li key={p.id}><span className="grow">{p.summary || p.notes || 'No notes'}<small>{when(p.started_at)} by {p.user}</small></span><Tag v={p.outcome} /></li>)}{x.comments.map((c: any, i: number) => <li key={i}><span className="grow">{c.body}<small>{c.who}, {ago(c.at)}</small></span></li>)}</ul></>}{!about && <p className="soft">Nothing yet. This is the first contact with them.</p>}</>}</div></section></div>
    </div> : <div className="stack">
      {(!s || s?.state==="paused") && <Coverage />}
      {numbers}
      {!s && <Card title="Start calling">{x.campaigns.length ? <div className="stack"><div className="list">{x.campaigns.map((c: any) => <button key={c.id} onClick={() => setPick(c.id)} aria-pressed={pick === c.id}><input type="radio" readOnly tabIndex={-1} checked={pick === c.id} style={{ accentColor: 'var(--brand)', width: 18, height: 18 }} /><span className="grow">{c.name}<small>{c.sheet}{c.daily_goal && `, ${num(c.daily_goal)} dials a day`}</small>{c.zones?.length > 0 && <small><ZonesLine zones={c.zones} /></small>}</span></button>)}</div>{x.scripts.length > 0 && <div className="field start-script"><b className="label">Which script are you using?</b><ScriptPick x={x} onChange={d.reload} label="Which script are you using?" /><small>The AI checks your calls against it.</small></div>}<div><Button kind="main" size="big" icon={PhoneCall} disabled={!pick} busy={busy} onClick={() => to('start', { campaignId: pick })}>Start calling</Button></div><small role="status">{!pick ? 'Choose a campaign to continue.' : auto ? 'The first call starts after 3 seconds. After that, each logged call dials the next one.' : 'Auto-dial is off, so you press Call now for each business.'}</small>{x.mustLog && <p className="log-rule"><LockKeyhole size={17} aria-hidden /><span><b>Every call needs a result.</b> When a call ends, calling locks until you log it.</span></p>}{pick && <Readiness key={pick} id={pick} />}</div> : <Empty icon={PhoneCall} title="No campaign is running" text="A campaign is a data sheet to call and a script. A manager can start one."><Button kind="main" onClick={() => go('/r/campaigns?add=1')}>Make a campaign</Button></Empty>}</Card>}
      {s?.state === 'paused' && <Card><Empty icon={Pause} title="You are on a pause" text={`Paused for ${clock(secs)}. Your calls are waiting.`}><Button kind="main" size="big" icon={Play} busy={busy} onClick={() => to('next')}>Keep calling</Button></Empty></Card>}
      {s?.state === 'empty' && <Card><Empty icon={Clock3} title="Nobody to call right now" text={x.why}><Button icon={Play} busy={busy} onClick={() => to('next')}>Check again</Button></Empty></Card>}
      {s && lastLine}
      <Card title="Calling settings">{set2}
        {!s && user.role==='owner' && x.provider==='zoom' && <details><summary>Real Zoom test call</summary>
          <div className="stack"><p>One real Zoom call to your test number. No campaign leads or callbacks will be dialed.</p>
            <label>Test number<input className="in" type="tel" placeholder="10 digits" value={testNumber} onChange={e=>setTestNumber(e.target.value)} /></label>
            <Button disabled={!auto || !/^(?:\+?1)?[2-9]\d{9}$/.test(testNumber.trim())} busy={busy} onClick={()=>void to('test',{number:testNumber.trim()}).then(ok=>{if(ok)setTestNumber('')})}>Start one test call</Button>
            {!auto && <small>Turn on automatic dialing first.</small>}
          </div></details>}
      </Card>
      {x.provider === 'zoom' && <div className="row wrap"><Button onClick={showZoom}>Open Zoom Phone</Button><small className="soft">{x.records ? 'Zoom recording sync connected' : 'Recording sync is off. Connect Zoom in Admin to score calls.'}</small></div>}
      {!embedded && <p className="faint">Calls open in the phone app on this device. If your browser asks to open it, choose Open first, then come back here. Ask an admin about browser calling in Connections.</p>}</div>}</Load>
    {settings && <Dialog title="Calling settings" text="The calls wait while this is open." onClose={() => setSettings(false)} foot={<Button kind="main" onClick={() => setSettings(false)}>Done</Button>}>{set2}</Dialog>}
    {fix && <FixLast last={fix} closers={x?.closers ?? []} onClose={() => setFix(null)} />}</div>
}
