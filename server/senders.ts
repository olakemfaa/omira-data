// The mailboxes messages go out from. Everybody who calls or books meetings can connect their own; an admin can connect one for
// everybody who has none. The app finds the mail server from the address, signs in once to check it, and keeps the password sealed.
import { lookup, resolveMx } from 'node:dns/promises'
import { createTransport } from 'nodemailer'
import { z } from 'zod'
import { AppError, config, log, redact, seal, unseal } from './config.ts'
import { all, now, one, run, saveSetting, setting } from './db.ts'
import { level, type Actor } from './auth.ts'
import { setterIds } from './sales.ts'
import { company } from './chase.ts'
import { type Route } from './http.ts'
import { admins, notify } from './notify.ts'
import { today } from './time.ts'
import { inIcl } from './workspace-db.ts'

export const own = (k: string) => (inIcl() ? `${k}_icl` : k), biz = () => (inIcl() ? 'icl' : 'omira')
export type Account = { host: string; port: number; user: string; pass: string; from: string; name: string; address: string; at: string; ok?: string; userId?: string; error?: string | null }
const line = (s: unknown, n = 200) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, n)

export const teamAccount = () => setting<Account | null>(own('mail_account'), null)
const mineOf = (userId?: string | null): Account | null => { const r = userId ? one("SELECT m.* FROM mail_accounts m JOIN users u ON u.id=m.user_id AND u.status='active' WHERE m.user_id=? AND m.workspace=?", userId, biz()) : null; return r ? { host: r.host, port: r.port, user: r.login, pass: r.pass, from: r.from_addr, name: r.name, address: '', at: r.at, userId: r.user_id, error: r.error } : null }
/** Their own mailbox, or else the one for everybody. */
export const accountOf = (userId?: string | null) => mineOf(userId) ?? teamAccount()
export const canEmail = (userId?: string | null) => !!accountOf(userId)
export const anyAccount = () => !!teamAccount() || !!one("SELECT 1 x FROM mail_accounts m JOIN users u ON u.id=m.user_id AND u.status='active' WHERE m.workspace=? LIMIT 1", biz())
/** The business address under emails to somebody who did not ask for them. It can be left empty. */
export const mailAddress = () => teamAccount()?.address || String(setting<any>(own('outbox_rules'), {})?.address ?? '').trim()
export const ownMailboxes = () => new Set([...all('SELECT lower(from_addr) e FROM mail_accounts').map((r) => r.e as string), ...(teamAccount() ? [teamAccount()!.from.toLowerCase()] : [])])

