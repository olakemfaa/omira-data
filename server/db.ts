// One database file. Tables for every section are made from shared/schema.ts, and new fields are added on their own when the app is updated.
import { inIcl, openWorkspace, prepareWorkspace } from './workspace-db.ts'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { config } from './config.ts'
import { zoneSql } from './geo.ts'
import { forgetFound, watchFound } from './foundcount.ts'
import { RESOURCES, type FieldType } from '../shared/schema.ts'

let db: DatabaseSync | null = null, icl: DatabaseSync | null = null
const numeric = new Set<FieldType>(['int', 'num', 'usd', 'ngn', 'percent', 'bool', 'rating'])
const FIXED = `
CREATE TABLE IF NOT EXISTS company_events(id TEXT PRIMARY KEY, workspace TEXT, category TEXT, title TEXT, color TEXT, starts TEXT, ends TEXT, series TEXT, pattern TEXT, until_day TEXT, notes TEXT, creator TEXT, shortlist TEXT);
CREATE INDEX IF NOT EXISTS event_start ON company_events(workspace,category,starts);
CREATE TABLE IF NOT EXISTS company_series(
  id TEXT PRIMARY KEY, workspace TEXT NOT NULL, category TEXT NOT NULL, title TEXT, color TEXT, minutes INTEGER,
  notes TEXT, creator TEXT, schedule TEXT NOT NULL, skipped TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS series_category ON company_series(workspace,category);
CREATE TABLE IF NOT EXISTS company_off(id TEXT PRIMARY KEY, workspace TEXT NOT NULL, title TEXT, holiday TEXT, first_day TEXT NOT NULL, last_day TEXT NOT NULL, yearly INTEGER DEFAULT 0, ended INTEGER, skipped TEXT, creator TEXT, saved_at TEXT);
CREATE TABLE IF NOT EXISTS care_checks(workspace TEXT,client_id TEXT,step TEXT,at TEXT,editor TEXT,rating INTEGER,note TEXT,PRIMARY KEY(workspace,client_id,step));
CREATE TABLE IF NOT EXISTS objection_uses(workspace TEXT,call_id TEXT,lead_id TEXT,answer TEXT,at TEXT,PRIMARY KEY(workspace,call_id,answer));
CREATE INDEX IF NOT EXISTS objection_lead ON objection_uses(workspace,lead_id,at);

CREATE TABLE IF NOT EXISTS sales_flags(workspace TEXT, lead_id TEXT, tags TEXT, owner TEXT, at TEXT, PRIMARY KEY(workspace,lead_id));
CREATE TABLE IF NOT EXISTS handoffs(id TEXT PRIMARY KEY, workspace TEXT, lead_id TEXT, setter TEXT, closer TEXT, at TEXT, note TEXT, done TEXT);
CREATE INDEX IF NOT EXISTS handoff_recipient ON handoffs(workspace,closer,at);
CREATE TABLE IF NOT EXISTS sales_files(id TEXT PRIMARY KEY, workspace TEXT, creator TEXT, file TEXT, label TEXT, proposal TEXT, at TEXT, opened TEXT, downloaded TEXT, requested TEXT);
CREATE INDEX IF NOT EXISTS proposals_file ON sales_files(workspace,proposal);
CREATE TABLE IF NOT EXISTS research(kind TEXT, state TEXT, label TEXT, n INTEGER, phones INTEGER, sites INTEGER, emails INTEGER, at TEXT, PRIMARY KEY(kind,state));
CREATE TABLE IF NOT EXISTS research_runs(id TEXT PRIMARY KEY, at TEXT, who TEXT, own TEXT, total INTEGER, left_states TEXT, failed TEXT, finished_at TEXT);
CREATE TABLE IF NOT EXISTS day_reports(workspace TEXT, user_id TEXT, day TEXT, state TEXT, words TEXT, sign TEXT, asked INTEGER DEFAULT 0, dirty INTEGER DEFAULT 0, runs INTEGER DEFAULT 0, asked_at TEXT, made_at TEXT, PRIMARY KEY(workspace,user_id,day));
CREATE TABLE IF NOT EXISTS closing_notes(workspace TEXT, entity TEXT, note TEXT, due TEXT, editor TEXT, stage TEXT, PRIMARY KEY(workspace,entity));

CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, username TEXT UNIQUE COLLATE NOCASE, name TEXT NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', grants TEXT, brain_off TEXT, phone TEXT, timezone TEXT, avatar TEXT, prefs TEXT, mfa_secret TEXT, mfa_on INTEGER DEFAULT 0, recovery TEXT, zoom_email TEXT, created_at TEXT NOT NULL, last_login_at TEXT);
CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, csrf TEXT NOT NULL, created_at TEXT, expires_at TEXT, last_seen TEXT, ip TEXT, agent TEXT);
CREATE TABLE IF NOT EXISTS naijomi_logins (session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE, user_id TEXT NOT NULL, token TEXT NOT NULL, cookie TEXT NOT NULL, me TEXT, checked_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tokens (id TEXT PRIMARY KEY, kind TEXT, token_hash TEXT UNIQUE, email TEXT, name TEXT, role TEXT, user_id TEXT, staff_id TEXT, created_by TEXT, created_at TEXT, expires_at TEXT, used_at TEXT);
CREATE TABLE IF NOT EXISTS account_requests (id TEXT PRIMARY KEY, name TEXT, email TEXT, username TEXT, phone TEXT, note TEXT, password_hash TEXT, status TEXT DEFAULT 'pending', ip TEXT, device TEXT, visitor_id TEXT, created_at TEXT, decided_by TEXT, decided_at TEXT);
CREATE TABLE IF NOT EXISTS usage_limits (key TEXT PRIMARY KEY, count INTEGER, reset_at TEXT);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS payroll_receipts (id TEXT PRIMARY KEY, user_id TEXT, fingerprint TEXT, added INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS call_actions (id TEXT PRIMARY KEY, revision TEXT, manager_id TEXT, seconds REAL, action TEXT, acknowledged TEXT, practiced TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS interview_parts (id TEXT PRIMARY KEY, interview_id TEXT, user_id TEXT, fingerprint TEXT, name TEXT, size INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS ai_log (n INTEGER PRIMARY KEY, at TEXT NOT NULL, day TEXT NOT NULL, user_id TEXT, who TEXT, kind TEXT NOT NULL, asked TEXT NOT NULL, answer TEXT, page TEXT, ai TEXT, ms INTEGER, ok INTEGER, ip TEXT, place TEXT, device TEXT);
CREATE INDEX IF NOT EXISTS ai_log_user ON ai_log (user_id, n); CREATE INDEX IF NOT EXISTS ai_log_at ON ai_log (at);
CREATE TABLE IF NOT EXISTS ai_use (n INTEGER PRIMARY KEY, at TEXT NOT NULL, month TEXT NOT NULL, day TEXT NOT NULL, what TEXT, model TEXT, read INTEGER, written INTEGER, cost REAL NOT NULL);
CREATE INDEX IF NOT EXISTS ai_use_month ON ai_use (month);
CREATE TABLE IF NOT EXISTS quotes_shown (n INTEGER PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, quote TEXT NOT NULL, turn TEXT NOT NULL, at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS quotes_shown_user ON quotes_shown (user_id, n);
CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, name TEXT, type TEXT, size INTEGER, sha TEXT, resource TEXT, record_id TEXT, created_by TEXT, created_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS files_rec ON files(resource, record_id);
CREATE TABLE IF NOT EXISTS old_payments (id TEXT PRIMARY KEY, old_id INTEGER UNIQUE, paid_on TEXT, person TEXT, group_name TEXT, category TEXT, amount_ngn REAL, reason TEXT, notes TEXT, logged_by TEXT, logged_at TEXT, file_id TEXT, added_at TEXT);
CREATE INDEX IF NOT EXISTS old_payments_person ON old_payments(person COLLATE NOCASE);
CREATE TABLE IF NOT EXISTS comments (id TEXT PRIMARY KEY, resource TEXT, record_id TEXT, user_id TEXT, body TEXT, at TEXT);
CREATE INDEX IF NOT EXISTS comments_rec ON comments(resource, record_id);
CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY, resource TEXT, record_id TEXT, user_id TEXT, who TEXT, at TEXT, kind TEXT, changes TEXT);
CREATE INDEX IF NOT EXISTS history_rec ON history(resource, record_id);
CREATE TABLE IF NOT EXISTS notifications (id TEXT PRIMARY KEY, user_id TEXT, title TEXT, body TEXT, link TEXT, kind TEXT, at TEXT, read_at TEXT);
CREATE INDEX IF NOT EXISTS notes_user ON notifications(user_id, at);
CREATE TABLE IF NOT EXISTS push_subs (id TEXT PRIMARY KEY, user_id TEXT, endpoint TEXT UNIQUE, keys TEXT, device TEXT, created_at TEXT, last_ok TEXT, fails INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS watch_events (id INTEGER PRIMARY KEY, at TEXT, user_id TEXT, who TEXT, email TEXT, kind TEXT, action TEXT, target TEXT, link TEXT, detail TEXT, ok INTEGER, status INTEGER, reason TEXT, ms INTEGER, ip TEXT, place TEXT, device TEXT, session TEXT, visitor_id TEXT);
CREATE INDEX IF NOT EXISTS watch_at ON watch_events(at); CREATE INDEX IF NOT EXISTS watch_user ON watch_events(user_id, at);
CREATE TABLE IF NOT EXISTS watch_days (user_id TEXT, day TEXT, page TEXT, seconds INTEGER DEFAULT 0, opens INTEGER DEFAULT 0, PRIMARY KEY(user_id, day, page));
CREATE TABLE IF NOT EXISTS watch_now (user_id TEXT PRIMARY KEY, page TEXT, device TEXT, ip TEXT, place TEXT, at TEXT, state TEXT);
CREATE TABLE IF NOT EXISTS visitors (id TEXT PRIMARY KEY, first_at TEXT, last_at TEXT, hits INTEGER DEFAULT 0, ip TEXT, ips TEXT, country TEXT, region TEXT, city TEXT, lat REAL, lon REAL, network TEXT, browser TEXT, system TEXT, device TEXT, agent TEXT, screen TEXT, language TEXT, timezone TEXT, referrer TEXT, details TEXT, name TEXT, email TEXT, user_id TEXT, applicant_id TEXT);
CREATE INDEX IF NOT EXISTS visitors_last ON visitors(last_at);
CREATE TABLE IF NOT EXISTS visitor_hits (id INTEGER PRIMARY KEY, visitor_id TEXT, at TEXT, path TEXT, ip TEXT, referrer TEXT, seconds INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS hits_visitor ON visitor_hits(visitor_id, at);
CREATE TABLE IF NOT EXISTS sheets (id TEXT PRIMARY KEY, name TEXT, state TEXT, industry TEXT, pinned INTEGER DEFAULT 0, notes TEXT, source TEXT, created_by TEXT, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS calls (id TEXT PRIMARY KEY, title TEXT, lead_id TEXT, user_id TEXT, campaign_id TEXT, session_id TEXT, meeting_id TEXT, direction TEXT DEFAULT 'Outbound', number TEXT, started_at TEXT, connected_at TEXT, ended_at TEXT, seconds INTEGER, outcome TEXT, human INTEGER, dm_reached INTEGER, dm_name_got INTEGER, email_got INTEGER, notes TEXT, provider TEXT, provider_id TEXT, provider_log TEXT, file_id TEXT, media_url TEXT, segments TEXT, transcript TEXT, transcript_source TEXT, summary TEXT, proposal TEXT, score REAL, review TEXT, manager_score REAL, manager_note TEXT, manager_id TEXT, shared_at TEXT, seen_at TEXT, ai_state TEXT, ai_note TEXT, wrap_seconds INTEGER, confirmed_at TEXT, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS calls_user ON calls(user_id, started_at); CREATE INDEX IF NOT EXISTS calls_lead ON calls(lead_id); CREATE INDEX IF NOT EXISTS calls_prov ON calls(provider_id); CREATE INDEX IF NOT EXISTS calls_at ON calls(started_at);
CREATE TABLE IF NOT EXISTS dial_sessions (id TEXT PRIMARY KEY, user_id TEXT, campaign_id TEXT, started_at TEXT, ended_at TEXT, state TEXT, state_at TEXT, lead_id TEXT, call_id TEXT, talk INTEGER DEFAULT 0, wrap INTEGER DEFAULT 0, paused INTEGER DEFAULT 0, ready INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS lead_leases (lead_id TEXT PRIMARY KEY, user_id TEXT, until TEXT);
CREATE TABLE IF NOT EXISTS setter_days (user_id TEXT, day TEXT, dials INTEGER DEFAULT 0, spoken INTEGER DEFAULT 0, dms INTEGER DEFAULT 0, dm_names INTEGER DEFAULT 0, emails INTEGER DEFAULT 0, callbacks INTEGER DEFAULT 0, bookings INTEGER DEFAULT 0, talk INTEGER DEFAULT 0, note TEXT, by_id TEXT, at TEXT, PRIMARY KEY(user_id, day));
CREATE TABLE IF NOT EXISTS chat_rooms (id TEXT PRIMARY KEY, name TEXT, kind TEXT, created_by TEXT, at TEXT, last_at TEXT);
CREATE TABLE IF NOT EXISTS chat_members (room_id TEXT, user_id TEXT, read_at TEXT, PRIMARY KEY(room_id, user_id));
CREATE TABLE IF NOT EXISTS chat_messages (id INTEGER PRIMARY KEY, room_id TEXT, user_id TEXT, body TEXT, file_id TEXT, at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS chat_room ON chat_messages(room_id, id);
CREATE TABLE IF NOT EXISTS finds (id TEXT PRIMARY KEY, ask TEXT, title TEXT NOT NULL, kinds TEXT, states TEXT, town TEXT, lat REAL, lon REAL, miles REAL, big INTEGER DEFAULT 0, need TEXT, state TEXT NOT NULL, sources TEXT, site_done INTEGER DEFAULT 0, site_total INTEGER DEFAULT 0, total INTEGER DEFAULT 0, seconds INTEGER, error TEXT, created_by TEXT, created_at TEXT, started_at TEXT, finished_at TEXT);
CREATE TABLE IF NOT EXISTS found (find_id TEXT NOT NULL, k INTEGER NOT NULL, business_name TEXT, phone TEXT, town TEXT, state TEXT, zip_code TEXT, address TEXT, email TEXT, person TEXT, dm_title TEXT, website TEXT, facebook TEXT, instagram TEXT, linkedin TEXT, industry TEXT, lat REAL, lon REAL, level TEXT, why TEXT, chain TEXT, web TEXT, sources TEXT, have TEXT, moved TEXT, PRIMARY KEY (find_id, k)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, kind TEXT, ref TEXT, payload TEXT, state TEXT, attempts INTEGER DEFAULT 0, run_after TEXT, message TEXT, error TEXT, created_at TEXT, started_at TEXT, finished_at TEXT, priority INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS jobs_state ON jobs(state, run_after);
CREATE TABLE IF NOT EXISTS mail_sheets (sheet_id TEXT PRIMARY KEY, list_id TEXT, list_name TEXT, import_id TEXT, state TEXT, how TEXT, businesses INTEGER, created INTEGER, already INTEGER, left_out INTEGER, at TEXT);
CREATE TABLE IF NOT EXISTS mail_sent (lead_id TEXT PRIMARY KEY, import_id TEXT, email TEXT);
CREATE INDEX IF NOT EXISTS mail_sent_import ON mail_sent(import_id);
CREATE TABLE IF NOT EXISTS mail_runs (id TEXT PRIMARY KEY, by_id TEXT, started_at TEXT, finished_at TEXT, state TEXT, todo INTEGER, sent INTEGER DEFAULT 0, skipped INTEGER, businesses INTEGER DEFAULT 0, created INTEGER DEFAULT 0, already INTEGER DEFAULT 0, left_out INTEGER DEFAULT 0, error TEXT);
CREATE TABLE IF NOT EXISTS zoom_media (recording TEXT PRIMARY KEY, provider_id TEXT, call_ref TEXT, file_id TEXT, source TEXT, evidence TEXT);
CREATE TABLE IF NOT EXISTS zoom_holds (key TEXT PRIMARY KEY, provider_id TEXT, at TEXT, reason TEXT, evidence TEXT, media TEXT);
CREATE TABLE IF NOT EXISTS zoom_events (key TEXT PRIMARY KEY, event TEXT, body TEXT, at TEXT, state TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS clock (id TEXT PRIMARY KEY, staff_id TEXT, user_id TEXT, client_id TEXT, started_at TEXT, ended_at TEXT, break_at TEXT, break_seconds INTEGER DEFAULT 0, worklog_id TEXT, ip TEXT, place TEXT);
CREATE TABLE IF NOT EXISTS fx (day TEXT PRIMARY KEY, rate REAL, source TEXT, at TEXT);
CREATE TABLE IF NOT EXISTS brain_messages (id INTEGER PRIMARY KEY, user_id TEXT, role TEXT, body TEXT, used TEXT, at TEXT);
CREATE TABLE IF NOT EXISTS forms (id TEXT PRIMARY KEY, slug TEXT UNIQUE, title TEXT, intro TEXT, kind TEXT, status TEXT, items TEXT, settings TEXT, created_by TEXT, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS form_responses (id TEXT PRIMARY KEY, form_id TEXT, applicant_id TEXT, answers TEXT, email TEXT, score REAL, score_of REAL, given TEXT, released_at TEXT, seconds INTEGER, at TEXT, updated_at TEXT, seen_at TEXT, note TEXT, visitor_id TEXT, user_id TEXT, ip TEXT, city TEXT, country TEXT, place TEXT, device TEXT, device_kind TEXT, browser TEXT, system TEXT, token TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS responses_form ON form_responses(form_id, at);
CREATE TABLE IF NOT EXISTS form_opens (id TEXT PRIMARY KEY, form_id TEXT, visitor_id TEXT, at TEXT, started_at TEXT, done_at TEXT, page INTEGER, response_id TEXT, ip TEXT, device TEXT);
CREATE INDEX IF NOT EXISTS opens_form ON form_opens(form_id, at);
CREATE TABLE IF NOT EXISTS form_drafts (id TEXT PRIMARY KEY, form_id TEXT, secret TEXT UNIQUE, answers TEXT, email TEXT, files TEXT, rev INTEGER DEFAULT 1, sent TEXT, ip TEXT, created_at TEXT, updated_at TEXT, expires_at TEXT);
CREATE INDEX IF NOT EXISTS drafts_end ON form_drafts(expires_at);
CREATE TABLE IF NOT EXISTS film_marks (sha TEXT PRIMARY KEY, marked TEXT, size INTEGER, state TEXT NOT NULL, note TEXT, at TEXT);
CREATE INDEX IF NOT EXISTS film_marked ON film_marks(marked);
CREATE TABLE IF NOT EXISTS film_copies (copy TEXT PRIMARY KEY, src TEXT NOT NULL);
INSERT OR IGNORE INTO film_copies (copy, src) SELECT marked, sha FROM film_marks WHERE marked IS NOT NULL AND marked<>sha;
CREATE TABLE IF NOT EXISTS skill_links (applicant_id TEXT PRIMARY KEY, token TEXT UNIQUE, asked_at TEXT, asked_by TEXT, opened_at TEXT, done_at TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS insights (key TEXT PRIMARY KEY, tone TEXT, title TEXT, facts TEXT, advice TEXT, link TEXT, needs TEXT, weight REAL, draft TEXT, first_at TEXT, last_at TEXT, gone_at TEXT);
CREATE TABLE IF NOT EXISTS insight_hidden (key TEXT, user_id TEXT, until TEXT, PRIMARY KEY(key, user_id));
CREATE TABLE IF NOT EXISTS brain_memory (id TEXT PRIMARY KEY, user_id TEXT, body TEXT, by_id TEXT, at TEXT);
CREATE TABLE IF NOT EXISTS reminders (key TEXT PRIMARY KEY, at TEXT);
CREATE TABLE IF NOT EXISTS update_runs (id TEXT PRIMARY KEY, title TEXT, scope TEXT, created_by TEXT, created_at TEXT, done_at TEXT, totals TEXT);
CREATE TABLE IF NOT EXISTS update_changes (run_id TEXT, find_id TEXT, sheet_id TEXT, lead_id TEXT, kind TEXT, business TEXT, fields TEXT, at TEXT);
CREATE INDEX IF NOT EXISTS update_changes_run ON update_changes(run_id, kind);
CREATE TABLE IF NOT EXISTS outbox (id TEXT PRIMARY KEY, workspace TEXT, kind TEXT, channel TEXT, state TEXT, to_addr TEXT, to_name TEXT, subject TEXT, body TEXT, lead_id TEXT, meeting_id TEXT, call_id TEXT, shortlist_id TEXT, user_id TEXT, sent_by TEXT, auto INTEGER DEFAULT 0, by_hand INTEGER, send_at TEXT, sent_at TEXT, created_at TEXT, updated_at TEXT, error TEXT, ref TEXT);
CREATE INDEX IF NOT EXISTS outbox_at ON outbox(workspace, created_at);
CREATE INDEX IF NOT EXISTS outbox_state ON outbox(state, user_id, created_at);
CREATE INDEX IF NOT EXISTS outbox_lead ON outbox(lead_id);
CREATE INDEX IF NOT EXISTS outbox_to ON outbox(to_addr);
CREATE INDEX IF NOT EXISTS outbox_meeting ON outbox(meeting_id);
CREATE TABLE IF NOT EXISTS mail_accounts (user_id TEXT NOT NULL, workspace TEXT NOT NULL, host TEXT, port INTEGER, login TEXT, pass TEXT, from_addr TEXT, name TEXT, at TEXT, error TEXT, PRIMARY KEY (user_id, workspace));
CREATE TABLE IF NOT EXISTS file_notes (file_id TEXT PRIMARY KEY, workspace TEXT, state TEXT, segments TEXT, transcript TEXT, seconds INTEGER, ai TEXT, note TEXT, at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS proposal_calls (proposal_id TEXT, call_id TEXT, by_id TEXT, at TEXT, PRIMARY KEY(proposal_id, call_id));
CREATE TABLE IF NOT EXISTS mail_stop (email TEXT PRIMARY KEY, at TEXT, how TEXT);
CREATE TABLE IF NOT EXISTS mail_replies (thread_id TEXT PRIMARY KEY, lead_id TEXT, sheet_id TEXT, email TEXT, name TEXT, company TEXT, subject TEXT, text TEXT, label TEXT, at TEXT, state TEXT, why TEXT, follow_id TEXT, created_at TEXT, seen_at TEXT);
CREATE INDEX IF NOT EXISTS mail_replies_email ON mail_replies(email, at);
CREATE INDEX IF NOT EXISTS mail_replies_lead ON mail_replies(lead_id);
CREATE TABLE IF NOT EXISTS shortlists (id TEXT PRIMARY KEY, token TEXT UNIQUE, title TEXT, contact_name TEXT, business TEXT, email TEXT, phone TEXT, lead_id TEXT, client_id TEXT, message TEXT, vas TEXT, options TEXT, expires_at TEXT, off INTEGER DEFAULT 0, opens INTEGER DEFAULT 0, first_open TEXT, last_open TEXT, picked TEXT, picked_at TEXT, picked_note TEXT, created_by TEXT, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS shortlist_opens (id TEXT PRIMARY KEY, shortlist_id TEXT, visitor_id TEXT, at TEXT, seconds INTEGER DEFAULT 0, device TEXT, saw TEXT);
CREATE INDEX IF NOT EXISTS shortlist_opens_of ON shortlist_opens(shortlist_id, at);
CREATE TABLE IF NOT EXISTS hiring_checks (lead_id TEXT PRIMARY KEY, site TEXT, at TEXT, state TEXT, page TEXT, note TEXT);
CREATE INDEX IF NOT EXISTS hiring_checks_at ON hiring_checks(at);
CREATE INDEX IF NOT EXISTS hiring_checks_site ON hiring_checks(site);
CREATE TABLE IF NOT EXISTS job_ads (id TEXT PRIMARY KEY, lead_id TEXT, site TEXT, title TEXT, role TEXT, url TEXT, snippet TEXT, posted_on TEXT, state TEXT, found_at TEXT, seen_at TEXT, gone_at TEXT, by_id TEXT, state_at TEXT);
CREATE INDEX IF NOT EXISTS job_ads_lead ON job_ads(lead_id);
CREATE INDEX IF NOT EXISTS job_ads_state ON job_ads(state, found_at);
CREATE TABLE IF NOT EXISTS web_jobs (id TEXT PRIMARY KEY, source TEXT, guid TEXT UNIQUE, company TEXT, ckey TEXT, title TEXT, role TEXT, way TEXT, url TEXT, snippet TEXT, pay TEXT, posted_on TEXT, expires_on TEXT, state TEXT, why TEXT, lead_id TEXT, website TEXT, how TEXT, phone TEXT, email TEXT, found_at TEXT, seen_at TEXT, gone_at TEXT, added_by TEXT, added_at TEXT, by_id TEXT, state_at TEXT);
CREATE INDEX IF NOT EXISTS web_jobs_state ON web_jobs(state, found_at);
CREATE INDEX IF NOT EXISTS web_jobs_company ON web_jobs(ckey);
CREATE TABLE IF NOT EXISTS contact_looks (id TEXT PRIMARY KEY, state TEXT, asked_at TEXT, done_at TEXT, by_id TEXT, had TEXT, email INTEGER, dm INTEGER, tried TEXT);
CREATE INDEX IF NOT EXISTS contact_looks_state ON contact_looks(state, asked_at);
CREATE TABLE IF NOT EXISTS web_runs (id TEXT PRIMARY KEY, at TEXT, done_at TEXT, by_id TEXT, asked INTEGER, read INTEGER, fresh INTEGER, failed INTEGER, note TEXT);
CREATE TABLE IF NOT EXISTS handbook (id TEXT PRIMARY KEY, client_id TEXT, title TEXT, often TEXT, moment TEXT, minutes INTEGER, tools TEXT, places TEXT, done_when TEXT, careful TEXT, ask TEXT, ready INTEGER, steps TEXT, position INTEGER, created_by TEXT, created_at TEXT, updated_by TEXT, updated_at TEXT, checked_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS handbook_client ON handbook(client_id, position);
CREATE TABLE IF NOT EXISTS handbook_about (client_id TEXT PRIMARY KEY, hours TEXT, reach TEXT, people TEXT, systems TEXT, rules TEXT, updated_at TEXT, updated_by TEXT);
CREATE TABLE IF NOT EXISTS handbook_log (id TEXT PRIMARY KEY, client_id TEXT, task_id TEXT, title TEXT, user_id TEXT, at TEXT, what TEXT, was TEXT);
CREATE INDEX IF NOT EXISTS handbook_log_client ON handbook_log(client_id, at);
CREATE TABLE IF NOT EXISTS handbook_learned (task_id TEXT, user_id TEXT, at TEXT, PRIMARY KEY (task_id, user_id));
CREATE TABLE IF NOT EXISTS documents (id TEXT PRIMARY KEY, name TEXT, kind TEXT, file_id TEXT, pages INTEGER, created_by TEXT, created_at TEXT, updated_by TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS document_log (id TEXT PRIMARY KEY, doc_id TEXT, user_id TEXT, at TEXT, what TEXT);
CREATE INDEX IF NOT EXISTS document_log_doc ON document_log(doc_id, what, at);
CREATE INDEX IF NOT EXISTS document_log_at ON document_log(at);
`
/** Columns that came after the first version. */
const LATER: Record<string, string[]> = { day_reports: ['told INTEGER'], push_subs: ['off INTEGER'], form_opens: ['step TEXT', 'step_at TEXT'], company_events: ['label TEXT', 'people TEXT', 'remind TEXT', 'mark TEXT', 'timed_at TEXT', 'va TEXT'], company_series: ['label TEXT', 'people TEXT', 'remind TEXT', 'mark TEXT', 'timed_at TEXT'], dial_sessions: ['test_number TEXT'], clock: ['calling INTEGER', 'note TEXT', 'auto_out INTEGER', 'fixed_by TEXT', 'photo_in TEXT', 'photo_out TEXT', 'due_at TEXT', 'late_min INTEGER', 'was TEXT', 'out_due_at TEXT', 'out_late_min INTEGER', 'off_was TEXT'], finds: ['zip_codes TEXT', 'prepared_for TEXT', 'deeper INTEGER DEFAULT 0', 'deep TEXT', 'sheet_id TEXT', 'merged TEXT', 'run_id TEXT', 'auto INTEGER', 'hold INTEGER'], update_runs: ['kind TEXT'], film_marks: ['logo TEXT'], users: ['docs TEXT', 'zone_seen TEXT'], sheets: ['refreshed_at TEXT', 'refresh TEXT'], found: ['deep TEXT', 'email_from TEXT', 'person_from TEXT', 'email_score INTEGER', 'person_score INTEGER', 'email_check TEXT', 'guess TEXT', 'cands TEXT', 'mail_todo INTEGER', 'take INTEGER', 'site TEXT', 'nk TEXT'], tokens: ['kind_of TEXT', 'job_title TEXT', 'department TEXT'], calls: ['zoom_correlation TEXT','zoom_owner TEXT','zoom_cleared_by TEXT','zoom_cleared_at TEXT','zoom_caution INTEGER','end_source TEXT','zoom_checked_at TEXT','zoom_recovery TEXT','deliverables TEXT', 'got_booking INTEGER', 'got_callback INTEGER', 'script_id TEXT'], mail_sent: ['email TEXT'], outbox: ['from_addr TEXT', 'step TEXT'], hiring_checks: ['sheet_id TEXT', 'v INTEGER'], job_ads: ['way TEXT', 'src TEXT'] }
const EXTRA: Record<string, string[]> = { playbook: ['file_id TEXT', 'parts TEXT', 'ai_state TEXT', 'ai_note TEXT'], approved_vas: ['photo TEXT', 'video_id TEXT', 'cv_id TEXT', 'carried TEXT'], interviews: ['file_id TEXT', 'segments TEXT', 'transcript TEXT', 'heard TEXT', 'ai_state TEXT', 'ai_note TEXT', 'ai TEXT', 'scored_at TEXT', 'scored_by TEXT'], proposals: ['lat REAL', 'lon REAL', 'pinned INTEGER'], leads: ['phone_norm TEXT', 'lat REAL', 'lon REAL', 'extra TEXT', 'row_no INTEGER', 'guess TEXT'], clients: ['lat REAL', 'lon REAL', 'pinned INTEGER'], followups: ['last_call TEXT', 'step INTEGER'], meetings: ['next_meeting_id TEXT', 'no_remind INTEGER'], tasks: ['meeting_id TEXT', 'about TEXT', 'seen_at TEXT', 'done_at TEXT', 'next_id TEXT'], client_reports: ['lines TEXT', 'edited INTEGER'], staff: ['lat REAL', 'lon REAL', 'pinned INTEGER', 'applicant_id TEXT', 'photo TEXT', 'agreement_id TEXT', 'agreement_at TEXT', 'pay_period TEXT', 'id_card TEXT'], applicants: ['lat REAL', 'lon REAL', 'answers TEXT', 'visitor_id TEXT', 'ip TEXT', 'place TEXT', 'device TEXT', 'ai_note TEXT'] }
export function database() {
  if (db) return inIcl() ? (icl ??= openWorkspace(config.dbFile)) : db
  const d = new DatabaseSync(config.dbFile); d.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=8000; PRAGMA cache_size=-32000;'); zoneSql(d)
  d.exec('BEGIN IMMEDIATE'); try {
    d.exec(FIXED); { const have = new Set(d.prepare('PRAGMA table_info(account_requests)').all().map((c: any) => c.name)); for (const c of ['job_title', 'city', 'emergency_name', 'emergency_phone', 'emergency_relation', 'address', 'state', 'lat', 'lon', 'birthday', 'whatsapp', 'telegram', 'emergency2_name', 'emergency2_phone', 'emergency2_relation', 'photo', 'gender', 'work_days', 'work_start', 'work_end', 'work_zone']) if (!have.has(c)) d.exec(`ALTER TABLE account_requests ADD COLUMN ${c} TEXT`) }
    // The type was called "Office staff", then "Omira office staff". It is "Omira Staff" since December 22, 2026.
    for (const [t, c] of [['staff', 'kind'], ['tokens', 'kind_of'], ['staff', 'job_title'], ['tokens', 'job_title'], ['account_requests', 'job_title']]) try { d.exec(`UPDATE ${t} SET ${c}='Omira Staff' WHERE ${c} IN ('Office staff','Omira office staff')`) } catch { /* a table not made yet */ }
    // Everybody on the team is an Agent until an admin chooses another level.
    try { d.exec("UPDATE staff SET tier='Agent' WHERE tier IS NULL OR tier=''") } catch { /* a table not made yet */ }
    for (const [t, l] of Object.entries(LATER)) { const have = new Set(d.prepare(`PRAGMA table_info(${t})`).all().map((c: any) => c.name)); for (const c of l) if (!have.has(c.split(' ')[0]!)) d.exec(`ALTER TABLE ${t} ADD COLUMN ${c}`) }
    d.exec('CREATE INDEX IF NOT EXISTS clock_user ON clock(user_id, started_at)')
    // The nationwide chain check counts each website across every search (national.ts).
    d.exec('CREATE INDEX IF NOT EXISTS found_site ON found(site)')
    // The finder dashboard and each search page count found rows per search over and over. Without this,
    // every "... WHERE find_id=?" count scanned the whole found table, so the polling froze the server.
    d.exec('CREATE INDEX IF NOT EXISTS found_find ON found(find_id)')
    for (const r of RESOURCES) {
      d.exec(`CREATE TABLE IF NOT EXISTS ${r.key} (id TEXT PRIMARY KEY, created_at TEXT, updated_at TEXT, created_by TEXT, deleted_at TEXT)`); const have = new Set(d.prepare(`PRAGMA table_info(${r.key})`).all().map((c: any) => c.name))
      for (const f of r.fields) if (!have.has(f.k)) d.exec(`ALTER TABLE ${r.key} ADD COLUMN ${f.k} ${numeric.has(f.t) ? 'REAL' : 'TEXT'}`); for (const x of EXTRA[r.key] ?? []) if (!have.has(x.split(' ')[0]!)) d.exec(`ALTER TABLE ${r.key} ADD COLUMN ${x}`)
      for (const f of r.fields) if (f.t === 'ref' || f.t === 'user') d.exec(`CREATE INDEX IF NOT EXISTS ix_${r.key}_${f.k} ON ${r.key}(${f.k})`)
    }
    d.exec('CREATE INDEX IF NOT EXISTS hiring_by_sheet ON hiring_checks(sheet_id, v, state); CREATE INDEX IF NOT EXISTS open_promises ON followups(lead_id, owner_id, due_at) WHERE status=\'Open\' AND deleted_at IS NULL; CREATE INDEX IF NOT EXISTS followups_due ON followups(due_at) WHERE status=\'Open\' AND deleted_at IS NULL; CREATE INDEX IF NOT EXISTS leads_hot ON leads(last_outcome) WHERE last_outcome IN (\'Interested\',\'Email requested\',\'Callback requested\'); CREATE INDEX IF NOT EXISTS leads_added ON leads(created_at); CREATE INDEX IF NOT EXISTS leads_phone ON leads(phone_norm); CREATE INDEX IF NOT EXISTS leads_sheet ON leads(sheet_id, deleted_at, row_no); CREATE INDEX IF NOT EXISTS leads_next ON leads(next_call_at); CREATE INDEX IF NOT EXISTS leads_email ON leads(lower(email)) WHERE email IS NOT NULL; CREATE INDEX IF NOT EXISTS leads_stage ON leads(stage); CREATE INDEX IF NOT EXISTS leads_made ON leads(lead_at) WHERE lead_at IS NOT NULL')
    leadQuality(d)
    // Commissions on meetings that were held: one row per person per meeting, with the amount fixed when it was earned.
    d.exec(`CREATE TABLE IF NOT EXISTS commissions (id TEXT PRIMARY KEY, meeting_id TEXT NOT NULL, user_id TEXT NOT NULL, kind TEXT NOT NULL, amount REAL NOT NULL, month TEXT NOT NULL, held_on TEXT, title TEXT, status TEXT NOT NULL DEFAULT 'Unpaid', paid_at TEXT, paid_by TEXT, marked_by TEXT, note TEXT, created_at TEXT, deleted_at TEXT);
      CREATE UNIQUE INDEX IF NOT EXISTS commissions_one ON commissions(meeting_id, kind) WHERE deleted_at IS NULL;
      CREATE INDEX IF NOT EXISTS commissions_month ON commissions(month, user_id)`)
    // Which entry in the payment tracker paid each commission.
    if (!d.prepare('PRAGMA table_info(commissions)').all().some((c: any) => c.name === 'payment_id')) d.exec('ALTER TABLE commissions ADD COLUMN payment_id TEXT')
    salesGrants(d); statsGrants(d); boardGrants(d); payGrants(d); guideGrants(d); calendarGrants(d); taskGrants(d); dayGrants(d)
    // Work lists for the background mailbox check and scoring. Without these, every round read the whole database and froze the site (2026-12-19).
    // Each WHERE must stay word for word the same as the query in mailcheck.ts, or SQLite will not use the index.
    d.exec(`CREATE INDEX IF NOT EXISTS found_mail_todo ON found(find_id, k) WHERE mail_todo=1;
      CREATE INDEX IF NOT EXISTS found_guess_todo ON found(find_id, k) WHERE guess IS NULL AND person<>'' AND website<>'';
      CREATE INDEX IF NOT EXISTS leads_mail_todo ON leads(id) WHERE deleted_at IS NULL AND email IS NOT NULL AND email<>'' AND (email_status IS NULL OR email_status='');
      CREATE INDEX IF NOT EXISTS leads_guess_todo ON leads(id) WHERE deleted_at IS NULL AND guess IS NULL AND dm_name IS NOT NULL AND dm_name<>'' AND website IS NOT NULL AND website<>'';
      CREATE INDEX IF NOT EXISTS leads_score_todo ON leads(id) WHERE deleted_at IS NULL AND ((email IS NOT NULL AND email<>'' AND email_score IS NULL) OR (dm_name IS NOT NULL AND dm_name<>'' AND dm_score IS NULL))`)
    // Data sheets and leads became two things on December 16, 2026. Once, everyone already spoken to is moved to leads.
    if (!d.prepare("SELECT 1 x FROM settings WHERE key='leads_split'").get()) { d.exec("UPDATE leads SET lead_at=COALESCE(last_called_at, updated_at, created_at) WHERE lead_at IS NULL AND (sheet_id IS NULL OR stage NOT IN ('New lead','Contacted') OR EXISTS (SELECT 1 FROM calls c WHERE c.lead_id=leads.id AND c.human=1 AND c.deleted_at IS NULL))"); d.exec("INSERT INTO settings (key, value) VALUES ('leads_split','true')") }
    prepareWorkspace(d)
    d.exec('COMMIT')
  } catch (e) { d.exec('ROLLBACK'); d.close(); throw e }
  watchFound(d); db = d; return inIcl() ? (icl ??= openWorkspace(config.dbFile)) : d
}
/** Lead quality out of 100, kept by the database itself so every way a business is added or changed keeps it right: confirmed 25, phone 20, a usable email 10 (20 when it is sure), a decision maker's name 20, website 10, address 5. */
export const QUALITY = (x = '') => `(CASE WHEN COALESCE(${x}flag,'')='' THEN 25 ELSE 0 END + CASE WHEN COALESCE(${x}phone,'')<>'' THEN 20 ELSE 0 END + CASE WHEN COALESCE(${x}email,'')<>'' AND COALESCE(${x}email_status,'') NOT IN ('Mailbox does not exist','Bounced','bad','bounced') THEN (CASE WHEN ${x}email_score>=70 OR ${x}email_status IN ('Server accepts it','ok') THEN 20 ELSE 10 END) ELSE 0 END + CASE WHEN COALESCE(${x}dm_name,'')<>'' THEN 20 ELSE 0 END + CASE WHEN COALESCE(${x}website,'')<>'' THEN 10 ELSE 0 END + CASE WHEN COALESCE(${x}address,'')<>'' THEN 5 ELSE 0 END)`
function leadQuality(d: DatabaseSync) {
  const q = QUALITY('NEW.')
  d.exec(`CREATE TRIGGER IF NOT EXISTS leads_quality1_i AFTER INSERT ON leads WHEN NEW.quality IS NOT ${q} BEGIN UPDATE leads SET quality=${q} WHERE rowid=NEW.rowid; END;
    CREATE TRIGGER IF NOT EXISTS leads_quality1_u AFTER UPDATE OF flag, phone, email, email_status, email_score, dm_name, website, address, quality ON leads WHEN NEW.quality IS NOT ${q} BEGIN UPDATE leads SET quality=${q} WHERE rowid=NEW.rowid; END;
    CREATE INDEX IF NOT EXISTS leads_quality ON leads(sheet_id, quality)`)
}
/** Scores every business that has no score yet, 2,000 at a time by row number, so a big database never holds the server up. Runs once after the start. */
export function fillLeadQuality(done: () => void) {
  const d = database(); if (d.prepare("SELECT 1 x FROM settings WHERE key='lead_quality_v1'").get()) return done()
  const top = Number((d.prepare('SELECT COALESCE(MAX(rowid),0) n FROM leads').get() as any).n); let at = 0
  const step = () => { try { d.prepare(`UPDATE leads SET quality=${QUALITY()} WHERE rowid>? AND rowid<=? AND quality IS NOT ${QUALITY()}`).run(at, at + 2000); at += 2000; if (at < top) { setTimeout(step, 150).unref(); return } d.exec("INSERT OR REPLACE INTO settings (key, value) VALUES ('lead_quality_v1','true')"); done() } catch { setTimeout(step, 5000).unref() } }
  step()
}
/** Once, when the setter scoreboard and commissions arrived (December 20, 2026): people who already call or run the callers see the scoreboard, and the setter leader sees commissions and every meeting. */
function salesGrants(d: DatabaseSync) {
  if (d.prepare("SELECT 1 x FROM settings WHERE key='grants_sales_v1'").get()) return
  for (const u of d.prepare("SELECT u.id, u.role, u.grants, s.badge FROM users u LEFT JOIN staff s ON s.user_id=u.id AND s.deleted_at IS NULL WHERE u.role NOT IN ('owner','admin')").all() as any[]) {
    let g: any = {}; try { g = JSON.parse(u.grants || '{}') ?? {} } catch { g = {} }
    const lead = u.badge === 'Lead appointment setter', boss = u.role === 'sales_manager'; let ch = false
    if (g.scoreboard === undefined && ((g.setterhub ?? 0) >= 1 || (g.appointments ?? 0) >= 1 || lead || boss)) { g.scoreboard = boss ? 4 : 2; ch = true }
    if (g.commissions === undefined && (lead || boss)) { g.commissions = boss ? 4 : 2; ch = true }
    if (lead && (g.meetings ?? 0) < 3) { g.meetings = 3; ch = true }
    if (ch) d.prepare('UPDATE users SET grants=? WHERE id=?').run(JSON.stringify(g), u.id)
  }
  d.exec("INSERT INTO settings (key, value) VALUES ('grants_sales_v1','true')")
}
/** Once, when setter statistics and reports arrived (December 22, 2026): whoever could already see calling numbers sees the same people's numbers here, and the setter leader sees everybody's. */
function statsGrants(d: DatabaseSync) {
  if (d.prepare("SELECT 1 x FROM settings WHERE key='grants_setterstats_v1'").get()) return
  for (const u of d.prepare("SELECT u.id, u.role, u.grants, s.badge FROM users u LEFT JOIN staff s ON s.user_id=u.id AND s.deleted_at IS NULL WHERE u.role NOT IN ('owner','admin')").all() as any[]) {
    let g: any = {}; try { g = JSON.parse(u.grants || '{}') ?? {} } catch { g = {} }
    const all = u.badge === 'Lead appointment setter' || u.role === 'sales_manager' || (g.appointments ?? 0) >= 2, own = (g.appointments ?? 0) >= 1 || (g.setterhub ?? 0) >= 1; if (!all && !own) continue
    for (const k of ['setterstats', 'setterreports']) if (g[k] === undefined) g[k] = all ? 2 : 1
    d.prepare('UPDATE users SET grants=? WHERE id=?').run(JSON.stringify(g), u.id)
  }
  d.exec("INSERT INTO settings (key, value) VALUES ('grants_setterstats_v1','true')")
}
/** Once, when the scoreboard and setter statistics became one page (December 22, 2026): nobody sees more or less than before. Whoever saw everybody's statistics still does; whoever saw the rankings keeps them, with the details of their own numbers only. */
function boardGrants(d: DatabaseSync) {
  if (d.prepare("SELECT 1 x FROM settings WHERE key='grants_board_v1'").get()) return
  for (const u of d.prepare("SELECT id, grants FROM users WHERE role NOT IN ('owner','admin')").all() as any[]) {
    let g: any = {}; try { g = JSON.parse(u.grants || '{}') ?? {} } catch { g = {} }
    if (g.scoreboard === undefined && g.setterstats === undefined) continue
    g.scoreboard = (g.setterstats ?? 0) >= 2 ? g.setterstats : (g.setterstats ?? 0) >= 1 || (g.scoreboard ?? 0) >= 1 ? 1 : 0; delete g.setterstats
    d.prepare('UPDATE users SET grants=? WHERE id=?').run(JSON.stringify(g), u.id)
  }
  d.exec("INSERT INTO settings (key, value) VALUES ('grants_board_v1','true')")
}
/** Once, when the payment tracker became a plain list of payments (December 22, 2026): the second setting it had, for the month's salaries, is gone. Nobody can open more than before. */
function payGrants(d: DatabaseSync) {
  if (d.prepare("SELECT 1 x FROM settings WHERE key='grants_pay_v1'").get()) return
  for (const u of d.prepare("SELECT id, grants FROM users WHERE grants LIKE '%payroll%'").all() as any[]) { let g: any = {}; try { g = JSON.parse(u.grants || '{}') ?? {} } catch { continue } delete g.payroll; delete g['view:payroll']; d.prepare('UPDATE users SET grants=? WHERE id=?').run(JSON.stringify(g), u.id) }
  d.exec("INSERT INTO settings (key, value) VALUES ('grants_pay_v1','true')")
}
/** Once, when the first-day guide arrived (December 22, 2026): whoever works in the setter hub can read it from the start. */
function guideGrants(d: DatabaseSync) {
  if (d.prepare("SELECT 1 x FROM settings WHERE key='grants_guide_v1'").get()) return
  for (const u of d.prepare("SELECT id, grants FROM users WHERE role NOT IN ('owner','admin')").all() as any[]) { let g: any = {}; try { g = JSON.parse(u.grants || '{}') ?? {} } catch { continue } if (g.guide !== undefined || !((g.setterhub ?? 0) >= 1 || (g.dialer ?? 0) >= 2)) continue; g.guide = 1; d.prepare('UPDATE users SET grants=? WHERE id=?').run(JSON.stringify(g), u.id) }
  d.exec("INSERT INTO settings (key, value) VALUES ('grants_guide_v1','true')")
}
/** Once, when the daily setter reports got their own page (January 1, 2027): the setter leader and whoever saw everybody's daily log see every report, a setter their own. */
function dayGrants(d: DatabaseSync) {
  if (d.prepare("SELECT 1 x FROM settings WHERE key='grants_setterdays_v1'").get()) return
  for (const u of d.prepare("SELECT u.id, u.grants, s.badge FROM users u LEFT JOIN staff s ON s.user_id=u.id AND s.deleted_at IS NULL WHERE u.role NOT IN ('owner','admin')").all() as any[]) {
    let g: any = {}; try { g = JSON.parse(u.grants || '{}') ?? {} } catch { continue }
    const n = u.badge === 'Lead appointment setter' || (g.daylog ?? 0) >= 2 ? 2 : (g.daylog ?? 0) >= 1 ? 1 : 0; if (!n || g.setterdays !== undefined) continue
    g.setterdays = n; d.prepare('UPDATE users SET grants=? WHERE id=?').run(JSON.stringify(g), u.id)
  }
  d.exec("INSERT INTO settings (key, value) VALUES ('grants_setterdays_v1','true')")
}
/** Once, on December 31, 2026, the five calendar permissions became one that everybody has. Whoever could add events still can.
 *  What is already on the calendar stays with the people who could see it, until somebody chooses otherwise. */
