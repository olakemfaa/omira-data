import { useState } from 'react'
import { IdCard, Printer, Download } from 'lucide-react'
import { api, download, useAct, useGet } from './lib.ts'
import { Button, Card, Load, SearchBox } from './ui.tsx'

type StaffID={id:string;name:string;position:string;me:boolean;print:boolean}
export function StaffIDs(){
  const d=useGet<{edition:string;missing:string[];rows:StaffID[]}>('/api/staff-ids',60)
  const [query,setQuery]=useState(''), [date,setDate]=useState(''), [busy,act]=useAct()
  const actions=(r:StaffID)=>{
    const url='/api/staff-ids/'+encodeURIComponent(r.id)+'/pdf'
    return <div className="row wrap">
      <Button size="small" icon={IdCard} onClick={()=>window.open(url,'_blank','noopener')}>View ID</Button>
      {r.print && <><Button size="small" icon={Download} onClick={()=>download(url+'?format=download')}>Download ID</Button>
        <Button size="small" icon={Printer} onClick={()=>window.open(url+'?format=a4','_blank','noopener')}>Print ID</Button></>}
    </div>
  }
  return <Card title="Naijomi staff IDs" text="Team members can see your photo, name, position, joining year and birthday without the birth year.">
    <Load of={d}>{x=>{
      const mine=x.rows.find(r=>r.me)
      return <div className="stack tight">
        <b>My ID · {x.edition}</b>
        {mine?actions(mine):<p>Complete your {x.missing.join(', ')} to issue your card. Use Change picture for your portrait or ask HR to update your record.</p>}
        {x.missing.includes('birthday') && <div className="row wrap"><label>Birthday<input type="date" className="in" value={date} onChange={e=>setDate(e.target.value)}/></label>
          <Button disabled={!date} busy={busy} onClick={()=>act(async()=>{await api('POST','/api/staff-ids/birthday',{birthday:date});await d.reload()})}>Save birthday</Button></div>}
        <small className="soft">Download both sides at card size. Print ID opens an A4 PDF with cutting marks. Print at 100%.</small>
        <details><summary>Team IDs ({x.rows.length})</summary>
          <div className="stack"><SearchBox label="Search team IDs" value={query} onChange={setQuery}/>
          {x.rows.filter(r=>(r.name+' '+r.position).toLowerCase().includes(query.trim().toLowerCase())).map(r=>
            <div key={r.id} className="row wrap between"><div><b>{r.name}</b><div className="soft">{r.position}</div></div>{actions(r)}</div>)}</div>
        </details>
      </div>
    }}</Load>
  </Card>
}
