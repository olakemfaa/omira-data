// Tasks, kept simple. There are three permissions: no tasks, only their own, or everybody's.
// Somebody with their own sees what was given to them, says "I've seen it", and marks it as completed. Everybody's also gives tasks out and changes them.
import { z } from 'zod'
import './rules.ts' // First: it and crud.ts need each other, and only this order works.
import { denied, notFound } from './config.ts'
import { grantsFor, level, type Actor } from './auth.ts'
import { after, before, getRow, keepHistory, save } from './crud.ts'
import { all, count, insert, now, one, tx, update, uuid } from './db.ts'
import type { Route } from './http.ts'
import { notify } from './notify.ts'
import { DateTime, dayOf, period, today } from './time.ts'
import { inIcl } from './workspace-db.ts'
import { hasIcl } from './workspaces.ts'
import { byKey } from '../shared/schema.ts'

const R = byKey.tasks!
/** Sees, changes and gives out everybody's tasks. */
export const runsTasks = (a: Actor) => level(a, 'tasks') >= 4
const OPEN = "t.deleted_at IS NULL AND COALESCE(t.status,'')<>'Done'", DONE = "t.deleted_at IS NULL AND t.status='Done'", AT = 'COALESCE(t.done_at,t.updated_at)'
/** Given by somebody else and not acknowledged yet. What people add for themselves, and what the app adds, needs no answer. */
const UNSEEN = "t.seen_at IS NULL AND t.created_by IS NOT NULL AND t.created_by<>COALESCE(t.assignee_id,'')"
const FROM = `SELECT t.*, u.name who, COALESCE(u.avatar, s.photo) photo, g.name giver, c.name client, (SELECT business_name FROM leads WHERE id=t.lead_id) lead FROM tasks t LEFT JOIN users u ON u.id=t.assignee_id LEFT JOIN staff s ON s.user_id=u.id AND s.deleted_at IS NULL LEFT JOIN users g ON g.id=t.created_by LEFT JOIN clients c ON c.id=t.client_id`
const ORDER = `ORDER BY t.due_on IS NULL, t.due_on, CASE t.priority WHEN 'Urgent' THEN 0 WHEN 'High' THEN 1 WHEN 'Medium' THEN 2 ELSE 3 END, t.due_time IS NULL, t.due_time, t.created_at`
const shape = (a: Actor, d = today()) => (t: any) => {
  const done = t.status === 'Done', own = t.created_by === t.assignee_id
  return { id: t.id, title: t.title, details: t.details, assignee_id: t.assignee_id, who: t.who ?? null, photo: t.photo ?? null, by: own || !t.created_by ? null : t.giver ?? 'Somebody who left', own, auto: !t.created_by, due_on: t.due_on, due_time: t.due_time, priority: t.priority ?? 'Medium', repeat: t.repeat && t.repeat !== 'Never' ? t.repeat : null,
    client: t.client ?? null, lead: t.lead ?? null, done, late: !done && !!t.due_on && t.due_on < d, today: !done && t.due_on === d, fresh: !done && !t.seen_at && !!t.created_by && !own, seen_at: t.seen_at, done_at: done ? t.done_at ?? t.updated_at : null, onTime: done && t.due_on ? dayOf(t.done_at ?? t.updated_at) <= t.due_on : null, created_at: t.created_at, mine: t.assignee_id === a.userId }
}
/** Everybody who works here. Somebody whose tasks are turned off is shown too, but nothing can be given to them. */
function people() {
  return all("SELECT u.id, u.name, u.role, u.grants, COALESCE(u.avatar, s.photo) photo, s.job_title, s.badge FROM users u LEFT JOIN staff s ON s.user_id=u.id AND s.deleted_at IS NULL WHERE u.status='active' AND COALESCE(s.status,'')<>'Former' ORDER BY u.name COLLATE NOCASE").filter((u) => !inIcl() || hasIcl(u.id))
    .map((u) => ({ id: u.id as string, name: u.name as string, photo: u.photo ?? null, job: u.badge || u.job_title || null, off: grantsFor(u as any).tasks < 1 }))
}
/** The numbers on top: everybody's, or one person's. */
function numbers(who?: string) {
  const w = who ? ' AND t.assignee_id=?' : '', p = who ? [who] : [], n = (sql: string, ...x: any[]) => count(`SELECT COUNT(*) n FROM tasks t WHERE ${sql}${w}`, ...x, ...p)
  return { open: n(OPEN), late: n(`${OPEN} AND t.due_on<?`, today()), today: n(`${OPEN} AND t.due_on=?`, today()), fresh: n(`${OPEN} AND ${UNSEEN}`), week: n(`${DONE} AND ${AT}>=?`, period('week').from), done: n(DONE) }
}
/** How many tasks somebody has not answered yet, for the menu. */
export const freshTasks = (a: Actor) => (level(a, 'tasks') < 1 ? 0 : count(`SELECT COUNT(*) n FROM tasks t WHERE ${OPEN} AND ${UNSEEN} AND t.assignee_id=?`, a.userId))

