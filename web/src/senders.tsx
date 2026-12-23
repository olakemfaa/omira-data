// Connecting an email: one box that asks for the address and a password, and finds the mail server by itself.
// Everybody who calls or books meetings can connect their own. An admin can also connect one for everybody who has none.
import { useEffect, useState } from 'react'
import { Check as Tick, ExternalLink, Mail, Plug, Send, UserRound, UsersRound } from 'lucide-react'
import { api, can, get, many, num, stale, toast, useAct, useGet, when } from './lib.ts'
import { Alert, Button, Card, Confirm, Dialog, Load, Tag, Text, Wide } from './ui.tsx'
import { Bars } from './charts.tsx'

const MINE = '/api/my-email', fresh = () => stale(MINE, '/api/mail-account', '/api/outbox', '/api/shortlists')
/** Opens the box from anywhere in the app. */
export const connectEmail = (team = false) => dispatchEvent(new CustomEvent('connect-email', { detail: team }))
export const useMyEmail = (on = true) => useGet<any>(on ? MINE : null).data
export function ConnectHost() { const [open, setOpen] = useState<null | boolean>(null); useEffect(() => { const f = (e: Event) => setOpen(!!(e as CustomEvent).detail); addEventListener('connect-email', f); return () => removeEventListener('connect-email', f) }, []); return open === null ? null : <ConnectEmail team={open} onClose={() => setOpen(null)} /> }

