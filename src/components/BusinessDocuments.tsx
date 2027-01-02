import React,{useEffect,useMemo,useState} from 'react';
import {supabase,isSupabaseConfigured} from '../services/supabaseClient';
import {computeTotals,normalizeLines,normalizeDiscount,DOC_LABEL,effectiveStatus,IE_VAT_RATES,type DocType,type DocLine} from '../utils/businessDocuments';
import {lineFromPriceItem,searchPriceItems,type PriceItem} from '../utils/priceBook';
import {toolsService} from '../services/toolsService';
import {recordToPriceItem} from './PriceBook';
import {AcceptanceStep} from './AcceptanceStep';
import {standardTerms,TERMS_DISCLAIMER} from '../utils/termsTemplates';

type Doc=any;
const eur=(n:number)=>'€'+(Number(n)||0).toFixed(2);
const inp='c-input w-full px-3 py-2.5 text-sm min-h-[44px]';
const lbl='block text-[11px] font-bold uppercase tracking-wide opacity-70 mb-1';
const btn='min-h-[44px] px-3 py-2 rounded-xl text-xs font-black cursor-pointer';
const emptyLine=():DocLine=>({description:'',qty:1,unit:'item',unitPrice:0,vatRate:23});
const totalsFor=(d:Doc)=>computeTotals(d.line_items||[],{reverseCharge:d.reverse_charge,rctRate:Number(d.rct_rate)||0,discountType:d.discount_type,discountValue:Number(d.discount_value)||0});
const discountLabel=(d:Doc)=>d.discount_type==='percent'?`Discount (${Number(d.discount_value)||0}%)`:'Discount';

