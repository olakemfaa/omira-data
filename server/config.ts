// Settings. Everything has a safe default, so the app runs on one computer with no setup.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const env = process.env, root = join(import.meta.dirname, '..')
if ((env.NODE_TEST_CONTEXT || /[\\/]tests[\\/]/.test(process.argv[1] ?? '')) && !env.OMIRA_DATA) throw new Error('A test tried to open the real OMIRA DATA. Set OMIRA_DATA to a temporary folder first.')
const home = env.OMIRA_DATA || join(homedir(), 'OMIRA DATA Files')
if (existsSync(join(home, '.env'))) for (const l of readFileSync(join(home, '.env'), 'utf8').split(/\r?\n/)) { const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(l); if (m && env[m[1]!] === undefined) env[m[1]!] = m[2]!.replace(/^"|"$/g, '') }
const storage = join(home, 'storage'), num = (k: string, d: number) => (env[k] && Number.isFinite(Number(env[k])) ? Number(env[k]) : d), scribe = join(homedir(), 'icL Scribe Data'), models = join(home, 'models')
for (const d of [home, storage, join(storage, 'files'), join(storage, 'tmp'), join(home, 'backups')]) mkdirSync(d, { recursive: true })
const publicUrl = (env.PUBLIC_URL ?? '').replace(/\/$/, ''), first = (...f: string[]) => f.find((x) => { try { return x && existsSync(x) } catch { return false } }) ?? ''
export const config = {
  root, home, storage, filesDir: join(storage, 'files'), tmpDir: join(storage, 'tmp'), backupsDir: join(home, 'backups'), dbFile: join(storage, 'omira.db'),
  host: env.HOST || '127.0.0.1', port: num('PORT', 4780), publicUrl, hosted: !!publicUrl, secure: publicUrl.startsWith('https://'), trustProxy: env.TRUST_PROXY === '1', setupCode: env.SETUP_CODE || '',
  uploadMb: num('MAX_UPLOAD_MB', 200), sessionDays: num('SESSION_DAYS', 14), backupKeep: num('BACKUP_KEEP', 3), backupHours: num('BACKUP_EVERY_HOURS', 24), backupAtHour: Math.max(0, Math.min(23, num('BACKUP_AT_HOUR', 1))), timezone: env.REPORT_TIMEZONE || 'America/New_York', logLevel: env.LOG_LEVEL || 'info', test: env.NODE_ENV === 'test',
  whisper: env.WHISPER_SERVER || first(join(scribe, 'tools/whisper-cpu/Release/whisper-server.exe')), whisperModel: env.WHISPER_MODEL || first(join(scribe, 'models/ggml-large-v3-turbo-q5_0.bin'), join(scribe, 'models/ggml-small-q8_0.bin')),
  llama: env.LLAMA_SERVER || first(join(scribe, 'tools/llama/llama-server.exe')), llamaModel: env.LLAMA_MODEL || first(join(models, 'Qwen3.5-4B-Q4_0.gguf'), join(scribe, 'models/Qwen3-4B-Q4_K_M.gguf')), bigModel: first(join(models, 'Qwen3.5-9B-Q4_K_M.gguf')), embedModel: env.EMBED_MODEL || first(join(models, 'nomic-embed-text-v1.5.Q8_0.gguf')), python: env.AUDIO_PYTHON || first(join(scribe, 'venv/Scripts/python.exe')), scribeModels: join(scribe, 'models'), scribeApp: env.SCRIBE_APP || first(join(homedir(), 'OneDrive/Desktop/icL AI/icL Scribe/app/engine.py')),
  zoomApi: env.ZOOM_API || 'https://api.zoom.us/v2', zoomAuth: env.ZOOM_AUTH || 'https://zoom.us/oauth/token',
  telegramApi: env.TELEGRAM_API || 'https://api.telegram.org', opsKey: env.OPS_KEY || '',
  telegramUpdateHours: num('TELEGRAM_UPDATE_HOURS', 2), telegramQuietFrom: Math.max(0, Math.min(23, num('TELEGRAM_QUIET_FROM', 7))), telegramQuietTo: Math.max(1, Math.min(24, num('TELEGRAM_QUIET_TO', 23))), telegramReportHour: Math.max(0, Math.min(23, num('TELEGRAM_REPORT_HOUR', 18))),
}
const keyFile = join(home, 'secret.key')
if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' })
const KEY = Buffer.from(readFileSync(keyFile, 'utf8').trim(), 'hex')
export const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y) }
export const sign = (s: string) => createHmac('sha256', KEY).update(s).digest('base64url')
export function seal(plain: string) { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', KEY, iv), b = Buffer.concat([c.update(plain, 'utf8'), c.final()]); return 'v1.' + [iv, c.getAuthTag(), b].map((x) => x.toString('base64url')).join('.') }
export function unseal(s: string) { const [v, iv, tag, b] = s.split('.'); if (v !== 'v1') throw new Error('Unknown secret format'); const d = createDecipheriv('aes-256-gcm', KEY, Buffer.from(iv!, 'base64url')); d.setAuthTag(Buffer.from(tag!, 'base64url')); return Buffer.concat([d.update(Buffer.from(b!, 'base64url')), d.final()]).toString('utf8') }
const SECRET = /(sk-[\w-]{8,}|Bearer\s+\S+|access_token=[^&\s"]+|(?:api[_-]?key|password|token|secret|authorization)["']?\s*[:=]\s*["']?[^\s"',}]+)/gi
export const redact = (s: string) => s.replace(SECRET, '[hidden]')
export function log(level: 'debug' | 'info' | 'warn' | 'error', msg: string, data: Record<string, unknown> = {}) { const o = ['debug', 'info', 'warn', 'error']; if (o.indexOf(level) < o.indexOf(config.logLevel)) return; process.stdout.write(redact(JSON.stringify({ t: new Date().toISOString(), level, msg, ...data })) + '\n') }
export class AppError extends Error { status: number; code: string; details: unknown; constructor(status: number, code: string, message: string, details?: unknown) { super(message); this.status = status; this.code = code; this.details = details } }
export const notFound = (what = 'That item') => new AppError(404, 'not_found', `${what} was not found.`)
export const denied = (m = 'Your account does not have access to that. Ask an admin.') => new AppError(403, 'not_allowed', m)