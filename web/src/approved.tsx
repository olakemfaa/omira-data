// Approved VAs: the assistants who were interviewed and vetted and are waiting for a client. Cards with their picture and video,
// filters for exactly who a client asks for, and one button that gives them to that client.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Camera, ChartColumn, Clock, Download, FileText, Film, GraduationCap, ListChecks, ListPlus, Mail, MapPin, MessageCircle, Phone, Play, SlidersHorizontal, UserCheck } from 'lucide-react'
import { AGE_GROUPS, byKey, ENGLISH, EXPERIENCE, GENDERS, NG_STATES, TIMEZONES, WEEK } from '../../shared/schema.ts'
import { zoneName } from '../../shared/zones.ts'
import { api, can, day, download, go, many, num, size, stale, toast, todayIso, useAct, useGet, useWide } from './lib.ts'
import { A, Alert, Avatar, Button, Card, Confirm, Dialog, Drop, Field, Figures, Pick, RefPick, Seg, SkillPick, Stars, Tag, Text } from './ui.tsx'
import { Bars, Ring } from './charts.tsx'
import { Bar, useUps } from './interviews.tsx'
import { Records } from './records.tsx'
import { AnswerSheet } from './reader.tsx'
import { ToShortlist } from './shortlist.tsx'
import { PathBar, VaPath, type OnList } from './vapath.tsx'
import { fillFrom, freshVas, PICTURES, sendCv, sendPhoto, sendVideo, VIDEOS } from './vaform.tsx'

const HERE = '/r/approved_vas', yes = (k: string, v: string) => `${HERE}?f.${k}=${encodeURIComponent(v)}`
const wa = (p: string) => `https://wa.me/${p.replace(/\D/g, '').replace(/^0(?=\d{10}$)/, '234')}`
const live = (v: any) => v.status !== 'No longer available'

// ---------- the numbers ----------
function Numbers() {
  const s = useGet<any>('/api/stats/approved_vas?period=all'), x = s.data; if (!x?.total) return null
  const D = (k: string) => x.dims.find((d: any) => d.key === k), of = (k: string, v: string) => D(k)?.rows.find((r: any) => r.k === v)?.n ?? 0, link = (k: string) => (v: string) => (v === 'Other' ? null : yes(k, v)), age = (v: string) => { const g = AGE_GROUPS.find((y) => y[0] === v); return g ? `${HERE}?f.age.gte=${g[1]}&f.age.lte=${g[2]}` : null }
  return <div className="stack" style={{ marginBottom: 18 }}><Figures items={[{ label: 'Ready to assign', value: num(of('status', 'Ready to assign')), to: yes('status', 'Ready to assign') }, { label: 'With a client', value: num(of('status', 'With a client')), to: yes('status', 'With a client') }, { label: 'All approved VAs', value: num(x.total), note: `${num(x.when.week)} added this week`, to: HERE }, { label: 'No intro video yet', value: num(of('has_video', 'No')), note: `${num(of('has_photo', 'No'))} without a picture`, to: yes('has_video', 'No') }]} />
    <details><summary className="link" style={{ cursor: 'pointer' }}>Charts</summary><div className="cols mt">
      {D('skills')?.rows.length > 0 && <Card className="s6" title="Skills we have ready"><Bars rows={D('skills').rows} max={10} to={link('skills')} /></Card>}
      {D('state')?.rows.length > 0 && <Card className="s6" title="Where they live"><Bars rows={D('state').rows} max={10} to={link('state')} /></Card>}
      {D('age')?.rows.length > 0 && <Card className="s6" title="Age"><Bars rows={D('age').rows} to={age} /></Card>}{D('experience')?.rows.length > 0 && <Card className="s6" title="Experience"><Bars rows={D('experience').rows} to={link('experience')} /></Card>}
      {['gender', 'english', 'availability'].map(D).filter((d: any) => d?.rows.length).map((d: any) => <Card key={d.key} className="s4" title={d.label}><Ring size={130} rows={d.rows} /></Card>)}
    </div>{can('stats', 1) && <div className="mt"><Button icon={ChartColumn} onClick={() => go('/stats/approved_vas')}>See every statistic</Button></div>}</details></div>
}

