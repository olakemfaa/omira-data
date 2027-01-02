// After a call outside the auto dialer, this box asks an appointment setter for the result. No other call can start until it is logged.
import { useEffect, useState } from 'react'
import { LockKeyhole } from 'lucide-react'
import { api, clock, toast, useAct } from './lib.ts'
import { Dialog } from './ui.tsx'
import { CallResult } from './results.tsx'

export function LogGate({ call, closers, done }: { call: any; closers: any[]; done: () => Promise<unknown> }) {
  const [open, setOpen] = useState(true), [busy, act] = useAct(), name = call.title || call.number
  useEffect(() => { const f = () => setOpen(true); addEventListener('log-first', f); return () => removeEventListener('log-first', f) }, [])
  const save = (w: any) => act(async () => { await api('POST', `/api/calls/${call.id}/result`, w); await done(); toast('Logged. You can call again.') })
  if (!open) return <button type="button" className="log-lock" onClick={() => setOpen(true)}><LockKeyhole size={20} aria-hidden /><span><b>Calling is locked</b>Log your call with {name}</span><em>Log it now</em></button>
  return <Dialog must wide title="Log this call to keep calling" text={<>Your call with <b>{name}</b>{call.seconds ? ` (${clock(call.seconds)})` : ''} is over. You cannot call anybody else until you choose what happened.</>} onClose={() => setOpen(false)}>
    <div className="log-gate"><CallResult must gate call={call} lead={call.lead ?? undefined} closers={closers} mail={call.mail} busy={busy} on live={false} wrapping auto={false} onEdit={() => undefined} onHang={() => undefined} onSave={save} /><p className="log-look">Need to check something before you log it? <button type="button" className="link" onClick={() => setOpen(false)}>Look it up first</button></p></div></Dialog>
}
