// Recordings and what the AI heard on them: attached files, the recordings of a proposal, and how far the reading is.
import { useRef, useState } from 'react'
import { FileAudio, Phone, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { api, can, clock, day, num, profileUrl, stale, useAct, useDebounced, useGet, when } from './lib.ts'
import { A, Alert, Button, Dialog, Drop, Empty, Figures, Icon, Load, SearchBox, Tag } from './ui.tsx'

const STATE: Record<string, [string, any]> = { waiting: ['Waiting to be read', 'idle'], working: ['Being read now', 'info'], failed: ['Not read yet', 'warn'], done: ['Read', 'good'] }
const State = ({ s }: { s?: string | null }) => (s && STATE[s] ? <Tag tone={STATE[s]![1]}>{STATE[s]![0]}</Tag> : null)
const busyState = (s?: string | null) => s === 'waiting' || s === 'working'
type Point = { point: string; quote: string; at: number | null }
function Points({ title, rows, jump }: { title: string; rows?: Point[]; jump?: (t: number) => void }) {
  if (!rows?.length) return null
  return <div><b>{title}</b><ul className="coach-list">{rows.map((p, i) => <li key={i}>{p.point}{p.quote && <small className="soft" style={{ display: 'block' }}>"{p.quote}" {p.at !== null && (jump ? <button className="link" onClick={() => jump(p.at!)}>{clock(p.at)}</button> : clock(p.at))}</small>}</li>)}</ul></div>
}
const TONE: Record<string, string> = { keen: 'Keen', interested: 'Interested', unsure: 'Unsure', cold: 'Cold' }
function Report({ ai, jump }: { ai: any; jump?: (t: number) => void }) {
  return <div className="stack tight">{ai.summary && <p>{ai.summary}</p>}<Points title="What they need" rows={ai.wants} jump={jump} /><Points title="Doubts" rows={ai.objections} jump={jump} /><Points title="Price and hours" rows={ai.money} jump={jump} /><Points title="Agreed" rows={ai.agreed} jump={jump} />{ai.nextStep && <p><b>Next step: </b>{ai.nextStep}</p>}{TONE[ai.tone] && <p><b>How they sounded: </b>{TONE[ai.tone]}</p>}<p className="faint">Written by {ai.by}. Check anything important against the recording.</p></div>
}
/** One attached recording: play it, read the report, open the words. Other files show nothing here. */
export function FileTalk({ f, edit, title }: { f: any; edit?: boolean; title?: boolean }) {
  const [slow, setSlow] = useState(0), d = useGet<any>(`/api/files/${f.id}/words`, slow), [open, setOpen] = useState(false), [busy, act] = useAct(), player = useRef<HTMLVideoElement & HTMLAudioElement>(null), x = d.data, video = /^video/.test(f.type), want = busyState(x?.state) ? 10 : 0; if (want !== slow && x) setSlow(want)
  const jump = (t: number) => { const p = player.current; if (p) { p.currentTime = Math.max(0, t - 1); void p.play().catch(() => undefined) } }, src = profileUrl(`/api/files/${f.id}`)
  if (video && x && !x.state) return null
  return <section className={`${title ? '' : 'card '}stack tight talk`} aria-label={f.name}>{(title || x?.state) && <div className="row wrap"><FileAudio size={18} className="soft" style={{ flex: 'none' }} /><b className="grow cut">{f.name}</b>{x?.seconds > 0 && <span className="soft">{clock(x.seconds)}</span>}<State s={x?.state} /></div>}
    {video ? <video ref={player} controls playsInline preload="none" src={src} style={{ width: '100%', maxHeight: 320 }} /> : <audio ref={player} controls preload="none" src={src} style={{ width: '100%' }} />}
    {busyState(x?.state) && <p className="soft" role="status">{x.job ?? 'It is written out and summed up automatically.'}</p>}
    {x?.note && <p className="soft">{x.note}{x.state === 'failed' && /credit|limit|key|reached/i.test(x.note) ? ' It is tried again automatically.' : ''}</p>}
    {x?.ai && <Report ai={x.ai} jump={jump} />}
    {x?.state && <div className="row wrap">{x.segments?.length > 0 && <Button size="small" onClick={() => setOpen(!open)}>{open ? 'Hide what was said' : 'What was said'}</Button>}{edit && ['done', 'failed'].includes(x.state) && <Button size="small" icon={RefreshCw} busy={busy} onClick={() => void act(async () => { await api('POST', `/api/files/${f.id}/words`); d.reload() }, 'It is being read again')}>Read it again</Button>}</div>}
    {open && <div className="talk-words">{x.segments.map((s: any, i: number) => <div key={i}>{x.segments[i - 1]?.speaker !== s.speaker && <b>{s.speaker}</b>}<button onClick={() => jump(s.start)}><span className="faint">{clock(s.start)}</span><span>{s.text}</span></button></div>)}</div>}
  </section>
}

// ---------- the recordings of a proposal ----------
function FindCall({ id, onAdd, onClose, busy }: { id: string; onAdd: (c: string) => void; onClose: () => void; busy: boolean }) {
  const [q, setQ] = useState(''), slow = useDebounced(q), d = useGet<any>(`/api/proposals/${id}/recordings/find?q=${encodeURIComponent(slow)}`)
  return <Dialog title="Find a recorded call" text="Search by business, person or phone number." onClose={onClose}><div className="stack"><SearchBox label="Search recorded calls" value={q} onChange={setQ} /><Load of={d}>{(x) => (x.rows.length ? <ul className="list">{x.rows.map((c: any) => <CallLine key={c.id} c={c} busy={busy} onAdd={() => onAdd(c.id)} />)}</ul> : <Empty title="No recorded call found" text="Try another name, or attach the recording as a file." />)}</Load></div></Dialog>
}
const CallLine = ({ c, busy, onAdd }: { c: any; busy: boolean; onAdd: () => void }) => <li><Phone size={18} className="soft" style={{ flex: 'none' }} /><span className="grow" style={{ minWidth: 0 }}>{c.title}<small>{when(c.started_at)}{c.seconds ? `, ${clock(c.seconds)}` : ''}{c.summary ? `. ${c.summary}` : ''}</small></span><Button size="small" icon={Plus} busy={busy} onClick={onAdd}>Attach</Button></li>
/** The audio of older calls stays with the phone company, which can refuse it. The words are kept in the app. */
function CallAudio({ src }: { src: string }) { const [bad, setBad] = useState(false); return bad ? <p className="soft" role="status">The phone company did not hand over the audio. What was said is still on the call: press its name above.</p> : <audio controls preload="none" src={src} style={{ width: '100%' }} onError={() => setBad(true)} /> }
export function ProposalRecordings({ row, reload }: { row: any; reload: () => void }) {
  const url = `/api/proposals/${row.id}/recordings`, d = useGet<any>(url, 30), [find, setFind] = useState(false), [busy, act] = useAct(), x = d.data; if (!x) return null
  const add = (callId: string) => act(async () => { await api('POST', url, { callId }); setFind(false); d.reload() }, 'Attached'), off = (c: string) => act(async () => { await api('DELETE', `${url}/${c}`); d.reload() }, 'Taken off. The call itself is still there'), upload = (files: File[]) => act(async () => { const b = new FormData(); files.forEach((f) => b.append('file', f)); await api('POST', `/api/r/proposals/${row.id}/files`, b); d.reload(); reload() }, 'Attached. It is being read')
  if (!x.edit && !x.calls.length && !x.files.length) return null
  return <section className="card stack"><div className="row wrap"><b className="grow">Call recordings<small className="soft" style={{ display: 'block', fontWeight: 400 }}>For your team only. The client never sees these.</small></b>{x.find && <Button size="small" icon={Plus} onClick={() => setFind(true)}>Find a call</Button>}</div>
    {x.calls.map((c: any) => <div key={c.id} className="talk stack tight"><div className="row wrap"><Phone size={18} className="soft" style={{ flex: 'none' }} />{c.locked ? <span className="grow">{c.title}<small className="soft" style={{ display: 'block' }}>{when(c.started_at)}. This call is not open to your account.</small></span> : <A className="grow cut" to={`/sales/calls/${c.id}`}><b>{c.title}</b><small className="soft" style={{ display: 'block' }}>{[c.user, when(c.started_at), c.seconds ? clock(c.seconds) : ''].filter(Boolean).join(', ')}</small></A>}<State s={c.state} />{x.edit && <Icon small icon={Trash2} label="Take off this proposal" onClick={() => void off(c.id)} />}</div>
      {c.src && <CallAudio src={profileUrl(c.src)} />}{c.summary && <p>{c.summary}</p>}{c.pain?.length > 0 && <p><b>What they need: </b>{c.pain.join('; ')}</p>}{c.objections?.length > 0 && <p><b>Doubts: </b>{c.objections.join('; ')}</p>}{c.nextStep && <p><b>Next step: </b>{c.nextStep}</p>}{!c.summary && c.note && <p className="soft">{c.note}</p>}</div>)}
    {x.files.map((f: any) => <FileTalk key={f.id} f={f} edit={x.edit} title />)}
    {x.suggest.length > 0 && <div><h3>Recorded calls with this business</h3><ul className="list">{x.suggest.map((c: any) => <CallLine key={c.id} c={c} busy={busy} onAdd={() => void add(c.id)} />)}</ul></div>}
    {x.edit && <Drop many accept="audio/*,video/mp4,video/quicktime,video/webm,.m4a,.mp3,.wav" busy={busy} title="Attach a recording" text="It is written out and summed up automatically" onFiles={(f) => void upload(f)} />}
    {find && <FindCall id={row.id} busy={busy} onAdd={(c) => void add(c)} onClose={() => setFind(false)} />}</section>
}

// ---------- how far the reading is, on the calls page ----------
export function RecordingNumbers() {
  const d = useGet<any>(can('calls', 1) ? '/api/recordings' : null, 60), x = d.data; if (!x?.total) return null
  return <div className="stack" style={{ marginBottom: 12 }}><Figures items={[{ label: 'Recorded calls', value: num(x.total) }, { label: 'Written out', value: num(x.words) }, { label: 'Read by the AI', value: num(x.read) }, ...(x.reading ? [{ label: 'Being read now', value: num(x.reading) }] : []), { label: 'Waiting for the AI', value: num(x.away) }, { label: 'Graded', value: num(x.scored) }, ...(x.attached ? [{ label: 'Attached recordings', value: num(x.attached) }] : [])]} />
    {x.away > 0 && <Alert tone="warn" acts={x.fix && <A className="btn small" to="/admin/connections">Open Connections</A>}>{num(x.away)} {x.away === 1 ? 'recording is' : 'recordings are'} waiting for the AI{x.why ? `: ${x.why}` : ''}. They are read automatically once it answers again.</Alert>}</div>
}
void day; void stale
