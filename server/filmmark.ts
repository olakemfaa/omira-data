// The Naijomi logo on every intro video, put into the picture itself by filmmark.py.
// New videos are found by themselves within a minute, whichever way they came in: with the form, added by the team, or on a profile. The example on an application form gets it too.
// The file somebody sent is never changed. film_marks says which new file is shown and downloaded in its place, so taking the logo off again is one deleted row.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, renameSync, rmSync, statfsSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { AppError, config, log } from './config.ts'
import { all, now, one, run, uuid } from './db.ts'
import { local, pathOf } from './files.ts'
import { enqueue, handle } from './jobs.ts'
import { pushSoon, r2On, storagePaused } from './r2.ts'

const sh = promisify(execFile)
/** Which videos get the logo: on applications, on Approved VA profiles, and the examples on application forms. */
const OURS = "f.deleted_at IS NULL AND f.type LIKE 'video/%' AND (f.resource IN ('applicants','approved_vas') OR (f.resource='forms' AND f.record_id IN (SELECT id FROM forms WHERE kind='application')))"
/** Does the work: reads one video, writes another. Tests put their own in its place. */
export const stamper = { ready: () => !!config.python, run: async (from: string, to: string): Promise<any> => { const { stdout } = await sh(config.python, ['-I', '-W', 'ignore', join(config.root, 'server/filmmark.py'), from, join(config.root, 'server/naijomi-watermark.png'), to], { timeout: 45 * 60_000, maxBuffer: 5e6, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }); return JSON.parse(stdout.trim().split('\n').pop()!) } }
const set = (sha: string, o: { state: string; marked?: string | null; size?: number | null; note?: string | null }) => run('INSERT INTO film_marks (sha, state, marked, size, note, at) VALUES (?,?,?,?,?,?) ON CONFLICT(sha) DO UPDATE SET state=excluded.state, marked=excluded.marked, size=excluded.size, note=excluded.note, at=excluded.at', sha, o.state, o.marked ?? null, o.size ?? null, o.note ?? null, now())

/** Every minute: puts the videos that have no logo yet in line. The example first, then the newest. */
export function markFilms() {
  if (!stamper.ready() || storagePaused()) return 0; let n = 0
  for (const f of all(`SELECT f.sha, MAX(f.resource='forms') form, MAX(f.created_at) at FROM files f LEFT JOIN film_marks m ON m.sha=f.sha WHERE ${OURS} AND m.sha IS NULL GROUP BY f.sha ORDER BY form DESC, at DESC`)) {
    // Somebody downloaded a video that has the logo and added it again.
    const again = one('SELECT size FROM film_marks WHERE marked=?', f.sha); if (again) { set(f.sha, { state: 'done', marked: f.sha, size: again.size }); continue }
    set(f.sha, { state: 'waiting' }); enqueue('film', f.sha, undefined, f.form ? 1 : 0); n++
  }
  return n
}
handle('film', async (j, say) => {
  const h = j.ref; if (!one(`SELECT 1 x FROM files f WHERE f.sha=? AND ${OURS}`, h)) { run("DELETE FROM film_marks WHERE sha=? AND state<>'done'", h); return 'That video is gone' }
  say('Adding the Naijomi logo to a video'); const from = await local(h), room = statfsSync(config.storage), need = statSync(from).size * 2 + 1e9; if (room.bavail * room.bsize < need) throw new AppError(507, 'full', 'There is not enough space on the server to add the logo to this video.')
  mkdirSync(config.tmpDir, { recursive: true }); const tmp = join(config.tmpDir, uuid() + '.mp4')
  try {
    const r = await stamper.run(from, tmp); if (r.error) throw new AppError(422, 'film', r.error)
    const hash = createHash('sha256'); for await (const c of createReadStream(tmp)) hash.update(c as Buffer); const to = hash.digest('hex'), p = pathOf(to), size = statSync(tmp).size
    if (!existsSync(p)) { mkdirSync(dirname(p), { recursive: true }); renameSync(tmp, p) } if (r2On()) pushSoon(to); set(h, { state: 'done', marked: to, size }); return 'The Naijomi logo is on the video'
  } finally { rmSync(tmp, { force: true }) }
}, (j, m) => { set(j.ref, { state: 'failed', note: m }); log('warn', 'a video has no logo', { file: j.ref, note: m }) })
/** For the page that shows a video: whether the logo is on it, on its way, or could not be added. */
export const markOf = (sha: string) => (one('SELECT state FROM film_marks WHERE sha=?', sha)?.state as string | undefined) ?? (stamper.ready() ? 'waiting' : null)
