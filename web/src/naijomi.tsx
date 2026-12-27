// The Naijomi profile: sign in with your own Naijomi admin account, then see and run Naijomi from here.
// Everything on these pages is read from Naijomi and saved on Naijomi, under the name of the admin who is signed in.
import { useEffect, useState, type ReactNode } from 'react'
import { ArrowUpRight, BadgeCheck, BriefcaseBusiness, ChartColumn, Coins, LogOut, Plus, RefreshCw, Users } from 'lucide-react'
import { ApiError, ago, api, go, num, stale, useAct, useApp, useGet, useParams, usePage } from './lib.ts'
import { A, Alert, Button, Card, Empty, Figures, Head, Pulse, Seg, Tag, Text } from './ui.tsx'
import { Bars, ChartCard, Columns, Pie } from './charts.tsx'
import { ManageNaijomi } from './workspace.tsx'
import type { NaijomiInfo } from '../../shared/naijomi.ts'
import { Gigs, Jobs, News, Review } from './naijomiposts.tsx'
import { Follow, Members, Reports, Team } from './naijomiadmin.tsx'
import { hours, hrs, naira, NjLoad, topicName, STAGE, useNj, type Here } from './naijomikit.tsx'

/** Any page can say the Naijomi sign-in has ended; this puts the sign-in back on the screen. */
export function Naijomi({ page, id }: { page: string; id?: string }) {
  const d = useGet<NaijomiInfo>('/api/naijomi', 120), [manage, setManage] = useState(false), theme = useApp((s) => s.theme), info = d.data
  useEffect(() => { const out = () => void d.reload(); addEventListener('naijomi-out', out); return () => removeEventListener('naijomi-out', out) }, [d.reload])
  const back = () => { stale('/api/naijomi/do'); void d.reload() }, frame = (x: ReactNode) => <div className="page"><div className="nj-in stack"><img className="nj-face" src={theme === 'dark' ? '/naijomi-logo-white.svg' : '/naijomi-logo.svg'} alt="Naijomi" />{x}</div>{manage && <ManageNaijomi close={() => { setManage(false); void d.reload() }} />}</div>
  usePage(info?.me ? { '': 'Overview', stats: 'Statistics', news: 'News', gigs: 'Gigs', review: 'Review work', jobs: 'Jobs', members: 'Members', reports: 'Reports', team: 'Team', links: 'Follow us links', money: 'Money' }[page] ?? 'Naijomi' : 'Sign in')
  if (!info) return d.error ? frame(<><Alert tone="bad" acts={<Button size="small" onClick={() => void d.reload()}>Try again</Button>}>{d.error.message}</Alert>{(d.error as ApiError).status === 503 && <p className="soft">The rest of OMIRA DATA still works. Use the business picker at the top to go back to it.</p>}</>) : <Pulse />
  if (!info.address) return frame(<Card title="Naijomi is not connected yet"><p>{info.manage ? 'Once Naijomi is online, add its web address here. Then sign in with your own Naijomi account.' : 'The main admin adds the web address of Naijomi first. After that you can sign in here.'}</p>{info.manage && <Button kind="main" onClick={() => setManage(true)}>Add the web address</Button>}</Card>)
  if (!info.me) return frame(<SignIn address={info.address} done={back} />)
  if (!info.me.twoStep) return frame(<TwoStep done={back} />)
  const here: Here = { info, out: async () => { await api('POST', '/api/naijomi/logout', {}); back() } }
  return <>{page === '' ? <Overview {...here} /> : page === 'stats' ? <Stats {...here} /> : page === 'news' ? <News {...here} /> : page === 'gigs' ? <Gigs {...here} id={id} /> : page === 'review' ? <Review {...here} /> : page === 'jobs' ? <Jobs {...here} id={id} /> : page === 'members' ? <Members {...here} id={id} /> : page === 'reports' ? <Reports {...here} /> : page === 'team' ? <Team {...here} /> : page === 'links' ? <Follow {...here} /> : page === 'money' ? <Money {...here} /> : <div className="page"><Empty title="Page not found" text="That page does not exist."><Button onClick={() => go('/')}>Go to the overview</Button></Empty></div>}</>
}

