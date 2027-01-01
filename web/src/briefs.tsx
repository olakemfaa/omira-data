import { lazy, Suspense, useState } from 'react'
import { api, can, stale, useAct, useGet, when } from './lib.ts'
import { A, Button, Dialog, Text } from './ui.tsx'
import { Lines } from './scripts.tsx'
import { signals } from '../../shared/desk.ts'
const Letter = lazy(() => import('./letters.tsx').then((x) => ({ default: x.Letter })))
export function Tags({ selected, toggle }: { selected: string[]; toggle: (s: string) => void }) {
  return (
    <div className="row wrap">
      {signals.map((t) => (
        <button type="button" key={t} className="chip" aria-pressed={selected.includes(t)} onClick={() => toggle(t)}>
          {t}
        </button>
      ))}
    </div>
  )
}
export function Objections({ items, fill, call }: { call?: string; items: any[]; fill: (s: string) => string }) {
  const [i, pick] = useState(0),
    o = items[i] || items[0]
  return (
    <div className="stack">
      <div className="row wrap">
        {items.map((x, j) => (
          <button
            type="button"
            key={j}
            className="chip"
            aria-pressed={j === i}
            onClick={() => {
              pick(j)
              if (call) void api('POST', '/api/desk/objection', { call, id: x.id }).catch(() => {})
            }}
          >
            {x.name}
          </button>
        ))}
      </div>
      <div className="con-no">
        <h3>{o.name}</h3>
        {o.lines ? <Lines lines={o.lines} fill={fill} /> : <p className="pre">{fill(o.body)}</p>}
      </div>
    </div>
  )
}
export function Snapshot({ lead: l, past, opener }: { lead: any; past: any[]; /** Only while there is no script to read from. */ opener: boolean }) {
  const ad = l.hiring
  const last = past[0],
    site = encodeURIComponent([l.business_name, l.town, l.state].filter(Boolean).join(' '))
  return (
    <>
      {opener && (
        <div className="soft" style={{ marginBottom: 8 }}>
          Suggested opener ·{' '}
          {ad ? 'I saw your ' + ad.title + ' opening. Which tasks are taking the most time?' : 'How do you handle incoming calls and follow-ups on busy days?'}
        </div>
      )}
      <details className="desk-snap">
        <summary>{[l.industry, l.town, last?.outcome].filter(Boolean).join(' · ') || 'Business snapshot'}</summary>
        {ad && (
          <p>
            Job ad · {(ad.posted_on || ad.found_at)?.slice(0, 10)} ·{' '}
            <a className="link" href={ad.url} target="_blank" rel="noreferrer">
              Source
            </a>
          </p>
        )}
        <p>
          Sheet · {l.updated_at?.slice(0, 10)} · {[l.dm_name, l.dm_title, l.email].filter(Boolean).join(' · ')}
        </p>
        {last && (
          <p>
            {when(last.started_at)} · {last.summary || last.notes || last.outcome}
          </p>
        )}
        <a href={'https://www.google.com/search?q=' + site} className="link" target="_blank" rel="noreferrer">
          Research business ↗
        </a>
      </details>
    </>
  )
}
export function Quick({ lead, closers, v, put, touch }: { lead: any; closers: any[]; v: any; put: (o: any) => void; touch: () => void }) {
  const [panel, open] = useState(''),
    [phone, number] = useState(lead.phone || ''),
    [closer, pick] = useState(closers.find((c) => c.id === lead.closer)?.id || closers[0]?.id || ''),
    [tags, setTags] = useState<string[]>(() => JSON.parse(lead.tags || '[]')),
    [busy, act] = useAct()
  const close = () => open(''),
    draft = { ...lead, email: v.email, dm_name: v.name }
  const [contact, edit] = useState({ email: v.email, name: v.name })
  function button(key: string, label: string) {
    return (
      <button
        type="button"
        className="chip"
        aria-pressed={panel === key}
        onClick={() => {
          touch()
          if (key === 'edit') {
            edit({ email: v.email, name: v.name })
            number(lead.phone || '')
          }
          open(panel === key ? '' : key)
        }}
      >
        {label}
      </button>
    )
  }
  return (
    <div className="stack">
      <div className="row wrap">
        {button('tags', 'Qualify' + (tags.length ? ' · ' + tags.length : ''))}
        {button('edit', 'Edit contact')}
        {button('live', 'Transfer brief')}
        {(can('outbox', 3) || (can('outbox', 1) && !can('outbox'))) &&
          button('mail', v.picked === 'Email requested' || v.got.email ? 'Review email + PDF' : 'Email')}
        {(can('proposals', 3) || (can('proposals', 1) && !can('proposals'))) && button('pitch', 'Proposal')}
      </div>
      {panel === 'tags' && (
        <Tags
          selected={tags}
          toggle={(tag) => {
            const on = !tags.includes(tag)
            setTags((old) => (on ? [...old, tag] : old.filter((x) => x !== tag)))
            void api('POST', '/api/desk/mark', { id: lead.id, tag, on })
              .then(() => stale('/api/desk/leads'))
              .catch(async () => {
                setTags((old) => (on ? old.filter((x) => x !== tag) : [...old, tag]))
                await act(async () => {
                  throw Error('Could not save ' + tag)
                })
              })
          }}
        />
      )}
      {panel === 'edit' && (
        <Dialog
          title="Correct sheet contact"
          onClose={close}
          foot={
            <Button
              kind="main"
              busy={busy}
              onClick={() =>
                act(async () => {
                  await api('POST', '/api/desk/correct', {
                    id: lead.id,
                    was: lead.updated_at,
                    dm_name: contact.name,
                    email: contact.email.trim(),
                    phone
                  })
                  put(contact)
                  close()
                  stale('/api/dialer', '/api/r/leads', '/api/sheets', '/api/desk/leads')
                }, 'Saved to the data sheet')
              }
            >
              Update sheet
            </Button>
          }
        >
          <div className="stack">
            <Text label="Decision maker" value={contact.name} onChange={(name) => edit({ ...contact, name })} />
            <Text label="Email" value={contact.email} onChange={(email) => edit({ ...contact, email })} />
            <Text label="Phone" value={phone} onChange={number} />
          </div>
        </Dialog>
      )}
      {panel === 'live' && (
        <Dialog
          title="Send a live transfer brief"
          text="Send the latest saved details and current notes to your closer. Use your usual phone transfer to connect the audio."
          onClose={close}
          foot={
            <Button
              kind="main"
              disabled={!closer}
              busy={busy}
              onClick={() =>
                act(async () => {
                  await api('POST', '/api/desk/transfer', {
                    id: lead.id,
                    closer,
                    note: [v.name, v.email, v.notes].filter(Boolean).join(' · ').slice(0, 2000)
                  })
                  close()
                }, 'Brief sent')
              }
            >
              Notify closer now
            </Button>
          }
        >
          <label>
            Closer
            <select className="in" value={closer} onChange={(e) => pick(e.target.value)}>
              {closers.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          <Text long label="Call notes" value={v.notes} onChange={(notes) => put({ notes })} />
        </Dialog>
      )}
      {(panel === 'mail' || panel === 'pitch') && (
        <Suspense>
          <Letter lead={draft} pitch={panel === 'pitch'} close={close} sent={() => put({ mail: false })} />
        </Suspense>
      )}
    </div>
  )
}
export function Briefs() {
  const d = useGet<any[]>('/api/desk/briefs', 5),
    [letter, open] = useState<any>(),
    [hidden, hide] = useState<string[]>([])
  return (
    <>
      {d.data
        ?.filter((x) => !hidden.includes(x.id))
        .map((x) => {
          const l = x.lead || { business_name: x.title, dm_name: x.contact_name, phone: x.phone, email: x.email }
          return (
            <aside className="card stack desk-live" key={x.id} data-private-page>
              <div className="desk-line">
                <strong>{x.setter ? 'Live transfer from ' + x.setter : 'Meeting · ' + when(x.starts_at)}</strong>
                <b>{l.business_name}</b>
                {l.id && (
                  <A to={'/r/leads/' + l.id} className="link">
                    Lead record
                  </A>
                )}
                {!x.setter && (
                  <A to={'/r/meetings/' + x.id} className="link">
                    Meeting details
                  </A>
                )}
                {(can('proposals', 3) || (can('proposals', 1) && !can('proposals'))) && (
                  <Button size="small" onClick={() => open(l)}>
                    Send proposal
                  </Button>
                )}
                <Button
                  size="small"
                  onClick={async () => {
                    if (x.setter) await api('POST', '/api/desk/done', { id: x.id })
                    hide([...hidden, x.id])
                  }}
                >
                  Dismiss
                </Button>
              </div>
              <div>
                {[x.contact_name || l.dm_name, l.dm_title, x.phone || l.phone, x.email || l.email, l.industry, l.town, l.state]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
              <p>{[...JSON.parse(x.tags || '[]'), x.reason].filter(Boolean).join(' · ')}</p>
              {x.objection && <p>Last objection selected · {x.objection}</p>}
              {x.shortlist && (
                <A className="link" to={'/team/shortlists/' + x.shortlist.id}>
                  {x.shortlist.title}
                  {x.shortlist.picked_at ? ' · VA selected' : ''}
                </A>
              )}
              <small>
                Ask which tasks to cover first and what hours they need.{' '}
                {x.tags?.includes('Full time')
                  ? 'Full time starts at $600/month.'
                  : x.tags?.includes('Part time')
                    ? 'Part time starts at $380/month.'
                    : 'Confirm their budget and start date.'}
              </small>
              {x.calls?.length > 0 && (
                <details>
                  <summary>Recent conversations</summary>
                  {x.calls.map((c: any, i: number) => (
                    <p key={i}>
                      {when(c.started_at)} · {c.outcome} · {c.summary || c.notes}{' '}
                      <A className="link" to={'/sales/calls/' + c.id}>
                        Review call
                      </A>
                    </p>
                  ))}
                </details>
              )}
            </aside>
          )
        })}
      {letter && (
        <Suspense>
          <Letter pitch lead={letter} close={() => open(null)} />
        </Suspense>
      )}
    </>
  )
}
