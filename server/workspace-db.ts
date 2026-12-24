// All profiles live in the same backed-up SQLite file. Only the icL connection
// shadows the independent business tables. Omira keeps its existing tables and indexes.
import { AsyncLocalStorage } from 'node:async_hooks'
import { zoneSql } from './geo.ts'
import { watchFound } from './foundcount.ts'
import { DatabaseSync } from 'node:sqlite'

export const workspace = new AsyncLocalStorage<'omira' | 'icl'>()
export const inIcl = () => workspace.getStore() === 'icl'
const independent = [
  'calls', 'dial_sessions', 'setter_days', 'campaigns', 'meetings', 'deals', 'followups',
  'proposals', 'playbook', 'call_actions', 'coaching', 'tasks', 'clients', 'placements', 'ops_calls',
  'quality', 'complaints', 'client_payments', 'expenses', 'notifications', 'history', 'comments', 'documents'
]
const progress = ['stage', 'owner_id', 'attempts', 'last_outcome', 'last_called_at', 'lead_at', 'next_call_at']
type Column = { name: string; type: string; pk: number; dflt_value: string | null }
const quote = (s: string) => '"' + s.replaceAll('"', '""') + '"'
const columns = (d: DatabaseSync, table: string) => d.prepare('PRAGMA main.table_info(' + quote(table) + ')').all() as unknown as Column[]
const names = (cols: Column[]) => cols.map(c => quote(c.name)).join(',')
const values = (cols: Column[]) => cols.map(c => c.dflt_value == null ? 'NEW.' + quote(c.name) : 'COALESCE(NEW.' + quote(c.name) + ',' + c.dflt_value + ')').join(',')
const assignments = (cols: Column[]) => cols.filter(c => !c.pk).map(c => quote(c.name) + '=NEW.' + quote(c.name)).join(',')
const changed = (cols: Column[]) => cols.map(c => 'OLD.' + quote(c.name) + ' IS NOT NEW.' + quote(c.name)).join(' OR ')

// Additive migrations mirror column and primary key changes without copying any Omira sales.
function ensureTable(d: DatabaseSync, name: string, cols: Column[]) {
  const keys = cols.filter(c => c.pk).sort((a,b) => a.pk-b.pk)
  if (!keys.length) throw Error('Missing primary key on ' + name)
  const decl = (c: Column) => quote(c.name) + ' ' + c.type + (c.dflt_value == null ? '' : ' DEFAULT ' + c.dflt_value)
  d.exec(`CREATE TABLE IF NOT EXISTS ${name} (${cols.map(decl).join(',')}, PRIMARY KEY(${names(keys)}))`)
  const have = new Set(columns(d,name).map(c => c.name))
  for (const col of cols) if (!have.has(col.name)) d.exec(`ALTER TABLE ${name} ADD COLUMN ${decl(col)}`)
}
export function prepareWorkspace(d: DatabaseSync) {
  if (!columns(d,'jobs').some(c=>c.name==='workspace')) d.exec('ALTER TABLE jobs ADD COLUMN workspace TEXT')
  for (const table of independent) {
    ensureTable(d, 'icl_' + table, columns(d,table))
    for (const ix of d.prepare("SELECT name FROM sqlite_master WHERE type='index' AND sql IS NOT NULL AND tbl_name=?").all(table)) {
      const fields = d.prepare('PRAGMA index_info(' + quote(String(ix.name)) + ')').all()
      if (fields.length && fields.every(f => f.name)) d.exec(`CREATE INDEX IF NOT EXISTS ${quote('icl_' + ix.name)} ON icl_${table}(${fields.map(f => quote(String(f.name))).join(',')})`)
    }
  }
  const cols = columns(d,'leads')
  const shared = cols.filter(c => !progress.includes(c.name))
  ensureTable(d,'icl_progress',cols.filter(c => c.pk || progress.includes(c.name)))
  // A persistent view resolves its trigger targets in main, even when the
  // connection has a temporary view named leads. Contact edits are atomic.
  const def = `CREATE VIEW icl_contacts AS SELECT ${names(shared)} FROM leads`
  if (d.prepare("SELECT sql FROM sqlite_master WHERE name='icl_contacts'").get()?.sql !== def) {
    d.exec(`DROP VIEW IF EXISTS icl_contacts;
      ${def};
      CREATE TRIGGER icl_contacts_insert INSTEAD OF INSERT ON icl_contacts BEGIN
        INSERT INTO leads (${names(shared)},stage,attempts) VALUES (${values(shared)},'New lead',0);
      END;
      CREATE TRIGGER icl_contacts_update INSTEAD OF UPDATE ON icl_contacts BEGIN
        UPDATE leads SET ${assignments(shared)} WHERE id=OLD.id;
      END;
      CREATE TRIGGER icl_contacts_delete INSTEAD OF DELETE ON icl_contacts BEGIN
        DELETE FROM leads WHERE id=OLD.id;
      END;`)
  }
  d.exec('CREATE TRIGGER IF NOT EXISTS icl_progress_cleanup AFTER DELETE ON leads BEGIN DELETE FROM icl_progress WHERE id=OLD.id; END;')
}

