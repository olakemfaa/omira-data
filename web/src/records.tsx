import { useDraft, personalKey } from './drafts.tsx'
import { layout } from '../../shared/report.ts'
import { SavedViews } from './views.tsx'
// Every section that is a list of records: the table, the board, the calendar, the filters, the form and the detail panel.
// All of it is drawn from shared/schema.ts, so a field added there shows up here on its own.
import { sensitiveLabel, usePrivacy } from './privacy.tsx'
import { FileTalk } from './talks.tsx'
import { profileUrl } from './lib.ts'
import { EmailButton } from './outbox.tsx'
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, CalendarDays, ChartColumn, Check as Tick, Columns3, Copy, Download, Eye, File as FileIcon, Filter, History, LayoutGrid, LayoutList, Link2, MapPin, MessageSquare, MoreHorizontal, Paperclip, Pencil, Phone, Plus, RotateCcw, Send, SquareKanban, Trash2, X } from 'lucide-react'
import { COMPANY, KEPT, AGE_GROUPS, byKey, isSkills, REF_TABLES, TIMEZONES, type Field as F, type Resource } from '../../shared/schema.ts'
import { canPart, ago, api, can, cap, copy, day, download, get, go, isAdmin, isOwner, monthName, ngn, num, oops, qs, size, stale, time, toast, todayIso, useAct, useDebounced, useGet, useParams, usePage, useWide, usd, when } from './lib.ts'
import { Badge, A, Alert, Avatar, Button, Card, Check, Confirm, Control, Dialog, Drop, Empty, Field, Head, Icon, Load, Menu, Pages, Pick, Pop, RefPick, SearchBox, Seg, SkillPick, Stars, Tag, Text, Wide } from './ui.tsx'
import { CallButton } from './phone.tsx'
import { bothWhen, NowThere, When2, zoneHint } from './zones.tsx'
import { zoneName } from '../../shared/zones.ts'
import { Receipt, usePasted } from './receipt.tsx'
import { askNext, withReason } from './nextstep.tsx'
import { ApplicantInterviews, InterviewForm, InterviewPage } from './interviews.tsx'
import { VaForm } from './vaform.tsx'
import { TaskForm } from './tasks.tsx'
import { RateCell, Rated, RatingChips } from './rating.tsx'
import { ratingText } from '../../shared/rating.ts'
import { IntroVideo, toVideo } from './introvideo.tsx'
import { AnswerSheet, PersonSide, ReadPage, StepBar, useArrows, useSteps, type Steps } from './reader.tsx'
const HomePin = lazy(() => import('./homepin.tsx'))
const PlacePick = lazy(() => import('./placepick.tsx'))

