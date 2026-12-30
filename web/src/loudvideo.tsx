// A video of somebody talking, always loud enough. People record on phones held far away, so most of these arrive at a tenth of a normal volume.
// The sound is measured while it plays and lifted to the same good level for everybody, and the control under it makes it louder still.
import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { Minus, Plus, Volume2 } from 'lucide-react'

/** What every voice is brought to, how much it may be lifted (in decibels), and the steps of the control. 1 is our own normal. */
const GOAL = -15, MOST = 32, STEPS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8], KEY = 'omira.videoboost'
const saved = () => { try { const n = Number(localStorage.getItem(KEY)); return STEPS.includes(n) ? n : 1 } catch { return 1 } }
const db = (x: number) => 10 * Math.log10(x + 1e-12), session = (type: string) => { const s = (navigator as any).audioSession; if (s) try { s.type = type } catch { /* Only newer iPhones have it. */ } }
/** How loud each video turned out to be, so it starts right the second time. */
const known = new Map<string, number>(); let ctx: AudioContext | undefined
const curve = (() => { const K = new Float32Array(2049); for (let i = 0; i < K.length; i++) { const x = (i / 1024 - 1) * 4, y = Math.abs(x); K[i] = Math.sign(x) * (y < 0.7 ? y : 0.7 + 0.28 * Math.tanh((y - 0.7) / 0.28)) } return K })()
/** The control. Turning it down makes the end quieter. Turning it up drives the voice harder and pushes the end up too, or the last steps would hold all of it back. */
const OUT = 1.2, drive = (b: number) => Math.max(1, b), end = (b: number) => 0.25 * (b <= 1 ? OUT * b : Math.min(2, OUT * b ** 0.3))
type Chain = { ear: AnalyserNode; lift: GainNode; extra: GainNode; down: GainNode; off: () => void }
function wire(v: HTMLVideoElement, c: AudioContext, boost: number, lift0: number): Chain {
  const src = c.createMediaElementSource(v), low = c.createBiquadFilter(), ear = c.createAnalyser(), lift = c.createGain(), extra = c.createGain(), hold = c.createDynamicsCompressor(), down = c.createGain(), soft = c.createWaveShaper(), clear = c.createBiquadFilter(), push = c.createGain(), cap = c.createDynamicsCompressor()
  low.type = 'highpass'; low.frequency.value = 100; clear.type = 'peaking'; clear.frequency.value = 2800; clear.Q.value = 0.7; clear.gain.value = 3; ear.fftSize = 8192; lift.gain.value = 10 ** (lift0 / 20); extra.gain.value = drive(boost)
  // The part of a voice that makes words clear is lifted a little. Sudden loud moments are held back, so the rest can be pushed up twice as far, held once more,
  // and the last step rounds off what is still too much. Measured on real speech: about 5 decibels louder than one hold alone, without a crackle.
  hold.threshold.value = -14; hold.knee.value = 8; hold.ratio.value = 8; hold.attack.value = 0.003; hold.release.value = 0.2; push.gain.value = 2; cap.threshold.value = -6; cap.knee.value = 3; cap.ratio.value = 20; cap.attack.value = 0.001; cap.release.value = 0.08; down.gain.value = end(boost); soft.curve = curve
  src.connect(low); low.connect(ear); low.connect(clear).connect(lift).connect(extra).connect(hold).connect(push).connect(cap).connect(down).connect(soft).connect(c.destination)
  return { ear, lift, extra, down, off: () => { for (const n of [src, low, clear, ear, lift, extra, hold, push, cap, down, soft]) n.disconnect() } }
}

