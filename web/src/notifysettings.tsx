// Every notification setting in one place. The same block is in the bell, on the Notifications page and in Profile.
import { useState } from 'react'
import { Smartphone, Volume2 } from 'lucide-react'
import { personal, tones, type Personal } from '../../shared/personal.ts'
import { ago, api, can, isAdmin, isOmira, refresh, useAct, useGet, useUser } from './lib.ts'
import { mine } from './personal.tsx'
import { playTone } from './personal-events.ts'
import { testThisDevice, turnOnPush, useThisDevice, type PushTest } from './push.ts'
import { A, Alert, Button, Field, Pick, Switch } from './ui.tsx'

const KINDS: [string, string, string, (() => boolean)?][] = [
  ['shortlist', 'Client shortlists', 'A client opens a shortlist, chooses somebody or books an interview', () => can('shortlists', 2)],
  ['sales', 'Sales and leads', 'Meetings, replies, transfers and lead news'],
  ['calendar', 'Company calendar', 'New events, changes and reminders'],
  ['task', 'Tasks', 'Work given to you and work that is due'],
  ['people', 'People and applications', 'Applications, team news and time clock'],
  ['ops', 'Clients and operations', 'Client starts, handbooks and complaints'],
  ['money', 'Payments and commissions', 'Payments and commissions that are logged, and clients who are late'],
  ['chat', 'Chat messages', 'Messages from the team'],
  ['system', 'App and account', 'Sign-ins, access and app health'],
]
const Row = ({ title, text, value, onChange, disabled }: { title: string; text?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) => <Switch disabled={disabled} label={<span className="ns-label"><b>{title}</b>{text && <small>{text}</small>}</span>} value={value} onChange={onChange} />

/** What a test found, and what to do about it. */
const TEST: Record<PushTest, [string, string]> = {
  arrived: ['The test reached this device', 'If you did not see a pop-up, the phone is hiding it. Open the phone settings, then Apps, and allow notifications for both OMIRA DATA and Chrome, with floating and lock screen turned on. Check that Do Not Disturb is off.'],
  hidden: ['The test arrived, but this device would not show it', 'Notifications are blocked in the phone settings. Open Apps, then OMIRA DATA or Chrome, and allow notifications.'],
  lost: ['The test was sent, but it did not arrive in 15 seconds', 'Turn “This device” off and on again, then send another test. If it still does not arrive, turn off battery saving for Chrome and OMIRA DATA, and try another internet connection.'],
  refused: ['The notification service did not accept the test', 'Turn “This device” off and on again, then send another test.'],
  off: ['This device is not signed up yet', 'Turn on “This device”, then send another test.'],
  blocked: ['Notifications are not allowed on this device', 'Turn on “This device” and choose Allow. If nothing asks you, allow notifications for this site in the browser settings.'],
}
export function NotifySettings({ leave }: { /** Closes the panel before going to another page. */ leave?: () => void }) {
  const d = useGet<any>('/api/notifications'), u = useUser(), [busy, act] = useAct(), here = useThisDevice(d.data), P = u.prefs?.push ?? {}, kinds = KINDS.filter(([, , , may]) => !may || may()), all = kinds.every(([k]) => P[k] !== false), L: any[] = d.data?.devices ?? [], me = L.find((x) => x.tail === here)
  const ok = 'serviceWorker' in navigator && 'PushManager' in window && isSecureContext, iphone = /iPhone|iPad/.test(navigator.userAgent) && !(matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone)
  const save = (push: any) => act(async () => { await api('PATCH', '/api/me', { prefs: { push: { ...P, ...push } } }); await refresh() })
  const device = (id: string, on: boolean) => act(async () => { await api('PATCH', `/api/push/${id}`, { on }); await d.reload() }, on ? 'Turned on' : 'Turned off')
  const thisOne = (on: boolean) => (on ? act(async () => { setFound(null); await turnOnPush(); await d.reload() }, 'Notifications are on for this device') : void (me && device(me.id, false)))
  const [found, setFound] = useState<{ how: PushTest; why?: string } | null>(null), test = () => act(async () => { setFound(null); setFound(await testThisDevice()); await d.reload() })
  const sound = (k: 'messages' | 'appointments' | 'tasks', label: string) => { const p = mine(), v = p[k]; return <div className="ns-sound" key={k}><Field label={label}>{(id) => <Pick id={id} label={label} value={v} options={tones} onChange={(x: string) => { playTone(x); void act(async () => { await api('PATCH', '/api/me', { prefs: { personal: personal({ ...p, [k]: x } as Personal, p.executive) } }); await refresh() }) }} />}</Field><Button size="small" icon={Volume2} disabled={v === 'Silent'} aria-label={`Listen: ${label}`} onClick={() => playTone(v)}>Listen</Button></div> }
  return <div className="ns">
    <section><h3>Where you get them</h3>
      {iphone ? <Alert><b>On iPhone, add the app to your Home Screen first.</b><p>Open this site in Safari, press Share, choose Add to Home Screen, then open OMIRA DATA from the new icon.</p></Alert> : !ok ? <Alert tone="warn">This browser cannot show pop-ups.</Alert> : <Row title="This device" text={me && !me.off ? 'Pop-ups are on, even when the app is closed' : 'Turn on to get pop-ups here'} value={!!me && !me.off} disabled={busy} onChange={thisOne} />}
      {L.filter((x) => x !== me).map((x) => <Row key={x.id} title={x.device} text={x.last_ok ? `Last pop-up ${ago(x.last_ok)}` : `Added ${ago(x.created_at)}`} value={!x.off} disabled={busy} onChange={(on) => void device(x.id, on)} />)}
      {L.some((x) => !x.off) && <div><Button size="small" icon={Smartphone} busy={busy} onClick={() => void test()}>Send me a test</Button></div>}
      {found && <Alert tone={found.how === 'arrived' ? 'info' : 'warn'}><b>{TEST[found.how][0]}</b><p>{TEST[found.how][1]}</p>{found.why && <p>{found.why}</p>}</Alert>}
    </section>
    <section><div className="row"><h3 className="grow">What you get on your phone</h3><button type="button" className="link" disabled={busy} onClick={() => void save(Object.fromEntries(kinds.map(([k]) => [k, !all])))}>{all ? 'Turn all off' : 'Turn all on'}</button></div>
      {kinds.map(([k, t, text]) => <Row key={k} title={t} text={text} value={P[k] !== false} disabled={busy} onChange={(v) => void save({ [k]: v })} />)}
      <p className="faint">Anything you turn off still shows in this list inside the app. Callbacks, meetings and calls that somebody asked for always reach your phone, so none is missed.</p>
      {isAdmin() && isOmira() && <A className="link" to="/company-calendar?reminders=1" onClick={leave}>How early calendar reminders go out</A>}
    </section>
    {isOmira() && <section><h3>Sounds while the app is open</h3>{sound('messages', 'New message')}{sound('appointments', 'Meeting or appointment')}{sound('tasks', 'Task finished')}</section>}
  </div>
}
