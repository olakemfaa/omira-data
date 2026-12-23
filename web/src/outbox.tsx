// Messages that are ready to send: the details after a booked meeting, a short email to a business that did not pick up,
// and the page where every one of them is kept with its numbers.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Mail, MessageSquareText, PhoneMissed, Plug, Send, Settings2, X } from 'lucide-react'
import { api, can, copy, day, go, many, num, oops, set as setApp, stale, toast, useAct, useApp, useGet, useParams, usePage, when } from './lib.ts'
import { A, Alert, Button, Card, Confirm, Dialog, Empty, Field, Figures, Head, Load, Pages, Period, Pick, Switch, Tabs, Tag, Text, Wide } from './ui.tsx'
import { Bars, ChartCard, Stacked } from './charts.tsx'
import { openEmail } from './nextstep.tsx'
import { bothWhen } from './zones.tsx'

const READY = '/api/outbox/ready', fresh = () => stale(READY, '/api/outbox')
/** Opens the message box for a meeting from anywhere in the app. */
export const sendDetails = (meetingId: string) => dispatchEvent(new CustomEvent('outbox-meeting', { detail: meetingId }))
const onPhone = () => matchMedia('(pointer: coarse)').matches
const tidy = (t: string) => t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
const openText = (to: string, text: string) => { if (onPhone()) location.href = `sms:${to.replace(/[^\d+]/g, '')}${/iPhone|iPad|Mac/.test(navigator.userAgent) ? '&' : '?'}body=${encodeURIComponent(text)}`; else void copy(text, 'The text is copied. Paste it into the app you text from') }