/** `bare` leaves out the control: the video is only brought to the normal level. */
export function LoudVideo({ src, bare, ...rest }: Omit<ComponentProps<'video'>, 'src'> & { src: string; bare?: boolean }) {
  const el = useRef<HTMLVideoElement>(null), chain = useRef<Chain | null>(null), [boost, setBoost] = useState(saved), now = useRef(boost), [plain, setPlain] = useState(false), at = useRef(0), join = useRef<() => void>(() => undefined); now.current = boost
  useEffect(() => { const c = chain.current; if (!c) return; c.extra.gain.setTargetAtTime(drive(boost), ctx!.currentTime, 0.05); c.down.gain.setTargetAtTime(end(boost), ctx!.currentTime, 0.05) }, [boost])
  useEffect(() => {
    const v = el.current; if (!v || plain || !('AudioContext' in window)) return; let gone = false, timer = 0, still = 0, floor = -48, waited = 0; const heard: number[] = []
    const level = () => { const m = heard.reduce((a, x) => a + x, 0) / heard.length, h = heard.filter((x) => x > m / 10); return db(h.reduce((a, x) => a + x, 0) / h.length) }, liftOf = (l: number) => Math.max(0, Math.min(MOST, GOAL - l))
    const listen = () => {
      const c = chain.current; if (!c || v.paused || v.seeking || v.muted || v.volume < 0.02) return; if (ctx!.state !== 'running') { void ctx!.resume().catch(() => undefined); return }
      const d = new Float32Array(c.ear.fftSize); c.ear.getFloatTimeDomainData(d); let e = 0; for (const x of d) e += x * x; e /= d.length
      // No sound at all comes out of some phones this way. Then the video goes back to playing the plain way, from the same place.
      if (e === 0) { if (++still > 32) { at.current = v.currentTime; setPlain(true) } return } still = 0
      e /= v.volume ** 2; if (db(e) < floor) { if (!heard.length && ++waited > 40) floor = -62; return } heard.push(e); if (heard.length > 3000) heard.shift()
      if (heard.length > 3) { const l = level(); known.set(src, l); c.lift.gain.setTargetAtTime(10 ** (liftOf(l) / 20), ctx!.currentTime, 0.25) }
    }
    const start = async () => { ctx ??= new AudioContext(); session('playback'); if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => undefined), new Promise((r) => setTimeout(r, 1500))]); if (gone || chain.current || ctx.state !== 'running') return; chain.current = wire(v, ctx, now.current, known.has(src) ? liftOf(known.get(src)!) : 14) }
    const play = () => { void start().catch(() => undefined); clearInterval(timer); timer = window.setInterval(listen, 120) }, stop = () => { clearInterval(timer); session('auto') }
    // Phones only let sound be worked on after a tap, so a tap on the video or on the control gets it ready.
    const arm = () => { ctx ??= new AudioContext(); if (ctx.state !== 'running') void ctx.resume().catch(() => undefined) }; join.current = () => { arm(); if (!v.paused && !chain.current) play() }
    v.addEventListener('pointerup', arm); v.addEventListener('play', play); v.addEventListener('pause', stop); v.addEventListener('ended', stop); if (!v.paused) play()
    return () => { gone = true; if (timer) stop(); v.removeEventListener('pointerup', arm); v.removeEventListener('play', play); v.removeEventListener('pause', stop); v.removeEventListener('ended', stop); chain.current?.off(); chain.current = null }
  }, [src, plain])
  const n = STEPS.indexOf(boost), set = (k: number) => { const x = STEPS[Math.max(0, Math.min(STEPS.length - 1, k))]!; setBoost(x); try { localStorage.setItem(KEY, String(x)) } catch { /* private browsing */ } join.current(); const v = el.current; if (v && x > 1) { v.muted = false; if (v.volume < 1) v.volume = 1 } }
  const film = <video key={src + plain} ref={el} src={src} controls playsInline preload="metadata" {...rest} onLoadedMetadata={(e) => { if (plain && at.current) { e.currentTarget.currentTime = at.current; at.current = 0; void e.currentTarget.play().catch(() => undefined) } }} />
  if (bare || plain) return film
  return <div className="loud">{film}<div className="loud-bar" role="group" aria-label="Extra volume"><Volume2 size={18} aria-hidden /><span className="loud-name">Volume</span><button type="button" aria-label="Quieter" disabled={n === 0} onClick={() => set(n - 1)}><Minus size={18} /></button><input type="range" min={0} max={STEPS.length - 1} step={1} value={n} aria-label="Volume of the video" aria-valuetext={`${boost * 100}%`} onChange={(e) => set(Number(e.target.value))} /><button type="button" aria-label="Louder" disabled={n === STEPS.length - 1} onClick={() => set(n + 1)}><Plus size={18} /></button><b>{boost * 100}%</b></div></div>
}
