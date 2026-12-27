import { useEffect, useState } from 'react'
import { Download, FileText, MapPin } from 'lucide-react'
import { api, download, num, qs } from './lib.ts'
import { Alert, Button, Dialog, Switch, Tag } from './ui.tsx'

type Area = {zip:string;city:string;state:string}
const location = (a:Area) => a.city ? [a.zip,a.city+', '+a.state].join(' · ') : a.zip+' · Unknown ZIP'

export function useDirectoryOptions(states:string[], icl:boolean) {
  const [zipMode,setZipMode]=useState(false), [input,setInput]=useState('')
  const [clientMode,setClientMode]=useState(false), [client,setClient]=useState('')
  const codes=[...new Set(input.split(/[\s,;]+/).filter(Boolean))]
  const valid=codes.filter(c=>/^\d{5}$/.test(c)), key=valid.join(',')
  const [retry,retryLookup]=useState(0)
  const [result,setResult]=useState<{key:string;areas:Area[];error?:string}>()
  useEffect(()=>{
    if(!icl || !zipMode || !key || valid.length>200) return
    let active=true
    const timer=setTimeout(()=>{
      api('POST','/api/finder/zip-areas',{codes:valid})
        .then(({areas})=>{if(active)setResult({key,areas})})
        .catch(()=>{if(active)setResult({key,areas:[],error:'ZIP lookup failed. Check your connection and retry.'})})
    },180)
    return ()=>{active=false;clearTimeout(timer)}
  },[key,zipMode,icl,retry])
  const areas=result?.key===key?result.areas:[]
  const bad=codes.filter(c=>!/^\d{5}$/.test(c))
  const error=!zipMode?'':states.length!==1?'Choose one state above.':!codes.length?'Enter one or more ZIP codes.':
    codes.length>200?'Use up to 200 ZIP codes per search.':bad.length?'Use five digits for '+bad.join(', ')+'.':
    result?.key!==key?'Looking up ZIP codes…':result.error|| (areas.some(a=>a.state!==states[0])?'Remove unknown ZIPs and ZIPs outside the selected state.':'')
  const invalid=error || (clientMode && !client.trim()?'Enter the company name.':'')
  const active=icl && (zipMode || clientMode)
  return {active,zipMode,invalid,reset:()=>{setInput('');setClient('');setZipMode(false);setClientMode(false)},
    fields:{...(zipMode?{zipCodes:codes}:{}),...(clientMode?{preparedFor:client.trim()}:{})},
    options:<div className="stack tight">
      <div className="row wrap">
        <Switch label="Specific ZIP codes" value={zipMode} onChange={setZipMode}/>
        <Switch label="Prepare for another company" value={clientMode} onChange={setClientMode}/>
      </div>
      {zipMode && <>
        <label>ZIP codes<textarea className="in" rows={2} value={input} onChange={e=>setInput(e.target.value)}
          placeholder="07102, 08540, 07030" spellCheck={false} maxLength={2400}/></label>
        <small className="soft">Separate ZIPs with commas, spaces or new lines. Only businesses with a matching ZIP are included.</small>
        <div className="row wrap" aria-live="polite">
          {areas.map(a=><Tag key={a.zip} tone={a.state && (states.length===0 || states.includes(a.state))?'info':'warn'}>{location(a)}</Tag>)}
        </div>
        {error && <small role="status">{error}</small>}
        {result?.key===key && result.error && <Button size="small" onClick={()=>{setResult(undefined);retryLookup(n=>n+1)}}>Retry ZIP lookup</Button>}
      </>}
      {clientMode && <>
        <label>Prepared for<input className="in" value={client} maxLength={100} placeholder="Company name" onChange={e=>setClient(e.target.value)}/></label>
        <small className="soft">Creates a separate client list with an icL branded PDF and spreadsheet. Nothing goes into shared sheets automatically.</small>
      </>}
    </div>}
}

export function DirectoryInfo({find}:{find:any}){
  if(!find.prepared_for && !find.areas?.length)return null
  return <Alert><div className="stack tight">
    {find.prepared_for && <b>Prepared for {find.prepared_for}</b>}
    {find.areas?.length>0 && <div className="row wrap"><MapPin size={16}/>{find.areas.map((a:Area)=><Tag key={a.zip} tone="info">{location(a)}</Tag>)}</div>}
    {find.prepared_for && <small>Client list · Includes matching businesses already in your sheets. Download the current view as a PDF or spreadsheet.</small>}
  </div></Alert>
}

export function DirectoryPDF({id,filters,total,client}:{id:string;filters:Record<string,string>;total:number;client?:string}){
  const [open,setOpen]=useState(false), parts=Math.ceil(total/1200)
  const save=(part:number)=>download('/api/finder/'+id+'/export.pdf'+qs({...filters,part}))
  return <>
    <Button icon={FileText} kind={client?'main':undefined} title="Download all businesses matching the current filters" onClick={()=>parts===1?save(1):setOpen(true)}>Download PDF</Button>
    {open && <Dialog title="Download directory" text={num(total)+' businesses across '+parts+' PDF files. Each includes the icL logo and search area.'} onClose={()=>setOpen(false)}>
      <div className="stack">{Array.from({length:parts},(_,i)=>
        <Button key={i} icon={Download} onClick={()=>save(i+1)}>Part {i+1} · {num(i*1200+1)}–{num(Math.min(total,(i+1)*1200))}</Button>)}</div>
    </Dialog>}
  </>
}
