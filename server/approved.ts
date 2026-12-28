// Approved VAs: assistants who were interviewed and vetted and are waiting for a client. Their picture and intro video,
// the check that nobody is added twice, and giving them to a client, which makes the assignment everything else reads.
import { z } from 'zod'
import { AppError, notFound } from './config.ts'
import { all, insert, json, now, one, run, tx, update, uuid } from './db.ts'
import { level, need, peopleWith, type Actor } from './auth.ts'
import { after, ageOf, before, getRow, keepHistory, save } from './crud.ts'
import { dropFile, kept, store, storeFrom } from './files.ts'
import { bringFiles } from './fromapplication.ts'
import { clientFrom } from './newclient.ts'
import { clientOf } from './vapath.ts'
import { locate, ngState } from './geo.ts'
import type { Route } from './http.ts'
import { notify } from './notify.ts'
import { partFile, pieceRoutes, unfinished } from './pieces.ts'
import { cvPages } from './shortlist.ts'
import { today } from './time.ts'
import { inIcl } from './workspace-db.ts'
import { byKey, TIMEZONES, VA_KIND, WEEK } from '../shared/schema.ts'

const R = byKey.approved_vas!, P = '/api/approved-vas/:id', LIVE = "status IN ('Active','Trial') AND deleted_at IS NULL"
const CV = /\.(pdf|png|jpe?g|webp)$/i, PICTURE = /\.(png|jpe?g|webp)$/i, VIDEO = /\.(mp4|mov|webm|mkv|3gp)$/i
export const READY = 'Ready to assign', PLACED = 'With a client', GONE = 'No longer available'
const MINE = ['name', 'has_photo', 'has_video', 'has_cv', 'client_id', 'assigned_on', 'staff_id']

/** The last ten digits, so 0803 123 4567 and +234 803 123 4567 are the same number. */
const digits = (v: any) => { const d = String(v ?? '').replace(/\D/g, ''); return d.length >= 7 ? d.slice(-10) : '' }
const same = (x: any, m: any) => (m.email && String(x.email ?? '').toLowerCase() === String(m.email).toLowerCase() ? 'email address' : [digits(x.phone), digits(x.whatsapp)].filter(Boolean).some((d) => d === digits(m.phone) || d === digits(m.whatsapp)) ? 'phone number' : null)
const placedAt = (staff: string | null | undefined) => (staff ? one(`SELECT client_id, start_date FROM placements WHERE staff_id=? AND ${LIVE} AND staff_id NOT IN (SELECT id FROM staff WHERE status='Former') ORDER BY created_at DESC LIMIT 1`, staff) : undefined)

