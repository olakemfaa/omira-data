// Documents: the company's agreements, templates and proposals. Press Attach document, name it, attach the PDF or HTML file.
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Download, EllipsisVertical, FileText, FileUp, Paperclip, Pencil, Presentation, RotateCcw, Trash2, Users, X } from 'lucide-react'
import { ago, api, day, download, go, isAdmin, many, num, oops, profileUrl, size, stale, toast, useAct, useGet, useParams, usePage } from './lib.ts'
import { Alert, Avatar, Button, Card, Check, Confirm, Dialog, Empty, Figures, Head, Icon, Load, Menu, Period, SearchBox, Seg, Text } from './ui.tsx'
import { Bars, ChartCard, Stacked } from './charts.tsx'
import { DOC_KINDS, DOC_MB, docKind, isPage, type DocKind } from '../../shared/documents.ts'

const HERE = '/admin/documents', fresh = () => stale('/api/documents'), get = (id: string, version?: string) => download(`/api/documents/${id}/file${version ? `?version=${version}` : ''}`)
const MANY: Record<DocKind, string> = { Agreement: 'Agreements', Template: 'Templates', Proposal: 'Proposals', Other: 'Other' }
const DID: Record<string, string> = { added: 'attached it', changed: 'changed the name or type', replaced: 'replaced the file', removed: 'removed it', restored: 'brought it back', opened: 'opened it', downloaded: 'downloaded it' }
/** "2024_VA-agreement (1).pdf" reads as "2024 VA-agreement". */
const plain = (f: string) => f.replace(/\.(pdf|html?)$/i, '').replace(/_+/g, ' ').replace(/\s*\(\d+\)$/, '').replace(/\s+/g, ' ').trim().slice(0, 160)

