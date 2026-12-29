import { z } from 'zod'
import { level, part, type Actor } from './auth.ts'
import { AppError, denied, notFound } from './config.ts'
import { all, one, json, now, run, insert, uuid, update, tx, saveSetting, setting } from './db.ts'
import { keepHistory, phoneNorm } from './crud.ts'
import { biz, own } from './senders.ts'
import { notify } from './notify.ts'
import type { Route } from './http.ts'
import { signals, USUAL_WAGE } from '../shared/desk.ts'
import { DateTime } from 'luxon'

const live = (a: Actor, id: string) =>
  level(a, 'dialer') >= 3 && one('SELECT 1 FROM dial_sessions WHERE lead_id=? AND user_id=? AND ended_at IS NULL', id, a.userId)
export function prospect(a: Actor, id: string) {
  if (level(a, 'leads') < 2 && !live(a, id)) throw denied()
  const l = one('SELECT * FROM leads WHERE deleted_at IS NULL AND id=?', id)
  if (!l) throw notFound()
  return l
}
const fields =
  'l.id,l.business_name,l.industry,l.town,l.state,l.dm_name,l.dm_title,l.email,l.phone,l.website,l.last_outcome,l.last_called_at,l.next_call_at,l.stage,l.do_not_call'
function briefing(a: Actor, l: any) {
  const permitted = level(a, 'leads') >= 2
  if (!l || !permitted) return {}
  return {
    objection: one('SELECT answer FROM objection_uses WHERE workspace=? AND lead_id=? ORDER BY at DESC LIMIT 1', biz(), l)?.answer,
    shortlist:
      level(a, 'shortlists') >= 2
        ? one(
            'SELECT id,title,picked_at FROM shortlists WHERE lead_id=? AND deleted_at IS NULL AND off=0 ORDER BY created_at DESC LIMIT 1',
            l
          )
        : null,
    lead: one('SELECT ' + fields + ' FROM leads l WHERE l.id=? AND l.deleted_at IS NULL', l),
    tags: one('SELECT tags FROM sales_flags WHERE workspace=? AND lead_id=?', biz(), l)?.tags,
    calls:
      level(a, 'calls') >= 2
        ? all(
            'SELECT id,notes,summary,outcome,started_at FROM calls WHERE deleted_at IS NULL AND lead_id=? AND confirmed_at IS NOT NULL ORDER BY started_at DESC LIMIT 3',
            l
          )
        : []
  }
}
function warm(a: Actor, q: Record<string, string>) {
  const states: string[] = [],
    args: string[] = []
  for (const tag of (q.tags || '').split('|').filter(Boolean).slice(0, signals.length)) {
    if (!signals.includes(tag as any)) throw notFound()
    states.push('instr(f.tags,?)>0')
    args.push(JSON.stringify(tag))
  }
  if (states.length) {
    states.push('l.id IN (SELECT lead_id FROM sales_flags WHERE workspace=?)')
    args.push(biz())
  }
  const jobs = level(a, 'hiring_now') >= 2
  const picks =
    level(a, 'shortlists') >= 2 && biz() === 'omira'
      ? 'LEFT JOIN (SELECT lead_id,max(picked_at) picked_at FROM shortlists WHERE picked_at IS NOT NULL AND deleted_at IS NULL AND off=0 GROUP BY lead_id) k ON k.lead_id=l.id'
      : 'LEFT JOIN (SELECT NULL lead_id,NULL picked_at) k ON 0'
  const ads = jobs
    ? "(SELECT title FROM job_ads j WHERE j.lead_id=l.id AND j.state<>'Gone' AND j.way IS NOT NULL ORDER BY found_at DESC LIMIT 1)"
    : 'NULL'
  const mine = level(a, 'followups') >= 2 ? '1' : 'owner_id=?'
  const f = `SELECT lead_id,min(due_at) due,reason,owner_id FROM followups WHERE deleted_at IS NULL AND status='Open' AND ${mine} GROUP BY lead_id`
  if (q.list === 'Hiring') states.push(jobs ? "l.id IN (SELECT lead_id FROM job_ads WHERE state<>'Gone' AND way IS NOT NULL)" : '0')
  if (q.list === 'Hot')
    states.push(
      "l.id IN (SELECT lead_id FROM sales_flags WHERE workspace=? UNION SELECT id FROM leads WHERE last_outcome IN ('Interested','Email requested','Callback requested') UNION SELECT lead_id FROM followups WHERE status='Open' AND deleted_at IS NULL UNION SELECT lead_id FROM shortlists WHERE picked_at IS NOT NULL)"
    )
  if (q.list === 'Hot') args.push(biz())
  if (q.list === 'Hot')
    states.push(
      "(p.due IS NOT NULL OR l.last_outcome IN ('Interested','Email requested','Callback requested') OR f.tags LIKE '%Urgent%' OR f.tags LIKE '%Transfer ready%' OR f.tags LIKE '%Interested%' OR f.tags LIKE '%Needs pricing%' OR f.tags LIKE '%Requested info%' OR f.tags LIKE '%Positive reply%' OR k.picked_at IS NOT NULL)"
    )
  if (q.list !== 'All')
    states.push("coalesce(l.do_not_call,0)=0 AND coalesce(l.stage,'') NOT IN ('Won','Lost') AND coalesce(l.flag,'')<>'Wrong number'")
  if (q.search) {
    states.push('(l.business_name LIKE ? OR l.dm_name LIKE ? OR l.industry LIKE ?)')
    args.push(...Array(3).fill('%' + q.search.slice(0, 80) + '%'))
  }
  const offset = Math.min(1000000, Math.max(0, Number.parseInt(q.offset || '0') || 0))
  const rows = all(
    `SELECT ${fields},f.tags,f.at,p.due,p.reason,k.picked_at,(SELECT name FROM users WHERE id=coalesce(p.owner_id,f.owner,l.owner_id)) owner,${ads} job,${jobs ? "(SELECT id FROM job_ads j WHERE j.lead_id=l.id AND j.state<>'Gone' AND j.way IS NOT NULL ORDER BY found_at DESC LIMIT 1)" : 'NULL'} ad FROM leads l ${picks} LEFT JOIN sales_flags f ON f.lead_id=l.id AND f.workspace=?
   LEFT JOIN (${level(a, 'followups') ? f : 'SELECT NULL lead_id,NULL due,NULL reason,NULL owner_id'}) p ON p.lead_id=l.id
   WHERE l.deleted_at IS NULL ${states.map((x) => ' AND ' + x).join('')}
   ORDER BY CASE WHEN p.due<=? THEN 0 WHEN f.tags LIKE '%Urgent%' THEN 1 WHEN f.tags LIKE '%Transfer ready%' THEN 2 WHEN p.due IS NOT NULL THEN 3 ELSE 4 END,p.due,coalesce(f.at,l.last_called_at) DESC,l.id LIMIT 51 OFFSET ?`,
    biz(),
    ...(mine !== '1' && level(a, 'followups') ? [a.userId] : []),
    ...args,
    now(),
    offset
  )
  return rows.map((l) => ({
    ...l,
    jobDetails: l.ad ? one('SELECT snippet,posted_on,found_at,url,role FROM job_ads WHERE id=?', l.ad) : null
  }))
}
export function deskRoutes(route: Route) {
  // What assistants usually earn, in naira an hour. Only for people who may see salaries.
  const wages = () => ({ ...USUAL_WAGE, ...setting<Partial<typeof USUAL_WAGE>>(own('va_wage'), {}) })
  route('GET', '/api/desk/wage', { quiet: true }, (a) => {
    if (part(a, 'staff.pay') < 2) throw denied()
    return { ...wages(), edit: part(a, 'staff.pay') >= 3 }
  })
  const naira = z.number().positive().max(1_000_000).optional()
  route('PUT', '/api/desk/wage', { about: 'Changed the usual assistant wage', body: z.object({ full: naira, part: naira }) }, (a, q) => {
    if (part(a, 'staff.pay') < 3) throw denied()
    const was = wages(),
      next = { full: q.body.full ?? was.full, part: q.body.part ?? was.part }
    saveSetting(own('va_wage'), next)
    q.note({ detail: { was, now: next } })
    return next
  })
  route('GET', '/api/desk/leads', { needs: ['leads', 2] }, (a, q) => warm(a, q.query))
  route(
    'POST',
    '/api/desk/objection',
    { needs: ['dialer', 3], body: z.object({ call: z.string(), id: z.string() }), quiet: true },
    (a, q) => {
      const c = one('SELECT lead_id FROM dial_sessions WHERE call_id=? AND user_id=? AND ended_at IS NULL', q.body.call, a.userId)
      const o = one("SELECT name FROM playbook WHERE id=? AND status='Approved' AND kind='Objections' AND deleted_at IS NULL", q.body.id)
      if (!c || !o) throw notFound()
      run('INSERT OR IGNORE INTO objection_uses VALUES(?,?,?,?,?)', biz(), q.body.call, c.lead_id, o.name, now())
    }
  )
  route(
    'POST',
    '/api/desk/mark',
    { body: z.object({ id: z.string(), tag: z.enum(signals), on: z.boolean() }), about: 'Updated prospect details' },
    (a, q) => {
      const { id, tag, on } = q.body
      if (level(a, 'leads') < 3 && !live(a, id)) throw denied()
      prospect(a, id)
      const tags = new Set<string>(JSON.parse(one('SELECT tags FROM sales_flags WHERE workspace=? AND lead_id=?', biz(), id)?.tags || '[]'))
      if (on) tags.add(tag)
      else tags.delete(tag)
      run('INSERT OR REPLACE INTO sales_flags VALUES(?,?,?,?,?)', biz(), id, JSON.stringify([...tags]), a.userId, now())
      return [...tags]
    }
  )
  route(
    'POST',
    '/api/desk/correct',
    {
      needs: ['dialer', 3],
      about: 'Corrected sheet contact during a call',
      body: z.object({
        id: z.string(),
        phone: z.string().trim().max(40),
        dm_name: z.string().trim().max(120),
        email: z.union([z.email().max(200), z.literal('')]),
        was: z.string()
      })
    },
    (a, q) =>
      tx(() => {
        const { id, was, ...b } = q.body
        if (!live(a, id)) throw denied()
        const l = prospect(a, id),
          number = phoneNorm(b.phone)
        if (l.updated_at !== was) throw new AppError(409, 'stale', 'This contact changed. Refresh and check before saving.')
        if (
          b.phone !== l.phone &&
          (number.length < 7 ||
            number.length > 15 ||
            !/^[+() .0-9-]+$/.test(b.phone) ||
            l.do_not_call ||
            one('SELECT 1 FROM leads WHERE phone_norm=? AND do_not_call=1', number))
        )
          throw new AppError(422, 'phone', 'Check the number and do-not-call status.')
        const changes = Object.fromEntries(
          Object.entries(b)
            .filter(([k, v]) => v !== (l[k] || ''))
            .map(([k, v]) => [k, [l[k], v]])
        )
        update('leads', id, { ...b, phone_norm: number, updated_at: now() })
        keepHistory(a, 'leads', id, 'changed', changes)
        return { ok: true }
      })
  )
  route(
    'POST',
    '/api/desk/transfer',
    {
      needs: ['dialer', 3],
      body: z.object({ id: z.string(), closer: z.string(), note: z.string().max(2000) }),
      about: 'Sent live transfer brief'
    },
    (a, q) => {
      const { id, closer, note } = q.body
      if (!live(a, id) || !one("SELECT id FROM users WHERE id=? AND status='active' AND role IN ('owner','admin','sales_manager')", closer))
        throw denied()
      const l = prospect(a, id)
      insert('handoffs', { workspace: biz(), id: uuid(), lead_id: id, setter: a.userId, closer, note, at: now() })
      notify([closer], {
        title: 'Live transfer · ' + l.business_name.slice(0, 76),
        body: 'From ' + a.name + '. Open the call brief.',
        link: '/sales/desk',
        kind: 'sales',
        must: true
      })
      return { ok: true }
    }
  )
  route('GET', '/api/desk/briefs', { quiet: true }, (a) => {
    const t = DateTime.utc()
    const rows = all(
      'SELECT h.id,h.lead_id,h.note reason,h.at starts_at,u.name setter FROM handoffs h LEFT JOIN users u ON u.id=h.setter WHERE h.workspace=? AND h.closer=? AND h.done IS NULL AND h.at>? ORDER BY h.at DESC',
      biz(),
      a.userId,
      t.minus({ hours: 4 }).toISO()
    )
    if (level(a, 'meetings'))
      rows.push(
        ...all(
          "SELECT id,lead_id,title,starts_at,reason,phone,email,contact_name,link,mode,minutes FROM meetings WHERE closer_id=? AND starts_at BETWEEN ? AND ? AND status IN ('Scheduled','Confirmed','Held') AND deleted_at IS NULL ORDER BY starts_at",
          a.userId,
          t.minus({ days: 1 }).toISO(),
          t.plus({ minutes: 5 }).toISO()
        ).filter((m) => Date.parse(m.starts_at) + (m.minutes || 30) * 60000 > Date.now())
      )
    return rows.map((m) => ({ ...m, ...briefing(a, m.lead_id) }))
  })
  route('POST', '/api/desk/done', { body: z.object({ id: z.string() }) }, (a, q) => {
    run('UPDATE handoffs SET done=? WHERE workspace=? AND closer=? AND id=?', now(), biz(), a.userId, q.body.id)
  })
  route('GET', '/api/desk/coach', { needs: ['calls', 1] }, (a) => {
    const stats = all(
      `SELECT u.name,count(*) dials,sum(c.human) spoke,sum(c.dm_reached) dm,sum(c.got_booking) booked,sum(c.email_got) emails,
      sum(CASE WHEN m.status='Held' THEN 1 ELSE 0 END) held, round(avg(c.wrap_seconds)) wrap
      FROM calls c JOIN users u ON u.id=c.user_id LEFT JOIN meetings m ON m.id=c.meeting_id AND m.deleted_at IS NULL
      WHERE c.confirmed_at>=? AND c.deleted_at IS NULL AND (? OR c.user_id=?) GROUP BY u.id ORDER BY booked DESC`,
      DateTime.utc().minus({ days: 30 }).toISO(),
      level(a, 'calls') >= 2 && level(a, 'meetings') >= 2,
      a.userId
    )
    const examples = all(
      'SELECT id,title,review,started_at,outcome FROM calls WHERE user_id=? AND deleted_at IS NULL AND review IS NOT NULL AND started_at>=? ORDER BY started_at DESC LIMIT 20',
      a.userId,
      DateTime.utc().minus({ days: 1 }).toISO()
    )
      .flatMap((c) => {
        const review = json<any>(c.review, {}),
          quotes = review.conversion?.quotes?.length
            ? review.conversion.quotes
            : (review.items || []).filter((x: any) => x.quote && x.at != null)
        return quotes.length
          ? [
              {
                id: c.id,
                title: c.title,
                outcome: c.outcome,
                quotes: quotes.slice(0, 4),
                tip: review.conversion?.tip || review.improve,
                retry: review.conversion?.retry
              }
            ]
          : []
      })
      .slice(0, 2)
    const objections = all(
      `SELECT o.answer,count(*) uses,sum(c.got_booking) booked,${level(a, 'closing') >= 2 ? "count(distinct CASE WHEN EXISTS (SELECT 1 FROM clients cl JOIN client_payments p ON p.client_id=cl.id WHERE cl.lead_id=o.lead_id AND cl.deleted_at IS NULL AND p.deleted_at IS NULL AND p.actual>0 AND p.status IN ('Paid','Part paid') AND p.month>=substr(o.at,1,7)) THEN o.lead_id END)" : 'NULL'} paying FROM objection_uses o JOIN calls c ON c.id=o.call_id WHERE o.workspace=? AND c.deleted_at IS NULL AND o.at>=? AND (? OR c.user_id=?) GROUP BY o.answer ORDER BY uses DESC`,
      biz(),
      DateTime.utc().minus({ days: 30 }).toISO(),
      level(a, 'calls') >= 2,
      a.userId
    )
    return { stats, examples, objections }
  })
  route('GET', '/api/desk/sources', { needs: ['closing', 2] }, () => {
    const month = DateTime.now().setZone('America/New_York').toFormat('yyyy-MM')
    return all(
      `WITH activity AS (
      SELECT lead_id,count(*) dials,count(distinct CASE WHEN m.status='Held' AND m.deleted_at IS NULL THEN c.meeting_id END) held
      FROM (SELECT lead_id,meeting_id FROM calls WHERE confirmed_at IS NOT NULL AND deleted_at IS NULL) c
      LEFT JOIN (SELECT id,status,deleted_at FROM meetings) m ON m.id=c.meeting_id GROUP BY lead_id
    ), paid AS (
      SELECT c.id,c.lead_id,count(distinct p.month) months,sum(CASE WHEN p.month=? THEN p.actual ELSE 0 END) collected
      FROM clients c JOIN client_payments p ON c.id=p.client_id WHERE c.deleted_at IS NULL AND c.service='Virtual assistant'
      AND p.deleted_at IS NULL AND p.actual>0 AND p.status IN ('Paid','Part paid') GROUP BY c.id
    ), funnel AS (
      SELECT coalesce(nullif(l.industry,''),'Unknown') industry,sum(a.dials) dials,sum(a.held) held,0 clients,0 collected,0 months FROM activity a LEFT JOIN main.leads l ON a.lead_id=l.id GROUP BY 1
      UNION ALL
      SELECT coalesce(nullif(l.industry,''),'Unknown'),0,0,count(*),sum(p.collected),sum(p.months) FROM paid p LEFT JOIN main.leads l ON p.lead_id=l.id GROUP BY 1
    ) SELECT industry,sum(dials) dials,sum(held) held,sum(clients) clients,sum(collected) collected,round(sum(months)*1.0/nullif(sum(clients),0),1) months FROM funnel GROUP BY industry ORDER BY collected DESC,clients DESC,dials DESC`,
      month
    )
  })
  route('GET', '/api/desk/closing', { needs: ['closing', 2] }, (a) => {
    const active = all(
      `SELECT c.id,c.name,c.status,c.service,c.hours_month,c.last_paid_on,s.name sheet,l.industry,
      (SELECT min(month) FROM client_payments p WHERE p.client_id=c.id AND p.deleted_at IS NULL AND p.actual>0 AND p.status IN ('Paid','Part paid')) first_paid,
      (SELECT max(month) FROM client_payments p WHERE p.client_id=c.id AND p.deleted_at IS NULL AND p.actual>0 AND p.status IN ('Paid','Part paid')) paid,
      c.start_date,c.skills_needed,n.note,n.due FROM clients c LEFT JOIN main.leads l ON l.id=c.lead_id LEFT JOIN sheets s ON s.id=l.sheet_id LEFT JOIN closing_notes n ON n.entity=c.id AND n.workspace=?
      WHERE c.deleted_at IS NULL AND c.service='Virtual assistant' ORDER BY n.due,c.name`,
      biz()
    )
    const deals = all(
      `SELECT p.id,p.name,p.status,p.monthly,p.lead_id,n.stage,p.sent_on,p.next_step,p.decision_by,n.due,n.note,u.name owner,f.opened,f.downloaded,f.requested FROM proposals p LEFT JOIN closing_notes n ON n.workspace=? AND n.entity=p.id LEFT JOIN users u ON u.id=p.owner_id LEFT JOIN sales_files f ON f.proposal=p.id AND f.workspace=? WHERE p.deleted_at IS NULL AND p.status NOT IN ('Won','Lost') AND p.service='Virtual assistant' ORDER BY coalesce(n.due,p.decision_by,p.sent_on)`,
      biz(),
      biz()
    )
    const selected =
      biz() === 'omira'
        ? all(
            "SELECT s.id,s.business name,s.lead_id,n.stage,s.picked_at sent_on,'Selected VA' status,n.note,n.due FROM shortlists s LEFT JOIN closing_notes n ON n.workspace=? AND n.entity=s.id WHERE s.picked_at IS NOT NULL AND s.deleted_at IS NULL AND s.off=0 AND NOT EXISTS(SELECT 1 FROM proposals p WHERE p.lead_id=s.lead_id AND p.deleted_at IS NULL) AND NOT EXISTS(SELECT 1 FROM clients c WHERE c.lead_id=s.lead_id AND c.deleted_at IS NULL)",
            biz()
          )
        : []
    const checks = all('SELECT * FROM care_checks WHERE workspace=? ORDER BY at DESC', biz())
    const today = DateTime.now().setZone('America/New_York')
    for (const c of active) {
      const list = checks.filter((x) => x.client_id === c.id)
      c.rating = list[0]?.rating
      c.lastCheck = list[0]?.note
      const age = Math.floor(today.startOf('day').diff(DateTime.fromISO(c.start_date || '', { zone: 'America/New_York' }), 'days').days)
      const day = [3, 7, 14, 30].find((d) => age >= d && !list.some((x) => x.step === 'Day ' + d))
      c.step = day ? 'Day ' + day : !list.some((x) => x.step === today.toFormat('yyyy-MM')) ? today.toFormat('yyyy-MM') : null
      c.risk = c.status === 'Paused' || (c.rating <= 2 && c.rating > 0) || (age > 30 && list.length === 0)
      if (c.risk && level(a, 'approved_vas') >= 2 && biz() === 'omira') {
        const terms = String(c.skills_needed || '')
          .toLowerCase()
          .split(/[^a-z]+/)
          .filter((w) => w.length > 3)
        c.options = all(
          "SELECT name,skills FROM approved_vas WHERE deleted_at IS NULL AND status NOT IN ('No longer available','With a client') LIMIT 200"
        )
          .map((v) => ({ name: v.name, score: terms.filter((w) => String(v.skills).toLowerCase().includes(w)).length }))
          .sort((a, b) => b.score - a.score)
          .slice(0, 3)
          .map((v) => v.name)
      }
      delete c.skills_needed
    }
    const prospects = [...deals, ...selected]
    if (level(a, 'leads') >= 2)
      for (const item of prospects)
        if (item.lead_id) item.lead = one('SELECT ' + fields + ' FROM leads l WHERE l.id=? AND l.deleted_at IS NULL', item.lead_id)
    return { active, deals: prospects, month: DateTime.now().setZone('America/New_York').toFormat('yyyy-MM') }
  })
  route(
    'POST',
    '/api/desk/check',
    {
      needs: ['closing', 3],
      about: 'Recorded client check-in',
      body: z.object({
        id: z.string(),
        step: z.string().regex(/^(Day (3|7|14|30)|\d{4}-\d\d)$/),
        rating: z.number().int().min(1).max(5),
        note: z.string().max(1500)
      })
    },
    (a, q) => {
      const { id, step, rating, note } = q.body
      if (!one("SELECT 1 FROM clients WHERE id=? AND deleted_at IS NULL AND service='Virtual assistant'", id)) throw notFound()
      run('INSERT OR REPLACE INTO care_checks VALUES(?,?,?,?,?,?,?)', biz(), id, step, now(), a.userId, rating, note)
    }
  )
  route(
    'POST',
    '/api/desk/closing',
    {
      needs: ['closing', 3],
      about: 'Updated closing plan',
      body: z.object({
        id: z.string(),
        note: z.string().max(1500),
        due: z.string().max(10),
        stage: z.enum(['', 'Negotiating', 'Waiting for signature', 'Waiting for payment', 'Follow up']).default('')
      })
    },
    (a, q) => {
      const { id, note, due } = q.body
      if (
        !one(
          "SELECT id FROM proposals WHERE id=? AND deleted_at IS NULL UNION SELECT id FROM clients WHERE id=? AND deleted_at IS NULL AND service='Virtual assistant'",
          id,
          id
        ) &&
        !(biz() === 'omira' && one('SELECT 1 FROM shortlists WHERE id=? AND deleted_at IS NULL AND picked_at IS NOT NULL', id))
      )
        throw notFound()
      run('INSERT OR REPLACE INTO closing_notes VALUES(?,?,?,?,?,?)', biz(), id, note, due, a.userId, q.body.stage)
    }
  )
}