// ---------- the filters, always in view ----------
type Put = (o: Record<string, string | null>) => void
/** "Good or better" is every level from there up. */
const upFrom = (list: string[], say: (s: string) => string) => list.map((k, i) => [list.slice(i).join('|'), i === list.length - 1 ? k : say(k)] as [string, string])
const AGES = Array.from({ length: 48 }, (_, i) => String(18 + i)), FULL = 'Full time|Full time or part time', PART = 'Part time|Full time or part time'
export function VaFilters({ q, put }: { q: Record<string, string>; put: Put }) {
  const [skills, setSkills] = useState(false), all = q['f.skills.all'], any = q['f.skills'], has = (all ?? any ?? '').split('|').filter(Boolean), [way, setWay] = useState(any && !all ? 'any' : 'all')
  const set = (l: string[], w = way) => put({ 'f.skills.all': w === 'all' && l.length ? l.join('|') : null, 'f.skills': w === 'any' && l.length ? l.join('|') : null }), on = Object.keys(q).some((k) => k.startsWith('f.'))
  const pick = (label: string, k: string, anyone: string, options: (string | [string, string])[]) => <label className="va-f"><span>{label}</span><Pick small label={label} any={anyone} value={q[k] ?? ''} options={options} onChange={(v) => put({ [k]: v || null })} /></label>
  const phone = !useWide(760), [open, setOpen] = useState(on), box = <div className="va-filters" role="group" aria-label="Filter the approved VAs">
    <div className="va-f"><span>Skills</span><Button size="small" icon={SlidersHorizontal} on={has.length > 0} onClick={() => setSkills(true)}>{has.length ? many(has.length, 'skill', 'skills') : 'Any skill'}</Button></div>
    {pick('Gender', 'f.gender', 'Anyone', GENDERS)}
    <div className="va-f va-age"><span>Age</span><div className="row"><Pick small label="Youngest age" any="From" value={q['f.age.gte'] ?? ''} options={AGES} onChange={(v) => put({ 'f.age.gte': v || null })} /><Pick small label="Oldest age" any="To" value={q['f.age.lte'] ?? ''} options={AGES} onChange={(v) => put({ 'f.age.lte': v || null })} /></div></div>
    {pick('English', 'f.english.in', 'Any level', upFrom(ENGLISH, (s) => `${s} or better`))}
    {pick('Experience', 'f.experience.in', 'Any', [[EXPERIENCE.slice(2).join('|'), 'At least 1 year'], [EXPERIENCE.slice(3).join('|'), 'At least 3 years'], [EXPERIENCE[4]!, 'More than 5 years'], [EXPERIENCE.slice(0, 2).join('|'), 'Less than 1 year']])}
    {pick('Hours', 'f.availability.in', 'Any', [[FULL, 'Can work full time'], [PART, 'Can work part time']])}
    {pick('U.S. hours', 'f.us_hours', 'Either', [['Yes', 'Can work them'], ['No', 'Cannot']])}
    {pick('State', 'f.state', 'Anywhere', NG_STATES)}
    {on && <button type="button" className="link va-clear" onClick={() => put(Object.fromEntries(Object.keys(q).filter((k) => k.startsWith('f.')).map((k) => [k, null])))}>Clear all filters</button>}
    {skills && <Dialog wide title="Which skills do you need?" onClose={() => setSkills(false)} foot={<><Button onClick={() => set([])}>Clear</Button><Button kind="main" onClick={() => setSkills(false)}>Show results</Button></>}><div className="stack"><Seg label="How to match" value={way} options={[['all', 'Has every one'], ['any', 'Has at least one']]} onChange={(w) => { setWay(w); set(has, w) }} /><SkillPick opts={byKey.approved_vas!.fields.find((f) => f.k === 'skills')!.opts} value={has} onChange={(l) => set(l)} /></div></Dialog>}
  </div>
  return phone ? <div className="va-fold"><Button wide icon={SlidersHorizontal} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide the filters' : 'Filter by skills, age, gender and more'}</Button>{open && box}</div> : box
}

