// The first-day guide for appointment setters: a checklist, everything worth knowing, and notes from the team. Always there to look something up.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { BookOpen, Check as Tick, Copy, NotebookPen, Pencil, Printer } from 'lucide-react'
import { api, copy, num, useAct, useGet, usePage, useParams, when } from './lib.ts'
import { A, Avatar, Button, Card, Dialog, Empty, Head, Icon, Load, SearchBox, Text, Wide } from './ui.tsx'
import { paper } from './setterstats.tsx'

/** **bold** and [links](/page) inside a line. */
function Inline({ t }: { t: string }) {
  const out: ReactNode[] = []; let last = 0, i = 0
  for (const m of t.matchAll(/\*\*(.+?)\*\*|\[([^\]]+)\]\((\/[^)\s]*)\)/g)) { if (m.index > last) out.push(t.slice(last, m.index)); out.push(m[1] ? <b key={i++}>{m[1]}</b> : <A key={i++} className="link" to={m[3]!}>{m[2]}</A>); last = m.index + m[0].length }
  return <>{out}{t.slice(last)}</>
}
export function Words({ body }: { body: string }) {
  const L = body.split(/\r?\n/), out: ReactNode[] = []
  for (let i = 0; i < L.length; i++) {
    const s = L[i]!.trim(); if (!s) continue; const run = (re: RegExp) => { const g: string[] = []; while (i < L.length && re.test(L[i]!.trim())) g.push(L[i++]!.trim().replace(re, '')); i--; return g }
    if (s.startsWith('## ')) out.push(<h3 key={i}>{s.slice(3)}</h3>)
    else if (/^- /.test(s)) { const k = i, g = run(/^- /); out.push(<ul key={k}>{g.map((x, n) => <li key={n}><Inline t={x} /></li>)}</ul>) }
    else if (/^\d+\. /.test(s)) { const k = i, g = run(/^\d+\. /); out.push(<ol key={k}>{g.map((x, n) => <li key={n}><Inline t={x} /></li>)}</ol>) }
    else if (/^> /.test(s)) { const k = i, g = run(/^> /); out.push(<blockquote key={k}>{g.map((x, n) => <p key={n}><Inline t={x} /></p>)}<Icon small icon={Copy} label="Copy these words" onClick={() => copy(g.join('\n').replaceAll('**', ''))} /></blockquote>) }
    else if (/^\|/.test(s)) { const k = i, g = run(/^\|/).map((x) => x.replace(/\|$/, '').split('|').map((c) => c.trim())), [head = [], ...rows] = g; out.push(<Wide key={k}><table><thead><tr>{head.map((c, n) => <th key={n}><Inline t={c} /></th>)}</tr></thead><tbody>{rows.map((r, n) => <tr key={n}>{r.map((c, y) => <td key={y}><Inline t={c} /></td>)}</tr>)}</tbody></table></Wide>) }
    else out.push(<p key={i}><Inline t={s} /></p>)
  }
  return <div className="guide-words">{out}</div>
}

