export type DocType='quotation'|'invoice'|'purchase_order';
export type DocStatus='draft'|'sent'|'accepted'|'paid'|'overdue'|'cancelled';
export type DiscountType='none'|'percent'|'fixed';
export interface DocLine{description:string;qty:number;unit:string;unitPrice:number;vatRate:number}
export interface DocTotals{subtotal:number;discount:number;discountedSubtotal:number;vat:number;total:number;rctDeduction:number;amountDue:number;vatByRate:Record<string,number>}
const r2=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
export function normalizeLine(l:any):DocLine{return{description:String(l?.description??''),qty:Number(l?.qty??l?.quantity)||0,unit:String(l?.unit??'item'),unitPrice:Number(l?.unitPrice??l?.unit_price??l?.price)||0,vatRate:Number(l?.vatRate??l?.vat_rate)||0};}
export const normalizeLines=(lines:any):DocLine[]=>(Array.isArray(lines)?lines:[]).map(normalizeLine);
export function normalizeDiscount(type:any,value:any):{discountType:DiscountType;discountValue:number}{
 const discountType:DiscountType=type==='percent'||type==='fixed'?type:'none';
 let discountValue=Math.max(0,Number(value)||0);
 if(discountType==='percent')discountValue=Math.min(100,discountValue);
 if(discountType==='none')discountValue=0;
 return{discountType,discountValue:r2(discountValue)};
}
export function computeTotals(rawLines:DocLine[],opts:{reverseCharge?:boolean;rctRate?:number;discountType?:DiscountType|string;discountValue?:number}={}):DocTotals{
 const lines=normalizeLines(rawLines);
 const nets=lines.map(l=>r2((Number(l.qty)||0)*(Number(l.unitPrice)||0)));
 const subtotal=r2(nets.reduce((a,n)=>a+n,0));
 const{discountType,discountValue}=normalizeDiscount(opts.discountType,opts.discountValue);
 // Manual discount comes off the ex-VAT subtotal, before VAT is worked out.
 let discount=0;
 if(subtotal>0&&discountType==='percent')discount=r2(subtotal*discountValue/100);
 else if(subtotal>0&&discountType==='fixed')discount=r2(Math.min(discountValue,subtotal));
 const discountedSubtotal=r2(subtotal-discount);
 // Spread the discount across lines in proportion to their net, so VAT at
 // mixed rates is charged on the discounted amount for each rate.
 const factor=subtotal>0?discountedSubtotal/subtotal:1;
 let vat=0;const vatByRate:Record<string,number>={};
 lines.forEach((l,i)=>{const rate=opts.reverseCharge?0:(Number(l.vatRate)||0);
  const v=r2(r2(nets[i]*factor)*rate/100);vat+=v;vatByRate[String(rate)]=r2((vatByRate[String(rate)]||0)+v);});
 vat=r2(vat);const total=r2(discountedSubtotal+vat);
 const rctDeduction=r2(discountedSubtotal*(Math.min(100,Math.max(0,Number(opts.rctRate)||0))/100));
 return{subtotal,discount,discountedSubtotal,vat,total,rctDeduction,amountDue:r2(total-rctDeduction),vatByRate};
}
export const DOC_LABEL:Record<DocType,string>={quotation:'Quotation',invoice:'Invoice',purchase_order:'Purchase Order'};
export const DOC_PREFIX:Record<DocType,string>={quotation:'QUO',invoice:'INV',purchase_order:'PO'};
export function effectiveStatus(d:{doc_type:string;status:string;due_date?:string|null}):string{
 if(d.doc_type==='invoice'&&d.status==='sent'&&d.due_date&&new Date(d.due_date)<new Date(new Date().toDateString()))return'overdue';return d.status;
}
export const IE_VAT_RATES=[23,13.5,9,4.8,0];