before.tasks = (a, s, o) => {
  const t = now(), boss = runsTasks(a), same = (k: string) => (s[k] ?? null) === (o?.[k] ?? null)
  if (o && !boss && o.created_by !== a.userId && Object.keys(s).some((k) => k !== 'status' && !same(k))) throw denied('You can mark this task as completed. Only the person who gives out tasks can change it.')
  if (o && 'assignee_id' in s && !same('assignee_id')) s.seen_at = null
  if (s.status === 'Done' && o?.status !== 'Done') { s.done_at = t; s.seen_at = o?.seen_at ?? t } else if (s.status && s.status !== 'Done' && o?.status === 'Done') s.done_at = null
}
after.tasks = (a, r, o) => {
  if (r.assignee_id && r.assignee_id !== o?.assignee_id) notify(r.assignee_id, { title: o ? 'A task was passed to you' : 'New task', body: `${r.title}${r.due_on ? `, due ${DateTime.fromISO(r.due_on).toFormat('cccc, MMMM d')}` : ''}`, link: `/r/tasks/${r.id}`, kind: 'task', except: a.userId })
  if (r.status === 'Done' && o && o.status !== 'Done') {
    notify(r.created_by, { title: 'Task finished', body: `${a.name} finished "${r.title}".`, link: `/r/tasks/${r.id}`, kind: 'task', except: a.userId })
    if (r.repeat && r.repeat !== 'Never') {
      let d = DateTime.fromISO(r.due_on || today()); const step = () => { d = r.repeat === 'Every week' ? d.plus({ weeks: 1 }) : r.repeat === 'Every month' ? d.plus({ months: 1 }) : d.plus({ days: 1 }) }
      do step(); while (d.toISODate()! <= today() || (r.repeat === 'Every weekday' && d.weekday > 5))
      const id = uuid(); insert('tasks', { ...r, id, status: 'To do', due_on: d.toISODate(), done_at: null, next_id: null, created_at: now(), updated_at: now() }); update('tasks', r.id, { next_id: id })
    }
  }
  // Pressed by mistake: the next one of a repeating task, made a moment ago, goes away again.
  if (o?.status === 'Done' && r.status !== 'Done' && r.next_id) { const n = one("SELECT id FROM tasks WHERE id=? AND deleted_at IS NULL AND COALESCE(status,'')<>'Done'", r.next_id); if (n) update('tasks', n.id, { deleted_at: now(), updated_at: now() }); update('tasks', r.id, { next_id: null }) }
}

