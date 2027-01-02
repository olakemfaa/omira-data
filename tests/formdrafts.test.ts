// Unfinished answers: saved for 12 hours, files in pieces, sent once, and gone afterwards. Made-up people only.
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.OMIRA_DATA = mkdtempSync(join(tmpdir(), 'omira-drafts-')); process.env.NODE_ENV = 'test'; process.env.LOG_LEVEL = 'error'; process.env.PUBLIC_URL = ''
const { build } = await import('../server/main.ts'), { settle } = await import('./ready.ts'), db = await import('../server/db.ts'), { config } = await import('../server/config.ts'), { clearDrafts } = await import('../server/formdrafts.ts'), { pages, steps } = await import('../shared/forms.ts')
const app = await build(), url = await app.listen({ host: '127.0.0.1', port: 0 }), t = db.now(), MB = 1048576
after(async () => { settle(); await app.close(); db.closeDb() })
const ITEMS: any[] = [{ id: 'name', type: 'text', label: 'Full Name', required: true, maps: 'name' }, { id: 'cv', type: 'file', label: 'Attach your CV', required: true, mb: 5, kinds: ['document'] }, { id: 'end', type: 'section', label: 'One last step', after: true }, { id: 'vid', type: 'file', label: 'Attach your intro video', required: true, kinds: ['video'], mb: 20, secs: 75 }]
db.insert('forms', { id: 'va', slug: 'va', title: 'Made-up job', intro: '', kind: 'application', status: 'Open', items: JSON.stringify(ITEMS), settings: '{}', created_at: t, updated_at: t }); db.insert('forms', { id: 'b', slug: 'other', title: 'Other', intro: '', kind: 'form', status: 'Open', items: JSON.stringify([ITEMS[0]]), settings: '{}', created_at: t, updated_at: t })
const call = async (method: string, path: string, body?: any) => { const f = body instanceof FormData, r = await fetch(`${url}/api/f/${path}`, { method, headers: body && !f ? { 'content-type': 'application/json' } : {}, body: body ? (f ? body : JSON.stringify(body)) : undefined }), j: any = await r.json().catch(() => null); return { s: r.status, ...j, code: j?.error?.code, said: j?.error?.message } }
const piece = (key: string, id: string, at: number, data: Buffer) => { const f = new FormData(); f.append('file', new Blob([new Uint8Array(data)]), 'part.bin'); return call('POST', `va/draft/${key}/file/${id}?at=${at}`, f) }
const upload = async (key: string, q: string, name: string, data: Buffer, secs?: number) => { const u = await call('POST', `va/draft/${key}/file`, { q, name, size: data.length, secs }); assert.equal(u.s, 200, u.said); let at = u.got, r: any; while (at < data.length || !r) { r = await piece(key, u.id, at, data.subarray(at, at + u.part)); assert.equal(r.s, 200, r.said); at = r.got; if (r.done) break } return u.id as string }
const send = (o: any) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.append(k, String(v)); return call('POST', 'va', f) }
const video = Buffer.alloc(2.5 * MB, 7), cv = Buffer.from('%PDF-1.4 made up'), start = async () => (await call('POST', 'va/draft', { answers: { name: 'Adaeze Example', cv: 'x', nonsense: 1 } })).key as string, folders = () => { const d = join(config.storage, 'drafts'); return existsSync(d) ? readdirSync(d).length : 0 }

