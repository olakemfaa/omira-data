#!/usr/bin/env node
// OMIRA DATA production health probe for the automated monitoring pipeline.
// Reads Coolify app status, the live site, and the app's own health heartbeat from the logs,
// then prints a single JSON verdict plus a short human summary. It changes nothing.
//
//   node ops/monitor.mjs
//
// Exit code: 0 = HEALTHY, 1 = DEGRADED, 2 = DOWN (so a caller can branch on it too).

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
const exec = promisify(execFile)

const COOLIFY = 'https://coolify.omiradata.com/api/v1'
const APP = 'nwiorpcyzmmztdaaxdooxqe6' // the OMIRA DATA application in Coolify
const SITE = 'https://omiradata.com'
// The Coolify token is injected by the environment proxy, so a placeholder bearer is enough from inside it.
const HEAD = { Authorization: 'Bearer x', accept: 'application/json' }

// Use curl, which is already set up for this environment's egress proxy and CA (Node's fetch is not,
// so it cannot reach the Coolify API through the token-injecting proxy).
async function tryFetch(url, opts = {}, ms = 15000) {
  const args = ['-sS', '-m', String(Math.ceil(ms / 1000)), '-w', '\n%{http_code}']
  for (const [k, v] of Object.entries(opts.headers ?? {})) args.push('-H', `${k}: ${v}`)
  args.push(url)
  const split = (s) => { const i = s.lastIndexOf('\n'); return i < 0 ? { body: s, status: 0 } : { body: s.slice(0, i), status: Number(s.slice(i + 1).trim()) || 0 } }
  try { const { stdout } = await exec('curl', args, { maxBuffer: 16e6 }); const { body, status } = split(stdout); return { ok: status >= 200 && status < 400, status, body } }
  catch (e) { const { body, status } = split(String(e?.stdout ?? '')); return { ok: false, status, body, error: String(e?.stderr ?? e?.message ?? e).slice(0, 200) } }
}

async function coolifyStatus() {
  const r = await tryFetch(`${COOLIFY}/applications/${APP}`, { headers: HEAD })
  if (!r.ok) return { reached: false, status: r.status, error: r.error }
  try { const j = JSON.parse(r.body); return { reached: true, state: j.status ?? 'unknown' } } catch { return { reached: false, status: r.status, error: 'bad json' } }
}

async function siteHealth() {
  const [root, health] = await Promise.all([tryFetch(SITE + '/', {}, 12000), tryFetch(SITE + '/api/health', {}, 12000)])
  let dbOk = null
  try { dbOk = JSON.parse(health.body)?.ok === true } catch { /* not json */ }
  return { rootStatus: root.status, healthStatus: health.status, dbOk }
}

async function logsSnapshot() {
  const r = await tryFetch(`${COOLIFY}/applications/${APP}/logs?lines=400`, { headers: HEAD })
  if (!r.ok) return { reached: false }
  let text = r.body
  try { const j = JSON.parse(r.body); text = typeof j.logs === 'string' ? j.logs : JSON.stringify(j) } catch { /* plain text */ }
  const lines = text.split(/\r?\n/)
  // Newest health heartbeat the app emitted.
  let health = null
  for (let i = lines.length - 1; i >= 0; i--) { if (/"msg":"health"/.test(lines[i])) { try { health = JSON.parse(lines[i]) } catch { /* ignore */ } break } }
  const hit = (re) => lines.filter((l) => re.test(l)).length
  return {
    reached: true,
    health,
    diskFull: hit(/disk is full|no space left|SQLITE_FULL/i),
    blocked: hit(/"msg":"the server was blocked"/),
    errors: hit(/"level":"error"/),
    selfHeal: hit(/"msg":"disk self-heal"/),
  }
}

const [cool, site, logs] = await Promise.all([coolifyStatus(), siteHealth(), logsSnapshot()])

const evidence = []
let verdict = 'HEALTHY'
const down = () => (verdict = 'DOWN')
const degrade = () => { if (verdict !== 'DOWN') verdict = 'DEGRADED' }

// Site reachability is the strongest signal.
if (site.rootStatus === 0 && site.healthStatus === 0) { down(); evidence.push('The site did not respond at all.') }
else if (site.healthStatus >= 500 || site.rootStatus >= 500) { down(); evidence.push(`The site returned ${site.healthStatus || site.rootStatus} (server error / 503).`) }
else if (site.dbOk === false) { down(); evidence.push('The health endpoint says the database is not answering.') }

if (cool.reached && cool.state && !/running:healthy/.test(cool.state)) {
  if (/exited|stopped|unhealthy|degraded/.test(cool.state)) degrade()
  evidence.push(`Coolify reports the app is "${cool.state}".`)
}
if (!cool.reached) evidence.push('Could not reach the Coolify API (token/network).')

if (logs.reached) {
  if (logs.diskFull) { degrade(); evidence.push(`${logs.diskFull} disk-full error(s) in recent logs.`) }
  if (logs.blocked >= 10) { degrade(); evidence.push(`The event loop was blocked ${logs.blocked} times recently (slow queries) — more than the occasional sync spike.`) }
  if (logs.errors >= 10) { degrade(); evidence.push(`${logs.errors} error log lines recently.`) }
  if (logs.health) {
    if (logs.health.diskFreePct >= 0 && logs.health.diskFreePct < 12) { degrade(); evidence.push(`Disk only ${logs.health.diskFreePct}% free.`) }
    if (logs.health.errors1h >= 5) { degrade(); evidence.push(`${logs.health.errors1h} server errors in the last hour.`) }
    if (logs.health.jobsFailing >= 3) { degrade(); evidence.push(`${logs.health.jobsFailing} background jobs failing.`) }
  }
}

// Recommended safe recovery actions for a monitor to consider (infra only — never a code change).
const recommend = []
if (verdict !== 'HEALTHY') {
  if (cool.reached && /unhealthy|exited|stopped/.test(cool.state || '')) recommend.push('Restart/redeploy the app in Coolify, then re-check.')
  if (logs.diskFull || (logs.health && logs.health.diskFreePct >= 0 && logs.health.diskFreePct < 12)) recommend.push('Disk is tight — the app self-heals every 5 min; confirm free space recovered, else prune on the VPS.')
  if (verdict === 'DOWN' && site.healthStatus >= 500) recommend.push('A 503 usually means the container is starting or crash-looping — redeploy and watch it reach running:healthy.')
  if (!recommend.length) recommend.push('Diagnose from the Coolify logs; if it needs a code change, prepare a fix for approval rather than deploying automatically.')
}

const report = { at: new Date().toISOString(), verdict, coolify: cool, site, logs: { ...logs, health: logs.health ?? null }, evidence, recommend }
console.log(JSON.stringify(report, null, 2))
console.log('\n' + `VERDICT: ${verdict}` + (evidence.length ? '\n- ' + evidence.join('\n- ') : '  (everything looks good)'))
process.exit(verdict === 'DOWN' ? 2 : verdict === 'DEGRADED' ? 1 : 0)
