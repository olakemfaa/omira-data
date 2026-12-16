// A workshop build includes the whole UI, even when the request changes just one file.
// Keep fingerprints outside the work copy so a review always describes exactly what was tested.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

type Files = Map<string, string>
export type Review = { base: string; tested: string; screens: string; written: Record<string, string> }
export const PARTS = ['server', 'shared', 'web', 'scripts', 'tests']
const hash = (input: Buffer | string) => createHash('sha256').update(input).digest('hex')
const fingerprint = (files: Files) => hash(JSON.stringify([...files].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)))
function collect(root: string, folder: string, files: Files) {
  if (!existsSync(join(root, folder))) return
  for (const e of readdirSync(join(root, folder), { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist') continue
    const path = folder + '/' + e.name
    if (e.isDirectory()) collect(root, path, files)
    else if (e.isFile()) files.set(path, hash(readFileSync(join(root, path))))
    else throw new Error('Unexpected file in workshop copy: ' + path)
  }
}
export function inputs(root: string): Files {
  const files: Files = new Map()
  for (const folder of PARTS) collect(root, folder, files)
  for (const name of ['package.json', 'tsconfig.json']) files.set(name, hash(readFileSync(join(root, name))))
  return files
}
const screens = (root: string) => {
  const files: Files = new Map()
  collect(root, 'web/dist', files)
  return fingerprint(files)
}
export const revision = (root: string) => fingerprint(inputs(root))

/** A new or missing file outside the reviewed list also invalidates the checks. */
export function reviewed(base: Files, tested: Files, dir: string, paths: string[]): Review | null {
  const expected = new Map(base)
  const written: Record<string, string> = {}
  for (const path of paths) {
    const after = tested.get(path)
    if (!after || base.get(path) === after) return null
    expected.set(path, after)
    written[path] = after
  }
  const id = fingerprint(tested)
  if (!paths.length || fingerprint(expected) !== id || revision(dir) !== id) return null
  if (tested.has('web/index.html') && !existsSync(join(dir, 'web/dist/index.html'))) return null
  return { base: fingerprint(base), tested: id, screens: screens(dir), written }
}

/** The source folder can contain other work in progress. Only compare files we would replace there. */
export function sourceConflict(source: string, written: Record<string, string>, before?: Files) {
  if (!source) return
  return Object.keys(written).find(path => {
    const file = join(source, path)
    return (existsSync(file) ? hash(readFileSync(file)) : undefined) !== (before ? before.get(path) : written[path])
  })
}

export function installConflict(review: Review, root: string, dir: string, source: string, paths: string[]) {
  const current = inputs(root)
  if (fingerprint(current) !== review.base) return 'The app changed since this proposal was prepared.'
  if (paths.length !== Object.keys(review.written).length || paths.some(p => !Object.hasOwn(review.written, p)) || new Set(paths).size !== paths.length ||
    revision(dir) !== review.tested || screens(dir) !== review.screens) return 'The prepared files changed after the checks ran.'
  const file = sourceConflict(source, review.written, current)
  if (file) return 'There are newer edits to ' + file + ' in the source folder.'
}

export function undoConflict(review: Review, root: string, source: string) {
  if (revision(root) !== review.tested || screens(root) !== review.screens) return 'The app has changed since this version went live.'
  const file = sourceConflict(source, review.written)
  if (file) return 'There are newer edits to ' + file + ' in the source folder.'
}