export function DocumentPrintView({doc,publicMode}:{doc:Doc;publicMode?:boolean}){
 const lines:DocLine[]=normalizeLines(doc.line_items);
 const t=totalsFor(doc);
 return <div className="bg-white text-slate-900 rounded-2xl p-5 sm:p-8 shadow print:shadow-none print:rounded-none" id="biz-doc-print">
  <style>{`@media print{body *{visibility:hidden}#biz-doc-print,#biz-doc-print *{visibility:visible}#biz-doc-print{position:absolute;inset:0;width:100%}.no-print{display:none!important}}`}</style>
  <div className="flex flex-wrap justify-between gap-3 border-b-4 border-amber-500 pb-4">
   <div><div className="text-2xl font-black">{doc.business_name||'Your business'}</div>
   <div className="text-xs whitespace-pre-line">{[doc.business_address,doc.business_email,doc.business_phone,doc.business_vat_number?`VAT: ${doc.business_vat_number}`:''].filter(Boolean).join('\n')}</div></div>
   <div className="text-right"><div className="text-2xl font-black uppercase">{DOC_LABEL[doc.doc_type as DocType]||doc.doc_type}</div>
   <div className="text-sm font-bold">{doc.doc_number}</div>
   <div className="text-xs">Issued: {doc.issue_date}{doc.due_date?` · Due: ${doc.due_date}`:''}</div>
   <div className="text-xs font-bold uppercase">{effectiveStatus(doc)}</div>
   {doc.reference&&<div className="text-xs">Ref: {doc.reference}</div>}</div>
  </div>
  <div className="my-4 text-sm"><div className="text-[11px] font-black uppercase opacity-60">{doc.doc_type==='purchase_order'?'Supplier':'Bill to / Client'}</div>
  <div className="font-black">{doc.client_name||'—'}</div>
  <div className="text-xs whitespace-pre-line">{[doc.client_address,doc.client_email,doc.client_phone,doc.client_vat_number?`VAT: ${doc.client_vat_number}`:''].filter(Boolean).join('\n')}</div></div>
  <div className="overflow-x-auto -mx-1 px-1"><table className="w-full min-w-[540px] text-[13px] sm:text-sm border-collapse">
   <thead><tr className="border-b text-left text-[11px] uppercase tracking-wide"><th className="py-2 pr-3">Description</th><th className="py-2 px-2 text-right whitespace-nowrap">Qty</th><th className="py-2 px-2 whitespace-nowrap">Unit</th><th className="py-2 px-2 text-right whitespace-nowrap">Unit price</th><th className="py-2 px-2 text-right whitespace-nowrap">VAT</th><th className="py-2 pl-2 text-right whitespace-nowrap">Net</th></tr></thead>
   <tbody>{lines.map((l,i)=><tr key={i} className="border-b align-top"><td className="py-2.5 pr-3 min-w-[180px]">{l.description}</td><td className="py-2.5 px-2 text-right whitespace-nowrap">{l.qty}</td><td className="py-2.5 px-2 whitespace-nowrap">{l.unit}</td><td className="py-2.5 px-2 text-right whitespace-nowrap">{eur(l.unitPrice)}</td><td className="py-2.5 px-2 text-right whitespace-nowrap">{doc.reverse_charge?0:l.vatRate}%</td><td className="py-2.5 pl-2 text-right font-bold whitespace-nowrap">{eur(l.qty*l.unitPrice)}</td></tr>)}</tbody>
  </table></div>
  <div className="ml-auto w-full sm:w-72 mt-4 text-sm space-y-1">
   <div className="flex justify-between"><span>Subtotal (ex VAT)</span><b>{eur(t.subtotal)}</b></div>
   {t.discount>0&&<><div className="flex justify-between"><span>{discountLabel(doc)}</span><b>-{eur(t.discount)}</b></div>
   <div className="flex justify-between"><span>Subtotal after discount</span><b>{eur(t.discountedSubtotal)}</b></div></>}
   {Object.entries(t.vatByRate).map(([r,v])=><div key={r} className="flex justify-between"><span>VAT {r}%</span><b>{eur(v as number)}</b></div>)}
   <div className="flex justify-between border-t pt-2 text-base"><span>Total</span><b>{eur(t.total)}</b></div>
   {t.rctDeduction>0&&<><div className="flex justify-between"><span>RCT deduction {doc.rct_rate}%</span><b>-{eur(t.rctDeduction)}</b></div>
   <div className="flex justify-between border-t pt-2 text-base"><span>Amount due</span><b>{eur(t.amountDue)}</b></div></>}
  </div>
  {doc.reverse_charge&&<p className="text-xs font-bold mt-4">VAT reverse charge applies — VAT to be accounted for by the recipient (construction services, Section 16(3) VATCA 2010).</p>}
  {doc.rct_note&&<p className="text-xs mt-2 whitespace-pre-line">{doc.rct_note}</p>}
  {doc.notes&&<div className="mt-4 text-sm"><b>Notes</b><p className="whitespace-pre-line">{doc.notes}</p></div>}
  {doc.terms&&<div className="mt-3 text-xs"><b>Terms</b><p className="whitespace-pre-line">{doc.terms}</p></div>}
  {doc.accepted_by&&<p className="text-xs font-bold mt-3">Accepted by {doc.accepted_by}{doc.accepted_at?` on ${new Date(doc.accepted_at).toLocaleString('en-IE')}`:''}.</p>}
  <p className="text-[10px] opacity-50 mt-6">Created with Crafted{publicMode?' · This link was shared by the business above':''}</p>
 </div>;
}

export const PublicDocumentPage:React.FC<{token:string}>=({token})=>{
 const [doc,setDoc]=useState<Doc|null>(null);const [err,setErr]=useState('');const [note,setNote]=useState('');
 useEffect(()=>{(async()=>{const {data,error}=await supabase.rpc('get_public_document',{p_token:token});
  if(error||!data)setErr('This document link is not available. Ask the business to re-send it.');else setDoc(data);})();},[token]);
 const accept=async(name:string)=>{const terms=doc.terms||standardTerms('quotation');
  const {data,error}=await supabase.rpc('accept_public_document',{p_token:token,p_name:name,p_agreed:true,p_user_agent:navigator.userAgent,p_terms:terms});
  if(error||!data?.ok){setNote(data?.error||'Could not accept — ask the business to re-send.');return;}
  setDoc({...doc,status:'accepted',accepted_by:name,accepted_at:new Date().toISOString()});setNote(`Quotation accepted by ${name} — the business has been notified.`);};
 return <div className="min-h-screen bg-slate-100 p-3 sm:p-6"><div className="max-w-3xl mx-auto space-y-3">
  <div className="no-print flex flex-wrap gap-2 items-center"><button className={`${btn} bg-amber-500 text-slate-950`} onClick={()=>window.print()}>Print / Save PDF</button>

  <span className="text-xs font-bold text-slate-500">Read-only — shared by {doc?.business_name||'the business'}; amounts cannot be changed from this link.</span></div>
  {note&&<p className="no-print bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-xl p-3 text-sm font-bold">{note}</p>}
  {err&&<p className="bg-white rounded-xl p-4 font-bold">{err}</p>}
  {!doc&&!err&&<p className="p-4">Loading document…</p>}
  {doc&&<DocumentPrintView doc={doc} publicMode/>}
  {doc?.doc_type==='quotation'&&doc?.status==='sent'&&<AcceptanceStep terms={doc.terms||standardTerms('quotation')} confirmLabel="Confirm — accept quotation" onConfirm={n=>void accept(n)}/>}
 </div></div>;
};

