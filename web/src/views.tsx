import { useLayoutEffect, useState } from 'react'
import { Button, Dialog, Text, Check } from './ui.tsx'
import { personalKey } from './drafts.tsx'
import { go } from './lib.ts'
type View = {name:string; query:string; columns:string[]; top:number; pinned:boolean}
const main=()=>document.getElementById('main')
const scroll=()=>main()?.scrollTop||0
export function SavedViews({scope,columns,apply,loaded=true}:{scope:string;columns:string[];apply:(cols:string[])=>void;loaded?:boolean}){
  const key=personalKey('views:'+scope)
  const [list,setList]=useState<View[]>(()=>{try{return JSON.parse(localStorage.getItem(key)||'[]')}catch{return []}})
  const [name,setName]=useState(''), [pinned,setPinned]=useState(true), [open,show]=useState(false)
  const query=new URLSearchParams(location.search)
  for(const k of ['add','account','part','lead','edit','import']) query.delete(k)
  const position=key+':scroll:'+query
  function write(next:View[]){
    localStorage.setItem(key,JSON.stringify(next))
    setList(next)
  }
  useLayoutEffect(()=>{
    if(!loaded) return
    const el=main()
    const restore=()=>{const y=sessionStorage.getItem(position); if(y && el) el.scrollTop=Number(y)}
    const raf=requestAnimationFrame(restore)
    const remember=()=>sessionStorage.setItem(position,String(scroll()))
    el?.addEventListener('scroll',remember)
    return ()=>{cancelAnimationFrame(raf);el?.removeEventListener('scroll',remember)}
  },[position,loaded])
  const restore=(v:View)=>{
    show(false)
    sessionStorage.setItem(key+':scroll:'+v.query,String(v.top))
    apply(v.columns)
    go(location.pathname+(v.query?'?'+v.query:''),{keep:true})
    if(main()) main()!.scrollTop=v.top
  }
  return <><Button onClick={()=>show(true)}>Saved views</Button>
    {list.filter(v=>v.pinned).map(v=><button key={v.name} className="chip" onClick={()=>restore(v)}>★ {v.name}</button>)}
    {open && <Dialog title="Saved views" text="Keep filters, sorting, columns, page and position in this browser." onClose={()=>show(false)}>
      <div className="stack"><Text label="View name" value={name} onChange={setName}/>
        <Check label="Pin above this list" value={pinned} onChange={setPinned}/>
        <Button kind="main" disabled={!name.trim() || name.length>60} onClick={()=>{
          write([{name:name.trim(),pinned,query:query.toString(),columns,top:scroll()},...list.filter(v=>v.name!==name.trim())])
          show(false);setName('')
        }}>{list.some(v=>v.name===name.trim())?'Update view':'Save current view'}</Button>
        {list.map(v=><div className="row wrap" key={v.name}><button className="link grow" onClick={()=>restore(v)}>{v.name}</button>
          <Button size="small" onClick={()=>write(list.map(w=>w===v?{...w,pinned:!w.pinned}:w))}>{v.pinned?'Unpin':'Pin'}</Button>
          <Button size="small" onClick={()=>write(list.filter(w=>w!==v))}>Remove</Button></div>)}
      </div>
    </Dialog>}</>
}
