// The intro video, and the card with somebody's video and CV that follows them around the app: their interviews, their team member record and their clients.
import { useEffect, useState } from 'react'
import { FileText, Play } from 'lucide-react'
import { profileUrl, useGet } from './lib.ts'
import { LoudVideo } from './loudvideo.tsx'
import { Alert, Button, Card, Dialog } from './ui.tsx'

/** The video plays here. A phone or computer that cannot play the file can still download it. */
export function Player({ id, src = `/api/files/${id}`, name }: { id?: string; src?: string; name?: string }) {
  const [bad, setBad] = useState(false); useEffect(() => setBad(false), [src])
  return <div className="stack tight">{bad && <Alert tone="warn">This browser cannot play that kind of video. Download it to watch it.</Alert>}<LoudVideo className="va-video" src={src} aria-label={name ? `Intro video of ${name}` : 'Intro video'} onError={() => setBad(true)} /></div>
}
/** Only there when they have a video or a CV. */
export function TheirFilm({ kind, id }: { kind: 'staff' | 'placements' | 'interviews'; id: string }) {
  const base = `/api/their-film/${kind}/${id}`, x = useGet<any>(base).data, [read, setRead] = useState(false); if (!x || (!x.video && !x.link && !x.cv)) return null
  const film = x.video || x.link
  return <Card title={film && x.cv ? 'Intro video and CV' : film ? 'Intro video' : 'CV'}><div className="stack tight">
    {x.video && <Player src={profileUrl(`${base}/video`)} name={x.name} />}{(x.link || x.cv) && <div className="row wrap">{x.link && <a className="btn small" href={x.link} target="_blank" rel="noopener noreferrer"><Play size={16} />Intro video</a>}{x.cv && <Button size="small" icon={FileText} onClick={() => setRead(true)}>Read the CV</Button>}</div>}</div>
    {read && <Dialog full title={`${x.name}, CV`} onClose={() => setRead(false)} foot={<Button kind="main" onClick={() => setRead(false)}>Close</Button>}><div className="cv-pages">{Array.from({ length: x.cv.pages }, (_, i) => <img key={i} src={profileUrl(`${base}/cv/${i + 1}`)} alt={`Page ${i + 1} of ${x.cv.pages}`} loading={i > 1 ? 'lazy' : undefined} />)}</div></Dialog>}</Card>
}
