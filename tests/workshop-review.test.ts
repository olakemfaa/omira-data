import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { createHash } from 'node:crypto'
import { inputs, installConflict, reviewed, sourceConflict, undoConflict } from '../scripts/revisions.ts'
import { putBack } from '../scripts/versions.ts'

const home = mkdtempSync(join(tmpdir(), 'omira-review-'))
Object.assign(process.env, { OMIRA_DATA: home, NODE_ENV: 'test', LOG_LEVEL: 'error' })
const { config } = await import('../server/config.ts')
const { closeDb, insert } = await import('../server/db.ts')
const { putLive, workshopTables } = await import('../server/workshop.ts')
after(() => { closeDb(); rmSync(home, { recursive: true, force: true }) })

function fixture(id: string) {
  const root = join(home, id, 'runtime'), source = join(home, id, 'source'), dir = join(home, 'workshop', id)
  mkdirSync(join(root, 'server'), { recursive: true })
  mkdirSync(join(root, 'web/dist'), { recursive: true })
  const path = 'server/report.ts', paths = [path, 'server/extra.ts']
  for (const f of [path, 'web/index.html', 'package.json', 'tsconfig.json', 'web/dist/index.html']) writeFileSync(join(root, f), 'old')
  cpSync(root, source, { recursive: true })
  cpSync(root, dir, { recursive: true })
  writeFileSync(join(root, '.source'), source)
  const base = inputs(dir)
  for (const p of paths) writeFileSync(join(dir, p), 'new')
  const tested = inputs(dir)
  writeFileSync(join(dir, 'web/dist/index.html'), 'built')
  const review = reviewed(base, tested, dir, paths)!
  assert.ok(review)
  const conflict = () => installConflict(review, root, dir, source, paths)
  return { root, dir, source, path, paths, review, base, tested, conflict }
}

test('unreviewed files and edits during checks invalidate the candidate', () => {
  const { base, tested, dir, path, paths } = fixture('during')
  assert.equal(reviewed(base, tested, dir, [path]), null)
  writeFileSync(join(dir, path), 'changed while building')
  assert.equal(reviewed(base, tested, dir, paths), null)
})

test('a proposal cannot replace a newer app, altered bundle or newly created source file', () => {
  const { root, dir, source, conflict } = fixture('pending')
  writeFileSync(join(source, 'server/other.ts'), 'independent work')
  assert.equal(conflict(), undefined)
  writeFileSync(join(source, 'server/extra.ts'), 'concurrent work')
  assert.match(conflict()!, /extra.ts/)
  writeFileSync(join(dir, 'web/dist/index.html'), 'not reviewed')
  assert.match(conflict()!, /prepared files/)
  writeFileSync(join(root, 'web/index.html'), 'newer screens')
  assert.match(conflict()!, /app changed/)
})

test('install and undo preserve concurrent source changes and restore the original screens', () => {
  const id = 'install', { root, dir, source, path, paths, review } = fixture(id)
  assert.equal(config.home, home)
  config.root = root
  workshopTables()
  const files = paths.map((p, i) => ({ path: p, isNew: i > 0, was: i ? '' : createHash('sha1').update('old').digest('hex') }))
  const f = { id, files: JSON.stringify(files), ask: 'Improve a sample report' }
  assert.throws(() => putLive(f), /older version/)
  insert('workshop_reviews', { fix_id: id, review: JSON.stringify(review) })
  writeFileSync(join(source, path), 'work in progress')
  assert.throws(() => putLive(f), /newer edits/)
  assert.equal(readFileSync(join(root, path), 'utf8'), 'old')
  assert.equal(readFileSync(join(source, path), 'utf8'), 'work in progress')
  assert.ok(existsSync(dir))
  writeFileSync(join(source, path), 'old')
  putLive(f)
  for (const folder of [source, root]) assert.equal(readFileSync(join(folder, path), 'utf8'), 'new')
  assert.equal(undoConflict(review, root, source), undefined)
  writeFileSync(join(source, path), 'a later edit')
  assert.match(undoConflict(review, root, source)!, /newer edits/)
  assert.equal(sourceConflict(source, review.written), path)
  writeFileSync(join(source, path), 'new')
  const version = join(home, 'versions', id)
  putBack(version, root)
  putBack(version, source, false)
  assert.equal(readFileSync(join(root, 'web/dist/index.html'), 'utf8'), 'old')
  for (const folder of [source, root]) {
    assert.equal(readFileSync(join(folder, path), 'utf8'), 'old')
    assert.equal(existsSync(join(folder, 'server/extra.ts')), false)
  }
})