// ---------- the box after a booked meeting ----------
export function BookedBox({ d, onClose }: { d: any; onClose: () => void }) {
  const [email, setEmail] = useState(!!d.to || !d.phone), [byText, setByText] = useState(!!d.phone && (d.may.text || onPhone())), [to, setTo] = useState<string>(d.to ?? ''), [phone, setPhone] = useState<string>(d.phone ?? ''), [subject, setSubject] = useState<string>(d.subject)
  const [topics, setTopics] = useState<string>(d.topics), [extra, setExtra] = useState(''), [hand, setHand] = useState<string | null>(null), [sms, setSms] = useState<string>(d.sms), [busy, act] = useAct(), [left, setLeft] = useState(false)
  const made = tidy(d.text.replace('{topics}', () => topics.trim().replace(/[.\s]+$/, '')).replace('{extra}', () => extra.trim())), body = hand ?? made, both = email && byText, ownApp = email && !d.may.email
  const send = () => act(async () => {
    const r = await api('POST', `/api/outbox/${d.id}/send`, { email, by_text: byText, to: to.trim(), subject, text: body, sms_to: phone, sms }); fresh(); stale('/api/r/meetings')
    if (ownApp) openEmail({ to: to.trim(), subject, text: body })
    if (byText && !d.may.text) { if (ownApp) { setLeft(true); return } openText(phone, sms) }
    if (r.text && !r.text.ok) toast(`${email ? 'The email went out, but the text did not. ' : ''}${r.text.error}`, { bad: true }); else toast(ownApp ? 'Opened in your email app. Press send there' : both ? 'Email and text sent' : email ? `Email sent to ${to.trim()}` : d.may.text ? 'Text sent' : 'The text is ready'); onClose()
  })
  const skip = () => { if (d.state !== 'draft') return onClose(); void api('POST', `/api/outbox/${d.id}/skip`).then(fresh).catch(oops); onClose() }
  if (left) return <Dialog title="Now the text" text="The email is open in your email app. The text is ready too." onClose={onClose} foot={<><Button onClick={onClose}>Done</Button><Button kind="main" icon={MessageSquareText} onClick={() => { openText(phone, sms); onClose() }}>{onPhone() ? 'Open the text' : 'Copy the text'}</Button></>}><p className="pre">{sms}</p></Dialog>
  return <Dialog wide title={`Send ${d.who || 'them'} the meeting details`} text={`${d.title}, ${bothWhen(d.starts_at, d.tz)}`} onClose={skip} foot={<><Button onClick={skip}>Not now</Button><Button kind="main" icon={Send} busy={busy} disabled={(!email && !byText) || (email && !to.trim()) || (byText && !phone.trim())} onClick={() => void send()}>{both ? 'Send both' : byText ? 'Send the text' : 'Send the email'}</Button></>}>
    <div className="stack out-box">
      {d.sent?.length > 0 && <Alert tone="info">Already sent {d.sent.map((s: any) => `${s.channel === 'text' ? 'by text' : 'by email'} ${when(s.sent_at)}`).join(', ')}.</Alert>}
      <div className="out-how" role="group" aria-label="How to send it">
        <button type="button" className="step-pick" aria-pressed={email} onClick={() => setEmail(!email)}><span className="row"><Mail size={18} /><b>Email</b></span><small>{to.trim() || 'No address yet. Type one below'}</small></button>
        <button type="button" className="step-pick" aria-pressed={byText} onClick={() => setByText(!byText)}><span className="row"><MessageSquareText size={18} /><b>Text message</b></span><small>{phone.trim() || 'No phone number yet'}</small></button>
      </div>
      {email && <section className="stack">
        {ownApp && <Alert>No email account is connected yet, so this opens in your own email app with everything filled in.</Alert>}
        <div className="grid2"><Text label="Their email" type="email" value={to} onChange={setTo} need={!to.trim()} /><Text label="Subject" value={subject} onChange={setSubject} /></div>
        {hand === null ? <><Text long label="What you will talk about" value={topics} onChange={setTopics} help={d.hint ? undefined : 'It goes in the message below.'} />{d.hint && topics !== d.hint && <p className="out-hint"><span>Your note from the call: {d.hint}</span><button type="button" className="link" onClick={() => setTopics(d.hint)}>Use it</button></p>}
          <Text long label="Anything to add (optional)" value={extra} onChange={setExtra} /></> : null}
        <Field label="The email they get" help={hand === null ? 'You can also change the words here.' : undefined}>{(id) => <textarea id={id} className="in" rows={13} value={body} onChange={(e) => setHand(e.target.value)} />}</Field>
        {hand !== null && <button type="button" className="link" style={{ justifySelf: 'start' }} onClick={() => setHand(null)}>Start over from the ready message</button>}
      </section>}
      {byText && <section className="stack"><div className="grid2"><Text label="Their mobile number" type="tel" value={phone} onChange={setPhone} need={!phone.trim()} /></div><Text long label="The text they get" value={sms} onChange={setSms} help={d.may.text ? 'Texts only reach mobile numbers, not office landlines.' : onPhone() ? 'This opens in your texting app, ready to send.' : 'The app cannot send texts yet, so this copies it for you.'} /></section>}
    </div>
  </Dialog>
}

