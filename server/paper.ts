// A PDF that somebody attaches: checked to be a real one, with its number of pages.
import { AppError } from './config.ts'
import type { Q } from './http.ts'
import { DOC_MB } from '../shared/documents.ts'

/** The PDF somebody sent. One that is locked with a password is kept too, but its pages cannot be shown. */
export async function paper(q: Q) {
  const { files, fields } = await q.files(), f = files[0]; if (!f) throw new AppError(422, 'file', 'Attach the PDF.')
  if (f.data.length > DOC_MB * 1048576) throw new AppError(413, 'too_big', `Choose a PDF under ${DOC_MB} MB.`)
  if (f.data.subarray(0, 1024).indexOf('%PDF') < 0) throw new AppError(415, 'file_type', /\.pdf$/i.test(f.name) ? 'That file is not a real PDF. Save it again as a PDF.' : 'Only PDFs can be attached here. Save the document as a PDF first.')
  let pages: number | null = null
  try { const { getDocumentProxy } = await import('unpdf'), d: any = await getDocumentProxy(new Uint8Array(f.data)); pages = d.numPages; await d.destroy?.() } catch (e: any) { if (!/password/i.test(`${e?.name} ${e?.message}`)) throw new AppError(422, 'damaged', 'That PDF could not be opened. It may be damaged.') }
  return { file: { ...f, name: /\.pdf$/i.test(f.name) ? f.name : f.name + '.pdf' }, pages, fields }
}