function SignIn({ address, done }: { address: string; done: () => void }) {
  const [login, setLogin] = useState(''), [password, setPassword] = useState(''), [code, setCode] = useState(''), [ask, setAsk] = useState(false), [wrong, setWrong] = useState(''), [busy, act] = useAct()
  const send = () => act(async () => { setWrong(''); try { const r = await api('POST', '/api/naijomi/login', { login, password, ...(ask ? { code: code.replace(/\s/g, '') } : {}) }); if (r.code) { setAsk(true); return } setPassword(''); done() } catch (e) { setWrong((e as Error).message) } })
  return <Card title="Sign in to Naijomi"><p>Use the same account you use on Naijomi. It must be an admin account there.</p>
    <form className="nj-form" onSubmit={(e) => { e.preventDefault(); void send() }}>
      <Text label="Naijomi email or username" value={login} onChange={setLogin} autoComplete="section-naijomi username" autoCapitalize="none" spellCheck={false} maxLength={160} disabled={ask} />
      <Text label="Naijomi password" type="password" value={password} onChange={setPassword} autoComplete="section-naijomi current-password" maxLength={200} disabled={ask} />
      {ask && <Text label="6-digit code from your authenticator app" value={code} onChange={setCode} inputMode="numeric" autoComplete="one-time-code" maxLength={8} autoFocus />}
      {wrong && <div role="alert"><Alert tone="bad">{wrong}</Alert></div>}
      <Button kind="main" type="submit" busy={busy} disabled={login.trim().length < 2 || !password || (ask && code.replace(/\s/g, '').length < 6)}>{ask ? 'Check the code' : 'Sign in'}</Button>
      {ask && <button type="button" className="link" onClick={() => { setAsk(false); setCode(''); setWrong('') }}>Use another account</button>}
    </form>
    <p className="soft">Your password goes straight to Naijomi and is never kept here. You stay signed in for 7 days, or until you sign out of OMIRA DATA.</p>
    <p><a className="link" href={address} target="_blank" rel="noopener noreferrer">No account yet? Join on Naijomi</a></p></Card>
}
/** Naijomi asks every admin for an authenticator app. It can be set up here the first time. */
function TwoStep({ done }: { done: () => void }) {
  const d = useNj<{ on: boolean; secret?: string; qr?: string }>('mfa'), [code, setCode] = useState(''), [wrong, setWrong] = useState(''), [busy, act] = useAct()
  return <Card title="Protect your admin account"><NjLoad of={d}>{(x) => x.on || !x.qr ? <><p>Sign in again with the code from your authenticator app.</p><Button kind="main" onClick={async () => { await api('POST', '/api/naijomi/logout', {}); done() }}>Sign in again</Button></> : <form className="nj-form" onSubmit={(e) => { e.preventDefault(); void act(async () => { setWrong(''); try { await api('POST', '/api/naijomi/do/mfa', { code: code.replace(/\s/g, '') }); done() } catch (x) { setWrong((x as Error).message) } }) }}>
    <p>Naijomi admins sign in with a code from an app such as Google Authenticator. Scan this square with that app, then type the 6 digits it shows.</p>
    <img className="nj-qr" src={x.qr} alt="Square code to scan with your authenticator app" />
    <p className="soft">On your phone already? Type this key into the authenticator app: <b className="nj-secret">{x.secret}</b></p>
    <Text label="6-digit code" value={code} onChange={setCode} inputMode="numeric" autoComplete="one-time-code" maxLength={8} />
    {wrong && <div role="alert"><Alert tone="bad">{wrong}</Alert></div>}
    <Button kind="main" type="submit" busy={busy} disabled={code.replace(/\s/g, '').length < 6}>Turn it on</Button></form>}</NjLoad></Card>
}

