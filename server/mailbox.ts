// Asks a business's mail server whether an address exists, the way a sender would, and leaves before anything is sent.
// Nothing is ever delivered. A server that says yes to every address ("accepts any address") proves nothing, and is reported that way.
import { connect, type Socket } from 'node:net'
import { resolveMx } from 'node:dns/promises'
import type { CheckKey } from './trust.ts'

export type Talk = { codes: Record<string, [number, string]>; error?: string }
type Opts = { helo: string; from: string; ms: number }
const BAD = /(user|mailbox|recipient|address|account)[^.]{0,40}(unknown|not found|does ?n[o']t exist|no such|invalid|unavailable|disabled|not valid|rejected|inactive)|no such (user|mailbox|recipient)|5\.1\.1\b|5\.1\.10\b|5\.2\.1\b|unknown (user|recipient)|recipient not found|not a valid/i
const BLOCKED = /block|blacklist|spamhaus|listed|policy|reputation|not allowed|denied|refused|rbl|abuse|too many|rate|try again|greylist|temporar/i

/** Reads the server's answers line by line. An answer can take several lines, like "250-..." then "250 ...". */
function reader(sock: Socket) {
  let buf = '', wait: ((v: [number, string]) => void) | null = null, fail: ((e: Error) => void) | null = null, lines: string[] = [], closed = false; const ready: [number, string][] = []
  sock.on('data', (d) => { buf += d.toString('latin1'); if (buf.length > 64_000) buf = buf.slice(-8000); let i: number; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); lines.push(line); if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) { const a: [number, string] = [Number(line.slice(0, 3)), lines.join(' ').slice(0, 300)]; lines = []; if (wait) { const w = wait; wait = null; fail = null; w(a) } else ready.push(a) } } })
  sock.on('close', () => { closed = true; if (fail) { const f = fail; wait = null; fail = null; f(new Error('closed')) } })
  return (ms: number) => new Promise<[number, string]>((ok, no) => { const r = ready.shift(); if (r) { ok(r); return } if (closed) { no(new Error('closed')); return } const t = setTimeout(() => { wait = null; fail = null; no(new Error('slow')) }, ms); wait = (v) => { clearTimeout(t); ok(v) }; fail = (e) => { clearTimeout(t); no(e) } })
}
/** One conversation with one mail server: hello, who it is from, then each address in turn, then goodbye. */
export function smtpAsk(host: string, port: number, emails: string[], o: Opts): Promise<Talk> {
  return new Promise((done) => {
    const codes: Talk['codes'] = {}; let ended = false; const sock = connect({ host, port }), end = (error?: string) => { if (ended) return; ended = true; clearTimeout(all); try { sock.write('QUIT\r\n') } catch { /* gone */ } sock.destroy(); done({ codes, ...(error ? { error } : {}) }) }, all = setTimeout(() => end('slow'), o.ms), next = reader(sock), say = async (line: string) => { sock.write(line + '\r\n'); return next(12_000) }
    sock.setNoDelay(true); sock.on('error', (e: any) => end(String(e?.code ?? e?.message ?? 'error')))
    sock.on('connect', async () => {
      try {
        const hi = await next(15_000); if (hi[0] !== 220) return end(`greeting ${hi[0]}`)
        let h = await say(`EHLO ${o.helo}`); if (h[0] !== 250) h = await say(`HELO ${o.helo}`); if (h[0] !== 250) return end(`hello ${h[0]}`)
        const f = await say(`MAIL FROM:<${o.from}>`); if (f[0] !== 250) return end(`from ${f[0]} ${f[1]}`)
        for (const e of emails) { if (ended) return; codes[e] = await say(`RCPT TO:<${e}>`); if (codes[e][0] === 421) return end('closed') }
        end()
      } catch (e: any) { end(String(e?.message ?? e)) }
    })
  })
}
/** What one answer means for that address. */
export function meaning(c: [number, string] | undefined): CheckKey {
  if (!c) return 'unknown'; const [n, t] = c
  if (n === 250 || n === 251) return 'ok'
  if (n >= 500 && BAD.test(t) && !BLOCKED.test(t.replace(/5\.1\.1|5\.1\.10/g, ''))) return 'bad'
  return 'unknown' // a plain 550 can be the server's own rule about who may ask, not a missing mailbox
}
const mxCache = new Map<string, Promise<string[]>>()
/** The mail servers of a domain, best first. None means it cannot get email at all. */
export const mxOf = (d: string) => { let p = mxCache.get(d); if (!p) { p = resolveMx(d).then((l) => l.sort((a, b) => a.priority - b.priority).map((x) => x.exchange).filter(Boolean), (e) => (/ENOTFOUND|ENODATA/.test(e.code ?? '') ? [] : ['?'])); mxCache.set(d, p); if (mxCache.size > 20_000) mxCache.delete(mxCache.keys().next().value!) } return p }
export type DomainResult = { any: boolean | null; res: Record<string, CheckKey>; why?: string }
const rand = () => `zq${Math.random().toString(36).slice(2, 10)}x`
/** Checks a few addresses at one domain. A made-up address is asked too: if it is accepted, the server takes anything. */
export async function checkDomain(domain: string, emails: string[], o: Opts & { port?: number; hosts?: string[] }): Promise<DomainResult> {
  const res: Record<string, CheckKey> = {}, hosts = o.hosts ?? (await mxOf(domain)); if (!hosts.length) { for (const e of emails) res[e] = 'bad'; return { any: false, res, why: 'no mail server' } } if (hosts[0] === '?') { for (const e of emails) res[e] = 'unknown'; return { any: null, res, why: 'mail lookup failed' } }
  const fake = `${rand()}@${domain}`; let why = ''
  for (const host of hosts.slice(0, 2)) {
    const t = await smtpAsk(host, o.port ?? 25, [...emails, fake], o); if (t.error && !Object.keys(t.codes).length) { why = t.error; continue }
    // Only a clear "no such mailbox" for the made-up address makes a yes mean anything. A late, missing or unclear answer leaves every yes unknown.
    const control = meaning(t.codes[fake]), any = control === 'ok' ? true : control === 'bad' ? false : null
    for (const e of emails) { const m = meaning(t.codes[e]); res[e] = m === 'ok' ? (any === false ? 'ok' : any ? 'any' : 'unknown') : m } return { any, res, ...(t.error ? { why: t.error } : {}) }
  }
  for (const e of emails) res[e] = 'unknown'; return { any: null, res, why }
}
/** Some servers cannot reach other mail servers at all, because the hosting company closes that door. This finds out. */
export async function canTalk(host = 'gmail-smtp-in.l.google.com', port = 25, ms = 12_000) { const t = await smtpAsk(host, port, [], { helo: 'omiradata.com', from: 'check@omiradata.com', ms }); return !t.error }
