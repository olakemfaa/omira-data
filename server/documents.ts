// Documents: the company's own papers, such as agreements, templates and proposals. Each has a name and one file, a PDF or a web page (HTML).
// Somebody who may open this page sees every document, or only the ones chosen for them (users.docs). The rest do not exist for them: no name, no number, no file.
// A web page can hold anybody's code, so it is only ever shown shut off from the app (see PAGE_RULES). Replacing the file keeps the earlier one, and a removed document can be brought back until an admin deletes it for good.
import { z } from 'zod'
import { isUtf8 } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import { AppError, notFound } from './config.ts'
import { all, count, insert, json, now, one, run, tx, update, uuid } from './db.ts'
import { grantsFor, isAdmin, level, sha, type Actor } from './auth.ts'
import { guard, tidyGrants } from './accounts.ts'
import { workspace } from './workspace-db.ts'
import { dropFile, fileRow, kept, local, store } from './files.ts'
import { sendFile, type Route } from './http.ts'
import { cvPage, range } from './shortlist.ts'
import { paper } from './paper.ts'
import { DateTime, dayOf, period } from './time.ts'
import { DOC_KINDS, docKind, isPage } from '../shared/documents.ts'

const NAME = 160, Kind = z.enum(DOC_KINDS)
const named = (v: unknown) => { const n = String(v ?? '').replace(/\s+/g, ' ').trim(); if (n.length < 2) throw new AppError(422, 'name', 'Give the document a name.'); if (n.length > NAME) throw new AppError(422, 'name', `Use a name of up to ${NAME} letters.`); return n }
/** The documents chosen for somebody, or null for every one. The main admin always sees them all. */
const picked = (u: { id: string; role: string }): Set<string> | null => { if (u.role === 'owner') return null; const L = json<string[] | null>(one('SELECT docs FROM users WHERE id=?', u.id)?.docs, null); return L && new Set(L) }
const mine = (a: Actor) => picked({ id: a.userId, role: a.role })
const shown = (a: Actor, id: string) => { const L = mine(a); return !L || L.has(id) }
/** Two documents with one name could not be told apart. */
const free = (a: Actor, name: string, id = '-') => { const x = one('SELECT id, name FROM documents WHERE deleted_at IS NULL AND id<>? AND name=? COLLATE NOCASE', id, name); if (x && !shown(a, x.id)) throw new AppError(409, 'name_taken', 'That name is already used. Choose another one.'); if (x) throw new AppError(409, 'name_taken', `There is already a document called "${x.name}". Use another name, or open it and replace its file.`) }
const sameFile = (a: Actor, data: Buffer) => { const x = one('SELECT d.id, d.name FROM documents d JOIN files f ON f.id=d.file_id WHERE d.deleted_at IS NULL AND f.sha=?', sha(data)); if (x) throw new AppError(409, 'already', !shown(a, x.id) ? 'This exact file is already here. Ask an admin to show it to you.' : `This exact file is already here as "${x.name}".`) }
const wanted = (a: Actor, id: string, gone = false) => { const d = shown(a, id) && one(`SELECT * FROM documents WHERE id=? AND deleted_at IS ${gone ? 'NOT ' : ''}NULL`, id); if (!d) throw notFound('That document'); return d }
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

// ---------- who can see what ----------
const choose = (userId: string, ids: string[] | null) => update('users', userId, { docs: ids && JSON.stringify([...new Set(ids)]) })
/** Everybody with an account but the main admin, and whether they see a document now. */
const readers = () => all("SELECT * FROM users WHERE status='active' AND role<>'owner' ORDER BY name COLLATE NOCASE").map((u) => { const open = (grantsFor(u as any).documents ?? 0) >= 2, L = picked(u as any); return { u, open, every: open && !L, see: (id: string) => open && (!L || L.has(id)) } })
/** Every document of both businesses, removed ones too. Taking one away from somebody who sees everything leaves them all the others. */
const everyId = () => (['omira', 'icl'] as const).flatMap((w) => workspace.run(w, () => all('SELECT id FROM documents').map((d) => String(d.id))))