/** Work that Naijomi keeps on its own pages: private chats, interviews, paying people and bank names. */
const ownPage = (link: string) => /^\/staff\/(chat|interviews|money)/.test(link)
function Overview({ info, out }: Here) {
  const d = useNj('today', 60), [busy, act] = useAct(), me = info.me!
  return <div className="page"><Head title="Naijomi" text={<>Signed in as {me.name}, @{me.handle}{me.main ? ', main admin' : ''}.</>}>
    <A className="btn main" to="/naijomi/news?new=1"><Plus size={17} />New story</A><A className="btn" to="/naijomi/gigs?new=1"><Plus size={17} />New gig</A><A className="btn" to="/naijomi/jobs?new=1"><Plus size={17} />New job</A></Head>
    <div className="stack">{info.sample && <Alert tone="warn">This is the practice copy of Naijomi. The members and numbers in it are made up.</Alert>}
      <NjLoad of={d}>{(x) => { const wait = x.queues.filter((k: any) => k.count), clear = x.queues.length - wait.length; return <>
        <Figures items={[{ label: 'Members', value: num(x.stats.members), note: `${num(x.stats.active30)} active in 30 days`, icon: Users, to: '/naijomi/members' }, { label: 'Open gigs', value: num(x.stats.openGigs), icon: BriefcaseBusiness, to: '/naijomi/gigs' }, { label: 'Open jobs', value: num(x.stats.openJobs), icon: BadgeCheck, to: '/naijomi/jobs' }, x.stats.budget !== undefined && { label: 'Free budget for gigs', value: naira(x.stats.budget), note: `${naira(x.stats.reserve)} set aside`, icon: Coins, to: '/naijomi/money' }]} />
        <Card title="Waiting for you" text={wait.length ? undefined : 'Nothing is waiting.'}>{wait.length > 0 && <ul className="list">{wait.map((k: any) => { const own = ownPage(k.link), I = <><span className="grow">{k.label}<small>{k.hint}{own ? '. Done on Naijomi itself' : ''}</small></span>{k.late > 0 && <Tag tone="bad">{num(k.late)} late</Tag>}<b>{num(k.count)}</b>{own && <ArrowUpRight size={17} aria-label="Opens Naijomi" />}</>; return own ? <a key={k.key} href={info.address + k.link} target="_blank" rel="noopener noreferrer">{I}</a> : <A key={k.key} to={k.link.replace(/^\/staff/, '/naijomi')}>{I}</A> })}</ul>}{clear > 0 && wait.length > 0 && <p className="soft">{num(clear)} other {clear === 1 ? 'list is' : 'lists are'} clear.</p>}</Card>
        <div className="row wrap"><A className="btn" to="/naijomi/stats"><ChartColumn size={17} />All statistics</A><a className="btn" href={info.address + '/staff'} target="_blank" rel="noopener noreferrer"><ArrowUpRight size={17} />Open the full staff desk on Naijomi</a><Button icon={LogOut} busy={busy} onClick={() => void act(out, 'Signed out of Naijomi')}>Sign out of Naijomi</Button></div>
      </> }}</NjLoad></div></div>
}

// ---------- statistics ----------
type N = { k: string; n: number }
const share = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : 'None yet')
const PARTS: [string, string][] = [['members', 'Members'], ['activity', 'Activity'], ['news', 'News'], ['earn', 'Gigs'], ['money', 'Money'], ['careers', 'Jobs'], ['learn', 'Learn'], ['safety', 'Safety']]
const names = (rows: N[], f: (k: string) => string) => rows.map((r) => ({ ...r, k: f(r.k) }))
/** Every chart has its numbers one press away. */
function Time({ title, rows, u, per, color }: { title: string; rows: N[]; u?: 'ngn'; per: string; color?: string }) { const L = u ? rows.map((r) => ({ ...r, n: Math.round(r.n / 100) })) : rows; return <ChartCard className="s12" title={title} head={[per, u ? 'Naira' : 'Number']} rows={L.map((r) => [r.k, num(r.n)])}><Columns rows={L} u={u} color={color} /></ChartCard> }
function List({ title, rows, pie }: { title: string; rows?: N[]; pie?: boolean }) { const L = (rows ?? []).filter((r) => r.n > 0); return <ChartCard className="s6" title={title} head={['', 'Number']} rows={L.map((r) => [r.k, num(r.n)])}>{pie ? <Pie rows={L} /> : <Bars rows={L} pct={false} max={10} />}</ChartCard> }
const Seen = ({ v, what, per }: { v: any; what: string; per: string }) => <><Figures items={[{ label: `${what} pages opened`, value: num(v.views + v.guests), note: `${num(v.guests)} by visitors` }, { label: 'Button presses', value: num(v.taps), note: share(v.taps, v.views + v.guests) }, { label: 'Shared', value: num(v.shares) }]} /><div className="cols"><Time title={`${what} pages opened`} rows={v.daily} per={per} color="var(--c2)" /></div></>