before.approved_vas = (_a, s, o) => {
  // The app keeps these itself. The name always follows the first and last name.
  for (const k of MINE) delete s[k]; const m = { ...o, ...s }
  for (const k of ['first_name', 'last_name']) if (typeof s[k] === 'string') { s[k] = s[k].replace(/\s+/g, ' ').trim(); m[k] = s[k]; if (!s[k]) throw new AppError(422, 'missing', `Fill in "${k === 'first_name' ? 'First name' : 'Last name'}".`) }
  s.name = `${m.first_name} ${m.last_name}`; if (!o) Object.assign(s, { has_photo: 0, has_video: 0, has_cv: 0 })
  for (const f of R.fields) if (f.t === 'multi' && f.opts && Array.isArray(s[f.k])) { const odd = s[f.k].find((x: string) => !f.opts!.includes(x) && !json<string[]>(o?.[f.k], []).includes(x)); if (odd) throw new AppError(422, 'option', `"${odd}" is not one of the choices for "${f.label}".`) }
  if (s.birthday) { const n = ageOf(s.birthday); if (n < 15 || n > 90) throw new AppError(422, 'birthday', n < 0 ? 'That birthday is in the future. Check the year.' : `That birthday makes them ${n}. Check the year.`) }
  if (s.interview_score !== null && s.interview_score !== undefined && (s.interview_score < 0 || s.interview_score > 50)) throw new AppError(422, 'number', 'The interview score is out of 50.')
  if (s.hours_week !== null && s.hours_week !== undefined && (s.hours_week < 1 || s.hours_week > 168)) throw new AppError(422, 'number', 'Hours a week must be between 1 and 168.')
  if (s.state && (!m.country || /nigeria/i.test(m.country))) s.state = ngState(s.state) ?? s.state
  if (!o || ['email', 'phone', 'whatsapp', 'applicant_id'].some((k) => k in s)) for (const x of all('SELECT id, name, email, phone, whatsapp, applicant_id, status FROM approved_vas WHERE deleted_at IS NULL AND id<>?', o?.id ?? '-')) {
    const why = m.applicant_id && x.applicant_id === m.applicant_id ? 'application' : same(x, m); if (why) throw new AppError(409, 'already', `${x.name} is already in Approved VAs with the same ${why}. Open that record and change it instead.`)
  }
  if ('status' in s && s.status !== o?.status) {
    if (s.status === PLACED) throw new AppError(422, 'assign', 'Open them and press "Assign to a client", so the assignment is made too.')
    if (o?.status === PLACED && placedAt(o.staff_id)) throw new AppError(409, 'placed', `${o.name} still has a client. End that assignment on Virtual assistants first, and this changes by itself.`)
    if (o?.status === PLACED) Object.assign(s, { client_id: null, assigned_on: null })
  }
}
/** Whatever they attached to their application comes along, so nobody has to upload it twice. */
after.approved_vas = (a, r, o) => { if (o || !r.applicant_id || level(a, 'candidates') < 1) return; const p = one('SELECT id, stage FROM applicants WHERE id=?', r.applicant_id); if (p && !['Approved', 'Hired'].includes(p.stage)) { update('applicants', p.id, { stage: 'Approved', updated_at: now() }); keepHistory(a, 'applicants', p.id, 'changed', { stage: [p.stage, 'Approved'] }) } for (const f of all("SELECT name, type, size, sha FROM files WHERE resource='applicants' AND record_id=? AND deleted_at IS NULL", r.applicant_id)) insert('files', { id: uuid(), ...f, resource: 'approved_vas', record_id: r.id, created_by: a.userId, created_at: now() }); bringFiles(a, r.id, r.applicant_id) }

/** An intro video that was added to an application later also reaches their profile here, when it has none yet. */
export function giveVideo(a: Actor, applicantId: string, fileId: string) {
  const v = level(a, R.module) >= 3 ? one('SELECT * FROM approved_vas WHERE applicant_id=? AND deleted_at IS NULL AND video_id IS NULL', applicantId) : null, f = v && !v.video_link ? one('SELECT name, type, size, sha FROM files WHERE id=?', fileId) : null; if (!v || !f) return false
  const id = uuid(); insert('files', { id, ...f, resource: R.key, record_id: v.id, created_by: a.userId, created_at: now() } as any); setFile(a, v, 'video', id); return true
}

/** When an assignment starts or ends anywhere in the app, the person here follows it. */
export function vaFollows(staffId: string | null | undefined) {
  if (!staffId || inIcl()) return; const v = one('SELECT id, status, client_id, assigned_on FROM approved_vas WHERE staff_id=? AND deleted_at IS NULL', staffId); if (!v) return; const p = placedAt(staffId)
  const set = p ? { status: PLACED, client_id: p.client_id, assigned_on: p.start_date ?? v.assigned_on ?? today() } : v.status === PLACED ? { status: READY, client_id: null, assigned_on: null } : null
  if (set) follow(v, set)
}
function follow(v: any, set: Record<string, any>) { const ch = Object.fromEntries(Object.entries(set).filter(([k, x]) => (v[k] ?? null) !== x).map(([k, x]) => [k, [v[k] ?? null, x]])); if (!Object.keys(ch).length) return; update('approved_vas', v.id, { ...set, updated_at: now() }); keepHistory(null, 'approved_vas', v.id, 'changed', ch) }
after.staff = (_a, r, o) => { if (!o || r.status === o.status || (r.status !== 'Former' && o.status !== 'Former')) return; const v = one('SELECT id, status, client_id, assigned_on FROM approved_vas WHERE staff_id=? AND deleted_at IS NULL', r.id); if (v && (r.status === 'Former' || v.status === GONE)) { follow(v, { status: r.status === 'Former' ? GONE : READY, client_id: null, assigned_on: null }); vaFollows(r.id) } }