function calendarGrants(d: DatabaseSync) {
  if (d.prepare("SELECT 1 x FROM settings WHERE key='grants_calendar_v1'").get()) return
  let boss = ''; try { boss = JSON.parse(String(d.prepare("SELECT value FROM settings WHERE key='executive_admin_id'").get()?.value ?? 'null')) ?? '' } catch { /* none was chosen */ }
  const kinds = ['general', 'meetings', 'interviews'], could: Record<string, string[]> = { general: [], meetings: [], interviews: [] }
  for (const u of d.prepare("SELECT id, status, grants FROM users WHERE role NOT IN ('owner','admin')").all() as any[]) {
    let g: any = {}; try { g = JSON.parse(u.grants || '{}') ?? {} } catch { /* nothing readable was saved */ }
    const at = (k: string) => Number(g['cal_' + k] ?? (u.id === boss ? 3 : 0))
    if (u.status === 'active') for (const k of kinds) if (at(k) >= 2) could[k]!.push(u.id)
    if (kinds.some((k) => at(k) >= 3)) g.calendar = 3
    for (const k of Object.keys(g)) if (/^(view:)?cal_/.test(k)) delete g[k]
    if (u.grants) d.prepare('UPDATE users SET grants=? WHERE id=?').run(JSON.stringify(g), u.id)
  }
  const label: Record<string, string | null> = { general: null, meetings: 'meeting', interviews: 'interview' }, at = new Date().toISOString()
  for (const t of ['company_events', 'company_series']) for (const k of kinds) d.prepare(`UPDATE ${t} SET people=?, label=?, mark=id, timed_at=? WHERE category=?`).run(JSON.stringify(could[k]), label[k] ?? null, at, k)
  d.exec("INSERT INTO settings (key, value) VALUES ('grants_calendar_v1','true')")
}
/** Once, on January 1, 2027, tasks got three permissions: none, their own, or everybody's. Everyone has their own from now on.
 *  Whoever could change everybody's still can. Whoever could only look at everybody's keeps their own. */
