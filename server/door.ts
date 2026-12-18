// The forms-only door. The internet link leads here, never to the app itself. A visitor can open a form and send it.
// The sign-in page, the team's pages and every record stay out of reach, and nobody is ever signed in through this door.
import { execFile, spawn } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { createServer, request, type Server } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { AppError, config } from './config.ts'
import { all, saveSetting, setting } from './db.ts'
import { notify } from './notify.ts'

const SLUG = '[A-Za-z0-9_-]{1,120}'
const GET = [new RegExp(`^/f/${SLUG}(/edit/${SLUG})?/?$`), /^\/apply\/?$/, /^\/(assets|fonts|icons|img|brand)\/[\w./-]+$/, /^\/[\w-]+\.(svg|png|ico|webmanifest|js|css|woff2|jpg)$/, /^\/api\/session$/, new RegExp(`^/api/f/${SLUG}(/(edit/${SLUG}|image/${SLUG}|summary))?$`)]
const POST = [new RegExp(`^/api/f/${SLUG}(/progress)?$`), /^\/api\/(visit|stay)$/]
/** Whether somebody outside may ask for this address. Anything not listed is refused. */
export const mayPass = (method: string, path: string) => !path.includes('..') && !path.includes('//') && (method === 'GET' || method === 'HEAD' ? GET : method === 'POST' ? POST : []).some((r) => r.test(path))
const PAGE = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Not found</title><body style="font:18px system-ui;padding:12vh 24px;text-align:center"><h1 style="font-size:26px">This page is not available</h1><p>Check the link you were sent, or ask for it again.</p>'

export const doorPort = () => config.port + 1
let server: Server | null = null
export function openDoor() {
  if (server) return server; const home = `127.0.0.1:${config.port}`
  server = createServer({ requestTimeout: 900_000 }, (req, res) => {
    const path = (req.url ?? '/').split('?')[0]!, no = () => { res.writeHead(404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(PAGE) }
    if (!mayPass(req.method ?? '', path)) { req.resume(); return no() }
    const h: Record<string, string> = { host: home, 'x-forwarded-for': String(req.headers['cf-connecting-ip'] ?? req.socket.remoteAddress ?? '') }
    for (const k of ['content-type', 'content-length', 'transfer-encoding', 'user-agent', 'accept', 'accept-language', 'range', 'if-none-match', 'if-modified-since', 'referer']) { const v = req.headers[k]; if (v) h[k] = String(v) }
    // A page on another website may not send answers through somebody's browser.
    const from = req.headers.origin; if (from) { let ok = false; try { ok = new URL(from).host === req.headers.host } catch { ok = false } h.origin = ok ? `http://${home}` : 'https://elsewhere.invalid' }
    const seen = /(?:^|;\s*)(omira_visitor=[^;]+)/.exec(req.headers.cookie ?? '')?.[1]; if (seen) h.cookie = seen
    const on = request({ host: '127.0.0.1', port: config.port, method: req.method, path: req.url, headers: h }, (r) => { const out = { ...r.headers }; const c = [r.headers['set-cookie'] ?? []].flat().filter((x) => x.startsWith('omira_visitor=')); delete out['set-cookie']; res.writeHead(r.statusCode ?? 502, c.length ? { ...out, 'set-cookie': c } : out); r.pipe(res) })
    on.on('error', () => { if (!res.headersSent) { res.writeHead(502, { 'content-type': 'application/json' }); res.end('{"error":{"code":"away","message":"The form is not answering right now. Try again in a minute."}}') } else res.destroy() }); req.on('aborted', () => on.destroy()); req.pipe(on)
  })
  server.on('error', (e: any) => { console.error('forms door', e.code ?? e.message); server = null }); server.listen(doorPort(), '127.0.0.1'); return server
}
export const closeDoor = () => { server?.close(); server?.closeAllConnections?.(); server = null }

type Link = { on: boolean; url: string | null; pid: number | null; since: string | null }
const OFF: Link = { on: false, url: null, pid: null, since: null }
export const formsLink = (): Link => setting<Link>('forms_link', OFF) ?? OFF
const tool = () => [join(config.home, 'tools/cloudflared.exe'), join(homedir(), 'icL Design Studio Data/tools/cloudflared.exe')].find(existsSync)
/** True only when that process is the tunnel this app opened, so no other program is ever stopped. */
const ours = (pid: number | null) => new Promise<boolean>((done) => { if (!pid) return done(false); execFile('powershell.exe', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}").CommandLine`], { windowsHide: true, timeout: 20_000 }, (_e, out) => done(/cloudflared/i.test(out) && out.includes(`127.0.0.1:${doorPort()}`))) })
let busy: Promise<Link> | null = null
export async function linkOn(): Promise<Link> {
  return (busy ??= (async () => {
    if (config.publicUrl) throw new AppError(409, 'tunnel', `Forms already use ${config.publicUrl}. No temporary link is needed.`)
    const was = formsLink(); if (was.url && (await ours(was.pid))) return was
    const exe = tool(); if (!exe) throw new AppError(503, 'tunnel', 'The program that makes the link is missing. Ask Claude to put cloudflared.exe back.')
    openDoor(); const log = join(config.home, 'logs/forms-link.log'); rmSync(log, { force: true })
    const p = spawn(exe, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${doorPort()}`, '--logfile', log], { detached: true, stdio: 'ignore', windowsHide: true }); let dead = false; p.on('error', () => { dead = true }); p.on('exit', () => { dead = true }); p.unref(); let url: string | null = null
    for (let i = 0; i < 80 && !url && !dead; i++) { await new Promise((r) => setTimeout(r, 500)); try { url = /https:\/\/[a-z0-9]+(?:-[a-z0-9]+)+\.trycloudflare\.com/.exec(readFileSync(log, 'utf8'))?.[0] ?? null } catch { url = null } }
    if (!url) { if (!dead) p.kill(); throw new AppError(503, 'tunnel', 'No link came back. Check the internet connection and try again.') }
    const l = { on: true, url, pid: p.pid ?? null, since: new Date().toISOString() }; saveSetting('forms_link', l); return l
  })().finally(() => { busy = null }))
}
export async function linkOff() { const l = formsLink(); if (await ours(l.pid)) try { process.kill(l.pid!) } catch { /* It had already stopped. */ } saveSetting('forms_link', OFF); return OFF }
/** Brings the link back after the computer was off. The free address is a new one each time, so the admins are told. */
export async function keepLink() { const l = formsLink(); if (config.publicUrl) { if (l.on) saveSetting('forms_link', OFF); return } if (!l.on || (await ours(l.pid))) return; const n = await linkOn(); if (n.url !== l.url) notify(all("SELECT id FROM users WHERE role IN ('owner','admin') AND status='active'").map((u) => u.id), { title: 'Your form link changed', body: 'The old link stopped when the computer was off. Open the form and copy the new one.', link: '/forms', kind: 'people' }) }