test('answers are saved for 12 hours and come back with the key, and only with it', async () => {
  const a = await call('POST', 'va/draft', { answers: { name: 'Adaeze', cv: 'x', nonsense: 1 } }); assert.equal(a.s, 200); assert.ok(Math.abs(Date.parse(a.until) - Date.now() - 12 * 36e5) < 5000)
  const b = await call('POST', 'va/draft', { key: a.key, answers: { name: 'Adaeze Example' } }); assert.equal(b.key, a.key); assert.equal(b.rev, 2); const g = await call('GET', `va/draft/${a.key}`); assert.deepEqual(g.answers, { name: 'Adaeze Example' }); assert.deepEqual(g.files, [])
  assert.equal((await call('GET', 'va/draft/wrong-key')).code, 'draft_gone'); assert.equal((await call('GET', `other/draft/${a.key}`)).code, 'draft_gone', 'a key belongs to one form'); assert.ok(!JSON.stringify(db.one('SELECT * FROM form_drafts WHERE rev=2')).includes(a.key), 'the key itself is not stored')
  assert.equal((await call('DELETE', `va/draft/${a.key}`)).s, 200); assert.equal((await call('GET', `va/draft/${a.key}`)).s, 410)
})
test('a file arrives in pieces, carries on after a break, and wrong pieces change nothing', async () => {
  const key = await start(), u = await call('POST', `va/draft/${key}/file`, { q: 'vid', name: 'me.mp4', size: video.length, secs: 60 }); assert.equal(u.got, 0); assert.equal((await piece(key, u.id, 0, video.subarray(0, MB))).got, MB)
  assert.equal((await piece(key, u.id, 0, video.subarray(0, MB))).got, MB, 'sent twice'); assert.equal((await piece(key, u.id, 2 * MB, video.subarray(2 * MB))).got, MB, 'a gap is refused'); assert.equal((await piece(key, u.id, MB, video.subarray(MB, MB + 99))).got, MB, 'half a piece is refused')
  const again = await call('POST', `va/draft/${key}/file`, { q: 'vid', name: 'me.mp4', size: video.length }); assert.equal(again.id, u.id); assert.equal(again.got, MB); assert.deepEqual((await call('GET', `va/draft/${key}`)).files, [], 'unfinished files are not shown as there')
  await piece(key, u.id, MB, video.subarray(MB, 2 * MB)); assert.equal((await piece(key, u.id, 2 * MB, video.subarray(2 * MB))).done, true); const f = (await call('GET', `va/draft/${key}`)).files; assert.equal(f.length, 1); assert.equal(f[0].type, 'video/mp4')
  const part = await fetch(`${url}/api/f/va/draft/${key}/file/${u.id}`, { headers: { range: 'bytes=0-9' } }); assert.equal(part.status, 206); assert.equal((await part.arrayBuffer()).byteLength, 10)
  await upload(key, 'vid', 'better.mp4', Buffer.alloc(MB + 5, 3)); const g = (await call('GET', `va/draft/${key}`)).files; assert.deepEqual(g.map((x: any) => x.name), ['better.mp4'], 'a new file takes the place of the old one')
})
test('files that do not fit the question are refused', async () => {
  const key = await start(), ask = (b: any) => call('POST', `va/draft/${key}/file`, { q: 'vid', name: 'me.mp4', size: 100, ...b }); assert.equal((await ask({ secs: 91 })).code, 'too_long'); assert.equal((await ask({ name: 'me.pdf' })).code, 'file_type'); assert.equal((await ask({ name: 'me.exe' })).code, 'file_type'); assert.equal((await ask({ size: 21 * MB })).code, 'too_big'); assert.equal((await ask({ q: 'name' })).s, 404)
})
test('the application cannot be sent without the video, then goes in once with everything', async () => {
  const key = await start(); await upload(key, 'cv', 'cv.pdf', cv); const no = await send({ answers: JSON.stringify({ name: 'Adaeze Example' }), draft: key }); assert.equal(no.s, 422); assert.match(no.said, /intro video/); assert.equal(db.count('SELECT COUNT(*) n FROM applicants'), 0)
  await upload(key, 'vid', 'me.mp4', video, 60); const before = folders(), yes = await send({ answers: JSON.stringify({ name: 'Adaeze Example' }), draft: key }); assert.equal(yes.s, 200, yes.said); const two = await send({ answers: JSON.stringify({ name: 'Adaeze Example' }), draft: key }); assert.equal(two.thanks, yes.thanks); assert.equal(db.count('SELECT COUNT(*) n FROM applicants'), 1, 'pressing Send twice gives one application')
  const p = db.one('SELECT * FROM applicants')!, F = db.all('SELECT * FROM files WHERE record_id=? ORDER BY size', p.id); assert.deepEqual(F.map((x) => [x.name, x.type, x.size]), [['cv.pdf', 'application/pdf', cv.length], ['me.mp4', 'video/mp4', video.length]]); for (const f of F) assert.ok(existsSync(join(config.filesDir, f.sha.slice(0, 2), f.sha)))
  assert.equal(folders(), before - 1, 'nothing is left in the waiting folder'); const d = db.one('SELECT * FROM form_drafts WHERE sent IS NOT NULL')!; assert.equal(d.answers, '{}'); assert.equal(d.files, '[]'); assert.equal((await call('GET', `va/draft/${key}`)).code, 'draft_sent')
})
test('the video comes along when the applicant is added to Approved VAs', async () => {
  const { after: then } = await import('../server/crud.ts'), { createUser, asActor } = await import('../server/auth.ts'), id = createUser({ name: 'Olive Owner', role: 'owner', hash: 'unused', email: 'olive@example.test' } as any), p = db.one('SELECT id FROM applicants')!; db.insert('approved_vas', { id: 'v1', name: 'Adaeze Example', applicant_id: p.id, status: 'Ready to assign', created_at: t, updated_at: t }); then.approved_vas!(asActor(db.one('SELECT * FROM users WHERE id=?', id)), db.one("SELECT * FROM approved_vas WHERE id='v1'"), null as any)
  const v = db.one("SELECT * FROM approved_vas WHERE id='v1'")!; assert.equal(v.has_video, 1); assert.equal(db.one('SELECT type FROM files WHERE id=?', v.video_id)!.type, 'video/mp4')
})
test('after 12 hours everything is deleted', async () => {
  const key = await start(); await upload(key, 'cv', 'cv.pdf', cv); const n = folders(); db.run("UPDATE form_drafts SET expires_at=? WHERE secret=(SELECT secret FROM form_drafts ORDER BY rowid DESC LIMIT 1)", new Date(Date.now() - 1000).toISOString())
  for (const r of [await call('GET', `va/draft/${key}`), await call('POST', 'va/draft', { key, answers: { name: 'x' } }), await send({ answers: '{"name":"Adaeze Example"}', draft: key })]) { assert.equal(r.s, 410); assert.match(r.said, /12 hours.*start again/) }
  clearDrafts(); assert.equal(folders(), n - 1); assert.equal(db.count('SELECT COUNT(*) n FROM form_drafts WHERE expires_at<=?', db.now()), 0)
})
test('a video on the form plays for anybody, and only the one that is on it', async () => {
  const { store } = await import('../server/files.ts'), on = store({ name: 'example.mp4', data: Buffer.alloc(5000, 1) } as any, { resource: 'forms', recordId: 'b' } as any), loose = store({ name: 'old.mp4', data: Buffer.alloc(5000, 2) } as any, { resource: 'forms', recordId: 'b' } as any); db.run('UPDATE forms SET items=? WHERE id=?', JSON.stringify([ITEMS[0], { id: 'x', type: 'video', label: 'Example', film: on.id }]), 'b')
  const get = (p: string, h = {}) => fetch(`${url}/api/f/${p}`, { headers: h }), r = await get(`other/film/${on.id}`, { range: 'bytes=0-99' }); assert.equal(r.status, 206); assert.equal(r.headers.get('content-type'), 'video/mp4'); assert.equal((await r.arrayBuffer()).byteLength, 100)
  assert.equal((await get(`other/film/${loose.id}`)).status, 404); assert.equal((await get(`va/film/${on.id}`)).status, 404); const cv = db.one("SELECT id FROM files WHERE resource='applicants' LIMIT 1")!; assert.equal((await get(`va/film/${cv.id}`)).status, 404, 'never an applicant\'s file')
})
test('a closed form saves nothing', async () => { db.run("UPDATE forms SET status='Closed' WHERE id='va'"); assert.equal((await call('POST', 'va/draft', { answers: { name: 'x' } })).s, 403) })
test('the last step comes after every other question', () => { const P = pages(ITEMS), L = steps(P, {}); assert.deepEqual(L.map((s) => s.key), ['name', 'cv', 'vid']); assert.deepEqual(L.map((s) => !!P[s.page]!.section?.after), [false, false, true]) })
test('a video question with a shortest length refuses one that is too short', async () => {
  const { fileFits } = await import('../server/formdrafts.ts'), { aboutBank, TEMPLATES } = await import('../shared/forms.ts'), P = TEMPLATES.find((t) => t.key === 'prayer')!, v = P.items.find((i) => i.id === 'pr_video')!
  assert.throws(() => fileFits(v, 'a.mp4', 1000, 12), /at least 30 seconds/); assert.throws(() => fileFits(v, 'a.mp4', 1000, 75), /up to 60 seconds/); fileFits(v, 'a.mp4', 1000, 45); fileFits(v, 'a.mp4', 1000)
  assert.equal(P.kind, 'form'); assert.deepEqual(P.items.filter(aboutBank).map((i) => i.id), ['pr_bank', 'pr_acc_name', 'pr_acc_no'])
})
