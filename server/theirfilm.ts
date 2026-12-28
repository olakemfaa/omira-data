// The intro video and CV of one person, wherever they show up: their interviews, their team member record and the clients they work for.
// Nothing is copied. It is always the file on their Approved VA profile, or the one on their application when they have no profile.
import type { Actor } from './auth.ts'
import { notFound } from './config.ts'
import { getRow } from './crud.ts'
import { one } from './db.ts'
import { kept } from './files.ts'
import { papersOf } from './fromapplication.ts'
import { sendFile, type Route } from './http.ts'
import { cvPage, cvPages, range } from './shortlist.ts'
import { byKey } from '../shared/schema.ts'

const KINDS = ['staff', 'placements', 'interviews'], file = (id: any) => { const f = id ? one('SELECT * FROM files WHERE id=? AND deleted_at IS NULL', id) : null; return f && kept(f.sha) ? f : null }
/** Whoever may open the record may see the person's video on it. */
function theirs(a: Actor, kind: string, id: string) {
  if (!KINDS.includes(kind)) throw notFound(); const r = getRow(a, byKey[kind]!, id), staff = kind === 'staff' ? r : kind === 'placements' && r.staff_id ? one('SELECT * FROM staff WHERE id=?', r.staff_id) : null
  const by = (sql: string, x: any) => (x ? one(sql, x) : undefined), VA = 'SELECT * FROM approved_vas WHERE deleted_at IS NULL AND '
  let v = by(VA + 'staff_id=?', staff?.id), app = r.applicant_id ?? staff?.applicant_id ?? v?.applicant_id ?? by('SELECT id FROM applicants WHERE staff_id=? AND deleted_at IS NULL ORDER BY created_at DESC', staff?.id)?.id ?? null; v ??= by(VA + 'applicant_id=?', app)
  const sent = app && one('SELECT 1 x FROM applicants WHERE id=? AND deleted_at IS NULL', app) ? papersOf(app) : null
  return { name: v?.name ?? staff?.name ?? r.name ?? '', video: file(v?.video_id) ?? sent?.video ?? null, cv: file(v?.cv_id) ?? sent?.cv ?? null, link: /^https:\/\//.test(v?.video_link ?? '') ? v!.video_link : null }
}
export function theirFilmRoutes(route: Route) {
  const P = '/api/their-film/:kind/:id', get = (a: Actor, q: any) => theirs(a, q.params.kind!, q.params.id!)
  route('GET', P, {}, async (a, q) => { const x = get(a, q), pages = x.cv ? await cvPages(x.cv) : 0; return { name: x.name, video: x.video ? { id: x.video.id, size: x.video.size } : null, link: x.video ? null : x.link, cv: pages ? { id: x.cv.id, name: x.cv.name, pages } : null } })
  route('GET', `${P}/video`, { quiet: true }, (a, q) => { const f = get(a, q).video; if (!f) throw notFound('That video'); return range(q, f, /^video\//.test(f.type) ? f.type : 'video/mp4') })
  route('GET', `${P}/cv/:page`, { quiet: true }, async (a, q) => { const f = get(a, q).cv, n = Number(q.params.page); if (!f || !Number.isInteger(n) || n < 1 || n > (await cvPages(f))) throw notFound('That page'); return /^image\//.test(f.type) ? range(q, f, f.type) : sendFile(q.reply, await cvPage(f, n), 'image/png') })
}
