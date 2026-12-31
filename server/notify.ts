// Notifications inside the app and on phones. Phone pushes use the standard web push service built into iPhone, Android and browsers, which is free.
import { inIcl } from './workspace-db.ts'
import { hasIcl } from './workspaces.ts'
import * as webpush from 'web-push'
import { config, log, seal, unseal } from './config.ts'
import { all, insert, json, now, one, run, saveSetting, setting, uuid } from './db.ts'
import { userZone } from './time.ts'
let ready: { pub: string; subject: string } | null = null
function keys() { if (ready) return ready; let k = setting<any>('push_keys', null); if (!k) { const g = webpush.generateVAPIDKeys(); k = { pub: g.publicKey, priv: seal(g.privateKey) }; saveSetting('push_keys', k) } ready = { pub: k.pub, subject: config.publicUrl || 'https://omirastaffing.com' }; webpush.setVapidDetails(ready.subject, k.pub, unseal(k.priv)); return ready }
export const pushKey = () => keys().pub
const hostOf = (url: string) => { try { return new URL(url).host } catch { return '?' } }
/** The end of a push address: enough for a phone to find itself in the list, without showing the address. */
const tail = (endpoint: string) => endpoint.slice(-24)
/** `s.was` is the address this phone had before it was signed up afresh. */
export function subscribe(userId: string, s: { endpoint: string; keys: any; was?: string }, device: string, asked = false) { if (!/^https:\/\/[\w.-]+\.(push\.apple\.com|googleapis\.com|mozilla\.com|windows\.com|notify\.windows\.com)\//.test(s.endpoint)) { log('warn', 'a device could not be signed up for notifications: its push address was not recognised', { host: hostOf(s.endpoint) }); return false } const was = one('SELECT id, off, created_at, last_ok, fails FROM push_subs WHERE endpoint=? AND user_id=?', s.endpoint, userId), off = was?.off && !asked ? 1 : 0; run('DELETE FROM push_subs WHERE endpoint=?', s.endpoint); if (s.was) run('DELETE FROM push_subs WHERE endpoint=? AND user_id=?', s.was, userId); insert('push_subs', { off, id: was?.id ?? uuid(), user_id: userId, endpoint: s.endpoint, keys: s.keys, device, created_at: was?.created_at ?? now(), last_ok: was?.last_ok ?? null, fails: was?.fails ?? 0 }); log('info', 'a device was signed up for notifications', { host: hostOf(s.endpoint), device }); return true }
type SendResult = { host: string; tail?: string; ok: boolean; status?: number; error?: string }
async function push(userId: string, p: object): Promise<SendResult[]> {
  let subject = ''
  try { subject = keys().subject } catch (e: any) { log('error', 'notifications are not set up: the signing keys could not be loaded', { error: String(e?.message || e) }); return [{ host: '-', ok: false, error: 'keys: ' + String(e?.message || e) }] }
  const out: SendResult[] = []
  // All devices at once: one that answers slowly never holds up the others.
  await Promise.all(all('SELECT * FROM push_subs WHERE user_id=? AND off IS NOT 1', userId).map(async (s) => {
    const host = hostOf(s.endpoint)
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: json(s.keys, {} as any) }, JSON.stringify(p), { TTL: 3600, urgency: 'high', timeout: 20_000 }); run('UPDATE push_subs SET last_ok=?, fails=0 WHERE id=?', now(), s.id); out.push({ host, tail: tail(s.endpoint), ok: true }) }
    catch (e: any) { const status = e.statusCode ?? 0, error = String(e.body || e.message || e).replace(/\s+/g, ' ').slice(0, 180); if (status === 404 || status === 410 || s.fails > 8) run('DELETE FROM push_subs WHERE id=?', s.id); else run('UPDATE push_subs SET fails=fails+1 WHERE id=?', s.id); log('warn', 'a phone notification was not delivered', { host, code: status, error, subject }); out.push({ host, tail: tail(s.endpoint), ok: false, status, error }) }
  }))
  return out
}
/** Owner-only check of what is wrong with phone notifications: are devices signed up, and does a real send go through? */
export function pushDiag(userId: string) {
  let keysOk = true, vapidPub = '', subject = ''
  try { const k = keys(); vapidPub = k.pub.slice(0, 10) + '…(' + k.pub.length + ')'; subject = k.subject } catch (e: any) { keysOk = false; subject = 'ERROR: ' + String(e?.message || e) }
  const mine = all('SELECT device, endpoint, last_ok, fails, created_at FROM push_subs WHERE user_id=?', userId).map((s) => ({ device: s.device, host: hostOf(s.endpoint), last_ok: s.last_ok, fails: s.fails, since: s.created_at }))
  return { keysOk, vapidPub, subject, publicUrl: config.publicUrl || '(not set)', yourDevices: mine.length, devices: mine, everyoneTotal: all('SELECT COUNT(*) n FROM push_subs')[0]?.n ?? 0 }
}
export type Kind = 'task' | 'sales' | 'ops' | 'people' | 'money' | 'chat' | 'system' | 'calendar' | 'shortlist'
/** Text that is the same for everyone, or that is written for the time zone of the person who gets it. */
export type Words = string | ((tz: string) => string)
/** Tells one person or several. People choose in Preferences which kinds also go to their phone. */
export function notify(to: string | null | undefined | (string | null | undefined)[], note: { title: Words; body?: Words; link?: string; kind: Kind; except?: string; once?: string; must?: boolean }) {
  for (const id of new Set([to].flat().filter((x): x is string => !!x && x !== note.except))) {
    const mine = typeof note.title === 'function' || typeof note.body === 'function' ? userZone(id) : '', words = (x?: Words) => (typeof x === 'function' ? x(mine) : x), n = { ...note, title: words(note.title)!, body: words(note.body) }
    if (inIcl() && !hasIcl(id)) continue
    if (n.once) { const k = `${n.once}:${id}`; if (one('SELECT 1 x FROM reminders WHERE key=?', k)) continue; insert('reminders', { key: k, at: now() }) }
    const u = one('SELECT prefs, status FROM users WHERE id=?', id); if (!u || u.status !== 'active') continue
    insert('notifications', { id: uuid(), user_id: id, title: n.title.slice(0, 120), body: (n.body ?? '').slice(0, 300), link: n.link ?? '/', kind: n.kind, at: now() }); // Callbacks and meetings reach the phone even when somebody turned sales pushes off: they must not be missed.
    if (n.must || json<any>(u.prefs, {}).push?.[n.kind] !== false) void push(id, { title: inIcl() ? 'icL · ' + n.title : n.title, body: n.body ?? '', link: inIcl() ? (n.link ?? '/') + ((n.link ?? '').includes('?') ? '&' : '?') + 'workspace=icl' : n.link ?? '/', tag: n.once })
  }
}
export const testPush = async (userId: string, test?: string) => { const results = await push(userId, { title: 'OMIRA DATA', body: 'Notifications are working on this device.', link: '/notifications', test }); log('info', 'a test notification was sent', { devices: results.length, accepted: results.filter((r) => r.ok).length }); return { devices: all('SELECT device, last_ok, fails FROM push_subs WHERE user_id=?', userId), results } }
export const owners = () => all("SELECT id FROM users WHERE role='owner' AND status='active'").map((u) => u.id as string)
export const admins = () => all("SELECT id FROM users WHERE role IN ('owner','admin') AND status='active'").map((u) => u.id as string)
