// From an application to Approved VAs in one tap: everything they told us, their face picture, CV and intro video, so nobody types it again.
import { level, need, type Actor } from './auth.ts'
import { setFile } from './approved.ts'
import { AppError, notFound } from './config.ts'
import { getRow, save } from './crud.ts'
import { all, insert, json, now, one, tx, uuid } from './db.ts'
import { kept } from './files.ts'
import type { Route } from './http.ts'
import { experienceOf } from './same.ts'
import { shownFace, type Answers, type Item } from '../shared/forms.ts'
import { byKey, ENGLISH, VA_TOOLS, WEEK } from '../shared/schema.ts'

const R = byKey.approved_vas!, PIC = /\.(png|jpe?g|webp)$/i, PAPER = /\.(pdf|png|jpe?g|webp)$/i, blank = (v: any) => v === null || v === undefined || v === '' || v === '[]' || (Array.isArray(v) && !v.length)
const SAME = ['email', 'phone', 'whatsapp', 'gender', 'birthday', 'address', 'city', 'state', 'country', 'experience', 'education', 'internet', 'power', 'computer', 'can_start']

/** What the application, and the last interview, already say about somebody, in the boxes of an approved VA. */
export function vaFrom(a: Actor, p: any): Record<string, any> {
  const words = String(p.name ?? '').trim().split(/\s+/), o: Record<string, any> = { applicant_id: p.id, first_name: words[0] ?? '', last_name: words.slice(1).join(' ') }, L = json<any[]>(p.answers, []), notes: string[] = []
  for (const k of SAME) if (!blank(p[k])) { const f = R.fields.find((x) => x.k === k)!; if (!f.opts || f.opts.includes(p[k])) o[k] = p[k] }
  const only = (k: string, v: any) => { const opts = R.fields.find((x) => x.k === k)!.opts!, l = (Array.isArray(v) ? v : []).filter((x) => opts.includes(x)); if (l.length) o[k] = l }; only('skills', json(p.skills, [])); if (p.us_hours !== null && p.us_hours !== undefined) o.us_hours = !!p.us_hours
  const put = (k: string, v: any) => { if (blank(o[k]) && !blank(v)) o[k] = v }
  L.forEach((x, n) => {
    const l = String(x.label ?? ''), v = x.value, yes = v === 'Yes', says = yes || v === 'No'; if (blank(v)) return
    if (/telegram/i.test(l) && typeof v === 'string' && x.type !== 'select') put('telegram', v.trim())
    else if (/years?.{0,20}experience|experience.{0,20}years?/i.test(l)) put('experience', experienceOf(v))
    else if (says && /front.?facing camera|webcam/i.test(l)) put('webcam', yes)
    else if (says && /headset/i.test(l)) { put('headset', yes); if (/quiet/i.test(l)) put('quiet_place', yes) }
    else if (says && /\bcomputer\b|\blaptop\b/i.test(l)) put('computer', yes ? 'Working and reliable' : 'No reliable computer')
    else if (says && /\binternet\b|wi-?fi/i.test(l)) put('internet', yes ? 'Reliable' : 'Not reliable')
    else if (yes && /available.{0,20}full.?time/i.test(l)) put('availability', 'Full time')
    else if (/speak english|english level|level of english/i.test(l)) put('english', v === 'Fluent' ? 'Excellent' : ENGLISH.includes(v) ? v : null)
    else if (Array.isArray(v) && /\btools\b/i.test(l)) put('tools', v.filter((t) => VA_TOOLS.includes(t)))
    else if (Array.isArray(v) && /which days/i.test(l)) put('days', WEEK.filter((d) => v.some((t) => String(t).startsWith(d))))
    else if (/tell us about it/i.test(l) && /worked|work, or covered/i.test(String(L[n - 1]?.label ?? ''))) put('work_history', v)
    else if (/how soon/i.test(l)) notes.push(`How soon they can start: ${v}`)
    else if (/video/i.test(l) && /^https:\/\/\S+$/.test(String(v))) put('video_link', v)
  })
  if (p.pay_expected) notes.push(`On their application they asked for $${Number(p.pay_expected).toLocaleString('en-US')} a month.`)
  if (level(a, 'interviews') >= 2) { const i = one('SELECT held_at, interviewer_id, total FROM interviews WHERE applicant_id=? AND deleted_at IS NULL ORDER BY held_at DESC LIMIT 1', p.id); if (i) { put('interviewed_on', String(i.held_at ?? '').slice(0, 10)); put('interviewer_id', i.interviewer_id); put('interview_score', i.total) } }
  if (notes.length) o.notes = notes.join('\n'); return o
}
/** The files on an application that are their face, their CV and their video. An ID is never taken for a face. */
export function papersOf(id: string) {
  const files = all("SELECT * FROM files WHERE resource='applicants' AND record_id=? AND deleted_at IS NULL ORDER BY created_at DESC", id).filter((f) => kept(f.sha)), r = one('SELECT * FROM form_responses WHERE applicant_id=? AND deleted_at IS NULL ORDER BY at DESC LIMIT 1', id), form = r ? json<Item[]>(one('SELECT items FROM forms WHERE id=?', r.form_id)?.items, []) : [], A = json<Answers>(r?.answers, {})
  const at = (ok: (i: Item) => boolean, name: RegExp) => { for (const i of form.filter((x) => x.type === 'file' && ok(x))) for (const x of (Array.isArray(A[i.id]) ? A[i.id] : []) as any[]) { const f = files.find((y) => y.id === x?.id && name.test(y.name)); if (f) return f } return null }
  return { photo: at(shownFace, PIC), cv: at((i) => /\b(cv|resume|r\u00e9sum\u00e9|curriculum)\b/i.test(i.label), PAPER) ?? files.find((f) => PAPER.test(f.name) && /(^|[^a-z])(cv|resume|r\u00e9sum\u00e9|curriculum)([^a-z]|$)/i.test(f.name)) ?? null, video: files.filter((f) => /^video\//.test(f.type)).sort((x, y) => y.size - x.size)[0] ?? null }
}
/** Puts those files on their profile, only where there is none yet. */
export function bringFiles(a: Actor, vaId: string, applicantId: string) {
  const P = papersOf(applicantId), got: string[] = []
  for (const what of ['photo', 'cv', 'video'] as const) {
    const v = one('SELECT * FROM approved_vas WHERE id=?', vaId)!, f = P[what]; if (!f || v[what === 'photo' ? 'photo' : `${what}_id`] || (what === 'video' && v.video_link)) continue
    // The same file may already be there under Files, from when they were added.
    let id = one("SELECT id FROM files WHERE resource='approved_vas' AND record_id=? AND sha=? AND deleted_at IS NULL", v.id, f.sha)?.id as string | undefined
    if (!id) { id = uuid(); insert('files', { id, name: f.name, type: f.type, size: f.size, sha: f.sha, resource: 'approved_vas', record_id: v.id, created_by: a.userId, created_at: now() }) }
    setFile(a, v, what, id); got.push(what)
  }
  return got
}

export function fromApplicationRoutes(route: Route) {
  const person = (a: Actor, id: string) => { need(a, 'candidates', 1); const p = getRow(a, byKey.applicants!, id); if (p.deleted_at) throw notFound('That applicant'); return p }, pic = (id: string) => { const v = one('SELECT photo FROM approved_vas WHERE id=?', id); return v?.photo ? one('SELECT id, name, size FROM files WHERE id=?', v.photo) : null }
  // For the form, when somebody wants to look it over first.
  route('GET', '/api/applicants/:id/as-va', { needs: ['approved_vas', 3] }, (a, q) => { const p = person(a, q.params.id!), o = vaFrom(a, p); return { ...o, applicant_id__name: p.name, ...(o.interviewer_id ? { interviewer_id__name: one('SELECT name FROM users WHERE id=?', o.interviewer_id)?.name } : {}) } })
  route('POST', '/api/applicants/:id/approve', { needs: ['approved_vas', 3], about: 'Moved an applicant to Approved VAs', kind: 'people' }, (a, q) => {
    const p = person(a, q.params.id!), b = vaFrom(a, p); if (!b.last_name) throw new AppError(422, 'name', `${p.name} gave only one name. Add their last name.`)
    const v = save(a, R, { ...b, status: 'Ready to assign', country: b.country ?? 'Nigeria' })
    q.note({ target: v.name, link: `/r/approved_vas/${v.id}` }); return { id: v.id, name: v.name, photo: pic(v.id) }
  })
  // Somebody who was added before this existed: only what is still empty.
  route('POST', '/api/approved-vas/:id/fill', { needs: ['approved_vas', 3], about: 'Filled in an approved VA from their application', kind: 'people' }, (a, q) => {
    const v = getRow(a, R, q.params.id!, true); if (v.deleted_at || !v.applicant_id) throw notFound('Their application'); const p = person(a, v.applicant_id), b = vaFrom(a, p), add = Object.fromEntries(Object.entries(b).filter(([k]) => !['first_name', 'last_name', 'applicant_id'].includes(k) && blank(v[k])))
    const files = tx(() => { if (Object.keys(add).length) save(a, R, add, v.id); return bringFiles(a, v.id, p.id) }); q.note({ target: v.name, link: `/r/approved_vas/${v.id}` }); return { filled: Object.keys(add).length + files.length, photo: files.includes('photo') ? pic(v.id) : null }
  })
}
