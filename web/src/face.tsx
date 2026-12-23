// The profile picture everybody on the team adds: a clear picture of their face.
// It is made smaller on the device before it is sent, so it works on a slow connection too.
import { useRef, useState } from 'react'
import { Camera, Check as Tick, Image as Picture, UserRound } from 'lucide-react'
import { Button } from './ui.tsx'

const TYPES = 'image/jpeg,image/png,image/webp'
/** Reads a picture, checks it can really be seen, and gives it back as a small JPG. The reason is thrown when it cannot be used. */
export async function readFace(f: File): Promise<string> {
  if (!/^image\//.test(f.type) && !/\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)) throw new Error('Choose a picture, not another kind of file.')
  const url = URL.createObjectURL(f)
  try {
    const img = new Image(); img.src = url; await img.decode().catch(() => { throw new Error('That picture could not be opened. Choose a JPG or PNG picture.') })
    const w = img.naturalWidth, h = img.naturalHeight; if (Math.min(w, h) < 200) throw new Error('That picture is too small to see your face. Choose a bigger one.')
    const k = Math.min(1, 1000 / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k)
    const x = c.getContext('2d', { willReadFrequently: true })!; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height)
    const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0, sum = 0, sq = 0; for (let i = 0; i < d.length; i += 64) { const v = d[i]! * .3 + d[i + 1]! * .59 + d[i + 2]! * .11; n++; sum += v; sq += v * v }
    const mean = sum / n, spread = Math.sqrt(Math.max(0, sq / n - mean * mean)); if (spread < 6) throw new Error('That picture looks blank. Choose one that shows your face.'); if (mean < 28) throw new Error('That picture is too dark to see your face. Take it in good light.')
    return c.toDataURL('image/jpeg', .86)
  } finally { URL.revokeObjectURL(url) }
}
/** The picture as a file, for the places that send files. The data: URL is decoded here, not fetched: a fetch of a data: URL is blocked by our connect-src CSP, which would fail the upload with "Failed to fetch". */
export function faceFile(v: string): File {
  const comma = v.indexOf(','), bin = atob(comma < 0 ? v : v.slice(comma + 1)), u8 = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i)
  return new File([u8], 'face.jpg', { type: 'image/jpeg' })
}

export function Face({ value, onChange, wrong }: { value: string; onChange: (v: string) => void; wrong?: string }) {
  const pick = useRef<HTMLInputElement>(null), shoot = useRef<HTMLInputElement>(null), [bad, setBad] = useState(''), [busy, setBusy] = useState(false), touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  const take = async (f?: File) => { if (!f) return; setBusy(true); setBad(''); try { onChange(await readFace(f)) } catch (e: any) { setBad(e.message) } finally { setBusy(false) } }
  const box = (ref: typeof pick, label: string, camera?: boolean) => <input ref={ref} hidden type="file" accept={TYPES} aria-label={label} {...(camera ? { capture: 'user' as const } : {})} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void take(f) }} />
  const said = bad || wrong
  return <div className={`field face ${said ? 'off' : ''}`}><span className="lab">Your profile picture<span className="need"> (needed)</span></span>
    <div className="face-row"><button type="button" className={`face-pic ${value ? 'has' : ''}`} aria-label={value ? 'Change your picture' : 'Choose your picture'} onClick={() => pick.current?.click()}>{value ? <img src={value} alt="Your picture" /> : <UserRound size={54} strokeWidth={1.4} aria-hidden />}</button>
      <div className="face-say"><b>It must be a clear picture that shows your face.</b><ul><li><Tick size={15} aria-hidden />Look at the camera, in good light</li><li><Tick size={15} aria-hidden />Only you in the picture</li><li><Tick size={15} aria-hidden />No sunglasses, mask, logo or cartoon</li></ul></div></div>
    <div className="row wrap">{touch && <Button kind={value ? undefined : 'main'} icon={Camera} busy={busy} onClick={() => shoot.current?.click()}>{value ? 'Take it again' : 'Take a picture'}</Button>}<Button icon={Picture} busy={busy} onClick={() => pick.current?.click()}>{value ? 'Choose another' : 'Choose a picture'}</Button></div>
    {box(pick, 'Choose a picture of your face')}{touch && box(shoot, 'Take a picture of your face', true)}
    {value && !said && <small>Can you see your face clearly? If not, choose another picture.</small>}{said && <span className="wrong" role="alert">{said}</span>}
  </div>
}
