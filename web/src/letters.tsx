import { useState, useEffect } from 'react'
import { Mail, RefreshCw, Send } from 'lucide-react'
import { Button, Dialog, Head, Load, Seg, Text, A } from './ui.tsx'
import { api, can, get, ngn, stale, useAct, useGet, when } from './lib.ts'
import { Attachment, type Pdf } from './attachment.tsx'
import { connectEmail } from './senders.tsx'
import { monthHours, price } from '../../shared/desk.ts'

export const write = (key: 'inbox' | 'outbox' | 'proposals') =>
  can(key, 3) || (can(key, 1) && !can(key, 2) && !(get().session?.user?.grants as any)?.['view:' + key])
/** With `naira` (naira for one dollar) every amount also shows in naira. Only used on our own pricing page. */
export function Price({ hours, set, naira }: { hours: number; set: (h: number) => void; naira?: number | null }) {
  const [mode, modeTo] = useState('Month'),
    [days, daysTo] = useState('5'),
    [qty, qtyTo] = useState(String(Number(hours.toFixed(2))))
  const p = price(hours)
  function change(m: string, h: string, d: string) {
    modeTo(m)
    daysTo(d)
    qtyTo(h)
    set(
      (m === 'Schedule' && (!Number.isInteger(+d) || +d < 1 || +d > 7 || +h > 24)) || (m === 'Week' && +h > 168) ? 0 : monthHours(m, +h, +d)
    )
  }
  return (
    <div className="stack">
      <Seg
        label="Hours provided"
        value={mode}
        options={['Month', 'Week', 'Schedule'].map((k) => [k, k])}
        onChange={(k) => change(k, k === 'Schedule' ? '8' : k === 'Week' ? '40' : '160', days)}
      />
      <div className="row wrap">
        {mode === 'Schedule' && (
          <Text type="number" label="Days per week" min={1} max={7} value={days} onChange={(d) => change(mode, qty, d)} />
        )}
        <Text
          type="number"
          label={'Hours per ' + (mode === 'Schedule' ? 'day' : mode.toLowerCase())}
          min={0}
          step="any"
          value={qty}
          onChange={(h) => change(mode, h, days)}
        />
      </div>
      <div className="desk-math" aria-live="polite">
        {p.valid ? (
          <>
            <h2>${p.total.toFixed(2)} / month</h2>
            {naira && <strong style={{ display: 'block', marginBottom: 4 }}>{ngn(p.total * naira)} / month</strong>}
            <span>
              {Number(hours.toFixed(2))} hours × ${p.rate.toFixed(2)}
              {naira ? ' (' + ngn(p.rate * naira) + ')' : ''} · {hours >= 160 ? 'Full time' : 'Part time'}
            </span>
          </>
        ) : (
          <p>{hours > 0 ? Number(hours.toFixed(2)) + ' hours per month · ' : ''}Enter a valid schedule of at least 80 hours per month.</p>
        )}
      </div>
      <small className="soft">
        {mode !== 'Month' ? 'Monthly average = weekly hours × 52 ÷ 12. ' : ''}$4.75/hour{naira ? ' (' + ngn(4.75 * naira) + ')' : ''} from 80 hours. $3.75/hour
        {naira ? ' (' + ngn(3.75 * naira) + ')' : ''} from 160 hours.
      </small>
    </div>
  )
}