// ---------- one card ----------
/** The video plays here. A phone or computer that cannot play the file can still download it. */
export function Player({ id, name }: { id: string; name?: string }) {
  const [bad, setBad] = useState(false); useEffect(() => setBad(false), [id])
  return <div className="stack tight">{bad && <Alert tone="warn">This browser cannot play that kind of video. Download it to watch it.</Alert>}<video className="va-video" controls playsInline preload="metadata" src={`/api/files/${id}`} aria-label={name ? `Intro video of ${name}` : 'Intro video'} onError={() => setBad(true)} /></div>
}
function Watch({ v, onClose }: { v: any; onClose: () => void }) { return <Dialog title={`Intro video: ${v.name}`} onClose={onClose} foot={<><Button icon={Download} onClick={() => download(`/api/files/${v.video}?download=1`)}>Download to send</Button><Button kind="main" onClick={onClose}>Close</Button></>}><Player id={v.video} name={v.name} /></Dialog> }
const Fact = ({ icon: I, children }: { icon: any; children: ReactNode }) => <div><dt><I size={16} aria-hidden /></dt><dd>{children}</dd></div>
function VaCard({ v, open, on }: { v: any; open: () => void; on: OnList[] }) {
  const [watch, setWatch] = useState(false), [give, setGive] = useState(false), [pick, setPick] = useState(false), place = [v.city, v.state].filter(Boolean).join(', '), able = can('approved_vas', 3) && can('assistants', 3) && live(v) && v.status !== 'With a client', who = [v.age && `${v.age} years old`, v.gender && v.gender !== 'Prefer not to say' && v.gender].filter(Boolean).join(', '), work = [v.experience && (v.experience === 'None yet' ? 'No experience yet' : `${v.experience} of experience`), v.english && `${v.english} English`].filter(Boolean).join(', '), time = [v.availability, v.us_hours && 'U.S. hours'].filter(Boolean).join(', ')
  return <article className="member va-card">
    <button type="button" className="person-card" onClick={open}><Avatar size="big" name={v.name} src={v.photo} /><span className="member-name"><b>{v.name}</b>{who && <small className="soft">{who}</small>}<span className="row wrap" style={{ gap: 6 }}><Tag v={v.status} />{v.client_id__name && <small className="soft">{v.client_id__name}</small>}</span></span></button>
    {on.length > 0 && v.status !== 'With a client' && <p className="va-on"><ListChecks size={16} aria-hidden /><span>{on.slice(0, 2).map((l, i) => <span key={l.id}>{i > 0 && ', '}<A className="link" to={`/team/shortlists/${l.id}`}>{l.business}</A> {l.step.toLowerCase()}</span>)}{on.length > 2 && ` and ${on.length - 2} more`}</span></p>}
    <div className="va-skills">{v.skills.slice(0, 5).map((s: string) => <Tag key={s} tone="idle">{s}</Tag>)}{v.skills.length > 5 && <button type="button" className="link" onClick={open}>{`${v.skills.length - 5} more`}</button>}{!v.skills.length && <span className="faint">No skills chosen yet</span>}</div>
    <dl className="member-facts">{work && <Fact icon={GraduationCap}>{work}</Fact>}{time && <Fact icon={Clock}>{time}</Fact>}{place && <Fact icon={MapPin}>{place}</Fact>}{(v.phone || v.whatsapp) && <Fact icon={Phone}><span data-sensitive>{v.phone || v.whatsapp}</span></Fact>}</dl>
    <div className="member-acts">{v.video ? <Button size="small" icon={Play} onClick={() => setWatch(true)}>Intro video</Button> : v.video_link ? <a className="btn small" href={v.video_link} target="_blank" rel="noopener noreferrer"><Play size={16} />Intro video</a> : <Button size="small" icon={Film} onClick={open}>No video yet</Button>}<Button size="small" onClick={open}>Open profile</Button>{can('shortlists', 3) && live(v) && <Button size="small" kind={!on.length && v.status !== 'With a client' ? 'main' : undefined} icon={ListPlus} onClick={() => setPick(true)}>Shortlist</Button>}{able && <Button size="small" kind={on.length || !can('shortlists', 3) ? 'main' : undefined} icon={UserCheck} onClick={() => setGive(true)}>Assign to a client</Button>}</div>
    {watch && <Watch v={v} onClose={() => setWatch(false)} />}{give && <Assign v={v} lists={on} onClose={() => setGive(false)} />}{pick && <ToShortlist va={v.id} name={v.name} onClose={() => setPick(false)} />}
  </article>
}

