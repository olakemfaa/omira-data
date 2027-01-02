// The time clock on every page: the picture, clocking in, breaks and clocking out.
import { useEffect, useRef, useState } from 'react'
import { Camera, Coffee, ImageUp, LogIn, LogOut, Play, RotateCcw } from 'lucide-react'
import { api, can, clock, isOwner, stale, toast, useAct, useGet } from './lib.ts'
import { Alert, Button, Card, Dialog, Load, Pick, Text } from './ui.tsx'
import { dayEnds } from './dayreport.tsx'

export function useTick(on = true) { const [, t] = useState(0); useEffect(() => { if (!on) return; const i = setInterval(() => t((x) => x + 1), 1000); return () => clearInterval(i) }, [on]) }
const FRESH = ['/api/team-clock', '/api/clock', '/api/hub', '/api/dashboard', '/api/dialer', '/api/call', '/api/setting', '/api/r/worklogs', '/api/schedule']
/** The team works from Nigeria, so the team clock always shows Nigeria time. */
export const ngTime = (v?: string | null) => (v ? new Date(v).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Lagos' }) : '')
export const late = (m: number) => (m < 60 ? `${m} min late` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''} late`)
export const span = (s: number) => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` }
export const worked = (k: any) => Math.max(0, (Date.parse(k.break_at ?? new Date().toISOString()) - Date.parse(k.started_at)) / 1000 - (k.break_seconds ?? 0))
/** Who has a clock: everybody with the team clock-in, except the main admin. */
export const clocks = () => can('teamclock', 1) && !isOwner()
/** Opens the picture for clocking in or out from any page. Whatever was waiting for it goes on afterwards. */
export const askClock = (what: 'in' | 'out', then?: () => unknown) => { dispatchEvent(new CustomEvent('clock-shot', { detail: { what, then } })) }

