import React,{useEffect,useRef,useState} from 'react';
import {ArrowUpDown,Check} from 'lucide-react';
import {SORT_LABELS,type SortKey} from '../utils/sorting';
export function usePersistentSort(storageKey:string,fallback:SortKey='newest'):[SortKey,(k:SortKey)=>void]{
 const [sort,setSort]=useState<SortKey>(()=>{try{const v=localStorage.getItem('crafted-sort-'+storageKey);return v&&v in SORT_LABELS?v as SortKey:fallback;}catch{return fallback;}});
 useEffect(()=>{try{localStorage.setItem('crafted-sort-'+storageKey,sort);}catch{}},[storageKey,sort]);
 return [sort,setSort];
}
/** Compact sort control: icon + current label, options in a small menu.
 *  Sits in the list toolbar instead of a full-width select row. */
export const SortSelect:React.FC<{value:SortKey;onChange:(k:SortKey)=>void;options:SortKey[];isDark?:boolean}>=({value,onChange,options})=>{
 const [open,setOpen]=useState(false); const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{ if(!open) return;
  const close=(e:Event)=>{ if(ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
  const esc=(e:KeyboardEvent)=>{ if(e.key==='Escape') setOpen(false); };
  document.addEventListener('pointerdown',close); document.addEventListener('keydown',esc);
  return ()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',esc);};
 },[open]);
 return (
  <div className="relative shrink-0" ref={ref}>
   <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={`Sort: ${SORT_LABELS[value]}`}
    onClick={()=>setOpen(o=>!o)}
    className="c-chip inline-flex items-center gap-1.5 min-h-[44px] px-3 text-xs font-bold cursor-pointer">
    <ArrowUpDown className="w-3.5 h-3.5" aria-hidden />
    <span className="whitespace-nowrap">{SORT_LABELS[value]}</span>
   </button>
   {open && (
    <div role="menu" aria-label="Sort by" className="c-card absolute right-0 top-[calc(100%+6px)] z-40 min-w-[190px] p-1.5 shadow-xl">
     <p className="c-muted px-2.5 pt-1.5 pb-1 text-[11px] font-bold uppercase tracking-wider">Sort by</p>
     {options.map(o=>(
      <button key={o} type="button" role="menuitemradio" aria-checked={o===value}
       onClick={()=>{onChange(o);setOpen(false);}}
       className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 min-h-[44px] text-left text-sm cursor-pointer ${o===value?'font-bold':'font-medium'}`}
       style={o===value?{background:'var(--c-amber-soft)',color:'var(--c-amber-text)'}:{color:'var(--c-text)'}}>
       {SORT_LABELS[o]}{o===value && <Check className="w-4 h-4" aria-hidden />}
      </button>))}
    </div>)}
  </div>);
};
