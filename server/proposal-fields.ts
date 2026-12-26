import { StandardFonts, rgb, type PDFDocument } from 'pdf-lib'
import { AppError } from './config.ts'

// Only process a recognized fillable template. Other PDFs keep the standard cover.
export async function fillProposal(doc: PDFDocument, values: Record<string, string>) {
  const form = doc.getForm()
  if (!form.getFieldMaybe('omira_business') || !form.getFieldMaybe('omira_total')) return false
  const regular = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold)
  for (const field of form.getFields()) {
    const key = field.getName().replace(/^omira_/, '')
    if (!field.getName().startsWith('omira_') || !Object.hasOwn(values, key)) continue
    const text = values[key]?.trim() || 'To confirm'
    const strong = ['business', 'company', 'client', 'total'].includes(key),
      font = strong ? bold : regular
    const dark = ['contact', 'phone', 'mobile', 'email', 'website', 'address'].includes(key)
    const color = dark ? rgb(0.09, 0.09, 0.1) : rgb(1, 1, 1)
    for (const widget of field.acroField.getWidgets()) {
      const page = doc.findPageForAnnotationRef(doc.context.getObjectRef(widget.dict)!)
      if (!page) throw new AppError(422, 'template', 'Check the proposal template fields.')
      // pdf-lib removes the appearance reference, leaving a dangling widget unless detached here.
      page.node.removeAnnot(doc.context.getObjectRef(widget.dict)!)
      const { x, y, width, height } = widget.getRectangle()
      let size = key === 'total' ? 145 : key === 'business' ? 43 : key === 'choice' ? 19 : key === 'scope' ? 28 : 26
      let lines: string[] = []
      for (; size >= 12; size--) {
        lines = []
        const fits = (s: string) => font.widthOfTextAtSize(s, size) <= width
        for (const para of text.split(/\r?\n/)) {
          let line = ''
          for (const word of para.trim().split(/\s+/)) {
            if (line && !fits(line + ' ' + word)) {
              lines.push(line)
              line = ''
            }
            line += (line ? ' ' : '') + word
          }
          lines.push(line)
        }
        if (lines.every(fits) && (lines.length - 1) * size * 1.25 + size <= height) break
      }
      if (size < 12) throw new AppError(422, 'field', 'Shorten the ' + key + ' field to fit the template.')
      const top = y + height - size
      for (const [i, line] of lines.entries()) {
        const left = key === 'client' ? x + (width - font.widthOfTextAtSize(line, size)) / 2 : x
        page.drawText(line, { x: left, y: top - i * size * 1.25, font, size, color })
      }
    }
    form.removeField(field)
  }
  return true
}
