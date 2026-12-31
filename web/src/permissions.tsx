// Who sees what. One choice for each page: hidden, can see or can edit. Pages that hold several things have a choice for each of them underneath.
import { useState } from 'react'
import { ShieldCheck, UserPlus } from 'lucide-react'
import { MODULES } from '../../shared/schema.ts'
import { PAGE_GROUPS, PARTS, canSwitch, changed, choiceOf, choicesOf, everyone, hasFull, isFull, meaning, mostly, pageRow, partAt, partChoices, partsOf, scopeAll, setChoice, setFull, setGroup, setPart, setScope, tally, type Choice, type Grants, type PageRow } from '../../shared/access.ts'
import { api, get, go, isAdmin, isOwner, many, num, stale, useAct, useGet, usePage, useUser } from './lib.ts'
import { Alert, Avatar, Badge, Button, Card, Confirm, Dialog, Empty, Head, Load, Pick, SearchBox, Seg, Switch } from './ui.tsx'
import { ExecutiveAssignment, JoiningAccess, permissionsUrl, roleName, runsTeam, useTeam } from './accounts.tsx'
import { BusinessAccess } from './workspace.tsx'

const NAMES = MODULES as Record<string, string>, WORD: Record<Choice, string> = { hidden: 'Hidden', see: 'Can see', edit: 'Can edit' }
type Brain = { off: string[]; set: (off: string[]) => void }
type Editor = { g: Grants; was: Grants; set: (g: Grants) => void; lock?: boolean; admin?: boolean; staffOnly?: boolean; brain?: Brain }

/** Everything inside one page that has a choice of its own. */
function Inside({ r, g, set, lock, admin, brain }: Editor & { r: PageRow }) {
  const P = partsOf(r, g), full = hasFull(r, g), topics = r.key === 'brain' && choiceOf(r, g) !== 'hidden' && brain, T = topics ? Object.keys(NAMES).filter((k) => !['brain', 'team', 'watch'].includes(k) && (g[k] ?? 0) > 0) : []
  if (!P.length && !full && !T.length) return null
  const shown = P.filter((p) => partAt(g, p.key, admin) > 1).length
  return <details className="perm-more" open={r.key === 'map' ? true : undefined}>
    <summary>{P.length ? PARTS[r.key]!.title : topics ? 'What the Brain may use' : 'Deleting and downloading'}{P.length > 1 && <span className="faint"> {shown} of {P.length} open</span>}{topics && <span className="faint"> {T.filter((k) => !brain.off.includes(k)).length} of {T.length} on</span>}</summary>
    {P.map((p) => { const at = partAt(g, p.key, admin), C = partChoices(p, at); return <div key={p.key} className="perm"><span className="grow">{p.label}{p.help && <small>{p.help}</small>}</span>{lock ? <span className="soft">{C.find((c) => c[0] === String(at))?.[1]}</span> : <div className="perm-pick" data-at={at === 1 ? 'hidden' : at === 2 ? 'see' : 'edit'}><Pick small label={`${r.label}, ${p.label}`} value={String(at)} options={C} onChange={(v) => set(setPart(p, Number(v), g, admin))} /></div>}</div> })}
    {full && <div className="perm"><Switch label="Can also delete anyone’s records and download the whole list" value={isFull(r, g)} disabled={lock} onChange={(on) => set(setFull(r, on, g))} /></div>}
    {topics && T.map((k) => <div key={k} className="perm"><Switch label={NAMES[k]} value={!brain.off.includes(k)} disabled={lock} onChange={(on) => brain.set(on ? brain.off.filter((x) => x !== k) : [...brain.off, k])} /></div>)}
  </details>
}

function PageLine(p: Editor & { r: PageRow; all: boolean }) {
  const { r, g, was, set, lock, all } = p, c = choiceOf(r, g), whose = everyone(r, g), note = meaning(r, g)
  return <div className="perm-page">
    <div className="perm"><span className="grow"><b>{r.label}</b>{note && <small>{note}{!lock && !p.admin && canSwitch(r, g) && <button type="button" className="link" aria-label={`${r.label}: ${whose ? 'only their own' : 'everyone’s'}`} onClick={() => set(setScope(r, !whose, g, was))}>{whose ? 'Change to only their own' : 'Change to everyone’s'}</button>}</small>}</span>
      {lock ? <span className="soft">{choicesOf(r, c).find((x) => x[0] === c)?.[1]}</span> : <div className="perm-pick" data-at={c}><Pick small label={r.label} value={c} options={choicesOf(r, c)} onChange={(v) => set(setChoice(r, v as Choice, g, was, all))} /></div>}</div>
    <Inside {...p} />
  </div>
}

