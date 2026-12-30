// From an application to Approved VAs in one tap: everything they told us, their face picture, CV and intro video, so nobody types it again.
// After that it keeps following them by itself: see carry().
import { level, need, type Actor } from './auth.ts'
import { setFile } from './approved.ts'
import { AppError, log, notFound } from './config.ts'
import { ageOf, getRow, keepHistory, save } from './crud.ts'
import { isWord } from './cvword.ts'
import { all, insert, json, now, one, run, tx, update, uuid } from './db.ts'
import { kept } from './files.ts'
import { ngState } from './geo.ts'
import type { Route } from './http.ts'
import { experienceOf } from './same.ts'
import { inIcl } from './workspace-db.ts'
import { shownFace, type Answers, type Item } from '../shared/forms.ts'
import { byKey, ENGLISH, VA_TOOLS, WEEK } from '../shared/schema.ts'

const R = byKey.approved_vas!, PIC = /\.(png|jpe?g|webp)$/i, PAPER = /\.(pdf|docx|png|jpe?g|webp)$/i, blank = (v: any) => v === null || v === undefined || v === '' || v === '[]' || (Array.isArray(v) && !v.length)
const SAME = ['email', 'phone', 'whatsapp', 'gender', 'birthday', 'address', 'city', 'state', 'country', 'experience', 'education', 'school', 'internet', 'power', 'computer', 'can_start']

