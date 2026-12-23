import { useDraft } from './drafts.tsx'
// The form for an approved VA: their picture, their intro video, everything about them and what they can do, on one page.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Camera, FileText, Film, X } from 'lucide-react'
import { byKey, NG_STATES, type Field as F } from '../../shared/schema.ts'
import { api, can, oops, size, stale, toast, usd, useAct } from './lib.ts'
import { Alert, Avatar, Button, Card, Confirm, Control, Dialog, Drop, Field, Icon, Pick, RefPick } from './ui.tsx'
import { sendRecording } from './interviews.tsx'

export const PICTURES = 'image/jpeg,image/png,image/webp', VIDEOS = '.mp4,.mov,.webm,.mkv,.3gp,video/mp4,video/quicktime,video/webm'
export const freshVas = () => stale('/api/r/approved_vas', '/api/approved-vas', '/api/stats', '/api/r/applicants')
export const sendVideo = (id: string, f: File) => sendRecording(id, f, { base: `/api/approved-vas/${id}`, what: 'intro video', done: () => { toast('Intro video uploaded'); freshVas() } })
/** Phone pictures are several megabytes. A smaller copy looks the same here and arrives in a second. */
export async function smaller(f: File, most = 1200): Promise<File> {
  try {
    const b = await createImageBitmap(f), k = Math.min(1, most / Math.max(b.width, b.height)); if (k === 1 && f.size < 1.5e6 && /\.(png|jpe?g|webp)$/i.test(f.name)) return f
    const c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height)
    const out = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.88)); return out ? new File([out], f.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : f
  } catch { return f }
}
export const sendCv = async (id: string, f: File) => { const b = new FormData(); b.append('file', f); await api('POST', `/api/approved-vas/${id}/cv`, b); freshVas() }
export const sendPhoto = async (id: string, f: File) => { const b = new FormData(); b.append('file', await smaller(f)); await api('POST', `/api/approved-vas/${id}/photo`, b); freshVas() }

/** What the application and the interview already say, so nobody types it twice. */
async function fromApplication(id: string) {
  const p = (await api('GET', `/api/r/applicants/${id}`)).row, words = String(p.name ?? '').trim().split(/\s+/), o: any = { applicant_id: id, applicant_id__name: p.name, first_name: words[0] ?? '', last_name: words.slice(1).join(' ') }
  for (const k of ['email', 'phone', 'whatsapp', 'gender', 'birthday', 'address', 'city', 'state', 'country', 'skills', 'experience', 'education', 'internet', 'power', 'computer', 'can_start']) if (p[k] !== null && p[k] !== undefined && p[k] !== '' && !(Array.isArray(p[k]) && !p[k].length)) o[k] = p[k]
  if (p.us_hours !== null && p.us_hours !== undefined) o.us_hours = p.us_hours; if (p.pay_expected) o.notes = `On their application they asked for ${usd(p.pay_expected)} a month.`
  if (can('interviews', 2)) { const i = (await api('GET', `/api/r/interviews?f.applicant_id=${id}&size=1&sort=-held_at`)).rows[0]; if (i) Object.assign(o, { interviewed_on: String(i.held_at ?? '').slice(0, 10) || undefined, interviewer_id: i.interviewer_id ?? undefined, interviewer_id__name: i.interviewer_id__name, ...(i.total !== null ? { interview_score: i.total } : {}) }) }
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))
}

