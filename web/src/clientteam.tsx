// Who fits a client best and who can step in, and what we already know about a business from other data sheets.
import { useState } from 'react'
import { BookOpenCheck, BriefcaseBusiness, Check as Tick, FileText, Layers, TriangleAlert, UserPlus } from 'lucide-react'
import { api, can, num, stale, useAct, useGet, when } from './lib.ts'
import { A, Alert, Avatar, Button, Card, Empty, Load, Tag } from './ui.tsx'

/** On an open client: the assistant, the backup, and who fits best for the skills and the hours they need. */
export function ClientTeam({ row }: { row: any }) {
  const see = can('assistants', 2), edit = can('assistants', 3), d = useGet<any>(see && row.status !== 'Ended' ? `/api/clients/${row.id}/matches` : null), [all, setAll] = useState(false), [busy, act] = useAct()
  const again = () => { stale('/api/clients/', '/api/r/placements', '/api/r/clients', '/api/schedule', '/api/dashboard'); void d.reload() }
  if (!see || row.status === 'Ended') return null
  return <Card title="Who fits this client" acts={<span className="row wrap">{can('handbook', 1) && <A className="link row tight" to={`/ops/handbook/${row.id}`}><BookOpenCheck size={15} />Handbook</A>}{can('client_reports', 2) && <A className="link row tight" to={`/r/client_reports?f.client_id=${row.id}`}><FileText size={15} />Weekly reports</A>}</span>}><Load of={d}>{(x) => {
    const a = x.assignment, L = (all ? x.rows : x.rows.slice(0, 3)) as any[], role = (id: string) => (a?.staff_id === id ? 'Works for them' : a?.backup_id === id ? 'Backup' : !a && x.best?.id === id ? 'Best fit' : a && !a.backup_id && x.spare?.id === id ? 'Best backup' : null)
    const assign = (s: any) => act(async () => { const need = x.client; await api('POST', '/api/r/placements', { client_id: row.id, staff_id: s.id, status: 'Active', days: need.days, shift_start: need.from || undefined, shift_end: need.to || undefined, timezone: need.tz, ...(x.spare && x.spare.id !== s.id ? { backup_id: x.spare.id } : {}) }); again() }, `${s.name} is assigned`), backup = (s: any) => act(async () => { await api('PATCH', `/api/r/placements/${a.id}`, { backup_id: s.id }); again() }, `${s.name} is the backup`)
    return <div className="stack tight">{x.missing.length > 0 && <Alert tone="info">Fill in {x.missing.join(', ').replace(/,(?=[^,]*$)/, ' and')} on this client, and the choice gets better.</Alert>}{a && !a.backup_id && x.spare && <Alert tone="warn">No backup is set. If {x.current?.name ?? 'the assistant'} does not show up, nobody is ready to step in.</Alert>}
      {L.length ? <ul className="list fits">{L.map((s) => { const r = role(s.id); return <li key={s.id}><Avatar name={s.name} src={s.photo} /><div className="grow"><div className="row wrap" style={{ gap: 8 }}><A className="link" to={`/r/staff/${s.id}`}>{s.name}</A>{r && <Tag tone={r === 'Works for them' ? 'good' : 'info'}>{r}</Tag>}{s.clash && <Tag tone="bad">Busy then</Tag>}</div>{s.good.slice(0, 3).map((t: string) => <small key={t} className="fit-good"><Tick size={13} />{t}</small>)}{s.gaps.slice(0, 3).map((t: string) => <small key={t} className="fit-gap"><TriangleAlert size={13} />{t}</small>)}</div><div className="fit-end"><b title="How well they fit, out of 100">{num(s.score)}<small>of 100</small></b>{edit && !a && !s.clash && <Button size="small" icon={UserPlus} busy={busy} onClick={() => assign(s)}>Assign</Button>}{edit && a && a.staff_id !== s.id && a.backup_id !== s.id && !s.clash && <Button size="small" busy={busy} onClick={() => backup(s)}>Make backup</Button>}</div></li> })}</ul> : <Empty title="No assistants yet" text="Add your virtual assistants under Nigerian team." />}
      {x.rows.length > 3 && <button className="link" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${num(x.rows.length)}`}</button>}</div> }}</Load></Card>
}

/** The same number on other sheets, with what happened there. */
/** What they are hiring for, so the caller can open with it. */
export function HiringNote({ id }: { id: string }) { const d = useGet<any>(`/api/leads/${id}/hiring`), L = d.data?.ads ?? []; return L.length ? <p className="known-note"><BriefcaseBusiness size={16} /><span><b>They are hiring: {L.map((x: any) => x.title).join(', ')}.</b> <a className="link" href={L[0].url} target="_blank" rel="noopener noreferrer">See the job ad</a></span></p> : null }
export function AlsoOn({ rows }: { rows: any[] }) {
  return <div className="known-note"><Layers size={16} /><span><b>We know them from {rows.length === 1 ? 'another sheet' : `${num(rows.length)} other sheets`}.</b>{rows.map((r) => <small key={r.id}><A className="link" to={`/r/leads/${r.id}`}>{r.sheet ?? r.name}</A>: {r.do_not_call ? 'asked us not to call' : [r.last_outcome ?? (r.attempts ? 'called' : 'not called yet'), r.last_called_at && when(r.last_called_at)].filter(Boolean).join(', ')}{r.attempts > 1 && `, ${num(r.attempts)} calls`}</small>)}</span></div>
}
export function LeadAlso({ row }: { row: any }) { const d = useGet<any>(row.phone ? `/api/leads/${row.id}/also` : null); return <><HiringNote id={row.id} />{d.data?.rows.length ? <AlsoOn rows={d.data.rows} /> : null}</> }