/** The whole list of pages, for one person. */
export function PagePermissions(p: Editor) {
  const { g, was, set, lock, admin, staffOnly } = p, [all, setAll] = useState(() => !!admin || mostly(g))
  const groups = PAGE_GROUPS.filter(([t]) => !staffOnly || t !== 'Admin').map(([t, rows]) => [t, admin && t === 'Admin' ? [pageRow('team'), ...rows] : rows] as [string, PageRow[]])
  return <div className="perms">
    {!lock && !admin && <div className="perm perm-whose"><span className="grow"><b>Whose work can they see?</b><small>For tasks, calls, meetings, clients and other pages where each record belongs to somebody.</small></span><Seg label="Whose work" value={all ? 'all' : 'own'} options={[['own', 'Only their own'], ['all', 'Everyone’s']]} onChange={(v) => { setAll(v === 'all'); set(scopeAll(v === 'all', g, was, groups)) }} /></div>}
    {groups.map(([title, rows]) => { const n = tally(g, [[title, rows]]), open = n.see + n.edit; return <details key={title}><summary><b className="grow">{title}</b><span className={open ? 'up' : 'faint'}>{open ? `${open} of ${n.total} open` : 'All hidden'}</span></summary>
      {!lock && rows.length > 2 && <div className="perm perm-all"><span className="grow">Set all of {title} to<small>Private pages, such as pay, stay as they are unless you hide them.</small></span><div className="perm-pick"><Pick small label={`Set all of ${title} to`} any="Choose" value="" options={Object.entries(WORD)} onChange={(v) => v && set(setGroup(rows, v as Choice, g, was, all))} /></div></div>}
      {rows.map((r) => <PageLine key={r.key} {...p} r={r} all={all} />)}</details> })}
    {!admin && <div className="perm perm-shut"><span className="grow"><b>{staffOnly ? 'Admin pages, accounts and Omira Watch' : 'Accounts and Omira Watch'}</b><small>{staffOnly ? 'Only an admin can open these to somebody.' : 'Accounts are for people with the Admin role. Omira Watch is only for the main admin.'}</small></span><span className="soft">Restricted</span></div>}
  </div>
}
export const Tally = ({ g }: { g: Grants }) => { const n = tally(g); return <span className="perm-tally"><span data-at="edit">{num(n.edit)} can edit</span><span data-at="see">{num(n.see)} can see</span><span data-at="hidden">{num(n.hidden)} hidden</span></span> }
const EVERYTHING = Object.fromEntries(Object.keys(NAMES).map((k) => [k, 4]))