type Way = { key: string; name: string; host: string; port: number; blocked?: string }
const Go = ({ to, children }: { to: string; children: string }) => <a className="link" href={to} target="_blank" rel="noopener noreferrer">{children}<ExternalLink size={14} aria-label="Opens in a new tab" /></a>
function Steps({ way }: { way: Way }) {
  if (way.key === 'gmail') return <div className="mail-steps"><p><b>{way.name} needs an app password, not your usual one.</b> It takes a minute:</p><ol><li><Go to="https://myaccount.google.com/signinoptions/twosv">Turn on 2-Step Verification</Go> if it is off.</li><li><Go to="https://myaccount.google.com/apppasswords">Make an app password</Go> and name it OMIRA DATA.</li><li>Copy the 16 letters Google shows you and paste them below.</li></ol></div>
  if (way.key === 'yahoo') return <div className="mail-steps"><p><b>Yahoo needs an app password, not your usual one.</b> <Go to="https://login.yahoo.com/account/security">Open Yahoo account security</Go>, choose App password, and paste it below.</p></div>
  if (way.key === 'icloud') return <div className="mail-steps"><p><b>iCloud needs an app-specific password.</b> <Go to="https://account.apple.com/account/manage">Open your Apple account</Go>, choose App-Specific Passwords, and paste it below.</p></div>
  if (way.key === 'microsoft') return <div className="mail-steps"><p><b>Your Microsoft 365 admin has to allow this first.</b> In the Microsoft 365 admin center they turn on Authenticated SMTP for your mailbox. Microsoft is phasing this out, so another mailbox is the safer choice.</p></div>
  return null
}
export function ConnectEmail({ team, onClose }: { team?: boolean; onClose: () => void }) {
  const x = useGet<any>(MINE).data, me: any = get().session?.user, [all, setAll] = useState<boolean | null>(null), [email, setEmail] = useState<string | null>(null), [password, setPassword] = useState(''), [name, setName] = useState<string | null>(null), [address, setAddress] = useState(''), [way, setWay] = useState<Way | null>(null), [hand, setHand] = useState<{ host: string; port: string } | null>(null), [looking, setLooking] = useState(false), [ok, setOk] = useState<string | null>(null), [busy, act] = useAct(), [test, tryIt] = useAct()
  const every = !!x?.admin && (all ?? (team || (!x.team && !x.mine))), was = every ? x?.team : x?.mine, at = (email ?? (was?.from || (every ? '' : me?.email) || '')).trim(), whole = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(at), same = !!was && at.toLowerCase() === was.from, called = name ?? was?.name ?? (every ? x?.company : x?.usual) ?? ''
  useEffect(() => { setWay(null); setHand(null); if (!whole || !x) return; let live = true; setLooking(true); const t = setTimeout(() => { void api('POST', MINE + '/find', { email: at }).then((w) => { if (!live) return; setWay(w); if (w?.key === 'other') setHand({ host: w.host, port: String(w.port) }) }).catch(() => { if (live) setHand({ host: '', port: '465' }) }).finally(() => { if (live) setLooking(false) }) }, 450); return () => { live = false; clearTimeout(t); setLooking(false) } }, [at, whole, !!x])
  if (!x) return null
  const save = () => act(async () => { await api('PUT', every ? '/api/mail-account' : MINE, { email: at, password: password || undefined, name: called.trim(), ...(hand ? { host: hand.host.trim(), port: Number(hand.port) } : {}), ...(every ? { address: address.trim() } : {}) }); setPassword(''); setOk(at); fresh() })
  if (ok) return <Dialog title="Your email is connected" onClose={onClose} foot={<><Button icon={Send} busy={test} onClick={() => void tryIt(async () => { const r = await api('POST', `${every ? '/api/mail-account' : MINE}/test`); toast(`Test sent to ${r.to}`) })}>Send me a test</Button><Button kind="main" onClick={onClose}>Done</Button></>}><div className="mail-done"><span className="mail-ok" aria-hidden><Tick size={26} /></span><p><b>{ok}</b></p><p className="soft">{every ? 'Emails from everybody who has not connected their own go out from this address.' : 'Your emails after calls and meetings go out from this address. Answers come to that inbox.'}</p></div></Dialog>
  return <Dialog title={was ? 'Change the email' : 'Connect an email'} text="Then emails after calls and meetings go out from here with one press." onClose={onClose} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="main" icon={Plug} busy={busy} disabled={!whole || looking || !!way?.blocked || (!way && !hand) || (!password && !same) || called.trim().length < 2 || (!!hand && !hand.host.trim()) || (every && address.trim().length < 8)} onClick={() => void save()}>Connect</Button></>}>
    <form className="stack mail-box" onSubmit={(e) => { e.preventDefault(); void save() }}>
      {x.admin && <div className="out-how" role="group" aria-label="Who sends from it"><button type="button" className="step-pick" aria-pressed={!every} onClick={() => { setAll(false); setEmail(null); setName(null) }}><span className="row"><UserRound size={18} /><b>Just me</b></span><small>Only my own emails</small></button><button type="button" className="step-pick" aria-pressed={every} onClick={() => { setAll(true); setEmail(null); setName(null) }}><span className="row"><UsersRound size={18} /><b>The whole team</b></span><small>Everybody who has not connected their own</small></button></div>}
      <Text label="Email address" type="email" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false} value={at} onChange={setEmail} placeholder="you@company.com" help={looking ? 'Finding the mail server' : way?.name && !way.blocked ? `${way.name}. The app fills in the rest.` : undefined} />
      {way?.blocked && <Alert tone="bad">{way.blocked}</Alert>}
      {way && !way.blocked && <Steps way={way} />}
      {(way || hand) && !way?.blocked && <>
        <Text label={['gmail', 'yahoo', 'icloud'].includes(way?.key ?? '') ? 'App password' : 'Password of this mailbox'} type="password" autoComplete="new-password" value={password} onChange={setPassword} placeholder={same ? 'Saved. Type a new one to change it' : ''} />
        {hand && <div className="grid2"><Text label="Outgoing mail server (SMTP)" autoCapitalize="none" spellCheck={false} value={hand.host} onChange={(host) => setHand({ ...hand, host })} help="Whoever set up this email knows it." /><Text label="Port" type="number" value={hand.port} onChange={(port) => setHand({ ...hand, port })} help="Usually 465 or 587." /></div>}
        <Text label="Name people see" value={called} onChange={setName} />
        {every && <Text label="Business mailing address" value={address} onChange={setAddress} help="U.S. law asks for it at the bottom of missed-call emails." />}
        {!hand && way && <button type="button" className="link" style={{ justifySelf: 'start' }} onClick={() => setHand({ host: way.host, port: String(way.port) })}>Use a different mail server</button>}
        <p className="faint">The password is kept locked on our server. Nobody can read it, not even an admin.</p></>}
      <button type="submit" hidden />
    </form></Dialog>
}

