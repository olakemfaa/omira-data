// Installing OMIRA DATA as an app. Chrome and Edge offer the install prompt once, early, so it is caught at start-up and kept for the Install button.
import { useEffect, useState } from 'react'

type Prompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
let waiting: Prompt | null = null, done = false
const seen = new Set<() => void>(), tell = () => seen.forEach((f) => f())

export const installed = () => done || matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true
export const iphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export function watchInstall() {
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); waiting = e as Prompt; tell() })
  addEventListener('appinstalled', () => { waiting = null; done = true; tell() })
}

export const canInstall = () => !!waiting
/** Opens the browser's own install window. Returns true when the person said yes. */
export async function install() {
  const p = waiting; if (!p) return false
  waiting = null; tell(); await p.prompt()
  return (await p.userChoice).outcome === 'accepted'
}

export function useInstall() {
  const [, bump] = useState(0)
  useEffect(() => { const f = () => bump((n) => n + 1); seen.add(f); return () => { seen.delete(f) } }, [])
  return { ready: !!waiting, installed: installed(), iphone: iphone() }
}
