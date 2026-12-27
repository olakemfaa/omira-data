import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, FileText, MapPin, X } from 'lucide-react'
import { citySelection, completesCity, ZIP_LIMIT, type PostalCity } from '../../shared/postal-cities.ts'
import { api, download, num, qs, useGet } from './lib.ts'
import { Alert, Button, Dialog, Seg, Switch, Tag } from './ui.tsx'

type Area = {zip:string;city:string;state:string}
const location = (a:Area) => a.city ? [a.zip,a.city+', '+a.state].join(' · ') : a.zip+' · Unknown ZIP'

export function useDirectoryOptions(states:string[], icl:boolean) {
  const [mode,setMode]=useState<'normal'|'city'|'zip'>('normal'), [input,setInput]=useState('')
  const [place,setPlace]=useState({state:'',name:'',added:[] as PostalCity[]})
  const cityBox=useRef<HTMLInputElement>(null)
  const zipMode=mode!=='normal', state=states.length===1 ? states[0] : ''
  const city=place.state===state ? place.name : ''
  const towns=useGet<{cities:PostalCity[]}>(icl && mode==='city' && state ? '/api/finder/city-zips?state='+state : null)
  useEffect(()=>{
    if(place.state && place.state!==state)setPlace({state:'',name:'',added:[]})
  },[state,place.state])
  const added=place.state===state ? place.added : []
  const selection=citySelection(towns.data?.cities ?? [],added,city)
  const {suggestions,unknown,incomplete}=selection
  const setCity=(name:string,list=added)=>setPlace({state,name,added:list})
  const addCity=(suggestion?:PostalCity)=>{
    if(unknown.length || (incomplete && !suggestion)) return
    const list=suggestion ? citySelection(towns.data?.cities ?? [],added,city.replace(/[^,;]*$/,()=>suggestion.city)).towns : selection.towns
    setCity('',list)
    cityBox.current?.focus()
  }
  const options=useMemo(()=>{
    const chosen=new Set(place.state===state ? place.added.map(t=>t.city) : [])
    return towns.data?.cities.map(t=>
      <option key={t.city} value={t.city} disabled={chosen.has(t.city)}>
        {t.city} · {t.codes.length} ZIP {t.codes.length===1?'code':'codes'}{chosen.has(t.city)?' ✓':''}
      </option>)
  },[towns.data,place.added,state,place.state])
  const pickCity=(name:string)=>{
    const town=towns.data?.cities.find(t=>t.city===name)
    if(!town)return
    const completes=incomplete && completesCity(name,city.split(/[,;]/).at(-1) ?? '')
    if(unknown.length || (incomplete && !completes)) setCity(city,[...added,town])
    else setCity('',[...selection.towns.filter(t=>t.city!==name),town])
  }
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
    unknown.length?'Check these names in '+state+' · '+unknown.join(', '):
    incomplete ? suggestions.length?'Choose a town or finish typing its name.':'No matching postal city in '+state+'. Check the spelling or use ZIP codes.':
    !selection.codes.length?'Choose from the list or type names separated by commas.':selection.codes.length>ZIP_LIMIT?'Choose fewer cities.':''
  const error=!zipMode?'':!state?'Choose one state above.':mode==='city'?cityError:!codes.length?'Enter one or more ZIP codes.':
    codes.length>ZIP_LIMIT?'Use up to '+ZIP_LIMIT+' ZIP codes per search.':bad.length?'Use five digits for '+bad.join(', ')+'.':
    result?.key!==key?'Looking up ZIP codes…':result.error|| (areas.some(a=>a.state!==states[0])?'Remove unknown ZIPs and ZIPs outside the selected state.':'')
  const invalid=error || (clientMode && !client.trim()?'Enter the company name.':'')
  const active=icl && (zipMode || clientMode)
  return {active,zipMode,cityMode:mode==='city',invalid,reset:()=>{setInput('');setClient('');setMode('normal');setCity('',[]);setClientMode(false)},
    fields:{...(zipMode?{zipCodes:mode==='city'?selection.codes:codes}:{}),...(clientMode?{preparedFor:client.trim()}:{})},
    options:<div className="stack tight">
      <div className="row wrap">
        <Seg label="Search area" value={mode} options={[['normal','Standard'],['city','City or town'],['zip','ZIP codes']]} onChange={setMode}/>
        <Switch label="Prepare for another company" value={clientMode} onChange={setClientMode}/>
      </div>
      {mode==='city' && <>
        <label>Browse cities and towns<select className="in" value="" disabled={!towns.data} onChange={e=>pickCity(e.target.value)}>
          <option value="">{!state?'Choose one state above':towns.data?'All '+towns.data.cities.length+' cities and towns in '+state+' · A–Z':'Loading cities and towns…'}</option>
          {options}
        </select></label>
        <div className="row wrap" style={{alignItems:'flex-end'}}>
          <label className="grow" style={{minWidth:180}}>City or town<input className="in" ref={cityBox} disabled={!state} value={city} autoComplete="off" spellCheck={false}
            placeholder={state?added.length?'Add another city in '+state:'Type one or more names in '+state:'Choose one state above'}
            onKeyDown={e=>{if(e.key==='Enter' && !e.nativeEvent.isComposing){e.preventDefault();addCity()}}}
            onPaste={e=>{const value=e.clipboardData.getData('text');if(/[\r\n]/.test(value)){
              e.preventDefault()
              const el=e.currentTarget
              setCity((city.slice(0,el.selectionStart??0)+value.replace(/[\r\n]+/g,', ')+city.slice(el.selectionEnd??city.length)))
            }}}
            onChange={e=>setCity(e.target.value)}/></label>
          <Button size="small" disabled={!city.trim() || !!error} onClick={()=>addCity()}>Add city</Button>
        </div>
        {error && <small style={{overflowWrap:'anywhere'}} role="status">{error}</small>}
        {state && towns.error && <Button size="small" onClick={()=>void towns.reload()}>Retry lookup</Button>}
        {!unknown.length && suggestions.length>0 && <div className="chips">{suggestions.map(t=>
          <button className="chip" type="button" key={t.city} onClick={()=>addCity(t)}>{t.city}, {state}</button>)}</div>}
        {added.length>0 && <div className="chips">{added.map(t=>
          <span key={t.city} className="chip">{t.city} · {t.codes.length}<button type="button" aria-label={'Remove '+t.city} onClick={()=>setCity(city,added.filter(a=>a.city!==t.city))}><X size={14}/></button></span>)}</div>}
        {selection.codes.length>0 && <div className="stack tight">
          <div className="row wrap">
            <b role="status">{selection.towns.length===1?selection.towns[0].city+', '+state:selection.towns.length+' cities in '+state} · {selection.codes.length} ZIP {selection.codes.length===1?'code':'codes'}</b>
            <Button size="small" kind="plain" disabled={!!error} onClick={()=>{setInput(selection.codes.join(', '));setMode('zip')}}>Edit ZIPs</Button>
          </div>
          <div className="chips" style={{maxHeight:148,overflowY:'auto'}}>{selection.codes.map(code=><Tag key={code} tone="info">{code}</Tag>)}</div>
          <small className="soft">All listed ZIPs are included. Postal areas can cross town boundaries.</small>
        </div>}
      </>}
      {mode==='zip' && <>
        <label>ZIP codes<textarea className="in" rows={2} value={input} onChange={e=>setInput(e.target.value)}
          placeholder="07102, 08540, 07030" spellCheck={false} maxLength={ZIP_LIMIT*8}/></label>
        <small className="soft">Separate ZIPs with commas, spaces or new lines. Only businesses with a matching ZIP are included.</small>
        <div className="row wrap" style={{maxHeight:180,overflowY:"auto"}} aria-live="polite">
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
  const cities=[...new Set<string>(find.areas?.map((a:Area)=>a.city))]
  if(!find.prepared_for && !find.areas?.length)return null
  return <Alert><div className="stack tight">
    {find.prepared_for && <b>Prepared for {find.prepared_for}</b>}
    {find.areas?.length>6 ?
      <details><summary>{cities.length<=4?cities.join(', '):cities.length+' cities'}, {find.areas[0].state} · {find.areas.length} ZIP codes</summary>
        <div className="chips" style={{maxHeight:180,overflowY:'auto'}}>{find.areas.map((a:Area)=><Tag key={a.zip} tone="info">{cities.length===1?a.zip:location(a)}</Tag>)}</div></details> :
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