const may = (a: Actor, id: string) => { const v = getRow(a, R, id, true); if (v.deleted_at) throw notFound('That approved VA'); return v }
/** The old picture or video goes, unless another record uses the same file. */
function drop(id: string | null) { for (const f of all('SELECT id, sha FROM files WHERE id=? AND deleted_at IS NULL', id ?? '-')) { update('files', f.id, { deleted_at: now() }); dropFile(f.sha) } }
export const setFile = (a: Actor, v: any, what: 'photo' | 'video' | 'cv', id: string | null) => tx(() => {
  const col = what === 'photo' ? 'photo' : `${what}_id`, had = v[col]; update('approved_vas', v.id, { [col]: id, [`has_${what}`]: id ? 1 : 0, updated_at: now() }); if (had && had !== id) drop(had)
  keepHistory(a, 'approved_vas', v.id, `${!id ? 'removed' : had ? 'replaced' : 'added'} the ${what === 'photo' ? 'picture' : what === 'cv' ? 'CV' : 'intro video'}`, {})
})
/** Somebody who is already on the team under this record, their application, or the same phone or email. */
function onTeam(v: any) {
  const by = v.staff_id ?? (v.applicant_id ? one('SELECT staff_id FROM applicants WHERE id=?', v.applicant_id)?.staff_id : null)
  return (by && one('SELECT * FROM staff WHERE id=? AND deleted_at IS NULL', by)) || all('SELECT * FROM staff WHERE deleted_at IS NULL').find((s) => same(s, v)) || null
}
const COPIED = ['name', 'phone', 'whatsapp', 'telegram', 'email', 'gender', 'birthday', 'address', 'city', 'state', 'country', 'skills', 'english', 'internet', 'power', 'computer', 'emergency_name', 'emergency_phone', 'emergency_relation']

