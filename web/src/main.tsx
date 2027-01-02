// Starts the app and picks the page for each address.
import { Component, lazy, Suspense, useEffect, useRef, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './app.css'
import { byKey } from '../../shared/schema.ts'
import { api, can, canPart, deviceInfo, go, isAdmin, isOwner, ngPage, paint, teamLook, refresh, report, useApp, usePath } from './lib.ts'
import { Button, Empty, Pulse, Toasts } from './ui.tsx'
import { Finish, Link, Request, SetUp, SignIn } from './gate.tsx'
import { PrivacyButton } from './privacy.tsx'
import { get, isIcl } from './lib.ts'
import { syncPush } from './push.ts'
import { IclHome } from './workspace.tsx'
import { isNaijomi, switchProfile } from './lib.ts'
import { Clients, Proposals } from './book.tsx'
import { WayOut } from './wayout.tsx'
import { UpdateReport, Updates } from './updates.tsx'
import { Shell } from './shell.tsx'
import { WhatsNew } from './whatsnew.tsx'
import { InterviewsHead } from './interviews.tsx'
import { TheirFilm } from './theirfilm.tsx'
import { Records } from './records.tsx'
import { Tasks } from './tasks.tsx'
import Dashboard from './dashboard.tsx'
import { Commissions, MeetingResult } from './setters.tsx'
import { FollowHead } from './nextstep.tsx'
import { LeadAlso } from './clientteam.tsx'
import { SetterReports } from './setterstats.tsx'
import { watchInstall } from './install.ts'
import { Peek } from './peek.tsx'

// Larger pages are fetched when they are first opened.
const from = <T extends Record<string, any>>(load: () => Promise<T>, name: keyof T) => lazy(async () => ({ default: (await load())[name] as React.ComponentType<any> }))
const Desk = from(()=>import('./desk.tsx'),'Desk'), Quote = from(()=>import('./letters.tsx'),'Quote')
const L = { hub: () => import('./hub.tsx'), ops: () => import('./ops.tsx'), sales: () => import('./sales.tsx'), data: () => import('./data.tsx'), finder: () => import('./finder.tsx'), money: () => import('./money.tsx'), forms: () => import('./forms.tsx'), stats: () => import('./stats.tsx'), team: () => import('./team.tsx'), approved: () => import('./approved.tsx'), tools: () => import('./tools.tsx'), map: () => import('./map.tsx'), brain: () => import('./brain.tsx'), admin: () => import('./admin.tsx'), winning: () => import('./winning.tsx'), guide: () => import('./guide.tsx'), reports: () => import('./clientreports.tsx'), shortlist: () => import('./shortlist.tsx'), hiring: () => import('./hiring.tsx'), replies: () => import('./replies.tsx'), handbook: () => import('./handbook.tsx'), documents: () => import('./documents.tsx'), naijomi: () => import('./naijomi.tsx'), picked: () => import('./publicshortlist.tsx') }
import { canJoin } from './lib.ts'
import { Messages } from './outbox.tsx'
const Joining = from(() => import('./accounts.tsx'), 'Joining')
const StaffPermissions = from(() => import('./permissions.tsx'), 'StaffPermissions')
const DayPage = lazy(() => import('./dayreport.tsx').then((m) => ({ default: m.DayPage }))), Research = lazy(() => import('./research.tsx').then((m) => ({ default: m.Research }))), WhoRated = lazy(() => import('./ratings.tsx').then((m) => ({ default: m.WhoRated }))), DaysPage = lazy(() => import('./dayreport.tsx').then((m) => ({ default: m.DaysPage }))), SkillsPage = lazy(() => import('./askskills.tsx').then((m) => ({ default: m.SkillsPage }))), TeamClock = lazy(() => import('./teamclock.tsx')), Archive = lazy(() => import('./archive.tsx')), Projections = lazy(() => import('./projections.tsx').then((m) => ({ default: m.Projections }))), PublicForm = lazy(() => import('./publicform.tsx')), Dialer = lazy(() => import('./dialer.tsx')), ManualDial = lazy(() => import('./manualdial.tsx')), Hub = from(L.hub, 'Hub'), DailyLog = from(L.hub, 'DailyLog'), WorkLog = from(L.ops, 'WorkLog'), Schedule = from(L.ops, 'Schedule'), Setting = from(L.sales, 'Setting'), Calls = from(L.sales, 'Calls'), CallPage = from(L.sales, 'CallPage'), Calendar = from(L.sales, 'Calendar'), Pipeline = from(L.sales, 'Pipeline'), Scripts = from(() => import('./scripts.tsx'), 'Scripts'), Finder = from(L.finder, 'Finder'), Found = from(L.finder, 'Found'), Sheets = from(L.data, 'Sheets'), Sheet = from(L.data, 'Sheet'), ClientPayments = from(L.money, 'ClientPayments'), PaymentTracker = from(L.money, 'PaymentTracker'), Business = from(L.money, 'Business')
const Forms = from(L.forms, 'Forms'), FormBuilder = from(L.forms, 'FormBuilder'), Responses = from(L.forms, 'Responses'), FormStats = from(L.forms, 'FormStats'), Stats = from(L.stats, 'Stats'), Section = from(L.stats, 'Section'), Applications = from(L.team, 'Applications'), Staff = from(L.team, 'Staff'), ApprovedVas = from(L.approved, 'ApprovedVas'), Campaigns = from(L.team, 'Campaigns'), Reports = from(L.team, 'Reports'), Chat = from(L.tools, 'Chat'), OmiraMap = from(L.map, 'OmiraMap'), Notifications = from(L.tools, 'Notifications'), Me = from(L.tools, 'Me')
const Conversation = from(L.brain, 'Conversation'), BrainPage = from(L.brain, 'BrainPage'), Memory = from(L.brain, 'Memory'), Library = from(L.brain, 'Library'), Watch = from(L.admin, 'Watch'), Visitors = from(L.admin, 'Visitors'), Workshop = from(L.admin, 'Workshop'), Connections = from(L.admin, 'Connections'), Settings = from(L.admin, 'Settings'), Winning = from(L.winning, 'Winning'), Guide = from(L.guide, 'Guide'), ClientReports = from(L.reports, 'ClientReports'), Shortlists = from(L.shortlist, 'Shortlists'), Hiring = from(L.hiring, 'Hiring'), Replies = from(L.replies, 'Replies'), Handbook = from(L.handbook, 'Handbook'), Documents = from(L.documents, 'Documents'), Naijomi = from(L.naijomi, 'Naijomi'), PublicShortlist = from(L.picked, 'PublicShortlist'), StopEmails = from(L.picked, 'StopEmails')

class Safe extends Component<{ at: string; children: ReactNode }, { bad: string }> {
  state = { bad: '' }; static getDerivedStateFromError(e: Error) { return { bad: e.message || 'Error' } }
  componentDidCatch(e: Error) {
    // After an update an old page may ask for a file that no longer exists. One reload fixes that.
    if (/dynamically imported|module script|Importing a module|preload CSS/i.test(e.message) && Date.now() - Number(sessionStorage.getItem('again') ?? 0) > 20_000) { sessionStorage.setItem('again', String(Date.now())); location.reload(); return } report(e.message, e.stack)
  }
  componentDidUpdate(p: { at: string }) { if (p.at !== this.props.at && this.state.bad) this.setState({ bad: '' }) }
  render() { return this.state.bad ? <div className="page"><Empty title="This page ran into a problem" text="It has been noted in the App workshop. Try again, or open another page."><Button onClick={() => location.reload()}>Reload</Button></Empty></div> : this.props.children }
}
const None = ({ text = 'Your account cannot open this page. Ask an admin if you need it.' }: { text?: string }) => <div className="page"><Empty title={text.startsWith('Your') ? 'Not available to you' : 'Page not found'} text={text}><Button onClick={() => go('/')}>Go to the dashboard</Button></Empty></div>

/** Accounts and invites used to be its own page. Old links open the same thing on Nigerian team. */
/** Payroll used to be a page of its own. Old links and bookmarks land on the payment tracker. */
function ToTracker() { useEffect(() => go('/r/staff_payments', { replace: true }), []); return null }
/** The setter scoreboard and setter statistics used to be pages of their own. They are part of the setter hub now, and old links keep the time and person they were for. */
function ToBoard() { useEffect(() => go('/sales/hub' + location.search, { replace: true }), []); return null }
/** VA shortlists are under Team. They were under Sales and Operations before, and older messages still link there. */
function ToShortlists({ id }: { id?: string }) { useEffect(() => go('/team/shortlists' + (id ? `/${id}` : '') + location.search, { replace: true }), []); return null }
/** A page that belongs to another business opens in that business, so notifications and saved links always work. */
function OtherBusiness({ to }: { to: 'omira' | 'naijomi' }) { useEffect(() => switchProfile(to, location.pathname + location.search), []); return <Pulse full /> }
function ToTeam() { useEffect(() => { const q = new URLSearchParams(location.search), n = new URLSearchParams(); if (q.get('id')) n.set('account', q.get('id')!); for (const k of ['part', 'tab']) if (q.get(k)) n.set(k, q.get(k)!); go(`/r/staff${n.size ? `?${n}` : ''}`, { replace: true }) }, []); return null }

function Page({ path }: { path: string }) {
  const [, a = '', b = '', c = ''] = path.split('/').map(decodeURIComponent), id = c || undefined
  if (isNaijomi() && !a) return <Naijomi page="" />
  if (a === 'naijomi') return !get().session?.workspace?.naijomi ? <None /> : isNaijomi() ? <Naijomi page={b} id={id} /> : <OtherBusiness to="naijomi" />
  if (isNaijomi() && !['me', 'notifications'].includes(a)) return <OtherBusiness to="omira" />
  if (!a) return isIcl() ? <IclHome /> : <Dashboard />
  if (a === 'r') { const r = byKey[b]; if (!r) return <None text="That page does not exist." />; if (!can(r.module, 1) && !(b === 'leads' && id && can('sheets', 2)) && !(b === 'staff' && isAdmin() && can('team', 2)) && !(b === 'staff_payments' && can('payarchive', 2))) return <None />; return b === 'tasks' ? <Tasks id={id} /> : b === 'playbook' ? <Scripts id={id ?? 'notes'} /> : b === 'applicants' ? <Applications id={id} /> : b === 'approved_vas' ? <ApprovedVas id={id} /> : b === 'staff' ? <Staff id={id} /> : b === 'campaigns' ? <Campaigns id={id} /> : b === 'daily_reports' ? <Reports id={id} /> : b === 'placements' ? <Records key={b} resource={b} id={id} title="Virtual assistants" text="Which assistant works for which client, and when." extra={(row) => <TheirFilm kind="placements" id={row.id} />} /> : b === 'interviews' ? <Records key={b} resource={b} id={id} title="Interviews" text="Every interview: the recording, the transcript, the AI summary and the scorecard." head={<InterviewsHead />} /> : b === 'staff_payments' ? <PaymentTracker id={id} /> : b === 'clients' ? <Clients id={id} /> : b === 'client_reports' ? <ClientReports id={id} /> : b === 'followups' ? <Records key={b} resource={b} id={id} head={<FollowHead />} /> : b === 'leads' ? <Records key={b} resource={b} id={id} extra={(row) => <LeadAlso row={row} />} /> : b === 'proposals' ? <Proposals id={id} /> : b === 'meetings' ? <Records key={b} resource={b} id={id} extra={(row, reload) => <MeetingResult row={row} reload={reload} />} /> : <Records key={b} resource={b} id={id} /> }
  if (a === 'ops') return b === 'shortlists' ? <ToShortlists id={id} /> : b === 'handbook' ? (can('handbook', 1) ? <Handbook id={id} /> : <None />) : b === 'schedule' ? (can('schedule', 1) ? <Schedule /> : <None />) : can('worklog', 1) ? <WorkLog id={id} /> : <None />
  if (a==='company-calendar'||a==='sales'&&['desk','pricing','inbox','closing','pitch','coach'].includes(b)) return <Desk key={path} page={a==='company-calendar'?'calendar':b} />
  if (a === 'sales') { if (b === 'hub') return can('setterhub', 1) || can('scoreboard', 1) ? <Hub /> : <None />; if (b === 'stats' || b === 'scoreboard') return <ToBoard />; if (b === 'winning') return can('winning', 2) ? <Winning /> : <None />; if (b === 'guide') return can('guide', 1) ? <Guide /> : <None />; if (b === 'hiring') return can('hiring_now', 2) ? <Hiring /> : <None />; if (b === 'shortlists') return <ToShortlists id={id} />; if (b === 'messages') return can('outbox', 1) ? id === 'replies' ? <Replies /> : <Messages /> : <None />; if (b === 'reports') return can('setterreports', 1) ? <SetterReports /> : <None />; if (b === 'commissions') return can('commissions', 1) ? <Commissions /> : <None />; if (b === 'log') return can('daylog', 1) ? <DailyLog /> : <None />; if (b === 'day') return <DayPage />; if (b === 'days') return can('setterdays', 1) ? <DaysPage /> : <None />; if (b === 'manual') return can('dialer', 3) ? <ManualDial /> : <None />; if (b === 'dialer') return can('dialer', 2) ? <Dialer /> : <None />; if (b === 'setting') return can('appointments', 1) ? <Setting /> : <None />; if (b === 'calls') return !can('calls', 1) ? <None /> : id ? <CallPage key={id} id={id} /> : <Calls />; if (b === 'calendar') return can('meetings', 1) ? <Calendar id={id} /> : <None />; if (b === 'pipeline') return can('pipeline', 1) ? <Pipeline id={id} /> : <None />; if (b === 'playbook') return !can('playbook', 1) ? <None /> : <Scripts id={c === 'grading' ? c : id} /> }
  if (a === 'data' && b === 'research') return can('research', 2) ? <Research /> : <None />
  if (a === 'data' && b === 'updates') return !can('sheets', 2) ? <None /> : c ? <UpdateReport key={c} id={c} /> : <Updates />
  if (a === 'data') return !can(b === 'finder' ? 'finder' : 'sheets', 2) ? <None /> : b === 'finder' ? !can('finder', 2) ? <None /> : c ? <Found key={c} id={c} /> : <Finder /> : b ? <Sheet key={b} id={b} /> : <Sheets />
  if (a === 'money') return b === 'clients' ? (can('client_payments', 2) ? <ClientPayments /> : <None />) : b === 'payroll' && can('staff_payments', 1) ? <ToTracker /> : b === 'archive' && can('payarchive', 2) ? <Archive /> : <None />
  if (a === 'ratings') return can('candidates', 2) ? <WhoRated /> : <None />
  if (a === 'forms') return !can('forms', 1) ? <None /> : !b ? <Forms /> : c === 'stats' ? <FormStats key={b} id={b} /> : c === 'responses' ? <Responses key={b} id={b} /> : <FormBuilder key={b} id={b} part={c} />
  if (a === 'stats' && b === 'staff_payments') return <PaymentTracker stats />; if (a === 'stats' && b === 'projections') return can('ops_stats', 2) && can('client_payments', 2) && can('staff_payments', 2) && canPart('business.projections') ? <Projections /> : <None />; if (a === 'stats') return b !== 'business' && !can('stats', 1) ? <None /> : !b ? <Stats /> : b === 'business' ? (can('ops_stats', 2) ? <Business /> : <None />) : <Section key={b} k={b} />
  if (a === 'team' && b === 'shortlists') return can('shortlists', 2) ? <Shortlists id={id} /> : <None />
  if (a === 'team' && b === 'join') return canJoin() ? <Joining /> : <None />
  if (a === 'team' && b === 'permissions') return (isAdmin() && can('team', 2)) || (!!get().session?.executiveId && get().session?.user?.id === get().session?.executiveId) ? <StaffPermissions /> : <None />
  if (a === 'team' && b === 'clock') return can('teamclock', 1) ? <TeamClock /> : <None />
  if (a === 'team' && b === 'reports') return can('reports', 1) ? <Reports /> : <None />
  if (a === 'chat') return can('chat', 1) ? <Chat id={b || undefined} /> : <None />
  if (a === 'map') return can('map', 1) ? <OmiraMap /> : <None />
  if (a === 'notifications') return <Notifications />; if (a === 'whats-new') return <WhatsNew />
  if (a === 'me') return <Me />
  if (a === 'brain') return !can('brain', 1) ? <None /> : b === 'library' ? <Library id={id} /> : b === 'memory' ? <Memory /> : <BrainPage />
  if (a === 'admin') { if (b === 'team') return <ToTeam />; if (b === 'documents') return can('documents', 2) ? <Documents id={id} /> : <None />; if (b === 'settings') return can('settings', 2) ? <Settings /> : <None />; if (b === 'connections') return can('connections', 2) ? <Connections /> : <None />; if (!isOwner()) return <None />; if (b === 'watch') return <Watch />; if (b === 'visitors') return <Visitors />; if (b === 'workshop') return <Workshop id={id} /> }
  return <None text="That page does not exist." />
}

/** Records the visit and how long the page stays open. The sign-in page and the forms say so. */
function Visit({ path }: { path: string }) { useEffect(() => { const at = Date.now(); void api('POST', '/api/visit', { path, referrer: document.referrer || undefined, info: deviceInfo() }).catch(() => undefined); const bye = () => { const seconds = Math.round((Date.now() - at) / 1000); if (seconds > 1) void fetch('/api/stay', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', 'x-csrf': useApp.getState().session?.csrf ?? '' }, body: JSON.stringify({ seconds: Math.min(seconds, 3600) }) }).catch(() => undefined) }; addEventListener('pagehide', bye); return () => { removeEventListener('pagehide', bye); bye() } }, [path]); return null }

function App() {
  const path = usePath(), s = useApp((x) => x.session), failed = useApp((x) => x.failed); useApp((x) => x.version)
  const form = path === '/apply' ? 'apply' : /^\/f\/([^/]+)/.exec(path)?.[1], [, kind, token] = /^\/(invite|reset)\/([^/]+)/.exec(path) ?? []
  useEffect(() => { if (!token) teamLook((!!s?.user || /^\/(f\/|apply|skills)/.test(path)) && ngPage(path)) }, [path, token, !!s?.user])
  // Asked when somebody signs in or opens the app, never in the middle of what they are doing.
  const uid = s?.user?.id ?? '', asked = useRef({ id: '', on: false }); if (asked.current.id !== uid) asked.current = { id: uid, on: !!s?.user?.todo?.length }
  const finish = asked.current.on && !!s?.user?.todo?.length
  if (!s) return failed ? <div className="page"><Empty title="OMIRA DATA cannot be reached" text={failed}><Button kind="main" onClick={() => void refresh()}>Try again</Button></Empty></div> : <Pulse full />
  let body: ReactNode
  const [, shared, key] = /^\/(shortlist|quote|stop)\/([^/]+)/.exec(path) ?? /^\/(skills)(?:\/([^/]+))?\/?$/.exec(path) ?? []
  if(shared==='quote') body=<Suspense fallback={<Pulse full/>}><Quote token={key!}/></Suspense>
  else if (shared === 'skills') body = <SkillsPage key={key ?? ''} token={key} />
  else if (shared === 'shortlist') body = <PublicShortlist key={key} token={key!} />
  else if (shared === 'stop') body = <StopEmails token={key!} />
  else if (form) body = <PublicForm key={form} slug={form} />
  else if (kind && token) body = <Link kind={kind as any} token={token} />
  else if (s.site.setup) body = <SetUp />
  else if (!s.user) body = path === '/request' && s.site.requests ? <Request /> : <SignIn />
  else if (finish) body = <Finish />
  else body = <Shell brain={<Conversation />}><Safe at={path}><Suspense fallback={<Pulse full />}><Page path={path} /></Suspense></Safe></Shell>
  const out = shared ?? (form && !/[?&]preview=1/.test(location.search) ? 'form' : '')
  return <>{out && <WayOut kind={out} />}{!shared && !form && !!(token || !s.user || s.site.setup || finish) && <div className="privacy-standalone"><PrivacyButton /></div>}<Visit path={shared ? `/${shared}` : path} /><Safe at={path}><Suspense fallback={<Pulse full />}>{body}</Suspense></Safe><Peek /><Toasts /></>
}
watchInstall(); paint(); void refresh(); createRoot(document.getElementById('root')!).render(<App />)
if ('serviceWorker' in navigator && import.meta.env.PROD) { void navigator.serviceWorker.register('/sw.js').catch(() => undefined); navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.go) { if (String(e.data.go).includes('workspace=icl')) location.assign(e.data.go); else go(e.data.go) } })
  // Whenever someone is signed in on this device and has already allowed pop-ups, make sure this device is still signed up — so notifications keep arriving on every device without going back into settings.
  let pushedFor = ''; useApp.subscribe((st) => { const id = st.session?.user?.id ?? ''; if (id && id !== pushedFor) { pushedFor = id; void syncPush() } }) }
