// People who applied before the form asked for skills pick them here. One link for everybody, where they say who they are, and a private link for each person.
// What they tap goes on their application, and from there to Approved VAs and every shortlist (carry in fromapplication.ts).
import { z } from 'zod'
import { need, randomToken, type Actor } from './auth.ts'
import { AppError, config, notFound } from './config.ts'
import { getRow, keepHistory } from './crud.ts'
import { CURRENT } from './current.ts'
import { all, insert, json, now, one, run, tx, update } from './db.ts'
import { carryFrom } from './fromapplication.ts'
import { limit, type Route } from './http.ts'
import { OTHER, read, type Answers, type Item } from '../shared/forms.ts'
import { byKey, SKILLS } from '../shared/schema.ts'

export const ASK: Item = { id: 'skills', type: 'multi', label: 'Which skills do you have?', help: 'Tap every one that you can do well.', maps: 'skills', required: true, options: SKILLS, other: true }
const base = () => `${config.publicUrl || `http://127.0.0.1:${config.port}`}/skills`, listed = (v: any) => json<string[]>(v, []).filter((x) => typeof x === 'string' && x.trim()), digits = (v: any) => { const d = String(v ?? '').replace(/\D/g, ''); return d.length >= 7 ? d.slice(-10) : '' }, mail = (v: any) => String(v ?? '').trim().toLowerCase(), firstOf = (n: any) => String(n ?? '').trim().split(/\s+/)[0] ?? ''
const vaOf = (id: string) => one('SELECT id, skills FROM approved_vas WHERE applicant_id=? AND deleted_at IS NULL', id)

function tokenOf(id: string): string { const had = one('SELECT token FROM skill_links WHERE applicant_id=?', id); if (had) return had.token; const token = randomToken(); insert('skill_links', { applicant_id: id, token, created_at: now() }); return token }
const byToken = (t: string) => { const l = one('SELECT * FROM skill_links WHERE token=?', t), p = l && one('SELECT * FROM applicants WHERE id=? AND deleted_at IS NULL', l.applicant_id); if (!p) throw notFound('That page'); return { l: l!, p } }
/** Only people who applied to be an assistant: other jobs, such as a driver, have no use for these skills. Somebody who applied twice is one person. The application behind their approved profile counts, then the newest. */
function people() {
  const L = all("SELECT p.id, p.name, p.email, p.phone, p.whatsapp, p.stage, p.skills, p.created_at, v.id va, v.skills va_skills, k.asked_at, k.opened_at, k.done_at FROM applicants p LEFT JOIN approved_vas v ON v.applicant_id=p.id AND v.deleted_at IS NULL LEFT JOIN skill_links k ON k.applicant_id=p.id WHERE p.deleted_at IS NULL AND (v.id IS NOT NULL OR (" + CURRENT('p.') + " AND (p.form_id IS NULL OR COALESCE(p.position,'')='' OR p.position LIKE '%assistant%'))) ORDER BY v.id IS NULL, p.created_at DESC"), seen = new Set<string>()
  return L.filter((p) => { const k = mail(p.email) || digits(p.whatsapp || p.phone) || p.id; if (seen.has(k)) return false; seen.add(k); return true })
}
const known = (p: any) => listed(p.skills).length > 0 || listed(p.va_skills).length > 0
const message = (first: string, link: string) => `Hello${first ? ` ${first}` : ''}, this is Naijomi. Thank you for applying to be a virtual assistant. Please tap the skills you have, so we can match you with the right clients: ${link}\n\nThis link is only for you.`
const brief = (p: any) => { const link = `${base()}/${tokenOf(p.id)}`; return { id: p.id, name: p.name, stage: p.stage, va: p.va ?? null, to: p.whatsapp || p.phone || null, link, message: message(firstOf(p.name), link), asked: p.asked_at ?? null, opened: p.opened_at ?? null } }

/** On the application itself: skills that did not come with the form still show there. */
export function withSkills<T extends { items: Item[]; answers: Answers }>(row: any, x: T): T {
  const have = listed(row.skills); if (!have.length) return x; const i = x.items.find((y) => y.maps === 'skills'); if (i && Array.isArray(x.answers[i.id]) && (x.answers[i.id] as any[]).length) return x
  const at = i ?? { ...ASK, id: 'skills_later', label: 'Their skills', required: false }; return { ...x, items: i ? x.items : [...x.items, at], answers: { ...x.answers, [at.id]: have } }
}

