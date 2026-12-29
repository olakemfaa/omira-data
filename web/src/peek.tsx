// Opens a picture, a PDF or a Word file inside the app, with a Back button. An installed app on a phone has no browser bar, so a file opened as a page of its own is a dead end.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { api, download, go, isIcl, profileUrl } from './lib.ts'
import { installed } from './install.ts'
import { Button, Dialog, Empty, Pulse } from './ui.tsx'

type File = { url: string; name: string }
type Seen = { pic?: string; pages?: number; bad?: string }
const OURS = /^\/api\/(files\/[^/]+|handbook\/picture\/[^/]+|naijomi\/files\/[^/]+|brain\/library\/[^/]+\/file)$/, small = () => installed() || matchMedia('(pointer: coarse), (max-width: 900px)').matches
/** A browser can only download a Word file, so the app shows its pages itself, on a computer too. */
const WORD = /\.docx\b/i
let show: ((f: File) => void) | null = null
/** For buttons. On a computer a PDF still gets a tab of its own, where it can be searched and printed. */
export function openFile(url: string, name: string) { if ((small() || WORD.test(name)) && show) show({ url: profileUrl(url), name }); else window.open(profileUrl(url), '_blank', 'noopener') }

function Look({ f, onClose }: { f: File; onClose: () => void }) {
  const [x, setX] = useState<Seen>({}), [big, setBig] = useState(false), u = new URL(f.url, location.origin), page = (n: number) => { const p = new URL(u); p.pathname += `/pages/${n}`; return p.pathname + p.search }, save = new URL(u); save.searchParams.set('download', '1')
  useEffect(() => {
    const stop = new AbortController(); let made = ''
    void (async () => { const r = await fetch(u.pathname + u.search, { signal: stop.signal }), type = r.headers.get('content-type') ?? ''
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error?.message ?? 'This file could not be opened.')
      if (/^image\//.test(type)) { made = URL.createObjectURL(await r.blob()); if (stop.signal.aborted) return URL.revokeObjectURL(made); return setX({ pic: made }) }
      void r.body?.cancel(); if (/pdf|wordprocessingml/.test(type) && /^\/api\/files\//.test(u.pathname)) { const p = u.searchParams.get('workspace'), { pages } = await api('GET', `${u.pathname}/pages${p ? `?workspace=${p}` : ''}`); if (pages) return setX({ pages }) }
      setX({ bad: 'This kind of file cannot be shown here. Download it to open it.' }) })().catch((e) => { if (!stop.signal.aborted) setX({ bad: (e as Error).message }) })
    return () => { stop.abort(); if (made) URL.revokeObjectURL(made) }
  }, [f.url])
  return <Dialog full back title={f.name} onClose={onClose} acts={<Button icon={Download} onClick={() => download(save.pathname + save.search)}>Download</Button>}>
    {x.bad ? <Empty title={x.bad} /> : x.pic ? <div className={`peek ${big ? 'big' : ''}`}><button type="button" aria-label={big ? 'Make it fit the screen' : 'Make it bigger'} onClick={() => setBig(!big)}><img src={x.pic} alt={f.name} onError={() => setX({ bad: 'This phone or browser cannot show that kind of picture. Download it to see it.' })} /></button></div>
      : x.pages ? <div className="cv-pages">{Array.from({ length: x.pages }, (_, i) => <img key={i} src={page(i + 1)} alt={`Page ${i + 1} of ${x.pages}`} loading={i > 1 ? 'lazy' : undefined} />)}{x.pages >= 8 && <p className="soft">The first 8 pages are shown here. Download it to read all of it.</p>}</div> : <Pulse full />}
  </Dialog>
}

/** Sits once at the top of the app and catches every link to one of our own files. */
export function Peek() {
  const [f, setF] = useState<File | null>(null), on = useRef(false)
  // The phone's own back swipe or button closes the file, not the page under it.
  const close = useCallback(() => { if (on.current) history.back(); else setF(null) }, [])
  useEffect(() => {
    show = (x) => { if (!on.current) { history.pushState({ ...history.state, n: (Number(history.state?.n) || 0) + 1, peek: 1 }, ''); on.current = true } setF(x) }
    const back = () => { if (on.current && !history.state?.peek) { on.current = false; setF(null) } }
    const click = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; const a = (e.target as Element).closest?.('a'); if (!a || a.target !== '_blank' || a.origin !== location.origin) return
      // One of our own pages, such as what a client sees: on a phone it opens in the app, so there is a way back.
      if (!a.pathname.startsWith('/api/') && small()) { e.preventDefault(); return go(a.pathname + a.search) }
      if (!OURS.test(a.pathname) || new URL(a.href).searchParams.has('download')) return
      const img = a.querySelector('img'); if (!img && !small() && !WORD.test(`${a.title} ${a.innerText}`)) return; e.preventDefault(); const u = new URL(a.href), at = u.pathname + u.search; show!({ url: isIcl() && !u.searchParams.has('workspace') ? profileUrl(at) : at, name: a.title || img?.alt || a.innerText.trim().split('\n')[0] || 'File' }) }
    addEventListener('popstate', back); document.addEventListener('click', click); return () => { show = null; removeEventListener('popstate', back); document.removeEventListener('click', click) }
  }, [])
  return f && <Look key={f.url} f={f} onClose={close} />
}