/** The accounts this person may change permissions for: all of them for an admin, the team below executives for the Executive Admin. */
export function useAccess() {
  const me = useUser(), boss = runsTeam(), exec = !boss && !!get().session?.executiveId && get().session?.executiveId === me.id, team = useTeam(), staff = useGet<any>(exec ? permissionsUrl : null, 30), src = boss ? team : staff
  return { ok: boss || exec, boss, rows: ((src.data as any)?.rows ?? []) as any[], presets: team.data?.presets, data: src.data, error: src.error, reload: src.reload, of: (userId?: string | null) => (userId ? ((src.data as any)?.rows ?? []).find((u: any) => u.id === userId) : undefined) }
}
export function PermissionsDialog({ u, access, onClose }: { u: any; access: ReturnType<typeof useAccess>; onClose: () => void }) {
  const me = useUser(), owner = u.role === 'owner', admin = u.role === 'admin', self = u.id === me.id, lock = owner || self || (admin && !isOwner()), was: Grants = owner ? EVERYTHING : u.grants
  const [g, set] = useState<Grants>(was), [off, setOff] = useState<string[]>(u.brainOff ?? []), [busy, act] = useAct(), [ask, setAsk] = useState(false), diff = changed(was, g), brain = JSON.stringify([...off].sort()) !== JSON.stringify([...(u.brainOff ?? [])].sort()), n = Object.keys(diff).filter((k) => !k.startsWith('view:')).length + (brain ? 1 : 0), dirty = n > 0 || Object.keys(diff).length > 0
  const usual = access.presets?.[u.role], shut = () => (dirty ? setAsk(true) : onClose())
  const save = () => act(async () => { await (access.boss ? api('PATCH', `/api/team/${u.id}`, { ...(Object.keys(diff).length ? { grants: g } : {}), ...(brain ? { brainOff: off } : {}) }) : api('PATCH', `${permissionsUrl}/${u.id}`, { changes: diff })); stale('/api/team', permissionsUrl); await access.reload(); onClose() }, `Permissions saved for ${u.name}`)
  return <><Dialog wide title={`Permissions for ${u.name}`} text={owner ? 'The main admin can always see and change everything.' : self ? 'You cannot change your own permissions.' : lock ? 'Only the main admin can change an admin.' : 'Choose what they get on each page. A hidden page does not show for them at all.'} onClose={shut} foot={lock ? undefined : <><span className="grow soft">{dirty ? many(Math.max(n, 1), 'change', 'changes') + ' not saved yet' : 'No changes yet'}</span><Button onClick={shut}>Cancel</Button><Button kind="main" busy={busy} disabled={!dirty} onClick={() => void save()}>Save permissions</Button></>}>
    <div className="stack"><div className="row wrap" style={{ gap: 12 }}><Avatar name={u.name} src={u.avatar ?? u.staff?.photo} /><span className="grow" style={{ minWidth: 150 }}><b>{u.staff?.job_title ?? u.job_title ?? roleName(u.role)}</b><Tally g={g} /></span>{!lock && !admin && <span className="row wrap" style={{ gap: 14 }}>{usual && <button type="button" className="link" onClick={() => set({ ...Object.fromEntries(Object.keys(was).map((k) => [k, 0])), ...usual, teamclock: Math.max(usual.teamclock ?? 0, g.teamclock ?? 0), staff_payments: Math.max(usual.staff_payments ?? 0, Math.min(1, was.staff_payments ?? 0)) })}>Use the usual {roleName(u.role)} set</button>}<button type="button" className="link" onClick={() => set({ ...Object.fromEntries(Object.keys(g).map((k) => [k, 0])), teamclock: Math.min(1, was.teamclock ?? 0), staff_payments: Math.min(1, was.staff_payments ?? 0) })}>Hide every page</button></span>}</div>
      {access.boss && <BusinessAccess id={u.id} name={u.name} role={u.role} />}
      <PagePermissions g={g} was={was} set={set} lock={lock || busy} admin={admin || owner} staffOnly={!access.boss} brain={access.boss ? { off, set: setOff } : undefined} /></div>
  </Dialog>{ask && <Confirm title="Leave without saving?" text={`The changes to ${u.name}’s permissions will be lost.`} yes="Leave" onYes={onClose} onClose={() => setAsk(false)} />}</>
}
/** On somebody's own staff page: what they can open now, and the button to change it. */
export function AccessCard({ u, access }: { u: any; access: ReturnType<typeof useAccess> }) {
  const [open, setOpen] = useState(false), g = u.role === 'owner' ? EVERYTHING : u.grants
  return <Card title="Permissions" acts={<Button size="small" icon={ShieldCheck} onClick={() => setOpen(true)}>Permissions</Button>}><Tally g={g} />{open && <PermissionsDialog u={u} access={access} onClose={() => setOpen(false)} />}</Card>
}

export function StaffPermissions() {
  usePage('Staff permissions')
  const access = useAccess(), lead = useGet<any>(isOwner() ? permissionsUrl : null), [find, setFind] = useState(''), [id, open] = useState(''), f = find.trim().toLowerCase()
  const rows = access.rows.filter((u) => (u.status ?? 'active') === 'active' && (!f || [u.name, u.email, u.staff?.job_title, u.job_title].some((v) => String(v ?? '').toLowerCase().includes(f)))), sel = access.of(id)
  return <div className="page"><Head title="Staff permissions" text="Every page is hidden, can be seen, or can be seen and edited. Press Permissions beside a name to choose."><Button icon={UserPlus} onClick={() => go('/team/join')}>Requests &amp; invites</Button></Head>
    <Load of={{ data: access.data, error: access.error ?? null, reload: access.reload }}>{() => <div className="stack">
      {access.rows.length > 5 && <SearchBox label="Find someone" value={find} onChange={setFind} />}
      <Card flush>{rows.length ? <ul className="perm-people">{rows.map((u) => <li key={u.id}><Avatar name={u.name} src={u.avatar} /><span className="grow"><b className="row wrap" style={{ gap: 6 }}>{u.name}<Badge userId={u.id} v={u.badge ?? u.staff?.badge} /></b><small className="soft">{u.staff?.job_title ?? u.job_title ?? roleName(u.role)}</small></span>{u.role === 'owner' ? <span className="soft">Everything</span> : <Tally g={u.grants} />}<Button size="small" icon={ShieldCheck} aria-label={`Permissions for ${u.name}`} onClick={() => open(u.id)}>Permissions</Button></li>)}</ul> : <Empty title={f ? 'Nobody matches that' : 'Nobody to show'} text={f ? 'Try part of a name or a job.' : 'People appear here once they have an account.'} />}</Card>
      {!isAdmin() && <Alert>Executives and admin accounts are managed by the main admin, so they are not in this list.</Alert>}
      {isOwner() && lead.data && <><JoiningAccess data={lead.data} reload={lead.reload} /><ExecutiveAssignment data={lead.data} reload={lead.reload} /></>}
    </div>}</Load>
    {sel && <PermissionsDialog key={sel.id} u={sel} access={access} onClose={() => open('')} />}</div>
}
