// The free engines that run on this computer: one writes and reasons (Qwen 3.5), one understands meaning (Nomic), one turns speech into words (Whisper).
// They start when needed, answer only on this computer, and stop after a quiet spell to give the memory back.
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { request } from 'node:http'
import { createServer } from 'node:net'
import { cpus, freemem } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import Anthropic from '@anthropic-ai/sdk'
import { AppError, config, log, unseal } from './config.ts'
import { all, insert, now, one, saveSetting, setting, uuid } from './db.ts'
import { month, today } from './time.ts'

const sh = promisify(execFile), threads = String(Math.max(2, Math.min(8, cpus().length - 2)))
const freePort = () => new Promise<number>((ok, no) => { const s = createServer(); s.unref(); s.on('error', no); s.listen(0, '127.0.0.1', () => { const p = (s.address() as any).port; s.close(() => ok(p)) }) })
/** A helper program that is started on first use and stopped when nobody needs it. */
class Engine {
  proc: ChildProcess | null = null; port = 0; starting: Promise<void> | null = null; idle: NodeJS.Timeout | null = null; waiting: { go: () => void; urgent: boolean }[] = []; busy = 0
  name: string; exe: string; args: (port: number) => string[]; check: string; minutes: number
  constructor(name: string, exe: string, args: (port: number) => string[], check: string, minutes: number) { this.name = name; this.exe = exe; this.args = args; this.check = check; this.minutes = minutes }
  async up() {
    if (this.proc && this.proc.exitCode === null && !this.starting) return; if (this.starting) return this.starting; if (!this.exe) throw new AppError(503, 'engine_off', `The ${this.name} is not set up on this computer.`)
    const open = async () => { this.port = await freePort(); const p = spawn(this.exe, this.args(this.port), { cwd: dirname(this.exe), stdio: 'ignore', windowsHide: true }); this.proc = p; p.on('error', () => { if (this.proc === p) this.proc = null }); p.on('exit', () => { if (this.proc === p) this.proc = null })
      const end = Date.now() + 300_000; while (Date.now() < end) { if (p.exitCode !== null) throw new AppError(503, 'engine_failed', `The ${this.name} could not start. The computer may be low on memory.`); try { const r = await fetch(`http://127.0.0.1:${this.port}${this.check}`, { signal: AbortSignal.timeout(1500) }); if (r.ok) return } catch { /* still loading */ } await new Promise((r) => setTimeout(r, 400)) } p.kill(); throw new AppError(503, 'engine_failed', `The ${this.name} took too long to start.`) }
    // When the first try fails, the engines nobody is using step aside and it is tried once more.
    this.starting = open().catch(async (e) => { if ((e as AppError).code === 'engine_off') throw e; for (const x of [writer, expert, hearing]) if (x !== this && !x.busy) x.stop(); await new Promise((ok) => setTimeout(ok, 1500)); await open() })
    try { await this.starting } finally { this.starting = null }
  }
  /** One piece of work at a time. A person waiting for an answer goes ahead of background work. */
  async run<T>(f: (url: string) => Promise<T>, urgent = false): Promise<T> { if (this.busy) await new Promise<void>((go) => { const at = urgent ? this.waiting.findIndex((w) => !w.urgent) : -1; this.waiting.splice(at < 0 ? this.waiting.length : at, 0, { go, urgent }) }); this.busy = 1; if (this.idle) clearTimeout(this.idle); try { await this.up(); return await f(`http://127.0.0.1:${this.port}`) } finally { const next = this.waiting.shift(); if (next) next.go(); else { this.busy = 0; this.idle = setTimeout(() => { if (!this.busy) this.stop() }, this.minutes * 60_000); this.idle.unref() } } }
  stop() { if (this.idle) clearTimeout(this.idle); this.idle = null; this.proc?.kill(); this.proc = null }
}
/** Asks an engine on this computer. The usual fetch gives up after five minutes of silence, which is too soon when the computer is busy. */
type Got = { ok: boolean; status: number; body: AsyncIterable<Uint8Array>; json: () => Promise<any>; text: () => Promise<string> }
const post = (url: string, body: any, signal?: AbortSignal, type = 'application/json') => new Promise<Got>((yes, no) => { const data = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body)), q = request(url, { method: 'POST', headers: { 'content-type': type, 'content-length': data.length }, signal }, (r) => { const text = async () => { const l: Buffer[] = []; for await (const c of r) l.push(c as Buffer); return Buffer.concat(l).toString('utf8') }; const s = r.statusCode ?? 500; yes({ ok: s >= 200 && s < 300, status: s, body: r as any, text, json: async () => JSON.parse(await text()) }) }); q.on('error', no); q.end(data) })
/** Reading the Brain's long instructions is the slow part of an answer. They are read once, kept in a file, and loaded back in a moment every time after that. */
const keep = join(config.storage, 'ai-ready'); mkdirSync(keep, { recursive: true })
async function ready(url: string, file: string, system: string, tools: any[] | undefined, signal?: AbortSignal) {
  try {
    const MARK = 'zq7marker', t = await post(`${url}/apply-template`, { messages: [{ role: 'system', content: system }, { role: 'user', content: MARK }], chat_template_kwargs: { enable_thinking: false }, ...(tools ? { tools } : {}) }, signal); if (!t.ok) return
    const prompt = String((await t.json()).prompt ?? ''), at = prompt.indexOf(MARK); if (at < 1500) return; const head = prompt.slice(0, at), name = `${createHash('sha256').update(`${file}|${size(file)}|${head}`).digest('hex').slice(0, 32)}.bin`
    mkdirSync(keep, { recursive: true }); if (existsSync(join(keep, name))) { const r = await post(`${url}/slots/0?action=restore`, { filename: name }, signal); await r.text(); if (r.ok) return; rmSync(join(keep, name), { force: true }) }
    const r = await post(`${url}/completion`, { prompt: head, n_predict: 0, cache_prompt: true }, signal); await r.text(); if (!r.ok) return
    await (await post(`${url}/slots/0?action=save`, { filename: name }, signal)).text(); const old = readdirSync(keep).map((f) => ({ f, at: statSync(join(keep, f)).mtimeMs })).sort((a, b) => b.at - a.at).slice(4); for (const o of old) rmSync(join(keep, o.f), { force: true })
  } catch (e) { if (signal?.aborted) throw e; log('warn', 'the saved start of the AI could not be used', { error: String((e as Error).message) }) }
}
/** With little free memory the AI is read from the disk as it works, in place of being copied into memory first. Windows can take that memory back at any moment, so it needs about 1 GB of its own whatever its size. Measured on this computer: the 5.4 GB model answered with 0.95 GB free. */
const size = (file: string) => { try { return statSync(file).size } catch { return 0 } }
const roomy = (file: string) => freemem() > size(file) + 2.5e9
/** Arranging the model in memory first makes it read 2.3 times faster (64 words a second against 28, measured here), and the small model only needs about 1.8 GB free for that. */
const fit = (file: string, keep: string) => ['-ctk', 'q8_0', '-ctv', 'q8_0', ...(roomy(file) ? ['--cache-ram', keep] : freemem() > size(file) * 0.7 && size(file) < 3e9 ? ['--cache-ram', '0'] : ['--no-repack', '--cache-ram', '0'])]
const writer = new Engine('AI writer', config.llama && config.llamaModel ? config.llama : '', (p) => ['-m', model(), '--host', '127.0.0.1', '--port', String(p), '-c', '12288', '-np', '1', '-t', threads, ...fit(model(), '1024'), '--slot-save-path', keep, '--jinja', '--no-webui'], '/health', 20)
/** A second, bigger AI. It checks and improves what the fast one found when somebody asks it to think harder. */
const expert = new Engine('second AI', config.llama && config.bigModel ? config.llama : '', (p) => ['-m', config.bigModel, '--host', '127.0.0.1', '--port', String(p), '-c', '12288', '-np', '1', '-t', threads, ...fit(config.bigModel, '0'), '--slot-save-path', keep, '--jinja', '--no-webui'], '/health', 6)
/** The fast AI steps aside when memory is short. The second AI always runs: from memory when there is room, from the disk when there is not. */
async function makeRoom() { if (!expert.exe) return false; if (!expert.proc && !roomy(config.bigModel) && !writer.busy && writer.proc) { writer.stop(); await new Promise((r) => setTimeout(r, 1500)) } return true }
export const expertState = () => ({ ready: claudeOn() || cloudOn() || !!expert.exe, running: !!expert.proc, cloud: cloudOn() ? setting<any>('cloud_ai', {}).model : null, room: claudeOn() || cloudOn() || !!expert.exe, disk: !claudeOn() && !cloudOn() && !!expert.exe && !expert.proc && !roomy(config.bigModel) })
/** The bigger model understands more and answers more slowly. It is used when the main admin chooses it. */
const model = () => (setting<string>('brain_size', 'fast') === 'smart' && config.bigModel ? config.bigModel : config.llamaModel)
const meaning = new Engine('meaning engine', config.llama && config.embedModel ? config.llama : '', (p) => ['-m', config.embedModel, '--host', '127.0.0.1', '--port', String(p), '--embedding', '--pooling', 'mean', '-c', '8192', '-b', '2048', '-ub', '2048', '-np', '4', '-t', '4', '--no-webui'], '/health', 60)
export const embedReady = () => !!meaning.exe
export const embed = (texts: string[], urgent = false) => meaning.run(async (url) => { const r = await fetch(`${url}/v1/embeddings`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input: texts }), signal: AbortSignal.timeout(120_000) }), j: any = await r.json(); if (!r.ok) throw new AppError(502, 'ai_failed', 'The meaning engine could not read that.'); return (j.data as any[]).sort((x, y) => x.index - y.index).map((x) => x.embedding as number[]) }, urgent)
const hearing = new Engine('speech engine', config.whisper && config.whisperModel ? config.whisper : '', (p) => ['-m', config.whisperModel, '--host', '127.0.0.1', '--port', String(p), '-t', threads, '-l', 'en'], '/', 5)
export const stopEngines = () => { writer.stop(); expert.stop(); hearing.stop(); meaning.stop() }
/** Used when the chosen model changes. */
export const restartWriter = () => { if (!writer.busy) writer.stop() }
export const warmUp = () => { if (writer.exe && !claudeOn()) void writer.run(async () => undefined).catch(() => undefined) }
process.once('exit', stopEngines)

