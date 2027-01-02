import React,{useState} from 'react';
import {isFullName,TERMS_DISCLAIMER} from '../utils/termsTemplates';
const input='c-input w-full px-3 py-2.5 text-sm min-h-[44px]';
/** Two-step acceptance: 1) review terms 2) full name + agree + confirm. */
export const AcceptanceStep:React.FC<{terms:string;confirmLabel:string;onConfirm:(name:string)=>void;
 secondaryLabel?:string;onSecondary?:(name:string)=>void;busy?:boolean}>=({terms,confirmLabel,onConfirm,secondaryLabel,onSecondary,busy})=>{
 const [step,setStep]=useState(1);const [name,setName]=useState('');const [agreed,setAgreed]=useState(false);const [err,setErr]=useState('');
 const go=(fn:(n:string)=>void)=>{if(!isFullName(name)){setErr('Please type your full name (first and last name).');return;}
  if(!agreed){setErr('Please tick the box to confirm you agree.');return;}setErr('');fn(name.trim());};
 if(step===1)return <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-slate-900">
  <p className="text-xs font-black uppercase tracking-wider text-slate-500">Step 1 of 2 — Review the terms</p>
  <div className="max-h-56 overflow-y-auto rounded-xl bg-white border border-slate-200 p-3 text-sm whitespace-pre-line leading-relaxed">{terms}</div>
  <p className="text-[11px] text-slate-500">{TERMS_DISCLAIMER}</p>
  <button className="w-full rounded-xl bg-amber-500 text-slate-950 font-bold py-3 min-h-[44px]" onClick={()=>setStep(2)}>I have read the terms — continue</button>
 </div>;
 return <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-slate-900">
  <p className="text-xs font-black uppercase tracking-wider text-slate-500">Step 2 of 2 — Confirm</p>
  <label className="block text-sm font-bold">Type your full name
   <input className={input} placeholder="e.g. Mary Murphy" value={name} onChange={e=>setName(e.target.value)} autoComplete="name"/></label>
  <label className="flex gap-2 items-start text-sm"><input type="checkbox" className="mt-1" checked={agreed} onChange={e=>setAgreed(e.target.checked)}/>
   <span>I agree to the terms above and confirm this is my decision. My name, the time and a copy of what I agreed to will be recorded.</span></label>
  {err&&<p className="text-sm font-bold text-red-600">{err}</p>}
  <div className="flex gap-2">
   <button disabled={busy} className="flex-1 rounded-xl bg-emerald-600 text-white font-bold py-3 min-h-[44px] disabled:opacity-50" onClick={()=>go(onConfirm)}>{confirmLabel}</button>
   {secondaryLabel&&onSecondary&&<button disabled={busy} className="flex-1 rounded-xl bg-red-600 text-white font-bold py-3 min-h-[44px] disabled:opacity-50" onClick={()=>go(onSecondary)}>{secondaryLabel}</button>}
  </div>
  <button className="text-xs font-bold text-slate-500 underline min-h-[44px]" onClick={()=>setStep(1)}>Back to terms</button>
 </div>;
};