/** The fields this person can see, in order. With a record, the ones that do not apply to it are left out (a virtual assistant has work details, office staff do not). */
export const fieldsOf = (r: Resource, row?: any) => r.fields.filter((f) => !f.hide && (!f.only || !row || row.kind === f.only) && (!f.need || (f.part ? canPart(f.part) : can(f.need, 2))))
/** Moments shared with somebody outside: they show in both time zones. */
const THEIRS = new Set(['due_at', 'starts_at', 'next_call_at', 'interview_at'])
/** On a phone, who it is with and when is on the card itself, never behind Details. */
const upFront = (f: { k: string }, of?: string) => THEIRS.has(f.k) || f.k === 'lead_id' || (of === 'staff_payments' && ['category', 'what_for', 'amount_ngn'].includes(f.k))
export function Show({ f, row, long }: { f: F; row: any; long?: boolean }): ReactNode {
  const hidden = usePrivacy()
  const v = row[f.k]; if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return null
  if (hidden && (['private','phone','email','usd','ngn','long'].includes(f.t) || sensitiveLabel.test(f.label)))
    return <span aria-label="Hidden for screen sharing">••••••</span>
  if (f.k === 'timezone' || f.k === 'work_zone') return zoneName(v); if (f.k === 'review') return <Rated v={Number(v)} />
  if (f.t === 'select') return f.opts && f.opts.length <= 14 && !['industry', 'department', 'timezone', 'service', 'payment_method', 'method', 'category', 'nature', 'direction', 'mode', 'kind', 'gender', 'experience', 'education', 'power', 'english', 'pay_period', 'region', 'repeat'].includes(f.k) ? <Tag v={v} /> : v
  if (f.t === 'ref' || f.t === 'user') { const n = row[f.k + '__name'] ?? 'Open'; return f.t === 'ref' && REF_TABLES[f.ref!] && can(REF_TABLES[f.ref!]!.module, 1) ? <A to={REF_TABLES[f.ref!]!.link + v} onClick={(e) => e.stopPropagation()}>{n}</A> : n }
  if (f.t === 'usd') return f.k === 'pay_usd' ? <span className="money">{usd(v)}</span> : usd(v); if (f.t === 'ngn') return f.k === 'pay_ngn' ? <span className="money">{ngn(v)}</span> : ngn(v); if (f.t === 'percent') return `${num(v)}%`; if (f.t === 'num' || f.t === 'int') return num(v); if (f.t === 'date') return day(v); if (f.t === 'datetime') return row.tz && THEIRS.has(f.k) ? <When2 at={v} tz={row.tz} /> : when(v); if (f.t === 'time') return time(v); if (f.t === 'month') return monthName(v); if (f.t === 'bool') return v ? 'Yes' : 'No'; if (f.t === 'rating') return <Stars value={Number(v)} size={15} />
  if (f.t === 'multi') return long ? <span className="chips">{v.map((x: string) => <Tag key={x} tone="idle">{x}</Tag>)}</span> : v.join(', ')
  if (f.t === 'phone' && f.k === 'phone' && ('business_name' in row || row.lead_id) && can('dialer', 3) && !row.do_not_call) return <span className="row"><CallButton leadId={'business_name' in row ? row.id : row.lead_id} number={v} title={row.business_name ?? row.lead_id__name} /><span style={{ whiteSpace: 'nowrap' }}>{v}</span></span>; if (f.t === 'phone') return <a href={`tel:${String(v).replace(/[^\d+]/g, '')}`} onClick={(e) => e.stopPropagation()}>{v}</a>; if (f.t === 'email') return <a href={`mailto:${v}`} onClick={(e) => e.stopPropagation()}>{v}</a>; if (f.t === 'url') return <a href={/^https?:/.test(v) ? v : `https://${v}`} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>{String(v).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a>
  return f.t === 'long' && long ? 'report_date' in row ? <ReportText text={String(v)} /> : <span className="pre">{v}</span> : v
}
/** A daily report with its headings and points, also when it was pasted as one long line. */
function ReportText({ text }: { text: string }) { return <div className="report-text">{layout(text).map((b, i) => b.kind === 'head' ? <h3 key={i}>{b.text}</h3> : b.kind === 'text' ? <p key={i} className="pre">{b.text}</p> : <ul key={i}>{b.items.map((x, n) => <li key={n}><span aria-hidden={x.mark === '•' || undefined}>{x.mark}</span><span>{x.label && <b>{x.label}: </b>}{x.text}</span></li>)}</ul>)}</div> }
export const titleOf = (r: Resource, row: any) => { if (r.key === 'daily_reports') return [row.user_id__name ?? 'Daily report', day(row.report_date)].filter(Boolean).join(', '); const f = r.fields.find((x) => x.k === r.title), v = row[r.title]; if (r.key === 'placements' && (row.staff_id__name || row.client_id__name)) return [row.staff_id__name, row.client_id__name].filter(Boolean).join(' at '); return f?.t === 'month' ? `${monthName(v)}${row.client_id__name ? `, ${row.client_id__name}` : row.staff_id__name ? `, ${row.staff_id__name}` : ''}` : v || row.staff_id__name || row.client_id__name || cap(r.one) }

// ---------- the form ----------
const start = (f: F) => (f.def === 'today' ? todayIso() : f.def === 'now' ? new Date().toISOString() : f.def === 'month' ? todayIso().slice(0, 7) : f.def === 'me' ? get().session!.user!.id : f.def)
/** Adds or changes one record. Required fields come first and the rest are one click away. */
type FormProps = { resource: string; row?: any; preset?: any; onClose: () => void; onSaved?: (row: any) => void; title?: string }
export const RecordForm = (p: FormProps) => (p.resource === 'interviews' ? <InterviewForm {...p} /> : p.resource === 'approved_vas' ? <VaForm {...p} /> : p.resource === 'tasks' ? <TaskForm {...p} /> : <PlainForm {...p} />)
function PlainForm({ resource, row, preset, onClose, onSaved, title }: FormProps) {
  const draft=useDraft(resource==='daily_reports'?'report:'+(row?.id||preset?.report_date||todayIso()):undefined)
  const r = byKey[resource]!, every = fieldsOf(r).filter((f) => !f.calc && !(resource === 'leads' && f.k === 'sheet_id' && !row && !preset?.sheet_id)), [v, setV] = useState<any>(() => { const o: any = { ...(row ?? {}) }; if (!row) for (const f of every) { const d = preset?.[f.k] ?? start(f); if (d !== undefined) o[f.k] = d } for (const k of Object.keys(preset ?? {})) if (k.endsWith('__name')) o[k] = preset[k]; if (!row && o.owner_id === undefined) delete o.owner_id; return {...o,...draft.initial} }), [busy, act] = useAct(), [more, setMore] = useState(!!row), touched = useRef(new Set<string>(Object.keys({...preset,...draft.initial}))), [ask, setAsk] = useState(false), [pdf, setPdf] = useState<File | null>(null), pdfIn = useRef<HTMLInputElement>(null), prop = resource === 'proposals', payment = resource === 'staff_payments' && !row, [shot, setShot] = useState<File | null>(null), [askShot, setAskShot] = useState(false); usePasted((f) => { if (payment) setShot(f) })
  // Money for company work is asked about in its own way: what it was for matters, the kind of pay does not.
  const pays = resource === 'staff_payments', firm = pays && v.category === COMPANY, asked = (f: F) => !pays || (f.k === 'category' ? !firm : f.k === 'spent_on' ? firm : f.k === 'what_for' ? firm || ['Project work', 'Refund of expenses', 'Other'].includes(v.category) || !!row?.what_for : true), kindOfPay = (k: string) => { if ((k === 'firm') !== firm) { touched.current.add('category'); setV((o: any) => ({ ...o, category: k === 'firm' ? COMPANY : 'Salary' })) } }
  const all = every.filter((f) => !f.only || v.kind === f.only), main = new Set(all.filter((f) => f.req || f.list || (preset && f.k in preset)).map((f) => f.k)); for (const f of all) if (f.t === 'long' && main.size < 10) main.add(f.k); const rest = all.filter((f) => !main.has(f.k)), L = more || rest.length < 3 ? all : all.filter((f) => main.has(f.k)), me = get().session!.user!
  const put = (f: F, x: any, name?: string) => { touched.current.add(f.k); draft.write({[f.k]:x}); setV((o: any) => ({ ...o, [f.k]: x, ...(name !== undefined ? { [f.k + '__name']: name } : {}) }))
    // Choosing the lead on a proposal fills in what the lead already knows: its name, address, town, state and ZIP.
    if (resource === 'proposals' && f.k === 'lead_id' && x) void api('GET', `/api/r/leads/${x}`).then((r: any) => { const l = r.row ?? r; setV((o: any) => { const m: any = {}; for (const [k, lk] of [['name', 'business_name'], ['address', 'address'], ['town', 'town'], ['state', 'state'], ['zip_code', 'zip_code'], ['phone', 'phone'], ['email', 'email'], ['contact_name', 'dm_name']]) if (!o[k!] && l?.[lk!]) { m[k!] = l[lk!]; touched.current.add(k!) } return { ...o, ...m } }) }, () => {})
    // A meeting or a callback is in the time zone of the business it is with.
    if (ZONED && f.k === 'lead_id' && x) void api('GET', `/api/r/leads/${x}`).then((r: any) => { const l = r.row ?? r; if (l?.state && l.tz) { touched.current.add('timezone'); setV((o: any) => ({ ...o, timezone: l.tz })) } }, () => {}) }, ZONED = resource === 'meetings' || resource === 'followups', abroad = resource !== 'staff' || (v.country && !/nigeria/i.test(v.country)), HOME = ['address', 'city', 'state'], dirty = () => touched.current.size > Object.keys(preset ?? {}).length || !!pdf || !!shot
  // A commission that was paid has a screenshot, so it is asked for before the payment is saved.
  const save = () => { if (payment && !shot && v.category === 'Commission') return setAskShot(true); return store() }
  const store = () => act(async () => { const body: any = {}; for (const f of all) if (row ? touched.current.has(f.k) : v[f.k] !== undefined) { let x = v[f.k]; if (f.t === 'multi' && Array.isArray(x)) x = x.map((s: string) => s.trim()).filter(Boolean); if (f.t === 'private' && String(x ?? '').startsWith('•')) continue; body[f.k] = x } if (!abroad && touched.current.has('pin') && v.lat && v.lon) body.pin = { lat: v.lat, lon: v.lon }; if (prop && touched.current.has('pin')) body.pin = v.lat != null && v.lon != null ? { lat: v.lat, lon: v.lon } : null; if (row) body._was = row.updated_at; const o = await api(row ? 'PATCH' : 'POST', `/api/r/${resource}${row ? `/${row.id}` : ''}`, body); if (prop && pdf && o.row?.id) { const d = new FormData(); d.append('file', pdf); await api('POST', `/api/r/proposals/${o.row.id}/files`, d); stale('/api/book/proposal-pdfs') } if (payment && shot && o.row?.id) { const d = new FormData(); d.append('file', shot); await api('POST', `/api/r/staff_payments/${o.row.id}/files`, d); stale('/api/payments/stats') } stale(`/api/r/${resource}`, '/api/dashboard', '/api/stats', '/api/money', '/api/schedule', '/api/clock', '/api/team-directory'); toast(row ? 'Saved' : `${cap(r.one)} added`); draft.clear(); onSaved?.(o.row); onClose() })
  return <><Dialog side title={title ?? (row ? `Change ${r.one}` : `Add ${r.one}`)} onClose={() => (dirty() ? setAsk(true) : onClose())} foot={<>{draft.hint}<Button onClick={() => (dirty() ? setAsk(true) : onClose())}>Cancel</Button><Button kind="main" busy={busy} onClick={save}>{row ? 'Save changes' : `Add ${r.one}`}</Button></>}>
    {pays && <div className="pay-whose"><b className="label">Whose money is it?</b><div className="out-how" role="group" aria-label="Whose money is it?"><button type="button" className="step-pick" aria-pressed={!firm} onClick={() => kindOfPay('own')}><b>Theirs</b><small>Salary, bonus or another payment to them</small></button><button type="button" className="step-pick" aria-pressed={firm} onClick={() => kindOfPay('firm')}><b>For company work</b><small>They buy or do something for the company with it</small></button></div>{firm && <p className="soft">It counts as a company cost, not as their pay. Do not add it to Expenses as well.</p>}</div>}
    <form className="grid2" onSubmit={(e) => { e.preventDefault(); void save() }}>{L.filter(asked).filter((f) => abroad || !HOME.includes(f.k) || f.k === 'city').map((f) => prop && f.k === 'address' ? <div key="place" className="field wide" style={{ gridColumn: '1 / -1' }}><b className="label">Address, for the Omira map</b><Suspense fallback={<p className="soft">One moment</p>}><PlacePick v={{ address: v.address ?? '', town: v.town ?? '', state: v.state ?? '', zip: v.zip_code ?? '', lat: v.lat ?? null, lon: v.lon ?? null }} hint={v.address ? [v.address, v.town, v.state].filter(Boolean).join(', ') : v.name && (v.town || v.state) ? [v.name, v.town, v.state].filter(Boolean).join(' ') : ''} onName={(n) => { if (!v.name) { touched.current.add('name'); setV((x: any) => ({ ...x, name: n })) } }} put={(o) => { const m: any = {}; for (const [k, x] of Object.entries(o)) { const kk = k === 'zip' ? 'zip_code' : k; if (k === 'lat' || k === 'lon') touched.current.add('pin'); else touched.current.add(kk); m[kk] = x } setV((x: any) => ({ ...x, ...m })) }} /></Suspense></div> : !abroad && f.k === 'city' ? <div key="home" className="field wide" style={{ gridColumn: '1 / -1' }}><Suspense fallback={<p className="soft">One moment</p>}><HomePin v={{ address: v.address ?? '', city: v.city ?? '', state: v.state ?? '', lat: v.lat ?? null, lon: v.lon ?? null }} put={(o) => { for (const k of Object.keys(o)) touched.current.add(k === 'lat' || k === 'lon' ? 'pin' : k); setV((x: any) => ({ ...x, ...o })) }} /></Suspense></div> : <Field key={f.k} label={pays && f.k === 'what_for' ? (firm ? 'What did we send it for?' : 'What was it for? (optional)') : f.label} need={(f.req || (firm && f.k === 'what_for' && !String(v.what_for ?? '').trim())) && !row} help={f.t === 'datetime' && THEIRS.has(f.k) ? zoneHint(v[f.k], ZONED ? v.timezone || (row?.tz ?? null) : row?.tz) : f.help} wide={f.wide || (pays && f.k === 'what_for') || f.t === 'long' || f.t === 'multi'}>{(id) => <Control id={id} f={pays && f.k === 'category' ? { ...f, opts: f.opts!.filter((o) => o !== COMPANY) } : f} value={v[f.k]} name={v[f.k + '__name'] ?? (f.t === 'user' && v[f.k] === me.id ? me.name : undefined)} onChange={(x, n) => put(f, x, n)} />}</Field>)}<button type="submit" hidden /></form>{payment && <div className="stack tight mt"><b className="label">Screenshot of the payment</b><Receipt paste file={shot} onFile={setShot} label="Attach the screenshot" />{v.category === 'Commission' && can('commissions', 3) && <Alert acts={<Button size="small" onClick={() => { onClose(); go('/sales/commissions') }}>Open Commissions</Button>}>Paying for held meetings? Pay it on the Commissions page. It marks the commissions paid and logs the payment here, so nothing is logged twice.</Alert>}</div>}{prop && <div className="field wide mt"><b className="label">Proposal PDF</b><input ref={pdfIn} type="file" accept="application/pdf,.pdf" className="sr" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f && !/\.pdf$/i.test(f.name)) { toast('Choose a PDF file.'); return } if (f) setPdf(f) }} /><div className="row wrap"><Button icon={Paperclip} onClick={() => pdfIn.current?.click()}>{pdf ? 'Choose a different PDF' : row ? 'Attach or replace the PDF' : 'Attach the PDF'}</Button>{pdf && <span className="row"><FileIcon size={16} />{pdf.name}<button type="button" className="link" onClick={() => setPdf(null)}>Remove</button></span>}</div><small className="soft">{pdf ? 'It is attached when you save.' : 'Optional. You can also attach it later from the proposal.'}</small></div>}
    {!more && rest.length >= 3 && <Button kind="plain" className="mt" icon={Plus} onClick={() => setMore(true)}>{`Add more details (${rest.length})`}</Button>}
  </Dialog>{askShot && <Dialog title="Attach the screenshot of this payment" text="Every commission keeps the screenshot of its payment." onClose={() => setAskShot(false)} foot={<><Button onClick={() => { setAskShot(false); void store() }}>Save without it</Button><Button kind="main" disabled={!shot} onClick={() => { setAskShot(false); void store() }}>Save payment</Button></>}><Receipt paste file={shot} onFile={setShot} /></Dialog>}{ask && <Confirm title="Leave without saving?" text="What you typed here will be lost." yes="Leave" onYes={()=>{draft.clear(); onClose()}} onClose={() => setAsk(false)} />}</>
}