/** Makes a picture small enough for a slow connection. */
async function small(src: CanvasImageSource, w: number, h: number): Promise<Blob> { const k = Math.min(1, 900 / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k); c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height); return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('The picture could not be read. Try again.'))), 'image/jpeg', 0.82)) }
/** The camera, inside the page. Without one, or without permission, a picture can be attached. */
function Shot({ onPick, need }: { onPick: (b: Blob | null) => void; need: boolean }) {
  const video = useRef<HTMLVideoElement>(null), file = useRef<HTMLInputElement>(null), live = useRef<MediaStream | null>(null), [pic, setPic] = useState(''), [state, setState] = useState<'wait' | 'on' | 'none'>('wait'), [n, setN] = useState(0)
  const stop = () => { live.current?.getTracks().forEach((t) => t.stop()); live.current = null }
  useEffect(() => { let here = true; if (pic) return; setState('wait'); if (!navigator.mediaDevices?.getUserMedia) { setState('none'); return } navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } }, audio: false }).then((s) => { if (!here) { s.getTracks().forEach((t) => t.stop()); return } live.current = s; if (video.current) { video.current.srcObject = s; void video.current.play().catch(() => undefined) } setState('on') }, () => { if (here) setState('none') }); return () => { here = false; stop() } }, [pic, n])
  useEffect(() => () => { if (pic) URL.revokeObjectURL(pic) }, [pic])
  const use = (b: Blob) => { onPick(b); setPic(URL.createObjectURL(b)); stop() }
  // A slow camera is open before its first picture is there, so a quick press waits for it.
  const take = async () => { const v = video.current; if (!v) return; for (let i = 0; i < 50 && !(v.videoWidth && v.readyState >= 2); i++) await new Promise((r) => setTimeout(r, 100)); if (!live.current) return; if (!v.videoWidth) { toast('The camera is not ready yet. Try again, or attach a picture.'); return } use(await small(v, v.videoWidth, v.videoHeight)) }
  const attach = async (f?: File) => { if (!f) return; try { const b = await createImageBitmap(f); use(await small(b, b.width, b.height)) } catch { toast('That picture cannot be opened here. Try a JPG or PNG.') } }
  return <div className="stack"><div className="shot">{pic ? <img src={pic} alt="The picture you took" /> : <><video ref={video} playsInline muted aria-label="Camera" style={{ display: state === 'on' ? undefined : 'none' }} />{state !== 'on' && <div className="shot-none"><Camera size={34} /><p>{state === 'wait' ? 'Opening the camera. Press Allow if you are asked.' : 'The camera is not open. Allow it in the browser, or attach a picture.'}</p></div>}</>}</div>
    <div className="row wrap" style={{ justifyContent: 'center' }}>{pic ? <Button icon={RotateCcw} onClick={() => { setPic(''); onPick(null) }}>Take another</Button> : <>{state === 'on' && <Button kind={need ? 'main' : undefined} size="big" icon={Camera} onClick={() => void take()}>Take picture</Button>}{state === 'none' && <Button icon={RotateCcw} onClick={() => setN(n + 1)}>Try the camera again</Button>}<Button size={state === 'on' ? 'big' : undefined} kind={state === 'none' && need ? 'main' : undefined} icon={ImageUp} onClick={() => file.current?.click()}>Attach a picture</Button></>}</div>
    <input ref={file} hidden type="file" accept="image/*" aria-label="Picture" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void attach(f) }} /></div>
}
/** Waits on every page for a Clock in or Clock out button. */
export function ClockHost() {
  const [on, setOn] = useState<{ what: 'in' | 'out'; then?: () => unknown } | null>(null), d = useGet<any>(on ? '/api/team-clock/me' : null), [pic, setPic] = useState<Blob | null>(null), [client, setClient] = useState(''), [note, setNote] = useState(''), [busy, act] = useAct(); useTick(!!on)
  useEffect(() => { const f = (e: Event) => { setPic(null); setNote(''); setClient(''); setOn((e as CustomEvent).detail) }; addEventListener('clock-shot', f); return () => removeEventListener('clock-shot', f) }, []); if (!on) return null
  const x = d.data, into = on.what === 'in', k = x?.open, L = into ? x?.clients ?? [] : [], behind = into && x?.due ? Math.floor((Date.now() - Date.parse(x.due)) / 60_000) : 0, shut = () => setOn(null)
  const go = async () => { const b = new FormData(); if (into && (client || L[0])) b.append('clientId', client || L[0].id); if (!into && note.trim()) b.append('note', note.trim()); if (pic) b.append('file', pic, `clock-${on.what}.jpg`); let r: any; if (!(await act(async () => { r = await api('POST', `/api/team-clock/${on.what}`, b); stale(...FRESH) }))) return; toast(into ? (r.late ? `You are clocked in, ${late(r.late)}` : 'You are clocked in. Have a good day.') : `You are clocked out after ${span(r.worked)}${r.late ? `, ${late(r.late)}` : ''}. Well done today.`); const then = on.then; shut(); await then?.(); if (!into) void dayEnds() }
  return <Dialog title={into ? 'Clock in' : 'Clock out'} text={into ? 'Take a picture. The time is added for you, and the whole team sees it.' : k ? `You worked ${span(worked(k))}.` : undefined} onClose={shut} foot={<><Button onClick={shut}>{into ? 'Not now' : 'Keep working'}</Button><Button kind={into && !pic ? undefined : 'main'} icon={into ? LogIn : LogOut} busy={busy} disabled={into && (!pic || !!k || (L.length > 1 && !client))} onClick={() => void go()}>{into ? 'Clock in' : 'Clock out'}</Button></>}><Load of={d} h={120}>{() => into && k ? <Alert tone="good">You are already clocked in, since {ngTime(k.started_at)}.</Alert> : <div className="stack">
    <p className="center"><b style={{ font: '800 34px/1 var(--head)' }}>{ngTime(new Date().toISOString())}</b><span className="soft" style={{ display: 'block' }}>Nigeria time{x?.due && into ? `. You start at ${ngTime(x.due)}` : ''}</span></p>{behind > (x?.grace ?? 5) && <Alert tone="warn">You are late. The team sees it, and HR is told.</Alert>}
    {L.length > 1 && <Pick label="Who are you working for?" any="Who are you working for?" value={client} options={L.map((c: any) => [c.id, c.name])} onChange={setClient} />}<Shot need={into} onPick={setPic} />{!into && <><p className="faint center">A picture is optional when you clock out.</p><Text label="What did you finish today? (optional)" long value={note} onChange={setNote} /></>}</div>}</Load></Dialog>
}
/** Your own clock: in, on a break, out. The same one shows on the team page, the dashboard and the work log. */
export function ClockCard() {
  const d = useGet<any>(clocks() ? '/api/team-clock/me' : null, 60), k = d.data?.open, [busy, act] = useAct(); useTick(!!k); if (!clocks()) return null
  const to = (x: string, said: string) => act(async () => { await api('POST', `/api/team-clock/${x}`, {}); stale(...FRESH) }, said)
  return <Card><Load of={d} h={76}>{(x) => <div className="row wrap" style={{ gap: 18, justifyContent: 'space-between' }}>{k ? <div className="row wrap" style={{ gap: 16 }}>{k.photo && <img className="shot-mini" src={`/api/files/${k.photo}`} alt="" />}<b role="timer" style={{ font: '800 40px/1 var(--head)' }}>{clock(worked(k))}</b><div><b>{k.break_at ? 'On a break' : 'You are clocked in'}</b><p className="soft">{k.break_at ? `Since ${ngTime(k.break_at)}` : `Since ${ngTime(k.started_at)}${k.late ? `, ${late(k.late)}` : ''}`}</p></div></div>
    : <div><h2 style={{ fontSize: 22 }}>You are clocked out</h2><p className="soft">{x.due ? `You start at ${ngTime(x.due)} Nigeria time.` : 'Take a picture to clock in. The time is added for you.'}</p></div>}
    <div className="row wrap">{!k ? <Button kind="main" size="big" icon={LogIn} onClick={() => askClock('in')}>Clock in</Button> : <>{k.break_at ? <Button size="big" icon={Play} busy={busy} onClick={() => to('back', 'Welcome back')}>Back to work</Button> : <Button size="big" icon={Coffee} busy={busy} onClick={() => to('break', 'Enjoy your break')}>Take a break</Button>}<Button kind="main" size="big" icon={LogOut} onClick={() => askClock('out')}>Clock out</Button></>}</div></div>}</Load></Card>
}