// ---------- which mail server belongs to an address ----------
export type Way = { key: string; name: string; host: string; port: number; blocked?: string }
const WAYS: (Way & { at?: RegExp; mx: RegExp })[] = [
  { key: 'gmail', name: 'Gmail', host: 'smtp.gmail.com', port: 465, at: /^(gmail|googlemail)\.com$/, mx: /(^|\.)(google|googlemail)\.com$/ },
  { key: 'namecheap', name: 'Namecheap Private Email', host: 'mail.privateemail.com', port: 465, mx: /(^|\.)privateemail\.com$/ },
  { key: 'outlook', name: 'Outlook', host: '', port: 587, at: /^(outlook|hotmail|live|msn)\.[a-z.]+$/, mx: /^$/, blocked: 'Outlook, Hotmail and Live addresses do not let other apps send with a password. Use a Gmail address or your business address.' },
  { key: 'microsoft', name: 'Microsoft 365', host: 'smtp.office365.com', port: 587, mx: /\.protection\.outlook\.com$/ },
  { key: 'yahoo', name: 'Yahoo', host: 'smtp.mail.yahoo.com', port: 465, at: /^(yahoo\.[a-z.]+|ymail\.com|rocketmail\.com)$/, mx: /\.yahoodns\.net$/ },
  { key: 'icloud', name: 'iCloud', host: 'smtp.mail.me.com', port: 587, at: /^(icloud|me|mac)\.com$/, mx: /\.mail\.icloud\.com$/ },
  { key: 'zoho', name: 'Zoho Mail', host: 'smtppro.zoho.com', port: 465, mx: /(^|\.)zoho\.com$/ },
  { key: 'hostinger', name: 'Hostinger', host: 'smtp.hostinger.com', port: 465, mx: /(^|\.)hostinger\.com$/ },
  { key: 'titan', name: 'Titan', host: 'smtp.titan.email', port: 465, mx: /(^|\.)titan\.email$/ },
  { key: 'godaddy', name: 'GoDaddy', host: 'smtpout.secureserver.net', port: 465, mx: /(^|\.)secureserver\.net$/ },
]
/** Tests put a pretend answer here. */
export const dns = { mx: async (d: string): Promise<string[]> => { if (config.test) return []; const L = await Promise.race([resolveMx(d), new Promise<never>((_, no) => setTimeout(() => no(new Error('slow')), 5000).unref())]); return L.sort((x, y) => x.priority - y.priority).map((x) => x.exchange.toLowerCase().replace(/\.$/, '')) } }
export async function findWay(email: string): Promise<Way> {
  const d = email.split('@')[1]?.trim().toLowerCase() ?? '', plain = ({ key, name, host, port, blocked }: Way): Way => ({ key, name, host, port, ...(blocked ? { blocked } : {}) }), known = WAYS.find((w) => w.at?.test(d)); if (known) return plain(known)
  let mx: string[] = []; try { mx = await dns.mx(d) } catch { /* the address has no mail server we can see */ }
  const w = WAYS.find((x) => mx.some((h) => x.mx.test(h))); if (w) return plain(w.key === 'gmail' ? { ...w, name: 'Google Workspace' } : w)
  return { key: 'other', name: '', host: d ? `mail.${d}` : '', port: 465 }
}

