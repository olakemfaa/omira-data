// Starts OMIRA DATA: the web server, the app, reminders and background work.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import Fastify, { type FastifyInstance } from 'fastify'
import cookie from '@fastify/cookie'
import multipart from '@fastify/multipart'
import rateLimit from '@fastify/rate-limit'
import statics from '@fastify/static'
import { AppError, config, log, redact } from './config.ts'
import { closeDb, database, fillLeadQuality } from './db.ts'
import { hasOwner } from './auth.ts'
import { accountRoutes } from './accounts.ts'
import { backupIfDue } from './backup.ts'
import { brainRoutes, wakeUp, warm } from './brain.ts'
import './callai.ts'
import { crudRoutes } from './crud.ts'
import { archiveRoutes } from './archive.ts'
import { payStatsRoutes } from './paystats.ts'
import { ratingRoutes, timeRatings } from './ratings.ts'
import { startLogFirst } from './logfirst.ts'
import { setterStatsRoutes } from './setterstats.ts'
import { bookRoutes } from './book.ts'
import { updateRoutes } from './updates.ts'
import { stopEngines } from './engines.ts'
import { finderRoutes, stopFinds } from './finder.ts'
import { researchBeat, researchRoutes, stopResearch } from './research.ts'
import { mailcheckRoutes, stopMailcheck } from './mailcheck.ts'
import { formPage, formRoutes } from './forms.ts'
import { clearDrafts } from './formdrafts.ts'
import { openGeo } from './geo.ts'
import { localName, router } from './http.ts'
import { startJobs } from './jobs.ts'
import { nameOldCalls } from './callai.ts'
import { interviewRoutes } from './interviews.ts'
import { approvedRoutes } from './approved.ts'
import { carryAll, fromApplicationRoutes } from './fromapplication.ts'
import { theirFilmRoutes } from './theirfilm.ts'
import { introVideoRoutes } from './introvideo.ts'
import { askSkillsRoutes } from './askskills.ts'
import { markFilms } from './filmmark.ts'
import { vaPathRoutes } from './vapath.ts'
import { publicRoutes } from './public.ts'
import { refreshRate, remind } from './rules.ts'
import { salesRoutes } from './sales.ts'
import { callRoutes, resultNews } from './callnow.ts'
import { closeDoor, formsLink, keepLink, openDoor } from './door.ts'
import { closeForgotten, hubRoutes } from './hub.ts'
import { dayBeat, dayCatch, dayRoutes } from './dayreport.ts'
import { offerRoutes } from './offertimes.ts'
import { setterRoutes } from './setters.ts'
import { closeLeft, noShows } from './clocking.ts'
import { teamClockRoutes } from './teamclock.ts'
import { sheetRoutes } from './sheets.ts'
import { mailstreamRoutes } from './mailstream.ts'
import { statsRoutes } from './stats.ts'
import { projectionRoutes } from './projections.ts'
import { checkTexts, outboxRoutes, sendWaiting } from './outbox.ts'
import { pickBeat, sharedPage, shortlistRoutes } from './shortlist.ts'
import { checkReplies, replyRoutes } from './replies.ts'
import { documentRoutes } from './documents.ts'
import { scriptRoutes } from './scripts.ts'
import { handbookRoutes, staleHandbooks } from './handbook.ts'
import { hiringNews, hiringRoutes, hiringStep } from './hiring.ts'
import { contactRoutes, nextLook } from './contacts.ts'
import { readyRemote, webBeat, webJobsRoutes } from './webjobs.ts'

import { clientCareRoutes } from './clientcare.ts'

import { winningRoutes } from './winning.ts'