/** The state of somebody's own email, on their profile. */
export function MyEmailCard() {
  const x = useMyEmail(), [ask, setAsk] = useState(false), [busy, act] = useAct(); if (!x?.may) return null; const m = x.mine
  return <Card title="Your email" text={m ? undefined : 'Connect it once. Emails after your calls and meetings then go out from your own address.'} acts={<Tag tone={m?.error ? 'bad' : m ? 'good' : 'idle'}>{m?.error ? 'Needs its password' : m ? 'Connected' : 'Not connected'}</Tag>}>
    {m ? <div className="stack"><p><b className="wrap-any">{m.from}</b><br /><span className="soft">People see: {m.name}</span></p>{m.error && <Alert tone="bad">The mail server did not accept the password any more. Connect it again.</Alert>}<div className="row wrap">{!m.error && <Button size="small" icon={Send} busy={busy} onClick={() => void act(async () => { const r = await api('POST', MINE + '/test'); toast(`Test sent to ${r.to}`) })}>Send me a test</Button>}<Button size="small" kind={m.error ? 'main' : undefined} onClick={() => connectEmail()}>{m.error ? 'Connect it again' : 'Change'}</Button><Button size="small" onClick={() => setAsk(true)}>Disconnect</Button></div></div>
      : <div className="stack">{x.team && <p className="soft">Until then they go out from {x.team.from}.</p>}<div><Button kind="main" icon={Mail} onClick={() => connectEmail()}>Connect my email</Button></div></div>}
    {ask && <Confirm title="Disconnect your email?" text={x.team ? `Your emails go out from ${x.team.from} again. What was sent stays here.` : 'Messages open in your own email app again. What was sent stays here.'} yes="Disconnect" onClose={() => setAsk(false)} onYes={async () => { await api('DELETE', MINE); fresh() }} />}</Card>
}
/** What stands in the way of sending, at the top of the messages page. */
export function EmailNote({ onAddress }: { onAddress?: () => void }) {
  const x = useMyEmail(); if (!x?.may) return null
  if (x.mine?.error) return <Alert tone="bad" acts={<Button size="small" kind="main" icon={Plug} onClick={() => connectEmail()}>Connect it again</Button>}>{x.mine.from} did not accept its password any more, so your emails cannot go out.</Alert>
  if (!x.ready) return <Alert tone="warn" acts={<Button size="small" kind="main" icon={Plug} onClick={() => connectEmail()}>Connect my email</Button>}>No email is connected yet. Until then every message opens in your own email app, ready to send.</Alert>
  return <>{!x.address && onAddress && <Alert tone="warn" acts={<Button size="small" kind="main" onClick={onAddress}>Add the address</Button>}>Your business mailing address is missing. U.S. law asks for it on missed-call emails, so those open in your own email app until you add it.</Alert>}
    <p className="mail-from"><Mail size={16} aria-hidden /><span>Your messages come from <b className="wrap-any">{x.from}</b>{x.mine ? '' : ', the address for the whole team'}.</span><button type="button" className="link" onClick={() => connectEmail()}>{x.mine ? 'Change' : 'Use my own email'}</button></p></>
}
/** Inside the box of a message that would open in their own app. */
export const NoEmail = ({ x, missed }: { x: any; missed?: boolean }) => missed && x?.ready && !x.address ? <Alert>Our business mailing address is missing, so this opens in your own email app. A manager can add it on Emails and texts.</Alert> : <Alert acts={x?.may !== false && <Button size="small" kind="main" icon={Plug} onClick={() => connectEmail()}>Connect my email</Button>}>Connect your email once and this goes out with one press. Until then it opens in your own email app.</Alert>

