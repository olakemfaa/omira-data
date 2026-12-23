// Email replies: people who answered our emails, on the call list by themselves. Automatic answers are kept apart.
import { Bot, ExternalLink, MailOpen, Plug, RefreshCw, UserRound } from 'lucide-react'
import { ago, api, can, day, go, many, num, stale, toast, useAct, useGet, useParams, usePage, when } from './lib.ts'
import { A, Alert, Button, Card, Empty, Figures, Head, Load, Pages, Period, Seg, Tag } from './ui.tsx'
import { Bars, ChartCard, Stacked } from './charts.tsx'
import { NowThere } from './zones.tsx'
import { CallButton } from './phone.tsx'
import { OutTabs } from './outbox.tsx'

const fresh = () => stale('/api/replies', '/api/alerts', '/api/r/followups', '/api/hub'), TONE: Record<string, string> = { Interested: 'good', 'Asked a question': 'info', 'Not interested': 'idle', 'Asked us to stop': 'bad', Automatic: 'idle', 'Something else': 'info' }
const hours = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h)} hours` : `${Math.round(h / 24)} days`)

function Reply({ r, edit, site }: { r: any; edit: boolean; site: string }) {
  const [busy, act] = useAct(), who = r.company || r.name || r.email, auto = r.state === 'Automatic', set = (person: boolean) => act(async () => { await api('POST', `/api/replies/${r.id}/person`, { person }); fresh() }, person ? 'Moved to People, and on the call list' : 'Moved to Automatic')
  return <li className="job-row reply-row"><div className="job-main"><div className="job-top"><h3>{r.lead_id ? <A to={`/r/leads/${r.lead_id}`}>{who}</A> : who}</h3><p className="soft">{[r.name && r.name !== who && r.name, r.place, r.email].filter(Boolean).join('. ')}</p></div>
    {r.text ? <blockquote className="reply-say">{r.text}{r.text.length >= 140 && '...'}</blockquote> : <p className="soft">{r.subject || 'No words in the email.'}</p>}
    <p className="soft row wrap" style={{ gap: 8 }}><Tag tone={TONE[r.what] as any}>{r.what}</Tag><span>{when(r.at)}{r.why ? `. ${r.why}` : ''}{!r.lead_id ? '. This address is not in our data sheets' : ''}</span></p></div>
    <div className="job-side">{r.phone && <b className="job-phone">{r.phone}</b>}{r.tz && r.phone && <NowThere tz={r.tz} />}{r.called ? <Tag tone="good">Called {ago(r.called)}</Tag> : r.open && <Tag tone="warn">On {r.owner ? `${r.owner.split(' ')[0]}'s` : 'the'} call list</Tag>}
      <div className="job-acts">{r.phone && !auto && <CallButton small={false} leadId={r.lead_id} number={r.phone} title={who} />}<a className="btn" href={`${site}/inbox/${r.id}`} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} />Answer in Mailstream</a>{edit && (auto ? <Button icon={UserRound} busy={busy} onClick={() => void set(true)}>A person wrote this</Button> : r.state === 'Reply' && !r.called && <Button icon={Bot} busy={busy} onClick={() => void set(false)}>This was automatic</Button>)}</div></div></li>
}
export function Replies() {
  usePage('Email replies'); const [q, put] = useParams(), show = q.show ?? 'people', d = useGet<any>(`/api/replies?${new URLSearchParams({ period: q.period ?? '30', from: q.from ?? '', to: q.to ?? '', show, page: q.page ?? '1' })}`, 60), [busy, act] = useAct()
  return <div className="page wide"><Head title="Email replies" text="When a real person answers one of our emails, the business goes to the top of the call list."><Period q={q} put={put} />{d.data?.edit && d.data.on && <Button icon={RefreshCw} busy={busy} onClick={() => void act(async () => { const r = await api('POST', '/api/replies/check', {}); fresh(); toast(r.found ? `${many(r.found, 'new reply', 'new replies')}` : 'Nothing new') })}>Check now</Button>}</Head><OutTabs at="/sales/messages/replies" />
    <Load of={d}>{(x) => { const n = x.numbers; return <div className="stack">
      {!x.on && <Alert tone="warn" acts={can('connections', 4) && <Button size="small" kind="main" icon={Plug} onClick={() => go('/admin/connections')}>Open Connections</Button>}>Mailstream is not connected, so new replies cannot come in.</Alert>}
      <Figures items={[{ label: 'People who replied', value: num(n.people) }, { label: 'Called back', value: num(n.called), note: n.people ? `${Math.round((n.called / n.people) * 100)}% of them` : undefined }, { label: 'Usual time until we called', value: n.hours === null ? 'None yet' : hours(n.hours) }, { label: 'Meetings booked after a reply', value: num(n.met) }, { label: 'Said no', value: num(n.no) }, { label: 'Automatic, left out', value: num(n.auto) }]} />
      <Card flush><div className="job-tools"><Seg label="Which replies" value={show} options={[['people', 'People'], ['no', 'Said no'], ['auto', 'Automatic'], ['all', 'All']]} onChange={(v) => put({ show: v === 'people' ? null : v, page: null })} /></div>
        {x.rows.length ? <><ul className="job-list">{x.rows.map((r: any) => <Reply key={r.id} r={r} edit={x.edit} site={x.site} />)}</ul><Pages total={x.total} page={x.page} size={40} onPage={(p) => put({ page: p > 1 ? String(p) : null })} /></> : <Empty icon={MailOpen} title={show === 'people' ? 'No replies in this time' : 'Nothing here'} text={show === 'people' ? `New ones show up within five minutes.${x.checked ? ` Last checked ${ago(x.checked)}.` : ''}` : undefined} />}</Card>
      <div className="cols"><ChartCard className="s8" title="Replies a day" head={['Day', 'People', 'Automatic']} rows={n.days.map((y: any) => [day(y.day), y.people, y.auto])}><Stacked keys={n.days.map((y: any) => day(y.day))} series={[{ name: 'People', values: n.days.map((y: any) => y.people) }, { name: 'Automatic', values: n.days.map((y: any) => y.auto) }]} /></ChartCard><Card className="s4" title="What people said">{n.kinds.length ? <Bars rows={n.kinds} /> : <p className="soft">No replies yet.</p>}</Card></div>
    </div> }}</Load></div>
}
