// Turning on pop-up (web push) notifications and keeping each device signed up.
// Used by the settings card, the sign-in nudge, and a quiet re-check every time the app opens,
// so a device that was ever allowed keeps getting notifications across sign-ins and key changes — on every device.
import { useEffect, useState } from 'react'
import { api, get } from './lib.ts'

const key = (s: string) => { const b = atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, (c) => c.charCodeAt(0)) }
/** This browser can show web-push pop-ups. iPhone browsers can only do it from the installed Home Screen app. */
export const pushReady = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && isSecureContext
export const pushAllowed = () => pushReady() && Notification.permission === 'granted'
/** Not yet decided on this device: a good moment to ask. */
export const pushAsk = () => pushReady() && Notification.permission === 'default'

/** Sign this device up and tell the server. Assumes permission is already granted. `asked` means somebody pressed the switch: it replaces an old sign-up: one that has gone dead is still accepted, but nothing arrives. */
async function send(asked = false) {
  const pk = get().session?.pushKey; if (!pk) return false
  const r = await navigator.serviceWorker.ready; let s = await r.pushManager.getSubscription(), was: string | undefined
  if (s && asked) { was = s.endpoint; await s.unsubscribe(); s = null }
  s ??= await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(pk) }); const j = s.toJSON()
  await api('POST', '/api/push/subscribe', { endpoint: j.endpoint, keys: j.keys, asked, ...(was && was !== j.endpoint ? { was } : {}) }); return true
}
/** The end of this device's push address, to find it in the list. Empty when it is not signed up. */
const pushTail = async () => { try { return pushReady() ? (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription())?.endpoint.slice(-24) ?? '' : '' } catch { return '' } }
/** The newest version of the small helper that shows pop-ups must be running before a test can be trusted. */
async function newest() { try { const r = await navigator.serviceWorker.ready; await r.update(); const w = r.installing ?? r.waiting; if (w) await Promise.race([new Promise<void>((done) => { w.addEventListener('statechange', () => { if (w.state === 'activated') done() }) }), new Promise((done) => setTimeout(done, 4000))]) } catch { /* offline, or already the newest */ } }
export type PushTest = 'blocked' | 'off' | 'refused' | 'lost' | 'hidden' | 'arrived'
/** Sends a test and says how far it got on this device. */
export async function testThisDevice(wait = 15_000): Promise<{ how: PushTest; why?: string }> {
  if (Notification.permission !== 'granted') return { how: 'blocked' }
  await newest(); const mine = await pushTail(); if (!mine) return { how: 'off' }
  const test = crypto.randomUUID(); let hear!: (e: MessageEvent) => void
  const came = new Promise<boolean | null>((done) => { hear = (e) => { if (e.data?.pushed === test) done(!!e.data.shown) }; navigator.serviceWorker.addEventListener('message', hear) })
  try {
    const r = await api('POST', '/api/push/test', { test }), me = (r.results ?? []).find((x: any) => x.tail === mine)
    if (!me) return { how: 'off' }; if (!me.ok) return { how: 'refused', why: `${me.host} ${me.status || ''} ${me.error || ''}`.trim() }
    const got = await Promise.race([came, new Promise<null>((done) => setTimeout(() => done(null), wait))]); return { how: got === null ? 'lost' : got ? 'arrived' : 'hidden' }
  } finally { navigator.serviceWorker.removeEventListener('message', hear) }
}
/** Ask for permission if needed, then sign up. Returns true when notifications are on. Throws a clear reason when they cannot be. */
export async function turnOnPush() {
  if (!pushReady()) throw new Error('This browser or address cannot show pop-ups. They need a secure (https) address.')
  if (Notification.permission === 'denied') throw new Error('Notifications are blocked for this site. Allow them in the browser settings.')
  if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked for this site. Allow them in the browser settings.')
  return send(true)
}
/** The end of this device's own push address, so the list of devices can say which one it is. */
export function useThisDevice(again?: unknown) {
  const [tail, setTail] = useState('')
  useEffect(() => { if (!pushAllowed()) return; let on = true; void navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then((s) => { if (on) setTail(s ? s.endpoint.slice(-24) : '') }).catch(() => undefined); return () => { on = false } }, [again])
  return tail
}
/** Quietly make sure this device is signed up, when permission was already given. Safe to call on every open: a device that was turned off stays off. */
export async function syncPush() { try { if (pushAllowed()) await send() } catch { /* a stale sign-up is cleaned up on the server when a push fails */ } }
