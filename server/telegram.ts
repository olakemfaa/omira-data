// Telegram: send alerts and log issues to a Telegram chat, and answer a few safe commands (/status, /backup, /help).
// The bot token comes from @BotFather and is kept encrypted in settings, never in the code or GitHub.
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { AppError, config, log, seal, unseal } from './config.ts'
import { all, count, one, saveSetting, setting } from './db.ts'
import { DateTime, local, today, zone } from './time.ts'
import type { Route } from './http.ts'
import { listBackups } from './backup.ts'

const num = (n: unknown) => Number(n || 0).toLocaleString('en-US')
/** The start and end of today, and today's date, in the business time zone — so "today" means the working day, not UTC. */
const dayBounds = () => { const s = DateTime.now().setZone(zone()).startOf('day'); return { start: s.toUTC().toISO()!, end: s.plus({ days: 1 }).toUTC().toISO()!, date: s.toISODate()! } }
const callStats = (start: string) => one<any>("SELECT COUNT(*) dials, COALESCE(SUM(human=1),0) answered, COALESCE(SUM(dm_reached=1),0) dms, COALESCE(SUM(got_booking=1),0) booked FROM calls WHERE deleted_at IS NULL AND started_at>=?", start) ?? { dials: 0, answered: 0, dms: 0, booked: 0 }

/** The short update sent through the day: what has happened so far today, and what needs attention now. */
export function pulseText(): string {
  const { start } = dayBounds(), c = callStats(start)
  const booked = count("SELECT COUNT(*) n FROM meetings WHERE deleted_at IS NULL AND created_at>=? AND COALESCE(status,'')<>'Cancelled'", start)
  const dueNow = count("SELECT COUNT(*) n FROM followups WHERE deleted_at IS NULL AND status='Open' AND due_at<=?", new Date().toISOString())
  const newLeads = count("SELECT COUNT(*) n FROM leads WHERE deleted_at IS NULL AND created_at>=?", start)
  return [
    `<b>OMIRA DATA — update, ${local().toFormat('h:mm a')}</b>`,
    `📞 Calls today: ${num(c.dials)} (${num(c.answered)} answered, ${num(c.dms)} decision-makers)`,
    `📅 Meetings booked today: ${num(booked)}`,
    `⏰ Callbacks due now: ${num(dueNow)}`,
    `🆕 New businesses added today: ${num(newLeads)}`,
  ].join('\n')
}

/** The fuller summary sent once at the end of the working day. */
export function reportText(): string {
  const { start, end, date } = dayBounds(), c = callStats(start)
  const bookedToday = count("SELECT COUNT(*) n FROM meetings WHERE deleted_at IS NULL AND created_at>=? AND COALESCE(status,'')<>'Cancelled'", start)
  const schedToday = count("SELECT COUNT(*) n FROM meetings WHERE deleted_at IS NULL AND starts_at>=? AND starts_at<?", start, end)
  const heldToday = count("SELECT COUNT(*) n FROM meetings WHERE deleted_at IS NULL AND status='Held' AND starts_at>=? AND starts_at<?", start, end)
  const newLeads = count("SELECT COUNT(*) n FROM leads WHERE deleted_at IS NULL AND created_at>=?", start)
  const props = count("SELECT COUNT(*) n FROM proposals WHERE deleted_at IS NULL AND sent_on=?", date)
  const paid = Number(one<any>("SELECT COALESCE(SUM(COALESCE(actual,expected,0)),0) s FROM client_payments WHERE deleted_at IS NULL AND paid_on=?", date)?.s ?? 0)
  const newClients = count("SELECT COUNT(*) n FROM clients WHERE deleted_at IS NULL AND created_at>=?", start)
  const openCb = count("SELECT COUNT(*) n FROM followups WHERE deleted_at IS NULL AND status='Open'")
  const top = one<any>("SELECT u.name, COUNT(*) n FROM calls c JOIN users u ON u.id=c.user_id WHERE c.deleted_at IS NULL AND c.started_at>=? GROUP BY c.user_id ORDER BY n DESC LIMIT 1", start)
  const noReport = all("SELECT u.name FROM users u WHERE u.status='active' AND u.role='setter' AND NOT EXISTS (SELECT 1 FROM daily_reports r WHERE r.user_id=u.id AND r.report_date=? AND r.deleted_at IS NULL) ORDER BY u.name", date).map((x) => x.name as string)
  const lines = [
    '<b>📊 OMIRA DATA — end-of-day report</b>',
    `<i>${DateTime.fromISO(date).toFormat('cccc, MMMM d')}</i>`,
    '',
    `📞 Calls: ${num(c.dials)} — ${num(c.answered)} answered, ${num(c.dms)} decision-makers, ${num(c.booked)} booked on the call`,
    `📅 Meetings: ${num(bookedToday)} booked today; ${num(heldToday)} of ${num(schedToday)} scheduled for today were held`,
    `📝 Proposals sent: ${num(props)}`,
    `🆕 New businesses added: ${num(newLeads)}`,
    `⏰ Callbacks still open: ${num(openCb)}`,
  ]
  if (paid > 0) lines.push(`💰 Payments received: $${num(paid)}`)
  if (newClients > 0) lines.push(`🤝 New clients: ${num(newClients)}`)
  if (top?.n) lines.push(`🏆 Most calls: ${top.name} (${num(top.n)})`)
  lines.push(noReport.length ? `⚠️ No report yet from: ${noReport.slice(0, 12).join(', ')}${noReport.length > 12 ? ` and ${noReport.length - 12} more` : ''}` : '✅ Every setter sent a report')
  return lines.join('\n')
}

/** Checked a few times an hour: sends the ~2-hourly update during the day, and one end-of-day report. Both only once connected. */
export function telegramBeat() {
  if (config.test || !cfg()?.chat) return
  const hour = local().hour, date = today(), nowMs = Date.now()
  if (hour >= config.telegramQuietFrom && hour < config.telegramQuietTo) {
    const last = setting<string>('tg_update_at', ''), ago = last ? nowMs - Date.parse(last) : Infinity
    if (ago >= config.telegramUpdateHours * 3600_000 - 60_000) { tgSend(pulseText()); saveSetting('tg_update_at', new Date().toISOString()) }
  }
  if (hour >= config.telegramReportHour && setting<string>('tg_report_on', '') !== date) { tgSend(reportText()); saveSetting('tg_report_on', date) }
}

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
    else if (cmd === '/update' || cmd === '/pulse') reply(pulseText())
    else if (cmd === '/report') reply(reportText())
    else if (cmd === '/backup') { const last = listBackups()[0]; reply(last ? `Last backup: ${Math.round((Date.now() - Date.parse(last.at)) / 36e5)}h ago, ${(last.size / 1e6).toFixed(1)} MB. Backups run automatically every night.` : 'No backups yet — one runs automatically tonight.') }
    else if (cmd === '/help' || cmd === '/start') reply(`Commands:\n/update — what has happened so far today\n/report — the end-of-day report\n/status — how the app is doing right now\n/backup — latest backup\n/help — this message\n\nUpdates arrive here on their own: a short one about every ${config.telegramUpdateHours} hours through the day, and a full report at the end of the day. Alerts about problems arrive here too.`)
    else reply('Unknown command. Try /help.')
    return { ok: true }
  })
}
