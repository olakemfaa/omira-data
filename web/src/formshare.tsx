// Sending a form: its link, and a QR code in Naijomi green with the logo, ready to send or print. And deleting one.
import { useEffect, useState } from 'react'
import { Copy, Download, Link2, Mail, MessageCircle, Share2 } from 'lucide-react'
import { api, copy, go, isAdmin, many, stale, toast, useAct, useGet } from './lib.ts'
import { Alert, Button, Confirm, Dialog, Field, Load, Wait } from './ui.tsx'

const load = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('The picture could not be made. Try again.')); i.src = src })
/** One picture to send or print: the logo, the code, and what to do with it. */
async function poster(qr: string, words: string, link: string): Promise<Blob> {
  const W = 1200, H = 1640, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!, side = 940
  const [logo, code] = await Promise.all([load('/naijomi-logo.svg'), load('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qr)), document.fonts.load('600 78px Poppins'), document.fonts.load('500 34px Poppins')])
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); const lw = 720, lh = lw * 447 / 1280; g.drawImage(logo, (W - lw) / 2, 74, lw, lh); g.drawImage(code, (W - side) / 2, 350, side, side)
  g.fillStyle = '#007a3f'; g.fillRect(0, 1330, W, H - 1330); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '600 78px Poppins, sans-serif'; g.fillText(words, W / 2, 1478)
  const short = link.replace(/^https?:\/\//, ''); let px = 38; do g.font = `500 ${px}px Poppins, sans-serif`; while (g.measureText(short).width > W - 120 && --px > 16); g.fillStyle = '#e6f4ec'; g.fillText(short, W / 2, 1556)
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('The picture could not be made. Try again.'))), 'image/png'))
}
const keep = (b: Blob, name: string) => { const a = document.createElement('a'), u = URL.createObjectURL(b); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60_000) }