const SHOWN = 40
export function askSkillsRoutes(route: Route) {
  const pub = { open: true, limit: 60 } as const
  // Both have to match, and the answer never says which one was wrong, so nobody can use this to find out who applied.
  route('POST', '/api/skills', { open: true, limit: 20, body: z.object({ email: z.string().trim().max(200), phone: z.string().trim().max(40) }) }, (_a, q) => {
    const m = mail(q.body.email), d = digits(q.body.phone), p = m && d ? people().find((x) => mail(x.email) === m && [x.whatsapp, x.phone].some((y) => digits(y) === d)) : null
    if (!p) { limit(`skillfind:${q.req.ip}`, 25, 60); throw new AppError(404, 'nobody', 'We could not find an application with that email and WhatsApp number together. Use the same ones you applied with.') }
    return { token: tokenOf(p.id) }
  })
  route('GET', '/api/skills/:token', pub, (a, q) => { const { l, p } = byToken(q.params.token!); if (!a && !l.opened_at) run('UPDATE skill_links SET opened_at=? WHERE applicant_id=?', now(), p.id); return { first: firstOf(p.name), staff: !!a, item: ASK, value: listed(p.skills).map((s) => (SKILLS.includes(s) ? s : OTHER + s)) } })
  route('POST', '/api/skills/:token', { open: true, limit: 20, about: 'An applicant chose their skills', kind: 'people', body: z.object({ skills: z.array(z.string().max(320)).max(100) }) }, (a, q) => {
    if (a) throw new AppError(409, 'staff', 'You are signed in, so nothing was saved. Only the applicant can send this. Add skills on their profile instead.')
    const { p } = byToken(q.params.token!), r = read(ASK, q.body.skills); if (r.error) throw new AppError(422, 'answer', 'Tap at least one skill.')
    const mine = (r.v as string[]).map((x) => x.replace(OTHER, '').trim()).filter(Boolean), list = JSON.stringify(mine), t = now()
    tx(() => {
      update('applicants', p.id, { skills: list, updated_at: t }); run('UPDATE skill_links SET done_at=?, opened_at=COALESCE(opened_at, ?) WHERE applicant_id=?', t, t, p.id); keepHistory(null, 'applicants', p.id, 'changed', { skills: [p.skills ?? null, list] }); carryFrom(p.id)
      // Somebody who is on the team already, with nothing under skills there.
      const s = one('SELECT id, skills FROM staff WHERE (applicant_id=? OR id=?) AND deleted_at IS NULL', p.id, p.staff_id ?? ''), ours = JSON.stringify(mine.filter((x) => SKILLS.includes(x))); if (s && !listed(s.skills).length && ours !== '[]') { update('staff', s.id, { skills: ours, updated_at: t }); keepHistory(null, 'staff', s.id, 'changed', { skills: [s.skills ?? null, ours] }) }
    }); q.note({ target: p.name, link: `/r/applicants/${p.id}` }); return { count: mine.length }
  })
  // ---- Our team ----
  route('GET', '/api/skill-asks', { needs: ['candidates', 3] }, (_a, r) => {
    const L = people().filter((p) => p.stage !== 'Rejected'), left = L.filter((p) => !known(p)), q = String(r.query.q ?? '').trim().toLowerCase().slice(0, 100), found = q ? left.filter((p) => [p.name, p.email].some((x) => String(x ?? '').toLowerCase().includes(q))) : left
    return tx(() => ({ link: base(), group: `Hello! If you applied to be a virtual assistant with Naijomi, please tell us your skills so we can match you with the right clients. Open the link and tap the ones you have: ${base()}\n\nUse the same email and WhatsApp number you applied with.`, total: L.length, have: L.length - left.length, asked: left.filter((p) => p.asked_at).length, opened: left.filter((p) => p.opened_at).length, chose: L.filter((p) => p.done_at).length, left: left.length, found: found.length, people: found.slice(0, SHOWN).map(brief) }))
  })
  const may = (a: Actor, id: string) => { need(a, 'candidates', 3); const p = getRow(a, byKey.applicants!, id, true); if (p.deleted_at) throw notFound('That applicant'); return p }
  route('GET', '/api/skill-asks/:id', {}, (a, q) => { const p = may(a, q.params.id!), v = vaOf(p.id), k = one('SELECT * FROM skill_links WHERE applicant_id=?', p.id); return { ...brief({ ...p, va: v?.id, asked_at: k?.asked_at, opened_at: k?.opened_at }), done: known({ skills: p.skills, va_skills: v?.skills }) } })
  route('POST', '/api/skill-asks/:id', { about: 'Asked an applicant for their skills', kind: 'people' }, (a, q) => { const p = may(a, q.params.id!); tokenOf(p.id); run('UPDATE skill_links SET asked_at=?, asked_by=? WHERE applicant_id=?', now(), a.userId, p.id); q.note({ target: p.name, link: `/r/applicants/${p.id}` }) })
}