// ---------- signing in and sending ----------
const INSIDE = /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1?$|f[cd]|fe80|::ffff:)/i
const open = (a: { host: string; port: number; user: string }, pass: string, ms = 30_000) => createTransport({ host: a.host, port: a.port, secure: a.port === 465, requireTLS: a.port !== 465 && !config.test, auth: { user: a.user, pass }, connectionTimeout: 12_000, greetingTimeout: 12_000, socketTimeout: ms })
const REFUSED: Record<string, string> = { gmail: 'Gmail did not accept that. Use the 16-letter app password, not the password you sign in with.', yahoo: 'Yahoo did not accept that. Use an app password from your Yahoo account security page.', icloud: 'iCloud did not accept that. Use an app-specific password from account.apple.com.', microsoft: 'Microsoft did not accept that. Your Microsoft 365 admin has to allow "Authenticated SMTP" for this mailbox first.' }
async function signIn(b: { email: string; password?: string; host?: string; port?: number }, was: Account | null) {
  const email = b.email.toLowerCase(), way = b.host ? { ...(await findWay(email)), host: b.host, port: b.port ?? 465 } : await findWay(email); if (way.blocked) throw new AppError(422, 'mail', way.blocked)
  if (!config.test) { if (/^(localhost|.*\.local|.*\.internal|[\d.]+)$/.test(way.host)) throw new AppError(422, 'host', 'Write the name of the outgoing mail server, such as mail.privateemail.com.'); let address = ''; try { address = (await lookup(way.host)).address } catch { throw new AppError(422, 'host', way.key === 'other' ? `We could not find the mail server "${way.host}". Ask whoever set up this email for the outgoing (SMTP) server.` : 'The email server could not be found. Try again in a minute.') } if (INSIDE.test(address)) throw new AppError(422, 'host', 'That is not a mail server on the internet.') }
  // Google shows an app password in four groups of letters. The spaces are not part of it.
  let pass = b.password ?? ''; if (way.key === 'gmail' && way.host === 'smtp.gmail.com' && pass) { pass = pass.replace(/\s+/g, ''); if (!/^[a-z]{16}$/i.test(pass)) throw new AppError(422, 'password', 'That is not a Gmail app password. It has 16 letters, and you make it on the Google page in step 2.') }
  if (!pass && was && was.host === way.host && was.user === email) pass = unseal(was.pass); if (!pass) throw new AppError(422, 'password', 'Enter the password of this mailbox.')
  // Some servers and networks only let one of the two usual ports through.
  const ports = [way.port, ...(way.port === 465 ? [587] : way.port === 587 ? [465] : [])]; let last: any = null
  for (const port of ports) { const t = open({ host: way.host, port, user: email }, pass, 20_000); try { await t.verify(); return { host: way.host, port, user: email, from: email, pass: seal(pass) } } catch (e: any) { last = e; if (e?.code === 'EAUTH') break } finally { t.close() } }
  log('warn', 'a mailbox could not be connected', { host: way.host, code: last?.code, error: redact(String(last?.message ?? '')).slice(0, 200) })
  throw new AppError(422, 'mail', last?.code === 'EAUTH' ? REFUSED[way.key] ?? 'The mail server did not accept that address and password.' : `${way.name || way.host} could not be reached. Check the address${way.key === 'other' ? ' and the server name' : ''}, or try again in a few minutes.`)
}
export function why(e: any, a: Account | null): string {
  const t = String(e?.response ?? e?.message ?? e); log('warn', 'an email was not sent', { code: e?.code, error: redact(t).slice(0, 300) })
  if (e?.code === 'EAUTH') return a?.userId ? 'Your mailbox did not accept its password any more. Connect your email again.' : 'The email account did not accept the password. An admin can enter it again on Connections.'
  if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ENOTFOUND'].includes(e?.code)) return 'The email server could not be reached. Try again in a few minutes.'
  if (e?.code === 'EENVELOPE' || /^5\d\d/.test(t)) return `The email server refused this address (${line(t, 140)}).`
  return `The email could not be sent (${line(t, 140)}).`
}
/** Sends one email. When the password stopped working, whoever can fix it is told once a day. */
export const pdf=z.object({name:z.string().max(160).regex(/\.pdf$/i),data:z.string().max(6990508).regex(/^JVBERi0[A-Za-z0-9+/]*={0,2}$/)})
export type PDF=z.infer<typeof pdf>
export async function post(a: Account, m: { to: string; subject: string; text: string; who?: string; stop?: string; pdf?:PDF; reply?:string }): Promise<string> {
  const t = open(a, unseal(a.pass)); try {
    const r = await t.sendMail({ ...(m.reply?{inReplyTo:m.reply,references:[m.reply]}:{}), ...(m.pdf?{attachments:[{filename:m.pdf.name.replace(/[^a-zA-Z0-9. _-]/g,'_'),content:Buffer.from(m.pdf.data,'base64'),contentType:'application/pdf'}]}:{}), from: { name: line(m.who && !a.userId ? `${m.who}, ${a.name}` : a.name, 90), address: a.from }, to: m.to, subject: line(m.subject, 250), text: m.text, ...(m.stop ? { headers: { 'List-Unsubscribe': `<${m.stop}>` } } : {}) })
    if (a.userId && a.error) run('UPDATE mail_accounts SET error=NULL WHERE user_id=? AND workspace=?', a.userId, biz()); return String(r.messageId ?? '')
  } catch (e: any) {
    if (e?.code === 'EAUTH') { if (a.userId) run("UPDATE mail_accounts SET error='The password stopped working' WHERE user_id=? AND workspace=?", a.userId, biz()); notify(a.userId ?? admins(), { title: a.userId ? 'Connect your email again' : 'The email account needs its password again', body: a.userId ? `${a.from} did not accept its password any more, so your emails cannot go out.` : 'Emails after calls and meetings cannot go out until it is entered.', link: a.userId ? '/me' : '/admin/connections', kind: 'system', once: `mailauth:${a.userId ?? 'team'}:${today()}` }) }
    throw e
  } finally { t.close() }
}

