// Runs beside the app: shows pop-up notifications and opens a short message when there is no internet.
// It never keeps business data. Only the app's own files (names that change with every version) are kept.
const KEEP = 'omira-1'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil((async () => { for (const k of await caches.keys()) if (k !== KEEP) await caches.delete(k); await self.clients.claim() })()))
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return
  if (u.pathname.startsWith('/assets/') || u.pathname.startsWith('/fonts/')) return e.respondWith((async () => { const c = await caches.open(KEEP), hit = await c.match(e.request); if (hit) return hit; const r = await fetch(e.request); if (r.ok) { await c.put(e.request, r.clone()); const all = await c.keys(); for (const k of all.slice(0, Math.max(0, all.length - 120))) await c.delete(k) } return r })())
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OMIRA DATA</title><body style="font:17px system-ui;background:#000;color:#fff;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center"><div><h1 style="font-size:24px">OMIRA DATA cannot be reached</h1><p style="color:#bbb">Check your internet, then open the app again.</p><p><a href="" style="color:#fff">Try again</a></p></div>', { headers: { 'content-type': 'text/html' } })))
})
self.addEventListener('push', (e) => { let d = {}; try { d = e.data.json() } catch { d = { title: 'OMIRA DATA' } } e.waitUntil((async () => {
  let shown = true; try { await self.registration.showNotification(d.title || 'OMIRA DATA', { body: d.body || '', icon: '/icon-192.png', badge: '/badge-96.png', tag: d.tag || undefined, data: { link: d.link || '/' } }) } catch { shown = false }
  // A test tells the open app that it reached this device, so the app can say where it stopped.
  if (d.test) for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) c.postMessage({ pushed: d.test, shown })
})()) })
self.addEventListener('notificationclick', (e) => { e.notification.close(); const to = new URL(e.notification.data?.link || '/', location.origin); if (to.origin !== location.origin) return; e.waitUntil((async () => { const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))[0]; if (open) { await open.focus(); open.postMessage({ go: to.pathname + to.search }) } else await self.clients.openWindow(to.href) })()) })