export function documentRoutes(route: Route) {
  /** Only names, for the list of choices in somebody's permissions. */
  route('GET', '/api/documents/names', { admin: true, quiet: true }, (a) => ({ rows: all('SELECT id, name, kind FROM documents WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE').filter((d) => shown(a, d.id)) }))
  route('GET', '/api/documents/:id/people', { admin: true, quiet: true }, (a, q) => {
    const d = wanted(a, q.params.id!), may = (u: any) => { if (u.id === a.userId) return false; try { guard(a, u); return true } catch { return false } }
    return { rows: readers().map((r) => ({ id: r.u.id, name: r.u.name, avatar: r.u.avatar, job: one('SELECT job_title FROM staff WHERE user_id=? AND deleted_at IS NULL', r.u.id)?.job_title ?? null, see: r.see(d.id), every: r.every, edit: (grantsFor(r.u as any).documents ?? 0) >= 3, lock: !may(r.u) })) }
  })
  /** Ticking somebody opens the Documents page for them if it was hidden, with this document only. Taking away their last one hides the page again. */
  route('PATCH', '/api/documents/:id/people', { admin: true, about: 'Chose who can see a document', kind: 'admin', body: z.object({ show: z.array(z.string().max(60)).max(500), hide: z.array(z.string().max(60)).max(500) }) }, (a, q) => {
    const d = wanted(a, q.params.id!), R = new Map(readers().map((r) => [r.u.id as string, r])), names: string[] = []
    tx(() => { for (const [ids, on] of [[q.body.show, true], [q.body.hide, false]] as const) for (const id of ids) {
      const r = R.get(id); if (!r) throw notFound('That person'); if (id === a.userId) throw new AppError(403, 'denied', 'You cannot change your own access.'); guard(a, r.u); if (r.see(d.id) === on) continue
      const page = (n: 0 | 2) => update('users', id, { grants: tidyGrants(r.u.role, { ...grantsFor(r.u as any), documents: n }) }), have = picked(r.u as any)
      if (on) { if (r.open) choose(id, [...have!, d.id]); else { page(2); choose(id, [d.id]) } }
      else { const all = new Set(everyId()), left = [...(have ?? all)].filter((x) => x !== d.id && all.has(x)); if (have && !left.length) { page(0); choose(id, null) } else choose(id, left) }
      names.push(`${on ? 'shown to' : 'hidden from'} ${r.u.name}`)
    } }); q.note({ target: d.name, link: `/admin/documents/${d.id}`, detail: { changed: names } })
  })
  const see = { needs: ['documents', 2] as ['documents', 2], kind: 'ops' as const }, edit = { needs: ['documents', 3] as ['documents', 3], kind: 'ops' as const }, link = (id: string) => `/admin/documents/${id}`
  route('GET', '/api/documents', see, (a, q) => {
    const may = level(a, 'documents') >= 3, L = mine(a), ok = (id: string) => !L || L.has(id), who = isAdmin(a) ? readers() : null, rows = all(`${ROWS} WHERE d.deleted_at IS NULL ORDER BY d.name COLLATE NOCASE`).filter((r) => ok(r.id)).map((r) => ({ ...shape(r), ...(who ? { seen: who.filter((u) => u.see(r.id)).length } : {}) })), s = period(q.query.period || '30', q.query.from, q.query.to)
    const G = all('SELECT g.at, g.what, g.doc_id FROM document_log g JOIN documents d ON d.id=g.doc_id WHERE g.at>=? AND g.at<? ORDER BY g.at', s.from, s.to).filter((g) => ok(g.doc_id)), n = (w: string) => G.filter((g) => g.what === w).length
    // "All time" starts at the first day something happened, so the chart is not years of nothing.
    const days = new Map<string, { opened: number; downloaded: number }>(), first = q.query.period !== 'all' ? s.fromDay : G.length ? dayOf(G[0]!.at) : s.toDay; for (let d = DateTime.fromISO(first > s.fromDay ? first : s.fromDay), i = 0; d.toISODate()! <= s.toDay && i < 400; d = d.plus({ days: 1 }), i++) days.set(d.toISODate()!, { opened: 0, downloaded: 0 })
    const used = new Map<string, number>(); for (const g of G) if (g.what === 'opened' || g.what === 'downloaded') { const d = days.get(dayOf(g.at)); if (d) d[g.what as 'opened']++; used.set(g.doc_id, (used.get(g.doc_id) ?? 0) + 1) }
    return {
      edit: may, rows, some: !!L, removed: may ? all(`${ROWS} WHERE d.deleted_at IS NOT NULL ORDER BY d.deleted_at DESC LIMIT 50`).filter((r) => ok(r.id)).map((r) => ({ id: r.id, name: r.name, kind: r.kind, at: r.deleted_at })) : [],
      numbers: { label: s.label, total: rows.length, pages: rows.reduce((t, r) => t + (r.pages ?? 0), 0), size: rows.reduce((t, r) => t + (r.size ?? 0), 0), added: n('added'), replaced: n('replaced'), opened: n('opened'), downloaded: n('downloaded'), kinds: DOC_KINDS.map((k) => ({ k, n: rows.filter((r) => r.kind === k).length })), days: [...days].map(([day, x]) => ({ day, ...x })), used: rows.map((r) => ({ k: r.name, n: used.get(r.id) ?? 0 })).filter((r) => r.n).sort((x, y) => y.n - x.n).slice(0, 10) },
    }
  })
  route('POST', '/api/documents', { ...edit, about: 'Attached a document', limit: 60 }, async (a, q) => {
    const { file, pages, fields } = await paper(q, { html: true }), name = named(fields.name), k = Kind.safeParse(fields.kind), id = uuid(), t = now(); free(a, name); sameFile(a, file.data)
    tx(() => { const f = store(file, { resource: 'documents', recordId: id, by: a.userId, type: file.type }); insert('documents', { id, name, kind: k.success ? k.data : docKind(name), file_id: f.id, pages, created_by: a.userId, created_at: t, updated_by: a.userId, updated_at: t }); note(a, id, 'added'); /* What somebody attaches, they can see. */ const L = mine(a); if (L) choose(a.userId, [...L, id]) })
    q.note({ target: name, link: link(id) }); return { id }
  })
  route('GET', '/api/documents/:id', see, (a, q) => {
    const d = wanted(a, q.params.id!), r = shape(one(`${ROWS} WHERE d.id=?`, d.id))
    return { ...r, earlier: all("SELECT f.id, f.name, f.size, f.created_at, u.name by_name FROM files f LEFT JOIN users u ON u.id=f.created_by WHERE f.resource='documents' AND f.record_id=? AND f.deleted_at IS NULL AND f.id<>? ORDER BY f.created_at DESC", d.id, d.file_id), log: all('SELECT g.at, g.what, u.name FROM document_log g LEFT JOIN users u ON u.id=g.user_id WHERE g.doc_id=? ORDER BY g.at DESC LIMIT 20', d.id) }
  })
  route('PATCH', '/api/documents/:id', { ...edit, about: 'Changed a document', body: z.object({ name: z.string().max(400), kind: Kind }) }, (a, q) => {
    const d = wanted(a, q.params.id!), name = named(q.body.name); free(a, name, d.id); if (name === d.name && q.body.kind === d.kind) return
    update('documents', d.id, { name, kind: q.body.kind, updated_by: a.userId, updated_at: now() }); note(a, d.id, 'changed'); q.note({ target: name, link: link(d.id), detail: { was: d.name } })
  })
  route('POST', '/api/documents/:id/file', { ...edit, about: 'Replaced the file of a document', limit: 60 }, async (a, q) => {
    wanted(a, q.params.id!); const { file, pages } = await paper(q, { html: true }), d = wanted(a, q.params.id!); sameFile(a, file.data)
    tx(() => { const f = store(file, { resource: 'documents', recordId: d.id, by: a.userId, type: file.type }); update('documents', d.id, { file_id: f.id, pages, updated_by: a.userId, updated_at: now() }); note(a, d.id, 'replaced') }); q.note({ target: d.name, link: link(d.id) })
  })
  route('DELETE', '/api/documents/:id', { ...edit, about: 'Removed a document' }, (a, q) => { const d = wanted(a, q.params.id!); update('documents', d.id, { deleted_at: now(), updated_by: a.userId }); note(a, d.id, 'removed'); q.note({ target: d.name }) })
  route('POST', '/api/documents/:id/restore', { ...edit, about: 'Brought back a document' }, (a, q) => { const d = wanted(a, q.params.id!, true); free(a, d.name); update('documents', d.id, { deleted_at: null, updated_by: a.userId, updated_at: now() }); note(a, d.id, 'restored'); q.note({ target: d.name, link: link(d.id) }) })
  /** Only from Removed, and only an admin. Every version, its history and its numbers go. The copies in older backups stay until those are replaced. */
  route('DELETE', '/api/documents/:id/forever', { ...edit, admin: true, about: 'Deleted a document for good' }, (a, q) => {
    const d = wanted(a, q.params.id!, true), F = all("SELECT id, sha FROM files WHERE resource='documents' AND record_id=? AND deleted_at IS NULL", d.id)
    tx(() => { for (const f of F) update('files', f.id, { deleted_at: now() }); run('DELETE FROM document_log WHERE doc_id=?', d.id); run('DELETE FROM documents WHERE id=?', d.id); for (const u of all('SELECT id, docs FROM users WHERE docs IS NOT NULL')) { const L = json<string[]>(u.docs, []); if (L.includes(d.id)) choose(u.id, L.filter((x) => x !== d.id)) } })
    for (const f of F) dropFile(f.sha); q.note({ target: d.name })
  })
  /** Counted once per person every ten minutes, so going back and forth is one visit. */
  route('POST', '/api/documents/:id/open', { ...see, about: 'Opened a document', kind: 'view' }, (a, q) => { const d = wanted(a, q.params.id!); q.note({ target: d.name, link: link(d.id) }); if (!count("SELECT COUNT(*) n FROM document_log WHERE doc_id=? AND user_id=? AND what='opened' AND at>?", d.id, a.userId, new Date(Date.now() - 600_000).toISOString())) note(a, d.id, 'opened') })
  route('GET', '/api/documents/:id/page/:page', { ...see, quiet: true }, async (a, q) => { const d = wanted(a, q.params.id!), n = Number(q.params.page); if (!Number.isInteger(n) || n < 1 || n > (d.pages ?? 0)) throw notFound('That page'); return sendFile(q.reply, await cvPage(paperOf(d), n), 'image/png') })
  route('GET', '/api/documents/:id/view', { ...see, quiet: true }, async (a, q) => {
    const f = paperOf(wanted(a, q.params.id!)); if (!isPage(f.name)) throw notFound('That page'); const b = await readFile(await local(f.sha)), wide = b[0] === 0xff && b[1] === 0xfe
    return q.reply.removeHeader('x-frame-options').header('content-security-policy', PAGE_RULES).header('referrer-policy', 'no-referrer').header('cache-control', 'private, no-store').type(wide ? 'text/html; charset=utf-16le' : isUtf8(b) ? 'text/html; charset=utf-8' : 'text/html').send(Buffer.concat([b, Buffer.from(LINKS, wide ? 'utf16le' : 'utf8')]))
  })
  route('GET', '/api/documents/:id/file', { ...see, about: 'Downloaded a document', kind: 'download' }, async (a, q) => {
    const d = wanted(a, q.params.id!), f = paperOf(d, q.query.version); q.note({ target: d.name, link: link(d.id) }); if (!q.req.headers.range) note(a, d.id, 'downloaded'); const web = isPage(f.name), end = web ? '.html' : '.pdf'
    q.reply.header('content-disposition', `attachment; filename="${d.name.replace(/[^\w. -]/g, '_')}${end}"; filename*=UTF-8''${encodeURIComponent(d.name)}${end}`); return range(q, f, web ? 'text/html' : 'application/pdf')
  })
}