// ---------- Claude: paid, off until the main admin connects it, and never past the monthly limit ----------
const CLAUDE = 'claude-opus-5-5', PRICE = { read: 4, kept: 0.2, keep: 5, write: 20 } // dollars for a million tokens
export const claudeLimit = () => Number(setting('claude_limit', 20))
export const claudeSpent = () => Number(one('SELECT COALESCE(SUM(cost),0) n FROM ai_use WHERE month=?', month())!.n)
export const claudeSet = () => setting('claude_on', false) && !!setting('claude_key', '')
export const claudeOn = () => claudeSet() && claudeSpent() < claudeLimit()
const claude = () => new Anthropic({ apiKey: unseal(setting('claude_key', '')), maxRetries: 1, authToken: null, baseURL: process.env.CLAUDE_URL || 'https://api.anthropic.com' })
function paid(r: any, what: string) { const u = r.usage ?? {}, read = u.input_tokens ?? 0, kept = u.cache_read_input_tokens ?? 0, put = u.cache_creation_input_tokens ?? 0, out = u.output_tokens ?? 0; insert('ai_use', { at: now(), month: month(), day: today(), what, model: r.model ?? CLAUDE, read: read + kept + put, written: out, cost: (read * PRICE.read + kept * PRICE.kept + put * PRICE.keep + out * PRICE.write) / 1e6 }); if (setting('claude_trouble', null)) saveSetting('claude_trouble', null) }
/** Why Claude did not answer, in plain words. Kept so the main admin can see it in Connections. */
function trouble(e: any) { const t = e?.status === 401 || e?.status === 403 ? 'Claude did not accept the key' : /credit balance|billing/i.test(String(e?.message)) ? 'The Claude account is out of credit' : e?.status === 429 ? 'Claude has reached its limit for now' : 'Claude could not be reached'; saveSetting('claude_trouble', { at: now(), text: t }); log('warn', 'Claude did not answer', { error: String(e?.message).slice(0, 200) }); return t }
export const claudeState = () => { const m = month(), t = one('SELECT COUNT(*) n, COALESCE(SUM(cost),0) c, COALESCE(SUM(read),0) r, COALESCE(SUM(written),0) w FROM ai_use WHERE month=?', m)!; return { on: claudeSet(), key: !!setting('claude_key', ''), limit: claudeLimit(), full: claudeSet() && !claudeOn(), spent: t.c, uses: t.n, read: t.r, written: t.w, ever: Number(one('SELECT COALESCE(SUM(cost),0) n FROM ai_use')!.n), days: all('SELECT day k, SUM(cost) n FROM ai_use GROUP BY day ORDER BY day DESC LIMIT 30').reverse(), what: all('SELECT what k, COUNT(*) n, SUM(cost) cost FROM ai_use WHERE month=? GROUP BY what ORDER BY cost DESC', m), trouble: setting<any>('claude_trouble', null) } }
/** An AI that runs on somebody else's computer, so this one needs no extra memory. Off until the main admin connects it. "hard" uses it only for harder work. */
// This connection is separate from automatic routing, background jobs and the workshop.
export const OPENAI_MODEL = 'gpt-5.4-mini'
export const openAIReady = () => !!setting('openai_key', '')
async function openAI(body: any, signal?: AbortSignal): Promise<Got> {
  const key = setting('openai_key', '')
  if (!key) throw new AppError(409, 'openai', 'Connect OpenAI in Connections first.')
  const timeout = AbortSignal.timeout(90_000)
  let r: Response
  try {
    r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST', redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + unseal(key) },
      body: JSON.stringify({ model: OPENAI_MODEL, messages: body.messages, tools: body.tools, tool_choice: body.tool_choice,
        stream: true, store: false, reasoning_effort: 'low', max_completion_tokens: 3200 })
    })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new AppError(502, 'openai', 'OpenAI could not be reached. Check your connection or use the regular Send button.')
  }
  if (!r.ok) {
    await r.body?.cancel()
    throw new AppError(502, 'openai', r.status === 401 || r.status === 403 ? 'Check the OpenAI API key and model access in Connections.'
      : r.status === 429 ? 'OpenAI reached a usage limit. Check API billing or try later.'
      : r.status === 400 || r.status === 413 ? 'OpenAI could not read this request. Try a shorter question or fewer attachments.'
      : 'OpenAI did not answer (' + r.status + '). Try the regular Send button.')
  }
  return r as unknown as Got
}

