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
export function subscribe(userId: string, s: { endpoint: string; keys: any }, device: string) { if (!/^https:\/\/[\w.-]+\.(push\.apple\.com|googleapis\.com|mozilla\.com|windows\.com|notify\.windows\.com)\//.test(s.endpoint)) return false; run('DELETE FROM push_subs WHERE endpoint=?', s.endpoint); insert('push_subs', { id: uuid(), user_id: userId, endpoint: s.endpoint, keys: s.keys, device, created_at: now() }); return true }
async function push(userId: string, p: object) { keys(); for (const s of all('SELECT * FROM push_subs WHERE user_id=?', userId)) try { await webpush.sendNotification({ endpoint: s.endpoint, keys: json(s.keys, {} as any) }, JSON.stringify(p), { TTL: 3600, urgency: 'high' }); run('UPDATE push_subs SET last_ok=?, fails=0 WHERE id=?', now(), s.id) } catch (e: any) { if (e.statusCode === 404 || e.statusCode === 410 || s.fails > 8) run('DELETE FROM push_subs WHERE id=?', s.id); else run('UPDATE push_subs SET fails=fails+1 WHERE id=?', s.id); log('warn', 'a phone notification was not delivered', { code: e.statusCode ?? 0 }) } }
export type Kind = 'task' | 'sales' | 'ops' | 'people' | 'money' | 'chat' | 'system'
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
export const testPush = async (userId: string) => { await push(userId, { title: 'OMIRA DATA', body: 'Notifications are working on this device.', link: '/notifications' }); return all('SELECT device, last_ok, fails FROM push_subs WHERE user_id=?', userId) }
export const admins = () => all("SELECT id FROM users WHERE role IN ('owner','admin') AND status='active'").map((u) => u.id as string)
