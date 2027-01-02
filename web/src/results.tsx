import { Quick } from './briefs.tsx'
// The result of a call inside the dialer. Everything is on the screen while they talk: what the setter got, how it went,
// and one button that locks it in and goes on. When nobody answered, one press does all of it.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CalendarCheck, CalendarClock, Check as Tick, LockKeyhole, Mail, Send, UserRound } from 'lucide-react'
import { MAIL_AFTER } from '../../shared/schema.ts'
import { api, fromInput, get, toast, toInput, useAct, useDebounced, useGet, useUser, set as setApp, stale } from './lib.ts'
import { Button, Check, Dialog, Pick, Seg, Switch } from './ui.tsx'
import { Times, TwoTimes } from './call-work.tsx'
import { useDraft } from './drafts.tsx'
import { connectEmail } from './senders.tsx'
import { WrapUp } from './wrapup.tsx'

/** One press: saved, and the next business comes up. */
export const NOBODY: [string, string][] = [['No answer', '8'], ['Voicemail', '9'], ['Busy', '0'], ['Wrong number', '']]
/** Somebody answered: these wait for Log call, so what was got on the call is never lost. */
const ANSWERED: [string, string][] = [['Interested', '2'], ['Email requested', '4'], ['Decision maker unavailable', '5'], ['Gatekeeper', '6'], ['Not interested', '7'], ['Do not call', ''], ['Other', '']]
const GOT = [['booking', 'Booking', CalendarCheck, '1'], ['email', 'Email', Mail, ''], ['dm_name', 'DM name', UserRound, ''], ['callback', 'Call back time', CalendarClock, '3']] as const
type Got = (typeof GOT)[number][0]
const MAILS = /^[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}$/i, one = (v: unknown) => String(v ?? '').trim().split(/[\s,;|]+/)[0] ?? ''
type V = { got: Partial<Record<Got, boolean>>; picked: string; callbackAt: string | null; meetAt: string | null; closer: string; mode: string; reason: string; name: string; email: string; notes: string; boss: boolean | null; recontact: string; mail: boolean | null }

/** A day and time in as few presses as possible. */
function When({ at, onAt, leadId, closer, label, soon }: { soon?: boolean; at: string | null; onAt: (at: string | null) => void; leadId?: string; closer?: string; label: string }) {
  const [say, setSay] = useState(''), slow = useDebounced(say, 350), [read, setRead] = useState<any>(null), put = useRef(onAt); put.current = onAt
  useEffect(() => { if (!slow.trim()) return; let on = true; void api('POST', '/api/when', { text: slow, leadId }).then((r) => { if (on) { setRead(r); put.current(r.at ?? null) } }, () => undefined); return () => { on = false } }, [slow, leadId])
  const type = (x: string) => { setSay(x); setRead(null); onAt(null) }
  return <div className="con-when"><div className="chips" role="group" aria-label={label}>
      {soon && <button type="button" className="chip" onClick={() => { setSay(''); setRead(null); onAt(new Date(Date.now() + 36e5).toISOString()) }}>In 1 hour</button>}
      {['Tomorrow 10 AM', 'Tomorrow 2 PM', 'Monday 10 AM', 'Next week'].map((t) => <button key={t} type="button" className="chip" aria-pressed={say === t} onClick={() => type(t)}>{t}</button>)}</div>
    <div className="con-two"><input className="in" aria-label={label} value={say} placeholder="Or type it: Tuesday at 3" onChange={(e) => type(e.target.value)} /><input className="in" type="datetime-local" aria-label={`${label}, exact time on your clock`} value={toInput(at)} onChange={(e) => { setSay(''); setRead(null); onAt(fromInput(e.target.value)) }} /></div>
    {read?.ask && <small className="soft" role="status">{read.ask}</small>}{at && <Times at={at} lead={leadId} closer={closer || undefined} pick={(x) => { setSay(''); setRead(null); onAt(x) }} />}</div>
}