// ---------- the email to a business that did not pick up ----------
export function MissedBox({ d, onClose }: { d: any; onClose: () => void }) {
  const [to, setTo] = useState<string>(d.to), [subject, setSubject] = useState<string>(d.subject), [text, setText] = useState<string>(d.text), [auto, setAuto] = useState(!!d.auto), [busy, act] = useAct()
  const turn = (v: boolean) => { setAuto(v); void api('PATCH', '/api/outbox/rules', { missed_auto: v }).then(() => { fresh(); toast(v ? 'From now on these go by themselves, 5 minutes after the call' : 'You choose each time') }).catch((e) => { setAuto(!v); oops(e) }) }
  const send = () => act(async () => { await api('POST', `/api/outbox/${d.id}/send`, { to: to.trim(), subject, text }); fresh(); if (!d.may.email) openEmail({ to: to.trim(), subject, text }); toast(d.may.email ? `Email sent to ${to.trim()}` : 'Opened in your email app. Press send there'); onClose() })
  const skip = () => act(async () => { await api('POST', `/api/outbox/${d.id}/skip`); fresh(); onClose() })
  return <Dialog wide title={`Email ${d.title}`} text={d.calls > 1 ? `You called ${d.calls} times and nobody picked up.` : 'You called and nobody picked up.'} onClose={onClose} foot={<><Button busy={busy} onClick={() => void skip()}>Do not send</Button><Button kind="main" icon={Send} busy={busy} disabled={!to.trim()} onClick={() => void send()}>{d.may.email ? 'Send the email' : 'Open in my email'}</Button></>}><div className="stack out-box">
    {d.error && d.state === 'failed' && <Alert tone="bad">{d.error}</Alert>}
    <div className="grid2"><Text label="To" type="email" value={to} onChange={setTo} /><Text label="Subject" value={subject} onChange={setSubject} /></div>
    <Field label="Message">{(id) => <textarea id={id} className="in" rows={14} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
    {d.may.auto && d.may.email && <Switch label="Send these by themselves from now on" value={auto} onChange={turn} />}
  </div></Dialog>
}

/** The dialer scrolls down to the business it calls, so there the missed-call line sits right above it. */
export const missedSpot = (n: HTMLElement | null) => setApp({ spot: n })
/** Sits at the top of every page. A booked meeting opens its box; a missed call only leaves a quiet line that never stops the dialing. */
export function SendHost() {
  const on = can('calls', 1) || can('meetings', 1) || can('dialer', 3), r = useGet<any>(on ? READY : null), x = r.data, hold = useApp((s) => s.hold), spot = useApp((s) => s.spot), [box, setBox] = useState<any>(null), [look, setLook] = useState<any>(null), [busy, act] = useAct(), told = useRef(''), shut = useRef(new Set<string>())
  useEffect(() => {
    if (!on) return
    const again = () => { void api('GET', READY).then((v) => { r.put(v); if (v.booked && !shut.current.has(v.booked.id)) { setBox(v.booked); setApp({ hold: true }) } else if (!v.booked) setApp({ hold: false }) }).catch(() => setApp({ hold: false })) }
    const one = (e: Event) => { void api('POST', `/api/outbox/meeting/${(e as CustomEvent).detail}`).then((v) => { if (v) setBox(v) }).catch(oops) }
    addEventListener('outbox', again); addEventListener('outbox-meeting', one); return () => { removeEventListener('outbox', again); removeEventListener('outbox-meeting', one) }
  }, [on])
  // Never left on by accident: without a box on the screen the dialer goes on.
  useEffect(() => { if (!hold || box) return; const t = setTimeout(() => setApp({ hold: false }), 6000); return () => clearTimeout(t) }, [hold, !!box])
  useEffect(() => { const s = x?.soon; if (!s || told.current === s.id || sessionStorage.getItem('soon') === s.id) return; told.current = s.id; sessionStorage.setItem('soon', s.id); toast(`An email to ${s.title} goes out in 5 minutes`, { undo: () => { void api('POST', `/api/outbox/${s.id}/skip`).then(fresh).catch(oops) } }) }, [x?.soon?.id])
  useEffect(() => { if (spot && x?.missed) { document.querySelector('.dial-ready')?.scrollIntoView({ block: 'nearest' }); spot.scrollIntoView({ block: 'nearest' }) } }, [spot, x?.missed?.id])
  if (!on) return null
  const m = x?.missed, close = () => { if (box) shut.current.add(box.id); setBox(null); setApp({ hold: false }) }
  const quick = () => act(async () => { if (x.more > 1) { const s = await api('POST', '/api/outbox/missed/all'); toast(s.failed ? `${many(s.sent, 'email')} sent, ${s.failed} did not go` : `${many(s.sent, 'email')} sent`, { bad: !!s.failed }) } else { await api('POST', `/api/outbox/${m.id}/send`, { to: m.to, subject: m.subject, text: m.text }); toast(`Email sent to ${m.title}`) } fresh() })
  const line = m && <section className="must" aria-label="Email a business that did not pick up"><div className="must-row info out-row"><PhoneMissed size={19} /><span className="grow"><b>Nobody picked up at {m.title}. Send a short email?</b><small>{x.more > 1 ? `${x.more} emails are ready. This one goes to ${m.to}` : `It is ready and goes to ${m.to}`}</small></span><span className="row out-acts"><Button size="small" onClick={() => setLook(m)}>Read it first</Button>{m.may.email ? <Button size="small" kind="main" icon={Send} busy={busy} onClick={() => void quick()}>{x.more > 1 ? `Send all ${x.more}` : 'Send'}</Button> : null}</span><button type="button" className="alert-x" aria-label="Do not send it" onClick={() => void api('POST', `/api/outbox/${m.id}/skip`).then(fresh).catch(oops)}><X size={17} /></button></div></section>
  return <>{line && (spot ? createPortal(line, spot) : line)}{look && <MissedBox d={look} onClose={() => setLook(null)} />}{box && <BookedBox key={box.id} d={box} onClose={close} />}</>
}

// ---------- the page ----------
const STATE: Record<string, [string, string]> = { sent: ['Sent', 'good'], opened: ['Opened in their own app', 'info'], failed: ['Did not go', 'bad'], skipped: ['Not sent', 'idle'], draft: ['Ready', 'warn'], waiting: ['Goes out soon', 'info'], sending: ['Sending', 'info'] }
const KIND: Record<string, string> = { booked: 'Meeting details', missed: 'Missed call', shortlist: 'VA shortlist' }
const HERE = '/sales/messages'
export function OutTabs({ at }: { at: string }) { return <Tabs tabs={[[HERE, 'Messages'], ...(can('followups', 1) || can('outbox', 1) ? [[HERE + '/replies', 'Email replies'] as [string, string]] : [])]} at={at} /> }
export function Messages() {
  usePage('Emails and texts'); const [q, put] = useParams(), url = `/api/outbox?${new URLSearchParams({ period: q.period ?? '30', from: q.from ?? '', to: q.to ?? '', show: q.show ?? '', page: q.page ?? '1' })}`, d = useGet<any>(url), [open, setOpen] = useState<any>(null), [words, setWords] = useState(false), [busy, act] = useAct()
  void busy; const see = (r: any) => void api('GET', `/api/outbox/${r.id}`).then((v) => setOpen(v ?? { ...r, done: true })).catch(oops), shut = () => { setOpen(null); fresh() }
  return <div className="page wide"><Head title="Emails and texts" text="What the app wrote to businesses after calls and meetings."><Period q={q} put={put} />{d.data?.edit && <Button icon={Settings2} onClick={() => setWords(true)}>Change the messages</Button>}</Head><OutTabs at={HERE} />
    <Load of={d}>{(x) => { const n = x.numbers; return <div className="stack">
      {!x.connected && <Alert tone="warn" acts={can('connections', 4) && <Button size="small" kind="main" icon={Plug} onClick={() => go('/admin/connections')}>Connect an email account</Button>}>No email account is connected. Until then every message opens in your own email app, ready to send.</Alert>}
      <Figures items={[{ label: 'Sent', value: num(n.sent), note: `${num(n.emails)} by email, ${num(n.texts)} by text` }, { label: 'After a booked meeting', value: num(n.booked) }, { label: 'After a missed call', value: num(n.missed), note: n.auto ? `${num(n.auto)} went by themselves` : undefined }, { label: 'Wrote back', value: num(n.replied), note: n.people ? `of ${many(n.people, 'business', 'businesses')} we emailed` : undefined, to: HERE + '/replies' }, { label: 'Did not go', value: num(n.failed), note: `${num(n.skipped)} not sent on purpose`, to: `${HERE}?show=failed` }]} />
      <div className="cols"><ChartCard className="s8" title="Messages a day" head={['Day', 'Meeting details', 'Missed call', 'VA shortlist']} rows={n.days.map((x: any) => [day(x.day), x.booked, x.missed, x.shortlist])}><Stacked keys={n.days.map((x: any) => day(x.day))} series={[['booked', 'Meeting details'], ['missed', 'Missed call'], ['shortlist', 'VA shortlist']].map(([k, name]) => ({ name: name!, values: n.days.map((x: any) => x[k!]) }))} /></ChartCard>
        <Card className="s4" title="Missed-call emails" text={x.auto ? 'They go by themselves, 5 minutes after the call.' : 'You are asked after each missed call.'}>{x.edit ? <div className="stack"><Switch label="Send them by themselves" value={x.auto} onChange={(v) => void act(async () => { await api('PATCH', '/api/outbox/rules', { missed_auto: v }); fresh() }, v ? 'They go by themselves from now on' : 'You are asked each time from now on')} /><p className="soft">Each business gets one at most, and never after they said no or asked us to stop.</p></div> : <p className="soft">An admin can change this.</p>}{n.byPerson.length > 1 && <div className="mt"><h3>By person</h3><Bars rows={n.byPerson} /></div>}</Card></div>
      <Card flush title={q.show === 'ready' ? 'Ready to send' : q.show === 'failed' ? 'Did not go' : 'Every message'} acts={<Pick small label="Which messages" value={q.show ?? ''} any="Everything that went" options={[['ready', 'Ready to send'], ['booked', 'Meeting details'], ['missed', 'Missed calls'], ['shortlist', 'VA shortlists'], ['failed', 'Did not go']]} onChange={(v) => put({ show: v || null, page: null })} />}>
        {x.rows.length ? <Wide><table className="tap"><thead><tr><th>Business</th><th>About</th><th>How</th><th>To</th><th>Who</th><th>When</th><th>Status</th></tr></thead><tbody>{x.rows.map((r: any) => <tr key={r.id} tabIndex={0} onClick={() => see(r)} onKeyDown={(e) => { if (e.key === 'Enter') see(r) }}><td className="lead"><b>{r.title}</b></td><td>{KIND[r.kind] ?? r.kind}</td><td>{r.channel === 'text' ? 'Text' : 'Email'}</td><td>{r.to_addr}</td><td>{r.auto ? `By itself, for ${r.person ?? 'the team'}` : r.person}</td><td>{when(r.sent_at ?? r.created_at)}</td><td><Tag tone={STATE[r.state]?.[1] as any}>{STATE[r.state]?.[0] ?? r.state}</Tag></td></tr>)}</tbody></table></Wide> : <Empty icon={Mail} title="Nothing here yet" text={q.show ? 'Try another choice above.' : 'After a booked meeting or a missed call the message is ready by itself. It shows here once it is sent.'} />}
        <Pages total={x.total} page={x.page} size={40} onPage={(p) => put({ page: p > 1 ? String(p) : null })} /></Card>
    </div> }}</Load>
    {words && <Words onClose={() => { setWords(false); fresh() }} />}
    {open && (open.done ? <Dialog title={open.title ?? open.to_name ?? 'Message'} text={`${STATE[open.state]?.[0] ?? open.state}${open.sent_at ? ` ${when(open.sent_at)}` : ''}${open.to_addr ? `, to ${open.to_addr}` : ''}`} onClose={shut} foot={<Button kind="main" onClick={shut}>Close</Button>}><div className="stack">{open.error && <Alert tone={open.state === 'failed' ? 'bad' : 'info'}>{open.error}</Alert>}{open.subject && <h3>{open.subject}</h3>}<p className="pre">{open.body || 'Nothing was sent.'}</p>{open.lead_id && <A className="link" to={`/r/leads/${open.lead_id}`}>Open the business</A>}</div></Dialog> : open.kind === 'booked' ? <BookedBox d={open} onClose={shut} /> : <MissedBox d={open} onClose={shut} />)}
  </div>
}
/** The words of every ready message, with a way back to how they were. */
function Words({ onClose }: { onClose: () => void }) {
  const d = useGet<any>('/api/outbox/rules'), [v, setV] = useState<any>(null), [tab, setTab] = useState('booked'), [busy, act] = useAct(); useEffect(() => { if (d.data && !v) setV(d.data.rules) }, [d.data]); const put = (o: any) => setV((x: any) => ({ ...x, ...o })), usual = d.data?.usual
  const back = (keys: string[]) => put(Object.fromEntries(keys.map((k) => [k, usual[k]])))
  return <Dialog wide title="The messages" text="Words in curly brackets are filled in by the app." onClose={onClose} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="main" busy={busy} disabled={!v} onClick={() => void act(async () => { await api('PATCH', '/api/outbox/rules', { ...v, missed_days: Number(v.missed_days), missed_limit: Number(v.missed_limit) }); onClose() }, 'Messages saved')}>Save</Button></>}><Load of={d}>{() => v && <div className="stack">
    <div className="chips" role="group" aria-label="Which message">{[['booked', 'After a booked meeting'], ['missed', 'After a missed call']].map(([k, t]) => <button key={k} type="button" className="chip" aria-pressed={tab === k} onClick={() => setTab(k!)}>{t}</button>)}</div>
    {tab === 'booked' ? <><Text label="Subject" value={v.booked_subject} onChange={(booked_subject) => put({ booked_subject })} /><Field label="Email" help="{first} {me} {company} {date} {time} {where} {topics} {extra}">{(id) => <textarea id={id} className="in" rows={14} value={v.booked_text} onChange={(e) => put({ booked_text: e.target.value })} />}</Field><Text long label="What is usually talked about" value={v.topics} onChange={(topics) => put({ topics })} help="It goes where {topics} is. Whoever sends it can change it each time." /><Text long label="Text message" value={v.booked_sms} onChange={(booked_sms) => put({ booked_sms })} help="{link} is the link to join, when there is one." /><button type="button" className="link" style={{ justifySelf: 'start' }} onClick={() => back(['booked_subject', 'booked_text', 'topics', 'booked_sms'])}>Put back the usual words</button></>
      : <><Switch label="Offer an email when nobody picks up" value={v.missed_on} onChange={(missed_on) => put({ missed_on })} /><Text label="Subject" value={v.missed_subject} onChange={(missed_subject) => put({ missed_subject })} /><Field label="Email" help="{called} says when we called, such as: We called on Tuesday at 10:15 AM, and nobody was able to pick up. The way to stop our emails is added under it.">{(id) => <textarea id={id} className="in" rows={14} value={v.missed_text} onChange={(e) => put({ missed_text: e.target.value })} />}</Field><div className="grid2"><Text label="Days before the same business can get another" type="number" value={String(v.missed_days)} onChange={(missed_days) => put({ missed_days })} />{!d.data.connected && <Text wide label="Business mailing address" value={v.address} onChange={(address) => put({ address })} help="U.S. law asks for it at the bottom of these emails." />}<Text label="Most that go by themselves in a day" type="number" value={String(v.missed_limit)} onChange={(missed_limit) => put({ missed_limit })} /></div><button type="button" className="link" style={{ justifySelf: 'start' }} onClick={() => back(['missed_subject', 'missed_text'])}>Put back the usual words</button></>}
  </div>}</Load></Dialog>
}