function PdfBox({ file, onFile }: { file: File | null; onFile: (f: File | null) => void }) {
  const box = useRef<HTMLInputElement>(null), [over, setOver] = useState(false), pick = () => box.current?.click()
  const take = (f?: File) => { if (!f) return; if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name) && !isPage(f.name)) return toast('Only PDF and HTML files can be attached here. Save the document as one of those first.', { bad: true }); if (f.size > DOC_MB * 1048576) return toast(`Choose a file under ${DOC_MB} MB.`, { bad: true }); onFile(f) }
  return <div className={`slip ${over ? 'over' : ''} ${file ? 'has' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]) }}>
    <input ref={box} hidden type="file" accept="application/pdf,.pdf,text/html,.html,.htm" aria-label="The file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; take(f) }} />
    {file ? <><span className="doc-ico" aria-hidden><FileText size={24} /></span><span className="grow cut"><b className="cut" style={{ display: 'block' }}>{file.name}</b><small className="soft">{size(file.size)}</small></span><Button size="small" onClick={pick}>Change</Button></>
      : <button type="button" className="slip-ask" onClick={pick}><FileUp size={24} aria-hidden /><span><b>Attach the PDF or HTML file</b><small>Choose it, or drop it here</small></span></button>}
  </div>
}
function Kinds({ value, onChange }: { value: DocKind; onChange: (k: DocKind) => void }) { return <div className="field"><b className="label">Type</b><div className="chips" role="group" aria-label="Type">{DOC_KINDS.map((k) => <button key={k} type="button" className="chip" aria-pressed={value === k} onClick={() => onChange(k)}>{k}</button>)}</div></div> }

/** One box for a new document, for a new name or type, and for a new PDF. */
function Attach({ old, swap, onClose }: { old?: any; swap?: boolean; onClose: () => void }) {
  const [name, setName] = useState<string>(old?.name ?? ''), [kind, setKind] = useState<DocKind | null>(old?.kind ?? null), [file, setFile] = useState<File | null>(null), [busy, act] = useAct(), k = kind ?? docKind(name || (file ? file.name.replace(/[_-]+/g, ' ') : '')), ready = swap ? !!file : name.trim().length > 1 && (!!old || !!file)
  const save = () => act(async () => {
    if (old && !swap) await api('PATCH', `/api/documents/${old.id}`, { name, kind: k })
    else { const b = new FormData(); if (!swap) { b.append('name', name.trim()); b.append('kind', k) } b.append('file', file!); await api('POST', swap ? `/api/documents/${old.id}/file` : '/api/documents', b) }
    fresh(); onClose()
  }, swap ? 'File replaced' : old ? 'Saved' : 'Document attached')
  return <Dialog title={swap ? 'Replace the file' : old ? 'Change this document' : 'Attach document'} text={swap ? `For ${old.name}. The file it has now is kept under Earlier versions.` : undefined} onClose={() => { if (!busy) onClose() }} foot={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button kind="main" icon={old && !swap ? undefined : Paperclip} busy={busy} disabled={!ready} onClick={() => void save()}>{swap ? 'Replace' : old ? 'Save' : busy ? 'Attaching' : 'Attach'}</Button></>}>
    <form className="stack" onSubmit={(e) => { e.preventDefault(); if (ready && !busy) void save() }}>
      {!swap && <Text label="Document name" value={name} onChange={setName} maxLength={160} placeholder="Client service agreement" autoFocus={!old} />}
      {(!old || swap) && <PdfBox file={file} onFile={(f) => { setFile(f); if (f && !swap && !name.trim()) setName(plain(f.name)) }} />}
      {!swap && <Kinds value={k} onChange={setKind} />}
    </form></Dialog>
}

/** Who can see one document. Ticking somebody is all there is to it: the Documents page opens for them by itself. */
function Who({ doc, onClose }: { doc: any; onClose: () => void }) {
  const d = useGet<any>(`/api/documents/${doc.id}/people`), [now, setNow] = useState<Record<string, boolean>>({}), [find, setFind] = useState(''), [busy, act] = useAct(), R: any[] = d.data?.rows ?? [], on = (r: any) => now[r.id] ?? r.see, diff = R.filter((r) => on(r) !== r.see), f = find.trim().toLowerCase()
  const save = () => act(async () => { await api('PATCH', `/api/documents/${doc.id}/people`, { show: diff.filter(on).map((r) => r.id), hide: diff.filter((r) => !on(r)).map((r) => r.id) }); fresh(); stale('/api/team'); onClose() }, 'Saved')
  return <Dialog title="Who can see it" text={doc.name} onClose={() => { if (!busy) onClose() }} foot={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button kind="main" busy={busy} disabled={!diff.length} onClick={() => void save()}>Save</Button></>}>
    <Load of={d}>{() => R.length ? <div className="stack">
      {R.length > 8 && <SearchBox label="Find someone" value={find} onChange={setFind} />}
      <ul className="tick-list who-list">{R.filter((r) => !f || `${r.name} ${r.job ?? ''}`.toLowerCase().includes(f)).map((r) => <li key={r.id}><Check value={on(r)} disabled={r.lock || busy} onChange={(v) => setNow({ ...now, [r.id]: v })} label={<span className="who-name"><Avatar name={r.name} src={r.avatar} /><span>{r.name}<small>{r.every && on(r) ? 'Sees every document' : r.every ? 'Keeps every other document. New ones stay hidden until you tick them' : [r.job, r.see && r.edit && 'can also change it'].filter(Boolean).join(', ') || 'Team member'}</small></span></span>} /></li>)}</ul>
      <p className="soft">They find it under Admin, Documents. You always see every document.</p></div> : <p className="soft">Nobody else has an account yet.</p>}</Load></Dialog>
}

/** Present: the page alone on the whole screen. An iPhone cannot give a page the whole screen, so there it covers the app instead.
 *  The frame stays the same one throughout, so a slideshow keeps its place. */
function usePresent() {
  const stage = useRef<HTMLDivElement>(null), [on, setOn] = useState(false)
  const start = () => { setOn(true); void stage.current?.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => undefined); stage.current?.querySelector('iframe')?.focus() }
  const stop = () => { setOn(false); if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined) }
  useEffect(() => {
    if (!on) return
    // Escape, and the back button of an Android phone, end the presentation and leave the document open.
    const left = () => { if (!document.fullscreenElement) setOn(false) }, end = (e: Event) => { if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return; e.preventDefault(); e.stopImmediatePropagation(); stop() }
    document.addEventListener('fullscreenchange', left); addEventListener('keydown', end, true); addEventListener('cancel', end, true)
    return () => { document.removeEventListener('fullscreenchange', left); removeEventListener('keydown', end, true); removeEventListener('cancel', end, true) }
  }, [on])
  return { stage, on, start, stop }
}
function Reader({ id, edit, onClose, onChange, onSwap, onWho }: { onWho?: (d: any) => void; id: string; edit: boolean; onClose: () => void; onChange: (d: any) => void; onSwap: (d: any) => void }) {
  const d = useGet<any>(`/api/documents/${id}`), x = d.data, show = usePresent()
  useEffect(() => { void api('POST', `/api/documents/${id}/open`, {}).then(fresh).catch(() => undefined) }, [id])
  return <Dialog full title={x?.name ?? 'Document'} text={x && [x.kind, x.web ? 'web page' : x.pages && many(x.pages, 'page'), size(x.size), `added ${day(x.created_at)}${x.by ? ` by ${x.by}` : ''}`].filter(Boolean).join(', ')} onClose={onClose} foot={<><Button className="doc-close" onClick={onClose}>Close</Button>{edit && x && <><Button onClick={() => onChange(x)}>Change</Button><Button onClick={() => onSwap(x)}>Replace file</Button></>}{onWho && x && <Button icon={Users} onClick={() => onWho(x)}>Who can see it</Button>}{x?.here && <Button kind={x.web ? undefined : 'main'} icon={Download} onClick={() => get(id)}>Download</Button>}{x?.here && x.web && <Button className="doc-present" kind="main" icon={Presentation} onClick={show.start}>Present</Button>}</>}>
    <Load of={d}>{() => <div className="stack doc-read">
      {!x.here ? <Alert tone="bad">This file is missing from storage. Attach it again with Replace file.</Alert> : x.web ? <div ref={show.stage} className={`doc-stage ${show.on ? 'on' : ''}`}><iframe key={x.file} className="doc-web" title={x.name} allow="fullscreen" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" src={profileUrl(`/api/documents/${id}/view?v=${x.file}`)} />{show.on && <button type="button" className="doc-exit" onClick={show.stop}><X size={18} aria-hidden />Exit</button>}</div> : x.pages ? <div className="cv-pages">{Array.from({ length: x.pages }, (_, i) => <img key={x.file + i} src={profileUrl(`/api/documents/${id}/page/${i + 1}?v=${x.file}`)} alt={`Page ${i + 1} of ${x.pages}`} loading={i ? 'lazy' : 'eager'} />)}</div> : <Alert>This PDF is locked with a password, so its pages cannot be shown here. Download it to open it.</Alert>}
      {x.earlier.length > 0 && <Card title="Earlier versions"><ul className="list">{x.earlier.map((v: any) => <li key={v.id}><span className="grow cut">{v.name}<small>{day(v.created_at)}{v.by_name ? `, ${v.by_name}` : ''}, {size(v.size)}</small></span><Icon small icon={Download} label={`Download the version of ${day(v.created_at)}`} onClick={() => get(id, v.id)} /></li>)}</ul></Card>}
      <Card title="History"><ul className="list">{x.log.map((g: any, i: number) => <li key={i}><span className="grow">{g.name ?? 'Somebody'} {DID[g.what] ?? g.what}<small>{ago(g.at)}</small></span></li>)}</ul></Card>
    </div>}</Load></Dialog>
}

export function Documents({ id }: { id?: string }) {
  usePage('Documents'); const [q, put] = useParams(), per = q.period ?? '30', d = useGet<any>(`/api/documents?${new URLSearchParams({ period: per, from: q.from ?? '', to: q.to ?? '' })}`), [find, setFind] = useState(''), [kind, setKind] = useState('all'), [add, setAdd] = useState(false), [edit, setEdit] = useState<any>(null), [swap, setSwap] = useState<any>(null), [kill, setKill] = useState<any>(null), [end, setEnd] = useState<any>(null), [gone, setGone] = useState(false), [who, setWho] = useState<any>(null), [busy, act] = useAct(), may = !!d.data?.edit, boss = isAdmin()
  const back = (x: any) => api('POST', `/api/documents/${x.id}/restore`).then(() => { fresh(); toast(`${x.name} is back`) }, oops)
  return <div className="page wide"><Head title="Documents" text="Agreements, templates, proposals and other company papers, in one place.">{may && <Button kind="main" icon={Paperclip} onClick={() => setAdd(true)}>Attach document</Button>}</Head>
    <Load of={d}>{(x) => {
      const n = x.numbers, words = find.toLowerCase().split(/\s+/).filter(Boolean), L = x.rows.filter((r: any) => (kind === 'all' || r.kind === kind) && words.every((w) => `${r.name} ${r.kind} ${r.file_name}`.toLowerCase().includes(w)))
      return <div className="stack">
        <Card flush className="doc-card">{x.rows.length ? <>
          <div className="doc-bar">{x.rows.length > 5 && <SearchBox label="Find a document" value={find} onChange={setFind} />}<Seg label="Type" value={kind} options={[['all', `All ${num(n.total)}`], ...n.kinds.filter((k: any) => k.n).map((k: any) => [k.k, `${MANY[k.k as DocKind]} ${num(k.n)}`] as [string, string])]} onChange={setKind} /></div>
          <ul className="list sl-rows">{L.map((r: any) => <li key={r.id} className="doc-line"><button type="button" className="doc-open" onClick={() => go(`${HERE}/${r.id}`, { keep: true })}><span className="doc-ico" aria-hidden><FileText size={22} /></span><span className="grow"><b>{r.name}</b><small>{[r.kind, r.web ? 'Web page' : r.pages ? many(r.pages, 'page') : 'Locked with a password', size(r.size), `${r.updated_at === r.created_at ? 'added' : 'changed'} ${ago(r.updated_at)}`].join(', ')}</small></span></button>
            {boss && <Button size="small" className="doc-who" icon={Users} aria-label={`Who can see ${r.name}: ${r.seen ? many(r.seen, 'person', 'people') : 'only you'}`} title="Who can see it" onClick={() => setWho(r)}>{r.seen ? num(r.seen) : 'Only you'}</Button>}<Icon icon={Download} label={`Download ${r.name}`} onClick={() => { get(r.id); setTimeout(fresh, 1500) }} />{may && <Menu icon={EllipsisVertical} label={`More for ${r.name}`} items={[{ text: 'Change name or type', icon: Pencil, on: () => setEdit(r) }, { text: 'Replace the file', icon: FileUp, on: () => setSwap(r) }, { text: 'Remove', icon: Trash2, risk: true, on: () => setKill(r) }]} />}</li>)}{!L.length && <li className="hb-none soft">No document matches that.</li>}</ul></>
          : <Empty icon={FileText} title="No documents yet" text={x.some && !may ? 'They show here once an admin chooses one for you.' : may ? 'Press Attach document, give it a name and attach the PDF or HTML file.' : 'They show here once somebody attaches one.'}>{may && <Button kind="main" icon={Paperclip} onClick={() => setAdd(true)}>Attach document</Button>}</Empty>}</Card>
        {x.removed.length > 0 && <Card title={`Removed (${num(x.removed.length)})`} acts={<Button size="small" icon={ChevronDown} aria-expanded={gone} onClick={() => setGone(!gone)}>{gone ? 'Hide' : 'Show'}</Button>}>{gone && <ul className="list doc-gone">{x.removed.map((r: any) => <li key={r.id}><span className="grow">{r.name}<small>Removed {ago(r.at)}</small></span><Button size="small" icon={RotateCcw} busy={busy} onClick={() => void act(() => back(r))}>Bring back</Button>{boss && <Button size="small" icon={Trash2} aria-label={`Delete ${r.name} for good`} onClick={() => setEnd(r)}>Delete</Button>}</li>)}</ul>}</Card>}
        {(x.rows.length > 0 || x.removed.length > 0) && <><div className="row wrap doc-stats"><h2 className="grow">Statistics</h2><Period q={{ ...q, period: per }} put={put} /></div>
          <Figures items={[{ label: 'Documents', value: num(n.total), note: `${many(n.pages, 'page')}, ${size(n.size)}` }, { label: 'Added', value: num(n.added), note: n.label }, { label: 'Opened', value: num(n.opened), note: n.label }, { label: 'Downloaded', value: num(n.downloaded), note: n.label }]} />
          <div className="cols"><ChartCard className="s12" title="Opened and downloaded" head={['Day', 'Opened', 'Downloaded']} rows={n.days.map((y: any) => [day(y.day), y.opened, y.downloaded])}><Stacked keys={n.days.map((y: any) => day(y.day))} series={[{ name: 'Opened', values: n.days.map((y: any) => y.opened) }, { name: 'Downloaded', values: n.days.map((y: any) => y.downloaded) }]} /></ChartCard>
            <Card className="s6" title="By type"><Bars rows={n.kinds.map((k: any) => ({ k: MANY[k.k as DocKind], n: k.n }))} pct={false} /></Card><Card className="s6" title="Used the most">{n.used.length ? <Bars rows={n.used} pct={false} /> : <p className="soft">Nothing opened in this time.</p>}</Card></div></>}
      </div> }}</Load>
    {add && <Attach onClose={() => setAdd(false)} />}{edit && <Attach old={edit} onClose={() => setEdit(null)} />}{swap && <Attach old={swap} swap onClose={() => setSwap(null)} />}
    {id && <Reader key={id} id={id} edit={may} onClose={() => go(HERE, { keep: true })} onChange={setEdit} onSwap={setSwap} onWho={boss ? setWho : undefined} />}{who && <Who doc={who} onClose={() => setWho(null)} />}
    {end && <Confirm title={`Delete "${end.name}" for good?`} text="The document, its earlier versions and its history are deleted. You cannot bring it back." yes="Delete for good" onClose={() => setEnd(null)} onYes={async () => { try { await api('DELETE', `/api/documents/${end.id}/forever`); fresh(); toast('Deleted for good') } catch (e) { oops(e) } }} />}
    {kill && <Confirm title={`Remove "${kill.name}"?`} text={`You can bring it back from Removed on this page${boss ? ', or delete it there for good' : ''}.`} yes="Remove" onClose={() => setKill(null)} onYes={async () => { try { await api('DELETE', `/api/documents/${kill.id}`); fresh(); toast('Document removed', { undo: () => void back(kill) }) } catch (e) { oops(e) } }} />}
  </div>
}