export function openWorkspace(file: string) {
  const d = new DatabaseSync(file)
  try {
    d.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=8000; PRAGMA synchronous=NORMAL; PRAGMA cache_size=-16000;'); zoneSql(d); watchFound(d)
    for (const table of independent) {
      const cols = columns(d,table), key = cols.filter(c => c.pk).map(c => quote(c.name) + '=OLD.' + quote(c.name)).join(' AND ')
      d.exec(`CREATE TEMP VIEW ${table} AS SELECT * FROM main.icl_${table};
        CREATE TEMP TRIGGER switch_${table}_i INSTEAD OF INSERT ON ${table} BEGIN
          INSERT INTO icl_${table} (${names(cols)}) VALUES (${values(cols)});
        END;
        CREATE TEMP TRIGGER switch_${table}_u INSTEAD OF UPDATE ON ${table} BEGIN
          UPDATE icl_${table} SET ${assignments(cols)} WHERE ${key};
        END;
        CREATE TEMP TRIGGER switch_${table}_d INSTEAD OF DELETE ON ${table} BEGIN
          DELETE FROM icl_${table} WHERE ${key};
        END;`)
    }
    const cols = columns(d,'leads'), shared = cols.filter(c => !progress.includes(c.name)), local = cols.filter(c => progress.includes(c.name))
    const projection = cols.map(c => {
      const field = quote(c.name)
      if (!progress.includes(c.name)) return 'l.' + field
      const fallback = c.name === 'stage' ? "'New lead'" : c.name === 'attempts' ? '0' : 'NULL'
      return 'COALESCE(p.' + field + ',' + fallback + ') AS ' + field
    })
    const save = `INSERT INTO icl_progress (id,${names(local)}) VALUES (NEW.id,${values(local)})
      ON CONFLICT(id) DO UPDATE SET ${assignments(local)};`
    d.exec(`CREATE TEMP VIEW leads AS SELECT ${projection.join(',')} FROM main.leads l LEFT JOIN main.icl_progress p ON p.id=l.id;
      CREATE TEMP TRIGGER lead_insert INSTEAD OF INSERT ON leads BEGIN
        INSERT INTO icl_contacts (${names(shared)}) VALUES (${values(shared)});
        ${save}
      END;
      CREATE TEMP TRIGGER lead_update INSTEAD OF UPDATE ON leads BEGIN
        UPDATE icl_contacts SET ${assignments(shared)} WHERE id=OLD.id AND (${changed(shared)});
        ${save}
      END;
      CREATE TEMP TRIGGER lead_delete INSTEAD OF DELETE ON leads BEGIN
        DELETE FROM icl_contacts WHERE id=OLD.id;
      END;`)
    return d
  } catch (err) { d.close(); throw err }
}