// ---------- the detail panel ----------
const WORD: Record<string, string> = { added: 'Added', changed: 'Changed', deleted: 'Deleted', restored: 'Restored' }
export function Detail({ resource, id, onClose, extra, steps }: { steps?: Steps; resource: string; id: string; onClose: () => void; extra?: (row: any, reload: () => void) => ReactNode }) {
  const r = byKey[resource]!, d = useGet<any>(`/api/r/${resource}/${id}`), [edit, setEdit] = useState(false), app = resource === 'applicants', [tab, setTab] = useState(app ? 'answers' : 'about'), sent = useGet<any>(app ? `/api/applicants/${id}/application` : null), [kill, setKill] = useState(false), [say, setSay] = useState(''), [busy, act] = useAct(), [locked, setLocked] = useState<Record<string, string>>({}), row = d.data?.row, F = fieldsOf(r, row), [add, setAdd] = useState<{ resource: string; preset: any } | null>(null), [iv, setIv] = useState('')
  usePage(row ? `${titleOf(r, row)}` : cap(r.many), { resource, id }); const base = `/api/r/${resource}/${id}`, change = () => stale(`/api/r/${resource}`, '/api/dashboard', '/api/stats', ...(resource === 'staff' ? ['/api/team-directory'] : []))
  const upload = (files: File[]) => act(async () => { const f = new FormData(); files.forEach((x) => f.append('file', x)); await api('POST', `${base}/files`, f); d.reload() }, 'Attached'), setStatus = async (v: string) => { const o = await withReason(resource, { [r.status!]: v }); if (o) void act(async () => { await api('PATCH', base, { ...o, _was: row.updated_at }); change(); if (resource === 'meetings' && v === 'Held' && !row.next_step) askNext(row) }, 'Saved') }
  useEffect(() => { setEdit(false); setKill(false); setSay(''); setLocked({}); setIv('') }, [id]); useArrows(app && !edit && !kill && !add && !iv ? steps : undefined)
  const status = r.fields.find((f) => f.k === r.status), filled = F.filter((f) => (f.k !== r.title || resource === 'daily_reports') && f.k !== r.status && !(row && (row[f.k] === null || row[f.k] === undefined || row[f.k] === '' || (Array.isArray(row[f.k]) && !row[f.k].length)))), blank = F.filter((f) => row && !filled.includes(f) && f.k !== r.title && f.k !== r.status && !f.calc), files = d.data?.files ?? [], comments = d.data?.comments ?? [], talks = app ? (d.data?.related ?? []).find((x: any) => x.resource === 'interviews')?.total ?? 0 : 0, related = (d.data?.related ?? []).filter((x: any) => x.total && !(app && x.resource === 'interviews'))
  const tabs = <Seg label="Parts of this record" value={tab} onChange={setTab} options={[...(app ? [['answers', 'Application'], ['talks', `Interviews${talks ? ` (${num(talks)})` : ''}`]] as [string, string][] : []), ['about', 'Details'], ...(related.length ? [['linked', `Linked (${num(related.reduce((n: number, x: any) => n + x.total, 0))})`] as [string, string]] : []), ...(r.comments || comments.length ? [['talk', `Comments${comments.length ? ` (${comments.length})` : ''}`] as [string, string]] : []), ...(r.files || files.length ? [['files', `Files${files.length ? ` (${files.length})` : ''}`] as [string, string]] : []), ...(d.data?.history.length ? [['past', 'History'] as [string, string]] : [])]} />
  return <><Dialog side={!app} full={app} title={row ? resource === 'staff' ? <span className="row wrap" style={{ gap: 8 }}>{row.name}<Badge v={row.badge} userId={row.user_id} /></span> : titleOf(r, row) : cap(r.one)} text={app ? (row ? [row.position, sent.data?.at && `sent ${when(sent.data.at)}`].filter(Boolean).join(', ') : undefined) : row && r.sub && row[r.sub] && r.fields.find((f) => f.k === r.sub)?.t !== 'long' ? row[r.sub] : undefined} onClose={onClose} acts={<>{app && <StepBar steps={steps} />}{d.data && <>{d.data.canEdit && <Icon icon={Pencil} label="Change" onClick={() => setEdit(true)} />}<Menu icon={MoreHorizontal} label="More" items={[{ text: 'Copy link', icon: Link2, on: () => void copy(location.origin + `/r/${resource}/${id}`, 'Link copied') }, d.data.canDelete && { text: 'Delete', icon: Trash2, risk: true, on: () => setKill(true) }]} /></>}</>}>
    <Load of={d}>{() => { const top = <>
      {resource === 'leads' && !row.lead_at ? <Alert>{row.attempts ? `Called ${num(row.attempts)} ${row.attempts === 1 ? 'time' : 'times'}, not spoken to yet.` : 'Not called yet.'} This business is on a data sheet. It moves to Leads once somebody has spoken to them.</Alert> : status?.opts && !(resource === 'tasks' && extra) && <div className="row wrap">{d.data.canEdit && status.opts.length <= 14 ? <div style={{ width: 230 }}><Pick label={status.label} value={row[r.status!] ?? ''} options={status.opts} onChange={(v) => void setStatus(v)} /></div> : <Tag v={row[r.status!]} />}{row.age ? <span className="soft">{row.age} years old</span> : null}</div>}
      {resource === 'leads' && row.phone && !row.do_not_call && can('dialer', 3) && <div className="row wrap"><CallButton small={false} leadId={row.id} number={row.phone} title={row.business_name} /><b style={{ fontSize: 18 }}>{row.phone}</b></div>}{resource === 'leads' && row.email && !row.do_not_call && <div className="row wrap"><EmailButton small={false} leadId={row.id} email={row.email} title={row.business_name} /><span className="wrap-any">{row.email}</span></div>}{row.tz && ['leads', 'meetings', 'followups'].includes(resource) && (resource !== 'leads' || row.state) && <NowThere tz={row.tz} place={resource === 'leads' && row.town ? row.town : undefined} />}{extra?.(row, d.reload)}
      </>, parts = <>
      {tab === 'about' && <><dl className="facts">{filled.map((f) => <div key={f.k} data-q={f.k} className={f.wide || f.t === 'long' || f.t === 'multi' ? 'wide' : ''}><dt>{f.label}</dt><dd data-sensitive={f.t === 'private' || undefined}>{f.t === 'private' ? <span className="row">{locked[f.k] ?? row[f.k]}{(can(f.need ?? r.module, 4) || (f.part && (get().session!.user!.grants as any)['part:' + f.part] === 3)) && !locked[f.k] && <button className="link" onClick={() => act(async () => { const x = await api('GET', `${base}/private/${f.k}`); setLocked({ ...locked, [f.k]: x.value }); setTimeout(() => setLocked({}), 30_000) })}>Show</button>}</span> : <Show f={f} row={row} long />}</dd></div>)}</dl>
        {blank.length > 0 && d.data.canEdit && <p className="faint">Not filled in: {blank.slice(0, 8).map((f) => f.label.toLowerCase()).join(', ')}{blank.length > 8 ? ` and ${blank.length - 8} more` : ''}. <button className="link" onClick={() => setEdit(true)}>Fill in</button></p>}
        <p className="faint">Added {day(row.created_at)}{row.updated_at !== row.created_at && `, changed ${ago(row.updated_at)}`}{row.ip && `. Sent from ${row.ip}, ${row.place ?? 'unknown place'}, ${row.device ?? 'unknown device'}`}</p></>}
      {tab === 'linked' && related.map((x: any) => { const o = byKey[x.resource]!; return <Card key={x.resource + x.field} title={cap(o.many)} acts={<><A className="link" to={`/r/${x.resource}?f.${x.field}=${id}`}>{`See all ${num(x.total)}`}</A>{can(o.module, 3) && !o.fields.find((f) => f.k === x.field)?.calc && <Icon small icon={Plus} label={`Add ${o.one}`} onClick={() => setAdd({ resource: x.resource, preset: { [x.field]: id, [x.field + '__name']: titleOf(r, row) } })} />}</>}><div className="list">{x.rows.map((y: any) => <A key={y.id} to={`/r/${x.resource}/${y.id}`}><span className="grow cut">{titleOf(o, y)}<small>{o.date ? day(y[o.date]) : ago(y.created_at)}</small></span>{o.status && <Tag v={y[o.status]} />}</A>)}</div></Card> })}
      {tab === 'talk' && <>{comments.map((c: any) => <div key={c.id} className="row" style={{ alignItems: 'flex-start' }}><Avatar size="small" name={c.who} /><div className="grow"><b>{c.who}</b> <span className="faint">{ago(c.at)}</span><p className="pre">{c.body}</p></div></div>)}{!comments.length && <p className="soft">No comments yet.</p>}<form className="row" onSubmit={(e) => { e.preventDefault(); if (say.trim()) void act(async () => { await api('POST', `${base}/comments`, { body: say }); setSay(''); d.reload() }) }}><input className="in" aria-label="Write a comment" placeholder="Write a comment" value={say} onChange={(e) => setSay(e.target.value)} /><Button kind="main" icon={Send} type="submit" busy={busy} aria-label="Send" /></form></>}
      {tab === 'files' && <><ul className="list">{files.map((f: any) => <li key={f.id}><FileIcon size={18} className="soft" /><a className="grow cut" href={profileUrl(`/api/files/${f.id}`)} target="_blank" rel="noopener">{f.name}<small>{size(f.size)}{f.who && `, ${f.who}`}, {day(f.created_at)}</small></a><Icon small icon={Download} label="Download" onClick={() => download(`/api/files/${f.id}?download=1`)} />{d.data.canEdit && <Icon small icon={Trash2} label="Remove" onClick={() => act(async () => { await api('DELETE', `/api/files/${f.id}`); d.reload() }, 'Removed')} />}</li>)}</ul>{files.filter((f: any) => /^(audio|video)/.test(f.type)).map((f: any) => <FileTalk key={f.id} f={f} edit={d.data.canEdit} />)}{(d.data.canEdit || d.data.canAttach) && <Drop many busy={busy} onFiles={upload} title="Attach files" />}</>}
      {tab === 'past' && <ul className="list">{d.data.history.map((h: any, i: number) => <li key={i} style={{ alignItems: 'flex-start' }}><History size={16} className="soft" style={{ marginTop: 3 }} /><div className="grow"><b>{WORD[h.kind] ?? cap(h.kind)}</b> by {h.who}<small>{when(h.at)}</small>{Object.entries(h.changes as Record<string, [any, any]>).map(([k, c]) => { const f = r.fields.find((x) => x.k === k); if (!f || !Array.isArray(c)) return null; const s = (x: any) => (x === null || x === '' || x === undefined ? 'empty' : f.t === 'ref' || f.t === 'user' ? 'another' : f.t === 'bool' ? (x ? 'Yes' : 'No') : String(x).slice(0, 90)); return <small key={k}>{f.label}: {s(c[0])} to {s(c[1])}</small> })}</div></li>)}</ul>}
    </>; return app ? <ReadPage tabs={tabs} side={<PersonSide row={row} sent={sent.data} files={files} canEdit={d.data.canEdit} busy={busy} stages={status!.opts!} set={(o, said) => act(async () => { await api('PATCH', base, { ...o, _was: row.updated_at }); await d.reload(); change() }, said)} extra={extra?.(row, d.reload)} />}>{tab === 'answers' ? <Load of={sent}>{(x) => <>{x.film?.asked && x.film.edit && !x.answers[x.film.item] && <Alert><div className="row between wrap"><span><b>No intro video yet.</b> If they sent it to you, add it to their application.</span><Button size="small" onClick={toVideo}>Add intro video</Button></div></Alert>}<AnswerSheet key={id} x={x} files={files} apply film={x.film && <IntroVideo id={id} name={row.name} x={x} reload={() => { void sent.reload(); void d.reload() }} />} /></>}</Load> : tab === 'talks' ? <ApplicantInterviews person={row} canEdit={d.data.canEdit} open={setIv} add={() => setAdd({ resource: 'interviews', preset: { applicant_id: id, applicant_id__name: row.name } })} /> : <section className="card stack">{parts}</section>}</ReadPage> : <div className="stack">{top}{tabs}{parts}</div> }}</Load></Dialog>
    {edit && row && <RecordForm resource={resource} row={row} onClose={() => setEdit(false)} onSaved={() => d.reload()} />}{add && <RecordForm resource={add.resource} preset={add.preset} onClose={() => setAdd(null)} onSaved={() => d.reload()} />}{iv && <InterviewPage id={iv} onClose={() => { setIv(''); void d.reload() }} />}
    {kill && <Confirm title={`Delete this ${r.one}?`} text="It moves to Deleted, where it can be brought back." yes="Delete" onClose={() => setKill(false)} onYes={async () => { try { await api('DELETE', base); change(); toast(`${cap(r.one)} deleted`, { undo: () => void api('POST', `${base}/restore`).then(() => { change(); toast('Brought back') }, oops) }); onClose() } catch (e) { oops(e) } }} />}</>
}