/** Their own words about why somebody should choose them, for a client to read. What they say about pay is left out. */
const inWords = (t: any) => { const L = String(t).replace(/\s+/g, ' ').trim().match(/[^.!?]+[.!?]*\s*/g) ?? []; let s = ''; for (const x of L) if (!/[$\u20a6]|\b(salary|salaries|pay|paid|naira|dollars?|usd|ngn)\b/i.test(x)) { if (s && (s + x).length > 700) break; s += x } return s.trim().length >= 20 ? s.trim().slice(0, 900) : null }
/** What the application, and the last interview, already say about somebody, in the boxes of an approved VA. */
export function vaFrom(a: Actor | null, p: any): Record<string, any> {
  const words = String(p.name ?? '').trim().split(/\s+/), o: Record<string, any> = { applicant_id: p.id, first_name: words[0] ?? '', last_name: words.slice(1).join(' ') }, L = json<any[]>(p.answers, []), notes: string[] = []
  for (const k of SAME) if (!blank(p[k])) { const f = R.fields.find((x) => x.k === k)!; if (!f.opts || f.opts.includes(p[k])) o[k] = p[k] }
  const only = (k: string, v: any) => { const opts = R.fields.find((x) => x.k === k)!.opts!, l = (Array.isArray(v) ? v : []).filter((x) => opts.includes(x)); if (l.length) o[k] = l }; only('skills', json(p.skills, []));
  /* What they wrote themselves, because our list did not have it. */ const wrote = json<any[]>(p.skills, []).filter((x) => typeof x === 'string' && x.trim() && !(o.skills ?? []).includes(x)).join(', ').slice(0, 300); if (wrote) o.other_skills = wrote; if (p.us_hours !== null && p.us_hours !== undefined) o.us_hours = !!p.us_hours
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
    else if (typeof v === 'string' && /why (you|we) should|why should (you|we)|about yourself/i.test(l)) put('intro', inWords(v))
    else if (/how soon/i.test(l)) notes.push(`How soon they can start: ${v}`)
    else if (/video/i.test(l) && /^https:\/\/\S+$/.test(String(v))) put('video_link', v)
  })
  if (p.pay_expected) notes.push(`On their application they asked for $${Number(p.pay_expected).toLocaleString('en-US')} a month.`)
  if (!a || level(a, 'interviews') >= 2) { const i = one('SELECT held_at, interviewer_id, total FROM interviews WHERE applicant_id=? AND deleted_at IS NULL ORDER BY held_at DESC LIMIT 1', p.id); if (i) { put('interviewed_on', String(i.held_at ?? '').slice(0, 10)); put('interviewer_id', i.interviewer_id); put('interview_score', i.total) } }
  if (notes.length) o.notes = notes.join('\n'); return o
}
/** The files on an application that are their face, their CV and their video. An ID is never taken for a face. */
export function papersOf(id: string) {
  const files = all("SELECT * FROM files WHERE resource='applicants' AND record_id=? AND deleted_at IS NULL ORDER BY created_at DESC, rowid DESC", id).filter((f) => kept(f.sha)), films = files.filter((f) => /^video\//.test(f.type)), r = one('SELECT * FROM form_responses WHERE applicant_id=? AND deleted_at IS NULL ORDER BY at DESC LIMIT 1', id), form = r ? json<Item[]>(one('SELECT items FROM forms WHERE id=?', r.form_id)?.items, []) : [], A = json<Answers>(r?.answers, {})
  const at = (ok: (i: Item) => boolean, name: RegExp) => { for (const i of form.filter((x) => x.type === 'file' && ok(x))) for (const x of (Array.isArray(A[i.id]) ? A[i.id] : []) as any[]) { const f = files.find((y) => y.id === x?.id && name.test(y.name)); if (f) return f } return null }
  return { photo: at(shownFace, PIC), cv: at((i) => /\b(cv|resume|r\u00e9sum\u00e9|curriculum)\b/i.test(i.label), PAPER) ?? files.find((f) => PAPER.test(f.name) && /(^|[^a-z])(cv|resume|r\u00e9sum\u00e9|curriculum)([^a-z]|$)/i.test(f.name)) ?? null, /* The one the team changed it to counts first. */ video: films[0]?.created_by ? films[0] : films.filter((f) => !f.created_by).sort((x, y) => y.size - x.size)[0] ?? null }
}
const digits = (v: any) => { const d = String(v ?? '').replace(/\D/g, ''); return d.length >= 7 ? d.slice(-10) : '' }
/** Somebody who was added by hand and also applied, with the same email address or phone number. Their newest application counts. */
function theirs(v: any) {
  const mail = String(v.email ?? '').trim().toLowerCase(), D = [digits(v.phone), digits(v.whatsapp)].filter(Boolean); if (!mail && !D.length) return null
  return all('SELECT id, email, phone, whatsapp FROM applicants WHERE deleted_at IS NULL ORDER BY created_at DESC').find((p) => ((mail && String(p.email ?? '').trim().toLowerCase() === mail) || D.some((d) => d === digits(p.phone) || d === digits(p.whatsapp))) && !one('SELECT 1 x FROM approved_vas WHERE applicant_id=? AND deleted_at IS NULL', p.id))?.id as string | undefined ?? null
}
/**
 * Everything on an application follows the person to Approved VAs by itself, and from there to every shortlist and client.
 * `carried` keeps what came along before: a box our team changed or emptied stays the way they left it, and a new answer or video still comes through.
 */
export function carry(vaId: string, a: Actor | null = null): string[] {
  if (inIcl()) return []; const got: string[] = []
  tx(() => {
    let v = one('SELECT * FROM approved_vas WHERE id=? AND deleted_at IS NULL', vaId); if (!v) return; const past = json<Record<string, any>>(v.carried, {}), next = { ...past }, set: Record<string, any> = {}
    if (!v.applicant_id) { const id = 'applicant_id' in past ? null : theirs(v); if (!id) return; set.applicant_id = id; const p = one('SELECT id, stage FROM applicants WHERE id=?', id)!; if (!['Approved', 'Hired'].includes(p.stage)) { update('applicants', id, { stage: 'Approved', updated_at: now() }); keepHistory(a, 'applicants', id, 'changed', { stage: [p.stage, 'Approved'] }) } }
    const p = one('SELECT * FROM applicants WHERE id=? AND deleted_at IS NULL', set.applicant_id ?? v.applicant_id); if (!p) return; next.applicant_id = p.id
    const others = all('SELECT email, phone, whatsapp FROM approved_vas WHERE deleted_at IS NULL AND id<>?', v.id), free = (k: string, x: any) => (k === 'birthday' ? ageOf(x) >= 15 && ageOf(x) <= 90 : k === 'email' ? !others.some((o) => String(o.email ?? '').toLowerCase() === String(x).toLowerCase()) : k === 'phone' || k === 'whatsapp' ? !others.some((o) => [o.phone, o.whatsapp].some((y) => digits(y) && digits(y) === digits(x))) : true)
    for (const [k, raw] of Object.entries(vaFrom(a, p))) {
      if (['first_name', 'last_name', 'applicant_id'].includes(k)) continue; const x = Array.isArray(raw) ? JSON.stringify(raw) : typeof raw === 'boolean' ? Number(raw) : k === 'state' ? ngState(raw) ?? raw : raw; if (past[k] === x) continue
      if ((blank(v[k]) || (k in past && v[k] === past[k])) && free(k, x)) { set[k] = x; got.push(k) } next[k] = x
    }
    if (Object.keys(set).length) { update('approved_vas', v.id, { ...set, updated_at: now() }); keepHistory(a, 'approved_vas', v.id, 'changed', Object.fromEntries(Object.entries(set).map(([k, x]) => [k, [v![k] ?? null, x]]))) }
    const P = papersOf(p.id)
    for (const what of ['photo', 'cv', 'video'] as const) {
      const f = P[what], key = 'file_' + what; if (!f || past[key] === f.sha) continue; v = one('SELECT * FROM approved_vas WHERE id=?', vaId)!; const had = v[what === 'photo' ? 'photo' : `${what}_id`], now1 = had ? one('SELECT sha FROM files WHERE id=? AND deleted_at IS NULL', had)?.sha : null; if (what === 'video' && !had && v.video_link) continue; next[key] = f.sha; if (now1 && now1 !== past[key]) continue
      // The same file may already be there under Files, from when they were added.
      let id = one("SELECT id FROM files WHERE resource='approved_vas' AND record_id=? AND sha=? AND deleted_at IS NULL", v.id, f.sha)?.id as string | undefined
      if (!id) { id = uuid(); insert('files', { id, name: f.name, type: f.type, size: f.size, sha: f.sha, resource: 'approved_vas', record_id: v.id, created_by: a?.userId ?? null, created_at: now() }) }
      setFile(a, v, what, id); got.push(what)
    }
    const s = JSON.stringify(next); if (s !== v.carried) run('UPDATE approved_vas SET carried=? WHERE id=?', s, vaId)
  }); return got
}
/** After something changed on an application. */
export function carryFrom(applicantId: string | null | undefined, a: Actor | null = null): string[] { const v = applicantId && !inIcl() ? one('SELECT id FROM approved_vas WHERE applicant_id=? AND deleted_at IS NULL', applicantId) : null; return v ? carry(v.id, a) : [] }
/** The team chose another video on the application. It goes to their profile, also when the one there was put there by hand. */
export function letVideoFollow(applicantId: string) { const v = one('SELECT * FROM approved_vas WHERE applicant_id=? AND deleted_at IS NULL', applicantId), sha = v?.video_id ? one('SELECT sha FROM files WHERE id=? AND deleted_at IS NULL', v.video_id)?.sha : null; if (v && sha) run('UPDATE approved_vas SET carried=? WHERE id=?', JSON.stringify({ ...json<Record<string, any>>(v.carried, {}), file_video: sha }), v.id) }
/** The team took a video off an application: the same video goes from their profile too. Another one stays. */
export function uncarryVideo(applicantId: string, a: Actor) { const v = one('SELECT * FROM approved_vas WHERE applicant_id=? AND deleted_at IS NULL', applicantId); if (!v) return; const { file_video: sha, ...rest } = json<Record<string, any>>(v.carried, {}); if (!sha) return; if (v.video_id && one('SELECT sha FROM files WHERE id=?', v.video_id)?.sha === sha) setFile(a, v, 'video', null); run('UPDATE approved_vas SET carried=? WHERE id=?', JSON.stringify(rest), v.id) }
/** Everybody, when the app starts and once an hour, for people who were approved before this existed. */
export function carryAll() { for (const v of all("SELECT id FROM approved_vas WHERE deleted_at IS NULL AND status<>'No longer available'")) try { carry(v.id) } catch (e) { log('error', 'an application could not follow to its approved VA', { id: v.id, error: String((e as Error).message ?? e).slice(0, 300) }) } }

export function fromApplicationRoutes(route: Route) {
  const person = (a: Actor, id: string) => { need(a, 'candidates', 1); const p = getRow(a, byKey.applicants!, id); if (p.deleted_at) throw notFound('That applicant'); return p }, pic = (id: string) => { const v = one('SELECT photo FROM approved_vas WHERE id=?', id); return v?.photo ? one('SELECT id, name, size FROM files WHERE id=?', v.photo) : null }
  // For the form, when somebody wants to look it over first.
  route('GET', '/api/applicants/:id/as-va', { needs: ['approved_vas', 3] }, (a, q) => { const p = person(a, q.params.id!), o = vaFrom(a, p); return { ...o, applicant_id__name: p.name, ...(o.interviewer_id ? { interviewer_id__name: one('SELECT name FROM users WHERE id=?', o.interviewer_id)?.name } : {}) } })
  route('POST', '/api/applicants/:id/approve', { needs: ['approved_vas', 3], about: 'Moved an applicant to Approved VAs', kind: 'people' }, (a, q) => {
    const p = person(a, q.params.id!), b = vaFrom(a, p); if (!b.last_name) throw new AppError(422, 'name', `${p.name} gave only one name. Add their last name.`)
    const v = save(a, R, { ...b, status: 'Ready to assign', country: b.country ?? 'Nigeria' })
    q.note({ target: v.name, link: `/r/approved_vas/${v.id}` }); return { id: v.id, name: v.name, photo: pic(v.id) }
  })
  route('POST', '/api/approved-vas/:id/fill', { needs: ['approved_vas', 3], about: 'Filled in an approved VA from their application', kind: 'people' }, (a, q) => {
    const v = getRow(a, R, q.params.id!, true); if (v.deleted_at || !v.applicant_id) throw notFound('Their application'); person(a, v.applicant_id); const got = carry(v.id, a); q.note({ target: v.name, link: `/r/approved_vas/${v.id}` }); return { filled: got.length, photo: got.includes('photo') ? pic(v.id) : null }
  })
}
