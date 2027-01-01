// Tasks. Somebody with their own sees only what was given to them: they say they have seen it, then that it is completed.
// Whoever runs tasks sees the whole team, gives tasks out, and sees everything that is still pending.
import { useEffect, useState } from 'react'
import { AlarmClock, CalendarClock, Check, CircleCheckBig, Eye, ListChecks, Pencil, Plus, Repeat, RotateCcw, Send } from 'lucide-react'
import { api, can, day, go, many, num, qs, refresh, stale, time, toast, todayIso, useAct, useDebounced, useGet, useParams, usePage, useUser, when } from './lib.ts'
import { A, Avatar, Button, Card, Confirm, Dialog, Empty, Field, Figures, Head, Icon, Load, Pages, Pick, RefPick, SearchBox, Seg, Tag, Text, Wide, Writing } from './ui.tsx'
import { Bars, ChartCard, Line } from './charts.tsx'
import { Detail, Records } from './records.tsx'

export type Task = { id: string; title: string; details: string | null; assignee_id: string | null; who: string | null; photo: string | null; by: string | null; own: boolean; auto: boolean; due_on: string | null; due_time: string | null; priority: string; repeat: string | null; client: string | null; lead: string | null; done: boolean; late: boolean; today: boolean; fresh: boolean; seen_at: string | null; done_at: string | null; onTime: boolean | null; created_at: string; mine: boolean }
type Person = { id: string; name: string; photo: string | null; job: string | null; off: boolean; open: number; late: number; fresh: number; week: number }
type Sums = { open: number; late: number; today: number; fresh: number; week: number; done: number }
const PAGE = '/r/tasks', runs = () => can('tasks', 4)
export const tasksChanged = () => { stale('/api/tasks', '/api/r/tasks', '/api/dashboard', '/api/stats'); void refresh().catch(() => undefined) }

// ---------- the two answers ----------
/** One button at a time: first "I've seen it", then "Completed". */
export function TaskButtons({ t, small, onDone }: { t: Pick2; small?: boolean; onDone?: () => void }) {
  const [busy, act] = useAct(), boss = runs(), status = (s: string) => api('PATCH', `/api/r/tasks/${t.id}`, { status: s }), after = () => { tasksChanged(); onDone?.() }
  if (t.done) return t.mine || boss ? <Button size="small" kind="plain" icon={RotateCcw} busy={busy} onClick={() => void act(async () => { await status('To do'); after() }, 'Back on the list')}>Not finished</Button> : null
  if (t.mine && t.fresh) return <Button kind="main" size={small ? 'small' : undefined} icon={Eye} busy={busy} aria-label={`I’ve seen it: ${t.title}`} onClick={() => void act(async () => { await api('POST', `/api/tasks/${t.id}/seen`); after() }, 'Marked as seen')}>I’ve seen it</Button>
  if (!t.mine && !boss) return null
  return <Button kind={t.mine ? 'main' : undefined} size={small ? 'small' : undefined} icon={Check} busy={busy} aria-label={`${t.mine ? 'Completed' : 'Mark completed'}: ${t.title}`} onClick={() => void act(async () => { await status('Done'); after(); toast('Completed', { undo: () => void status('To do').then(after) }) })}>{t.mine ? 'Completed' : 'Mark completed'}</Button>
}
type Pick2 = Pick<Task, 'id' | 'title' | 'done' | 'mine' | 'fresh'>
function Due({ t }: { t: Task }) {
  if (t.done) return <span className="tk-due">Completed {when(t.done_at)}{t.onTime === false && <Tag tone="warn">After the due date</Tag>}</span>
  if (!t.due_on) return <span className="tk-due">No due date</span>
  return <span className={`tk-due ${t.late ? 'late' : t.today ? 'now' : ''}`}><CalendarClock size={15} aria-hidden />{t.late ? `Late, was due ${day(t.due_on)}` : t.today ? 'Due today' : `Due ${day(t.due_on, { weekday: 'short' })}`}{t.due_time && ` at ${time(t.due_time)}`}</span>
}
const Loud = ({ t }: { t: Task }) => (['High', 'Urgent'].includes(t.priority) && !t.done ? <Tag v={t.priority} /> : null)
/** Whether the person has answered, for whoever gave it out. */
const Answer = ({ t }: { t: Task }) => (t.fresh ? <Tag tone="warn">Not seen yet</Tag> : t.by && t.seen_at ? <span className="tk-seen"><Eye size={14} aria-hidden />Seen {when(t.seen_at)}</span> : t.auto ? <span className="soft">Added by the app</span> : t.own ? <span className="soft">Added by themselves</span> : null)

