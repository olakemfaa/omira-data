// ChatGPT's Codex, already installed and signed in on this computer, does the code work for the App workshop.
// It uses the owner's ChatGPT plan, never a paid key. It may write only inside the prepared copy of the code,
// has no internet from its commands, and Windows refuses it the records, backups, logs and keys.
import { execFile, spawn } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative } from 'node:path'
import { AppError, config, log, redact } from './config.ts'
import { setting } from './db.ts'

const KEEP = ['SystemRoot', 'windir', 'PATH', 'Path', 'TEMP', 'TMP', 'USERPROFILE', 'HOME', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'ProgramFiles', 'ComSpec', 'CODEX_HOME']
const cleanEnv = () => Object.fromEntries(KEEP.filter((k) => process.env[k]).map((k) => [k, process.env[k]!]))
const out = (exe: string, args: string[], ms = 25_000) => new Promise<{ ok: boolean; text: string }>((done) => execFile(exe, args, { timeout: ms, windowsHide: true, env: cleanEnv() }, (e, a, b) => done({ ok: !e, text: `${a}\n${b}`.trim() })))
/** A stand-in written in JavaScript is used by the tests. */
const how = (exe: string, args: string[]): [string, string[]] => (exe.endsWith('.mjs') ? [process.execPath, [exe, ...args]] : [exe, args])
let found: { exe: string; signedIn: boolean; at: number } | null = null, looking: Promise<void> | null = null
/** The app updates itself into a new folder each time, so its place is asked from Windows and not remembered for long. */
async function look() {
  let exe = process.env.CODEX_EXE ?? ''
  if (!exe && !config.test && process.platform === 'win32') { const r = await out('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "(Get-AppxPackage OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation"]), p = r.ok && r.text ? join(r.text.split(/\r?\n/)[0]!.trim(), 'app', 'resources', 'codex.exe') : ''; if (p && existsSync(p)) exe = p }
  const s = exe ? await out(...how(exe, ['login', 'status'])) : null; found = { exe, signedIn: !!s?.ok && /logged in using chatgpt/i.test(s.text), at: Date.now() }
}
export async function findCoder(fresh = false) { if (fresh || !found || Date.now() - found.at > 5 * 60_000 || (found.exe && !existsSync(found.exe))) { looking ??= look().finally(() => { looking = null }); await looking } return found! }
export const coderOn = () => setting('workshop_chatgpt', true) as boolean
export async function coderState(fresh = false) { const f = await findCoder(fresh); return { installed: !!f.exe, signedIn: f.signedIn, on: coderOn(), ready: coderOn() && !!f.exe && f.signedIn } }

const plain = (t: string) => (/usage limit|rate.?limit|quota|too many requests|429/i.test(t) ? 'Your ChatGPT plan has reached its limit for now. Try again later.' : /401|unauthori[sz]ed|not logged in|log in|sign in|refresh token/i.test(t) ? 'ChatGPT is signed out on this computer. Open the ChatGPT app, sign in, then try again.' : /network|connect|dns|timed? ?out|stream disconnected/i.test(t) ? 'ChatGPT could not be reached. Check the internet connection, then try again.' : 'ChatGPT stopped before it finished. Try again.')
const toml = (o: Record<string, string>) => `{${Object.entries(o).map(([k, v]) => `${JSON.stringify(k)}=${v}`).join(',')}}`
/** Places Codex may never read, however it is asked. */
const hidden = () => [config.storage, config.backupsDir, join(config.home, 'logs'), join(config.home, 'secret.key'), join(config.home, '.env'), join(homedir(), '.claude'), join(homedir(), '.ssh')].filter((p) => existsSync(p))
export async function runCoder(o: { dir: string; ask: string; step: (s: string) => void; signal: AbortSignal }): Promise<string> {
  const f = await findCoder(true); if (!f.exe || !f.signedIn) throw new AppError(409, 'coder', 'ChatGPT is not ready on this computer. Open the ChatGPT app and sign in.')
  const last = `${o.dir}.said.txt`, files = toml({ ':root': '"read"', ...Object.fromEntries(hidden().map((p) => [p, '"deny"'])), ':project_roots': '{"."="write"}' })
  const args = ['exec', '--ignore-user-config', '--ignore-rules', '--ephemeral', '--skip-git-repo-check', '-C', o.dir, '-c', 'windows.sandbox="elevated"', '-c', 'approval_policy="never"', '-c', 'default_permissions="workshop"', '-c', `permissions.workshop.filesystem=${files}`, '-o', last, '--json', '-']
  const [exe, list] = how(f.exe, args); let buf = '', err = '', bad = '', said = ''
  try {
    const code = await new Promise<number>((done, fail) => {
      const p = spawn(exe, list, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: { ...cleanEnv(), ...(process.env.CODEX_EXE ? { CODEX_TEST: '1' } : {}) } })
      const stop = () => { if (p.pid && process.platform === 'win32') execFile('taskkill', ['/pid', String(p.pid), '/t', '/f'], { windowsHide: true }, () => undefined); else p.kill() }
      if (o.signal.aborted) stop(); o.signal.addEventListener('abort', stop, { once: true })
      const line = (l: string) => { let e: any; try { e = JSON.parse(l) } catch { return } const i = e.item
        if (e.type === 'error' || e.type === 'turn.failed') bad = String(e.message ?? e.error?.message ?? 'failed')
        else if (i?.type === 'file_change') for (const c of i.changes ?? []) { const r = relative(o.dir, String(c.path)).replace(/\\/g, '/'); if (!r.startsWith('..')) o.step(`Changing ${r}`) }
        else if (i?.type === 'command_execution' && e.type === 'item.started') o.step(/tsc/.test(i.command) ? 'Checking the code' : 'Reading the code')
        else if (i?.type === 'agent_message' && i.text) { said = String(i.text); if (i.phase !== 'final_answer') o.step(said.replace(/[`*]/g, '').replace(/\s+/g, ' ').slice(0, 180)) } }
      p.stdout.setEncoding('utf8').on('data', (d: string) => { buf += d; const L = buf.split('\n'); buf = L.pop()!; L.forEach(line) }); p.stderr.setEncoding('utf8').on('data', (d: string) => { err = (err + d).slice(-6000) })
      p.on('error', fail); p.on('close', (c) => { if (buf) line(buf); o.signal.removeEventListener('abort', stop); done(c ?? 1) }); p.stdin.on('error', () => undefined); p.stdin.end(o.ask)
    })
    if (o.signal.aborted) throw new AppError(409, 'stopped', o.signal.reason?.name === 'TimeoutError' ? 'This took longer than 30 minutes, so it was stopped. Try asking for a smaller part of it.' : 'You stopped this one.')
    if (code !== 0) { log('warn', 'coder', { code, error: redact(bad || err).slice(0, 600) }); throw new AppError(409, 'coder', plain(bad || err)) }
    return existsSync(last) ? readFileSync(last, 'utf8').trim() || said : said
  } finally { rmSync(last, { force: true }) }
}