// The screenshot of a payment: chosen, dropped, or pasted straight from the clipboard.
import { useEffect, useRef, useState } from 'react'
import { FileText, ImageUp } from 'lucide-react'
import { toast } from './lib.ts'
import { Button } from './ui.tsx'

export const RECEIPT = 'image/png,image/jpeg,image/webp,image/heic,application/pdf,.pdf,.heic'
export const isReceipt = (f: File) => /^image\/(png|jpe?g|webp|heic)$|^application\/pdf$/.test(f.type) || /\.(png|jpe?g|webp|heic|pdf)$/i.test(f.name)
/** A picture pasted with Ctrl+V anywhere on the page, while this is open. */
export function usePasted(on: (f: File) => void) {
  const f = useRef(on); f.current = on
  useEffect(() => { const h = (e: ClipboardEvent) => { const x = [...(e.clipboardData?.files ?? [])].find(isReceipt); if (!x) return; e.preventDefault(); f.current(/\.\w+$/.test(x.name) ? x : new File([x], 'screenshot.png', { type: x.type })) }; addEventListener('paste', h); return () => removeEventListener('paste', h) }, [])
}
export function Receipt({ file, onFile, label = 'Screenshot of the payment', paste }: { file: File | null; onFile: (f: File | null) => void; label?: string; /** Says that Ctrl+V works, when the page listens for it. */ paste?: boolean }) {
  const box = useRef<HTMLInputElement>(null), [src, setSrc] = useState(''), [over, setOver] = useState(false), take = (f?: File) => { if (!f) return; if (!isReceipt(f)) return toast('Choose a picture or a PDF of the payment.', { bad: true }); if (f.size > 20e6) return toast('Choose a file under 20 MB.', { bad: true }); onFile(f) }
  useEffect(() => { if (!file || !/^image\/(png|jpe?g|webp)$/.test(file.type)) { setSrc(''); return } const u = URL.createObjectURL(file); setSrc(u); return () => URL.revokeObjectURL(u) }, [file])
  return <div className={`slip ${over ? 'over' : ''} ${file ? 'has' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]) }}>
    <input ref={box} hidden type="file" accept={RECEIPT} aria-label={label} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; take(f) }} />
    {file ? <><button type="button" className="slip-pic" aria-label="Change the screenshot" onClick={() => box.current?.click()}>{src ? <img src={src} alt="The screenshot you attached" /> : <FileText size={26} aria-hidden />}</button><span className="grow cut"><b className="cut" style={{ display: 'block' }}>Screenshot attached</b><small className="soft cut" style={{ display: 'block' }}>{file.name}</small></span><Button size="small" onClick={() => box.current?.click()}>Change</Button><Button size="small" kind="plain" onClick={() => onFile(null)}>Remove</Button></>
      : <button type="button" className="slip-ask" onClick={() => box.current?.click()}><ImageUp size={24} aria-hidden /><span><b>{label}</b><small>{paste ? 'Choose it, drop it here, or paste it with Ctrl+V' : 'Choose it, or drop it here'}</small></span></button>}
  </div>
}