export function CallResult({ must = false, gate = false, oneTap = false, call, lead, closers = [], mail, busy, on, live, wrapping, auto, onEdit, onHang, onSave, children }: { /** Calling is locked until this is filled in. */ must?: boolean; /** In its own box after a manual call, without a next business. */ gate?: boolean; oneTap?: boolean; call?: any; lead?: any; closers?: any[]; mail?: any; busy: boolean; on: boolean; live: boolean; wrapping: boolean; auto: boolean; onEdit: () => void; onHang: () => void; onSave: (w: any) => Promise<boolean>; children?: ReactNode }) {
  const draft = useDraft(call ? 'result:' + call.id : undefined), mine = one(lead?.email)
  const [v, setV] = useState<V>({ got: {}, picked: '', callbackAt: null, meetAt: null, closer: '', mode: 'Zoom', reason: '', name: lead?.dm_name ?? '', email: mine, notes: '', boss: null, recontact: '3months', mail: null, ...draft.initial }), [ask, setAsk] = useState(''), yes = useRef<HTMLButtonElement>(null), box = useRef<HTMLElement>(null), lock = useRef<HTMLDivElement>(null), silent = !!call?.ended_at && !call.connected_at
  const put = (o: Partial<V>) => { onEdit(); draft.write(o); setV((x) => ({ ...x, ...o })) }, g = v.got
  // What was got on the call already says how it went, so most calls need no second choice.
  const outcome = g.booking ? 'Meeting booked' : v.picked || (g.callback ? 'Callback requested' : g.email ? 'Email requested' : g.dm_name ? 'Gatekeeper' : ''), boss = v.boss ?? ['Meeting booked', 'Interested'].includes(outcome)
  const canEmail = (value:string) => !!mail?.ready && MAIL_AFTER.includes(value) && (!!mail.talk || (!mine && MAILS.test(v.email.trim())))
  const shouldEmail = (value:string) => canEmail(value) && (v.mail ?? (mail.auto || (!oneTap && value === 'Email requested')))
  const may = canEmail(outcome), send = shouldEmail(outcome)
  const save = async (o: Record<string, any>) => { if (busy || !on) return; const { got, ...rest } = o; if (await onSave({ got, notes: v.notes.trim() || undefined, dmName: v.name.trim() || undefined, email: MAILS.test(v.email.trim()) ? v.email.trim() : undefined, ...rest })) draft.clear() }
  const nobody = (o: string) => {
    if (busy || !on) return
    if (g.booking || g.callback) return toast(`You ticked ${g.booking ? 'a booking' : 'a call back time'}. Take the tick off first, or press Log call.`, { bad: true })
    onEdit(); if (!oneTap && o !== 'Wrong number' && mail?.ready && mail.missed && !mail.auto) { setAsk(o); onHang(); return }
    void save({ outcome: o, got: [], dmReached: false, ...(oneTap && !mail?.auto ? {mail:false} : {}) })
  }
  const log = (chosen=outcome) => {
    const selectedBoss = v.boss ?? ['Meeting booked','Interested'].includes(chosen)
    const selectedMail = shouldEmail(chosen)
    if (busy || !on) return
    if (!chosen) return toast('Tick what you got, or choose how the call went.', { bad: true })
    if (g.booking && !v.meetAt) return toast('Choose the day and time of the meeting.', { bad: true })
    if (g.callback && !v.callbackAt) return toast('Choose when to call back, so it is not forgotten.', { bad: true })
    if (g.email && !MAILS.test(v.email.trim())) return toast('Type the email you got.', { bad: true })
    if (g.dm_name && !v.name.trim()) return toast('Type the name you got.', { bad: true })
    void save({ outcome:chosen, got: GOT.map(([k]) => k).filter((k) => g[k]), callbackAt: g.callback ? v.callbackAt : null, dmReached: selectedBoss, meeting: g.booking ? { starts_at: v.meetAt, contact_name: v.name.trim() || undefined, email: MAILS.test(v.email.trim()) ? v.email.trim() : undefined, closer_id: v.closer || null, mode: v.mode, reason: v.reason.trim() || undefined } : null, ...(chosen === 'Not interested' ? { recontact: v.recontact } : {}), ...(selectedMail ? { mail: true } : {}) })
  }
  const tick = (k: Got) => { if (on) put({ got: { ...g, [k]: !g[k] } }) }
  const pick = (o: string) => { if (!on || busy) return; if (g.booking) return toast('This call has a booking, so the result is Meeting booked.'); put({ picked: !oneTap && v.picked === o ? '' : o })
    if (oneTap) log(o) }
  useEffect(() => { if (ask && !busy) yes.current?.focus() }, [ask, busy])
  // The moment calling is locked, the buttons that unlock it are on the screen, also on a phone.
  useEffect(() => { if (must && !gate) lock.current?.scrollIntoView({ block: 'nearest' }) }, [must, gate, call?.id])
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (!on || busy || ask || e.repeat || e.defaultPrevented || e.altKey) return
      const top = [...document.querySelectorAll('dialog[open]:not(.rc-layer)')].at(-1); if (top && !top.contains(box.current)) return
      const tag = (e.target as HTMLElement).tagName, typing = /INPUT|TEXTAREA|SELECT/.test(tag)
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || (!typing && tag !== 'BUTTON' && outcome))) { e.preventDefault(); log(); return }
      // While a call is up, digits belong to the phone menu of the business.
      if (typing || e.ctrlKey || e.metaKey || !e.key.trim() || (live && !wrapping)) return
      const t = GOT.find((x) => x[3] && x[3] === e.key), n = NOBODY.find((x) => x[1] && x[1] === e.key), a = ANSWERED.find((x) => x[1] && x[1] === e.key)
      if (t) { e.preventDefault(); tick(t[0]) } else if (n) { e.preventDefault(); nobody(n[0]) } else if (a) { e.preventDefault(); pick(a[0]) }
    }; addEventListener('keydown', f); return () => removeEventListener('keydown', f)
  })
  const next = gate ? 'and unlock calling' : auto ? 'and dial the next one' : 'and go to the next one', key = (k: string) => k && wrapping ? <kbd aria-hidden>{k}</kbd> : null
  if (ask) return <section ref={box} className="card con-result con-ask" aria-label="Email them?"><div className="con-body"><h2>{ask}. Send them the short email?</h2><p className="soft wrap-any">It says we tried to call, and goes to {mail.missed}.</p>
    <div className="con-ask-acts"><button ref={yes} type="button" className="btn main big" disabled={busy} onClick={() => void save({ outcome: ask, got: [], dmReached: false, mail: true })}><Send size={17} />Send it {next}</button><Button size="big" busy={busy} onClick={() => void save({ outcome: ask, got: [], dmReached: false, mail: false })}>{gate ? 'No email' : 'No email, next call'}</Button></div>
    <button type="button" className="link" disabled={busy} onClick={() => { void saveMail({ missed: true }).then(() => save({ outcome: ask, got: [], dmReached: false, mail: true })) }}>Always send it by itself, and never ask me again</button></div></section>
  return <section ref={box} className={`card con-result${on ? '' : ' off'}${must ? ' locked' : ''}${must && silent ? ' silent' : ''}`} aria-label="Result of the call">
    {must && !gate && <div className="con-lock" role="alert" ref={lock}><LockKeyhole size={20} aria-hidden /><span><b>Log this call to keep calling</b>{silent ? 'Nobody picked up? Press No answer or Voicemail to go on.' : 'The next call will not dial until you choose a result.'}</span></div>}
    <div className="con-body">
      {lead&&on&&<Quick key={lead.id} lead={lead} closers={closers} v={v} put={put} touch={onEdit}/>}
      {lead&&on&&<TwoTimes slim key={'two'+lead.id} lead={lead} closers={closers} at={g.booking?v.meetAt:null} pick={(meetAt,closer)=>put({got:{...g,booking:true},meetAt,closer:v.closer||closer})}/>}
      <div className="con-part"><h3 id="con-got">What did you get?</h3><div className="con-got" role="group" aria-labelledby="con-got">{GOT.map(([k, t, I, d]) => <button key={k} type="button" className="con-tile" aria-pressed={!!g[k]} disabled={!on} onClick={() => tick(k)}>{g[k] ? <Tick size={18} aria-hidden /> : <I size={18} aria-hidden />}<span>{t}</span>{key(d)}</button>)}</div>
        {(g.email || g.dm_name) && <div className="con-two">{g.email && <input className="in" type="email" aria-label="Their email" autoFocus={!v.email} placeholder="Their email" value={v.email} onChange={(e) => put({ email: e.target.value })} />}{g.dm_name && <input className="in" aria-label="Decision maker's name" autoFocus={!v.name} placeholder="Decision maker's name" value={v.name} onChange={(e) => put({ name: e.target.value })} />}</div>}
        {g.booking && <div className="con-more"><b>When is the meeting?</b><When label="When is the meeting?" at={v.meetAt} onAt={(meetAt) => put({ meetAt })} leadId={lead?.id} closer={v.closer || undefined} /><div className="con-two"><Pick label="Who runs the meeting" any="Who runs it? Choose later" value={v.closer} options={closers.map((c) => [c.id, c.name])} onChange={(closer) => put({ closer })} /><Pick label="How you meet" value={v.mode} options={['Zoom', 'Phone', 'In person', 'Other']} onChange={(mode) => put({ mode })} /></div><input className="in" aria-label="What do they need help with?" placeholder="What do they need help with? (optional)" value={v.reason} onChange={(e) => put({ reason: e.target.value })} /></div>}
        {g.callback && <div className="con-more"><b>When should we call back?</b><When soon label="When should we call back?" at={v.callbackAt} onAt={(callbackAt) => put({ callbackAt })} leadId={lead?.id} /></div>}</div>
      <div className="con-part"><h3 id="con-yes">They answered {oneTap && <small className="soft">one press saves and dials next</small>}</h3><div className="con-res" role="group" aria-labelledby="con-yes">{ANSWERED.map(([o, d]) => <button key={o} type="button" className="con-pick" aria-pressed={outcome === o} disabled={!on || busy} onClick={() => pick(o)}><span>{o === 'Decision maker unavailable' ? 'DM not there' : o}</span>{key(d)}</button>)}</div>
        {outcome === 'Not interested' && <Seg label="After this" value={v.recontact} onChange={(recontact) => put({ recontact })} options={[['3months', 'Try in 3 months'], ['none', 'Leave it'], ['never', 'Never call again']]} />}</div>
      <div className="con-part con-none"><h3 id="con-no">Nobody there <small className="soft">{gate ? 'one press logs it' : 'one press, then the next call'}</small></h3><div className="con-res" role="group" aria-labelledby="con-no">{NOBODY.map(([o, d]) => <button key={o} type="button" className={`con-pick quick${must && silent && o === 'No answer' ? ' likely' : ''}`} disabled={!on || busy} onClick={() => nobody(o)}><span>{o}</span>{key(d)}</button>)}</div></div>
      <textarea className="in con-notes" aria-label="Notes" rows={1} placeholder="Notes (optional)" disabled={!on} value={v.notes} onChange={(e) => put({ notes: e.target.value })} />
      {children}
    </div>
    <footer className="con-foot"><div className="con-say" role="status">{outcome ? <b>{outcome}</b> : <span className="soft">{on ? must ? 'Choose what happened on the call.' : 'Tick it while you talk, then log the call.' : 'These open when you call.'}</span>}
        {on && outcome && <span className="con-ticks"><Check label="Spoke to the decision maker" value={boss} onChange={(boss) => put({ boss })} />{may && <Check label="Email them about us" value={!!send} onChange={(mail) => put({ mail })} />}{!mail?.ready && outcome === 'Email requested' && <button type="button" className="link" onClick={() => connectEmail()}>Connect your email to send it from here</button>}</span>}</div>
      <Button kind="main" size="big" icon={Tick} busy={busy} disabled={!on || !outcome} title={`Saves this call ${next}`} onClick={()=>log()}>{auto && !gate ? 'Log call, dial next' : 'Log call'}</Button></footer>
  </section>
}