// ---------- the account messages come from ----------
const HOSTS: [string, string, number][] = [['Namecheap Private Email', 'mail.privateemail.com', 465], ['Gmail or Google Workspace', 'smtp.gmail.com', 465], ['Microsoft 365', 'smtp.office365.com', 587]]
export function EmailAccount() {
  const d = useGet<any>('/api/mail-account'), x = d.data, edit = can('connections', 4), [open, setOpen] = useState(false), [ask, setAsk] = useState(false), [busy, act] = useAct(), [v, setV] = useState({ host: HOSTS[0]![1], port: 465, user: '', password: '', from: '', name: 'Omira Staffing', address: '' }), put = (o: any) => setV((y) => ({ ...y, ...o }))
  useEffect(() => { if (x?.connected) put({ host: x.host, port: x.port, user: x.user, from: x.from, name: x.name, address: x.address }); else if (x?.name) put({ name: x.name }) }, [x?.connected, x?.host, x?.user])
  if (!x) return null; const preset = HOSTS.find((h) => h[1] === v.host)
  const form = <div className="stack">
    <Field label="Where is this mailbox?">{(id) => <Pick id={id} value={preset?.[1] ?? 'other'} options={[...HOSTS.map((h) => [h[1], h[0]] as [string, string]), ['other', 'Somewhere else']]} onChange={(h) => { const p = HOSTS.find((y) => y[1] === h); put(p ? { host: p[1], port: p[2] } : { host: '' }) }} />}</Field>
    {!preset && <div className="grid2"><Text label="Outgoing mail server" value={v.host} onChange={(host) => put({ host })} /><Text label="Port" type="number" value={String(v.port)} onChange={(p) => put({ port: Number(p) })} /></div>}
    <Text label="Email address" type="email" autoComplete="off" value={v.from} onChange={(from) => put({ from, user: from })} help="Use the same mailbox Mailstream uses, so replies show up here too." />
    <Text label="Password of that mailbox" type="password" autoComplete="new-password" placeholder={x.connected ? 'Saved. Type a new one to change it' : ''} value={v.password} onChange={(password) => put({ password })} help={v.host === 'smtp.gmail.com' ? 'Gmail needs an app password, not your usual one. Make it at myaccount.google.com/apppasswords.' : undefined} />
    <Text label="Name people see" value={v.name} onChange={(name) => put({ name })} /><Text label="Business mailing address" value={v.address} onChange={(address) => put({ address })} help="U.S. law asks for it at the bottom of missed-call emails." />
    <div className="row wrap"><Button kind="main" icon={Plug} busy={busy} disabled={!v.from || !v.host || v.address.trim().length < 8 || (!v.password && !x.connected)} onClick={() => void act(async () => { d.put(await api('PUT', '/api/mail-account', { host: v.host, port: v.port, user: v.user || v.from, password: v.password || undefined, from: v.from, name: v.name, address: v.address })); put({ password: '' }); setOpen(false); stale('/api/outbox') }, 'The email account is connected')}>{x.connected ? 'Save' : 'Connect'}</Button>{x.connected && <Button onClick={() => setOpen(false)}>Cancel</Button>}</div></div>
  return <Card title="Email account" text={x.connected && !open ? undefined : 'Emails after a booked meeting, a missed call or a VA shortlist go out from this mailbox.'} acts={<Tag tone={x.connected ? 'good' : 'idle'}>{x.connected ? 'Connected' : 'Not connected'}</Tag>}>
    {x.connected && !open ? <div className="stack"><p className="soft">Messages come from {x.from}. {x.texts ? 'Texts go out through RingCentral.' : 'RingCentral does not allow texts from the app yet, so texts open in your own phone.'}</p>{edit && <div className="row wrap"><Button size="small" icon={Send} busy={busy} onClick={() => void act(async () => { const r = await api('POST', '/api/mail-account/test'); toast(`Test sent to ${r.to}`) })}>Send me a test</Button><Button size="small" onClick={() => setOpen(true)}>Change</Button><Button size="small" onClick={() => setAsk(true)}>Disconnect</Button></div>}</div> : edit ? form : <p className="soft">An admin can connect it.</p>}
    {ask && <Confirm title="Disconnect the email account?" text="Messages open in each person's own email app again. What was sent stays here." yes="Disconnect" onClose={() => setAsk(false)} onYes={async () => { await api('DELETE', '/api/mail-account'); void d.reload(); stale('/api/outbox') }} />}</Card>
}
