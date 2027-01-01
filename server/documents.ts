// Documents: the company's own papers, such as agreements, templates and proposals. Each has a name and one file, a PDF or a web page (HTML).
// A web page can hold anybody's code, so it is only ever shown shut off from the app (see PAGE_RULES). Replacing the file keeps the earlier one, and a removed document can be brought back.
import { z } from 'zod'
import { isUtf8 } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import { AppError, notFound } from './config.ts'
import { all, count, insert, now, one, tx, update, uuid } from './db.ts'
import { level, sha, type Actor } from './auth.ts'
import { fileRow, kept, local, store } from './files.ts'
import { sendFile, type Route } from './http.ts'
import { cvPage, range } from './shortlist.ts'
import { paper } from './paper.ts'
import { DateTime, dayOf, period } from './time.ts'
import { DOC_KINDS, docKind, isPage } from '../shared/documents.ts'

const NAME = 160, Kind = z.enum(DOC_KINDS)
const named = (v: unknown) => { const n = String(v ?? '').replace(/\s+/g, ' ').trim(); if (n.length < 2) throw new AppError(422, 'name', 'Give the document a name.'); if (n.length > NAME) throw new AppError(422, 'name', `Use a name of up to ${NAME} letters.`); return n }
/** Two documents with one name could not be told apart. */
const free = (name: string, id = '-') => { const x = one('SELECT name FROM documents WHERE deleted_at IS NULL AND id<>? AND name=? COLLATE NOCASE', id, name); if (x) throw new AppError(409, 'name_taken', `There is already a document called "${x.name}". Use another name, or open it and replace its file.`) }
const sameFile = (data: Buffer) => { const x = one('SELECT d.name FROM documents d JOIN files f ON f.id=d.file_id WHERE d.deleted_at IS NULL AND f.sha=?', sha(data)); if (x) throw new AppError(409, 'already', `This exact file is already here as "${x.name}".`) }
const wanted = (id: string, gone = false) => { const d = one(`SELECT * FROM documents WHERE id=? AND deleted_at IS ${gone ? 'NOT ' : ''}NULL`, id); if (!d) throw notFound('That document'); return d }
const note = (a: Actor, id: string, what: string) => insert('document_log', { id: uuid(), doc_id: id, user_id: a.userId, at: now(), what })
/** Its PDF, or an earlier one. Never a file that belongs to something else. */
const paperOf = (d: any, version?: string) => { const f = fileRow(version || d.file_id); if (f.resource !== 'documents' || f.record_id !== d.id) throw notFound('That file'); return f }
/** "sandbox" without "allow-same-origin" gives the page an address of its own: it cannot read the app, its sign-in or its data, send anything anywhere, or take over the window. */
const PAGE_RULES = "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' https:; style-src 'unsafe-inline' https:; img-src https: data: blob:; font-src https: data:; media-src https: data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"
/** A link to another website opens in its own tab. A link to a place further down the same page works as usual. */
const LINKS = "<script>addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a[href]');if(a&&a.getAttribute('href').charAt(0)!=='#'){a.target='_blank';a.rel='noopener noreferrer'}},true)</script>"

const ROWS = `SELECT d.*, u.name by_name, e.name editor, f.size, f.sha, f.name file_name,
  (SELECT COUNT(*) FROM document_log g WHERE g.doc_id=d.id AND g.what='opened') opens, (SELECT COUNT(*) FROM document_log g WHERE g.doc_id=d.id AND g.what='downloaded') downloads,
  (SELECT COUNT(*) FROM files v WHERE v.resource='documents' AND v.record_id=d.id AND v.deleted_at IS NULL) versions
  FROM documents d LEFT JOIN users u ON u.id=d.created_by LEFT JOIN users e ON e.id=d.updated_by LEFT JOIN files f ON f.id=d.file_id`
const shape = (r: any) => ({ id: r.id, name: r.name, kind: r.kind, pages: r.pages, size: r.size, file: r.file_id, file_name: r.file_name, web: isPage(r.file_name), by: r.by_name, editor: r.editor, created_at: r.created_at, updated_at: r.updated_at, opens: r.opens, downloads: r.downloads, versions: r.versions, here: !!r.sha && kept(r.sha) })