export function Guide() {
  usePage('First-day guide'); const d = useGet<any>('/api/guide'), x = d.data, [q, put] = useParams(), [find, setFind] = useState(''), [edit, setEdit] = useState<any>(null), [notes, setNotes] = useState(false), [busy, act] = useAct()
  const L = useMemo(() => (x?.parts ?? []).filter((p: any) => !find.trim() || `${p.title} ${p.text} ${p.body}`.toLowerCase().includes(find.trim().toLowerCase())), [x, find]), groups = [...new Set(L.map((p: any) => p.group))] as string[], jump = (id: string) => { put({ part: id }); document.getElementById(`part-${id}`)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }) }
  useEffect(() => { if (x && q.part) document.getElementById(`part-${q.part}`)?.scrollIntoView({ block: 'start' }) }, [!!x])
  const done = x?.checks.filter((c: any) => c.done).length ?? 0
  return <div className="page wide guide"><style>{'@page { size: A4; margin: 14mm }'}</style><Head title="First-day guide" text="Everything a new appointment setter needs, in the order you need it. Come back any time to look something up.">{x?.canNote && <Button icon={NotebookPen} onClick={() => setNotes(true)}>Team notes</Button>}<Button icon={Printer} onClick={paper}>Print</Button></Head>
    <Load of={d}>{() => <div className="guide-lay"><nav className="guide-nav" aria-label="Parts of the guide"><SearchBox label="Search the guide" value={find} onChange={setFind} /><div className="guide-parts">{groups.map((g) => <div key={g}><b>{g}</b>{L.filter((p: any) => p.group === g).map((p: any) => <button key={p.id} type="button" aria-current={q.part === p.id ? 'true' : undefined} onClick={() => jump(p.id)}>{p.title}</button>)}</div>)}</div></nav>
      <div className="stack">
        {!find && <Card title="Your first-day checklist" acts={<b className="soft">{num(done)} of {num(x.checks.length)}</b>}><div className="bar" style={{ marginBottom: 12 }}><i style={{ transform: `scaleX(${done / x.checks.length})`, background: 'var(--c4)' }} /></div><ul className="list guide-checks">{x.checks.map((c: any) => <li key={c.id}><button type="button" className={`tick ${c.done ? 'on' : ''}`} role="checkbox" aria-checked={!!c.done} aria-label={c.text} disabled={busy} onClick={() => act(async () => d.put(await api('PUT', '/api/guide/done', { id: c.id, on: !c.done })))}>{c.done && <Tick size={15} />}</button><span className={`grow ${c.done ? 'faint' : ''}`}>{c.text}</span>{c.to && !c.done && <A className="link" to={c.to}>Open</A>}</li>)}</ul></Card>}
        {!find && x.notes.body && <Card title="Notes from your team" acts={x.canNote && <Icon small icon={Pencil} label="Change the notes" onClick={() => setNotes(true)} />}><Words body={x.notes.body} /><p className="faint" style={{ marginTop: 10 }}>{x.notes.by}, {when(x.notes.at)}</p></Card>}
        {!L.length && <Card><Empty icon={BookOpen} title="Nothing found" text="Try another word." /></Card>}
        {L.map((p: any) => <section key={p.id} id={`part-${p.id}`} className="card guide-part"><header><h2>{p.title}</h2>{x.canEdit && <Icon small icon={Pencil} label={`Change "${p.title}"`} onClick={() => setEdit(p)} />}<p>{p.text}</p></header><Words body={p.body} />{p.changed && <p className="faint" style={{ marginTop: 12 }}>Changed by {p.changed.by}, {when(p.changed.at)}</p>}</section>)}
        {!find && x.people.length > 0 && <Card className="no-print" title="How far everyone is" text="Only leaders and admins see this."><ul className="list">{x.people.map((p: any) => <li key={p.id}><Avatar size="small" name={p.name} src={p.avatar} /><span className="grow">{p.name}<small>{p.done === p.of ? 'Finished everything' : p.done ? `Next: ${p.left[0]}` : 'Not started'}{p.last && `. Last tick ${when(p.last)}`}</small></span><b>{num(p.done)} of {num(p.of)}</b></li>)}</ul></Card>}
      </div></div>}</Load>
    {edit && <Change p={edit} onClose={() => setEdit(null)} put={d.put} />}{notes && <Notes body={x.notes.body} onClose={() => setNotes(false)} put={d.put} />}</div>
}
const HOW = 'A line starting with "## " is a heading, "- " a point, "1. " a step and "> " words to say. **Two stars** make it bold.'
function Change({ p, onClose, put }: { p: any; onClose: () => void; put: (x: any) => void }) {
  const [title, setTitle] = useState(p.title), [body, setBody] = useState(p.raw ?? p.body), [busy, act] = useAct(), send = (o: any) => act(async () => { put(await api('PUT', '/api/guide/part', { id: p.id, ...o })); onClose() }, 'Saved')
  return <Dialog wide title="Change this part" onClose={onClose} foot={<>{p.changed && <Button busy={busy} onClick={() => send({ usual: true })}>Put back the original</Button>}<Button onClick={onClose}>Cancel</Button><Button kind="main" busy={busy} disabled={!title.trim() || !body.trim()} onClick={() => send({ title, body })}>Save</Button></>}><div className="stack"><Text label="Title" value={title} onChange={setTitle} /><label className="field"><span className="lab">Text</span><textarea className="in" rows={18} value={body} onChange={(e) => setBody(e.target.value)} /><small>{HOW} Words like {'{setter_pay}'} fill in by themselves.</small></label></div></Dialog>
}
function Notes({ body, onClose, put }: { body: string; onClose: () => void; put: (x: any) => void }) {
  const [v, setV] = useState(body), [busy, act] = useAct()
  return <Dialog wide title="Notes from your team" text="Every setter sees these at the top of the guide." onClose={onClose} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="main" busy={busy} onClick={() => act(async () => { put(await api('PUT', '/api/guide/notes', { body: v })); onClose() }, 'Saved')}>Save</Button></>}><label className="field"><span className="lab">Notes</span><textarea className="in" rows={12} value={v} onChange={(e) => setV(e.target.value)} placeholder={'- This week we call print shops in Texas\n- Ask for the owner by first name'} /><small>{HOW}</small></label></Dialog>
}
