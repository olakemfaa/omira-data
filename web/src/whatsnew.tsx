// What's new: one quiet note on the page that changed. It goes away by itself after it was seen, and nobody has to press anything.
import { useEffect, useState } from 'react'
import { Sparkles, X } from 'lucide-react'
import { NEWS, type News } from '../../shared/whatsnew.ts'
import { api, can, day, get, isOmira, num, set, useApp, useGet, usePage } from './lib.ts'
import { A, Card, Empty, Head, Icon, Tag } from './ui.tsx'

const FRESH = 45 * 864e5, mine = (n: News) => can(n.needs[0], n.needs[1]), seen = (): string[] => get().session?.user?.prefs?.seenNew ?? []
/** Notes this person has not seen: about pages they can open, and newer than their account. */
export const unseen = (): News[] => { const u: any = get().session?.user; if (!u || !isOmira()) return []; const had = seen(), since = String(u.created_at ?? '').slice(0, 10); return NEWS.filter((n) => !had.includes(n.id) && mine(n) && n.on > since && Date.now() - Date.parse(n.on) < FRESH) }
export const isNew = (page: string) => unseen().some((n) => n.page === page)
function markSeen(id: string) { const s = get().session, u = s?.user; if (!s || !u || seen().includes(id)) return; const seenNew = [...seen(), id].slice(-60); set({ session: { ...s, user: { ...u, prefs: { ...u.prefs, seenNew } } } } as any); void api('PATCH', '/api/me', { prefs: { seenNew } }).catch(() => undefined) }

export function NewHere({ path }: { path: string }) {
  const [n, setN] = useState<News | null>(null)
  useEffect(() => { const x = unseen().find((y) => y.page === path.replace(/\/$/, '')) ?? null; setN(x); if (!x) return; const t = setTimeout(() => markSeen(x.id), 6000); return () => clearTimeout(t) }, [path])
  return n ? <aside className="new-here" aria-label="What is new on this page"><Sparkles size={18} aria-hidden /><p><b>{n.title}.</b> {n.text} {n.act && <><button type="button" className="link" onClick={() => dispatchEvent(new CustomEvent(n.act![1]))}>{n.act[0]}</button>{' or '}</>}<A className="link" to="/whats-new">See everything new</A></p><Icon small icon={X} label="Close this note" onClick={() => { markSeen(n.id); setN(null) }} /></aside> : null
}
export function WhatsNew() {
  usePage("What's new"); useApp((s) => s.session); const who = useGet<any>(can('team', 2) ? '/api/whats-new' : null), L = NEWS.filter(mine), had = seen()
  return <div className="page"><Head title="What's new" text="The newest changes to the pages you use." />{L.length ? <Card flush><ul className="list news-list">{L.map((n) => { const w = who.data?.[n.id]; return <li key={n.id}><span className="grow"><A className="link" to={n.page}>{n.title}</A><p>{n.text}</p><small>{day(n.on)}{w ? `. Seen by ${num(w.seen)} of ${num(w.of)} people who have this page` : ''}</small></span>{!had.includes(n.id) && <Tag tone="info">New</Tag>}</li> })}</ul></Card> : <Card><Empty icon={Sparkles} title="Nothing new yet" text="Changes to your pages show here." /></Card>}</div>
}