export function documentRoutes(route: Route) {
  const see = { needs: ['documents', 2] as ['documents', 2], kind: 'ops' as const }, edit = { needs: ['documents', 3] as ['documents', 3], kind: 'ops' as const }, link = (id: string) => `/admin/documents/${id}`
  route('GET', '/api/documents', see, (a, q) => {
    const may = level(a, 'documents') >= 3, rows = all(`${ROWS} WHERE d.deleted_at IS NULL ORDER BY d.name COLLATE NOCASE`).map(shape), s = period(q.query.period || '30', q.query.from, q.query.to)
    const G = all('SELECT g.at, g.what, g.doc_id FROM document_log g JOIN documents d ON d.id=g.doc_id WHERE g.at>=? AND g.at<? ORDER BY g.at', s.from, s.to), n = (w: string) => G.filter((g) => g.what === w).length
    // "All time" starts at the first day something happened, so the chart is not years of nothing.
    const days = new Map<string, { opened: number; downloaded: number }>(), first = q.query.period !== 'all' ? s.fromDay : G.length ? dayOf(G[0]!.at) : s.toDay; for (let d = DateTime.fromISO(first > s.fromDay ? first : s.fromDay), i = 0; d.toISODate()! <= s.toDay && i < 400; d = d.plus({ days: 1 }), i++) days.set(d.toISODate()!, { opened: 0, downloaded: 0 })
    const used = new Map<string, number>(); for (const g of G) if (g.what === 'opened' || g.what === 'downloaded') { const d = days.get(dayOf(g.at)); if (d) d[g.what as 'opened']++; used.set(g.doc_id, (used.get(g.doc_id) ?? 0) + 1) }
    return {
      edit: may, rows, removed: may ? all(`${ROWS} WHERE d.deleted_at IS NOT NULL ORDER BY d.deleted_at DESC LIMIT 50`).map((r) => ({ id: r.id, name: r.name, kind: r.kind, at: r.deleted_at })) : [],
      numbers: { label: s.label, total: rows.length, pages: rows.reduce((t, r) => t + (r.pages ?? 0), 0), size: rows.reduce((t, r) => t + (r.size ?? 0), 0), added: n('added'), replaced: n('replaced'), opened: n('opened'), downloaded: n('downloaded'), kinds: DOC_KINDS.map((k) => ({ k, n: rows.filter((r) => r.kind === k).length })), days: [...days].map(([day, x]) => ({ day, ...x })), used: rows.map((r) => ({ k: r.name, n: used.get(r.id) ?? 0 })).filter((r) => r.n).sort((x, y) => y.n - x.n).slice(0, 10) },
    }
  })
  route('POST', '/api/documents', { ...edit, about: 'Attached a document', limit: 60 }, async (a, q) => {
    const { file, pages, fields } = await paper(q, { html: true }), name = named(fields.name), k = Kind.safeParse(fields.kind), id = uuid(), t = now(); free(name); sameFile(file.data)
    tx(() => { const f = store(file, { resource: 'documents', recordId: id, by: a.userId, type: file.type }); insert('documents', { id, name, kind: k.success ? k.data : docKind(name), file_id: f.id, pages, created_by: a.userId, created_at: t, updated_by: a.userId, updated_at: t }); note(a, id, 'added') })
    q.note({ target: name, link: link(id) }); return { id }
  })
  route('GET', '/api/documents/:id', see, (_a, q) => {
    const d = wanted(q.params.id!), r = shape(one(`${ROWS} WHERE d.id=?`, d.id))
    return { ...r, earlier: all("SELECT f.id, f.name, f.size, f.created_at, u.name by_name FROM files f LEFT JOIN users u ON u.id=f.created_by WHERE f.resource='documents' AND f.record_id=? AND f.deleted_at IS NULL AND f.id<>? ORDER BY f.created_at DESC", d.id, d.file_id), log: all('SELECT g.at, g.what, u.name FROM document_log g LEFT JOIN users u ON u.id=g.user_id WHERE g.doc_id=? ORDER BY g.at DESC LIMIT 20', d.id) }
  })
  route('PATCH', '/api/documents/:id', { ...edit, about: 'Changed a document', body: z.object({ name: z.string().max(400), kind: Kind }) }, (a, q) => {
    const d = wanted(q.params.id!), name = named(q.body.name); free(name, d.id); if (name === d.name && q.body.kind === d.kind) return
    update('documents', d.id, { name, kind: q.body.kind, updated_by: a.userId, updated_at: now() }); note(a, d.id, 'changed'); q.note({ target: name, link: link(d.id), detail: { was: d.name } })
  })
  route('POST', '/api/documents/:id/file', { ...edit, about: 'Replaced the file of a document', limit: 60 }, async (a, q) => {
    wanted(q.params.id!); const { file, pages } = await paper(q, { html: true }), d = wanted(q.params.id!); sameFile(file.data)
    tx(() => { const f = store(file, { resource: 'documents', recordId: d.id, by: a.userId, type: file.type }); update('documents', d.id, { file_id: f.id, pages, updated_by: a.userId, updated_at: now() }); note(a, d.id, 'replaced') }); q.note({ target: d.name, link: link(d.id) })
  })
  route('DELETE', '/api/documents/:id', { ...edit, about: 'Removed a document' }, (a, q) => { const d = wanted(q.params.id!); update('documents', d.id, { deleted_at: now(), updated_by: a.userId }); note(a, d.id, 'removed'); q.note({ target: d.name }) })
  route('POST', '/api/documents/:id/restore', { ...edit, about: 'Brought back a document' }, (a, q) => { const d = wanted(q.params.id!, true); free(d.name); update('documents', d.id, { deleted_at: null, updated_by: a.userId, updated_at: now() }); note(a, d.id, 'restored'); q.note({ target: d.name, link: link(d.id) }) })
  /** Counted once per person every ten minutes, so going back and forth is one visit. */
  route('POST', '/api/documents/:id/open', { ...see, about: 'Opened a document', kind: 'view' }, (a, q) => { const d = wanted(q.params.id!); q.note({ target: d.name, link: link(d.id) }); if (!count("SELECT COUNT(*) n FROM document_log WHERE doc_id=? AND user_id=? AND what='opened' AND at>?", d.id, a.userId, new Date(Date.now() - 600_000).toISOString())) note(a, d.id, 'opened') })
  route('GET', '/api/documents/:id/page/:page', { ...see, quiet: true }, async (_a, q) => { const d = wanted(q.params.id!), n = Number(q.params.page); if (!Number.isInteger(n) || n < 1 || n > (d.pages ?? 0)) throw notFound('That page'); return sendFile(q.reply, await cvPage(paperOf(d), n), 'image/png') })
  route('GET', '/api/documents/:id/view', { ...see, quiet: true }, async (_a, q) => {
    const f = paperOf(wanted(q.params.id!)); if (!isPage(f.name)) throw notFound('That page'); const b = await readFile(await local(f.sha)), wide = b[0] === 0xff && b[1] === 0xfe
    return q.reply.removeHeader('x-frame-options').header('content-security-policy', PAGE_RULES).header('referrer-policy', 'no-referrer').header('cache-control', 'private, no-store').type(wide ? 'text/html; charset=utf-16le' : isUtf8(b) ? 'text/html; charset=utf-8' : 'text/html').send(Buffer.concat([b, Buffer.from(LINKS, wide ? 'utf16le' : 'utf8')]))
  })
  route('GET', '/api/documents/:id/file', { ...see, about: 'Downloaded a document', kind: 'download' }, async (a, q) => {
    const d = wanted(q.params.id!), f = paperOf(d, q.query.version); q.note({ target: d.name, link: link(d.id) }); if (!q.req.headers.range) note(a, d.id, 'downloaded'); const web = isPage(f.name), end = web ? '.html' : '.pdf'
    q.reply.header('content-disposition', `attachment; filename="${d.name.replace(/[^\w. -]/g, '_')}${end}"; filename*=UTF-8''${encodeURIComponent(d.name)}${end}`); return range(q, f, web ? 'text/html' : 'application/pdf')
  })
}