export function Letter({
  lead,
  reply,
  team = false,
  pitch = false,
  close,
  initial = 160,
  sent
}: {
  lead?: any
  reply?: any
  team?: boolean
  pitch?: boolean
  close: () => void
  initial?: number
  sent?: () => void
}) {
  const [busy, act] = useAct(),
    [hours, set] = useState(initial),
    [pdf, attach] = useState<Pdf>(),
    [template, choose] = useState(''),
    templates = useGet<any>(pitch ? '/api/pitches' : null)
  const [v, edit] = useState<Record<string, string>>({
    business: lead?.business_name || '',
    contact: lead?.dm_name || '',
    phone: lead?.phone || '',
    website: lead?.website || '',
    industry: lead?.industry || '',
    address: [lead?.address, lead?.town, lead?.state, lead?.zip_code].filter(Boolean).join(', '),
    to: reply?.to || lead?.email || '',
    subject: reply
      ? 'Re: ' + reply.subject.replace(/^re:\s*/i, '')
      : pitch
        ? 'Your virtual assistant proposal'
        : 'Virtual assistant services',
    text: reply
      ? ''
      : pitch
        ? 'Thanks for your time. Here’s your personalized plan. Reply with any questions.'
        : 'Hi ' +
          (lead?.dm_name?.split(' ')[0] || 'there') +
          ',\n\nHere’s the information you requested about our virtual assistants. What would be a good time to follow up?',
    scope: ''
  })
  const info = lead?.id && !pitch ? '/api/letters/info/' + lead.id : null
  const draft = useGet<any>(info)
  const [changed, dirty] = useState(false),
    [attaching, reading] = useState(false)
  useEffect(() => {
    if (!changed && draft.data?.body)
      edit((old) => ({ ...old, text: 'Hi ' + (lead.dm_name?.split(' ')[0] || 'there') + ',\n\n' + draft.data.body }))
  }, [draft.data, changed])
  const field = (key: string, label: string, long = false) => (
    <Text
      label={label}
      value={v[key] || ''}
      long={long}
      onChange={(s) => {
        if (key === 'text') dirty(true)
        edit({ ...v, [key]: s })
      }}
      maxLength={key === 'scope' ? 900 : undefined}
    />
  )
  const send = (preview = false) =>
    act(
      async () => {
        const x = await api('POST', pitch ? '/api/pitches' : info || '/api/letters', {
          ...v,
          team,
          reply: reply?.ref,
          pdf,
          lead: lead?.id,
          template: template || undefined,
          hours,
          preview
        })
        if (preview) {
          const a = document.createElement('a')
          a.href = 'data:application/pdf;base64,' + x.pdf
          a.download = 'Proposal preview.pdf'
          a.click()
          return
        }
        stale('/api/pitches', '/api/r/proposals', '/api/desk/closing')
        sent?.()
        close()
      },
      preview ? undefined : pitch ? 'Proposal sent. Activity will appear in Sales desk.' : 'Email sent'
    )
  return (
    <Dialog
      wide={pitch}
      title={pitch ? 'Send proposal' : reply ? 'Reply' : 'New email'}
      onClose={close}
      foot={
        <>
          <Button onClick={close}>Cancel</Button>
          {pitch && (
            <Button busy={busy} onClick={() => send(true)}>
              Preview PDF
            </Button>
          )}
          <Button
            kind="main"
            icon={Send}
            disabled={attaching || (pitch && !price(hours).valid) || (!!info && draft.loading)}
            busy={busy}
            onClick={() => send()}
          >
            Send
          </Button>
        </>
      }
    >
      <div className="stack">
        {pitch && (
          <>
            <div className="grid2">
              {field('business', 'Business')}
              {field('contact', 'Contact')}
            </div>
            <label>
              Proposal template
              <select className="in" value={template} onChange={(e) => choose(e.target.value)}>
                <option value="">Personalized page only</option>
                {templates.data?.templates.map((t: any) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            {template && (
              <details className="card">
                <summary>Client profile & schedule · Omira fillable template</summary>
                <p className="soft">Leave unknown details blank to show “To confirm”. Preview the PDF before sending.</p>
                <div className="grid2">
                  {field('phone', 'Business phone')}
                  {field('mobile', 'Cell phone')}
                  {field('website', 'Website')}
                  {field('address', 'Business address')}
                  {field('meeting', 'Meeting date')}
                  {field('industry', 'Industry')}
                  {field('schedule', 'Service hours & time zone')}
                  {field('channel', 'Messaging app')}
                  {field('preference', 'VA preference')}
                  {field('choice', 'Onboarding choice')}
                </div>
              </details>
            )}
            <Price hours={hours} set={set} />
            {field('scope', 'Scope of work', true)}
          </>
        )}
        <div className="grid2">
          {field('to', 'To')}
          {field('subject', 'Subject')}
        </div>
        {field('text', 'Email message', true)}
        {info && (
          <small className="soft">
            From {draft.data?.from || 'your connected email'} · A follow-up is scheduled when you log Email requested.
          </small>
        )}
        {pitch && (
          <small className="soft">
            We’ll append a private proposal link valid for 90 days. Omira fillable templates use your details directly. Other PDFs follow a
            personalized cover.
          </small>
        )}
        <Attachment set={attach} reading={reading} />
      </div>
    </Dialog>
  )
}
function Booking() {
  const d = useGet<any>('/api/letters/booking'),
    [v, set] = useState<string>(),
    [busy, act] = useAct()
  return (
    <details className="card">
      <summary>Meeting link for requested information</summary>
      <Text label="Booking page · HTTPS" value={v ?? d.data?.url ?? ''} onChange={set} />
      <Button
        busy={busy}
        onClick={() =>
          act(async () => {
            await api('POST', '/api/letters/booking', { url: v ?? d.data?.url ?? '' })
            stale('/api/letters/')
          }, 'Link saved')
        }
      >
        Save link
      </Button>
    </details>
  )
}
function MailPDF({ url, name }: { url: string; name: string }) {
  const [page, turn] = useState(0),
    [preview, show] = useState<{ pages: number; image: string }>(),
    [error, fail] = useState('')
  useEffect(() => {
    let active = true
    show(undefined)
    fail('')
    if (page)
      api('GET', url + '&page=' + page)
        .then((v) => {
          if (active) show(v)
        })
        .catch((e) => {
          if (active) fail(e.message)
        })
    return () => {
      active = false
    }
  }, [page, url])
  return (
    <>
      <Button onClick={() => turn(1)}>Open PDF · {name}</Button>
      {page > 0 && (
        <Dialog
          wide
          title={name}
          onClose={() => turn(0)}
          foot={
            <>
              <a className="btn" href={url + '&download=1'}>
                Download PDF
              </a>
              <Button disabled={page <= 1} onClick={() => turn(page - 1)}>
                Previous
              </Button>
              <span>
                {page} / {preview?.pages || '…'}
              </span>
              <Button disabled={!preview || page >= preview.pages} onClick={() => turn(page + 1)}>
                Next
              </Button>
              <Button onClick={() => turn(0)}>Close</Button>
            </>
          }
        >
          {preview ? (
            <img
              alt={'Page ' + page + ' of ' + name}
              style={{ width: '100%', background: 'white' }}
              src={'data:image/png;base64,' + preview.image}
            />
          ) : (
            <p role="status">{error || 'Opening PDF…'}</p>
          )}
        </Dialog>
      )}
    </>
  )
}
export function Inbox() {
  const [box, select] = useState(can('inbox') ? 'Team' : 'Personal'),
    team = box === 'Team',
    [page, turn] = useState(0),
    [id, pick] = useState(0),
    [draft, compose] = useState<any>(null)
  const [saving, act] = useAct()
  const base = '/api/letters?team=' + Number(team),
    list = useGet<any>(base + '&page=' + page, 120),
    item = useGet<any>(id ? base + '&id=' + id : null),
    may = write(team ? 'inbox' : 'outbox')
  return (
    <div className="stack" data-private-page>
      <Head title="Inbox" text={list.data?.from || 'Connected mailbox'}>
        {can('outbox', 1) && can('inbox') && (
          <Seg
            label="Mailbox"
            value={box}
            options={[
              ['Personal', 'Personal'],
              ['Team', 'Team']
            ]}
            onChange={(v) => {
              pick(0)
              turn(0)
              select(v)
            }}
          />
        )}
        <Button icon={RefreshCw} busy={list.busy} onClick={() => list.reload()}>
          Refresh
        </Button>
        {may && (
          <Button icon={Mail} kind="main" onClick={() => compose({})}>
            Compose
          </Button>
        )}
      </Head>
      {can('outbox', 3) && <Booking />}
      {list.error && (
        <div>
          <Button onClick={() => connectEmail(team)}>Connect email</Button>
        </div>
      )}
      <Load of={list}>
        {(x) => (
          <div className="desk-grid">
            <div className="card stack">
              {!x.rows.length && 'No messages.'}
              {x.rows.map((r: any) => (
                <button key={r.id} className="desk-row" aria-pressed={id === r.id} onClick={() => pick(r.id)}>
                  <small>
                    {r.unread ? '● ' : ''}
                    {r.from} · {when(r.date)}
                  </small>
                  <span>{r.subject}</span>
                </button>
              ))}
              <div className="row">
                <Button disabled={!page} onClick={() => turn(page - 1)}>
                  Newer
                </Button>
                <Button disabled={!x.more} onClick={() => turn(page + 1)}>
                  Older
                </Button>
              </div>
            </div>
            <div className="card stack">
              {id ? (
                <Load of={item}>
                  {(v) => (
                    <>
                      <h2>{v.subject}</h2>
                      <p>{v.from}</p>
                      {may && <Button onClick={() => compose({ reply: v })}>Reply</Button>}
                      {may && can('leads', 3) && (
                        <Button
                          busy={saving}
                          onClick={() =>
                            act(async () => {
                              await api('POST', '/api/letters/positive', { email: v.to, team })
                              stale('/api/desk/leads')
                            }, 'Added to hot prospects')
                          }
                        >
                          Mark positive reply
                        </Button>
                      )}
                      {v.pdfs?.map((file: any) => (
                        <MailPDF
                          key={box + id + file.key}
                          name={file.name}
                          url={'/api/letters/attachment/' + id + '/' + file.key + '?team=' + Number(team)}
                        />
                      ))}
                      <div className="pre">{v.text}</div>
                    </>
                  )}
                </Load>
              ) : (
                'Choose an email to read it here.'
              )}
            </div>
          </div>
        )}
      </Load>
      {draft && (
        <Letter
          {...draft}
          sent={() => {
            turn(0)
            if (!page) void list.reload()
          }}
          team={team}
          close={() => compose(null)}
        />
      )}
    </div>
  )
}
export function Pitches() {
  const x = useGet<any>('/api/pitches', 15),
    [draft, open] = useState(false),
    [file, set] = useState<Pdf>(),
    [busy, act] = useAct(),
    [key, reset] = useState(0)
  return (
    <div className="stack">
      <Head title="Proposal activity" text="Opens are visits to a proposal link. Email scanners may also visit.">
        {write('proposals') && (
          <Button kind="main" onClick={() => open(true)}>
            New proposal
          </Button>
        )}
      </Head>
      {can('proposals', 3) && (
        <details className="card">
          <summary>Add a reusable PDF template</summary>
          <div className="stack">
            <p>
              Upload a blank proposal without another client’s details. Omira fillable templates use the client profile and pricing from
              your proposal.
            </p>
            <Attachment key={key} set={set} label="Choose template" />
            <Button
              disabled={!file}
              busy={busy}
              onClick={() =>
                act(async () => {
                  await api('POST', '/api/pitches/template', file)
                  reset(key + 1)
                  set(undefined)
                  x.reload()
                }, 'Template ready')
              }
            >
              Save template
            </Button>
          </div>
        </details>
      )}
      <Load of={x}>
        {(data) => (
          <div className="card stack">
            {!data.history.length && 'Proposals sent here will appear here.'}
            {data.history.map((p: any) => (
              <div className="desk-line" key={p.proposal}>
                <A className="link" to={'/r/proposals/' + p.proposal}>
                  {p.label}
                </A>
                <span>Sent {when(p.at)}</span>
                {['opened', 'downloaded', 'requested'].map(
                  (k) =>
                    p[k] && (
                      <span key={k}>
                        {k === 'requested' ? 'Follow-up requested' : k} · {when(p[k])}
                      </span>
                    )
                )}
              </div>
            ))}
          </div>
        )}
      </Load>
      {draft && <Letter pitch close={() => open(false)} />}
    </div>
  )
}
export function Quote({ token }: { token: string }) {
  const base = '/api/quote/' + encodeURIComponent(token),
    d = useGet<any>(base),
    [busy, act] = useAct(),
    [done, set] = useState(false),
    [note, change] = useState('')
  return (
    <main className="page stack" style={{ maxWidth: 680, margin: '8vh auto' }}>
      <Load of={d}>
        {(x) => (
          <div className="card stack">
            <strong>OMIRA</strong>
            <h1>A plan for {x.label}</h1>
            <p>Your virtual assistant proposal includes hours, pricing and scope of work.</p>
            <a className="btn main" href={base + '/download'}>
              Download proposal PDF
            </a>
            {done || x.requested ? (
              <p>Thanks. Your request has been sent.</p>
            ) : (
              <Button
                busy={busy}
                onClick={() =>
                  act(async () => {
                    await api('POST', base + '/request', {})
                    set(true)
                  })
                }
              >
                Request a follow-up
              </Button>
            )}
            {!done && (
              <details>
                <summary>Request changes</summary>
                <Text long label="What would you like to change?" value={note} onChange={change} />
                <Button
                  busy={busy}
                  disabled={!note.trim()}
                  onClick={() =>
                    act(async () => {
                      await api('POST', base + '/changes', { note })
                      set(true)
                    })
                  }
                >
                  Send request
                </Button>
              </details>
            )}
            <small className="soft">
              Opening this page, downloading and requesting a follow-up notify your contact. No purchase is made here.
            </small>
          </div>
        )}
      </Load>
    </main>
  )
}
