import { Readiness, Coverage, HoursNote } from './call-work.tsx'
import { personalKey } from './drafts.tsx'
// The auto dialer: one lead after another, the script beside the call, and the result saved with one or two clicks.
import { useEffect, useRef, useState } from 'react'
import { missedSpot } from './outbox.tsx'
import { Clock3, Copy, Globe, Pause, Phone, PhoneCall, PhoneOff, Play, SkipForward, Square } from 'lucide-react'
import { SETTER_DIALS } from '../../shared/schema.ts'
import { ago, api, clock, copy, day, get, go, num, set, stale, time, toast, useAct, useApp, useGet, usePage, useUser, when } from './lib.ts'
import { A, Button, Card, Check, Empty, Figures, Head, Icon, Load, Seg, Tag } from './ui.tsx'
import { NowThere, ZonesLine } from './zones.tsx'
import { useTick } from './clockcard.tsx'
import { clockFirst, ring, type PhoneEvent } from './phone.tsx'
import { CampaignControls, activeCampaign, endCampaign, phoneError, readyClient } from './ringcentral.tsx'
import { WrapUp } from './wrapup.tsx'
import { AlsoOn, HiringNote } from './clientteam.tsx'

const opensAt = (at: string) => `Opens ${day(at) === day(new Date().toISOString()) ? 'at' : day(at) + ','} ${time(at)}`
const delays: [string, string][] = [['3', '3 seconds'], ['2', '2 seconds'], ['1', '1 second'], ['0', 'Instant']]