export function approvedRoutes(route: Route) {
  route('GET', P, {}, async (a, q) => {
    const v = getRow(a, R, q.params.id!), f = v.video_id ? one('SELECT id, name, type, size, sha, created_at FROM files WHERE id=? AND deleted_at IS NULL', v.video_id) : null, edit = level(a, R.module) >= 3, cv = v.cv_id ? one('SELECT * FROM files WHERE id=? AND deleted_at IS NULL', v.cv_id) : null
    const papers = edit ? all("SELECT id, name FROM files WHERE resource='approved_vas' AND record_id=? AND deleted_at IS NULL ORDER BY created_at DESC", v.id).filter((x) => CV.test(x.name) && ![v.photo, v.video_id, v.cv_id].includes(x.id)) : []
    const talks = v.applicant_id && level(a, 'interviews') >= 2 ? all('SELECT id, held_at, total, result FROM interviews WHERE applicant_id=? AND deleted_at IS NULL ORDER BY held_at DESC', v.applicant_id) : []
    return { video: f && kept(f.sha) ? { id: f.id, name: f.name, type: f.type, size: f.size, at: f.created_at } : null, cv: cv && kept(cv.sha) ? { id: cv.id, name: cv.name, size: cv.size, at: cv.created_at, pages: await cvPages(cv) } : null, papers, resume: edit ? unfinished(v.id, a.userId) : null, talks, canEdit: edit, canAssign: edit && level(a, 'assistants') >= 3 && v.status !== GONE && !v.deleted_at }
  })
  route('POST', `${P}/photo`, { about: 'Added the picture of an approved VA', kind: 'people' }, async (a, q) => {
    const v = may(a, q.params.id!), f = (await q.files()).files[0]; if (!f || !PICTURE.test(f.name)) throw new AppError(415, 'photo', 'Choose a JPG, PNG or WebP picture.'); if (f.data.length > 12e6) throw new AppError(413, 'photo', 'Choose a picture under 12 MB.')
    const r = store(f, { resource: R.key, recordId: v.id, by: a.userId }); setFile(a, v, 'photo', r.id); q.note({ target: v.name, link: `/r/approved_vas/${v.id}` }); return { id: r.id }
  })
  route('POST', `${P}/cv`, { about: 'Added the CV of an approved VA', kind: 'people' }, async (a, q) => {
    const v = may(a, q.params.id!), f = (await q.files()).files[0]; if (!f || !CV.test(f.name)) throw new AppError(415, 'cv', 'Choose a PDF or a picture. If the CV is a Word file, save it as a PDF first.'); if (f.data.length > 20e6) throw new AppError(413, 'cv', 'Choose a file under 20 MB.')
    if (/\.pdf$/i.test(f.name) && f.data.subarray(0, 1024).indexOf('%PDF') < 0) throw new AppError(415, 'cv', 'That file is not a real PDF. Save it again as a PDF.')
    const r = store(f, { resource: R.key, recordId: v.id, by: a.userId }); if (!(await cvPages(one('SELECT * FROM files WHERE id=?', r.id)))) { drop(r.id); throw new AppError(422, 'cv', 'That PDF could not be opened. It may be locked with a password.') } setFile(a, v, 'cv', r.id); q.note({ target: v.name, link: `/r/approved_vas/${v.id}` }); return { id: r.id }
  })
  route('POST', `${P}/cv/use`, { about: 'Chose the CV of an approved VA', kind: 'people', body: z.object({ file: z.string().max(80) }) }, async (a, q) => { const v = may(a, q.params.id!), f = one("SELECT * FROM files WHERE id=? AND resource='approved_vas' AND record_id=? AND deleted_at IS NULL", q.body.file, v.id); if (!f || !CV.test(f.name)) throw notFound('That file'); if (!(await cvPages(f))) throw new AppError(422, 'cv', 'That PDF could not be opened. It may be locked with a password.'); setFile(a, v, 'cv', f.id); q.note({ target: v.name }) })
  route('DELETE', `${P}/:what`, { about: 'Removed the picture, video or CV of an approved VA', kind: 'people' }, (a, q) => { const w = q.params.what!; if (w !== 'photo' && w !== 'video' && w !== 'cv') throw notFound(); const v = may(a, q.params.id!); setFile(a, v, w, null); q.note({ target: v.name }) })
  pieceRoutes(route, {
    base: P, kinds: VIDEO, largest: 2 * 1024 ** 3, word: 'video', may, wrongKind: (n) => `"${n}" is not a video this app can keep. Use an MP4 or MOV file.`, tooBig: 'That video is larger than 2 GB. Send a shorter or smaller one.',
    finish: async (a, u) => { const v = may(a, u.record), f = await storeFrom(partFile(u.id), u.name, { resource: R.key, recordId: v.id, by: a.userId }); setFile(a, v, 'video', f.id); return { file: f.id, name: v.name } },
  })
  route('POST', `${P}/assign`, { about: 'Assigned an approved VA to a client', kind: 'ops', body: z.object({ client_id: z.string().max(80).nullish(), shortlist_id: z.string().max(80).nullish(), status: z.enum(['Trial', 'Active']), role: z.string().trim().max(120).optional(), start_date: z.string().regex(/^\d{4}-\d\d-\d\d$/).optional(), days: z.array(z.enum(WEEK as [string, ...string[]])).max(7).optional(), shift_start: z.string().regex(/^\d\d:\d\d$/).optional(), shift_end: z.string().regex(/^\d\d:\d\d$/).optional(), timezone: z.enum(TIMEZONES as [string, ...string[]]).optional() }) }, (a, q) => {
    need(a, 'assistants', 3); if (inIcl()) throw new AppError(409, 'business', 'Switch to Omira first. Approved VAs work for Omira clients.'); const v = may(a, q.params.id!), b = q.body, sl = !b.client_id && b.shortlist_id && level(a, 'shortlists') >= 2 ? one('SELECT * FROM shortlists WHERE id=? AND deleted_at IS NULL', b.shortlist_id) : null
    // Straight from a shortlist: the business it was made for, which becomes a client now if it was not one yet.
    let client = b.client_id ? one('SELECT id, name FROM clients WHERE id=? AND deleted_at IS NULL', b.client_id) : sl ? clientOf(sl) : null; if (!client && !sl) throw new AppError(422, 'client', 'Choose the client from the list.'); if (!client && level(a, 'clients') < 3) throw new AppError(403, 'client', `${sl!.business || sl!.contact_name} is not on Clients yet. Ask somebody who can add clients.`); if (v.status === GONE) throw new AppError(409, 'gone', `${v.name} is marked as no longer available.`)
    const had = onTeam(v); if (had?.status === 'Former') throw new AppError(409, 'former', `${had.name} is a former team member. Bring them back on Team members first.`)
    if (had && client && one(`SELECT 1 x FROM placements WHERE staff_id=? AND client_id=? AND ${LIVE}`, had.id, client.id)) throw new AppError(409, 'already', `${v.name} already works for ${client.name}.`)
    const made = tx(() => {
      if (!client) { const id = clientFrom(a, { lead_id: sl!.lead_id, name: sl!.business || sl!.contact_name, contact_name: sl!.contact_name, phone: sl!.phone, email: sl!.email }); client = one('SELECT id, name FROM clients WHERE id=?', id)!; keepHistory(a, 'clients', id, 'added', {}); update('shortlists', sl!.id, { client_id: id }) }
      let staff = had?.id as string | undefined
      if (!staff) {
        staff = uuid(); const pic = v.photo ? one('SELECT name, type, size, sha FROM files WHERE id=? AND deleted_at IS NULL', v.photo) : null, photo = pic ? uuid() : null
        if (pic) insert('files', { id: photo, ...pic, resource: 'avatar', record_id: staff, created_by: a.userId, created_at: now() } as any)
        const known: string[] = byKey.staff!.fields.find((f) => f.k === 'skills')?.opts ?? [], spot = locate({ city: v.city, state: v.state, country: v.country }, staff)
        insert('staff', { id: staff, ...Object.fromEntries(COPIED.map((k) => [k, v[k] ?? null])), skills: JSON.stringify(json<string[]>(v.skills, []).filter((s) => known.includes(s))), ...(spot ?? {}), photo, applicant_id: v.applicant_id ?? null, kind: VA_KIND, tier: 'Agent', job_title: 'Virtual assistant', status: 'Available', start_date: b.start_date ?? today(), created_at: now(), updated_at: now(), created_by: a.userId } as any); keepHistory(a, 'staff', staff, 'added', {})
        if (v.applicant_id) { const p = one('SELECT id, stage FROM applicants WHERE id=? AND staff_id IS NULL', v.applicant_id); if (p) { update('applicants', p.id, { staff_id: staff, stage: 'Hired', updated_at: now() }); if (p.stage !== 'Hired') keepHistory(a, 'applicants', p.id, 'changed', { stage: [p.stage, 'Hired'] }) } }
        notify(peopleWith('staff', 3), { title: 'New on the team', body: `${v.name} was assigned to ${client.name} and added to Team members.`, link: `/r/staff/${staff}`, kind: 'people', except: a.userId })
      }
      if (v.staff_id !== staff) run('UPDATE approved_vas SET staff_id=? WHERE id=?', staff, v.id)
      const p = save(a, byKey.placements!, { client_id: client.id, staff_id: staff, role: b.role || 'Virtual assistant', status: b.status, start_date: b.start_date ?? today(), ...(b.days?.length ? { days: b.days } : {}), ...(b.shift_start ? { shift_start: b.shift_start } : {}), ...(b.shift_end ? { shift_end: b.shift_end } : {}), ...(b.timezone ? { timezone: b.timezone } : {}) })
      const cur = one('SELECT id, status, client_id, assigned_on FROM approved_vas WHERE id=?', v.id), set = { status: PLACED, client_id: client.id, assigned_on: b.start_date ?? today() }; follow(cur, set)
      return { staff, placement: p.id, added: !had }
    })
    q.note({ target: `${v.name} to ${client.name}`, link: `/r/placements/${made.placement}` }); return { ...made, client: client.name }
  })
}