// ---------- filters ----------
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const canFilter = (f: F) => ['select', 'multi', 'ref', 'user', 'bool', 'date', 'datetime', 'rating', 'usd', 'num', 'int'].includes(f.t) || ['city', 'state', 'position', 'town', 'industry', 'review_by'].includes(f.k)
export function filterText(r: Resource, k: string, v: string, names: Record<string, string>) {
  if (k === 'f.review' && ratingText(v)) return `Rating ${ratingText(v)}`; if (k === 'f.film') return 'No intro video yet'; if (k === 'f.gone') return 'From a removed form'; const [, key, op] = k.split('.'), f = r.fields.find((x) => x.k === key), l = key === 'age' ? 'Age' : key === 'born_month' ? 'Birthday in' : key === 'ans' ? 'Answer' : key === 'created_at' ? 'Added' : f?.label ?? key, val = key === 'born_month' ? MONTHS[Number(v) - 1] : v === 'me' ? 'me' : names[v] ?? (f?.t === 'ref' || f?.t === 'user' ? (v.startsWith('(') ? v : 'one record') : f?.t === 'date' ? day(v) : v.split('|').join(op === 'all' ? ' and ' : ' or '))
  return `${l}${op === 'gte' ? ' from' : op === 'lte' ? ' up to' : op === 'lt' ? ' before' : op === 'not' ? ' is not' : ''} ${v === '(empty)' ? 'is empty' : v === '(filled)' ? 'is filled in' : val}`
}
const names: Record<string, string> = {}
function Filters({ r, q, put, close }: { r: Resource; q: Record<string, string>; put: (o: Record<string, string | null>) => void; close: () => void }) {
  const L = fieldsOf(r).filter((f) => canFilter(f) && f.k !== r.status), born = r.fields.some((f) => f.k === 'birthday'); const forms = useGet<any>(r.key === 'applicants' ? '/api/stats/applicants?period=all' : null)
  const pair = (k: string, label: string, type: string) => <Field key={k} label={label}>{(id) => <div className="row"><input id={id} className="in small" type={type} placeholder="From" aria-label={`${label} from`} value={q[`f.${k}.gte`] ?? ''} onChange={(e) => put({ [`f.${k}.gte`]: e.target.value || null })} /><input className="in small" type={type} placeholder="To" aria-label={`${label} to`} value={q[`f.${k}.lte`] ?? ''} onChange={(e) => put({ [`f.${k}.lte`]: e.target.value || null })} /></div>}</Field>
  return <Dialog side title={`Filter ${r.many}`} onClose={close} foot={<><Button onClick={() => put(Object.fromEntries(Object.keys(q).filter((k) => k.startsWith('f.')).map((k) => [k, null])))}>Clear all</Button><Button kind="main" onClick={close}>Show results</Button></>}><div className="stack">
    {born && <><Field label="Age">{() => <div className="stack tight"><div className="chips">{AGE_GROUPS.filter(([g]) => r.key !== 'x' && g).map(([g, a, z]) => { const on = q['f.age.gte'] === String(a) && q['f.age.lte'] === String(z); return <button key={g} className="chip" aria-pressed={on} onClick={() => put(on ? { 'f.age.gte': null, 'f.age.lte': null } : { 'f.age.gte': String(a), 'f.age.lte': String(z) })}>{g}</button> })}</div></div>}</Field>{pair('age', 'Exact age range', 'number')}<Field label="Birthday month">{(id) => <Pick id={id} any="Any month" value={q['f.born_month'] ?? ''} options={MONTHS.map((m, i) => [String(i + 1), m])} onChange={(v) => put({ 'f.born_month': v || null })} />}</Field></>}
    {L.map((f) => { const k = `f.${f.k}`, v = q[k] ?? ''; if (f.k === 'review') return <Field key={f.k} label={f.label}>{() => <RatingChips value={v} onChange={(x) => put({ [k]: x })} />}</Field>; if (f.t === 'select' || f.t === 'multi') { const at = v ? v.split('|') : [], inn = q[`${k}.in`]?.split('|') ?? at, use = f.t === 'multi' ? k : `${k}.in`; if (!f.opts) return null; if (isSkills(f)) { const every = q[k + '.all']?.split('|'); return <Field key={f.k} label={f.label}>{() => <SkillPick opts={f.opts} value={every ?? at} onChange={(n) => put(every ? { [k + '.all']: n.join('|') || null } : { [k]: n.join('|') || null })} />}</Field> } return <Field key={f.k} label={f.label}>{() => <div className="chips">{f.opts!.map((o) => <button key={o} className="chip" aria-pressed={inn.includes(o)} onClick={() => { const n = inn.includes(o) ? inn.filter((x) => x !== o) : [...inn, o]; put({ [k]: null, [use]: n.join('|') || null }) }}>{o}</button>)}</div>}</Field> }
      if (f.t === 'ref' || f.t === 'user') return <Field key={f.k} label={f.label}>{(id) => <RefPick id={id} of={f.t === 'user' ? 'users' : f.ref!} any="Anyone" value={v || null} name={names[v]} onChange={(x, n) => { if (x) names[x] = n; put({ [k]: x }) }} />}</Field>
      if (f.t === 'bool') return <Field key={f.k} label={f.label}>{(id) => <Pick id={id} any="Either" value={v} options={['Yes', 'No']} onChange={(x) => put({ [k]: x || null })} />}</Field>; if (f.t === 'date' || f.t === 'datetime') return pair(f.k, f.label, 'date'); if (f.t === 'text') return <Text key={f.k} label={f.label} value={q[`${k}.has`] ?? ''} onChange={(x) => put({ [`${k}.has`]: x || null })} />; return pair(f.k, f.label, 'number') })}
    {pair('created_at', 'Added between', 'date')}
    {forms.data?.dims.filter((d: any) => d.key.startsWith('form:')).map((d: any) => <Field key={d.key} label={d.label} help="From the application form">{(id) => <Pick id={id} any="Any answer" value={q[`f.${d.filter}`] ?? ''} options={d.rows.map((x: any) => x.k)} onChange={(x) => put({ [`f.${d.filter}`]: x || null })} />}</Field>)}
  </div></Dialog>
}

