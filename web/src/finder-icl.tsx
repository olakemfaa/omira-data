import { useEffect, useState } from 'react'
import { Download, FileText, MapPin } from 'lucide-react'
import { matchCity, ZIP_LIMIT, type PostalCity } from '../../shared/postal-cities.ts'
import { api, download, num, qs, useGet } from './lib.ts'
import { Alert, Button, Dialog, Seg, Switch, Tag } from './ui.tsx'

type Area = {zip:string;city:string;state:string}
const location = (a:Area) => a.city ? [a.zip,a.city+', '+a.state].join(' · ') : a.zip+' · Unknown ZIP'

export function useDirectoryOptions(states:string[], icl:boolean) {
  const [mode,setMode]=useState<'normal'|'city'|'zip'>('normal'), [input,setInput]=useState('')
  const [place,setPlace]=useState({state:'',name:''})
  const zipMode=mode!=='normal', state=states.length===1 ? states[0] : ''
  const city=place.state===state ? place.name : ''
  const towns=useGet<{cities:PostalCity[]}>(icl && mode==='city' && state ? '/api/finder/city-zips?state='+state : null)
  const {match,suggestions}=matchCity(towns.data?.cities ?? [],city)
  const setCity=(name:string)=>setPlace({state,name})
  const [clientMode,setClientMode]=useState(false), [client,setClient]=useState('')
  const codes=[...new Set(input.split(/[\s,;]+/).filter(Boolean))]
  const valid=codes.filter(c=>/^\d{5}$/.test(c)), key=valid.join(',')
  const [retry,retryLookup]=useState(0)
  const [result,setResult]=useState<{key:string;areas:Area[];error?:string}>()
  useEffect(()=>{
    if(!icl || mode!=='zip' || !key || valid.length>ZIP_LIMIT) return
    let active=true
    const timer=setTimeout(()=>{
      api('POST','/api/finder/zip-areas',{codes:valid})
        .then(({areas})=>{if(active)setResult({key,areas})})
        .catch(()=>{if(active)setResult({key,areas:[],error:'ZIP lookup failed. Check your connection and retry.'})})
    },180)
    return ()=>{active=false;clearTimeout(timer)}
  },[key,mode,icl,retry])
  const areas=result?.key===key?result.areas:[]
  const bad=codes.filter(c=>!/^\d{5}$/.test(c))
  const cityError=towns.error?'Could not load towns. Try again.':!towns.data?'Loading towns…':
    !city.trim()?'Enter a city or town to fill in its ZIP codes.':match?'':suggestions.length?'Choose a town or finish typing its name.':'No matching postal city in '+state+'. Check the spelling or use ZIP codes.'
  const error=!zipMode?'':!state?'Choose one state above.':mode==='city'?cityError:!codes.length?'Enter one or more ZIP codes.':
    codes.length>ZIP_LIMIT?'Use up to '+ZIP_LIMIT+' ZIP codes per search.':bad.length?'Use five digits for '+bad.join(', ')+'.':
    result?.key!==key?'Looking up ZIP codes…':result.error|| (areas.some(a=>a.state!==states[0])?'Remove unknown ZIPs and ZIPs outside the selected state.':'')
  const invalid=error || (clientMode && !client.trim()?'Enter the company name.':'')
  const active=icl && (zipMode || clientMode)
  return {active,zipMode,cityMode:mode==='city',invalid,reset:()=>{setInput('');setClient('');setMode('normal');setCity('');setClientMode(false)},
    fields:{...(zipMode?{zipCodes:mode==='city'?match?.codes??[]:codes}:{}),...(clientMode?{preparedFor:client.trim()}:{})},
    options:<div className="stack tight">
      <div className="row wrap">
        <Seg label="Search area" value={mode} options={[['normal','Standard'],['city','City or town'],['zip','ZIP codes']]} onChange={setMode}/>
        <Switch label="Prepare for another company" value={clientMode} onChange={setClientMode}/>
      </div>
      {mode==='city' && <>
        <label>City or town<input className="in" disabled={!state} value={city} autoComplete="off" spellCheck={false}
          placeholder={state?'Start typing a name in '+state:'Choose one state above'} maxLength={90}
          onChange={e=>setCity(e.target.value)}/></label>
        {error && <small role="status">{error}</small>}
        {state && towns.error && <Button size="small" onClick={()=>void towns.reload()}>Retry lookup</Button>}
        {suggestions.length>0 && <div className="chips">{suggestions.map(t=>
          <button className="chip" type="button" key={t.city} onClick={()=>setCity(t.city)}>{t.city}, {state}</button>)}</div>}
        {match && <div className="stack tight">
          <div className="row wrap">
            <b role="status">{match.city}, {state} · {match.codes.length} ZIP {match.codes.length===1?'code':'codes'}</b>
            <Button size="small" kind="plain" onClick={()=>{setInput(match.codes.join(', '));setMode('zip')}}>Edit ZIPs</Button>
          </div>
          <div className="chips" style={{maxHeight:148,overflowY:'auto'}}>{match.codes.map(code=><Tag key={code} tone="info">{code}</Tag>)}</div>
          <small className="soft">Includes all ZIP codes listed under this postal name. ZIP areas can cross town boundaries.</small>
        </div>}
      </>}
      {mode==='zip' && <>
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
    {find.areas?.length>6 && find.areas.every((a:Area)=>a.city===find.areas[0].city) ?
      <details><summary>{find.areas[0].city}, {find.areas[0].state} · {find.areas.length} ZIP codes</summary>
        <div className="chips">{find.areas.map((a:Area)=><Tag key={a.zip} tone="info">{a.zip}</Tag>)}</div></details> :
      find.areas?.length>0 && <div className="row wrap"><MapPin size={16}/>{find.areas.map((a:Area)=><Tag key={a.zip} tone="info">{location(a)}</Tag>)}</div>}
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