// ---------- giving them to a client ----------
export function Assign({ v, lists = [], onClose, done }: { v: any; lists?: OnList[]; onClose: () => void; done?: () => void }) {
  const [b, setB] = useState<any>({ client_id: null, client: '', shortlist_id: null, soon: '', status: 'Active', start_date: todayIso(), days: v.days?.length ? v.days : WEEK.slice(0, 5), shift_start: '09:00', shift_end: '17:00', timezone: 'America/New_York' }), put = (o: any) => setB((x: any) => ({ ...x, ...o })), [busy, act] = useAct(), first = v.first_name || v.name
  const choose = (id: string | null, client: string) => { put({ client_id: id, client, shortlist_id: null, soon: '' }); if (id && can('clients', 1)) void api('GET', `/api/r/clients/${id}`).then(({ row: c }: any) => put({ ...(c.days_needed?.length ? { days: c.days_needed } : {}), ...(c.from_time ? { shift_start: c.from_time } : {}), ...(c.to_time ? { shift_end: c.to_time } : {}), ...(c.timezone ? { timezone: c.timezone } : {}) }), () => undefined) }
  // A business from one of their shortlists is one tap. If it is not a client yet, assigning makes it one.
  const from = lists.filter((l) => l.client_id || can('clients', 3)), take = (l: OnList) => (l.client_id ? choose(l.client_id, l.client_name!) : put({ client_id: null, client: '', shortlist_id: l.id, soon: l.business })); useEffect(() => { const l = from.find((y) => y.picked) ?? (from.length === 1 ? from[0] : null); if (l) take(l) }, [])
  const save = () => act(async () => { const { client, soon, ...o } = b; void client; void soon; const r = await api('POST', `/api/approved-vas/${v.id}/assign`, o); freshVas(); stale('/api/r/placements', '/api/r/staff', '/api/team-directory', '/api/r/clients', '/api/dashboard', '/api/schedule'); done?.(); onClose(); toast(`${v.name} is assigned to ${r.client}${r.added ? ' and is on Team members now' : ''}`) })
  return <Dialog title={`Assign ${v.name} to a client`} text={v.staff_id ? 'This makes the assignment on Virtual assistants.' : `This makes the assignment on Virtual assistants and adds ${first} to Team members, with their details and picture.`} onClose={onClose} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="main" busy={busy} disabled={!b.client_id && !b.shortlist_id} onClick={() => void save()}>Assign</Button></>}>
    <div className="stack">{from.length > 0 && <Field label={from.length === 1 ? 'From their shortlist' : 'From their shortlists'}>{() => <div className="chips" role="group">{from.map((l) => <button key={l.id} type="button" className="chip" aria-pressed={b.shortlist_id === l.id || (!!l.client_id && b.client_id === l.client_id)} onClick={() => take(l)}>{l.business}</button>)}</div>}</Field>}{b.shortlist_id && <Alert><b>{b.soon} is not on Clients yet.</b> Pressing Assign adds them, with the contact details from the shortlist.</Alert>}<Field label={from.length ? 'Or another client' : 'Client'} need={!b.client_id && !b.shortlist_id}>{(id) => <RefPick id={id} of="clients" any="Type the client's name" value={b.client_id} name={b.client} onChange={choose} />}</Field>
      <Field label="Start with">{() => <Seg label="Start with" value={b.status} options={[['Trial', 'A trial'], ['Active', 'The full assignment']]} onChange={(status) => put({ status })} />}</Field>
      <Text label="Start date" type="date" value={b.start_date} onChange={(start_date) => put({ start_date: start_date || todayIso() })} />
      <Field label="Working days">{() => <div className="chips" role="group">{WEEK.map((d) => <button key={d} type="button" className="chip" aria-pressed={b.days.includes(d)} onClick={() => put({ days: WEEK.filter((x) => (x === d ? !b.days.includes(d) : b.days.includes(x))) })}>{d}</button>)}</div>}</Field>
      <div className="grid2"><Text label="Shift starts" type="time" value={b.shift_start} onChange={(shift_start) => put({ shift_start })} /><Text label="Shift ends" type="time" value={b.shift_end} onChange={(shift_end) => put({ shift_end })} /></div>
      <Field label="Time zone of the shift">{(id) => <Pick id={id} value={b.timezone} options={TIMEZONES.map((z) => [z, zoneName(z)] as [string, string])} onChange={(timezone) => put({ timezone })} />}</Field></div></Dialog>
}