/** What this person wants to go by itself. Kept with their account, so it is the same on every device. */
export async function saveMail(o: { missed?: boolean; booked?: boolean }) {
  const mailAuto = { ...get().session?.user?.prefs?.mailAuto, ...o }
  await api('PATCH', '/api/me', { prefs: { mailAuto } }); setApp((s: any) => (s.session?.user ? { session: { ...s.session, user: { ...s.session.user, prefs: { ...s.session.user.prefs, mailAuto } } } } : s)); stale('/api/dialer', '/api/outbox')
}
const delays: [string, string][] = [['0', 'Instant'], ['1', '1 second'], ['2', '2 seconds'], ['3', '3 seconds']]
/** The few things a caller sets once: how the next call starts, and what goes out by itself. */
export function DialSettings({ mail, auto, onAuto, delay, onDelay, saving }: { mail?: any; auto: boolean; onAuto: (v: boolean) => void; delay: number; onDelay: (v: string) => void; saving: boolean }) {
  const [busy, act] = useAct(), pr = useUser().prefs?.mailAuto ?? {}, turn = (o: any, say: string) => void act(() => saveMail(o), say)
  return <div className="con-set"><section><Check label="Auto-dial next lead" help="When a call is logged, the next business is dialed." value={auto} onChange={onAuto} />
      <div className="row wrap"><span className="soft">Time before next dial</span><fieldset disabled={saving} className="dial-delays"><Seg label="Time before next dial" options={delays} value={String(delay)} onChange={onDelay} /></fieldset></div></section>
    <section><Switch label="Send the email by itself after a call" value={mail?.all || pr.missed === true} disabled={busy || !mail || mail.all || (!mail.ready && pr.missed !== true)} onChange={(v) => turn({ missed: v }, v ? 'Emails go by themselves from now on' : 'You are asked each time')} />
      <p className="soft">{mail?.all ? 'An admin turned this on for everybody. ' : ''}Nobody picked up: a short email goes out 5 minutes later. They answered: the email about us is ticked for you. A business that said no never gets one.</p>
      <Switch label="Send the meeting details by itself after a booking" value={pr.booked === true} disabled={busy || !mail || (!mail.box && pr.booked !== true)} onChange={(v) => turn({ booked: v }, v ? 'Meeting details go by themselves from now on' : 'You see the message first')} />
      {mail && !mail.ready && <p className="con-need">Your email is not connected yet, so nothing can be sent from here. <button type="button" className="link" onClick={() => connectEmail()}>Connect my email</button></p>}
      {mail?.ready && <small className="soft">{mail.used} of {mail.limit} automatic emails used today.</small>}</section></div>
}

/** Puts a wrong press right without leaving the dialer. */
export function FixLast({ last, closers, onClose }: { last: any; closers: any[]; onClose: () => void }) {
  const d = useGet<any>(`/api/calls/${last.id}`), [busy, act] = useAct(), c = d.data?.call
  return <Dialog side title="Change the result" text={last.title} onClose={onClose}>{c ? <WrapUp draftKey={'call:' + c.id} lead={c.lead} leadId={c.lead_id} closers={closers} busy={busy} yes="Save the result" start={{ outcome: c.outcome, notes: c.notes ?? '', dmReached: !!c.dm_reached }} onSave={(w) => act(async () => { await api('POST', `/api/calls/${c.id}/result`, w); stale('/api/dialer', '/api/calls', '/api/outbox', '/api/setting', '/api/hub'); onClose() }, 'Saved')} /> : <p className="soft">Loading…</p>}</Dialog>
}