// ---------- the routes ----------
export const maySend = (a: Actor) => level(a, 'calls') >= 1 || level(a, 'meetings') >= 1 || level(a, 'dialer') >= 3 || level(a, 'outbox') >= 1 || level(a, 'shortlists') >= 3
const first = (n: string) => n.trim().split(/\s+/)[0] || n
/** Emails that would have gone by themselves wait for a person again when the mailbox behind them is gone. */
const holdBack = () => { for (const { user_id } of all("SELECT DISTINCT user_id FROM outbox WHERE state='waiting' AND workspace=?", biz())) if (!canEmail(user_id)) run("UPDATE outbox SET state='draft', auto=0, send_at=NULL WHERE state='waiting' AND user_id=? AND workspace=?", user_id, biz()) }
/** Somebody who leaves takes nothing along: their mailbox password is deleted. */
export const forgetMailbox = (userId: string) => { run('DELETE FROM mail_accounts WHERE user_id=?', userId); run("UPDATE outbox SET state='skipped', error='They no longer work here' WHERE state='waiting' AND user_id=?", userId) }

export function mailboxRoutes(route: Route, texts: () => Promise<boolean>) {
  const Host = z.string().trim().toLowerCase().regex(/^[a-z0-9.-]{3,200}$/, 'Write the outgoing mail server, such as mail.privateemail.com.').optional(), Port = z.number().int().refine((p) => [465, 587, 2525].includes(p) || config.test, 'Use port 465 or 587.').optional()
  const Box = z.object({ email: z.string().trim().pipe(z.email('Write your complete email address.').max(254)), password: z.string().max(300).optional(), name: z.string().trim().min(2, 'Write the name people see.').max(80), host: Host, port: Port }), need = (a: Actor) => { if (!maySend(a)) throw new AppError(403, 'not_allowed', 'You do not send emails from the app, so there is nothing to connect.') }
  const view = (a: Actor) => { const m = mineOf(a.userId), t = teamAccount(), address = !!mailAddress(); return { may: maySend(a), mine: m ? { from: m.from, name: m.name, at: m.at, error: m.error ?? null, host: m.host, port: m.port } : null, team: t ? { from: t.from, name: t.name } : null, ready: !!(m ?? t), from: (m ?? t)?.from ?? null, address, usual: `${first(a.name)}, ${company()}`, company: company(), admin: level(a, 'connections') >= 4 } }
  route('GET', '/api/my-email', {}, (a) => view(a))
  route('POST', '/api/my-email/find', { quiet: true, limit: 60, body: z.object({ email: z.string().trim().max(254) }) }, async (a, q) => { need(a); if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(q.body.email)) return null; return findWay(q.body.email) })
  route('PUT', '/api/my-email', { limit: 10, about: 'Connected their own email', kind: 'sales', body: Box }, async (a, q) => {
    need(a); const x = await signIn(q.body, mineOf(a.userId)); run('INSERT INTO mail_accounts (user_id,workspace,host,port,login,pass,from_addr,name,at,error) VALUES (?,?,?,?,?,?,?,?,?,NULL) ON CONFLICT(user_id,workspace) DO UPDATE SET host=excluded.host, port=excluded.port, login=excluded.login, pass=excluded.pass, from_addr=excluded.from_addr, name=excluded.name, at=excluded.at, error=NULL', a.userId, biz(), x.host, x.port, x.user, x.pass, x.from, line(q.body.name, 80), now()); q.note({ detail: { from: x.from } }); return view(a)
  })
  route('DELETE', '/api/my-email', { about: 'Disconnected their own email', kind: 'sales' }, (a) => { run('DELETE FROM mail_accounts WHERE user_id=? AND workspace=?', a.userId, biz()); holdBack(); return view(a) })
  const test = async (a: Actor, x: Account | null) => { if (!x) throw new AppError(409, 'no_mail', 'Connect an email first.'); try { await post(x, { to: a.email, subject: `Test from ${x.name}`, text: 'This is a test from OMIRA DATA. Emails after booked meetings and missed calls will come from this address.' }) } catch (e) { throw new AppError(502, 'not_sent', why(e, x)) } return { to: a.email } }
  route('POST', '/api/my-email/test', { limit: 5, about: 'Sent a test email to themselves', kind: 'sales' }, (a) => { need(a); return test(a, mineOf(a.userId)) })

  // One mailbox for everybody who did not connect their own.
  const all1 = () => { const x = teamAccount(); return x ? { connected: true, host: x.host, port: x.port, user: x.user, from: x.from, name: x.name, address: x.address, ok: x.ok ?? null } : { connected: false, name: company() } }
  route('GET', '/api/mail-account', { needs: ['connections', 2] }, async () => ({ ...all1(), texts: await texts() }))
  route('PUT', '/api/mail-account', { needs: ['connections', 4], limit: 10, about: 'Connected the email account', kind: 'admin', body: Box.extend({ address: z.string().trim().max(200).optional() }) }, async (_a, q) => { const x = await signIn(q.body, teamAccount()); saveSetting(own('mail_account'), { ...x, name: q.body.name, address: line(q.body.address ?? teamAccount()?.address ?? ''), at: now(), ok: now() }); q.note({ detail: { host: x.host, from: x.from } }); return all1() })
  route('DELETE', '/api/mail-account', { needs: ['connections', 4], about: 'Disconnected the email account', kind: 'admin' }, () => { const at = mailAddress(); saveSetting(own('mail_account'), null); saveSetting(own('outbox_rules'), { ...setting<any>(own('outbox_rules'), {}), address: at, ...(anyAccount() ? {} : { missed_auto: false }) }); holdBack() })
  route('POST', '/api/mail-account/test', { needs: ['connections', 4], limit: 5, about: 'Sent a test email to themselves', kind: 'admin' }, (a) => test(a, teamAccount()))

  // Who sends from which mailbox, for whoever leads the calling.
  route('GET', '/api/mail-accounts', { needs: ['outbox', 3] }, () => {
    const since = new Date(Date.now() - 30 * 864e5).toISOString(), t = teamAccount(), sent = new Map(all("SELECT user_id, COUNT(*) n, MAX(sent_at) last FROM outbox WHERE workspace=? AND channel='email' AND state='sent' AND sent_at>? GROUP BY user_id", biz(), since).map((r) => [r.user_id, r]))
    const callers = setterIds(), box = new Map(all('SELECT user_id, from_addr, at, error FROM mail_accounts WHERE workspace=?', biz()).map((r) => [r.user_id, r])), people = all("SELECT id, name FROM users WHERE status='active' ORDER BY name").filter((u) => box.has(u.id) || sent.has(u.id) || callers.has(u.id))
    return { team: t?.from ?? null, rows: people.map((u) => ({ id: u.id, name: u.name, from: box.get(u.id)?.from_addr ?? null, at: box.get(u.id)?.at ?? null, error: box.get(u.id)?.error ?? null, sent: sent.get(u.id)?.n ?? 0, last: sent.get(u.id)?.last ?? null })) }
  })
  route('DELETE', '/api/mail-accounts/:id', { needs: ['connections', 4], about: "Disconnected somebody's email", kind: 'admin' }, (_a, q) => { const u = one('SELECT name FROM users WHERE id=?', q.params.id!); run('DELETE FROM mail_accounts WHERE user_id=? AND workspace=?', q.params.id!, biz()); holdBack(); q.note({ target: u?.name }) })
}