export function Stats(_: Here) {
  const [q, put] = useParams(), days = ['7', '30', '90', '365'].includes(q.days ?? '') ? q.days! : '30', tab = PARTS.some(([k]) => k === q.part) ? q.part! : 'members', d = useNj(`stats?days=${days}`)
  return <div className="page wide"><Head title="Naijomi statistics" text={d.data ? `Updated ${ago(new Date(d.data.updated).toISOString())}. Days follow Nigeria time.` : undefined}><Button icon={RefreshCw} busy={d.busy} onClick={() => void d.reload()}>Refresh</Button></Head>
    <div className="stack"><div className="row wrap"><Seg label="Time" value={days} options={[['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', 'A year']]} onChange={(v) => put({ days: v })} /></div>
      <div className="nj-tabs"><Seg label="Section" value={tab} options={PARTS} onChange={(v) => put({ part: v })} /></div>
      <NjLoad of={d}>{(x) => { const per = x.step === 1 ? 'Day' : x.step === 7 ? 'Week to' : 'Month to', { members: m, earn: e, money: y, careers: c, news: n, safety: s, activity: a, learn: l } = x
        if (tab === 'members') return <><Figures items={[{ label: 'Members', value: num(m.total), note: `${num(m.adults)} are 18 or over` }, { label: 'Joined', value: num(m.fresh), note: `in ${x.days} days` }, { label: 'Active in 30 days', value: num(m.active30), note: share(m.active30, m.total) }, { label: 'Finished the first questions', value: num(m.onboarded), note: share(m.onboarded, m.total) }]} />
          <div className="cols"><Time title="New members" rows={m.joined} per={per} /><List title="Where they live" rows={m.states} /><List title="Top skills" rows={m.skills} /><List title="What they want first" pie rows={names(m.goals, (k) => ({ gig: 'Money from small work', job: 'A steady job', learn: 'To see what is possible' })[k] ?? k)} /><List title="What they have" rows={m.device} /><List title="Hours a week they can work" rows={m.hours} /></div></>
        if (tab === 'activity') return <><Figures items={[{ label: 'People', value: num(a.people), note: a.since ? `counted since ${new Date(a.since).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : undefined }, { label: 'Pages opened', value: num(a.pages) }, { label: 'Buttons pressed', value: num(a.taps) }, { label: 'Things done', value: num(a.done) }, { label: 'Sign-ins', value: num(a.signs), note: `${num(a.failed)} failed` }]} />
          <div className="cols"><Time title="Pages opened" rows={a.daily} per={per} /><Time title="Members who came each day" rows={a.visitors} per="Day" color="var(--c2)" /><List title="Most opened pages" rows={a.top} /><List title="Most pressed buttons" rows={a.tapped} /><List title="What members did" rows={a.acts} /><List title="Phones and computers" pie rows={a.devices} /><ChartCard className="s12" title="Busiest hours, Nigeria time" head={['Hour', 'Actions']} rows={a.hours.map((h: N) => [h.k, h.n])}><Columns rows={a.hours.map((h: N) => ({ k: h.k.slice(0, 2), n: h.n }))} /></ChartCard></div></>
        if (tab === 'news') return <><Figures items={[{ label: 'Stories live', value: num(n.live), note: `${num(n.wire)} automatic headlines` }, { label: 'Stories read', value: num(n.total), note: `by ${num(n.readers)} readers` }, { label: 'Opened in full', value: num(n.pages), note: share(n.pages, n.total) }, { label: 'Saved', value: num(n.saves) }, { label: 'Shared', value: num(n.shares) }, { label: 'Videos played', value: num(n.plays), note: `${num(n.videos)} live videos` }, { label: 'Source links opened', value: num(n.opens) }, { label: 'With a full page', value: num(n.detail), note: `${num(n.pics)} with a photo or video` }]} />
          <div className="cols"><Time title="Stories read" rows={n.reads} per={per} /><List title="Most read" rows={n.top} /><List title="Most opened in full" rows={n.pageTop} /><List title="Read by topic" rows={names(n.topics, topicName)} /><List title="Live by topic" rows={names(n.liveTopics, topicName)} /><List title="Live by publisher" rows={n.bySource} /><List title="Read by source" rows={n.sources} /><List title="Most played videos" rows={n.played} /><List title="Headlines found by source" rows={n.found} /></div></>
        if (tab === 'earn') return <><Figures items={[{ label: 'Gigs opened', value: num(e.opened) }, { label: 'Places finished', value: share(e.filled, e.places), note: `${num(e.filled)} of ${num(e.places)}` }, { label: 'People who earned', value: num(e.earners), note: `${num(e.everEarned)} since the start` }, { label: 'Work approved', value: num(e.assignments) }, { label: 'Middle wait for a decision', value: hrs(e.wait) }, { label: 'Decided within 48 hours', value: share(e.inTime, e.waits), note: `${num(e.inTime)} of ${num(e.waits)}` }, { label: 'Earned again in 30 days', value: share(e.again, e.ripe), note: `${num(e.again)} of ${num(e.ripe)}` }, { label: 'Appeals', value: num(e.appeals), note: `${num(e.appealsWon)} changed to approved` }]} />
          <div className="cols"><Time title="Work approved" rows={e.approved} per={per} /><List title="Decisions" pie rows={names(e.decisions, (k) => ({ approve: 'Approved', changes: 'One fix asked', reject: 'Not approved' })[k] ?? k)} /><List title="Gigs sent for approval" rows={e.approval} /><List title="Approved work by skill" rows={e.skills} /><List title="Most wanted gigs" rows={e.interest} /></div><Seen v={x.gigViews} what="Gig" per={per} /></>
        if (tab === 'money') return <MoneyStats y={y} per={per} />
        if (tab === 'careers') return <><Figures items={[{ label: 'Open jobs', value: num(c.open) }, { label: 'Applications', value: num(c.applications) }, { label: 'Visits to outside jobs', value: num(c.visits), note: 'all time' }, { label: 'Interview requests', value: num(c.interviews.sent), note: `${num(c.interviews.yes)} booked` }, { label: 'Hired after an interview', value: num(c.interviews.hired) }, { label: 'Let recruiters find them', value: num(c.prompts.findable) }]} />
          <div className="cols"><Time title="Applications" rows={c.applied} per={per} /><List title="Where applications stand" rows={names(c.stages, (k) => STAGE[k]?.[0] ?? k)} /><List title="Most applied for" rows={c.jobs} /><List title="Open jobs that accept Nigeria" pie rows={names(c.nigeria, (k) => ({ confirmed: 'Accepts Nigeria', unconfirmed: 'Not confirmed', excluded: 'Does not accept' })[k] ?? k)} /><List title="Interview requests" rows={c.interviews.status} /></div><Seen v={x.jobViews} what="Job" per={per} /></>
        if (tab === 'learn') return <><Figures items={[{ label: 'Courses started', value: num(l.started), note: `${num(l.startedIn)} in ${x.days} days` }, { label: 'Learning this week', value: num(l.active) }, { label: 'Lessons finished', value: num(l.lessons), note: `by ${num(l.learners)} people` }, { label: 'Courses finished', value: num(l.finished) }, { label: 'Passed the first time', value: share(l.firstTry, l.done) }]} />
          <div className="cols"><Time title="Lessons finished" rows={l.daily} per={per} /><List title="Started by course" rows={l.byCourse} /><List title="Course pages opened" rows={l.views} /><List title="Waiting for a course" rows={l.waiting} /><ChartCard className="s6" title="How far people get" head={['Lesson day', 'People']} rows={l.reach.map((r: N) => [r.k, r.n])}><Bars rows={l.reach} pct={false} max={14} /></ChartCard></div></>
        return <><Figures items={[{ label: 'Reports', value: num(s.reports) }, { label: 'Still open', value: num(s.open), to: '/naijomi/reports' }, { label: 'Members on hold', value: num(s.blocked) }]} /><div className="cols"><Time title="Reports" rows={s.series} per={per} color="var(--c4)" /><List title="What people report" rows={s.kinds} /></div></>
      }}</NjLoad></div></div>
}
function MoneyStats({ y, per }: { y: any; per: string }) {
  return <><Figures items={[{ label: 'Earned by members', value: naira(y.earnedIn) }, { label: 'Paid to banks', value: naira(y.paidIn), note: `${num(y.payouts)} payouts` }, { label: 'Owed right now', value: naira(y.totals.ready + y.totals.processing) }, { label: 'Budget left', value: naira(y.totals.budget), note: `${naira(y.totals.reserve)} set aside for open gigs` }, { label: 'Middle time to pay', value: hrs(y.settle) }, { label: 'Payouts that failed', value: num(y.failed) }, { label: 'From joining to first pay', value: y.firstPay == null ? 'None yet' : hours(y.firstPay * 24), note: y.firstPayN ? `middle of ${num(y.firstPayN)} people` : undefined }, { label: 'Paid out in total', value: naira(y.totals.paid) }]} />
    <div className="cols"><Time title="Earned by members" rows={y.earned} u="ngn" per={per} /><Time title="Paid to banks" rows={y.paid} u="ngn" per={per} color="var(--c2)" /><List title="People by earnings this month" rows={y.bands} /></div></>
}
function Money({ info }: Here) {
  const [q, put] = useParams(), days = ['7', '30', '90', '365'].includes(q.days ?? '') ? q.days! : '30', d = useNj(`stats?days=${days}`)
  return <div className="page wide"><Head title="Naijomi money" text="Look only. Budget, payouts and bank details are handled on Naijomi itself."><a className="btn" href={info.address + '/staff/money'} target="_blank" rel="noopener noreferrer"><ArrowUpRight size={17} />Open Money on Naijomi</a></Head>
    <div className="stack"><div className="row"><Seg label="Time" value={days} options={[['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', 'A year']]} onChange={(v) => put({ days: v })} /></div><NjLoad of={d}>{(x) => <MoneyStats y={x.money} per={x.step === 1 ? 'Day' : x.step === 7 ? 'Week to' : 'Month to'} />}</NjLoad></div></div>
}