export function taskGrants(d: DatabaseSync) {
  if (d.prepare("SELECT 1 x FROM settings WHERE key='grants_tasks_v1'").get()) return
  for (const u of d.prepare("SELECT id, grants FROM users WHERE grants IS NOT NULL AND role NOT IN ('owner','admin')").all() as any[]) {
    let g: any = null; try { g = JSON.parse(u.grants) } catch { /* nothing readable was saved */ }
    if (!g || typeof g !== 'object') continue
    if (Number(g.tasks) >= 3) g.tasks = 4; else delete g.tasks
    delete g['view:tasks']; d.prepare('UPDATE users SET grants=? WHERE id=?').run(JSON.stringify(g), u.id)
  }
  for (const t of ['tasks', 'icl_tasks']) if (d.prepare("SELECT 1 x FROM sqlite_master WHERE type='table' AND name=?").get(t)) d.exec(`UPDATE ${t} SET status='To do' WHERE status='Doing'`)
  d.exec("INSERT INTO settings (key, value) VALUES ('grants_tasks_v1','true')")
}
/** Adds a column for every field that has none yet. Nothing is ever removed. */
export function addColumns() { const d = db ?? (database(), db!); let added = 0; for (const r of RESOURCES) { const have = new Set(d.prepare(`PRAGMA table_info(${r.key})`).all().map((c: any) => c.name)); for (const f of r.fields) if (!have.has(f.k) && /^[a-z0-9_]+$/.test(f.k)) { d.exec(`ALTER TABLE ${r.key} ADD COLUMN ${f.k} ${numeric.has(f.t) ? 'REAL' : 'TEXT'}`); added++ } } if (added) { prepareWorkspace(d); icl?.close(); icl = null; cache.clear(); cachedFor = null } }
export function closeDb() { forgetFound(); icl?.close(); icl = null; db?.close(); db = null; cache.clear(); cachedFor = null }
export const now = () => new Date().toISOString()
export const uuid = () => crypto.randomUUID()
type V = SQLInputValue | undefined | boolean | object
const bind = (v: V): SQLInputValue => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v !== null && typeof v === 'object' && !(v instanceof Uint8Array) ? JSON.stringify(v) : (v as SQLInputValue))
const cache = new Map<string, ReturnType<DatabaseSync['prepare']>>(); let cachedFor: DatabaseSync | null = null
const prep = (sql: string) => { const d = database(); if (cachedFor !== db) { cache.clear(); cachedFor = db } const key = (d === icl ? 'i:' : 'o:') + sql; let s = cache.get(key); if (!s) { s = d.prepare(sql); if (cache.size > 900) cache.clear(); cache.set(key, s) } return s }
/** Any single database step over 1.5 seconds is written to the server log, so a slow spot names itself. */
const timed = <T>(sql: string, f: () => T): T => { const t = Date.now(), out = f(), ms = Date.now() - t; if (ms > 1500 && !config.test) process.stdout.write(JSON.stringify({ t: new Date().toISOString(), level: 'warn', msg: 'slow database step', ms, sql: sql.replace(/\s+/g, ' ').slice(0, 220) }) + '\n'); return out }
export const one = <T = any>(sql: string, ...p: V[]): T | undefined => timed(sql, () => prep(sql).get(...p.map(bind)) as T | undefined)
export const all = <T = any>(sql: string, ...p: V[]): T[] => timed(sql, () => prep(sql).all(...p.map(bind)) as T[])
export const run = (sql: string, ...p: V[]) => timed(sql, () => Number(prep(sql).run(...p.map(bind)).changes))
export const count = (sql: string, ...p: V[]) => Number(Object.values(one(sql, ...p) ?? { n: 0 })[0] ?? 0)
export function insert(table: string, row: Record<string, V>) { const k = Object.keys(row); run(`INSERT INTO ${table} (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`, ...k.map((x) => row[x])); return row }
export function update(table: string, id: string, set: Record<string, V>) { const k = Object.keys(set); if (!k.length) return 0; return run(`UPDATE ${table} SET ${k.map((x) => x + '=?').join(',')} WHERE id=?`, ...k.map((x) => set[x]), id) }
let depth = 0
export function tx<T>(f: () => T): T { if (depth) return f(); const d = database(); d.exec('BEGIN IMMEDIATE'); depth++; try { const r = f(); d.exec('COMMIT'); return r } catch (e) { d.exec('ROLLBACK'); throw e } finally { depth-- } }
export const json = <T = any>(v: unknown, fallback: T): T => { if (typeof v !== 'string' || !v) return fallback; try { return JSON.parse(v) as T } catch { return fallback } }
const settingKey = (key:string) => inIcl() && ['rubric','kpis','review_rules','auto_review','projections'].includes(key) ? 'icl:'+key : key
export const setting = <T = any>(key: string, fallback: T): T => json(one('SELECT value FROM settings WHERE key=?', settingKey(key))?.value, fallback)
export const saveSetting = (key: string, value: unknown) => { run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', settingKey(key), JSON.stringify(value)) }