// ---------- giving one out ----------
const plus = (n: number) => { const d = new Date(todayIso() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const friday = () => { const n = new Date(todayIso() + 'T12:00:00Z').getUTCDay(); return plus(n <= 5 ? 5 - n : 6) }
/** Adds or changes a task. Only the task itself is needed; everything else can stay empty. */
export function TaskForm({ row, preset, onClose, onSaved }: { resource?: string; row?: any; preset?: any; onClose: () => void; onSaved?: (row: any) => void; title?: string }) {
  const me = useUser(), boss = runs(), p = { ...(row ?? {}), ...(preset ?? {}) }, d = useGet<{ rows: Person[] }>(boss ? '/api/tasks/people' : null), [busy, act] = useAct(), [ask, setAsk] = useState(false), [find, setFind] = useState('')
  const [v, setV] = useState({ title: p.title ?? '', details: p.details ?? '', due_on: p.due_on ?? '', due_time: p.due_time ?? '', priority: p.priority ?? 'Medium', repeat: p.repeat ?? 'Never', client_id: p.client_id ?? null, client_name: p.client_id__name ?? '', lead_id: p.lead_id ?? null }), [was] = useState(JSON.stringify(v))
  const [to, setTo] = useState<string[]>(p.assignee_id ? [p.assignee_id] : boss ? [] : [me.id]), [to0] = useState(to.join()), [more, setMore] = useState(!!(p.client_id || p.due_time || (p.repeat && p.repeat !== 'Never'))), dirty = JSON.stringify(v) !== was || to.join() !== to0
  const put = (o: Partial<typeof v>) => setV((x) => ({ ...x, ...o })), shut = () => (dirty ? setAsk(true) : onClose()), P = d.data?.rows ?? [], L = P.filter((x) => to.includes(x.id) || !find.trim() || `${x.name} ${x.job ?? ''}`.toLowerCase().includes(find.trim().toLowerCase())), names = P.filter((x) => to.includes(x.id)).map((x) => x.name.split(' ')[0])
  const pick = (id: string) => setTo(row ? [id] : to.includes(id) ? to.filter((x) => x !== id) : [...to, id])
  const save = () => act(async () => {
    const { client_name: _n, ...b } = v, body = { ...b, title: v.title.trim(), due_on: v.due_on || null, due_time: v.due_time || null, details: v.details.trim() || null }
    if (row) { const r = await api('PATCH', `/api/r/tasks/${row.id}`, { ...body, ...(boss ? { assignee_id: to[0] } : {}), _was: row.updated_at }); onSaved?.(r.row) } else { const r = await api('POST', '/api/tasks', { ...body, people: to }); onSaved?.({ id: r.ids[0] }) }
    tasksChanged(); toast(row ? 'Saved' : !boss || to.join() === me.id ? 'Task added' : to.length > 1 ? `Given to ${to.length} people` : `Given to ${names[0] ?? 'them'}`); onClose()
  })
  return <><Dialog side title={row ? 'Change this task' : boss ? 'Give out a task' : 'Add a task for yourself'} onClose={shut} foot={<><Button onClick={shut}>Cancel</Button><Button kind="main" icon={row ? undefined : Send} busy={busy} disabled={!v.title.trim() || !to.length} onClick={() => void save()}>{row ? 'Save changes' : !boss ? 'Add task' : to.length > 1 ? `Give to ${to.length} people` : 'Give task'}</Button></>}>
    <form className="stack tk-form" onSubmit={(e) => { e.preventDefault(); if (v.title.trim() && to.length) void save() }}>
      <Text label="What needs to be done?" need value={v.title} maxLength={300} autoFocus={!v.title} onChange={(title) => put({ title })} placeholder="For example: Call the three leads from Monday" />
      {boss && <Field label={row ? 'Who is it for?' : 'Who is it for? Choose one person or several.'} need>{() => <div className="stack" style={{ gap: 8 }}>{P.length > 9 && <SearchBox label="Find somebody" value={find} onChange={setFind} />}<div className="tk-who" role="group" aria-label="Who is it for">{L.map((x) => <button key={x.id} type="button" className="tk-person" aria-pressed={to.includes(x.id)} disabled={x.off} onClick={() => pick(x.id)}><Avatar size="small" name={x.name} src={x.photo} /><span>{x.id === me.id ? 'Me' : x.name}{x.off && <small>Tasks are turned off</small>}</span>{to.includes(x.id) && <Check size={16} aria-hidden />}</button>)}</div></div>}</Field>}
      <Field label="When is it due?">{(id) => <div className="row wrap"><div className="chips" role="group" aria-label="When is it due">{([['Today', todayIso()], ['Tomorrow', plus(1)], ['Friday', friday()], ['No date', '']] as [string, string][]).filter(([, x], i, A) => A.findIndex((y) => y[1] === x) === i).map(([k, x]) => <button key={k} type="button" className="chip" aria-pressed={v.due_on === x} onClick={() => put({ due_on: x })}>{k}</button>)}</div><input id={id} type="date" className="in" style={{ width: 170 }} value={v.due_on} onChange={(e) => put({ due_on: e.target.value })} /></div>}</Field>
      <Field label="How important is it?">{() => <div className="chips" role="group" aria-label="How important is it">{['Low', 'Medium', 'High', 'Urgent'].map((x) => <button key={x} type="button" className="chip" aria-pressed={v.priority === x} onClick={() => put({ priority: x })}>{x}</button>)}</div>}</Field>
      <Field label="Anything they should know?">{(id) => <Writing id={id} rows={4} value={v.details} onChange={(details) => put({ details })} />}</Field>
      {more ? <div className="grid2"><Text label="Time" type="time" value={v.due_time} onChange={(due_time) => put({ due_time })} /><Field label="Repeats">{(id) => <Pick id={id} label="Repeats" value={v.repeat} options={['Never', 'Every day', 'Every weekday', 'Every week', 'Every month']} onChange={(repeat) => put({ repeat })} />}</Field>{can('clients', 1) && <Field wide label="Client">{(id) => <RefPick id={id} of="clients" value={v.client_id} name={v.client_name} onChange={(client_id, client_name) => put({ client_id, client_name })} />}</Field>}</div> : <button type="button" className="link" style={{ justifySelf: 'start' }} onClick={() => setMore(true)}>Add a time, repeat it, or link a client</button>}
    </form></Dialog>{ask && <Confirm title="Leave without saving?" text="What you typed here will be lost." yes="Leave" onYes={onClose} onClose={() => setAsk(false)} />}</>
}

// ---------- somebody's own ----------
function MyCard({ t, open }: { t: Task; open: () => void }) {
  return <li className={`tk-card ${t.fresh ? 'fresh' : ''} ${t.late ? 'late' : ''}`}><div className="tk-body"><div className="row wrap" style={{ gap: 8 }}><button type="button" className="tk-title" onClick={open}>{t.title}</button><Loud t={t} /></div>{t.details && <p className="tk-more">{t.details}</p>}<div className="tk-meta"><Due t={t} />{t.by && <span>From {t.by}</span>}{t.repeat && <span><Repeat size={14} aria-hidden />{t.repeat}</span>}{t.client && <span>{t.client}</span>}</div></div><TaskButtons t={t} /></li>
}
function Mine({ rows, open }: { rows: Task[]; open: (id: string) => void }) {
  const fresh = rows.filter((t) => t.fresh), rest = rows.filter((t) => !t.fresh), part = (title: string, L: Task[], text?: string) => L.length > 0 && <section className="tk-part"><h2>{title} <span>{num(L.length)}</span></h2>{text && <p className="soft">{text}</p>}<ul>{L.map((t) => <MyCard key={t.id} t={t} open={() => open(t.id)} />)}</ul></section>
  return rows.length ? <div className="stack">{part('New for you', fresh, 'Press “I’ve seen it” so they know you have it.')}{part('To do', rest)}</div> : <Card><Empty icon={CircleCheckBig} title="Nothing to do right now" text="When somebody gives you a task, it shows here and on your phone." /></Card>
}
/** First thing on the dashboard: what this person still has to do. It cannot be hidden, and it is gone when nothing is pending. */
export function PendingTasks() {
  const d = useGet<{ open: Task[] }>(can('tasks', 1) ? '/api/tasks?mine=1' : null, 60), L = d.data?.open ?? [], rows = [...L.filter((t) => t.fresh), ...L.filter((t) => !t.fresh)], late = L.filter((t) => t.late).length, fresh = L.filter((t) => t.fresh).length, today = L.filter((t) => t.today).length, all = runs() ? PAGE + '?tab=mine' : PAGE
  if (!L.length) return null
  return <section className="tk-alert" aria-label="Your pending tasks"><header><i aria-hidden><ListChecks size={26} /></i><div className="grow"><h2>You have {many(L.length, 'pending task')}</h2><p>{[fresh && `${num(fresh)} new`, late && `${num(late)} late`, today && `${num(today)} due today`].filter(Boolean).join(', ') || 'Press Completed when one is done.'}</p></div><A className="btn" to={all}>{L.length > 3 ? `See all ${num(L.length)}` : 'Open my tasks'}</A></header><ul>{rows.slice(0, 3).map((t) => <MyCard key={t.id} t={t} open={() => go(`${PAGE}/${t.id}`)} />)}</ul></section>
}
const own = (n: Sums) => [{ icon: ListChecks, label: 'To do', value: num(n.open) }, { icon: AlarmClock, label: 'Late', value: num(n.late) }, { icon: Check, label: 'Completed this week', value: num(n.week) }, { icon: CircleCheckBig, label: 'Completed in total', value: num(n.done) }]

// ---------- what was finished ----------
function History({ who, open, people, put }: { who?: string; open: (id: string) => void; people?: Person[]; put: (o: Record<string, string | null>) => void }) {
  const [q, setQ] = useState(''), slow = useDebounced(q), [page, setPage] = useState(1), d = useGet<any>(`/api/tasks/done${qs({ who, q: slow, page: page > 1 ? page : undefined })}`); useEffect(() => setPage(1), [slow, who])
  return <><div className="tools"><SearchBox label="Search completed tasks" value={q} onChange={setQ} />{people && <Pick small label="Whose" any="Everybody" value={who ?? ''} options={people.map((p) => [p.id, p.name] as [string, string])} onChange={(v) => put({ who: v || null })} />}</div>
    <Load of={d}>{(x) => <Card flush>{x.rows.length ? <ul className="list pad tk-list">{x.rows.map((t: Task) => <li key={t.id}>{people ? <Avatar name={t.who} src={t.photo} /> : <i className="tk-ok" aria-hidden><Check size={16} /></i>}<div className="grow"><button type="button" className="tk-title" onClick={() => open(t.id)}>{t.title}</button><div className="tk-meta">{people && <b>{t.who ?? 'Nobody'}</b>}<Due t={t} />{t.by && <span>From {t.by}</span>}</div></div><TaskButtons t={t} small /></li>)}</ul> : <Empty icon={CircleCheckBig} title={slow ? 'Nothing matches that' : 'Nothing completed yet'} text={slow ? 'Try another word.' : 'Every completed task is kept here.'} />}{x.total > x.size && <Pages total={x.total} page={x.page} size={x.size} onPage={setPage} />}</Card>}</Load></>
}

// ---------- the numbers ----------
const long = (m: number | null) => (m === null ? 'No answer yet' : m < 1 ? 'Under a minute' : m < 90 ? many(m, 'minute') : m < 60 * 36 ? many(Math.round(m / 60), 'hour') : many(Math.round(m / 1440), 'day'))
function Numbers({ boss }: { boss: boolean }) {
  const [days, setDays] = useState('30'), d = useGet<any>(`/api/tasks/numbers?days=${days}`)
  return <><div className="tools"><Seg label="How far back" value={days} onChange={setDays} options={[['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', 'A year']]} /></div><Load of={d}>{(x) => <div className="stack">
    <Figures items={[{ icon: Check, label: 'Completed', value: num(x.done) }, { icon: Plus, label: 'Given out', value: num(x.given) }, { icon: CalendarClock, label: 'Completed on time', value: x.onTime === null ? 'None yet' : `${x.onTime}%`, note: x.judged ? `of ${many(x.judged, 'task')} with a due date` : 'Counts tasks with a due date' }, { icon: Eye, label: 'Usual time until seen', value: long(x.seeMin) }, { icon: AlarmClock, label: 'Usual time to complete', value: x.finishMin === null ? 'None yet' : long(x.finishMin) }]} />
    <ChartCard title="Completed and given out" head={['Day', 'Completed', 'Given out']} rows={x.line.map((y: any) => [day(y.day), num(y.done), num(y.given)])}><Line height={230} keys={x.line.map((y: any) => y.day)} series={[{ name: 'Completed', values: x.line.map((y: any) => y.done), color: 'var(--c1)' }, { name: 'Given out', values: x.line.map((y: any) => y.given), color: 'var(--c2)' }]} /></ChartCard>
    <div className="cols">{boss && x.people.length > 0 && <ChartCard className="s6" title="Completed by each person" head={['Person', 'Completed']} rows={x.people.map((p: any) => [p.name, num(p.done)])}><Bars pct={false} rows={x.people.map((p: any) => ({ k: p.id, label: p.name, n: p.done }))} /></ChartCard>}<ChartCard className={boss && x.people.length ? 's6' : 's12'} title="Still to do, by importance" head={['Importance', 'Tasks']} rows={x.priority.map((p: any) => [p.k, num(p.n)])}><Bars pct={false} rows={x.priority} /></ChartCard></div>
    {boss && x.people.length > 0 && <Card flush title="Each person"><Wide><table><thead><tr><th>Person</th><th className="n">Completed</th><th className="n">On time</th><th className="n">To do</th><th className="n">Late</th><th className="n">Not seen</th><th>Usually seen after</th><th>Usually completed after</th></tr></thead><tbody>{x.people.map((p: any) => <tr key={p.id}><td><span className="row"><Avatar size="small" name={p.name} src={p.photo} />{p.name}</span></td><td className="n">{num(p.done)}</td><td className="n">{p.onTime === null ? 'None yet' : `${p.onTime}%`}</td><td className="n">{num(p.open)}</td><td className="n">{num(p.late)}</td><td className="n">{num(p.fresh)}</td><td>{long(p.seeMin)}</td><td>{p.finishMin === null ? 'None yet' : long(p.finishMin)}</td></tr>)}</tbody></table></Wide></Card>}
  </div>}</Load></>
}

// ---------- the whole team ----------
const SHOW: [string, string, (t: Task) => boolean][] = [['', 'All', () => true], ['late', 'Late', (t) => t.late], ['today', 'Due today', (t) => t.today], ['fresh', 'Not seen', (t) => t.fresh]]
function Team({ x, q, put, give, change, open }: { x: { open: Task[]; people: Person[] }; q: Record<string, string>; put: (o: Record<string, string | null>) => void; give: (id?: string) => void; change: (t: Task) => void; open: (id: string) => void }) {
  const [find, setFind] = useState(''), who = x.people.find((p) => p.id === q.who), f = find.trim().toLowerCase(), base = x.open.filter((t) => (!who || t.assignee_id === who.id) && (!f || `${t.title} ${t.who ?? ''} ${t.client ?? ''}`.toLowerCase().includes(f))), show = SHOW.find((s) => s[0] === (q.show ?? '')) ?? SHOW[0]!, L = base.filter(show[2])
  return <div className="stack">
    <section className="tk-part"><h2>Team members <span>{num(x.people.length)}</span></h2><ul className="tk-team">{x.people.map((p) => <li key={p.id} className={who?.id === p.id ? 'on' : ''}><button type="button" className="tk-mate" aria-pressed={who?.id === p.id} onClick={() => put({ who: who?.id === p.id ? null : p.id })}><Avatar name={p.name} src={p.photo} /><span><b>{p.name}</b><small>{p.off ? 'Tasks are turned off' : p.open ? many(p.open, 'pending task') : 'Nothing pending'}</small>{(p.late > 0 || p.fresh > 0) && <span className="tk-flags">{p.late > 0 && <Tag tone="bad">{num(p.late)} late</Tag>}{p.fresh > 0 && <Tag tone="warn">{num(p.fresh)} not seen</Tag>}</span>}</span></button>{!p.off && <Icon small icon={Plus} label={`Give ${p.name} a task`} onClick={() => give(p.id)} />}</li>)}</ul></section>
    <Card flush title={who ? `Pending for ${who.name}` : 'Pending tasks'} acts={<>{who && <Button size="small" kind="plain" onClick={() => put({ who: null })}>Show everybody</Button>}<Seg label="Which tasks" value={show[0]} onChange={(v) => put({ show: v || null })} options={SHOW.map(([k, t, ok]) => [k, `${t} (${num(base.filter(ok).length)})`])} /></>}>
      {x.open.length > 8 && <div className="tk-find"><SearchBox label="Search pending tasks" value={find} onChange={setFind} /></div>}
      {L.length ? <ul className="list pad tk-list">{L.map((t) => <li key={t.id}><Avatar name={t.who ?? '?'} src={t.photo} /><div className="grow"><span className="row wrap" style={{ gap: 8 }}><button type="button" className="tk-title" onClick={() => open(t.id)}>{t.title}</button><Loud t={t} /></span><div className="tk-meta"><b>{t.who ?? 'Nobody'}</b><Due t={t} /><Answer t={t} />{t.repeat && <span><Repeat size={14} aria-hidden />{t.repeat}</span>}{t.client && <span>{t.client}</span>}</div></div><span className="tk-acts"><TaskButtons t={t} small /><Icon small icon={Pencil} label={`Change “${t.title}”`} onClick={() => change(t)} /></span></li>)}</ul>
        : <Empty icon={CircleCheckBig} title={x.open.length ? 'Nothing here' : 'Nothing is pending'} text={x.open.length ? 'Nobody has a task like this.' : 'Give out a task and it shows here until it is completed.'}>{!x.open.length && <Button kind="main" icon={Plus} onClick={() => give(who?.id)}>Give out a task</Button>}</Empty>}
    </Card></div>
}

/** What the open task shows on top: where it stands, and the button that comes next. */
function Stand({ row, reload }: { row: any; reload: () => void }) {
  const me = useUser(), mine = row.assignee_id === me.id, done = row.status === 'Done', given = !!row.created_by && row.created_by !== row.assignee_id, fresh = !done && given && !row.seen_at
  return <div className="tk-stand"><ol>{given && <li className={row.seen_at ? 'on' : ''}><Eye size={16} aria-hidden />{row.seen_at ? `Seen ${when(row.seen_at)}` : 'Not seen yet'}</li>}<li className={done ? 'on' : ''}><Check size={16} aria-hidden />{done ? `Completed ${when(row.done_at ?? row.updated_at)}` : 'Not completed yet'}</li></ol><TaskButtons t={{ id: row.id, title: row.title, done, mine, fresh }} onDone={reload} /></div>
}

export function Tasks({ id }: { id?: string }) {
  const [q, put] = useParams(), boss = runs(), table = boss && Object.keys(q).some((k) => k.startsWith('f.') || ['table', 'q', 'trash', 'view', 'sort'].includes(k))
  return table ? <Records resource="tasks" id={id} acts={<A className="btn" to={PAGE}>Back to Tasks</A>} extra={(row, reload) => <Stand row={row} reload={reload} />} /> : <Page id={id} q={q} put={put} boss={boss} />
}
function Page({ id, q, put, boss }: { id?: string; q: Record<string, string>; put: (o: Record<string, string | null>) => void; boss: boolean }) {
  usePage(boss ? 'Tasks' : 'My tasks', { resource: 'tasks', id })
  const d = useGet<any>('/api/tasks', 60), [give, setGive] = useState<{ to?: string } | null>(null), [row, setRow] = useState<any>(null), [, act] = useAct(), tabs: [string, string][] = boss ? [['', 'Everybody'], ['mine', 'My tasks'], ['done', 'Completed'], ['numbers', 'Statistics']] : [['', 'To do'], ['done', 'Completed'], ['numbers', 'Statistics']], tab = tabs.some((t) => t[0] === q.tab) ? q.tab! : ''
  const open = (x: string) => go(`${PAGE}/${x}${location.search}`, { keep: true }), change = (t: Task) => void act(async () => setRow((await api('GET', `/api/r/tasks/${t.id}`)).row))
  return <div className="page tk"><Head title={boss ? 'Tasks' : 'My tasks'} text={boss ? 'Give out tasks and see what everybody still has to do.' : 'What you were asked to do. Say you have seen it, then press Completed when it is done.'}><Button kind={boss ? 'main' : undefined} icon={Plus} onClick={() => setGive({})}>{boss ? 'Give out a task' : 'Add my own'}</Button></Head>
    <Load of={d}>{(x) => { const n: Sums = tab === '' && boss ? x.all : x.me, mine = (x.open as Task[]).filter((t) => t.mine); return <div className="stack">
      {tab === '' && boss ? <Figures items={[{ icon: ListChecks, label: 'Pending', value: num(n.open) }, { icon: AlarmClock, label: 'Late', value: num(n.late), to: `${PAGE}?show=late` }, { icon: Eye, label: 'Not seen yet', value: num(n.fresh), to: `${PAGE}?show=fresh` }, { icon: Check, label: 'Completed this week', value: num(n.week), to: `${PAGE}?tab=done` }]} /> : tab !== 'numbers' && !(tab === 'done' && boss) && <Figures items={own(x.me)} />}
      <div className="tools" style={{ marginBottom: 0 }}><Seg label="Parts of this page" value={tab} onChange={(v) => put({ tab: v || null, who: null, show: null })} options={tabs.map(([k, t]) => [k, k === 'mine' && x.me.open ? `${t} (${num(x.me.open)})` : t])} /></div>
      <div>{tab === 'numbers' ? <Numbers boss={boss} /> : tab === 'done' ? <History who={q.who} put={put} people={boss ? x.people : undefined} open={open} /> : boss && tab === '' ? <Team x={x} q={q} put={put} give={(to) => setGive({ to })} change={change} open={open} /> : <Mine rows={mine} open={open} />}</div>
      {boss && <p className="faint"><A className="link" to={`${PAGE}?table=1`}>Open as a table</A> to filter, download or bring back a deleted task.</p>}
    </div> }}</Load>
    {id && <Detail resource="tasks" id={id} onClose={() => { tasksChanged(); go(PAGE + location.search, { keep: true }) }} extra={(r, reload) => <Stand row={r} reload={reload} />} />}
    {give && <TaskForm preset={give.to ? { assignee_id: give.to } : undefined} onClose={() => setGive(null)} />}{row && <TaskForm row={row} onClose={() => setRow(null)} />}</div>
}