/** Who sends from which address, for whoever leads the calling. */
export function Senders({ byFrom }: { byFrom: { k: string; n: number }[] }) {
  const d = useGet<any>('/api/mail-accounts'), [ask, setAsk] = useState<any>(null), admin = can('connections', 4)
  return <Card flush title="Who sends from which email" text="Last 30 days. Each person connects their own under their profile."><Load of={d}>{(x) => <>{x.rows.length ? <Wide><table><thead><tr><th>Person</th><th>Sends from</th><th className="num">Emails sent</th><th>Last one</th>{admin && <th><span className="sr">Disconnect</span></th>}</tr></thead><tbody>{x.rows.map((r: any) => <tr key={r.id}><td className="lead"><b>{r.name}</b></td><td>{r.from ? <span className="row wrap"><span className="wrap-any">{r.from}</span>{r.error ? <Tag tone="bad">Needs its password</Tag> : <Tag tone="good">Own email</Tag>}</span> : <span className="soft">{x.team ? `${x.team}, for the team` : 'Not connected'}</span>}</td><td className="num">{num(r.sent)}</td><td>{r.last ? when(r.last) : <span className="soft">None yet</span>}</td>{admin && <td>{r.from && <Button size="small" onClick={() => setAsk(r)}>Disconnect</Button>}</td>}</tr>)}</tbody></table></Wide> : <p className="soft" style={{ padding: '0 24px 20px' }}>Nobody makes calls yet.</p>}{byFrom.length > 1 && <div style={{ padding: '12px 24px 20px' }}><h3>Emails by address</h3><Bars rows={byFrom} /></div>}</>}</Load>
    {ask && <Confirm title={`Disconnect ${ask.name}'s email?`} text={`${ask.from} is taken out of the app. ${ask.sent ? `The ${many(ask.sent, 'email')} they sent stay here.` : ''}`} yes="Disconnect" onClose={() => setAsk(null)} onYes={async () => { await api('DELETE', `/api/mail-accounts/${ask.id}`); stale('/api/mail-accounts'); fresh() }} />}</Card>
}

/** On Connections: the address for everybody who has not connected their own. */
export function EmailAccount() {
  const d = useGet<any>('/api/mail-account'), x = d.data, edit = can('connections', 4), [ask, setAsk] = useState(false), [busy, act] = useAct(); if (!x) return null
  return <Card title="Email account" text={x.connected ? undefined : 'Emails after a booked meeting, a missed call or a VA shortlist go out from here. Setters can also connect their own on their profile.'} acts={<Tag tone={x.connected ? 'good' : 'idle'}>{x.connected ? 'Connected' : 'Not connected'}</Tag>}>
    {x.connected ? <div className="stack"><p className="soft">Messages come from {x.from}, unless somebody connected their own. {x.texts ? 'Texts go out through RingCentral.' : 'RingCentral does not allow texts from the app yet, so texts open in your own phone.'}</p>{edit && <div className="row wrap"><Button size="small" icon={Send} busy={busy} onClick={() => void act(async () => { const r = await api('POST', '/api/mail-account/test'); toast(`Test sent to ${r.to}`) })}>Send me a test</Button><Button size="small" onClick={() => connectEmail(true)}>Change</Button><Button size="small" onClick={() => setAsk(true)}>Disconnect</Button></div>}</div> : edit ? <div><Button kind="main" icon={Mail} onClick={() => connectEmail(true)}>Connect an email</Button></div> : <p className="soft">An admin can connect it.</p>}
    {ask && <Confirm title="Disconnect the email account?" text="Whoever has not connected their own email sends from their own email app again. What was sent stays here." yes="Disconnect" onClose={() => setAsk(false)} onYes={async () => { await api('DELETE', '/api/mail-account'); fresh() }} />}</Card>
}
