// Puts an earlier version of the app's files back. Used by Undo, and on its own when a new version does not start.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
export type Manifest = { id: string; title: string; at: string; files: { path: string; existed: boolean }[]; dist: boolean }
export function putBack(dir: string, root: string, dist = true) {
  const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Manifest
  for (const f of m.files) { const to = join(root, f.path); if (f.existed) { mkdirSync(dirname(to), { recursive: true }); cpSync(join(dir, 'files', f.path), to) } else rmSync(to, { force: true }) }
  if (dist && m.dist && existsSync(join(dir, 'dist'))) { rmSync(join(root, 'web/dist'), { recursive: true, force: true }); cpSync(join(dir, 'dist'), join(root, 'web/dist'), { recursive: true }) }
  return m
}
