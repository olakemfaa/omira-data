import { useState } from 'react'
import { toast } from './lib.ts'
export type Pdf = { name: string; data: string }
export function Attachment({
  set,
  label = 'Attach PDF',
  reading: report
}: {
  reading?: (b: boolean) => void
  set: (v?: Pdf) => void
  label?: string
}) {
  const [reading, read] = useState(false)
  return (
    <label className="stack">
      {reading ? 'Reading PDF…' : label + ' · up to 5 MB'}
      <input
        className="in"
        type="file"
        disabled={reading}
        accept=".pdf,application/pdf"
        onChange={(e) => {
          const input = e.currentTarget,
            file = input.files?.[0]
          set()
          if (!file) return
          if (file.size > 5242880 || !file.name.toLowerCase().endsWith('.pdf')) {
            input.value = ''
            return toast('Choose a PDF under 5 MB.', { bad: true })
          }
          const reader = new FileReader()
          reader.onload = () => {
            const data = String(reader.result).split(',')[1] || ''
            if (!data.startsWith('JVBERi0')) {
              input.value = ''
              return toast('Choose a valid PDF.', { bad: true })
            }
            set({ name: file.name, data })
          }
          reader.onerror = () => toast('Could not read this file.', { bad: true })
          reader.onloadend = () => {
            read(false)
            report?.(false)
          }
          report?.(true)
          read(true)
          reader.readAsDataURL(file)
        }}
      />
    </label>
  )
}
