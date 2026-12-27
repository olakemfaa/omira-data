import { useEffect, useRef, useState } from 'react'
import { get, isIcl, isNaijomi } from './lib.ts'

export const personalKey = (key: string) => ['omira', isIcl() ? 'icl' : isNaijomi() ? 'naijomi' : 'main', get().session!.user!.id, key].join(':')
function read(key: string) {
  try {
    for (const k of Object.keys(sessionStorage)) if (k.includes(':draft:') && k.startsWith('omira:')) {
      if (!(JSON.parse(sessionStorage[k])?.expires > Date.now())) sessionStorage.removeItem(k)
    }
    return JSON.parse(sessionStorage.getItem(key) || 'null')?.patch || {}
  } catch { return {} }
}
// Called inside a form keyed by its record. Only cache edits.
export function useDraft(id?: string) {
  const key = personalKey('draft:' + id)
  const [initial] = useState(() => id ? read(key) : {})
  const patch = useRef(initial)
  const [status, setStatus] = useState(Object.keys(initial).length ? 'Draft restored' : '')
  const [online,setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online',update)
    window.addEventListener('offline',update)
    return () => { window.removeEventListener('online',update); window.removeEventListener('offline',update) }
  },[])
  function write(fields: any) {
    if (!id) return
    patch.current = { ...patch.current, ...fields }
    try {
      sessionStorage.setItem(key, JSON.stringify({ expires: Date.now()+12*3600000, patch: patch.current }))
      setStatus('Draft saved in this tab')
    } catch { setStatus('Unable to save draft') }
  }
  function clear() {
    patch.current = {}
    try { sessionStorage.removeItem(key) } catch {}
    setStatus('')
  }
  const hint = id && (status || !online) ? <small role="status" className="soft">{online ? '' : 'Waiting for connection · '}{status || 'Keep this tab open'}</small> : null
  return { initial, write, clear, hint }
}
