// A business becomes a client: when its deal is won, or when an approved VA from its shortlist is assigned to it. Everything the lead and the proposal say goes along.
import { peopleWith, type Actor } from './auth.ts'
import { insert, now, one, uuid } from './db.ts'
import { rowZone } from './geo.ts'
import { notify } from './notify.ts'
import { today } from './time.ts'
import { INDUSTRIES } from '../shared/schema.ts'
import { E } from '../shared/zones.ts'

type From = { lead_id?: string | null; name: string; one_time?: number | null; amount?: number | null; owner_id?: string | null; contact_name?: string | null; phone?: string | null; email?: string | null }
/** Makes the client, unless that business already is one. Gives back its number either way. */
export function clientFrom(a: Actor, r: From): string {
  const l = r.lead_id ? one('SELECT * FROM leads WHERE id=?', r.lead_id) : null, name = l?.business_name ?? r.name, had = one('SELECT id FROM clients WHERE (lead_id=? OR LOWER(name)=LOWER(?)) AND deleted_at IS NULL', r.lead_id ?? '-', name); if (had) return had.id
  const p = one("SELECT * FROM proposals WHERE (lead_id=? OR (? IS NULL AND LOWER(TRIM(name))=LOWER(TRIM(?)))) AND status<>'Lost' AND deleted_at IS NULL ORDER BY status='Won' DESC, COALESCE(sent_on,created_at) DESC LIMIT 1", r.lead_id ?? '-', r.lead_id ?? null, r.name), id = uuid()
  insert('clients', { id, name, status: 'Onboarding', contact_name: r.contact_name || l?.dm_name || p?.contact_name, contact_title: l?.dm_title, phone: r.phone || l?.phone || p?.phone, email: r.email || l?.email || p?.email, website: l?.website, address: l?.address || p?.address, city: l?.town || p?.town, state: l?.state || p?.state, zip: l?.zip_code || p?.zip_code, lat: l?.lat ?? p?.lat, lon: l?.lon ?? p?.lon, timezone: l?.state || p?.state ? rowZone(l?.state ? l : { state: p.state, zip_code: p.zip_code, town: p.town }) : E, industry: INDUSTRIES.includes(l?.industry) ? l.industry : null, service: p?.service || 'Virtual assistant', scope: p?.scope, bill_rate: p?.rate, hours_month: p?.hours_week ? Math.round((p.hours_week * 52) / 12) : null, project_fee: r.one_time ?? p?.one_time, monthly_fee: r.amount || p?.monthly, start_date: today(), lead_id: r.lead_id ?? null, created_at: now(), updated_at: now(), created_by: a.userId })
  notify([...peopleWith('clients', 3), r.owner_id], { title: 'New client won', body: `${name} is ready for onboarding.`, link: '/r/clients', kind: 'ops', except: a.userId }); return id
}