export default function Dialer() {
  usePage('Dialer'); const d = useGet<any>('/api/dialer'), [busy, act] = useAct(), [pick, setPick] = useState(''), [count, setCount] = useState<number | null>(null), [tab, setTab] = useState('script'), x = d.data, s = x?.session, l = x?.lead, embedded = x?.provider === 'zoom' || x?.provider === 'ringcentral'; useTick(!!s)
  const user = useUser(), autoKey = 'autodial:' + user.id
  const hold = useApp((v) => v.hold)
  const [autoChoice, setAuto] = useState<boolean | null>(() => localStorage.getItem(autoKey) === null ? null : localStorage.getItem(autoKey) === '1')
  const auto = autoChoice ?? x?.provider === 'ringcentral'
  const quickKey = personalKey('oneTap')
  const [quick,setQuick] = useState(() => localStorage.getItem(quickKey) !== '0')
  const [phase,setPhase] = useState('')
  const [saving, savePreference] = useAct()
  const delay = [0, 1, 2, 3].includes(user.prefs?.dialDelay) ? Number(user.prefs.dialDelay) : x?.provider === 'ringcentral' ? 0 : 3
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
  useEffect(()=>{stopped.current=false; return ()=>{stopped.current=true}},[])
  const toggleAuto = (v:boolean) => {
    stopped.current = !v
    localStorage.setItem(autoKey,v?'1':'0')
    setAuto(v); setArmed(v); setWaiting(false); setCount(null)
    if(!v) setLeave(null)
  }
  const [armed, setArmed] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const result = useRef<HTMLDivElement>(null)
  const ready = useRef<HTMLDivElement>(null)
  useEffect(() => { if (!pick && x?.campaigns?.length === 1) setPick(x.campaigns[0].id) }, [x?.campaigns?.length])
  const to = async (a: string, body: any = {}): Promise<boolean> => {
    let held = false
    const ok = await act(async () => {
      try {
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
        const next = await api('POST', `/api/dialer/${a}`, body)
        setArmed(!(a === 'start' && autoChoice === null) && !['pause', 'stop', 'cancel'].includes(a))
        setWaiting(false)
        if (a === 'dial' && body.automatic && stopped.current && next.call?.provider === 'ringcentral') {
          d.put(await api('POST','/api/dialer/cancel',{callId:next.call.id}))
          return
        }
        d.put(next)
        if (a === 'dial') ring(String(next.lead.phone), next, true)
      } catch (e) {
        if (a === 'dial') { phoneError(e); stopped.current=true; setAuto(false) }
        if (!clockFirst(e, () => (a === 'dial' ? (body.automatic ? Promise.resolve() : dial()) : to(a, body)))) throw e
        held = true
        setAuto(false)
      }
      finally { setPhase('') }
      stale('/api/dashboard', '/api/setting', '/api/calls', '/api/hub', '/api/alerts')
    })
    if (!ok) { setArmed(false); void d.reload() }
    return ok && !held
  }
  const dial = async (automatic=false) => { setCount(null); if (l && s?.state === 'ready') await to('dial', { rcClient: readyClient(), automatic, expectedLead:l.id, expectedAt:s.state_at }) }
  // Zoom says when somebody picks up and when the call ends. Nobody answering is filed at once and the next business comes up.
  useEffect(() => { const f = (e: Event) => { const p = (e as CustomEvent<PhoneEvent>).detail; if (!s) return; if (p.event === 'connected' && s.state === 'dialing') void to('connected'); else if (s.state === 'dialing' && ['missed', 'ended'].includes(p.event)) void to('missed', { providerId: p.id }).then((ok) => { if (ok) toast(`${l?.business_name}: no answer. Filed.`) }); else if (s.state === 'talking' && ['missed', 'ended'].includes(p.event)) void to('ended', { providerId: p.id }) }; addEventListener('phone', f); return () => removeEventListener('phone', f) })
  // With automatic dialing on, the next call starts after a short countdown that can be stopped.
  // With recordings, a call that nobody sorts is left to the AI after half a minute, so the dialing goes on. Touching the form stops that.
  const [edited, setEdited] = useState<string>()
  const [leave, setLeave] = useState<number | null>(null)
  const keepResult = () => { setEdited(s?.call_id); setLeave(null) }
  const canDefer = s?.state === 'wrapping' && auto && armed && x?.ai && s.call_id !== edited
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
    if (!auto || !armed || waiting || saving || busy || hold || s?.state !== 'ready' || !l) return
    setCount(delay)
    const tick = setInterval(() => setCount(n => n === null ? null : Math.max(0, n - 1)), 1000)
    // Some extensions briefly report "not ready" after a hangup. Never send
    // the next number until that same phone is ready again.
    const deadline = Date.now() + delay * 1000 + 10000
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
    let next = setTimeout(start, delay * 1000)
    return () => { clearInterval(tick); clearTimeout(next) }
  }, [auto, armed, waiting, saving, busy, delay, s?.state, s?.id, s?.state_at, l?.id, x?.provider, /* A closed message box starts the countdown again. */ hold])
  useEffect(() => {
    if (s?.state === 'wrapping' || s?.state === 'talking') result.current?.scrollIntoView({ block: s.state==='wrapping'?'start':'nearest' })
    if (s?.state === 'ready') ready.current?.scrollIntoView({ block: 'nearest' })
  }, [s?.state, s?.call_id, l?.id])
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.repeat || busy || document.querySelector('dialog[open],[role=dialog]') || /INPUT|TEXTAREA|SELECT|BUTTON/.test((e.target as HTMLElement).tagName) || e.ctrlKey || e.metaKey) return; if (e.key === ' ' && s?.state === 'ready') { e.preventDefault(); void dial() } else if (e.key === ' ' && ['dialing', 'talking'].includes(s?.state)) { e.preventDefault(); void to(s.state === 'dialing' ? 'missed' : 'ended') } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f) })
  const status = phase || (s?.state === 'paused' ? 'Paused · press Keep calling' :
    s?.state === 'wrapping' ? 'Result needed · choose an outcome' :
    s?.state === 'empty' ? (/outside calling hours/i.test(x.why) ? 'Outside calling hours · check again later' : 'No eligible leads · check again') :
    s?.state === 'ready' ? waiting || !armed || !auto ? 'Ready · press Call now' : count ? 'Next call in ' + count + 's' : 'Waiting for phone · check RingCentral if this continues' :
    s?.state === 'dialing' ? 'Ringing' : s?.state === 'talking' ? 'On a call' : '')
  useEffect(() => {
    const stop = (e:KeyboardEvent) => { if (e.key==='Escape' && s && auto && !document.querySelector('[role=dialog]')) toggleAuto(false) }
    addEventListener('keydown',stop)
    return () => removeEventListener('keydown',stop)
  })
  const t = x?.today, camp = x?.campaign, secs = s ? (Date.now() - Date.parse(s.state_at)) / 1000 : 0, fill = (b: string) => b.replace(/\{\{?\s*(your name|my name|caller)\s*\}?\}/gi, (get().session?.user?.name ?? '').split(' ')[0]!).replace(/\{\{?\s*(name|dm|dm_name|first name)\s*\}?\}/gi, l?.dm_name || 'there').replace(/\{\{?\s*(business|business_name|company)\s*\}?\}/gi, l?.business_name || '').replace(/\{\{?\s*(town|city)\s*\}?\}/gi, l?.town || '')
  const chosen = x?.campaigns?.find((c: any) => c.id === pick), closed = !!chosen?.opens?.at, current = s ? x.campaigns?.find((c: any) => c.id === s.campaign_id) : null
  return <div className="page"><Head title="Dialer" text={s ? camp?.name : 'Choose a campaign to preview the queue.'}>{s && s.state !== 'paused' && <Button icon={Pause} disabled={!['ready', 'empty'].includes(s.state)} busy={busy} onClick={() => to('pause')}>Pause</Button>}{s && <Button icon={Square} disabled={['dialing', 'talking', 'wrapping'].includes(s.state)} busy={busy} onClick={() => to('stop')}>Stop for today</Button>}</Head>
    <Load of={d}>{() => <div className="stack">
      {s && <div className="queue-stop row between"><small role="status">{!auto ? 'Auto-dial off · '+status : status}</small>
        <Button size="small" icon={auto ? Square : Play} onClick={() => toggleAuto(!auto)}>{auto ? 'Stop auto-dial' : 'Resume auto-dial'}</Button></div>}
      {(!s || s?.state==="paused") && <Coverage />}
      <div className="dial-pace row wrap between">
        <Check label="Auto-dial next lead" value={auto} onChange={toggleAuto} />
                <div className="row wrap">
          <Check label="One-tap outcomes" value={quick} onChange={v => { localStorage.setItem(quickKey,v?'1':'0'); setQuick(v) }} />
          <span className="soft">Time before next dial</span>
          <fieldset disabled={saving} className="dial-delays">
            <Seg label="Time before next dial" options={delays} value={String(delay)} onChange={changeDelay} />
          </fieldset>
        </div>
      </div>
      <div className="stack" style={{ order: s?.state === 'wrapping' || x.call?.provider === 'ringcentral' ? 1 : 0 }}>
      {t && <Figures items={[{ label: 'Dials', value: num(t.dials), note: x.goal ? `Campaign target · ${num(x.goal)}` : undefined }, { label: 'Spoke to someone', value: num(t.spoken), note: t.connectRate !== null ? `${num(t.connectRate)}% of dials` : undefined }, { label: 'Decision makers', value: num(t.dms) }, { label: 'Callbacks', value: num(t.callbacks) }, { label: 'Meetings booked', value: num(t.bookings), note: x.bookingGoal ? `Campaign target · ${num(x.bookingGoal)}` : undefined }, { label: 'Talk time', value: clock(t.talk) }]} />}
      {x.setter && <div className="row wrap"><Tag tone={x.setter.met ? 'good' : 'idle'}>{x.setter.met ? 'Daily goal met' : 'Today'}</Tag>
        <b>{x.setter.reason}</b><small className="soft">Across all campaigns · {SETTER_DIALS} dials or one booking</small></div>}
      {t && x.goal > 0 && <div className="bar" aria-label={`${t.dials} of ${x.goal} dials`}><i style={{ transform: `scaleX(${Math.min(1, t.dials / x.goal)})` }} /></div>}
      </div>
      {!s && <Card title="Start calling">{x.campaigns.length ? <div className="stack"><div className="list">{x.campaigns.map((c: any) => <button key={c.id} onClick={() => setPick(c.id)} aria-pressed={pick === c.id}><input type="radio" readOnly tabIndex={-1} checked={pick === c.id} style={{ accentColor: 'var(--brand)', width: 18, height: 18 }} /><span className="grow">{c.name}<small>{c.sheet}{c.daily_goal && `, ${num(c.daily_goal)} dials a day`}</small>{c.zones?.length > 0 && <small><ZonesLine zones={c.zones} /></small>}</span>{c.zones?.length > 0 && <Tag tone={c.open ? 'good' : 'warn'}>{c.open ? 'Open now' : c.opens?.at ? opensAt(c.opens.at) : 'Closed now'}</Tag>}</button>)}</div>{chosen && <HoursNote c={chosen} reload={d.reload} />}<div><Button kind="main" size="big" icon={closed ? Clock3 : PhoneCall} disabled={!pick || (closed && !x.due)} busy={busy} onClick={() => to('start', { campaignId: pick })}>{closed ? x.due ? 'Start with my callbacks' : opensAt(chosen.opens.at) : 'Start calling'}</Button></div><small role="status">{!pick ? 'Choose a campaign to continue.' : closed ? 'This page wakes up by itself when calling opens.' : auto ? 'Auto-dial on · Start calling begins the queue.' : 'Auto-dial off · Start calling loads a lead. Press Call now to dial.'}</small>{pick && <Readiness key={pick} id={pick} />}</div> : <Empty icon={PhoneCall} title="No campaign is running" text="A campaign is a data sheet to call, a script and the hours when calls are allowed. A manager can start one."><Button kind="main" onClick={() => go('/r/campaigns?add=1')}>Make a campaign</Button></Empty>}</Card>}
      {s?.state === 'paused' && <Card><Empty icon={Pause} title="You are on a pause" text={`Paused for ${clock(secs)}. Your calls are waiting.`}><Button kind="main" size="big" icon={Play} busy={busy} onClick={() => to('next')}>Keep calling</Button></Empty></Card>}
      {s?.state === 'empty' && <Card>{current?.opens && <HoursNote c={current} reload={d.reload} />}<Empty icon={Clock3} title={current?.open && /outside calling hours/i.test(x.why) ? 'Calling hours are open now' : 'Nobody to call right now'} text={current?.open && /outside calling hours/i.test(x.why) ? 'Press Check again to get your first business.' : x.why}><Button icon={Play} busy={busy} onClick={() => to('next')}>Check again</Button></Empty></Card>}
      {s && l && s.state !== 'paused' && <div className="cols"><div className="s7 stack"><div className="missed-spot" ref={missedSpot} /><Card><div className="row wrap" style={{ alignItems: 'flex-start' }}><div className="grow"><h2 style={{ fontSize: 24 }}><A to={`/r/leads/${l.id}`} style={{ textDecoration: 'none' }}>{l.business_name}</A></h2><p className="soft">{[l.dm_name && `${l.dm_name}${l.dm_title ? `, ${l.dm_title}` : ''}`, l.industry].filter(Boolean).join('. ') || 'No decision maker name yet'}</p></div>{x.why && <Tag tone="info">{x.why}</Tag>}</div>
          <div className="row wrap mt" style={{ gap: 14 }}><b style={{ font: '700 26px var(--head)' }}>{l.phone}</b><Icon small icon={Copy} label="Copy the number" onClick={() => copy(l.phone)} /><NowThere tz={l.timezone} place={[l.town, l.state].filter(Boolean).join(', ') || undefined} /></div>
          <div className="row wrap mt dial-ready" ref={ready}>{s.state === 'ready' && <><Button kind="main" size="big" icon={Phone} busy={busy} onClick={() => dial()}>{count !== null ? count ? `Calling in ${count}` : 'Waiting for phone…' : 'Call now'}</Button>{count !== null ? <Button size="big" onClick={() => { setWaiting(true); setCount(null) }}>Wait</Button> : <Button size="big" icon={SkipForward} busy={busy} onClick={() => to('skip', { reason: 'Skipped by the caller' })}>Skip</Button>}</>}{s.state === 'dialing' && <><Button kind="main" size="big" icon={PhoneCall} busy={busy} onClick={() => to('connected')}>They answered</Button><Button size="big" icon={PhoneOff} busy={busy} onClick={() => to('missed')}>Nobody answered</Button><Button size="big" kind="plain" busy={busy} onClick={() => to('ended')}>Something else</Button>{x.call?.provider === 'ringcentral' && <Button kind="plain" busy={busy} onClick={() => { setAuto(false); void to('cancel', { callId: s.call_id }) }}>I did not place this call</Button>}<span className="soft">Ringing {clock(secs)}</span></>}{s.state === 'talking' && <><Button kind="main" size="big" icon={PhoneOff} busy={busy} onClick={() => to('ended')}>End call</Button><b style={{ font: '700 24px var(--head)' }}>{clock(secs)}</b></>}{l.website && <a className="btn" href={/^https?:/.test(l.website) ? l.website : `https://${l.website}`} target="_blank" rel="noopener noreferrer"><Globe size={17} />Website</a>}</div>
          {l.promise && <p className="known-note"><Clock3 size={16} /><span><b>You promised to call.</b> {[when(l.promise.due_at), l.promise.reason, l.promise.tries ? `Tried ${num(l.promise.tries)} ${l.promise.tries === 1 ? 'time' : 'times'}` : ''].filter(Boolean).join('. ')}</span></p>}<HiringNote key={l.id} id={l.id} />{l.also?.length > 0 && <AlsoOn rows={l.also} />}
          {x.call?.provider === 'ringcentral' && s.call_id && <CampaignControls callId={s.call_id} />}
          {l.notes && (s.state === 'wrapping' || x.call?.provider === 'ringcentral' ? <details className="mt"><summary>Lead notes</summary><p className="pre">{l.notes}</p></details> : <p className="pre mt">{l.notes}</p>)}</Card>
        {(s.state === 'wrapping' || s.state === 'talking' || (s.state === 'dialing' && x.call?.provider === 'ringcentral')) && <Card title={s.state === 'wrapping' ? 'How did it go?' : 'Call notes and result'}><div onPointerDown={keepResult} onKeyDown={keepResult}><div ref={result} className="dial-result-anchor" /><WrapUp draftKey={"call:"+x.call.id} quick={quick && (s.state === "wrapping" || x.call.provider === "ringcentral")} key={x.call?.id} keys={s.state === 'wrapping'} livePhone={s.state !== 'wrapping' && x.call?.provider === 'ringcentral'} autoNext={auto} onEdit={keepResult} lead={l} leadId={l.id} closers={x.closers} busy={busy} onSave={(w) => to('wrap', { callId: x.call.id, wrap: w })} /></div>{s.state === 'wrapping' && x.records && !x.ai && <p className="soft mt">The AI cannot write up calls right now, so choose the result yourself.</p>}{s.state === 'wrapping' && x.ai && <div className="mt">{leave !== null && <p className="soft" role="status">The AI takes this one in {leave} seconds. <button className="link" onClick={keepResult}>I will do it</button></p>}<Button wide busy={busy} onClick={() => to('later')}>Let the AI set the result, next call</Button><p className="faint mt">It listens to the recording and files the result. It asks you if a date is missing.</p></div>}</Card>}
        {(x.past.length > 0 || x.comments.length > 0) && <Card title="What happened before"><ul className="list">{x.past.map((p: any) => <li key={p.id}><span className="grow">{p.summary || p.notes || 'No notes'}<small>{when(p.started_at)} by {p.user}</small></span><Tag v={p.outcome} /></li>)}{x.comments.map((c: any, i: number) => <li key={i}><span className="grow">{c.body}<small>{c.who}, {ago(c.at)}</small></span></li>)}</ul></Card>}</div>
      <div className="s5 stack"><Card title={tab === 'script' ? x.script?.name ?? 'Script' : 'Objections'} acts={<Seg label="Help beside the call" value={tab} onChange={setTab} options={[['script', 'Script'], ['no', 'Objections']]} />}>{tab === 'script' ? x.script ? <p className="pre" style={{ fontSize: 16.5, lineHeight: 1.65 }}>{fill(x.script.body)}</p> : <p className="soft">No approved script yet. A manager can add one in <A to="/sales/playbook" className="link">Scripts and rules</A>.</p> : x.objections.length ? x.objections.map((o: any) => <div key={o.name} style={{ marginBottom: 14 }}><b>{o.name}</b><p className="pre">{fill(o.body)}</p></div>) : <p className="soft">No approved answers to objections yet.</p>}</Card></div></div>}
      {s?.state === 'wrapping' && !l && x.call && <Card title="How did it go?"><WrapUp draftKey={"call:"+x.call.id} quick={quick && (s.state === "wrapping" || x.call.provider === "ringcentral")} key={x.call.id} keys autoNext={auto} onEdit={keepResult} closers={x.closers} busy={busy} onSave={wrap => to('wrap', { callId: x.call.id, wrap })} /></Card>}{!embedded && <p className="faint">Calls open in the phone app on this device. If your browser asks to open it, choose Open first, then come back here. Press Space to call, Space again when it ends, and a number key to choose the result. Ask an admin about browser calling in Connections.</p>}</div>}</Load></div>
}
