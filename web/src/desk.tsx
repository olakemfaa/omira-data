import { useState } from 'react'
import { A, Button, Dialog, Head, Load, Seg, Text } from './ui.tsx'
import { ago, api, can, useAct, useDebounced, useGet, usePage, when } from './lib.ts'
import { Calendar } from './company-calendar.tsx'
import { Tags } from './briefs.tsx'
import { Inbox, Letter, Pitches, Price, write } from './letters.tsx'
import { CallButton } from './phone.tsx'
import { RateLine, useRate, VaPay } from './vapay.tsx'

function JobCost({ snippet }: { snippet: string }) {
  const match = snippet?.match(/\$([\d,.]+)\s*(?:per |\/)(hour|hr|year|yr)/i)
  if (!match) return <small>Advertised pay unavailable. Verify the posting.</small>
  const pay = Number(match[1]!.replaceAll(',', ''))
  if (!pay || !Number.isFinite(pay)) return null
  const cost = pay * (match[2]!.toLowerCase().startsWith('y') ? 1 / 12 : 160)
  return (
    <p>
      Advertised {match[0]} · estimated ${cost.toFixed(2)} per month vs $600 for 160 VA hours. Verify the schedule and responsibilities.
    </p>
  )
}
function Prospects() {
  const [tags, choose] = useState<string[]>([]),
    [list, pick] = useState('Hot'),
    [search, find] = useState(''),
    [page, turn] = useState(0),
    [letter, open] = useState<any>()
  const query = new URLSearchParams({ list, tags: tags.join('|'), search: useDebounced(search), offset: String(page * 50) })
  const d = useGet<any[]>('/api/desk/leads?' + query)
  const tabs = ['Hot', 'All', ...(can('hiring_now') ? ['Hiring'] : [])]
  return (
    <div className="stack">
      <Head title="Hot prospects" text="Due follow-ups first, then urgent leads and transfer requests.">
        <Seg
          label="Lead list"
          value={list}
          onChange={(s) => {
            pick(s)
            turn(0)
          }}
          options={tabs.map((k) => [k, k])}
        />
      </Head>
      <div className="card stack">
        <Text
          label="Search by business, contact or industry"
          value={search}
          onChange={(v) => {
            find(v)
            turn(0)
          }}
        />
        <details open={tags.length > 0 || undefined}>
          <summary>Filter by call answers {tags.length > 0 && '· match all ' + tags.length}</summary>
          <Tags
            selected={tags}
            toggle={(t) => {
              choose(tags.includes(t) ? tags.filter((k) => k !== t) : [...tags, t])
              turn(0)
              if (list === 'Hot') pick('All')
            }}
          />
        </details>
        {tags.length > 0 && (
          <Button
            onClick={() => {
              choose([])
              turn(0)
            }}
          >
            Clear filters
          </Button>
        )}
      </div>
      <Load of={d}>
        {(rows) => (
          <div className="card stack">
            {!rows.length && 'No matching prospects.'}
            {rows.slice(0, 50).map((l) => (
              <div className="desk-item" key={l.id}>
                <div className="stack">
                  <A className="link" to={'/r/leads/' + l.id}>
                    {l.business_name}
                  </A>
                  <small>{[l.dm_name, l.industry, l.town, l.state, l.last_outcome].filter(Boolean).join(' · ')}</small>
                  {l.job && (
                    <details>
                      <summary>
                        Hiring · {l.job} · {(l.jobDetails?.posted_on || l.jobDetails?.found_at)?.slice(0, 10)}
                      </summary>
                      <p>{l.jobDetails?.snippet}</p>
                      <p>
                        Ask about remote tasks such as answering inquiries, scheduling or updating records. Compare the listed pay with $600
                        for 160 VA hours.
                      </p>
                      <JobCost snippet={l.jobDetails?.snippet} />
                      <a className="link" target="_blank" rel="noreferrer" href={l.jobDetails?.url}>
                        {' '}
                        View source ↗
                      </a>
                    </details>
                  )}
                  <small>
                    {l.owner || 'Unassigned'} · {l.last_called_at ? 'Called ' + ago(l.last_called_at) : 'No calls yet'} ·{' '}
                    {l.picked_at ? 'VA selected · arrange interview' : l.reason || 'Review and reach out'}{' '}
                    {l.at ? ' · marked ' + ago(l.at) : ''}
                  </small>
                  {l.due && <strong>Follow up {when(l.due)}</strong>}
                  {l.tags && <p>{JSON.parse(l.tags).join(' · ')}</p>}
                </div>
                {l.do_not_call ? (
                  <b>Do not call</b>
                ) : (
                  <div className="row wrap">
                    {can('dialer', 3) && l.phone && <CallButton leadId={l.id} number={l.phone} title={l.business_name} />}
                    {write('outbox') && <Button onClick={() => open({ lead: l })}>Email</Button>}
                    {write('proposals') && <Button onClick={() => open({ lead: l, pitch: true })}>Proposal</Button>}
                  </div>
                )}
              </div>
            ))}
            {(page > 0 || rows.length > 50) && (
              <div className="row">
                <Button disabled={!page} onClick={() => turn(page - 1)}>
                  Previous
                </Button>
                <Button disabled={rows.length <= 50} onClick={() => turn(page + 1)}>
                  Next
                </Button>
              </div>
            )}
          </div>
        )}
      </Load>
      {letter && <Letter {...letter} close={() => open(null)} />}
    </div>
  )
}
function Pricing() {
  const [hours, set] = useState(160),
    [show, open] = useState(false),
    fx = useRate()
  return (
    <div className="stack">
      <Head title="VA pricing" text="Build a monthly quote while you talk." />
      <div className="va-price">
      <div className="card stack">
        <Price hours={hours} set={set} naira={fx.data?.rate} />
        <RateLine fx={fx} />
        {write('proposals') && (
          <Button kind="main" disabled={hours < 80} onClick={() => open(true)}>
            Use in proposal
          </Button>
        )}
      </div>
      <VaPay hours={hours} fx={fx} />
      </div>
      {show && <Letter pitch initial={hours} close={() => open(false)} />}
    </div>
  )
}
const pct = (n: number, d: number) => (d ? Math.round((100 * n) / d) + '%' : '—')
function Coach() {
  const d = useGet<any[]>('/api/desk/coach')
  return (
    <div className="stack">
      <Head title="Conversion coach" text="Your last 24 hours of reviewed calls and 30 days of outcomes." />
      <Load of={d}>
        {({ stats: rows, examples, objections }: any) => (
          <>
            {examples.length > 0 && (
              <div className="card stack">
                <h2>Practice today</h2>
                {examples.map((x: any) => (
                  <div key={x.id} className="stack">
                    <strong>
                      {x.title} · {x.outcome}
                    </strong>
                    {x.quotes.map((q: any, i: number) => (
                      <p className="soft" key={i}>
                        {q.name || q.kind.replace('_quote', '').replace('_', ' ')} · {Math.round(q.at)}s · “{q.quote}”
                      </p>
                    ))}
                    <p>{x.tip}</p>
                    {x.retry && <p>Consider · {x.retry}</p>}
                  </div>
                ))}
              </div>
            )}
            {objections.length > 0 && (
              <div className="card stack">
                <h2>Approved responses selected</h2>
                {objections.map((x: any) => (
                  <p key={x.answer}>
                    {x.answer} · {x.uses} calls · {x.booked || 0} booked{' '}
                    {x.paying != null ? ' · ' + x.paying + ' linked paying businesses' : ''}
                  </p>
                ))}
              </div>
            )}
            {!rows.length && <p>Log calls to see patterns.</p>}
            {rows.map((s: any, i: number) => {
              const hint =
                s.dials < 20
                  ? 'Keep collecting outcomes before changing your approach.'
                  : !s.spoke
                    ? 'Check numbers and try another calling window.'
                    : s.dm * 2 < s.spoke
                      ? 'Practice the gatekeeper response. Ask for the decision maker’s name and a specific callback time.'
                      : s.booked * 4 < s.dm
                        ? 'Review two decision-maker calls. Ask about their biggest time drain before suggesting a live introduction.'
                        : s.held * 2 < s.booked
                          ? 'Check upcoming appointments before counting no-shows. Confirm the time and reason for meeting.'
                          : 'Review a successful call and share the opener with the team.'
              return (
                <article className="card stack" key={i}>
                  <h2>{s.name}</h2>
                  <div className="desk-line">
                    {[
                      ['Dials', s.dials],
                      ['Spoke', s.spoke],
                      ['Decision makers', s.dm],
                      ['Emails', s.emails],
                      ['Booked', s.booked],
                      ['Held', s.held]
                    ].map(([k, v]) => (
                      <span key={k}>
                        {k} <b>{v || 0}</b>
                      </span>
                    ))}
                  </div>
                  <small>
                    Connect {pct(s.spoke, s.dials)} · DM per conversation {pct(s.dm, s.spoke)} · Bookings per DM {pct(s.booked, s.dm)} ·
                    Average wrap {s.wrap ?? '—'}s
                  </small>
                  <p>{hint}</p>
                  <A className="link" to="/sales/calls">
                    Review calls
                  </A>
                </article>
              )
            })}
          </>
        )}
      </Load>
    </div>
  )
}
function Sources() {
  const d = useGet<any[]>('/api/desk/sources')
  return (
    <Load of={d}>
      {(rows) => (
        <>
          <h2>Paying clients by industry</h2>
          <small>All-time calls and paid clients · collections this month per 1,000 historical dials</small>
          {rows.map((x) => (
            <div key={x.industry} className="desk-item">
              <b>{x.industry}</b>
              <span>
                {x.dials} calls · {x.held} held · {x.clients} paid · {x.months ?? '—'} avg. paid months
              </span>
              <span>
                ${Number(x.collected).toFixed(2)} collected · {x.dials ? '$' + ((x.collected * 1000) / x.dials).toFixed(2) : '—'} per 1k
              </span>
            </div>
          ))}
        </>
      )}
    </Load>
  )
}
function Closing() {
  const [email, compose] = useState<any>(),
    d = useGet<any>('/api/desk/closing', 60),
    [tab, pick] = useState('Open deals'),
    [row, edit] = useState<any>(),
    [busy, act] = useAct()
  return (
    <div className="stack">
      <Head title="Closing board" text="Virtual assistant clients with recorded payments. Each client counts once." />
      <Load of={d}>
        {(x) => {
          const paid = x.active.filter((c: any) => c.paid === x.month && c.status === 'Active'),
            wins = x.active.filter((c: any) => c.first_paid === x.month)
          const care = x.active.filter((c: any) => ['Active', 'Onboarding', 'Paused'].includes(c.status))
          const sources = new Map<string, number>()
          for (const c of x.active.filter((c: any) => c.first_paid)) {
            const k = [c.sheet || 'No linked sheet', c.industry].filter(Boolean).join(' · ')
            sources.set(k, (sources.get(k) || 0) + 1)
          }
          const rows =
            tab === 'Open deals'
              ? x.deals
              : tab === 'New wins'
                ? wins
                : tab === 'Stalled'
                  ? x.deals.filter(
                      (c: any) => Date.parse(c.due || c.decision_by || c.sent_on) < Date.now() - (c.due || c.decision_by ? 0 : 7 * 86400000)
                    )
                  : care
          const deal = tab === 'Open deals' || tab === 'Stalled'
          const near = x.deals.filter(
            (c: any) => Date.parse(c.decision_by) >= Date.now() && Date.parse(c.decision_by) < Date.now() + 604800000
          ).length
          return (
            <>
              <div className="card stack">
                <div className="desk-line">
                  <h2>{paid.length} / 40 active paying clients</h2>
                  <strong>
                    {wins.length} first payments · {x.month}
                  </strong>
                  <span>
                    {x.deals.length} opportunities · ${x.deals.reduce((n: number, c: any) => n + Number(c.monthly || 0), 0).toFixed(2)}{' '}
                    potential / month · {near} decisions in 7 days ·{' '}
                    {x.deals.filter((c: any) => c.stage === 'Waiting for signature').length} awaiting signature ·{' '}
                    {x.deals.filter((c: any) => c.stage === 'Waiting for payment').length} awaiting payment ·{' '}
                    {care.filter((c: any) => !c.paid).length} awaiting first payment
                  </span>
                </div>
                <progress style={{ width: '100%', accentColor: 'var(--brand)' }} value={paid.length} max={40} />
                <small>Paid or part paid with a positive collection this billing month. January target · 3 new clients.</small>
              </div>
              <div className="row wrap">
                {['Open deals', 'Stalled', 'New wins', 'Winning sources', 'Client care'].map((t) => (
                  <button className="chip" key={t} aria-pressed={tab === t} onClick={() => pick(t)}>
                    {t}
                  </button>
                ))}
              </div>
              <section className="card stack">
                {tab === 'Winning sources' ? (
                  <>
                    <Sources />
                    <h2>First payments by source · all time</h2>
                    {!sources.size && 'No collected payments yet.'}
                    {[...sources]
                      .sort((a, b) => b[1] - a[1])
                      .map(([k, v]) => (
                        <div className="desk-item" key={k}>
                          {k}
                          <b>{v}</b>
                        </div>
                      ))}
                  </>
                ) : (
                  <>
                    {!rows.length && 'Nothing to show.'}
                    {rows.map((c: any) => (
                      <div className="desk-item" key={c.id}>
                        <div className="stack">
                          <strong>
                            {c.name} {c.monthly ? '· $' + c.monthly + '/month' : ''}
                          </strong>
                          {tab === 'Client care' && (
                            <>
                              <span>
                                {c.step ? 'Check-in due · ' + c.step : 'Monthly check-in complete'}{' '}
                                {c.rating ? ' · ' + c.rating + '/5' : ''}
                              </span>
                              <small>{c.lastCheck}</small>
                              {c.risk ? (
                                <b>
                                  Review retention risk.{' '}
                                  {c.options?.length ? 'Potential replacements · ' + c.options.join(', ') : 'Discuss support needs.'}
                                </b>
                              ) : (
                                c.rating >= 4 && <small>Ask for a referral and check whether a second assistant could help.</small>
                              )}
                            </>
                          )}
                          <span>
                            {[
                              c.owner,
                              c.stage || c.status,
                              c.requested ? 'Follow-up requested' : c.downloaded ? 'PDF downloaded' : c.opened ? 'Proposal opened' : '',
                              c.sent_on,
                              c.due ? 'Next action ' + c.due : c.decision_by
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                          {tab === 'Client care' && (
                            <p>
                              {c.status === 'Paused'
                                ? 'Agree on a restart date'
                                : c.status === 'Onboarding'
                                  ? 'Confirm start and first-week check-in'
                                  : c.paid !== x.month
                                    ? 'Check billing and client satisfaction'
                                    : c.hours_month && c.hours_month < 160
                                      ? 'Ask about additional hours and recurring tasks'
                                      : 'Review service quality and potential referrals'}
                            </p>
                          )}
                          <p>{c.note || c.next_step}</p>
                        </div>
                        <div className="row wrap">
                          {tab === 'Client care' && c.step && can('closing', 3) && (
                            <Button onClick={() => edit({ ...c, check: true, note: '', rating: 5 })}>Log check-in</Button>
                          )}
                          {deal && c.lead && !c.lead.do_not_call && write('outbox') && (
                            <Button onClick={() => compose(c.lead)}>Email</Button>
                          )}
                          {deal && c.lead?.phone && !c.lead.do_not_call && can('dialer', 3) && (
                            <CallButton leadId={c.lead.id} number={c.lead.phone} title={c.name} />
                          )}
                          {deal && c.status === 'Selected VA' && can('shortlists') && (
                            <A className="link" to={'/team/shortlists/' + c.id}>
                              Shortlist
                            </A>
                          )}
                          {deal && c.status !== 'Selected VA' && can('proposals') && (
                            <A className="link" to={'/r/proposals/' + c.id}>
                              Proposal
                            </A>
                          )}
                          {!deal && can('clients') && (
                            <A className="link" to={'/r/clients/' + c.id}>
                              Client
                            </A>
                          )}
                          {can('closing', 3) && <Button onClick={() => edit(c)}>Plan next step</Button>}
                        </div>
                      </div>
                    ))}
                  </>
                )}
              </section>
            </>
          )
        }}
      </Load>
      {email && <Letter lead={email} close={() => compose(null)} />}
      {row && (
        <Dialog
          title={row.name}
          onClose={() => edit(null)}
          foot={
            <Button
              busy={busy}
              kind="main"
              onClick={() =>
                act(async () => {
                  if (row.check) await api('POST', '/api/desk/check', { id: row.id, step: row.step, rating: row.rating, note: row.note })
                  else
                    await api('POST', '/api/desk/closing', { id: row.id, due: row.due || '', note: row.note || '', stage: row.stage || '' })
                  edit(null)
                  d.reload()
                }, 'Plan saved')
              }
            >
              Save plan
            </Button>
          }
        >
          {!row.check && ['Open deals', 'Stalled'].includes(tab) && (
            <label>
              Closing stage
              <select className="in" value={row.stage || ''} onChange={(e) => edit({ ...row, stage: e.target.value })}>
                <option value="">Use current status</option>
                {['Negotiating', 'Waiting for signature', 'Waiting for payment', 'Follow up'].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
          )}
          {row.check && (
            <Text
              type="number"
              min={1}
              max={5}
              label="Satisfaction · 1 to 5"
              value={String(row.rating)}
              onChange={(v) => edit({ ...row, rating: Number(v) })}
            />
          )}
          <Text
            label={row.check ? 'Check-in notes' : 'Next action'}
            long
            value={row.note || ''}
            onChange={(note) => edit({ ...row, note })}
          />
          {!row.check && <Text label="Due date" type="date" value={row.due || ''} onChange={(due) => edit({ ...row, due })} />}
        </Dialog>
      )}
    </div>
  )
}
export function Desk({ page }: { page: string }) {
  usePage(page === 'calendar' ? 'Company calendar' : 'Sales desk')
  return (
    <div className="page desk">
      {page === 'calendar' ? (
        <Calendar />
      ) : page === 'pricing' && (can('leads') || can('proposals', 1) || can('dialer', 3) || can('closing')) ? (
        <Pricing />
      ) : page === 'inbox' && (can('inbox') || can('outbox', 1)) ? (
        <Inbox />
      ) : page === 'pitch' && can('proposals', 1) ? (
        <Pitches />
      ) : page === 'desk' && can('leads') ? (
        <Prospects />
      ) : page === 'coach' && can('calls', 1) ? (
        <Coach />
      ) : page === 'closing' && can('closing') ? (
        <Closing />
      ) : (
        <p>Ask an admin for access.</p>
      )}
    </div>
  )
}
