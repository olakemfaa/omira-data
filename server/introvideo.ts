// The intro video on an application. People who applied before the form asked for one send it to the team, and the team adds it here.
// The kept file is what counts. The answer on the form is written too, so Forms, its statistics and its download agree.
import { need, level, type Actor } from './auth.ts'
import { carryFrom, uncarryVideo } from './fromapplication.ts'
import { AppError, notFound } from './config.ts'
import { getRow, keepHistory } from './crud.ts'
import { json, now, one, tx, update } from './db.ts'
import { dropFile, kept, shownFilm, storeFrom } from './files.ts'
import { markOf } from './filmmark.ts'
import type { Route } from './http.ts'
import { partFile, pieceRoutes, unfinished } from './pieces.ts'
import { asksVideo, type Answers, type Item } from '../shared/forms.ts'
import { byKey } from '../shared/schema.ts'

const KINDS = /\.(mp4|mov|webm|mkv|3gp)$/i, may = (a: Actor, id: string) => { need(a, 'candidates', 3); const p = getRow(a, byKey.applicants!, id, true); if (p.deleted_at) throw notFound('That applicant'); return p }
/** Their newest video. created_by is empty when they sent it with the form themselves. */
const videoOf = (id: string) => { const f = one("SELECT f.*, u.name who FROM files f LEFT JOIN users u ON u.id=f.created_by WHERE f.resource='applicants' AND f.record_id=? AND f.type LIKE 'video/%' AND f.deleted_at IS NULL ORDER BY f.created_at DESC, f.rowid DESC LIMIT 1", id); return f && kept(f.sha) ? f : null }
const brief = (f: any) => ({ id: f.id, name: f.name, type: f.type, size: f.size })

/** Puts the video in its place on the application that is being read, or an empty place where it can be added. */
export function withVideo(a: Actor, row: any, items: Item[], answers: Answers, form: Item[]) {
  const f = videoOf(row.id), edit = level(a, 'candidates') >= 3 && !row.deleted_at, i = items.find(asksVideo) ?? form.find(asksVideo) ?? ({ id: 'intro_video', type: 'file', label: 'Intro video', kinds: ['video'] } as Item)
  const inside = items.includes(i); if (!f && !edit && !inside) return { items, answers }
  const { [i.id]: _old, ...rest } = answers
  return { items, answers: f ? { ...rest, [i.id]: [brief(shownFilm(f))] } : rest, film: { item: i.id, /** The Naijomi logo: done, waiting or failed. */ logo: f ? markOf(f.sha) : null, /* A place for it when their form never asked. */ ...(inside ? {} : { extra: i }), asked: form.some(asksVideo), edit, team: !!f?.created_by, who: f?.who ?? null, at: f?.created_at ?? null, resume: edit && !f ? unfinished(row.id, a.userId) : null } }
}
/** The same video on the answers they sent, when their form has a place for it. */
function answer(p: any, f: any | null) {
  const r = one('SELECT * FROM form_responses WHERE applicant_id=? AND deleted_at IS NULL ORDER BY at DESC LIMIT 1', p.id), form = r && json<Item[]>(one('SELECT items FROM forms WHERE id=?', r.form_id)?.items, []), i = form ? form.find(asksVideo) : null; if (!r || !i) return
  const { [i.id]: _old, ...rest } = json<Answers>(r.answers, {}), list = json<any[]>(p.answers, []).filter((x: any) => x.id !== i.id), section = form!.slice(0, form!.indexOf(i)).filter((x: Item) => x.type === 'section').at(-1)?.label ?? ''
  update('form_responses', r.id, { answers: JSON.stringify(f ? { ...rest, [i.id]: [brief(f)] } : rest) }); update('applicants', p.id, { answers: JSON.stringify(f ? [...list, { id: i.id, label: i.label, type: i.type, section, value: [f.name] }] : list) })
}
const drop = (f: any) => { update('files', f.id, { deleted_at: now() }); dropFile(f.sha) }

export function introVideoRoutes(route: Route) {
  const P = '/api/applicants/:id/video', free = (a: Actor, id: string) => { const p = may(a, id), had = videoOf(p.id); if (had && !had.created_by) throw new AppError(409, 'sent', `${p.name} already sent an intro video with their application.`); return p }
  pieceRoutes(route, {
    base: P, kinds: KINDS, largest: 2 * 1024 ** 3, word: 'video', may: free, wrongKind: (n) => `"${n}" is not a video this app can keep. Use an MP4 or MOV file.`, tooBig: 'That video is larger than 2 GB. Send a shorter or smaller one.',
    finish: async (a, u) => {
      free(a, u.record); const x = await storeFrom(partFile(u.id), u.name, { resource: 'applicants', recordId: u.record, by: a.userId, ...(/\.webm$/i.test(u.name) ? { type: 'video/webm' } : {}) })
      return tx(() => { const p = free(a, u.record), had = one("SELECT * FROM files WHERE resource='applicants' AND record_id=? AND type LIKE 'video/%' AND deleted_at IS NULL AND id<>? ORDER BY created_at DESC LIMIT 1", p.id, x.id); if (had) drop(had); answer(p, x); keepHistory(a, 'applicants', p.id, `${had ? 'replaced' : 'added'} the intro video`, {}); return { file: x.id, name: p.name, approved: carryFrom(p.id, a).includes('video') } })
    },
  })
  // Only a video the team added can be taken off. What the person sent themselves stays.
  route('DELETE', P, { about: 'Removed the intro video from an application', kind: 'people' }, (a, q) => { const p = free(a, q.params.id!), f = videoOf(p.id); if (!f) throw notFound('That video'); tx(() => { uncarryVideo(p.id, a); drop(f); answer(p, null); keepHistory(a, 'applicants', p.id, 'removed the intro video', {}) }); q.note({ target: p.name, link: `/r/applicants/${p.id}` }) })
}