const Text = (n: number) => z.string().trim().max(n).nullish()
export function taskRoutes(route: Route) {
  const Mine = { needs: ['tasks', 1] as ['tasks', 1] }, Run = { needs: ['tasks', 4] as ['tasks', 4] }
  route('GET', '/api/tasks', Mine, (a, q) => {
    // The dashboard asks only for what the person has to do themselves, also when they run everybody's tasks.
    const boss = runsTasks(a) && !q.query.mine, open = all(`${FROM} WHERE ${OPEN}${boss ? '' : ' AND t.assignee_id=?'} ${ORDER} LIMIT 1000`, ...(boss ? [] : [a.userId])).map(shape(a)), me = numbers(a.userId)
    if (!boss) return { boss, day: today(), open, me }
    const P = people(), week = new Map(all(`SELECT t.assignee_id k, COUNT(*) n FROM tasks t WHERE ${DONE} AND ${AT}>=? GROUP BY t.assignee_id`, period('week').from).map((x) => [x.k, x.n as number]))
    return { boss, day: today(), open, me, all: numbers(), people: P.map((p) => { const L = open.filter((t) => t.assignee_id === p.id); return { ...p, open: L.length, late: L.filter((t) => t.late).length, fresh: L.filter((t) => t.fresh).length, week: week.get(p.id) ?? 0 } }).sort((x, y) => y.open - x.open || x.name.localeCompare(y.name)) }
  })
  route('GET', '/api/tasks/people', Run, () => ({ rows: people() }))
  route('GET', '/api/tasks/done', Mine, (a, q) => {
    const who = runsTasks(a) ? q.query.who : a.userId, text = (q.query.q ?? '').trim().slice(0, 100), size = 30, page = Math.max(1, Number(q.query.page) || 1)
    const w = `${DONE}${who ? ' AND t.assignee_id=?' : ''}${text ? ' AND (t.title LIKE ? OR t.details LIKE ?)' : ''}`, p = [...(who ? [who] : []), ...(text ? [`%${text}%`, `%${text}%`] : [])]
    return { rows: all(`${FROM} WHERE ${w} ORDER BY ${AT} DESC LIMIT ? OFFSET ?`, ...p, size, (page - 1) * size).map(shape(a)), total: count(`SELECT COUNT(*) n FROM tasks t WHERE ${w}`, ...p), page, size }
  })
  /** Every number about tasks for a number of days, for everybody or for one person. */
  route('GET', '/api/tasks/numbers', Mine, (a, q) => {
    const boss = runsTasks(a), who = boss ? q.query.who : a.userId, days = Math.min(365, Math.max(7, Number(q.query.days) || 30)), first = DateTime.fromISO(today()).minus({ days: days - 1 }), from = first.toUTC().toISO()!
    const w = who ? ' AND t.assignee_id=?' : '', p = who ? [who] : [], done = all(`${FROM} WHERE ${DONE} AND ${AT}>=?${w}`, from, ...p).map(shape(a)), given = all(`${FROM} WHERE t.deleted_at IS NULL AND t.created_at>=?${w}`, from, ...p), open = all(`${FROM} WHERE ${OPEN}${w}`, ...p).map(shape(a))
    const avg = (L: number[]) => (L.length ? Math.round(L.reduce((x, y) => x + y, 0) / L.length) : null), mins = (x: string, y: string) => Math.round((Date.parse(y) - Date.parse(x)) / 60_000)
    const sum = (D: typeof done, G: any[], O: typeof open) => { const J = D.filter((t) => t.onTime !== null); return { done: D.length, given: G.length, open: O.length, late: O.filter((t) => t.late).length, fresh: O.filter((t) => t.fresh).length, judged: J.length, onTime: J.length ? Math.round((J.filter((t) => t.onTime).length / J.length) * 100) : null, finishMin: avg(D.map((t) => mins(t.created_at, t.done_at))), seeMin: avg(G.filter((t) => t.seen_at && t.created_by && t.created_by !== t.assignee_id && t.seen_at >= t.created_at).map((t) => mins(t.created_at, t.seen_at))) } }
    const D = new Map<string, number>(), N = new Map<string, number>(); for (const t of done) { const k = dayOf(t.done_at); D.set(k, (D.get(k) ?? 0) + 1) } for (const t of given) { const k = dayOf(t.created_at); N.set(k, (N.get(k) ?? 0) + 1) }
    return { days, ...sum(done, given, open), line: Array.from({ length: days }, (_x, i) => { const day = first.plus({ days: i }).toISODate()!; return { day, done: D.get(day) ?? 0, given: N.get(day) ?? 0 } }), priority: ['Urgent', 'High', 'Medium', 'Low'].map((k) => ({ k, n: open.filter((t) => t.priority === k).length })),
      people: boss && !who ? people().map((x) => ({ id: x.id, name: x.name, photo: x.photo, ...sum(done.filter((t) => t.assignee_id === x.id), given.filter((t) => t.assignee_id === x.id), open.filter((t) => t.assignee_id === x.id)) })).filter((x) => x.done || x.given || x.open).sort((x, y) => y.done - x.done || y.open - x.open) : [] }
  })
  /** One task for several people becomes one task each, so everybody answers for their own. */
  route('POST', '/api/tasks', { ...Mine, about: 'Gave out a task', kind: 'tools', body: z.object({ title: z.string().trim().min(1, 'Write what needs to be done.').max(300), details: Text(20_000), people: z.array(z.string()).max(200).default([]), due_on: Text(10), due_time: Text(5), priority: Text(20), repeat: Text(20), client_id: Text(60), lead_id: Text(60) }) }, (a, q) => {
    const { people: to, ...b } = q.body, ids = [...new Set<string>(to.length ? to : [a.userId])]
    if (!runsTasks(a) && ids.some((id) => id !== a.userId)) throw denied('You can only add tasks for yourself.')
    const can = new Map(people().map((p) => [p.id, p])); for (const id of ids) { const p = can.get(id); if (!p) throw notFound('That team member'); if (p.off) throw denied(`${p.name} cannot see tasks. Turn Tasks on in Staff permissions first.`) }
    const rows = tx(() => ids.map((id) => save(a, R, { ...b, priority: b.priority || 'Medium', repeat: b.repeat || 'Never', assignee_id: id })))
    q.note({ target: b.title, detail: { people: ids.length }, link: `/r/tasks/${rows[0].id}` }); return { ids: rows.map((r: any) => r.id) }
  })
  route('POST', '/api/tasks/:id/seen', { ...Mine, about: 'Said they saw a task', kind: 'tools' }, (a, q) => {
    const r = getRow(a, R, q.params.id!); if (r.assignee_id !== a.userId) throw denied('Only the person the task is for can say they have seen it.')
    if (!r.seen_at) { update('tasks', r.id, { seen_at: now(), updated_at: now() }); keepHistory(a, 'tasks', r.id, 'seen', {}) } q.note({ target: r.title })
  })
}
