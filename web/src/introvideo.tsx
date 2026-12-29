// The intro video on an application: play it, or add the one somebody sent us because they applied before the form asked for it.
import { useState } from 'react'
import { api, day, download, size, stale, toast, useAct } from './lib.ts'
import { Alert, Button, Confirm, Drop } from './ui.tsx'
import { Bar, sendRecording, useUps } from './interviews.tsx'
import { LoudVideo } from './loudvideo.tsx'
import { VIDEOS } from './vaform.tsx'

const fresh = () => stale('/api/applicants', '/api/r/applicants', '/api/r/approved_vas', '/api/approved-vas', '/api/stats', '/api/forms')
const send = (id: string, name: string, f: File) => sendRecording(id, f, { base: `/api/applicants/${id}/video`, what: 'intro video', done: () => { toast(`Intro video added to ${name}`); fresh() } })
export const toVideo = () => document.getElementById('intro-video')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })

export function IntroVideo({ id, name, x, reload }: { id: string; name: string; x: any; reload: () => void }) {
  const f = x.answers[x.film.item]?.[0], up = useUps((s) => s.list.find((u) => u.id === id)), [kill, setKill] = useState(false), [bad, setBad] = useState(''), [, act] = useAct(), add = x.film.edit && (!f || x.film.team), rest = x.film.resume
  return <div id="intro-video" className="doc play intro-video"><b>Intro video</b>
    {f ? <>{bad === f.id && <Alert tone="warn">This browser cannot play that kind of video. Download it to watch it.</Alert>}<LoudVideo key={f.id} className="va-video" src={`/api/files/${f.id}`} aria-label={`Intro video of ${name}`} onError={() => setBad(f.id)} />{x.film.logo === 'waiting' && <small>The Naijomi logo is being added. That takes a few minutes, then open this page again.</small>}{x.film.logo === 'failed' && <small>The Naijomi logo could not be added to this video, so it shows without it.</small>}{x.film.team && <small>Added by {x.film.who ?? 'the team'}, {day(x.film.at)}</small>}<div className="row wrap"><button className="link" onClick={() => download(`/api/files/${f.id}?download=1`)}>Download ({size(f.size)})</button>{add && <button className="link" onClick={() => setKill(true)}>Remove</button>}</div></> : <small>{x.film.edit ? 'Not added yet. When they send you their video, add it here.' : 'Not added yet'}</small>}
    {up ? <Bar u={up} /> : add && <>{rest && !f && <small>{rest.name} stopped at {Math.floor((rest.got / rest.size) * 100)}%. Choose it again to carry on.</small>}<Drop accept={VIDEOS} title={f ? 'Replace this video' : 'Add their intro video'} text="or drop it here. MP4 or MOV, up to 2 GB." onFiles={(l) => { if (l[0]) void send(id, name, l[0]) }} /></>}
    {kill && <Confirm title="Remove this intro video?" text="It goes from their Approved VA profile and their shortlists too. Download it first if you do not have another copy." yes="Remove" onClose={() => setKill(false)} onYes={async () => { await act(async () => { await api('DELETE', `/api/applicants/${id}/video`); fresh(); reload() }, 'Removed'); setKill(false) }} />}</div>
}
