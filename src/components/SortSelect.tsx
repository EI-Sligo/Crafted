import React,{useEffect,useState} from 'react';
import {SORT_LABELS,type SortKey} from '../utils/sorting';
export function usePersistentSort(storageKey:string,fallback:SortKey='newest'):[SortKey,(k:SortKey)=>void]{
 const [sort,setSort]=useState<SortKey>(()=>{try{const v=localStorage.getItem('crafted-sort-'+storageKey);return v&&v in SORT_LABELS?v as SortKey:fallback;}catch{return fallback;}});
 useEffect(()=>{try{localStorage.setItem('crafted-sort-'+storageKey,sort);}catch{}},[storageKey,sort]);
 return [sort,setSort];
}
export const SortSelect:React.FC<{value:SortKey;onChange:(k:SortKey)=>void;options:SortKey[];isDark?:boolean}>=({value,onChange,options,isDark})=>(
 <label className="flex items-center gap-2 text-xs font-bold">
  <span className="opacity-70">Sort</span>
  <select aria-label="Sort by" value={value} onChange={e=>onChange(e.target.value as SortKey)}
   className={`min-h-[44px] rounded-xl border px-2.5 text-xs font-bold ${isDark?'bg-slate-800 border-slate-700 text-white':'bg-white border-slate-300 text-slate-900'}`}>
   {options.map(o=><option key={o} value={o}>{SORT_LABELS[o]}</option>)}
  </select>
 </label>);
