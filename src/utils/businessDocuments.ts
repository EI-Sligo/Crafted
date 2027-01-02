export type DocType='quotation'|'invoice'|'purchase_order';
export type DocStatus='draft'|'sent'|'accepted'|'paid'|'overdue'|'cancelled';
export interface DocLine{description:string;qty:number;unit:string;unitPrice:number;vatRate:number}
export interface DocTotals{subtotal:number;vat:number;total:number;rctDeduction:number;amountDue:number;vatByRate:Record<string,number>}
const r2=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
export function normalizeLine(l:any):DocLine{return{description:String(l?.description??''),qty:Number(l?.qty??l?.quantity)||0,unit:String(l?.unit??'item'),unitPrice:Number(l?.unitPrice??l?.unit_price??l?.price)||0,vatRate:Number(l?.vatRate??l?.vat_rate)||0};}
export const normalizeLines=(lines:any):DocLine[]=>(Array.isArray(lines)?lines:[]).map(normalizeLine);
export function computeTotals(rawLines:DocLine[],opts:{reverseCharge?:boolean;rctRate?:number}={}):DocTotals{
 let subtotal=0,vat=0;const vatByRate:Record<string,number>={};
 for(const l of normalizeLines(rawLines)){const net=r2((Number(l.qty)||0)*(Number(l.unitPrice)||0));subtotal+=net;const rate=opts.reverseCharge?0:(Number(l.vatRate)||0);const v=r2(net*rate/100);vat+=v;vatByRate[String(rate)]=r2((vatByRate[String(rate)]||0)+v);}
 subtotal=r2(subtotal);vat=r2(vat);const total=r2(subtotal+vat);const rctDeduction=r2(subtotal*((Number(opts.rctRate)||0)/100));
 return{subtotal,vat,total,rctDeduction,amountDue:r2(total-rctDeduction),vatByRate};
}
export const DOC_LABEL:Record<DocType,string>={quotation:'Quotation',invoice:'Invoice',purchase_order:'Purchase Order'};
export const DOC_PREFIX:Record<DocType,string>={quotation:'QUO',invoice:'INV',purchase_order:'PO'};
export function effectiveStatus(d:{doc_type:string;status:string;due_date?:string|null}):string{
 if(d.doc_type==='invoice'&&d.status==='sent'&&d.due_date&&new Date(d.due_date)<new Date(new Date().toDateString()))return'overdue';return d.status;
}
export const IE_VAT_RATES=[23,13.5,9,4.8,0];