export const BusinessDocuments:React.FC<{currentUser:any;isDark:boolean}>=({currentUser,isDark})=>{
 const [docs,setDocs]=useState<Doc[]>([]);const [edit,setEdit]=useState<Doc|null>(null);const [view,setView]=useState<Doc|null>(null);
 const [q,setQ]=useState('');const [filter,setFilter]=useState('all');const [msg,setMsg]=useState('');const [busy,setBusy]=useState(false);
 const [priceItems,setPriceItems]=useState<(PriceItem&{id:string})[]>([]);const [pbQ,setPbQ]=useState('');const [pbId,setPbId]=useState('');const [pbQty,setPbQty]=useState('1');const [saveToBook,setSaveToBook]=useState(false);
 const load=async()=>{if(!isSupabaseConfigured())return;const {data,error}=await supabase.from('business_documents').select('*').eq('owner_id',currentUser.id).order('created_at',{ascending:false});
  if(error)setMsg(error.message);else setDocs(data||[]);};
 useEffect(()=>{void load();toolsService.list('price_item').then(r=>setPriceItems(r.map(recordToPriceItem))).catch(()=>{});},[]);
 const filtered=useMemo(()=>docs.filter(d=>(filter==='all'||d.doc_type===filter||effectiveStatus(d)===filter)&&
  (`${d.doc_number} ${d.client_name} ${d.business_name}`.toLowerCase().includes(q.toLowerCase()))),[docs,q,filter]);
 const startNew=(type:DocType)=>setEdit({doc_type:type,status:'draft',issue_date:new Date().toISOString().slice(0,10),
  due_date:new Date(Date.now()+14*864e5).toISOString().slice(0,10),
  business_name:currentUser.companyName||currentUser.name||'',business_email:currentUser.supplierContactEmail||currentUser.email||'',
  business_phone:currentUser.supplierContactPhone||currentUser.phone||'',business_address:[currentUser.location?.town,currentUser.location?.county].filter(Boolean).join(', '),
  client_name:'',client_email:'',client_address:'',line_items:[emptyLine()],reverse_charge:false,rct_rate:0,discount_type:'none',discount_value:0,
  terms:standardTerms(type)});
 const save=async()=>{setBusy(true);setMsg('');
  const disc=normalizeDiscount(edit.discount_type,edit.discount_value);
  const payload={...edit,line_items:normalizeLines(edit.line_items),discount_type:disc.discountType,discount_value:disc.discountValue,owner_id:currentUser.id};delete payload.view_count;delete payload.last_viewed_at;delete payload.created_at;delete payload.updated_at;delete payload.accepted_by;delete payload.accepted_at;delete payload.acceptance_hash;
  if(!payload.id)delete payload.id; if(!payload.doc_number)delete payload.doc_number; if(!payload.share_token)delete payload.share_token;
  const res=payload.id?await supabase.from('business_documents').update(payload).eq('id',payload.id).select().single()
                      :await supabase.from('business_documents').insert(payload).select().single();
  setBusy(false);if(res.error){setMsg(res.error.message);return;}
  if(saveToBook){const known=new Set(priceItems.map(i=>`${i.name.toLowerCase()}|${i.unit}`));
   for(const l of normalizeLines(edit.line_items)){if(l.description.trim()&&l.unitPrice>0&&!known.has(`${l.description.trim().toLowerCase()}|${l.unit}`)){known.add(`${l.description.trim().toLowerCase()}|${l.unit}`);
    try{await toolsService.create('price_item',l.description.trim(),{category:'Services',unit:l.unit,price:l.unitPrice,vatRate:l.vatRate,costPrice:null},{amount:l.unitPrice});}catch{}}}
   toolsService.list('price_item').then(r=>setPriceItems(r.map(recordToPriceItem))).catch(()=>{});}
  setEdit(null);setMsg(`Saved ${res.data.doc_number}`);await load();};
 const setStatus=async(d:Doc,status:string)=>{const {error}=await supabase.from('business_documents').update({status}).eq('id',d.id);
  if(error)setMsg(error.message);else{setMsg(`${d.doc_number} marked ${status}`);await load();}};
 const share=async(d:Doc)=>{let doc=d;
  if(d.status==='draft'){const {error}=await supabase.from('business_documents').update({status:'sent'}).eq('id',d.id);if(error){setMsg(error.message);return;}doc={...d,status:'sent'};await load();}
  const url=`${window.location.origin}${window.location.pathname}?doc=${doc.share_token}`;
  try{if(navigator.share)await navigator.share({title:`${DOC_LABEL[doc.doc_type as DocType]} ${doc.doc_number}`,url});
   else{await navigator.clipboard.writeText(url);setMsg('Share link copied — anyone with the link can view/print, no login needed.');}}
  catch{/* user cancelled */}};
 const convert=async(d:Doc,asInvoice=false)=>{const {id,doc_number,share_token,view_count,last_viewed_at,created_at,updated_at,accepted_by,accepted_at,acceptance_hash,...rest}=d;
  const {data,error}=await supabase.from('business_documents').insert({...rest,owner_id:currentUser.id,doc_type:asInvoice?'invoice':d.doc_type,status:'draft',
   issue_date:new Date().toISOString().slice(0,10),due_date:new Date(Date.now()+14*864e5).toISOString().slice(0,10),
   reference:`From ${d.doc_number}`}).select().single();
  if(error)setMsg(error.message);else{setMsg(`Created draft ${data.doc_number} from ${d.doc_number}`);await load();}};
 const remove=async(d:Doc)=>{if(!confirm(`Delete ${d.doc_number}?`))return;
  const {error}=await supabase.from('business_documents').delete().eq('id',d.id);
  if(error)setMsg(error.message);else await load();};
 const lines:DocLine[]=normalizeLines(edit?.line_items);
 const totals=edit?totalsFor({...edit,line_items:lines}):null;
 const card=`rounded-2xl p-4 border ${isDark?'bg-slate-900 border-slate-800':'bg-white border-slate-200'}`;
 return <div className={`${card} space-y-3`}>
  <div><div className="font-black">Quotations, Invoices & Purchase Orders</div>
  <p className="text-xs opacity-70">Create, print/PDF and share a link your client can open without logging in. Private to you — admin cannot see these.</p></div>
  <div className="flex flex-wrap gap-2">
   {(['quotation','invoice','purchase_order'] as DocType[]).map(t=>
    <button key={t} className={`${btn} bg-amber-500 text-slate-950`} onClick={()=>startNew(t)}>+ {DOC_LABEL[t]}</button>)}
  </div>
  <div className="flex gap-2"><input className={inp} placeholder="Search number or client…" value={q} onChange={e=>setQ(e.target.value)}/>
   <select className={inp} value={filter} onChange={e=>setFilter(e.target.value)}>
    <option value="all">All</option><option value="quotation">Quotations</option><option value="invoice">Invoices</option>
    <option value="purchase_order">Purchase Orders</option><option value="draft">Draft</option><option value="sent">Sent</option>
    <option value="accepted">Accepted</option><option value="paid">Paid</option><option value="overdue">Overdue</option></select></div>
  {msg&&<p className="text-xs font-bold text-amber-500">{msg}</p>}
  {filtered.length===0&&<p className="text-xs opacity-60">No documents yet.</p>}
  {filtered.map(d=>{const t=totalsFor(d);
   return <div key={d.id} className={`rounded-xl p-3 border ${isDark?'border-slate-700':'border-slate-200'}`}>
    <div className="flex flex-wrap justify-between gap-2"><div>
     <b>{DOC_LABEL[d.doc_type as DocType]} {d.doc_number}</b> <span className="text-[11px] font-black uppercase text-amber-500">{effectiveStatus(d)}</span>
     <div className="text-xs opacity-70">{d.client_name||'No client'} · {d.issue_date}{d.due_date?` · due ${d.due_date}`:''} · {d.view_count||0} views</div></div>
     <b>{eur(t.amountDue)}</b></div>
    <div className="flex flex-wrap gap-1.5 mt-2">
     <button className={`${btn} bg-slate-700 text-white`} onClick={()=>setView(d)}>View / Print</button>
     {d.status==='draft'
       ?<button className={`${btn} bg-slate-700 text-white`} onClick={()=>setEdit({...d})}>Edit</button>
       :<button className={`${btn} bg-slate-700 text-white`} title="Sent documents are locked — duplicate to revise" onClick={()=>void convert({...d,doc_type:d.doc_type})}>Duplicate to revise</button>}
     <button className={`${btn} bg-amber-500 text-slate-950`} onClick={()=>void share(d)}>Share link</button>
     {d.client_email&&<a className={`${btn} bg-slate-700 text-white inline-flex items-center`} href={`mailto:${d.client_email}?subject=${encodeURIComponent(`${DOC_LABEL[d.doc_type as DocType]} ${d.doc_number}`)}&body=${encodeURIComponent(`Hi,\n\nPlease find your ${DOC_LABEL[d.doc_type as DocType].toLowerCase()} here: ${window.location.origin}${window.location.pathname}?doc=${d.share_token}\n\nThanks,\n${d.business_name||''}`)}`}>Email</a>}
     {d.doc_type!=='invoice'&&<button className={`${btn} bg-slate-700 text-white`} onClick={()=>void convert(d,true)}>Convert to invoice</button>}
     {d.doc_type==='quotation'&&['sent','draft'].includes(d.status)&&<button className={`${btn} bg-emerald-600 text-white`} onClick={()=>void setStatus(d,'accepted')}>Accepted</button>}
     {d.doc_type==='invoice'&&['sent','draft','overdue'].includes(d.status)&&<button className={`${btn} bg-emerald-600 text-white`} onClick={()=>void setStatus(d,'paid')}>Mark paid</button>}
     <button className={`${btn} bg-red-900 text-white`} onClick={()=>void remove(d)}>Delete</button>
    </div></div>;})}
  {view&&<div className="fixed inset-0 z-[200] overflow-y-auto bg-slate-950/90 p-3">
   <div className="max-w-3xl mx-auto space-y-2">
    <div className="no-print flex gap-2"><button className={`${btn} bg-amber-500 text-slate-950`} onClick={()=>window.print()}>Print / Save PDF</button>
    <button className={`${btn} bg-slate-700 text-white`} onClick={()=>setView(null)}>Close ✕</button></div>
    <DocumentPrintView doc={view}/></div></div>}
  {edit&&<div className="fixed inset-0 z-[200] overflow-y-auto p-3" style={{background:'var(--c-bg)',color:'var(--c-text)'}}>
   <div className="max-w-3xl mx-auto space-y-3 pb-10">
    <div className="flex justify-between items-center"><b>{edit.id?'Edit':'New'} {DOC_LABEL[edit.doc_type as DocType]} {edit.doc_number||''}</b>
     <button className={`${btn} bg-slate-700 text-white`} onClick={()=>setEdit(null)}>Close ✕</button></div>
    <div className="grid sm:grid-cols-2 gap-3">
     {([['business_name','Your business name'],['business_email','Business email'],['business_phone','Business phone'],['business_vat_number','Your VAT number'],
        ['client_name','Client / supplier name'],['client_email','Client email'],['client_phone','Client phone'],['client_vat_number','Client VAT number'],
        ['reference','Reference / PO number']] as const).map(([k,l])=>
      <div key={k}><label className={lbl}>{l}</label><input className={inp} value={edit[k]||''} onChange={e=>setEdit({...edit,[k]:e.target.value})}/></div>)}
     <div><label className={lbl}>Status</label><select className={inp} value={edit.status} onChange={e=>setEdit({...edit,status:e.target.value})}>
      {['draft','sent','accepted','paid','cancelled'].map(s=><option key={s} value={s}>{s}</option>)}</select></div>
     <div><label className={lbl}>Issue date</label><input type="date" className={inp} value={edit.issue_date||''} onChange={e=>setEdit({...edit,issue_date:e.target.value})}/></div>
     <div><label className={lbl}>Due / valid until</label><input type="date" className={inp} value={edit.due_date||''} onChange={e=>setEdit({...edit,due_date:e.target.value})}/></div>
    </div>
    <div className="grid sm:grid-cols-2 gap-3">
     <div><label className={lbl}>Business address</label><textarea className={inp} value={edit.business_address||''} onChange={e=>setEdit({...edit,business_address:e.target.value})}/></div>
     <div><label className={lbl}>Client address</label><textarea className={inp} value={edit.client_address||''} onChange={e=>setEdit({...edit,client_address:e.target.value})}/></div>
    </div>
    <b className="text-sm">Line items (prices ex VAT)</b>
    {lines.map((l,i)=><div key={i} className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
     <div className="col-span-2"><label className={lbl}>Description</label><input className={inp} value={l.description}
      onChange={e=>{const a=[...lines];a[i]={...l,description:e.target.value};setEdit({...edit,line_items:a});}}/></div>
     <div><label className={lbl}>Qty</label><input type="number" step="any" className={inp} value={l.qty}
      onChange={e=>{const a=[...lines];a[i]={...l,qty:Number(e.target.value)};setEdit({...edit,line_items:a});}}/></div>
     <div><label className={lbl}>Unit</label><input className={inp} value={l.unit}
      onChange={e=>{const a=[...lines];a[i]={...l,unit:e.target.value};setEdit({...edit,line_items:a});}}/></div>
     <div><label className={lbl}>Unit € ex VAT</label><input type="number" step="any" className={inp} value={l.unitPrice}
      onChange={e=>{const a=[...lines];a[i]={...l,unitPrice:Number(e.target.value)};setEdit({...edit,line_items:a});}}/></div>
     <div><label className={lbl}>VAT %</label><select className={inp} value={l.vatRate}
      onChange={e=>{const a=[...lines];a[i]={...l,vatRate:Number(e.target.value)};setEdit({...edit,line_items:a});}}>
      {IE_VAT_RATES.map(r=><option key={r} value={r}>{r}%</option>)}</select></div>
     <button className={`${btn} bg-red-900 text-white`} onClick={()=>setEdit({...edit,line_items:lines.filter((_,j)=>j!==i)})}>Remove</button>
    </div>)}
    <div className="c-surface-2 rounded-xl p-3 space-y-2">
     <b className="text-sm">Add from Price Book (My Prices &amp; Services)</b>
     {priceItems.length===0?<p className="text-xs text-slate-400">No saved prices yet — set them up in Business Tools → My Prices &amp; Services, or tick below to save a manual line.</p>
     :<div className="grid sm:grid-cols-4 gap-2">
      <div className="sm:col-span-2"><label className={lbl}>Search / select item</label>
       <input className={inp} placeholder="Search e.g. plasterboard, cable, socket…" value={pbQ} onChange={e=>setPbQ(e.target.value)}/>
       <select className={inp} value={pbId} onChange={e=>setPbId(e.target.value)}>
        <option value="">Select item…</option>
        {searchPriceItems(priceItems,pbQ).map(i=><option key={i.id} value={i.id}>{i.name} — €{i.price}/{i.unit==='m2'?'m²':i.unit} ex VAT</option>)}
       </select></div>
      <div><label className={lbl}>Qty ({priceItems.find(i=>i.id===pbId)?.unit==='m2'?'m²':priceItems.find(i=>i.id===pbId)?.unit||'units'})</label>
       <input type="number" step="any" className={inp} value={pbQty} onChange={e=>setPbQty(e.target.value)}/></div>
      <button className={`${btn} bg-amber-500 text-slate-950 self-end`} onClick={()=>{const it=priceItems.find(i=>i.id===pbId);
       if(!it){setMsg('Pick a Price Book item first.');return;}
       setEdit({...edit,line_items:[...lines.filter(l=>l.description.trim()),lineFromPriceItem(it,Number(pbQty)||0)]});}}>+ Add item</button>
     </div>}
    </div>
    <button className={`${btn} bg-slate-700 text-white`} onClick={()=>setEdit({...edit,line_items:[...lines,emptyLine()]})}>+ Add one-off line manually</button>
    <label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={saveToBook} onChange={e=>setSaveToBook(e.target.checked)}/> Save manual lines to my Price Book for next time</label>
    <div className="grid sm:grid-cols-2 gap-3">
     <div><label className={lbl}>Discount</label><select className={inp} value={edit.discount_type||'none'}
      onChange={e=>setEdit({...edit,discount_type:e.target.value,discount_value:e.target.value==='none'?0:(edit.discount_value||0)})}>
      <option value="none">No discount</option><option value="percent">Percentage (%)</option><option value="fixed">Fixed amount (€)</option></select></div>
     {edit.discount_type&&edit.discount_type!=='none'&&<div><label className={lbl}>{edit.discount_type==='percent'?'Discount %':'Discount € (ex VAT)'}</label>
      <input type="number" step="any" min="0" max={edit.discount_type==='percent'?100:undefined} className={inp} value={edit.discount_value??0}
      onChange={e=>setEdit({...edit,discount_value:Number(e.target.value)})}/></div>}
    </div>
    <p className="text-xs opacity-70 -mt-1">Discount comes off the subtotal before VAT is worked out.</p>
    <label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={!!edit.reverse_charge}
     onChange={e=>setEdit({...edit,reverse_charge:e.target.checked})}/> VAT reverse charge (construction subcontractor — recipient accounts for VAT)</label>
    <div className="grid sm:grid-cols-2 gap-3">
     <div><label className={lbl}>RCT deduction % (0 if none)</label><select className={inp} value={edit.rct_rate||0}
      onChange={e=>setEdit({...edit,rct_rate:Number(e.target.value)})}>{[0,20,35].map(r=><option key={r} value={r}>{r}%</option>)}</select></div>
     <div><label className={lbl}>CIS/RCT note</label><input className={inp} value={edit.rct_note||''} placeholder="e.g. RCT applies, principal contractor to deduct"
      onChange={e=>setEdit({...edit,rct_note:e.target.value})}/></div>
    </div>
    <details className="text-sm"><summary className="cursor-pointer font-bold min-h-[44px] flex items-center">What is RCT?</summary>
     <p className="text-xs opacity-80 mt-1">RCT is Relevant Contracts Tax. It only applies when you are subcontracting to a principal contractor (for example on a construction site) — they must deduct 0%, 20% or 35% from what they pay you and send it to Revenue, and you claim it back as a credit against your tax. It is not a discount. For normal work for householders or your own customers, leave it at 0%.</p></details>
    <div><label className={lbl}>Notes</label><textarea className={inp} value={edit.notes||''} onChange={e=>setEdit({...edit,notes:e.target.value})}/></div>
    <div><label className={lbl}>Terms (editable)</label><textarea rows={6} className={inp} value={edit.terms||''} onChange={e=>setEdit({...edit,terms:e.target.value})}/>
     <button type="button" className={`${btn} bg-slate-700 text-white mt-1`} onClick={()=>setEdit({...edit,terms:standardTerms(edit.doc_type)})}>Use standard {DOC_LABEL[edit.doc_type as DocType]} terms</button>
     <p className="text-[11px] opacity-60 mt-1">{TERMS_DISCLAIMER}</p></div>
    {totals&&<div className="text-sm">Subtotal {eur(totals.subtotal)}{totals.discount>0&&<> · {discountLabel(edit)} -{eur(totals.discount)} · After discount {eur(totals.discountedSubtotal)}</>} · VAT {eur(totals.vat)} · <b>Total {eur(totals.total)}</b>
     {totals.rctDeduction>0&&<> · RCT -{eur(totals.rctDeduction)} · <b>Due {eur(totals.amountDue)}</b></>}</div>}
    <button disabled={busy} className={`${btn} bg-amber-500 text-slate-950 w-full`} onClick={()=>void save()}>{busy?'Saving…':'Save document'}</button>
   </div></div>}
 </div>;
};
