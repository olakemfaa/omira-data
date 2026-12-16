// Keeps OMIRA DATA running. Restarts it after a change or a crash, and puts the last working version back when a new one does not start.
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, openSync, closeSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { putBack } from './versions.ts'

const root = join(import.meta.dirname, '..'), home = process.env.OMIRA_DATA || join(homedir(), 'OMIRA DATA Files'), port = process.env.PORT || '4780', pending = join(home, 'storage', 'update.json'), logs = join(home, 'logs')
const say = (s: string) => { try { writeFileSync(join(logs, 'keeper.log'), `${new Date().toISOString()} ${s}\n`, { flag: 'a' }) } catch { /* not worth stopping for */ } }
mkdirSync(logs, { recursive: true }); writeFileSync(join(home, 'keeper.pid'), String(process.pid))
let child: ChildProcess | null = null, stopping = false, quick = 0
const stop = () => { stopping = true; child?.kill(); setTimeout(() => process.exit(0), 4000).unref() }
for (const s of ['SIGINT', 'SIGTERM', 'SIGBREAK'] as const) process.on(s, stop)
const well = async () => { try { return (await fetch(`http://127.0.0.1:${port}/api/session`, { signal: AbortSignal.timeout(3000) })).ok } catch { return false } }
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

while (!stopping) {
  const file = join(logs, 'app.log'); if (existsSync(file) && statSync(file).size > 10e6) { rmSync(file + '.old', { force: true }); renameSync(file, file + '.old') }
  const out = openSync(file, 'a'), t0 = Date.now()
  child = spawn(process.execPath, [join(root, 'server/main.ts')], { cwd: root, env: { ...process.env, OMIRA_KEPT: '1' }, stdio: ['ignore', out, out], windowsHide: true }); closeSync(out)
  const done = new Promise<number>((r) => child!.on('exit', (c) => r(c ?? 0)))
  if (existsSync(pending)) {
    let ok = false; const end = Date.now() + 90_000; while (Date.now() < end && child.exitCode === null) { if (await well()) { ok = true; break } await pause(700) }
    const u = JSON.parse(readFileSync(pending, 'utf8')); rmSync(pending, { force: true })
    if (!ok) { say(`The new version did not start. Putting ${u.id} back.`); child.kill(); await done; putBack(join(home, 'versions', u.id), root); writeFileSync(join(home, 'storage', 'update-failed.json'), JSON.stringify(u)); continue }
    say(`New version ${u.id} is running.`)
  }
  const code = await done; if (stopping) break
  if (code === 75) { say('Restarting after a change.'); continue }
  if (code === 0) break
  quick = Date.now() - t0 < 60_000 ? quick + 1 : 0; say(`The app stopped (${code}). Starting it again.`)
  if (quick >= 5) { say('It keeps stopping, so it was left off. See app.log.'); break }
  await pause(2000 * (quick + 1))
}
rmSync(join(home, 'keeper.pid'), { force: true }); process.exit(0)
