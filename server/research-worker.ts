// Counts what each industry has in the two nationwide directories that the lead scraper already saved on this computer.
// One state at a time, in a process of its own, at a low priority, and it never downloads anything.
import { existsSync, mkdirSync } from 'node:fs'
import { setPriority } from 'node:os'
import { join } from 'node:path'
import { industryOf, kindsFor } from './industries.ts'
import type { Kind } from './kinds.ts'

export type Count = { kind: string; label: string; n: number; phones: number; sites: number; emails: number }
export type Ask = { cache: string; state: string; kinds: Kind[]; /** Every other category too. */ rest: boolean; memory: number; threads: number }
const q1 = (s: string) => `'${s.replace(/'/g, "''")}'`, SOCIAL = 'facebook|instagram|linkedin|twitter|youtube|tiktok|yelp|linktr', WORD = (n: string) => `(^|[^a-z0-9])(${n})([^a-z0-9]|$)`
/** DuckDB cannot look ahead or behind. Those patterns only ever take a few names away, so here they are left out. */
const simple = (s?: string) => (s && !/\(\?[<!=]/.test(s) ? s : null)
let duck: any = null
async function open(t: Ask) { if (!duck) { const { DuckDBInstance } = await import('@duckdb/node-api'), tmp = join(t.cache, 'tmp', 'research'); mkdirSync(tmp, { recursive: true }); duck = await DuckDBInstance.create(':memory:', { threads: String(t.threads), memory_limit: `${t.memory}MB`, temp_directory: tmp }) } const c = await duck.connect(); await c.run('SET enable_progress_bar=false; SET preserve_insertion_order=false'); return c }

/** Null when the directories of this state are not on this computer. */
export async function countState(t: Ask): Promise<Count[] | null> {
  const map = join(t.cache, `map_${t.state}.parquet`), fsq = join(t.cache, `fsq_${t.state}.parquet`); if (!existsSync(map) || !existsSync(fsq)) return null
  const c = await open(t), rows = async (s: string) => (await c.runAndReadAll(s)).getRowObjectsJson() as any[], f = (p: string) => q1(p.replace(/\\/g, '/'))
  try {
    // A business is one phone number. Without a phone it is its name and ZIP code. So one that is in both directories counts once.
    const mail = (x: string) => `CASE WHEN ${x} LIKE '%_@_%.__%' AND NOT regexp_matches(lower(${x}), 'example\\.|sentry|wixpress|noreply|no-reply') THEN lower(trim(${x})) END`, site = (x: string) => `COALESCE(${x}<>'' AND NOT regexp_matches(lower(${x}),'${SOCIAL}'),false)`
    await c.run(`CREATE OR REPLACE TEMP TABLE a AS SELECT *, CASE WHEN length(ph)=10 THEN ph ELSE nm||COALESCE(zip,'') END AS key FROM (
      SELECT lower(name) ln, cat c1, NULL::VARCHAR[] c2, right(regexp_replace(COALESCE(phones[1],''),'[^0-9]','','g'),10) ph, regexp_replace(lower(name),'[^a-z0-9]','','g') nm, left(zip,5) zip, ${mail('emails[1]')} em, ${site('websites[1]')} web FROM ${f(map)} WHERE brand IS NULL AND name IS NOT NULL
      UNION ALL SELECT lower(name), NULL, list_distinct(list_transform(COALESCE(cats,[]), lambda x: regexp_replace(x,'^.* > ',''))), right(regexp_replace(COALESCE(tel,''),'[^0-9]','','g'),10), regexp_replace(lower(name),'[^a-z0-9]','','g'), left(zip,5), ${mail('email')}, ${site('website')} FROM ${f(fsq)} WHERE name IS NOT NULL)`)
    // The same name in a dozen ZIP codes of one state is a chain. Lists have no big corporations.
    await c.run(`DELETE FROM a WHERE nm='' OR nm IN (SELECT nm FROM a GROUP BY nm HAVING count(DISTINCT zip)>=12)`)
    const all = t.kinds.map((k) => k.name).join('|'); await c.run(`CREATE OR REPLACE TEMP TABLE b AS SELECT *, regexp_matches(ln, ${q1(WORD(all))}) hit FROM a`)
    const SUM = `count(DISTINCT key)::INT n, count(DISTINCT CASE WHEN length(ph)=10 THEN ph END)::INT phones, count(DISTINCT CASE WHEN web THEN key END)::INT sites, count(DISTINCT em)::INT emails`, out: Count[] = []
    const C1 = (await rows('SELECT DISTINCT c1 c FROM b WHERE c1 IS NOT NULL')).map((r) => r.c as string), C2 = (await rows('SELECT DISTINCT unnest(c2) c FROM b')).map((r) => r.c as string).filter(Boolean)
    for (const k of t.kinds) {
      const m = C1.filter((x) => (k.own ? new RegExp(k.cat ?? k.name, 'i').test(x.replace(/_/g, ' ')) : k.cats.includes(x))), l = C2.filter((x) => kindsFor(x, 'fsq', [k]).length), not = simple(k.not)
      const where = [`(hit AND regexp_matches(ln, ${q1(WORD(k.name))}))`, m.length ? `COALESCE(c1 IN (${m.map(q1).join(',')}),false)` : '', l.length ? `COALESCE(list_has_any(c2, [${l.map(q1).join(',')}]),false)` : ''].filter(Boolean).join(' OR ')
      const [r] = await rows(`SELECT ${SUM} FROM b WHERE (${where})${not ? ` AND NOT regexp_matches(ln, ${q1(WORD(not))})` : ''}`); out.push({ kind: k.own ? `own:${k.label}` : k.key, label: k.label, ...r })
    }
    if (t.rest) {
      const pairs: string[] = [], label = new Map<string, string>(), add = (x: string, from: 'map' | 'fsq') => { if (kindsFor(x, from).length) return; const i = industryOf(x); if (i) { label.set(i.key, i.label); pairs.push(`(${q1(from)},${q1(x)},${q1(i.key)})`) } }; C1.forEach((x) => add(x, 'map')); C2.forEach((x) => add(x, 'fsq'))
      if (pairs.length) for (const r of await rows(`WITH i(f,c,k) AS (VALUES ${pairs.join(',')}), x AS (SELECT k, key, ph, web, em FROM b JOIN i ON f='map' AND c=c1 UNION ALL SELECT k, key, ph, web, em FROM (SELECT key, ph, web, em, unnest(c2) u FROM b WHERE c2 IS NOT NULL) JOIN i ON f='fsq' AND c=u) SELECT k kind, ${SUM} FROM x GROUP BY k`)) out.push({ ...r, label: label.get(r.kind)! })
    }
    return out
  } finally { await c.run('DROP TABLE IF EXISTS a; DROP TABLE IF EXISTS b').catch(() => undefined); c.closeSync?.() }
}
if (process.send && process.argv[2] === 'count') {
  try { setPriority(10) } catch { /* then at the usual priority */ } // Not the very lowest: then a busy computer never lets it finish.
  process.on('message', (t: Ask) => { countState(t).then((rows) => process.send!({ state: t.state, rows }), (e) => process.send!({ state: t.state, error: String(e?.message ?? e).slice(0, 300) })) }); process.on('disconnect', () => process.exit(0))
}
