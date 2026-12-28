// From application to client in four steps. The same steps line sits on the application and on the profile, and the green button is always the next step.
import { useState } from 'react'
import { Check as Tick, ListPlus, UserCheck, UserRoundCheck } from 'lucide-react'
import { can, day, num, stale, toast, useAct, useGet, useParams } from './lib.ts'
import { A, Button } from './ui.tsx'
import { Assign } from './approved.tsx'
import { ToShortlist } from './shortlist.tsx'
import { approveNow } from './vaform.tsx'

const VAS = '/r/approved_vas', LISTS = '/team/shortlists'
/** What the shortlists say about somebody, in the shape the server gives it. */
export type OnList = { id: string; business: string; client_id: string | null; client_name: string | null; picked: boolean; step: string }

// ---------- the bar on top of the four pages ----------
export function PathBar({ at }: { at: 'applications' | 'approved' | 'shortlists' }) {
  const d = useGet<any>('/api/va-path/steps'), [q] = useParams(), here = at === 'approved' && q['f.status'] === 'With a client' ? 'client' : at, x = d.data; if (!x) return null
  const L = ([['applications', 'Applications', 'new', '/r/applicants'], ['approved', 'Approved VAs', 'ready', VAS], ['shortlists', 'VA shortlists', 'open', LISTS], ['client', 'With a client', 'placed', `${VAS}?f.status=${encodeURIComponent('With a client')}`]] as const).filter(([k]) => x[k] !== null); if (L.length < 2) return null
  return <nav className="path-bar" aria-label="From application to client"><ol>{L.map(([k, name, word, to]) => <li key={k}><A to={to} aria-current={k === here ? 'step' : undefined}><b>{name}</b><small>{num(x[k])} {word}</small></A></li>)}</ol></nav>
}

// ---------- where one person is, and the next step ----------
export function VaPath({ applicant, va, name, add, done }: { applicant?: string; va?: string; name: string; add?: () => void; done: () => void }) {
  const d = useGet<any>(`/api/va-path?${applicant ? `applicant=${applicant}` : `va=${va}`}`), x = d.data, [busy, act] = useAct(), [pick, setPick] = useState(false), [give, setGive] = useState(false); if (!x) return null
  const v = x.va, L: OnList[] = x.lists ?? [], open = v && v.status !== 'No longer available', wants = L.find((l) => l.picked), again = () => { stale('/api/va-path'); done() }
  const move = () => act(async () => { try { const n = await approveNow(applicant!); toast(`${n.name} is in Approved VAs now`); again() } catch (e) { if ((e as any).status !== 422 || !add) throw e; toast((e as Error).message, { bad: true }); add() } })
  const list = open && can('shortlists', 3), assign = open && can('approved_vas', 3) && can('assistants', 3), first = list && !L.length && !x.client
  const at = !v ? 1 : x.client ? 4 : L.length ? 3 : 2, steps: [string, any][] = [
    ['Applied', x.applied ? <>{day(x.applied.on)}{va && <>. <A className="link" to={`/r/applicants/${x.applied.id}`}>Open application</A></>}</> : 'Added by hand'],
    ['Approved', v ? <>{day(v.on)}{applicant && <>. <A className="link" to={`${VAS}/${v.id}`}>Open profile</A></>}</> : null],
    ['Shortlisted', L.length ? L.map((l) => <span key={l.id} className="path-list"><A className="link" to={`${LISTS}/${l.id}`}>{l.business}</A> {l.step}</span>) : null],
    ['With a client', x.client ? <>{can('clients', 1) ? <A className="link" to={`/r/clients/${x.client.id}`}>{x.client.name}</A> : x.client.name}{x.client.on && `, since ${day(x.client.on)}`}</> : null]]
  return <section className="card va-path" aria-label="Where they are"><ol>{steps.map(([t, more], i) => { const did = i === 0 || !!more; return <li key={t} data-s={did ? 'did' : i === at ? 'next' : 'later'} aria-current={i === at - 1 ? 'step' : undefined}><span className="path-dot" aria-hidden>{did ? <Tick size={13} strokeWidth={3} /> : i + 1}</span><span><b>{t}</b>{more && <small>{more}</small>}</span></li> })}</ol>
    {(!v ? !!applicant && can('approved_vas', 3) : list || assign) && <div className="path-acts">{!v ? <Button kind="main" icon={UserRoundCheck} busy={busy} onClick={() => void move()}>Move to Approved VAs</Button> : <>
      {list && first && <Button kind="main" icon={ListPlus} onClick={() => setPick(true)}>Put on a shortlist</Button>}
      {assign && <Button kind={first || x.client ? undefined : 'main'} icon={UserCheck} onClick={() => setGive(true)}>{x.client ? 'Assign to another client too' : wants ? `Assign to ${wants.business}` : 'Assign to a client'}</Button>}
      {list && !first && <Button icon={ListPlus} onClick={() => setPick(true)}>{L.length ? 'Put on another shortlist' : 'Put on a shortlist'}</Button>}</>}</div>}
    {pick && v && <ToShortlist va={v.id} name={v.name || name} onClose={() => { setPick(false); again() }} />}{give && v && <Assign v={v} lists={x.client ? [] : L} onClose={() => setGive(false)} done={again} />}</section>
}
