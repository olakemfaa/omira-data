import { useState } from 'react'
import { Palette, Volume2 } from 'lucide-react'
import { accents, options, personal, type Personal } from '../../shared/personal.ts'
import { api, get, refresh, useAct, useUser } from './lib.ts'
import { Button, Dialog, Field, Pick, Seg, Switch, Text } from './ui.tsx'
import { Cover, Hero, mine } from './personal.tsx'
import { playTone } from './personal-events.ts'

export function PersonalSettings() {
  const [open, show] = useState(false)
  return <><Button icon={Palette} onClick={() => show(true)}>Personalize</Button>{open && <Editor close={() => show(false)}/>}</>
}
function Editor({ close }: { close: () => void }) {
  const u = useUser(), executive = u.role === 'owner' || u.id === get().session?.executiveId
  const [p, set] = useState(mine), [part, tab] = useState('look'), [busy, act] = useAct()
  const accent = p.executive ? 'executiveAccent' : 'accent'
  const change = (k: keyof Personal) => (v: string | boolean) => set(prev => ({...prev,[k]:v}))
  const choose = (k: keyof typeof options, label: string) => <Field label={label}>{id => <Pick id={id} label={label} value={p[k]} options={options[k]} onChange={change(k)} />}</Field>
  const toggle = (k: keyof Personal, label: string) => <Switch label={label} value={!!p[k]} onChange={change(k)}/>
  const sound = (k:'messages'|'appointments'|'tasks',label:string) => <div className="row"><div className="grow">{choose(k,label)}</div>
    <Button icon={Volume2} disabled={p[k] === 'Silent'} onClick={() => playTone(p[k])}>Listen</Button></div>
  const save = () => act(async () => {
    if (p.birthday && p.birthdayDate && !personal(p).birthdayDate) { tab('events'); throw new Error('Enter a valid birthday in MM-DD format.') }
    if (p.collection === 'My own' && !p.quote.trim()) { tab('home'); throw new Error('Enter a quote or choose another collection.') }
    await api('PATCH','/api/me',{ prefs:{ personal:personal(p,executive) } })
    await refresh()
    close()
  },'Personalization saved')
  return <Dialog title="Personalize" text="Only you see these changes. Your official name and team profile stay the same." onClose={close}
    foot={<><Button onClick={() => {set(personal()); tab('look')}} disabled={busy}>Reset</Button><Button onClick={close}>Cancel</Button><Button kind="main" busy={busy} onClick={save}>Save changes</Button></>}>
    <div className="stack personal-editor">
      <Hero draft={p} today={p.executive ? u.role === 'owner' ? 'Main admin' : 'Executive Admin' : 'Dashboard preview'} />
      <Seg label="Personalization" options={[[ 'look','Style'],['home','Home'],['events','Moments'],['sound','Sounds']]} value={part} onChange={tab}/>
      {part === 'look' && <>
        {executive && <div className="gold-switch">{toggle('executive','Executive appearance')}<p>Black glass, your accent and a private {u.role === 'owner' ? 'crown' : 'diamond'} emblem. Choose Original artwork for the matching design.</p></div>}
        <Text label="Preferred name" maxLength={32} placeholder={u.name.split(' ')[0]} value={p.name} onChange={change('name')}/>
        <div><b>{p.executive ? 'Executive accent' : 'Accent'}</b><div className="swatches">{options[accent].map(name =>
          <button type="button" key={name} title={name} aria-label={name} aria-pressed={p[accent] === name} onClick={() => change(accent)(name)} style={{background:accents[name as keyof typeof accents]}}/>)}</div><small>{p[accent]}</small></div>
        <div className="grid2">{choose('frame','Avatar border')}{choose('cover','Profile cover')}</div>
        <Cover draft={p}/>
      </>}
      {part === 'home' && <>
        <div className="grid2">{choose('art','Dashboard artwork')}{choose('ambient','Ambient effect')}</div>
        {toggle('lighting','Adjust lighting to my time of day')}
        <div data-sensitive><Text label="Personal motto" value={p.motto} onChange={change('motto')} maxLength={110}/></div>
        {choose('collection','Daily quote')}
        {p.collection === 'My own' && <div data-sensitive><Text label="My quote" value={p.quote} onChange={change('quote')} maxLength={220}/></div>}
      </>}
      {part === 'events' && <>
        {choose('motion','Animation style')}
        <p className="soft">Your device’s reduced motion setting takes priority.</p>
        {toggle('welcome','Welcome me once a day on this device')}
        {toggle('victories','Celebrate tasks, bookings and client milestones')}
        {toggle('birthday','Celebrate my birthday')}
        {p.birthday && <div data-sensitive><Text label="Birthday override (MM-DD)" value={p.birthdayDate} maxLength={5} onChange={change('birthdayDate')} placeholder="03-24" help="Leave blank to use your staff birthday." /></div>}
        {toggle('anniversary','Celebrate my work anniversary')}
        {p.anniversary && <div data-sensitive><Text type="date" label="Start date override" value={p.started} onChange={change('started')} help="Leave blank to use your staff start date." /></div>}
        {!u.staffId && (p.birthday || p.anniversary) && <p className="soft">Your account has no linked staff record. Enter dates above to schedule these celebrations.</p>}
      </>}
      {part === 'sound' && <>
        <p className="soft">Short tones play inside Omira after you interact with the page.</p>
        {sound('messages','Messages')}{sound('appointments','Appointments')}{sound('tasks','Completed tasks')}
      </>}
    </div>
  </Dialog>
}
