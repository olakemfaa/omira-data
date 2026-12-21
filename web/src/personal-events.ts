import type { Personal } from '../../shared/personal.ts'

const notes: Record<string, number[]> = { Chime:[660,988], Glass:[1175,1568], Ripple:[523,659,784], 'Soft bell':[740] }
let audio: AudioContext | undefined
export function armSound() {
  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') void audio.resume().catch(() => {})
  } catch { /* Sound is optional on devices without Web Audio. */ }
}
export function playTone(name: string) {
  const tune = notes[name]
  if (!tune) return
  armSound()
  const ctx = audio
  if (!ctx) return
  tune.forEach((hz,i) => {
    const osc = ctx.createOscillator(), gain = ctx.createGain(), t = ctx.currentTime + i*.12
    osc.frequency.value = hz
    gain.gain.setValueAtTime(.0001,t)
    gain.gain.exponentialRampToValueAtTime(.075,t+.015)
    gain.gain.exponentialRampToValueAtTime(.0001,t+.58)
    osc.connect(gain).connect(ctx.destination)
    osc.start(t)
    osc.stop(t+.6)
  })
}
export function newNotes(p: Personal, chat: boolean, notes: any[]) {
  if (chat) playTone(p.messages)
  if (notes.some(n => n.title === 'Task finished')) playTone(p.tasks)
  if (notes.some(n => n.link?.startsWith('/r/meetings') || /^Meeting\b/.test(n.title))) playTone(p.appointments)
}
export function win(message: string) {
  window.dispatchEvent(new CustomEvent('omira-win',{detail:message}))
}
export function savedMoment(p: Personal, method: string, url: string, data: any) {
  if (method !== 'POST' && method !== 'PATCH') return
  const task = /^\/api\/r\/tasks\//.test(url) && (data?.status || data?.set?.status) === 'Done'
  const meeting = method === 'POST' && (url === '/api/r/meetings' ||
    (/^\/api\/(dialer\/wrap|calls(\/[^/]+\/result)?)$/.test(url) && (data?.wrap?.outcome || data?.outcome) === 'Meeting booked'))
  const client = /^\/api\/r\/clients(\/[^/]+)?$/.test(url) && data?.status === 'Active'
  if (task) playTone(p.tasks)
  if (meeting) playTone(p.appointments)
  if (p.victories && (task || meeting || client)) win(task ? 'Task completed' : meeting ? 'Meeting booked' : 'A client is active')
}
