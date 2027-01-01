// A PDF that somebody attaches: checked to be a real one, with its number of pages. Documents also takes a web page (an HTML file).
import { AppError } from './config.ts'
import type { Q } from './http.ts'
import { DOC_MB, isPage } from '../shared/documents.ts'

/** Real words with at least one tag in them, in the usual way of writing (UTF-8) or the one Windows sometimes uses (UTF-16). */
const looksLikePage = (b: Buffer) => { const wide = b[0] === 0xff && b[1] === 0xfe, s = b.toString(wide ? 'utf16le' : 'latin1'); return !s.includes('\0') && /<(!doctype\s+html|html|head|body|title|style|main|section|article|div|p|h[1-6]|table|ul|ol|span|img)\b[^>]*>/i.test(s) }
/** The PDF somebody sent. One that is locked with a password is kept too, but its pages cannot be shown. */
export async function paper(q: Q, o: { html?: boolean } = {}) {
  const { files, fields } = await q.files(), f = files[0]; if (!f) throw new AppError(422, 'file', o.html ? 'Attach the PDF or HTML file.' : 'Attach the PDF.')
  if (f.data.length > DOC_MB * 1048576) throw new AppError(413, 'too_big', `Choose a ${o.html ? 'file' : 'PDF'} under ${DOC_MB} MB.`)
  const real = f.data.subarray(0, 1024).indexOf('%PDF') >= 0
  if (o.html && !real && isPage(f.name)) { if (!looksLikePage(f.data)) throw new AppError(415, 'file_type', 'That file is not a real HTML page. Save it again as HTML.'); return { file: { ...f, type: 'text/html' }, pages: null, fields } }
  if (!real) throw new AppError(415, 'file_type', /\.pdf$/i.test(f.name) ? 'That file is not a real PDF. Save it again as a PDF.' : o.html ? 'Only PDF and HTML files can be attached here. Save the document as one of those first.' : 'Only PDFs can be attached here. Save the document as a PDF first.')
  let pages: number | null = null
  try { const { getDocumentProxy } = await import('unpdf'), d: any = await getDocumentProxy(new Uint8Array(f.data)); pages = d.numPages; await d.destroy?.() } catch (e: any) { if (!/password/i.test(`${e?.name} ${e?.message}`)) throw new AppError(422, 'damaged', 'That PDF could not be opened. It may be damaged.') }
  return { file: { ...f, name: /\.pdf$/i.test(f.name) ? f.name : f.name + '.pdf', type: 'application/pdf' }, pages, fields }
}