export function ShareForm({ id, onClose }: { id: string; onClose: () => void }) {
  const d = useGet<any>(`/api/forms/${id}`)
  return <Dialog title="Send this form" text={d.data?.form.title} onClose={onClose}><Load of={d}>{(x) => <Body x={x} reload={d.reload} />}</Load></Dialog>
}
function Body({ x, reload }: { x: any; reload: () => void }) {
  const f = x.form, link: string = x.link, [busy, act] = useAct(), [pic, setPic] = useState<{ b: Blob; u: string } | null>(null), [bad, setBad] = useState(''), boss = isAdmin(), words = f.kind === 'application' ? 'Scan to apply' : f.settings?.quiz ? 'Scan to start' : 'Scan to fill in'
  const turn = (on: boolean) => act(async () => { await api('POST', '/api/forms-link', { on }); reload(); stale('/api/forms') }, on ? 'The link is on. It can take a minute to start working' : 'The link is off'), name = `${f.slug}-qr-code`, embed = `<iframe src="${link}" width="100%" height="900" style="border:0" title="${f.title.replace(/"/g, '&quot;')}"></iframe>`
  useEffect(() => { let u = '', on = true; setPic(null); setBad(''); poster(x.qr, words, link).then((b) => { if (on) { u = URL.createObjectURL(b); setPic({ b, u }) } }, (e) => on && setBad((e as Error).message)); return () => { on = false; if (u) URL.revokeObjectURL(u) } }, [x.qr, words, link])
  const file = pic && new File([pic.b], name + '.png', { type: 'image/png' }), phone = matchMedia('(pointer: coarse)').matches, share = !!file && phone && !!navigator.canShare?.({ files: [file] }), text = `${f.title}\n${link}`
  return <div className="stack">
    {!x.online && <Alert tone="warn" acts={boss ? <Button kind="main" size="small" icon={Link2} busy={busy} onClick={() => turn(true)}>Turn on the link</Button> : undefined}><b>This link only opens on this computer.</b> Turn it on and anyone you send it to can fill in the form. They see your forms and nothing else in the app.</Alert>}
    {x.online && !x.shared?.whole && <Alert tone="good" acts={boss ? <Button size="small" busy={busy} onClick={() => turn(false)}>Turn off</Button> : undefined}><b>Anyone with this link can fill in the form.</b> It works while this computer is on and awake. It changes when the computer restarts, so do not print it yet.</Alert>}
    {f.status !== 'Open' && <Alert tone="warn" acts={<Button size="small" onClick={() => go(`/forms/${f.id}`)}>Go to the form</Button>}><b>{f.status === 'Draft' ? 'This form is still a draft.' : 'This form is closed.'}</b> People who open the link cannot answer until you press “Open this form”.</Alert>}
    <Field label="Link">{(id) => <input id={id} className="in" readOnly value={link} onFocus={(e) => e.target.select()} />}</Field>
    <div className="row wrap"><Button kind="main" icon={Copy} onClick={() => void copy(link, 'Link copied')}>Copy link</Button><Button icon={MessageCircle} onClick={() => open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener')}>WhatsApp</Button><Button icon={Mail} onClick={() => { location.href = `mailto:?subject=${encodeURIComponent(f.title)}&body=${encodeURIComponent(link)}` }}>Email</Button></div>
    <h3>QR code</h3>
    <div className="form-qr">{bad ? <Alert tone="bad">{bad}</Alert> : pic ? <img src={pic.u} width={1200} height={1640} alt={`QR code that opens ${f.title}`} /> : <Wait n={3} />}
      <div className="stack"><p className="soft">Point a phone camera at it and the form opens. Send the picture, or print it on a flyer.</p>
        {share && <Button kind="main" icon={Share2} onClick={() => { navigator.share({ files: [file!] }).catch((e) => { if ((e as Error).name !== 'AbortError') toast('The phone could not send it. Download the picture instead.', { bad: true }) }) }}>Send the picture</Button>}
        <Button icon={Download} disabled={!pic} onClick={() => pic && keep(pic.b, name + '.png')}>Download picture</Button>
        {!phone && typeof ClipboardItem !== 'undefined' && <Button icon={Copy} disabled={!pic} onClick={() => { navigator.clipboard.write([new ClipboardItem({ 'image/png': pic!.b })]).then(() => toast('Picture copied'), () => toast('This browser could not copy it. Download the picture instead.', { bad: true })) }}>Copy picture</Button>}
        <button type="button" className="link" onClick={() => keep(new Blob([x.qr], { type: 'image/svg+xml' }), name + '.svg')}>Only the code, for a printer (SVG)</button></div></div>
    <details><summary>Put it on a website</summary><div className="row" style={{ marginTop: 10 }}><input className="in" readOnly aria-label="Code for a website" value={embed} onFocus={(e) => e.target.select()} /><Button icon={Copy} onClick={() => void copy(embed)}>Copy</Button></div></details></div>
}

export function DeleteForm({ f, onClose, done }: { f: { id: string; title: string; kind: string; status: string; responses: number }; onClose: () => void; done?: () => void }) {
  return <Confirm title={`Delete “${f.title}”?`} yes="Delete" onClose={onClose} text={<>{f.status === 'Open' ? 'It is open now. Its link and QR code stop working straight away. ' : 'Its link and QR code stop working. '}{f.responses ? `It moves to Deleted forms with its ${many(f.responses, 'answer')}${f.kind === 'application' ? '. The people who applied on it leave the Applications list and its numbers, and nobody is deleted' : ''}. ` : 'It moves to Deleted forms. '}You can bring it back from there.</>}
    onYes={async () => { try { await api('DELETE', `/api/forms/${f.id}`) } catch (e) { toast((e as Error).message, { bad: true }); return } stale('/api/forms'); toast('Form deleted', { undo: () => { api('POST', `/api/forms/${f.id}/restore`).then(() => { stale('/api/forms'); toast('Form brought back') }, (e) => toast((e as Error).message, { bad: true })) } }); done?.() }} />
}