// ---------- the top of their profile ----------
/** What a client will ask for first, in the order it matters. */
const NEEDED: [string, string][] = [['photo', 'a picture'], ['video', 'an intro video'], ['cv', 'a CV'], ['skills', 'their skills'], ['birthday', 'their birthday'], ['gender', 'their gender'], ['phone', 'a phone number'], ['whatsapp', 'a WhatsApp number'], ['email', 'an email'], ['address', 'their home address'], ['english', 'their English level'], ['experience', 'their experience'], ['emergency_name', 'an emergency contact']]
export function VaTop({ row: v, reload }: { row: any; reload: () => void }) {
  const d = useGet<any>(`/api/approved-vas/${v.id}`), x = d.data, up = useUps((s) => s.list.find((u) => u.id === v.id)), pic = useRef<HTMLInputElement>(null), [busy, act] = useAct(), [kill, setKill] = useState(''), [read, setRead] = useState(false), edit = can('approved_vas', 3), sent = useGet<any>(v.applicant_id && can('candidates', 2) ? `/api/applicants/${v.applicant_id}/application` : null)
  useEffect(() => { if (!up) { void d.reload(); reload() } }, [!!up]); const blank = NEEDED.filter(([k]) => k === 'video' ? !v.video && !v.video_link : !v[k] || (Array.isArray(v[k]) && !v[k].length)).map((y) => y[1]), again = () => { reload(); void d.reload() }
  return <>
    <div className="va-top"><Avatar size="big" name={v.name} src={v.photo} /><div className="stack tight">
      {v.rating > 0 && <Stars value={v.rating} size={18} />}
      <div className="row wrap">{v.phone && <a className="btn small" href={`tel:${String(v.phone).replace(/[^\d+]/g, '')}`}><Phone size={16} />Call</a>}{(v.whatsapp || v.phone) && <a className="btn small" href={wa(String(v.whatsapp || v.phone))} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} />WhatsApp</a>}{v.email && <a className="btn small" href={`mailto:${v.email}`}><Mail size={16} />Email</a>}</div>
      {edit && <div className="row wrap"><input ref={pic} type="file" accept={PICTURES} className="sr" aria-label="Their picture" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void act(async () => { await sendPhoto(v.id, f); again() }, 'Picture saved') }} /><Button size="small" icon={Camera} busy={busy} onClick={() => pic.current?.click()}>{v.photo ? 'Change picture' : 'Add picture'}</Button>{v.photo && <Button size="small" onClick={() => setKill('photo')}>Remove picture</Button>}</div>}
    </div></div>
    <VaPath va={v.id} name={v.name} done={again} />
    {edit && live(v) && blank.length > 0 && <Alert tone="warn">Still missing: {blank.join(', ')}.{v.applicant_id && can('candidates', 1) && <> <button type="button" className="link" disabled={busy} onClick={() => void act(async () => { const n = await fillFrom(v.id); again(); toast(n ? `${many(n, 'detail')} filled in from their application` : 'Their application has nothing more to fill in') })}>Fill in from their application</button></>}</Alert>}
    <Card title="Intro video" acts={x?.video && <span className="soft">{size(x.video.size)}</span>}>{up ? <Bar u={up} /> : x?.video ? <div className="stack tight"><Player id={x.video.id} name={v.name} /><div className="row wrap"><Button size="small" icon={Download} onClick={() => download(`/api/files/${x.video.id}?download=1`)}>Download to send</Button>{edit && <Button size="small" onClick={() => setKill('video')}>Remove video</Button>}</div>{edit && <Drop accept={VIDEOS} title="Replace the video" text="MP4 or MOV, up to 2 GB" onFiles={(f) => void sendVideo(v.id, f[0]!)} />}</div> : <div className="stack tight">{x?.resume && <Alert>{x.resume.name} stopped partway. Choose the same file again and it carries on from there.</Alert>}{edit ? <Drop accept={VIDEOS} title="Add their intro video" text="MP4 or MOV, up to 2 GB" onFiles={(f) => void sendVideo(v.id, f[0]!)} /> : !v.video_link && <p className="soft">No intro video yet.</p>}</div>}{v.video_link && <p className="mt"><a href={v.video_link} target="_blank" rel="noopener noreferrer">Open the video link</a></p>}</Card>
    <Card title="CV" acts={x?.cv && <span className="soft">{size(x.cv.size)}</span>}>{x?.cv ? <div className="stack tight"><button type="button" className="cv-first" onClick={() => setRead(true)} aria-label="Read the CV"><img src={`/api/approved-vas/${v.id}/cv/1?v=${x.cv.id}`} alt="" /></button><div className="row wrap"><Button size="small" icon={FileText} onClick={() => setRead(true)}>Read it</Button><Button size="small" icon={Download} onClick={() => download(`/api/files/${x.cv.id}?download=1`)}>Download</Button>{edit && <Button size="small" onClick={() => setKill('cv')}>Remove CV</Button>}</div></div> : !edit && <p className="soft">No CV yet.</p>}
      {edit && <div className={`stack tight ${x?.cv ? 'mt' : ''}`}>{!x?.cv && x?.papers.length > 0 && <Field label="Is it one of their files?">{(id) => <Pick id={id} any="Choose the file" value="" options={x.papers.map((p: any) => [p.id, p.name] as [string, string])} onChange={(file) => file && void act(async () => { await api('POST', `/api/approved-vas/${v.id}/cv/use`, { file }); freshVas(); again() }, 'CV saved')} />}</Field>}<Drop accept=".pdf,image/jpeg,image/png,image/webp" title={x?.cv ? 'Replace the CV' : 'Add their CV'} text="A PDF or a clear picture" busy={busy} onFiles={(f) => void act(async () => { await sendCv(v.id, f[0]!); again() }, 'CV saved')} /></div>}</Card>
    {read && x?.cv && <Dialog full title={`${v.name}, CV`} onClose={() => setRead(false)} foot={<Button kind="main" onClick={() => setRead(false)}>Close</Button>}><div className="cv-pages">{Array.from({ length: x.cv.pages }, (_, i) => <img key={i} src={`/api/approved-vas/${v.id}/cv/${i + 1}?v=${x.cv.id}`} alt={`Page ${i + 1} of ${x.cv.pages}`} />)}</div></Dialog>}
    {x?.talks.length > 0 && <Card title="Interviews"><div className="list">{x.talks.map((t: any) => <A key={t.id} to={`/r/interviews/${t.id}`}><span className="grow">{day(t.held_at)}<small>{t.result}</small></span>{t.total !== null && <b>{num(t.total)} of 50</b>}</A>)}</div></Card>}
    {sent.data && <Card title="Their application"><details><summary className="link">See every answer they gave</summary><div className="mt va-answers"><AnswerSheet x={{ ...sent.data, items: sent.data.items.filter((i: any) => i.type !== 'file') }} apply /></div></details></Card>}
    {kill && <Confirm title={kill === 'photo' ? 'Remove this picture?' : kill === 'cv' ? 'Remove this CV?' : 'Remove this intro video?'} text={kill === 'photo' ? 'You can add another one at any time.' : 'Download it first if you do not have another copy.'} yes="Remove" onClose={() => setKill('')} onYes={async () => { await act(async () => { await api('DELETE', `/api/approved-vas/${v.id}/${kill}`); freshVas(); again() }, 'Removed') }} />}
  </>
}

export function ApprovedVas({ id }: { id?: string }) {
  const on = useGet<Record<string, OnList[]>>(can('shortlists', 2) ? '/api/va-path/lists' : null)
  return <Records resource="approved_vas" id={id} title="Approved VAs" text="Everyone who was interviewed and vetted and is waiting for a client." head={<><PathBar at="approved" /><Numbers /></>} bar={(q, put) => <VaFilters q={q} put={put} />} card={(v, open) => <VaCard key={v.id} v={v} open={open} on={on.data?.[v.id] ?? []} />} extra={(row, reload) => <VaTop row={row} reload={reload} />} />
}