export type Cloud = { on: boolean; url: string; model: string; key: string; use: 'hard' | 'all' }
export const cloud = () => setting<Cloud | null>('cloud_ai', null)
export const cloudOn = () => { const c = cloud(); return !!c?.on && !!c.key && !!c.model }
/** The name of the strongest AI connected, or nothing when only the free ones on this computer are there. */
export const strongAi = () => (claudeOn() ? 'Claude' : cloudOn() ? cloud()!.model : '')
async function send(url: string, body: any, signal?: AbortSignal): Promise<Got> {
  if (url === 'openai') return openAI(body, signal)
  if (url !== 'cloud') return post(`${url}/v1/chat/completions`, body, signal)
  const c = cloud()!, { cache_prompt: _a, chat_template_kwargs: _b, ...rest } = body; let r: Response; try { r = await fetch(`${c.url}/chat/completions`, { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json', authorization: `Bearer ${unseal(c.key)}` }, signal, body: JSON.stringify({ model: c.model, ...rest }) }) } catch (e) { if (signal?.aborted) throw e; throw new AppError(502, 'cloud', 'The cloud AI could not be reached.') }
  if (!r.ok) { const s = r.status; await r.body?.cancel(); throw new AppError(502, 'cloud', s === 401 || s === 403 ? 'The cloud AI did not accept the key.' : s === 429 ? 'The cloud AI has reached its limit for now.' : s === 404 ? 'The cloud AI has no model with that name.' : s === 413 ? 'That was too long for the cloud AI.' : `The cloud AI answered with an error (${s}).`) } return r as unknown as Got
}
export const aiName = () => (claudeOn() ? 'Claude' : cloudOn() && cloud()!.use === 'all' ? cloud()!.model : writer.exe ? 'Free AI on this computer' : 'Not set up')
/** Whether an AI can write up a call right now. A Claude account that is out of credit or does not answer cannot, until it answers again. */
export const canListen = () => (claudeOn() && !setting('claude_trouble', null)) || (cloudOn() && cloud()!.use === 'all') || !!writer.exe
export const engineState = () => ({ writer: { ready: claudeOn() || cloudOn() || !!writer.exe, running: !!writer.proc, name: aiName(), model: claudeOn() ? 'Claude Opus 5.5' : /9B/.test(model()) ? 'Qwen 3.5, large' : /3\.5/.test(model()) ? 'Qwen 3.5, fast' : 'Qwen 3', size: setting('brain_size', 'fast'), canSmart: !!config.bigModel }, meaning: { ready: embedReady(), running: !!meaning.proc }, expert: expertState(), speech: { ready: !!hearing.exe, running: !!hearing.proc, name: /turbo/.test(config.whisperModel) ? 'Whisper large v3 turbo' : 'Whisper small' }, audio: !!config.python })

export type Msg = { role: 'system' | 'user' | 'assistant'; content: string }
/** Asks the AI. With a schema the answer is always valid JSON of that shape. */
export async function ask(messages: Msg[], o: { schema?: object; max?: number; temperature?: number; signal?: AbortSignal } = {}): Promise<string> {
  if (claudeOn()) try {
    const c = claude(), sys = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n')
    const r: any = await c.messages.create({ model: CLAUDE, max_tokens: Math.max(4000, (o.max ?? 900) * 4), system: sys, messages: messages.filter((m) => m.role !== 'system') as any, output_config: { effort: 'low', ...(o.schema ? { format: { type: 'json_schema', schema: strict(o.schema) } } : {}) } } as any, { signal: o.signal }); paid(r, 'Reading and grading'); if (r.stop_reason === 'refusal') throw new AppError(422, 'refused', 'The AI declined to answer that.'); return r.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('')
  } catch (e) { if (o.signal?.aborted || e instanceof AppError) throw e; const t = trouble(e); if (!writer.exe) throw new AppError(502, 'claude', `${t}.`) }
  const go = async (url: string) => {
    const r = await send(url, { messages, max_tokens: o.max ?? 900, temperature: o.temperature ?? 0.2, chat_template_kwargs: { enable_thinking: false }, ...(o.schema ? { response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema: o.schema } } } : {}) }, o.signal ?? AbortSignal.timeout(1_500_000))
    const j: any = await r.json().catch(() => ({})); if (!r.ok) { const long = /context|exceed/i.test(JSON.stringify(j)); throw new AppError(long ? 413 : 502, long ? 'too_long' : 'ai_failed', long ? 'That was too long for the free AI to read at once.' : 'The AI could not answer. Try again.') } return String(j.choices?.[0]?.message?.content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim()
  }
  if (cloudOn() && cloud()!.use === 'all') try { return await go('cloud') } catch (e) { if (o.signal?.aborted || !writer.exe) throw e; log('warn', 'the cloud AI did not answer, so the free one did', { error: String((e as Error).message) }) } return writer.run(go)
}
export type Tool = { name: string; description: string; parameters: any }
type Agent = { openai?: boolean; system: string; messages: Msg[]; tools: Tool[]; call: (name: string, args: any) => Promise<string>; onText: (t: string) => void; onReset: () => void; signal?: AbortSignal; rounds?: number; max?: number; expert?: boolean; strong?: boolean; quick?: boolean; deep?: boolean; who?: (name: string) => void }
/** Lets the AI look things up, read what came back, and look again before it answers. Text arrives as it is written. */
export async function agent(o: Agent): Promise<string> {
  if (o.openai) return localAgent(o, true)
  if (claudeOn()) { let spoke = false; try { return await claudeAgent({ ...o, onText: (t) => { spoke = true; o.onText(t) } }) } catch (e) { if (o.signal?.aborted || e instanceof AppError) throw e; const t = trouble(e); if (o.strong || !writer.exe) throw new AppError(502, 'claude', `${t}.`); if (spoke) o.onReset(); o.who?.(`Fast AI (${t})`) } } if (cloudOn() && (o.expert || o.strong || cloud()!.use === 'all')) { let spoke = false; try { o.who?.(cloud()!.model); return await localAgent({ ...o, onText: (t) => { spoke = true; o.onText(t) } }, true) } catch (e) { if (o.signal?.aborted || o.strong || !writer.exe) throw e; log('warn', 'the cloud AI did not answer, so a free one did', { error: String((e as Error).message) }); if (spoke) o.onReset(); o.who?.('Local AI (cloud unavailable)') } } if (o.expert && !(await makeRoom())) throw new AppError(503, 'no_room', 'The second AI is not set up on this computer.'); return localAgent(o) }
async function localAgent(o: Agent, away = false): Promise<string> {
  const use = <T>(f: (url: string) => Promise<T>) => (away ? f(o.openai ? 'openai' : 'cloud') : (o.expert ? expert : writer).run(f, true)), most = away ? 20_000 : 6500
  const msgs: any[] = [{ role: 'system', content: o.system }, ...o.messages], rounds = o.rounds ?? 4, seen = new Set<string>()
  for (let i = 0; i <= rounds; i++) {
    const last = i === rounds, tools = o.tools.length ? o.tools.map((t) => ({ type: 'function', function: t })) : undefined, r = await use(async (url) => {
      const t1 = Date.now(); if (!i && !away) await ready(url, o.expert ? config.bigModel : model(), o.system, tools, o.signal); if (Date.now() - t1 > 2000) log('info', 'AI got ready', { ms: Date.now() - t1 })
      const res = await send(url, { messages: msgs, stream: true, cache_prompt: true, max_tokens: o.max ?? 700, temperature: 0.3, top_p: 0.9, chat_template_kwargs: { enable_thinking: false }, ...(tools ? { tools, tool_choice: last ? 'none' : 'auto' } : {}) }, o.signal)
      if (!res.ok || !res.body) { const t = await res.text(); throw new AppError(/context|exceed/i.test(t) ? 413 : 502, /context|exceed/i.test(t) ? 'too_long' : 'ai_failed', /context|exceed/i.test(t) ? 'That is too much for the free AI to read at once. Ask about a smaller part.' : 'The AI could not answer. Try again.') }
      let complete = false, text = '', buf = '', clock: any = null; const t0 = Date.now(), calls: { id: string; name: string; args: string }[] = [], dec = new TextDecoder()
      for await (const part of res.body as any) { buf += dec.decode(part, { stream: true }); let k: number; while ((k = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, k).trim(); buf = buf.slice(k + 1); if (!l.startsWith('data:')) continue
        if (l.slice(5).trim() === '[DONE]') { complete = true; continue }
        const o1 = JSON.parse(l.slice(5))
        if (o1.error || (o.openai && ['length', 'content_filter'].includes(o1.choices?.[0]?.finish_reason))) throw new AppError(502, 'ai_failed', 'The AI could not finish this answer. Try a more focused question.')
         if (o1.timings) clock = o1.timings; const d = o1.choices?.[0]?.delta; if (!d) continue; if (d.content) { text += d.content; o.onText(d.content) } for (const c of d.tool_calls ?? []) { const x = (calls[c.index ?? 0] ??= { id: c.id ?? `c${i}_${c.index ?? 0}`, name: '', args: '' }); if (c.id) x.id = c.id; if (c.function?.name) x.name += c.function.name; if (c.function?.arguments) x.args += c.function.arguments } } }
      if (o.openai && last && calls.length) throw new AppError(502, 'openai', 'OpenAI reached the lookup limit. Try a narrower question.')
      if (o.openai && (!complete || (!text.trim() && !calls.length))) throw new AppError(502, 'openai', 'OpenAI did not finish. No complete answer was received.')
      if (clock) log('info', 'AI time', { remembered: clock.cache_n, read: clock.prompt_n, readMs: Math.round(clock.prompt_ms), wrote: clock.predicted_n, writeMs: Math.round(clock.predicted_ms), ms: Date.now() - t0 }); return { text, calls: calls.filter(Boolean) }
    })
    if (!r.calls.length) return r.text.replace(/<think>[\s\S]*?<\/think>/g, '').trim(); if (r.text) o.onReset()
    msgs.push({ role: 'assistant', content: r.text || '', tool_calls: r.calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.args || '{}' } })) })
    for (const c of r.calls.slice(0, 4)) { const key = c.name + c.args; let out: string; if (o.openai && !o.tools.some(t => t.name === c.name)) out = 'That tool is unavailable.'; else if (seen.has(key)) out = 'You already have this result above. Answer now.'; else { seen.add(key); try { out = await o.call(c.name, JSON.parse(c.args || '{}')) } catch (e) { out = e instanceof AppError ? e.message : 'That lookup did not work. Try another one.' } } msgs.push({ role: 'tool', tool_call_id: c.id, content: out.slice(0, most) }) }
    for (const c of r.calls.slice(4)) msgs.push({ role: 'tool', tool_call_id: c.id, content: 'Skipped. Ask for fewer things at once.' })
  } return ''
}
async function claudeAgent(o: Agent): Promise<string> {
  const c = claude(), msgs: any[] = [...o.messages], tools = o.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters, eager_input_streaming: true }))
  const most = Math.max(8, o.rounds ?? 0); for (let i = 0; i <= most; i++) {
    const s = c.beta.messages.stream({ model: CLAUDE, max_tokens: 32_000, thinking: { type: 'adaptive' }, output_config: { effort: o.expert || o.strong || o.deep ? 'high' : o.quick ? 'low' : 'medium' }, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', system: [{ type: 'text', text: o.system, cache_control: { type: 'ephemeral' } }], tools: tools.length ? tools : undefined, tool_choice: tools.length && i === most ? { type: 'none' } : undefined, messages: msgs } as any, { signal: o.signal }); s.on('text', (t: string) => o.onText(t))
    const r: any = await s.finalMessage(); paid(r, o.strong ? 'Changing the app' : o.tools.length ? 'Questions' : 'Writing'); if (r.stop_reason === 'refusal') throw new AppError(422, 'refused', 'The AI declined to answer that.'); const uses = r.content.filter((b: any) => b.type === 'tool_use'), text = r.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join(''); if (r.stop_reason !== 'tool_use' || !uses.length) return text.trim(); if (text) o.onReset(); msgs.push({ role: 'assistant', content: r.content })
    const out = []; for (const u of uses) { let t: string, bad = false; try { if (!u.input || typeof u.input !== 'object') throw new AppError(422, 'input', 'Those inputs could not be read.'); t = await o.call(u.name, u.input) } catch (e) { bad = true; t = e instanceof AppError ? e.message : 'That lookup did not work.' } out.push({ type: 'tool_result', tool_use_id: u.id, content: t.slice(0, 20_000), ...(bad ? { is_error: true } : {}) }) } msgs.push({ role: 'user', content: out })
  } return ''
}
/** Claude wants every object closed to extra fields. */
const strict = (s: any): any => { if (Array.isArray(s)) return s.map(strict); if (!s || typeof s !== 'object') return s; const o = Object.fromEntries(Object.entries(s).filter(([k]) => !['minLength', 'maxLength', 'minimum', 'maximum', 'maxItems'].includes(k)).map(([k, v]) => [k, strict(v)])); if (o.type === 'object') o.additionalProperties = false; return o }
export async function askJson<T = any>(messages: Msg[], schema: object, max = 900): Promise<T> { const t = await ask(messages, { schema, max }); try { return JSON.parse(t) as T } catch { const m = /\{[\s\S]*\}/.exec(t); if (m) try { return JSON.parse(m[0]) as T } catch { /* fall through */ } throw new AppError(502, 'ai_failed', 'The AI gave an answer that could not be read. Try again.') } }

/** guess: the speaker was worked out from the words, not heard on a track of their own. */
export type Seg = { start: number; end: number; speaker: string; text: string; guess?: boolean }
/** A short voice message to words. */
export async function hear(file: string): Promise<string> {
  if (!config.python || !hearing.exe) throw new AppError(503, 'engine_off', 'The speech engine is not set up on this computer.'); const base = join(config.tmpDir, uuid()); let meta: any
  try { const { stdout } = await sh(config.python, ['-I', join(config.root, 'server/audio.py'), file, base, config.scribeModels, 'plain'], { timeout: 60_000, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }); meta = JSON.parse(stdout.trim().split('\n').pop()!) } catch { throw new AppError(422, 'audio', 'That recording could not be read. Try again.') } if (meta.error) throw new AppError(422, 'audio', meta.error)
  const names = all("SELECT name FROM staff WHERE deleted_at IS NULL AND status<>'Former' LIMIT 40").map((x) => x.name), clients = all("SELECT name FROM clients WHERE deleted_at IS NULL LIMIT 30").map((x) => x.name)
  try { const wav = readFileSync(meta.tracks[0].file); return await hearing.run(async (url) => { const f = new FormData(); f.append('file', new Blob([wav as any], { type: 'audio/wav' }), 'voice.wav'); f.append('response_format', 'json'); f.append('temperature', '0'); f.append('prompt', `Omira Staffing, OMIRA DATA, Omira Brain. ${[...names, ...clients].join(', ')}`.slice(0, 600)); const r = await fetch(`${url}/inference`, { method: 'POST', body: f, signal: AbortSignal.timeout(180_000) }); if (!r.ok) throw new AppError(502, 'speech', 'The speech engine could not read that. Try again.'); return String(((await r.json()) as any).text ?? '').replace(/\[[^\]]*\]|\([^)]*\)/g, '').replace(/\s+/g, ' ').trim() }, true) } finally { for (const t of meta.tracks) rmSync(t.file, { force: true }) }
}
/** Any audio or video file to 16 kHz sound, with the speakers told apart by channel or by voice. */
const RATE = 32_000, PIECE = 120
/** Long recordings are read a couple of minutes at a time, cut where nobody is speaking. A failure then costs minutes, not the hour. */
export function pieces(wav: Buffer, seconds = PIECE): { wav: Buffer; at: number }[] {
  const d = wav.subarray(44), out: { wav: Buffer; at: number }[] = []; if (d.length <= seconds * 1.3 * RATE) return [{ wav, at: 0 }]
  const wrap = (a: number, b: number) => { const h = Buffer.from(wav.subarray(0, 44)); h.writeUInt32LE(36 + b - a, 4); h.writeUInt32LE(b - a, 40); out.push({ wav: Buffer.concat([h, d.subarray(a, b)]), at: a / RATE }) }
  let a = 0; while (d.length - a > seconds * 1.3 * RATE) { let cut = a + seconds * RATE, quiet = Infinity; const W = 0.4 * RATE; for (let p = a + (seconds - 20) * RATE; p + W <= a + seconds * RATE; p += 0.1 * RATE) { let e = 0; for (let i = p; i < p + W; i += 16) e += Math.abs(d.readInt16LE(i)); if (e < quiet) { quiet = e; cut = p + W / 2 } } cut -= cut % 2; wrap(a, cut); a = cut } wrap(a, d.length); return out
}
/** icL Scribe runs the same speech model on this laptop's AI chip, several times faster than the processor. It runs as its own program, one line of JSON at a time. */
function chip(track: { file: string; speaker?: string }, say: (m: string) => void): Promise<Seg[]> {
  return new Promise((yes, no) => { 
    const p = spawn(config.python, ['-I', join(config.root, 'server/ears.py'), dirname(dirname(config.scribeApp)), track.file, track.speaker ? '0' : '1'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8', HF_HUB_OFFLINE: '1', ICL_SCRIBE_MODELS: config.scribeModels } }); let buf = '', err = '', out: Seg[] | null = null, quiet: NodeJS.Timeout
    const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => p.kill(), 600_000) }; alive(); process.once('exit', bye); function bye() { p.kill() }
    p.stdout.setEncoding('utf8'); p.stdout.on('data', (d: string) => { alive(); buf += d; const L = buf.split('\n'); buf = L.pop()!; for (const l of L) { let m: any; try { m = JSON.parse(l) } catch { continue } if (m.window !== undefined) say(`Turning the recording into words, ${Math.round(m.progress * 100)}% done`); else if (m.stage === 'voices') say('Working out who is speaking'); if (m.result) out = m.result.map((x: any) => ({ start: +Number(x.start).toFixed(2), end: +Number(x.end).toFixed(2), speaker: track.speaker ?? `Speaker ${(x.speaker ?? 0) + 1}`, text: tidy(x.text) })).filter((x: Seg) => x.text) } })
    p.stderr.on('data', (d) => { err = (err + d).slice(-600) }); p.on('error', no); p.on('close', (c) => { clearTimeout(quiet); process.off('exit', bye); if (out && c === 0) yes(out); else no(new Error(`speech on the AI chip stopped (${c}): ${err}`)) }) })
}
const tidy = (s: unknown) => String(s ?? '').replace(/\[[A-Z_ ]+\]|\((music|silence|inaudible|beep)[^)]*\)/gi, '').replace(/\bO['’]?[a-z]*m[a-z]*r[a-z]* (?=Staffing)/gi, 'Omira ').replace(/\s+/g, ' ').trim()
async function onChip(file: string, say: (m: string) => void) {
  const base = join(config.tmpDir, uuid()); let meta: any
  try { const { stdout } = await sh(config.python, ['-I', join(config.root, 'server/audio.py'), file, base, config.scribeModels, 'plain'], { maxBuffer: 50e6, timeout: 1_800_000, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }); meta = JSON.parse(stdout.trim().split('\n').pop()!); if (meta.error) return null; const segments: Seg[] = []; for (const t of meta.tracks) segments.push(...await chip(t, say)); return { seconds: Math.round(meta.seconds), segments: segments.sort((a, b) => a.start - b.start) } }
  catch (e) { log('warn', 'AI chip not used for a recording', { error: String((e as Error).message).slice(-500) }); return null } finally { for (const t of meta?.tracks ?? []) rmSync(t.file, { force: true }) }
}
/** With fast, the AI chip is tried first. If it cannot do it, the slower engine does the same job. */
export async function readAudio(file: string, o: { about?: string; say?: (m: string) => void; fast?: boolean } = {}): Promise<{ seconds: number; segments: Seg[] }> {
  if (o.fast && config.python && config.scribeApp) { const r = await onChip(file, o.say ?? (() => undefined)); if (r) return r }
  if (!config.python) throw new AppError(503, 'engine_off', 'The audio reader is not set up on this computer.'); if (!hearing.exe) throw new AppError(503, 'engine_off', 'The speech engine is not set up on this computer.')
  const base = join(config.tmpDir, uuid()); let meta: any; try { const { stdout } = await sh(config.python, ['-I', join(config.root, 'server/audio.py'), file, base, config.scribeModels], { maxBuffer: 50e6, timeout: 5_400_000, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }); meta = JSON.parse(stdout.trim().split('\n').pop()!) } catch (e: any) { log('warn', 'audio could not be read', { error: String(e.stderr ?? e.message).slice(-400) }); throw new AppError(422, 'audio', 'That recording could not be read. It may be damaged or empty.') }
  try { if (meta.error) throw new AppError(422, 'audio', meta.error); const segments: Seg[] = []
    const all = meta.tracks.flatMap((t: any) => pieces(readFileSync(t.file)).map((p) => ({ ...p, speaker: t.speaker })) ); let n = 0
    for (const t of all) { if (all.length > 1) o.say?.(`Turning the recording into words, part ${++n} of ${all.length}`); const wav = t.wav; const words = await hearing.run(async (url) => { const f = new FormData(); f.append('file', new Blob([wav as any], { type: 'audio/wav' }), 'call.wav'); f.append('response_format', 'verbose_json'); f.append('temperature', '0'); f.append('prompt', o.about ?? 'A sales call from Omira Staffing about a virtual assistant.'); const b = new Response(f), r = await post(`${url}/inference`, Buffer.from(await b.arrayBuffer()), AbortSignal.timeout(3_600_000), b.headers.get('content-type')!); if (!r.ok) throw new AppError(502, 'speech', 'The speech engine could not read that recording.'); return (await r.json()) as any }); for (const s of words.segments ?? []) { const text = tidy(s.text), prev = segments.at(-1); if (text && /^[^\s]/.test(String(s.text)) && prev && prev.end >= t.at && prev.speaker === (t.speaker ?? '')) { prev.text += text; prev.end = +(t.at + Number(s.end)).toFixed(2) } else if (text && (s.no_speech_prob ?? 0) < 0.85) segments.push({ start: +(t.at + Number(s.start)).toFixed(2), end: +(t.at + Number(s.end)).toFixed(2), speaker: t.speaker ?? '', text }) } }
    segments.sort((a, b) => a.start - b.start); if (meta.turns?.length) for (const s of segments) { let best = '', most = 0; for (const t of meta.turns) { const o = Math.min(s.end, t.end) - Math.max(s.start, t.start); if (o > most) { most = o; best = t.speaker } } s.speaker = best || 'Speaker 1' } return { seconds: Math.round(meta.seconds), segments }
  } finally { for (const t of meta?.tracks ?? []) rmSync(t.file, { force: true }) }
}
/** Zoom's own transcript file. */
export function readVtt(vtt: string): Seg[] { const t = (s: string) => s.split(':').reduce((a, x) => a * 60 + Number(x), 0), out: Seg[] = []; for (const b of vtt.replace(/\r/g, '').split('\n\n')) { const m = /([\d:.]+) --> ([\d:.]+)[^\n]*\n([\s\S]+)/.exec(b); if (!m) continue; const w = /^([^:\n]{1,60}):\s*([\s\S]+)/.exec(m[3]!), text = (w ? w[2]! : m[3]!).replace(/\s+/g, ' ').trim(); if (text) out.push({ start: t(m[1]!), end: t(m[2]!), speaker: w?.[1] ?? '', text }) } return out }
