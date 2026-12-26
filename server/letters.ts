import { fillProposal } from './proposal-fields.ts'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { ImapFlow } from 'imapflow'
import { simpleParser } from 'mailparser'
import { AppError, denied, config, notFound, unseal } from './config.ts'
import { saveSetting, setting, insert, one, all, now, run, update, tx } from './db.ts'
import { type Actor, level, randomToken, viewOnly } from './auth.ts'
import { own, accountOf, teamAccount, biz, post, pdf, why, type Account } from './senders.ts'
import { stopped, offer, deliver, infoFor, foot } from './outbox.ts'
import { limit, sendFile, type Route } from './http.ts'
import { save } from './crud.ts'
import { notify } from './notify.ts'
import { byKey } from '../shared/schema.ts'
import { price } from '../shared/desk.ts'
import { addFollow } from './chase.ts'
import { prospect } from './desk.ts'

const hosts: Record<string, string> = {
  'smtp.gmail.com': 'imap.gmail.com',
  'mail.privateemail.com': 'mail.privateemail.com',
  'smtp.office365.com': 'outlook.office365.com',
  'smtp.mail.yahoo.com': 'imap.mail.yahoo.com',
  'smtp.mail.me.com': 'imap.mail.me.com',
  'smtppro.zoho.com': 'imappro.zoho.com',
  'smtp.hostinger.com': 'imap.hostinger.com',
  'smtp.titan.email': 'imap.titan.email',
  'smtpout.secureserver.net': 'imap.secureserver.net'
}
function mailbox(a: Actor, team: boolean, write = false) {
  const k = team ? 'inbox' : 'outbox',
    l = level(a, k)
  if (l < (team ? 2 : 1) || (write && (l === 2 || viewOnly(a, k)))) throw denied()
  const acc = team ? teamAccount() : accountOf(a.userId)
  if (!acc || (!team && acc.userId !== a.userId))
    throw new AppError(409, 'mail', 'Connect ' + (team ? 'the team mailbox' : 'your own email') + ' first.')
  return acc
}
export async function readInbox(acc: Account, id?: string, page = 0, attachment?: string) {
  const host = hosts[acc.host]
  if (!host) throw new AppError(422, 'host', 'This provider is not set up for inbox access.')
  const c = new ImapFlow({
    host,
    port: 993,
    secure: true,
    auth: { user: acc.user, pass: unseal(acc.pass) },
    logger: false,
    disableAutoIdle: true,
    connectionTimeout: 9000,
    socketTimeout: 20000
  })
  c.on('error', () => {})
  try {
    await c.connect()
    const box = await c.mailboxOpen('INBOX', { readOnly: true })
    if (id) {
      if (!/^[1-9]\d{0,9}$/.test(id)) throw notFound()
      const m = await c.fetchOne(id, { source: { start: 0, maxLength: 8000000 }, size: true, uid: true }, { uid: true })
      if (!m || !m.source || String(m.uid) !== id) throw notFound()
      if ((m.size || 0) > 8000000) throw new AppError(422, 'size', 'This message is too large. Open it in your mail provider.')
      const p = await simpleParser(m.source, { skipImageLinks: true, skipTextToHtml: true })
      const pdfs = p.attachments
        .filter((x) => x.size <= 5 * 1024 * 1024 && x.content.subarray(0, 5).toString() === '%PDF-')
        .map((x, i) => ({
          name: (x.filename || 'Attachment.pdf').replace(/[^a-zA-Z0-9. _()-]/g, '_').slice(-120),
          key: i + '-' + createHash('sha256').update(x.content).digest('hex'),
          content: x.content
        }))
      if (attachment) {
        const match = pdfs.find((x) => x.key === attachment)
        if (!match) throw notFound()
        return match
      }
      return {
        pdfs: pdfs.map(({ name, key }) => ({ name, key })),
        from: p.from?.text,
        to: p.replyTo?.value[0]?.address || p.from?.value[0]?.address,
        subject: p.subject || '',
        text: p.text?.slice(0, 80000) || 'No text in this message.',
        ref: p.messageId
      }
    }
    const end = box.exists - page * 25,
      rows: any[] = []
    if (end > 0)
      for await (const item of c.fetch(Math.max(1, end - 24) + ':' + end, { uid: true, envelope: true, flags: true })) {
        const e = item.envelope
        rows.unshift({
          id: item.uid,
          from: e?.from?.[0]?.name || e?.from?.[0]?.address,
          subject: e?.subject || '(No subject)',
          date: e?.date,
          unread: !item.flags?.has('\\Seen')
        })
      }
    return { rows, more: end > 25, from: acc.from }
  } catch (e) {
    if (e instanceof AppError) throw e
    throw new AppError(502, 'inbox', 'Cannot read this inbox. Check that IMAP and app password access are enabled for this mailbox.')
  } finally {
    c.close()
  }
}
let rendering = false
export async function previewPage(bytes: Buffer, n: number) {
  if (rendering) throw new AppError(429, 'busy', 'Another page is loading. Try again shortly.')
  rendering = true
  try {
    const { getDocumentProxy, renderPageAsImage } = await import('unpdf')
    // The production container has no desktop fonts. unpdf resolves the standard
    // font files and CMaps from pdfjs-dist, including Helvetica in Omira quotes.
    const doc = await getDocumentProxy(new Uint8Array(bytes), { maxImageSize: 16000000, useSystemFonts: false })
    try {
      if (!Number.isInteger(n) || n < 1 || n > doc.numPages) throw notFound()
      const view = (await doc.getPage(n)).getViewport({ scale: 1 })
      const longest = Math.max(view.width, view.height)
      if (!Number.isFinite(longest) || longest <= 0) throw badPDF()
      const image = await renderPageAsImage(doc, n, {
        canvasImport: () => import('@napi-rs/canvas') as any,
        scale: Math.min(2, 1600 / longest)
      })
      return { pages: doc.numPages, image: Buffer.from(image as Uint8Array).toString('base64') }
    } finally {
      await doc.loadingTask.destroy()
    }
  } catch (e) {
    if (e instanceof AppError) throw e
    throw new AppError(422, 'pdf', 'Cannot preview this PDF. Download it to open it locally.')
  } finally {
    rendering = false
  }
}
const message = z.object({
  to: z.email().max(254).toLowerCase(),
  subject: z.string().trim().min(1).max(250),
  text: z.string().trim().min(1).max(18000),
  pdf: pdf.optional()
})
function check(a: Actor, to: string) {
  if (stopped(to)) throw new AppError(409, 'stopped', 'They asked us to stop writing to them.')
  limit('outbox:' + a.userId, 120, 1440, 'This account has reached its daily limit.')
}
const proposal = message.extend({
  lead: z.string().optional(),
  business: z.string().trim().min(1).max(120),
  contact: z.string().trim().min(1).max(120),
  hours: z.number().min(80).max(10000),
  scope: z.string().trim().min(1).max(900),
  template: z.string().optional(),
  phone: z.string().max(100).optional(),
  mobile: z.string().max(100).optional(),
  website: z.string().max(250).optional(),
  address: z.string().max(250).optional(),
  meeting: z.string().max(100).optional(),
  industry: z.string().max(100).optional(),
  schedule: z.string().max(100).optional(),
  channel: z.string().max(100).optional(),
  preference: z.string().max(100).optional(),
  choice: z.string().max(120).optional()
})
const badPDF = () => new AppError(422, 'pdf', 'Use a readable PDF without password protection, up to 5 MB.')
export async function personalized(b: z.infer<typeof proposal>, data?: string) {
  const d = await PDFDocument.create(),
    font = await d.embedFont(StandardFonts.Helvetica),
    bold = await d.embedFont(StandardFonts.HelveticaBold)
  const { rate, total } = price(b.hours)
  let page = d.addPage([612, 792]),
    y = 720
  function line(text: string, size = 12, strong = false) {
    const f = strong ? bold : font
    let chunk = ''
    const draw = () => {
      if (y < 62) {
        page = d.addPage([612, 792])
        y = 720
      }
      page.drawText(chunk, { x: 56, y, size, font: f, color: rgb(0.12, 0.12, 0.16) })
      y -= size + 8
      chunk = ''
    }
    for (const word of text.replace(/(\S{34})/g, '$1 ').split(/\s+/)) {
      if (f.widthOfTextAtSize(chunk + word, size) > 494 && chunk) draw()
      chunk += word + ' '
    }
    draw()
  }
  try {
    page.drawRectangle({ x: 56, y: 744, width: 66, height: 5, color: rgb(0.78, 0.09, 0.2) })
    line('OMIRA     /     VIRTUAL ASSISTANT SERVICES', 11, true)
    y -= 35
    line(b.business, 23, true)
    line('Prepared for ' + b.contact, 14)
    y -= 30
    line('Monthly plan', 15, true)
    line(Number(b.hours.toFixed(2)) + ' hours per month at $' + rate.toFixed(2) + ' per hour')
    line('$' + total.toFixed(2) + ' per month', 22, true)
    y -= 24
    line('Scope of work', 15, true)
    for (const part of b.scope.split('\n')) line(part)
  } catch {
    throw new AppError(422, 'text', 'Use plain text in the proposal details.')
  }
  if (data) {
    const original = await PDFDocument.load(Buffer.from(data, 'base64'))
    try {
      if (
        await fillProposal(original, {
          business: b.business,
          company: b.business,
          client: b.business,
          tailored: 'Tailored to ' + b.business,
          contact: b.contact,
          email: b.to,
          phone: b.phone || '',
          mobile: b.mobile || '',
          industry: b.industry || '',
          address: b.address || '',
          website: b.website || '',
          meeting: b.meeting || '',
          channel: b.channel || '',
          preference: b.preference || '',
          choice: b.choice || 'Onboarding choice to confirm',
          hours: b.schedule || '',
          schedule: b.schedule || '',
          scope: b.scope,
          total: '$' + total.toFixed(2),
          coverage: Number(b.hours.toFixed(2)) + ' hrs/month at $' + rate.toFixed(2) + '/hr'
        })
      )
        return Buffer.from(await original.save())
    } catch (e) {
      if (e instanceof AppError) throw e
      throw new AppError(422, 'template', 'Check the template and use plain text for the client details.')
    }
    for (const p of await d.copyPages(original, original.getPageIndices())) d.addPage(p)
  }
  return Buffer.from(await d.save())
}
function track(id: string, action: 'opened' | 'downloaded' | 'requested', staff: boolean) {
  const file = one(
    'SELECT * FROM sales_files WHERE id=? AND proposal IS NOT NULL AND at>?',
    id,
    new Date(Date.now() - 90 * 86400000).toISOString()
  )
  if (!file) throw notFound('This proposal')
  if (!staff && action === 'opened' && file.opened && Date.now() - Date.parse(file.opened) > 600000) {
    notify([file.creator], {
      title: 'Prospect returned to proposal',
      body: file.label,
      link: '/r/proposals/' + file.proposal,
      kind: 'sales',
      must: true,
      once: 'return:' + file.proposal + ':' + now().slice(0, 13)
    })
  }
  if (!staff && !file[action]) {
    update('sales_files', id, { [action]: now() })
    notify([file.creator], {
      title: action === 'requested' ? 'Proposal follow-up requested' : 'Proposal ' + action,
      body: file.label,
      link: '/r/proposals/' + file.proposal,
      kind: 'sales',
      must: true
    })
  }
  return file
}
export function letterRoutes(route: Route) {
  route('GET', '/api/letters/booking', { needs: ['outbox', 3] }, () => ({ url: setting(own('sales_booking_url'), '') }))
  route(
    'POST',
    '/api/letters/booking',
    { needs: ['outbox', 3], body: z.object({ url: z.union([z.literal(''), z.url({ protocol: /^https$/ })]) }) },
    (_a, q) => {
      saveSetting(own('sales_booking_url'), q.body.url)
    }
  )
  route('GET', '/api/letters/info/:id', { needs: ['outbox', 1] }, (a, q) => {
    const l = prospect(a, q.params.id!)
    return { body: infoFor(l, l.email), from: accountOf(a.userId)?.from }
  })
  route('POST', '/api/letters/info/:id', { needs: ['outbox', 1], quiet: true, body: message }, async (a, q) => {
    const l = prospect(a, q.params.id!),
      m = q.body
    if (viewOnly(a, 'outbox') || level(a, 'outbox') === 2 || l.do_not_call) throw denied()
    if (m.text.includes('/shortlist/') && m.to !== l.email?.toLowerCase())
      throw new AppError(422, 'address', 'Check the recipient before sharing a private shortlist. Update their contact first.')
    check(a, m.to)
    const id = offer({ user_id: a.userId, kind: 'talk', lead_id: l.id, to_addr: m.to, to_name: l.dm_name })
    await deliver(a, id, { ...m, text: m.text + foot(id), stop: true })
    if (
      !one("SELECT 1 FROM followups WHERE lead_id=? AND status='Open' AND deleted_at IS NULL", l.id) &&
      !one('SELECT 1 FROM dial_sessions WHERE lead_id=? AND user_id=? AND ended_at IS NULL', l.id, a.userId)
    )
      addFollow(a, {
        lead_id: l.id,
        due_at: new Date(Date.now() + 3 * 86400000).toISOString(),
        reason: 'Check that the email arrived',
        owner_id: a.userId,
        kind: 'Next step'
      })
  })
  route(
    'POST',
    '/api/letters/positive',
    { needs: ['leads', 3], body: z.object({ email: z.email(), team: z.boolean() }), quiet: true },
    (a, q) => {
      mailbox(a, q.body.team, true)
      const matches = all(
        'SELECT id FROM leads WHERE lower(email)=lower(?) AND deleted_at IS NULL AND coalesce(do_not_call,0)=0 LIMIT 2',
        q.body.email
      )
      if (matches.length !== 1) throw new AppError(409, 'lead', 'No unique eligible lead with this email. Check the sheet.')
      const id = matches[0]!.id
      const tags = JSON.parse(one('SELECT tags FROM sales_flags WHERE workspace=? AND lead_id=?', biz(), id)?.tags || '[]')
      run(
        'INSERT OR REPLACE INTO sales_flags VALUES(?,?,?,?,?)',
        biz(),
        id,
        JSON.stringify([...new Set([...tags, 'Positive reply'])]),
        a.userId,
        now()
      )
    }
  )
  route('GET', '/api/letters/attachment/:id/:key', { quiet: true, limit: 40 }, async (a, q) => {
    const file = await readInbox(mailbox(a, q.query.team === '1'), q.params.id, 0, q.params.key)
    if (!('content' in file) || !file.content) throw notFound()
    q.reply.header('Cache-Control', 'private, no-store')
    if (q.query.download === '1')
      return sendFile(q.reply, file.content, 'application/pdf', { download: file.name.endsWith('.pdf') ? file.name : 'Attachment.pdf' })
    return previewPage(file.content, Number(q.query.page || 1))
  })
  route('GET', '/api/letters', { quiet: true, limit: 40 }, (a, q) =>
    readInbox(mailbox(a, q.query.team === '1'), q.query.id, Math.max(0, parseInt(q.query.page || '0') || 0))
  )
  route(
    'POST',
    '/api/letters',
    {
      quiet: true,
      body: message.extend({
        team: z.boolean(),
        reply: z
          .string()
          .regex(/^<[^<>\r\n]{1,480}>$/)
          .optional()
      })
    },
    async (a, q) => {
      const acc = mailbox(a, q.body.team, true)
      check(a, q.body.to)
      try {
        await post(acc, q.body)
      } catch (e) {
        throw new AppError(502, 'send', why(e, acc))
      }
      return { ok: true }
    }
  )
  route('GET', '/api/pitches', { needs: ['proposals', 1] }, (a) => ({
    templates: all('SELECT id,label FROM sales_files WHERE workspace=? AND proposal IS NULL ORDER BY at DESC', biz()),
    history: all(
      'SELECT f.label,f.at,f.proposal,f.opened,f.downloaded,f.requested FROM sales_files f JOIN proposals p ON p.id=f.proposal WHERE f.workspace=? AND p.deleted_at IS NULL AND (? OR p.owner_id=?) ORDER BY f.at DESC LIMIT 50',
      biz(),
      level(a, 'proposals') >= 2,
      a.userId
    )
  }))
  route('POST', '/api/pitches/template', { quiet: true, needs: ['proposals', 3], body: pdf }, async (a, q) => {
    try {
      const doc = await PDFDocument.load(Buffer.from(q.body.data, 'base64'))
      if (!doc.getPageCount()) throw badPDF()
    } catch {
      throw badPDF()
    }
    const id = randomToken()
    insert('sales_files', { workspace: biz(), creator: a.userId, id, label: q.body.name, file: q.body.data, at: now() })
    return { id }
  })
  route(
    'POST',
    '/api/pitches',
    { needs: ['proposals', 1], quiet: true, body: proposal.extend({ preview: z.boolean().optional() }) },
    async (a, q) => {
      const b = q.body
      if (level(a, 'proposals') === 2 || viewOnly(a, 'proposals')) throw denied()
      const l = b.lead ? prospect(a, b.lead) : null
      if (l?.do_not_call) throw denied('This business is marked Do not call.')
      const data = b.template
        ? one('SELECT file FROM sales_files WHERE workspace=? AND proposal IS NULL AND id=?', biz(), b.template)?.file
        : null
      if (b.template && !data) throw notFound('Template')
      const doc = await personalized(b, data)
      if (b.preview) return { pdf: doc.toString('base64') }
      if (!config.publicUrl && !config.test) throw new AppError(409, 'url', 'Set the public Omira address before sending proposals.')
      check(a, b.to)
      const id = randomToken(),
        { rate, total } = price(b.hours)
      const { record, out } = tx(() => {
        const record = save(a, byKey.proposals!, {
          lead_id: l?.id || null,
          name: b.business,
          contact_name: b.contact,
          email: b.to,
          service: 'Virtual assistant',
          scope: b.scope,
          monthly: total,
          rate,
          hours_week: (b.hours * 12) / 52,
          status: 'Draft',
          owner_id: a.userId
        })
        const out = offer({ kind: 'proposal', user_id: a.userId, lead_id: l?.id || null, to_addr: b.to, to_name: b.contact })
        insert('sales_files', {
          workspace: biz(),
          id,
          creator: a.userId,
          proposal: record.id,
          label: b.business,
          file: doc.toString('base64'),
          at: now()
        })
        return { record, out }
      })
      try {
        await deliver(a, out, {
          to: b.to,
          subject: b.subject,
          text: b.text + '\n\nView your proposal (90 days): ' + config.publicUrl + '/quote/' + id,
          pdf: b.pdf
        })
      } catch (e) {
        run('DELETE FROM sales_files WHERE id=?', id)
        throw e
      }
      save(a, byKey.proposals!, { status: 'Sent' }, record.id)
      return { id: record.id }
    }
  )
  route('GET', '/api/quote/:id', { open: true, quiet: true, limit: 60 }, (a, q) => {
    const f = track(q.params.id!, 'opened', !!a)
    return { label: f.label, requested: !!f.requested }
  })
  route('GET', '/api/quote/:id/download', { open: true, quiet: true, limit: 20 }, (a, q) =>
    sendFile(q.reply, Buffer.from(track(q.params.id!, 'downloaded', !!a).file, 'base64'), 'application/pdf', {
      download: 'Omira proposal.pdf'
    })
  )
  route(
    'POST',
    '/api/quote/:id/changes',
    { open: true, limit: 5, quiet: true, body: z.object({ note: z.string().trim().min(1).max(500) }) },
    (a, q) => {
      if (a) throw denied()
      const f = track(q.params.id!, 'requested', false)
      notify([f.creator], {
        title: 'Proposal changes requested',
        body: f.label + ' · ' + q.body.note,
        link: '/r/proposals/' + f.proposal,
        kind: 'sales',
        must: true
      })
    }
  )
  route('POST', '/api/quote/:id/request', { open: true, quiet: true, limit: 10 }, (a, q) => {
    if (a) throw denied('This is a staff preview.')
    track(q.params.id!, 'requested', false)
  })
}
