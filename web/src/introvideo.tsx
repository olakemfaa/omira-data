// The intro video on an application: play it, or add the one somebody sent us because they applied before the form asked for it.
import { useState } from 'react'
import { Download, RefreshCw, Trash2, Undo2 } from 'lucide-react'
import { api, day, download, size, stale, toast, useAct } from './lib.ts'
import { Alert, Button, Confirm, Drop, FileButton } from './ui.tsx'
import { Bar, sendRecording, useUps } from './interviews.tsx'
import { LoudVideo } from './loudvideo.tsx'
import { VIDEOS } from './vaform.tsx'

const fresh = () => stale('/api/applicants', '/api/r/applicants', '/api/r/approved_vas', '/api/approved-vas', '/api/stats', '/api/forms')
const send = (id: string, name: string, f: File) => sendRecording(id, f, { base: `/api/applicants/${id}/video`, what: 'intro video', done: () => { toast(`Intro video saved for ${name}`); fresh() } })
export const toVideo = () => document.getElementById('intro-video')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })

export function IntroVideo({ id, name, x, reload }: { id: string; name: string; x: any; reload: () => void }) {
  const f = x.answers[x.film.item]?.[0], up = useUps((s) => s.list.find((u) => u.id === id)), [kill, setKill] = useState(false), [bad, setBad] = useState(''), [, act] = useAct(), edit = x.film.edit, mine = x.film.team && edit, back = mine && x.film.sent, rest = x.film.resume
  return <div id="intro-video" data-q="film" className="doc play intro-video"><b>Intro video</b>
    {f ? <>{bad === f.id && <Alert tone="warn">This browser cannot play that kind of video. Download it to watch it.</Alert>}<LoudVideo key={f.id} className="va-video" src={`/api/files/${f.id}`} aria-label={`Intro video of ${name}`} onError={() => setBad(f.id)} />{x.film.logo === 'waiting' && <small>The Omira logo is being added. That takes a few minutes, then open this page again.</small>}{x.film.logo === 'failed' && <small>The Omira logo could not be added to this video, so it shows without it.</small>}{x.film.team && <small>Added by {x.film.who ?? 'the team'}, {day(x.film.at)}</small>}{up && <Bar u={up} />}<div className="row wrap">{edit && !up && <FileButton accept={VIDEOS} label="Change video" icon={RefreshCw} onFile={(n) => void send(id, name, n)} />}<Button size="small" icon={Download} onClick={() => download(`/api/files/${f.id}?download=1`)}>Download ({size(f.size)})</Button>{mine && !up && <Button size="small" icon={back ? Undo2 : Trash2} onClick={() => setKill(true)}>{back ? 'Put back the one they sent' : 'Remove'}</Button>}</div>{rest && !up && <small>{rest.name} stopped at {Math.floor((rest.got / rest.size) * 100)}%. Choose it again to carry on.</small>}</> : <small>{x.film.edit ? 'Not added yet. When they send you their video, add it here.' : 'Not added yet'}</small>}
    {!f && (up ? <Bar u={up} /> : edit && <>{rest && <small>{rest.name} stopped at {Math.floor((rest.got / rest.size) * 100)}%. Choose it again to carry on.</small>}<Drop accept={VIDEOS} title="Add their intro video" text="or drop it here. MP4 or MOV, up to 2 GB." onFiles={(l) => { if (l[0]) void send(id, name, l[0]) }} /></>)}
    {kill && <Confirm title={back ? 'Put back the video they sent?' : 'Remove this intro video?'} text={`${back ? 'The one here now is removed, also from' : 'It goes from'} their Approved VA profile and their shortlists${back ? '' : ' too'}. Download it first if you do not have another copy.`} yes={back ? 'Put it back' : 'Remove'} onClose={() => setKill(false)} onYes={async () => { await act(async () => { await api('DELETE', `/api/applicants/${id}/video`); fresh(); reload() }, back ? 'The video they sent is back' : 'Removed'); setKill(false) }} />}</div>
}