// ---------- the page ----------
const cols = (key: string) => { try { return JSON.parse(localStorage.getItem(personalKey('cols.' + key)) ?? 'null') as string[] | null } catch { return null } }
export function Records({ resource, id, title, text, acts, head, fixed, extra, defaults, column, foot, card, bar }: { /** Shows the records as cards first, with the table one press away. */ card?: (row: any, open: () => void) => ReactNode; /** Filters that are always in view. */ bar?: (q: Record<string, string>, put: (o: Record<string, string | null>) => void) => ReactNode; /** One more column, drawn by the page. */ column?: { label: string; cell: (row: any) => ReactNode }; foot?: ReactNode; resource: string; id?: string; title?: string; text?: ReactNode; acts?: ReactNode; head?: ReactNode; fixed?: Record<string, string>; extra?: (row: any, reload: () => void) => ReactNode; defaults?: Record<string, string> }) {
  const r = byKey[resource]!, [q0, put] = useParams(), q = { ...(Object.keys(q0).some((k) => k.startsWith('f.') || k === 'q' || k === 'all') ? {} : defaults ?? {}), ...q0 }, wide = useWide(760), all = fieldsOf(r), [add, setAdd] = useState(q0.add === '1'), [filter, setFilter] = useState(false), [sel, setSel] = useState<Set<string>>(new Set()), [bulk, setBulk] = useState(''), [busy, act] = useAct(), [show, setShow] = useState<string[]>(() => cols(resource) ?? all.filter((f) => f.list).map((f) => f.k)), [find, setFind] = useState(q.q ?? ''), slow = useDebounced(find, 250), trash = q.trash === '1', view = trash ? 'list' : q.view ?? (r.board && wide && resource !== 'applicants' && resource !== 'tasks' ? 'board' : card ? 'cards' : 'list'), path = location.pathname.replace(/\/[^/]*$/, (m) => (id ? '' : m))
  usePage(title ?? cap(r.many), { resource }); useEffect(()=>setFind(q0.q||''),[q0.q]); useEffect(() => { if (slow !== (q0.q ?? '')) put({ q: slow || null, page: null }) }, [slow]); useEffect(() => { setSel(new Set()) }, [JSON.stringify(q0), resource])
  const filters = Object.fromEntries(Object.entries(q).filter(([k]) => k.startsWith('f.') || k === 'q' || k === 'sort' || k === 'trash')), api0 = `/api/r/${resource}${qs({ ...filters, ...fixed, page: view === 'list' || view === 'cards' ? q.page : undefined, size: view === 'list' ? 50 : view === 'cards' ? 48 : 200 })}`, d = useGet<any>(api0), edit = can(r.module, 3) || (get().session!.user!.grants[r.module] === 1 && !KEPT.includes(r.key)), setF = (o: Record<string, string | null>) => put({ ...o, page: null, ...(defaults && !Object.keys(q0).some((k) => k.startsWith('f.')) ? { all: '1' } : {}) }), status = r.fields.find((f) => f.k === r.status), at = q[`f.${r.status}`] ?? q[`f.${r.status}.in`] ?? '', on = Object.entries(q).filter(([k]) => k.startsWith('f.') && !k.startsWith(`f.${r.status}`)), C = show.map((k) => all.find((f) => f.k === k)).filter((f): f is F => !!f), sort = q.sort ?? r.sort ?? '-created_at', open = (x: string) => go(`/r/${resource}/${x}${location.search}`, { keep: true }), shut = () => go((fixed || title ? path : `/r/${resource}`) + location.search, { keep: true })
  const steps = useSteps({ on: resource === 'applicants' && !!id, rows: d.data?.rows ?? [], id, page: d.data?.page ?? 1, size: d.data?.size ?? 50, total: d.data?.total ?? 0, more: view === 'list', open: (x, p) => { const n = new URLSearchParams(location.search); if (p) n.set('page', String(p)); go(`/r/${resource}/${x}${n.size ? '?' + n : ''}`, { keep: true, replace: true }) }, read: async (p) => (await api('GET', api0.replace(/([?&])page=\d+&?/, '$1') + `&page=${p}`)).rows })
  const rows: any[] = d.data?.rows ?? [], money = (f: F) => ['usd', 'ngn', 'num', 'int', 'percent'].includes(f.t) && f.k !== 'review', setSort = (k: string) => put({ sort: sort === k ? '-' + k : k, page: null }), dates = r.date && ['date', 'datetime'].includes(r.fields.find((f) => f.k === r.date)?.t ?? '')
  const many = async (o0: any, said: string) => { const o = o0.set ? { ...o0, set: await withReason(resource, o0.set) } : o0; if (o0.set && !o.set) return; return act(async () => { await api('POST', `/api/r/${resource}/bulk`, { ids: [...sel], ...o }); stale('/api/r/', '/api/dashboard', '/api/stats'); setSel(new Set()); setBulk('') }, said) }
  return <div className="page records"><Head title={title ?? cap(r.many)} text={text}>{acts}{resource==='leads'&&can('leads')&&<A className="btn" to="/sales/desk">Filter by call answers</A>}{resource==='proposals'&&<A className="btn" to="/sales/pitch">Send & track</A>}{can('stats', 1) && resource !== 'staff_payments' && <Button className="stats-btn" aria-label="Statistics" icon={ChartColumn} onClick={() => go(`/stats/${resource}${qs(Object.fromEntries(Object.entries(filters).filter(([k]) => k.startsWith('f.'))))}`)}><span className="hide-s">Statistics</span></Button>}<Menu icon={MoreHorizontal} label="More" items={[can(r.module, 4) && { text: 'Download as a spreadsheet', icon: Download, on: () => download(`/api/r/${resource}/export.csv${qs(filters)}`) }, { text: 'Choose columns', icon: Columns3, on: () => setBulk('cols') }, can(r.module, 3) && { text: trash ? 'Leave deleted records' : 'Show deleted records', icon: Trash2, on: () => put({ trash: trash ? null : '1', page: null }) }]} />{edit && !trash && <Button kind="main" icon={Plus} onClick={() => setAdd(true)}>{card ? <span>Add<span className="hide-s">{` ${r.one}`}</span></span> : `Add ${r.one}`}</Button>}</Head>
    {head}{trash && <div style={{ marginBottom: 12 }}><Alert acts={<Button size="small" onClick={() => put({ trash: null })}>Go back</Button>}>These records were deleted. Open the menu on a row to bring one back.</Alert></div>}
    <div className="tools list-tools">{!id && <SavedViews key={path} scope={path} columns={show} loaded={!!d.data} apply={cols=>{setShow(cols);localStorage.setItem(personalKey('cols.' + resource),JSON.stringify(cols))}}/>}<SearchBox value={find} onChange={setFind} label={`Search ${r.many}`} /><Button icon={Filter} onClick={() => setFilter(true)} on={on.length > 0} aria-label={on.length ? `Filters, ${on.length} on` : 'Filter'}><span className="hide-s">{on.length ? `Filters (${on.length})` : 'Filter'}</span>{on.length > 0 && <span className="only-s">{on.length}</span>}</Button>{(r.board || dates || card) && !trash && <Seg label="View" value={view} onChange={(v) => put({ view: v, page: null })} options={[...(card ? [['cards', <><LayoutGrid size={16} /><span className="hide-s">Cards</span></>] as [string, ReactNode]] : []), ['list', <><LayoutList size={16} /><span className="hide-s">List</span></>], ...(r.board ? [['board', <><SquareKanban size={16} /><span className="hide-s">Board</span></>] as [string, ReactNode]] : []), ...(dates ? [['calendar', <><CalendarDays size={16} /><span className="hide-s">Calendar</span></>] as [string, ReactNode]] : [])]} />}</div>
    {status?.opts && view !== 'board' && !trash && <div className="chips status-chips" style={{ marginBottom: 12 }}><button className="chip" aria-pressed={!at && !q[`f.${r.status}.not`]} onClick={() => setF({ [`f.${r.status}`]: null, [`f.${r.status}.in`]: null, [`f.${r.status}.not`]: null })}>All</button>{status.opts.filter((o) => d.data?.counts?.[o] || at === o).map((o) => <button key={o} className="chip" aria-pressed={at.split('|').includes(o)} onClick={() => setF({ [`f.${r.status}`]: at === o ? null : o, [`f.${r.status}.in`]: null, [`f.${r.status}.not`]: null })}>{o} <span style={{ opacity: .7 }}>{num(d.data?.counts?.[o] ?? 0)}</span></button>)}</div>}
    {!trash && bar?.(q, setF)}
    {(on.length > 0 || q[`f.${r.status}.not`]) && <div className="chips" style={{ marginBottom: 12 }}>{Object.entries(q).filter(([k]) => k.startsWith('f.') && (!k.startsWith(`f.${r.status}`) || k.endsWith('.not'))).map(([k, v]) => <span key={k} className="chip">{filterText(r, k, v, names)}<button aria-label="Remove this filter" onClick={() => setF({ [k]: null })}><X size={14} /></button></span>)}</div>}
    {view === 'board' && <Board r={r} field={r.board!} rows={rows} counts={d.data?.counts} open={open} edit={edit} reload={d.reload} loading={d.loading} />}{view === 'calendar' && <MonthView r={r} fixed={{ ...filters, ...fixed }} open={open} add={edit ? (x) => { setAdd(true); preset.current = { [r.date!]: x } } : undefined} />}
    {(view === 'list' || view === 'cards') && <Load of={d}>{() => !rows.length ? <Card><Empty title={Object.keys(filters).some((k) => k !== 'sort') ? 'Nothing matches' : `No ${r.many} yet`} text={Object.keys(filters).some((k) => k !== 'sort') ? 'Change the search or the filters to see more.' : resource === 'staff_payments' && !edit ? 'When you are paid, it shows here.' : r.empty}>{Object.keys(filters).some((k) => k !== 'sort') ? <Button onClick={() => { setFind(''); go(location.pathname) }}>Clear everything</Button> : edit && <Button kind="main" icon={Plus} onClick={() => setAdd(true)}>{`Add ${r.one}`}</Button>}</Empty></Card> : view === 'cards' && card ? <><div className="between-cards"><p className="soft">{`${num(d.data.total)} ${d.data.total === 1 ? r.one : r.many}`}</p><Pick small label="Sort" value={sort} options={[['-created_at', 'Newest first'], ['created_at', 'Oldest first'], ...(C.some((f) => f.k === r.title) ? [[r.title, 'Name, A to Z']] : []), ...r.fields.filter((f) => f.t === 'rating' || f.k === 'interview_score').map((f) => ['-' + f.k, `Highest ${f.label.toLowerCase().split(',')[0]}`])] as [string, string][]} onChange={(v) => put({ sort: v, page: null })} /></div><div className="members">{rows.map((x) => card(x, () => open(x.id)))}</div>{d.data.total > d.data.size && <Pages total={d.data.total} page={d.data.page} size={d.data.size} onPage={(p) => put({ page: String(p) }, true)} />}</> : <section className="card flush">
      {wide ? <Wide><table className="tap"><thead><tr>{can(r.module, 3) && !trash && <th style={{ width: 40 }}><input type="checkbox" aria-label="Choose all on this page" checked={sel.size === rows.length} onChange={() => setSel(sel.size === rows.length ? new Set() : new Set(rows.map((x) => x.id)))} /></th>}{C.map((f) => <th key={f.k} className={money(f) ? 'n' : ''} aria-sort={sort === f.k ? 'ascending' : sort === '-' + f.k ? 'descending' : undefined}><button onClick={() => setSort(f.k)}>{f.label}{sort === f.k ? <ArrowUp size={13} /> : sort === '-' + f.k ? <ArrowDown size={13} /> : null}</button></th>)}{column && !trash && <th>{column.label}</th>}{trash && <th />}</tr></thead>
        <tbody>{rows.map((x) => <tr key={x.id} className={sel.has(x.id) ? 'sel' : ''} onClick={() => !trash && open(x.id)}>{can(r.module, 3) && !trash && <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Choose ${titleOf(r, x)}`} checked={sel.has(x.id)} onChange={() => { const n = new Set(sel); if (n.has(x.id)) n.delete(x.id); else n.add(x.id); setSel(n) }} /></td>}{C.map((f, i) => resource === 'applicants' && f.k === 'review' && !trash ? <td key={f.k} onClick={(e) => e.stopPropagation()}><RateCell p={x} edit={can(r.module, 3)} /></td> : <td key={f.k} className={money(f) ? 'n' : ''}><div className={`cut ${f.k === r.title || (i === 0 && !C.some((c) => c.k === r.title)) ? 'lead-cell' : ''}`}>{f.k === r.title && !trash ? <A to={`/r/${resource}/${x.id}${location.search}`} onClick={(e) => e.stopPropagation()}>{resource === 'staff' ? <span className="row"><Avatar size="small" name={x.name} src={x.photo} /><span className="staff-identity"><span className="cut">{x.name}</span><Badge v={x.badge} userId={x.user_id} /></span></span> : resource === 'approved_vas' ? <span className="row"><Avatar size="small" name={x.name} src={x.photo} /><span className="cut">{x.name}</span></span> : <Show f={f} row={x} />}</A> : <Show f={f} row={x} />}</div></td>)}{column && !trash && <td onClick={(e) => e.stopPropagation()}>{column.cell(x)}</td>}{trash && <td className="right"><Button size="small" icon={RotateCcw} onClick={() => act(async () => { await api('POST', `/api/r/${resource}/${x.id}/restore`); stale(`/api/r/${resource}`) }, 'Brought back')}>Bring back</Button></td>}</tr>)}</tbody>
        {C.some((f) => d.data.sums?.[f.k]) && <tfoot><tr>{can(r.module, 3) && !trash && <td />}{C.map((f, i) => <td key={f.k} className={money(f) ? 'n' : ''}>{d.data.sums[f.k] ? (f.t === 'usd' ? usd(d.data.sums[f.k]) : ngn(d.data.sums[f.k])) : i === 0 ? 'Total' : ''}</td>)}{column && !trash && <td />}</tr></tfoot>}</table></Wide>
      : <div className="stack pad">{!trash && <Pick label="Sort" value={C.some(f=>f.k===String(sort??'').replace(/^-/,''))?sort:''} any="Sort by" options={C.flatMap(f=>[[f.k,f.label+' ↑'],['-'+f.k,f.label+' ↓']] as [string,string][])} onChange={v=>put({sort:v,page:null})}/>}
        {rows.map(x=><article className="mobile-record" key={x.id}>
          <div className="row between"><b>{titleOf(r,x)}</b>{!trash && <Button size="small" onClick={()=>open(x.id)}>Open</Button>}</div>
          {resource==='daily_reports' && <p className="soft cut"><Show f={r.fields.find(f=>f.k===r.title)!} row={x}/></p>}
          {C.some(f=>upFront(f, r.key) && f.k!==r.title && x[f.k]!=null) && <div className="row wrap between">{C.filter(f=>upFront(f, r.key) && f.k!==r.title && x[f.k]!=null).map(f=><span key={f.k}><Show f={f} row={x}/></span>)}</div>}
          {resource==='applicants' && !trash && C.some(f=>f.k==='review') ? <div className="row between"><Tag v={x[r.status!]}/><RateCell p={x} edit={can(r.module,3)}/></div> : r.status && <Tag v={x[r.status]}/>}{column && !trash && column.cell(x)}
          <details data-sensitive><summary>Details</summary>{C.filter(f=>f.k!==r.title && f.k!==r.status && f.k!=='review' && !upFront(f, r.key) && x[f.k]!=null).map(f=><div className="row wrap between" key={f.k}><small className="soft">{f.label}</small><Show f={f} row={x}/></div>)}</details>
        </article>)}</div>}
      <Pages total={d.data.total} page={d.data.page} size={d.data.size} onPage={(p) => put({ page: String(p) }, true)} /></section>}</Load>}{!trash && foot}
    {sel.size > 0 && <div className="bulk" role="region" aria-label="Chosen records"><b>{num(sel.size)} chosen</b>{status?.opts && <Pop label="Change status" button={(o) => <Button size="small" {...o}>{`Change ${status.label.toLowerCase()}`}</Button>}>{(close) => status.opts!.map((o) => <button key={o} className="item" onClick={() => { close(); void many({ set: { [r.status!]: o } }, 'Changed') }}>{o}</button>)}</Pop>}<Button size="small" onClick={() => setBulk('set')}>Change a field</Button>{can(r.module, 4) && <Button size="small" onClick={() => setBulk('kill')}>Delete</Button>}<button className="icon small" aria-label="Choose none" onClick={() => setSel(new Set())}><X size={16} /></button></div>}
    {add && <RecordForm resource={resource} preset={{ ...presetOf(r, fixed), ...preset.current }} onClose={() => { preset.current = {}; setAdd(false); if (q0.add) put({ add: null }) }} />}{filter && <Filters r={r} q={q} put={setF} close={() => setFilter(false)} />}{id && resource === 'interviews' ? <InterviewPage key={id} id={id} onClose={shut} /> : id && (extra || resource !== 'applicants') && <Detail key={resource === 'applicants' ? 'reader' : id} resource={resource} id={id} onClose={shut} extra={extra} steps={steps} />}
    {bulk === 'cols' && <Dialog title="Choose columns" onClose={() => setBulk('')} foot={<><Button onClick={() => { localStorage.removeItem(personalKey('cols.' + resource)); setShow(all.filter((f) => f.list).map((f) => f.k)) }}>Use the usual ones</Button><Button kind="main" onClick={() => setBulk('')}>Done</Button></>}><div className="grid2">{all.filter((f) => f.t !== 'long' || f.list).map((f) => <Check key={f.k} label={f.label} value={show.includes(f.k)} onChange={(v) => { const n = v ? all.filter((x) => show.includes(x.k) || x.k === f.k).map((x) => x.k) : show.filter((x) => x !== f.k); setShow(n); localStorage.setItem(personalKey('cols.' + resource), JSON.stringify(n)) }} />)}</div></Dialog>}
    {bulk === 'kill' && <Confirm title={`Delete ${sel.size} ${sel.size === 1 ? r.one : r.many}?`} text="They move to Deleted, where they can be brought back." yes="Delete" onClose={() => setBulk('')} onYes={() => many({ remove: true }, 'Deleted')} />}{bulk === 'set' && <SetField r={r} n={sel.size} busy={busy} onClose={() => setBulk('')} onSave={(set) => many({ set }, 'Changed')} />}
  </div>
}
const preset: { current: any } = { current: {} }, presetOf = (r: Resource, fixed?: Record<string, string>) => Object.fromEntries(Object.entries({ ...Object.fromEntries(new URLSearchParams(location.search)), ...fixed }).filter(([k, v]) => /^f\.\w+$/.test(k) && !v.includes('|') && !v.startsWith('(') && v !== 'me' && r.fields.some((f) => `f.${f.k}` === k)).flatMap(([k, v]) => [[k.slice(2), r.fields.find((f) => `f.${f.k}` === k)!.t === 'multi' ? [v] : v], ...(names[v] ? [[k.slice(2) + '__name', names[v]]] : [])]))
function SetField({ r, n, busy, onClose, onSave }: { r: Resource; n: number; busy: boolean; onClose: () => void; onSave: (o: any) => void }) { const L = fieldsOf(r).filter((f) => !f.calc && !['long', 'private'].includes(f.t) && f.k !== r.title), [k, setK] = useState(L[0]!.k), [v, setV] = useState<any>(null), f = L.find((x) => x.k === k)!; return <Dialog title={`Change ${num(n)} ${n === 1 ? r.one : r.many}`} onClose={onClose} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="main" busy={busy} onClick={() => onSave({ [k]: v })}>Change them</Button></>}><div className="stack"><Field label="Field">{(id) => <Pick id={id} value={k} options={L.map((x) => [x.k, x.label])} onChange={(x) => { setK(x); setV(null) }} />}</Field><Field label="New value" help="Leave it empty to clear the field.">{(id) => <Control f={f} id={id} value={v} onChange={setV} />}</Field></div></Dialog> }

/** Cards in columns. They can be dragged, and the arrow keys or the menu move them too. */
function Board({ r, field, rows, counts, open, edit, reload, loading }: { r: Resource; field: string; rows: any[]; counts?: Record<string, number>; open: (id: string) => void; edit: boolean; reload: () => void; loading: boolean }) {
  const f = r.fields.find((x) => x.k === field)!, [held, setHeld] = useState(''), [over, setOver] = useState(''), [moved, setMoved] = useState<Record<string, string>>({}), val = (x: any) => moved[x.id] ?? x[field]
  const move = async (id: string, to: string) => { const x = rows.find((y) => y.id === id); if (!x || val(x) === to) return; const o = await withReason(r.key, { [field]: to }); if (!o) return; setMoved((m) => ({ ...m, [id]: to })); try { await api('PATCH', `/api/r/${r.key}/${id}`, o); if (r.key === 'meetings' && to === 'Held' && !x.next_step) askNext(x); stale(`/api/r/${r.key}`, '/api/dashboard', '/api/stats') } catch (e) { oops(e) } finally { setMoved((m) => { const n = { ...m }; delete n[id]; return n }); reload() } }
  if (loading) return <div className="wait" style={{ height: 320 }} />; const amount = r.fields.some((x) => x.k === 'amount') && can('pipeline', 1)
  return <div className="board">{f.opts!.map((o) => { const L = rows.filter((x) => val(x) === o), sum = amount ? L.reduce((n, x) => n + Number(x.amount ?? 0), 0) : 0; return <section key={o} className={`lane ${over === o ? 'over' : ''}`} aria-label={o} onDragOver={(e) => { if (held) { e.preventDefault(); setOver(o) } }} onDragLeave={() => setOver('')} onDrop={(e) => { e.preventDefault(); setOver(''); void move(held, o) }}><header>{o} <span className="soft">{num(counts?.[o] ?? L.length)}</span>{sum > 0 && <small>{usd(sum)}</small>}</header>{L.map((x) => <div key={x.id} className={`tile ${held === x.id ? 'held' : ''}`} draggable={edit} onDragStart={() => setHeld(x.id)} onDragEnd={() => setHeld('')} role="button" tabIndex={0} onClick={() => open(x.id)} onKeyDown={(e) => { const i = f.opts!.indexOf(o); if (e.key === 'Enter') open(x.id); else if (edit && e.key === 'ArrowRight' && f.opts![i + 1]) void move(x.id, f.opts![i + 1]!); else if (edit && e.key === 'ArrowLeft' && i > 0) void move(x.id, f.opts![i - 1]!) }}><b>{titleOf(r, x)}</b>{r.fields.filter((c) => c.list && ![r.title, field, 'email', 'phone', 'gender', 'birthday'].includes(c.k) && x[c.k]).slice(0, 4).map((c) => <small key={c.k}><Show f={c} row={x} /></small>)}{edit && <div className="row" style={{ marginTop: 6 }} onClick={(e) => e.stopPropagation()}><span className="faint grow">{ago(x.updated_at)}</span><Pop end label="Move to" button={(b) => <button className="link" style={{ fontSize: 13 }} {...b}>Move</button>}>{(close) => f.opts!.filter((y) => y !== o).map((y) => <button key={y} className="item" onClick={() => { close(); void move(x.id, y) }}>{y}</button>)}</Pop></div>}</div>)}{!L.length && <p className="faint" style={{ padding: '4px 6px' }}>Nothing here</p>}</section> })}</div>
}
export function MonthView({
  r,
  fixed,
  open,
  add
}: {
  r: Resource
  fixed: Record<string, string>
  open: (id: string) => void
  add?: (day: string) => void
}) {
  const [m, setM] = useState(todayIso().slice(0, 7)),
    first = new Date(m + '-01T12:00:00Z'),
    lead = (first.getUTCDay() + 6) % 7,
    n = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate(),
    step = (d: number) => {
      const x = new Date(first)
      x.setUTCMonth(x.getUTCMonth() + d)
      setM(x.toISOString().slice(0, 7))
    },
    stamp = r.fields.find((f) => f.k === r.date)!.t === 'datetime',
    end = new Date(first)
  end.setUTCMonth(end.getUTCMonth() + 1)
  const sales = r.key === 'meetings'
  const [showCalls, setShowCalls] = useState(true)
  const hasFilters = Object.keys(fixed).some((k) => k.startsWith('f.') || k === 'q')
  const maySeeCalls = sales && can('followups', 1)
  const calls = useGet<any[]>(maySeeCalls && showCalls && !hasFilters ? '/api/sales/calendar-calls?month=' + m : null, 60)
  const d = useGet<any>(
    `/api/r/${r.key}${qs({ ...fixed, [`f.${r.date}.gte`]: stamp ? new Date(first.getTime() - 2 * 864e5).toISOString() : m + '-01', [`f.${r.date}.lte`]: stamp ? new Date(end.getTime() + 864e5).toISOString() : m + '-31', size: 200, sort: r.date, counts: 0 })}`
  )
  const zone = get().session?.user?.timezone || undefined
  const by = useMemo(() => {
    const o: Record<string, any[]> = {}
    const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone: zone })
    const events = [...(d.data?.rows ?? [])]
    for (const call of calls.data ?? []) {
      events.push({ id: call.id, callback: true, starts_at: call.due_at, tz: call.timezone, title: 'Callback · ' + call.reason })
    }
    if (sales) events.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
    for (const x of events) {
      const v = x[r.date!]
      const k = stamp ? localDate.format(new Date(v)) : v
      ;(o[k] ??= []).push(x)
    }
    return o
  }, [d.data, calls.data, sales, r, stamp, zone])
  const wide = useWide(760),
    today = todayIso(),
    days = Array.from({ length: n }, (_, i) => `${m}-${String(i + 1).padStart(2, '0')}`)
  const label = (row: any) => (sales && row.mode === 'Phone' ? 'Call · ' : '') + titleOf(r, row)
  const show = (row: any) => (sales && row.callback ? go('/r/followups/' + row.id) : open(row.id))
  const [expanded, expand] = useState('')
  return (
    <section className="card flush">
      <header style={{ paddingBottom: 12 }}>
        <h2>{monthName(m)}</h2>
        <Button size="small" onClick={() => step(-1)}>
          Earlier
        </Button>
        <Button size="small" onClick={() => setM(today.slice(0, 7))}>
          This month
        </Button>
        <Button size="small" onClick={() => step(1)}>
          Later
        </Button>
      </header>
      {maySeeCalls && (
        <div className="row wrap" style={{ padding: '0 16px 12px' }}>
          {hasFilters ? (
            <small className="soft">Meeting filters are active. Clear them to include callbacks.</small>
          ) : (
            <label className="row">
              <input type="checkbox" checked={showCalls} onChange={(e) => setShowCalls(e.target.checked)} /> Show open callbacks
            </label>
          )}
          {calls.error && (
            <Button size="small" onClick={() => calls.reload()}>
              Retry loading callbacks
            </Button>
          )}
        </div>
      )}
      {wide ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0,1fr))', borderTop: '1px solid var(--line)' }}>
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((x) => (
            <b key={x} className="soft" style={{ padding: '8px 10px', fontSize: 13.5 }}>
              {x}
            </b>
          ))}
          {Array.from({ length: lead }, (_, i) => (
            <div key={'b' + i} style={{ background: 'var(--sunk)', borderTop: '1px solid var(--line)' }} />
          ))}
          {days.map((x) => (
            <div
              key={x}
              style={{ minHeight: 104, padding: 6, borderTop: '1px solid var(--line)', borderLeft: '1px solid var(--line)', minWidth: 0 }}
            >
              <button
                className="faint"
                style={
                  x === today
                    ? { background: 'var(--brand)', color: 'var(--on-brand)', borderRadius: 12, padding: '0 8px', fontWeight: 700 }
                    : { padding: '0 4px' }
                }
                aria-label={`Add on ${day(x)}`}
                disabled={!add}
                onClick={() => add?.(stamp ? new Date(x + 'T15:00:00Z').toISOString() : x)}
              >
                {Number(x.slice(8))}
              </button>
              {(by[x] ?? []).slice(0, expanded === x ? undefined : 4).map((y) => (
                <button
                  key={(y.callback ? 'call:' : '') + y.id}
                  className="cut"
                  style={{
                    display: 'block',
                    width: '100%',
                    background: 'var(--picked)',
                    borderRadius: 4,
                    padding: '2px 6px',
                    marginTop: 3,
                    fontSize: 13
                  }}
                  title={stamp ? `${label(y)}. ${bothWhen(y[r.date!], y.tz)}` : label(y)}
                  onClick={() => show(y)}
                >
                  {stamp && <b>{time(y[r.date!])} </b>}
                  {label(y)}
                </button>
              ))}
              {(by[x]?.length ?? 0) > 4 && (
                <button type="button" className="link" onClick={() => expand(expanded === x ? '' : x)}>
                  {expanded === x ? 'Show less' : '+' + (by[x]!.length - 4) + ' more'}
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="list pad">
          {days
            .filter((x) => by[x])
            .map((x) => (
              <li key={x} style={{ display: 'block' }}>
                <b>{day(x, { weekday: 'long' })}</b>
                {by[x]!.map((y) => (
                  <button key={(y.callback ? 'call:' : '') + y.id} style={{ display: 'block', padding: '6px 0' }} onClick={() => show(y)}>
                    {stamp && time(y[r.date!])} {label(y)}
                    {stamp && y.tz && (
                      <small className="soft" style={{ display: 'block' }}>
                        {bothWhen(y[r.date!], y.tz)}
                      </small>
                    )}
                  </button>
                ))}
              </li>
            ))}
          {!days.some((x) => by[x]) && <Empty title="Nothing this month" />}
        </div>
      )}
    </section>
  )
}
/** Links to the records behind one bar of a chart. */
export function behind(key: string, dim: { key: string; filter?: string | null }, v: string): string | null { if (!dim.filter || !byKey[key] || v === 'Other') return null; if (dim.filter === 'age') { const g = AGE_GROUPS.find((x) => x[0] === v); return g ? `/r/${key}?f.age.gte=${g[1]}&f.age.lte=${g[2]}` : null } if (dim.filter === 'born_month') return `/r/${key}?f.born_month=${MONTHS.indexOf(v) + 1}`; const f = byKey[key]!.fields.find((x) => x.k === dim.filter); return `/r/${key}${qs({ [`f.${dim.filter}${f?.t === 'text' && dim.filter !== 'state' ? '.has' : ''}`]: v })}` }
void Copy; void Eye; void MapPin; void MessageSquare; void Paperclip; void Phone; void Tick; void TIMEZONES; void isAdmin; void isOwner