import { guideRoutes } from './guide.ts'
import { toolRoutes } from './tools.ts'
import { mapRoutes } from './map.ts'
import { calendarRoutes } from './calendar.ts'
import { calendarBeat } from './calendar-remind.ts'
import { offRoutes } from './offdays.ts'
import { clearOff } from './offclear.ts'
import { taskRoutes } from './tasks.ts'
import { deskRoutes } from './desk.ts'
import { letterRoutes } from './letters.ts'
import { issue, workshopRoutes } from './workshop.ts'
import { sync, zoomRoutes } from './zoom.ts'
import { phoneRoutes } from './phone.ts'
import { rcSync, ringcentralRoutes } from './ringcentral.ts'
import { catchUp, recordingRoutes } from './recordings.ts'
import { naijomiRoutes } from './naijomi.ts'
import { meetRemindRoutes, sendReminders } from './meetremind.ts'
import { chaseWebCalls, webCallRoutes } from './webcalls.ts'
import { telegramBeat, telegramRoutes } from './telegram.ts'
import { checkAlerts, healthBeat, heartbeat, noticeDowntime, stopped, taskFailed, taskOk } from './alerts.ts'
import { restoreAll, tend } from './r2.ts'

const RC = 'https://apps.ringcentral.com', ZOOM = 'https://applications.zoom.us', MAP = 'https://tiles.openfreemap.org'
const CSP = `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: ${MAP}; font-src 'self' data:; connect-src 'self' ${MAP}; media-src 'self' blob:; worker-src 'self' blob:; frame-src 'self' ${ZOOM} ${RC} https://www.youtube-nocookie.com; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`
export async function build(): Promise<FastifyInstance> {
  database(); await openGeo(); const app = Fastify({ logger: false, bodyLimit: 12 * 1024 * 1024, trustProxy: config.trustProxy ? ['loopback', 'uniquelocal'] : 'loopback', genReqId: () => crypto.randomUUID(), requestTimeout: 900_000 })
  // Closing the app also stops the lead scraper, so nothing it planned reaches for a database that is already closed.
  app.addHook('onClose', async () => { stopFinds(); stopResearch() })
  app.removeContentTypeParser('application/json'); app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => { if (req.url.startsWith('/hooks/')) (req as any).rawBody = body; try { done(null, body ? JSON.parse(body as string) : {}) } catch { done(new AppError(400, 'json', 'That request could not be read.') as any) } })
  await app.register(cookie); await app.register(multipart, { limits: { fileSize: config.uploadMb * 1048576, files: 40, fields: 30, fieldSize: 200_000 } }); await app.register(rateLimit, { global: true, max: config.test ? 100_000 : 1200, timeWindow: '1 minute', errorResponseBuilder: (_r, c) => new AppError(429, 'too_many', `Too many requests. Try again in ${Math.ceil(c.ttl / 1000)} seconds.`) as any })
  const allowed = config.publicUrl ? new URL(config.publicUrl).host : null
  app.addHook('onRequest', async (req, reply) => { const host = req.headers.host ?? ''; // Another website must not reach a private app by pointing its own name at this computer.
    if (host !== allowed && !localName(host.replace(/:\d+$/, ''))) throw new AppError(421, 'host', 'This address is not set up for OMIRA DATA.'); reply.header('x-request-id', req.id).header('x-content-type-options', 'nosniff').header('referrer-policy', 'strict-origin-when-cross-origin').header('x-frame-options', 'DENY').header('cross-origin-opener-policy', 'same-origin-allow-popups').header('permissions-policy', `camera=(self), geolocation=(self), microphone=(self "${ZOOM}" "${RC}")`).header('content-security-policy', CSP); if (/^\/(f\/|apply)/.test(req.url)) reply.removeHeader('x-frame-options').header('content-security-policy', CSP.replace("frame-ancestors 'none'", 'frame-ancestors *')); if (/^\/(shortlist|stop)\//.test(req.url)) reply.header('referrer-policy', 'no-referrer').header('x-robots-tag', 'noindex, nofollow'); if (config.secure && host === allowed) reply.header('strict-transport-security', 'max-age=31536000; includeSubDomains'); if (req.url.startsWith('/api/')) reply.header('cache-control', 'no-store') })
  app.addHook('onResponse', async (req, reply) => { if (req.url.startsWith('/api/') && (reply.statusCode >= 500 || reply.elapsedTime > 2500)) log(reply.statusCode >= 500 ? 'error' : 'info', 'request', { method: req.method, path: req.url.split('?')[0]!.replace(/\/(invite|reset|link|shortlist|stop|skills)\/.+/, '/$1/[link]'), status: reply.statusCode, ms: Math.round(reply.elapsedTime) }) })
  app.setErrorHandler((e: any, req, reply) => { const known = e instanceof AppError, big = e.code === 'FST_REQ_FILE_TOO_LARGE'; if (!known && (e.statusCode ?? 500) >= 500) issue('server', String(e.message ?? e), String(e.stack ?? e), `${req.method} ${req.url.split('?')[0]}`); if (!known && (e.statusCode ?? 500) >= 500) log('error', 'request failed', { id: req.id, path: req.url.split('?')[0], error: redact(String(e.stack ?? e)).slice(0, 2000) }); const status = known ? e.status : big ? 413 : e.statusCode && e.statusCode < 500 ? e.statusCode : 500; return reply.status(status).type('application/json').send({ error: { code: known ? e.code : status < 500 ? 'invalid' : 'internal', message: known ? e.message : big ? `That file is larger than ${config.uploadMb} MB.` : status < 500 ? 'That request could not be read.' : `Something went wrong. Reference ${req.id.slice(0, 8)}.` } }) })
  const route = router(app); for (const r of [projectionRoutes, calendarRoutes, offRoutes, deskRoutes, letterRoutes, workshopRoutes, accountRoutes, publicRoutes, formRoutes, interviewRoutes, approvedRoutes, fromApplicationRoutes, taskRoutes, vaPathRoutes, introVideoRoutes, askSkillsRoutes, theirFilmRoutes, crudRoutes, archiveRoutes, payStatsRoutes, ratingRoutes, bookRoutes, updateRoutes, scriptRoutes, salesRoutes, callRoutes, hubRoutes, dayRoutes, offerRoutes, setterRoutes, setterStatsRoutes, teamClockRoutes, sheetRoutes, mailstreamRoutes, finderRoutes, researchRoutes, mailcheckRoutes, statsRoutes, clientCareRoutes, outboxRoutes, meetRemindRoutes, recordingRoutes, replyRoutes, shortlistRoutes, hiringRoutes, webJobsRoutes, contactRoutes, mapRoutes, handbookRoutes, documentRoutes, winningRoutes, guideRoutes, toolRoutes, brainRoutes, zoomRoutes, ringcentralRoutes, telegramRoutes, phoneRoutes, naijomiRoutes, webCallRoutes]) r(route)
  const web = join(config.root, 'web/dist'); if (existsSync(join(web, 'index.html'))) { const html = readFileSync(join(web, 'index.html'), 'utf8'); await app.register(statics, { root: web, index: false, wildcard: false, setHeaders: (r: any, p: string) => { r.header('cache-control', /[\\/]assets[\\/]/.test(p) ? 'public, max-age=31536000, immutable' : 'no-cache') } }); app.setNotFoundHandler((req, reply) => { if (req.method !== 'GET' || /^\/(api|hooks)\//.test(req.url) || /\.\w{2,5}$/.test(req.url.split('?')[0]!)) return reply.status(404).send({ error: { code: 'not_found', message: 'That address does not exist.' } }); return reply.type('text/html').header('cache-control', 'no-cache').send(/^\/skills(?![\w-])/.test(req.url) ? sharedPage(html, 'Tell us your skills', 'Tap the skills you have, so Naijomi can match you with the right clients.') : /^\/(shortlist|stop)\//.test(req.url) ? sharedPage(html, req.url.startsWith('/stop') ? 'Stop our emails' : 'Virtual assistants for you') : /^\/(f\/|apply(?![\w-]))/.test(req.url) ? formPage(html, req.url, config.publicUrl || `http://${req.headers.host}`) : html) }) } return app
}
if (process.argv[1] && import.meta.filename.toLowerCase() === process.argv[1].toLowerCase()) {
  const app = await build(), stopJobs = startJobs(), timers: NodeJS.Timeout[] = [], every = (min: number, f: () => unknown, what: string) => { const go = async () => { try { await f(); taskOk(what) } catch (e) { taskFailed(what, (e as Error).message ?? String(e)); log('error', `${what} failed`, { error: redact(String((e as Error).stack ?? e)).slice(0, 800) }) } }; void go(); timers.push(setInterval(go, min * 60_000)) }
  let stopping = false; const stop = async () => { if (stopping) return; stopping = true; timers.forEach(clearInterval); try { stopped() } catch { /* the database may already be closed */ } closeDoor(); stopJobs(); stopFinds(); stopResearch(); stopMailcheck(); stopEngines(); await app.close().catch(() => undefined); closeDb(); process.exit((globalThis as any).omiraExit ?? 0) }; for (const s of ['SIGINT', 'SIGTERM', 'SIGBREAK'] as const) process.on(s, stop)
  try { await app.listen({ host: config.host, port: config.port }) } catch (e: any) { log('error', e.code === 'EADDRINUSE' ? `Port ${config.port} is already in use. OMIRA DATA may already be running.` : String(e)); process.exit(1) }
  const getReady = setTimeout(warm, 20_000); getReady.unref()
  noticeDowntime(); every(1, heartbeat, 'heartbeat'); every(5, checkAlerts, 'alert check'); every(10, healthBeat, 'health heartbeat'); every(5, researchBeat, 'industry research'); every(60, carryAll, 'approved VA details'); every(1, markFilms, 'the logo on intro videos'); every(1, remind, 'reminders'); every(1, calendarBeat, 'calendar reminders'); every(1, pickBeat, 'interviews without a time'); every(5, closeForgotten, 'time clock'); every(1, dayBeat, 'daily reports'); every(10, () => dayCatch(), 'daily reports nobody asked for'); every(1, sendWaiting, 'missed-call emails'); every(1, sendReminders, 'meeting reminders'); every(1, chaseWebCalls, 'website call requests'); every(10, () => void catchUp(), 'recordings for the AI'); every(10, checkTexts, 'text check'); every(1, () => void hiringStep(), 'hiring search'); every(20, hiringNews, 'hiring news'); every(20, resultNews, 'calls without a result'); every(15, webBeat, 'internet job search'); every(1, () => void nextLook(), 'company contacts'); every(5, checkReplies, 'email replies'); every(20, staleHandbooks, 'handbook check'); every(5, closeLeft, 'team clock'); every(1, noShows, 'late check'); every(30, clearOff, 'alerts on days off'); every(60, () => refreshRate(), 'naira rate'); every(30, backupIfDue, 'backup'); every(10, tend, 'R2 storage'); every(10, clearDrafts, 'unfinished forms'); every(15, () => sync(2), 'zoom check'); every(5, () => rcSync(6), 'RingCentral check'); every(10, wakeUp, 'Omira Brain'); every(15, telegramBeat, 'telegram updates'); if (!config.publicUrl && formsLink().on) openDoor(); every(3, keepLink, 'public form link')
  readyRemote()

  nameOldCalls(); timeRatings(); startLogFirst()
  fillLeadQuality(() => log('info', 'every business on the data sheets has a lead quality score'))
  // When the whole server is stuck for more than 2 seconds, say so in the log: that is when the site stops answering.
  let beat = Date.now(); setInterval(() => { const lag = Date.now() - beat - 1000; beat = Date.now(); if (lag > 2000) log('warn', 'the server was blocked', { seconds: Number((lag / 1000).toFixed(1)) }) }, 1000).unref()
  if (process.env.STORAGE_RESTORE === '1') void restoreAll().catch((e) => log('error', 'restore failed', { error: String((e as Error).message ?? e) }))
  log('info', 'OMIRA DATA is running', { url: config.publicUrl || `http://127.0.0.1:${config.port}`, owner: hasOwner(), startedIn: `${process.uptime().toFixed(1)}s` })
}
