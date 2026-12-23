// Turning on pop-up (web push) notifications and keeping each device signed up.
// Used by the settings card, the sign-in nudge, and a quiet re-check every time the app opens,
// so a device that was ever allowed keeps getting notifications across sign-ins and key changes — on every device.
import { api, get } from './lib.ts'

const key = (s: string) => { const b = atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, (c) => c.charCodeAt(0)) }
/** This browser can show web-push pop-ups. iPhone browsers can only do it from the installed Home Screen app. */
export const pushReady = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && isSecureContext
export const pushAllowed = () => pushReady() && Notification.permission === 'granted'
/** Not yet decided on this device: a good moment to ask. */
export const pushAsk = () => pushReady() && Notification.permission === 'default'

/** Sign this device up and tell the server. Assumes permission is already granted. */
async function send() {
  const pk = get().session?.pushKey; if (!pk) return false
  const r = await navigator.serviceWorker.ready, s = (await r.pushManager.getSubscription()) ?? (await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(pk) })), j = s.toJSON()
  await api('POST', '/api/push/subscribe', { endpoint: j.endpoint, keys: j.keys }); return true
}
/** Ask for permission if needed, then sign up. Returns true when notifications are on. Throws a clear reason when they cannot be. */
export async function turnOnPush() {
  if (!pushReady()) throw new Error('This browser or address cannot show pop-ups. They need a secure (https) address.')
  if (Notification.permission === 'denied') throw new Error('Notifications are blocked for this site. Allow them in the browser settings.')
  if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked for this site. Allow them in the browser settings.')
  return send()
}
/** Quietly make sure this device is signed up, when permission was already given. Safe to call on every open. */
export async function syncPush() { try { if (pushAllowed()) await send() } catch { /* a stale sign-up is cleaned up on the server when a push fails */ } }