const PARTS: [string, string, string[]][] = [
  ['Who they are', '', ['first_name', 'last_name', 'birthday', 'gender', 'phone', 'whatsapp', 'email', 'telegram']],
  ['Home address', '', ['address', 'city', 'state', 'country']],
  ['What they can do', 'Choose everything that fits. These are what you filter by.', ['skills', 'other_skills', 'tools', 'english', 'languages']],
  ['Experience', '', ['experience', 'education', 'industries', 'work_history', 'intro', 'portfolio', 'linkedin']],
  ['When they can work', '', ['availability', 'hours_week', 'us_hours', 'days', 'can_start', 'pay_wanted']],
  ['Their setup', '', ['computer', 'internet', 'power', 'headset', 'webcam', 'quiet_place']],
  ['Emergency contact', '', ['emergency_name', 'emergency_phone', 'emergency_relation']],
  ['Interview and checks', '', ['status', 'interviewed_on', 'interviewer_id', 'interview_score', 'rating', 'id_checked', 'references_checked', 'notes']],
]
export function VaForm({ row, preset, onClose, onSaved }: { resource?: string; row?: any; preset?: any; onClose: () => void; onSaved?: (row: any) => void; title?: string }) {
  const r = byKey.approved_vas!, draft = useDraft('approved_va:' + (row?.id || preset?.applicant_id || 'new')), [v, setV] = useState<any>(() => ({ ...(row ? {} : { status: 'Ready to assign', country: 'Nigeria' }), ...preset, ...row, ...draft.initial })), touched = useRef(new Set<string>(Object.keys(draft.initial))), [photo, setPhoto] = useState<File | null>(null), [face, setFace] = useState(''), [video, setVideo] = useState<File | null>(null), [papers, setPapers] = useState<File[]>([]), [ask, setAsk] = useState(false), [busy, act] = useAct(), pic = useRef<HTMLInputElement>(null), form = useRef<HTMLFormElement>(null), [loading, setLoading] = useState(false), made = useRef<any>(null)
  const put = (o: any) => { for (const k of Object.keys(o)) touched.current.add(k); draft.write(o); setV((x: any) => ({ ...x, ...o })) }, home = !v.country || /nigeria/i.test(v.country)
  const fill = (id: string) => { setLoading(true); void fromApplication(id).then((o) => put(Object.fromEntries(Object.entries(o).filter(([k, x]) => ['applicant_id', 'applicant_id__name'].includes(k) || !touched.current.has(k) || !v[k] || !x))), oops).finally(() => setLoading(false)) }
  useEffect(() => { if (!row && preset?.applicant_id && !touched.current.has('first_name')) fill(preset.applicant_id) }, [])
  useEffect(() => { if (!photo) { setFace(''); return } const u = URL.createObjectURL(photo); setFace(u); return () => URL.revokeObjectURL(u) }, [photo])
  const byK = new Map(r.fields.map((f) => [f.k, f])), used = new Set(PARTS.flatMap((p) => p[2])), more = r.fields.filter((f) => !f.calc && !f.hide && !used.has(f.k) && !['video_link', 'applicant_id'].includes(f.k))
  const save = () => {
    for (const k of ['first_name', 'last_name']) if (!String(v[k] ?? '').trim()) { toast(`Fill in their ${k === 'first_name' ? 'first' : 'last'} name.`, { bad: true }); const el = form.current?.querySelector<HTMLInputElement>(`[data-k="${k}"] input`); el?.scrollIntoView({ block: 'center' }); el?.focus(); return }
    void act(async () => {
      const was = row ?? made.current, b: any = {}; for (const f of r.fields) if (!f.calc && (was ? touched.current.has(f.k) : v[f.k] !== undefined)) b[f.k] = v[f.k] === '' ? null : v[f.k]
      let x = was; if (!was || Object.keys(b).length) x = (await api(was ? 'PATCH' : 'POST', `/api/r/approved_vas${was ? `/${was.id}` : ''}`, was ? { ...b, _was: was.updated_at } : b)).row; made.current = x; draft.clear()
      if (photo) { await sendPhoto(x.id, photo); setPhoto(null) } if (papers.length) { const d = new FormData(); for (const f of papers) d.append('file', f); await api('POST', `/api/r/approved_vas/${x.id}/files`, d); setPapers([]) } if (video) void sendVideo(x.id, video)
      freshVas(); toast(row ? 'Saved' : `${x.name} added to Approved VAs`); onSaved?.(x); onClose()
    })
  }
  const one = (f: F): ReactNode => {
    const place = f.k === 'state' && home, wide = f.wide || f.t === 'long' || f.t === 'multi'
    return <div key={f.k} data-k={f.k} className={wide ? 'wide' : ''}><Field label={f.label} need={f.req && !v[f.k]} help={f.k === 'whatsapp' && v.phone && v.whatsapp !== v.phone ? <button type="button" className="link" onClick={() => put({ whatsapp: v.phone })}>Same as the phone number</button> : f.help}>{(id) => place ? <Pick id={id} any="Choose" value={v.state ?? ''} options={NG_STATES} onChange={(state) => put({ state: state || null })} /> : <Control f={f} id={id} value={v[f.k]} name={v[f.k + '__name']} onChange={(x, n) => put({ [f.k]: x, ...(n !== undefined ? { [f.k + '__name']: n } : {}) })} />}</Field></div>
  }
  const waiting = photo || video || papers.length, name = [v.first_name, v.last_name].filter(Boolean).join(' ')
  return <><Dialog full title={row ? `Change ${row.name}` : 'Add an approved VA'} text={row ? undefined : 'Somebody who was interviewed and vetted and is waiting for a client.'} onClose={() => (touched.current.size || waiting ? setAsk(true) : onClose())} foot={<>{draft.hint}<Button onClick={() => (touched.current.size || waiting ? setAsk(true) : onClose())}>Cancel</Button><Button kind="main" busy={busy} onClick={save}>{row ? 'Save changes' : 'Add approved VA'}</Button></>}>
    <form ref={form} className="scoring va-form" onSubmit={(e) => { e.preventDefault(); save() }}>
      {!row && can('candidates', 2) && <Card title="Did they apply through the app?" text="Choose their application and everything they already told us is filled in."><div style={{ maxWidth: 420 }}><Field label="Their application" help={loading ? 'Filling in their details' : undefined}>{(id) => <RefPick id={id} of="applicants" any="Type their name" value={v.applicant_id ?? null} name={v.applicant_id__name} onChange={(x, n) => { put({ applicant_id: x, applicant_id__name: n }); if (x) fill(x) }} />}</Field></div></Card>}
      <Card title="Picture and intro video"><div className="va-media">
        <div className="va-pic">{face || row?.photo ? <Avatar size="big" name={name || 'VA'} src={face ? undefined : row.photo} url={face || undefined} /> : <span className="va-blank"><Camera size={34} strokeWidth={1.5} aria-hidden /></span>}<input ref={pic} type="file" accept={PICTURES} className="sr" aria-label="Their picture" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setPhoto(f) }} /><Button icon={Camera} onClick={() => pic.current?.click()}>{photo || row?.photo ? 'Change picture' : 'Add picture'}</Button></div>
        <div className="stack tight">{video ? <div className="picked-file"><Film size={20} /><span className="grow cut"><b>{video.name}</b><small className="soft">{size(video.size)}. It uploads when you save.</small></span><Icon small icon={X} label="Choose another video" onClick={() => setVideo(null)} /></div> : <Drop accept={VIDEOS} title={row?.video ? 'Replace the intro video' : 'Choose the intro video'} text="or drop it here. MP4 or MOV, up to 2 GB." onFiles={(f) => setVideo(f[0]!)} />}{byK.has('video_link') && one(byK.get('video_link')!)}</div>
      </div></Card>
      {PARTS.map(([title, text, keys]) => <Card key={title} title={title} text={text || undefined}><div className="grid2">{keys.map((k) => byK.get(k)).filter((f): f is F => !!f && !f.hide).map(one)}</div></Card>)}
      {more.length > 0 && <Card title="More"><div className="grid2">{more.map(one)}</div></Card>}
      <Card title="Other documents" text="Their CV, ID, certificates, reference letters or anything else."><div className="stack tight">{papers.map((f, i) => <div key={i} className="picked-file"><FileText size={20} /><span className="grow cut"><b>{f.name}</b><small className="soft">{size(f.size)}. It uploads when you save.</small></span><Icon small icon={X} label={`Remove ${f.name}`} onClick={() => setPapers(papers.filter((_, j) => j !== i))} /></div>)}<Drop many title="Attach documents" onFiles={(f) => setPapers([...papers, ...f])} />{row && <p className="faint">What is already attached is on their profile, under Files.</p>}</div></Card>
      {!row && !v.phone && !v.whatsapp && !v.email && <Alert>Without a phone number or an email, the app cannot tell if they were added before.</Alert>}
      <button type="submit" hidden />
    </form>
  </Dialog>{ask && <Confirm title="Leave without saving?" text="What you typed and attached here will be lost." yes="Leave" onYes={() => { draft.clear(); onClose() }} onClose={() => setAsk(false)} />}</>
}
