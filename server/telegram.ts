// Telegram: send alerts and log issues to a Telegram chat, and answer a few safe commands (/status, /backup, /help).
// The bot token comes from @BotFather and is kept encrypted in settings, never in the code or GitHub.
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { AppError, config, log, seal, unseal } from './config.ts'
import { setting, saveSetting } from './db.ts'
import type { Route } from './http.ts'
import { listBackups } from './backup.ts'

type TG = { token: string; chat: string; secret: string }
const API = () => config.telegramApi
const cfg = (): TG | null => { const k = setting<any>('telegram', null); return k?.token ? { token: unseal(k.token), chat: String(k.chat ?? ''), secret: k.secret ? unseal(k.secret) : '' } : null }
const hookUrl = () => (config.publicUrl ? `${config.publicUrl}/hooks/telegram` : null)

/** One call to the Telegram Bot API with the saved token. Throws on a Telegram-level error. */
async function call(method: string, body: object = {}, token?: string) {
  const t = token ?? cfg()?.token; if (!t) throw new Error('Telegram is not connected.')
  const r = await fetch(`${API()}/bot${t}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) })
  const j = (await r.json().catch(() => ({}))) as any
  if (!r.ok || j?.ok === false) throw new Error(j?.description || `Telegram ${method} failed (${r.status})`)
  return j.result
}

/** Fire-and-forget: used by the alert system to post a problem (or a recovery) to the chat. No-op until connected. */
export function tgSend(text: string) {
  const k = cfg(); if (!k?.chat) return
  void call('sendMessage', { chat_id: k.chat, text, parse_mode: 'HTML', disable_web_page_preview: true }).catch((e) => log('warn', 'telegram message not sent', { error: String((e as Error).message ?? e) }))
}

export const tgState = () => { const k = setting<any>('telegram', null); return { connected: !!k?.token, chat: k?.chat ?? '', webhook: hookUrl(), commands: !!hookUrl() } }

async function statusText() {
  const { findProblems, healthBeat } = await import('./alerts.ts')
  const h = healthBeat(), probs = findProblems(), last = listBackups()[0]
  const age = last ? `${h.backupAgeH >= 0 ? h.backupAgeH : Math.round((Date.now() - Date.parse(last.at)) / 36e5)}h ago` : 'none yet'
  return [
    '<b>OMIRA DATA — status</b>',
    `Disk free: ${h.diskFreePct}%`,
    `Errors (last hour): ${h.errors1h}`,
    `Failing jobs: ${h.jobsFailing}`,
    `Last backup: ${age}`,
    probs.length ? `⚠️ ${probs.length} issue(s): ${probs.map((p) => p.title).join('; ')}` : '✅ No problems detected',
  ].join('\n')
}

export function telegramRoutes(route: Route) {
  route('GET', '/api/telegram', { needs: ['connections', 2] }, () => tgState())

  route('PUT', '/api/telegram', { needs: ['connections', 4], about: 'Changed the Telegram connection', kind: 'admin', body: z.object({ token: z.string().trim().max(200).optional(), chat: z.string().trim().max(40).optional() }) }, async (_a, q) => {
    const old = setting<any>('telegram', null), token = q.body.token || (old?.token ? unseal(old.token) : '')
    if (!token) throw new AppError(422, 'telegram', 'Enter the bot token from @BotFather.')
    try {
      await call('getMe', {}, token) // the token is valid
      let chat = q.body.chat || (old?.chat ? String(old.chat) : '')
      if (!chat) { const ups = (await call('getUpdates', { limit: 10 }, token)) as any[]; const m = [...(ups ?? [])].reverse().find((u) => u?.message?.chat?.id); if (!m) throw new AppError(422, 'telegram', 'First open Telegram and send your new bot any message (say "hi"), then connect again — this finds your chat automatically.'); chat = String(m.message.chat.id) }
      const secret = old?.secret ? unseal(old.secret) : randomBytes(24).toString('hex')
      saveSetting('telegram', { token: seal(token), chat, secret: seal(secret) })
      if (hookUrl()) await call('setWebhook', { url: hookUrl(), secret_token: secret, allowed_updates: ['message'] })
      await call('sendMessage', { chat_id: chat, text: '✅ OMIRA DATA is connected. Alerts will arrive here. Send /status any time, or /help for commands.' })
    } catch (e) { saveSetting('telegram', old); if (e instanceof AppError) throw e; throw new AppError(422, 'telegram', 'Could not connect to Telegram. Check the token (and that you messaged the bot). ' + (e as Error).message) }
    return tgState()
  })

  route('DELETE', '/api/telegram', { needs: ['connections', 4], about: 'Disconnected Telegram', kind: 'admin' }, async () => { if (cfg()) await call('deleteWebhook', {}).catch(() => undefined); saveSetting('telegram', null) })

  // The outside Coolify monitor posts its findings here. Guarded by a shared key (the OPS_KEY env var) so only the monitor can use it.
  route('POST', '/api/ops/telegram', { open: true, limit: 60, quiet: true, body: z.object({ key: z.string().max(200), text: z.string().trim().min(1).max(2000) }) }, (_a, q) => {
    if (!config.opsKey || q.body.key !== config.opsKey) throw new AppError(401, 'ops', 'Not allowed.')
    tgSend(q.body.text); return { ok: true }
  })

  // Telegram calls this when someone messages the bot. We verify the secret header and only answer the configured chat.
  route('POST', '/hooks/telegram', { open: true, limit: 300, quiet: true }, async (_a, q) => {
    const k = setting<any>('telegram', null); if (!k?.secret) return { ok: true }
    if (String(q.req.headers['x-telegram-bot-api-secret-token'] ?? '') !== unseal(k.secret)) throw new AppError(401, 'telegram', 'no')
    const msg = (q.body as any)?.message, text = String(msg?.text ?? '').trim(), chat = String(msg?.chat?.id ?? '')
    if (!msg || !text) return { ok: true }
    const reply = (t: string) => void call('sendMessage', { chat_id: chat, text: t, parse_mode: 'HTML', disable_web_page_preview: true }).catch((e) => log('warn', 'telegram reply failed', { error: String((e as Error).message ?? e) }))
    if (chat !== String(k.chat)) { reply('This bot only answers in the chat it is set up for.'); return { ok: true } }
    const cmd = text.split(/\s+/)[0]!.replace(/@.*/, '').toLowerCase()
    if (cmd === '/status') reply(await statusText())
    else if (cmd === '/backup') { const last = listBackups()[0]; reply(last ? `Last backup: ${Math.round((Date.now() - Date.parse(last.at)) / 36e5)}h ago, ${(last.size / 1e6).toFixed(1)} MB. Backups run automatically every night.` : 'No backups yet — one runs automatically tonight.') }
    else if (cmd === '/help' || cmd === '/start') reply('Commands:\n/status — how the app is doing right now\n/backup — latest backup\n/help — this message\n\nAlerts about problems arrive here automatically.')
    else reply('Unknown command. Try /help.')
    return { ok: true }
  })
}
