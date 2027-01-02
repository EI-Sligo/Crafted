export const TERMS_DISCLAIMER='Standard wording to get you started — not legal advice. Have a solicitor review your terms before relying on them, especially for large jobs.';
export const QUOTATION_TERMS=`Quotation valid for 30 days from the issue date. Prices are ex VAT unless stated otherwise; VAT is charged at the rate shown.
A deposit may be required before work starts or materials are ordered, as agreed in writing. The balance is due on completion unless other payment terms are agreed in writing.
This quotation covers only the work and materials listed. Any extra or changed work (a variation) will be priced and agreed with you before it goes ahead, and added to the final invoice.
Dates are estimates and may move for reasons outside our control (for example weather, deliveries or access). We will keep you informed.
If you cancel after accepting, you may be charged for materials ordered and work already done.
Payment is due within 14 days of invoice date unless otherwise agreed. Late payment may incur interest and reasonable recovery costs as allowed by law.`;
export const INVOICE_TERMS=`Payment due within 14 days of the invoice date unless other terms were agreed in writing. Please quote the invoice number with your payment.
VAT is charged at the rate shown. Where VAT reverse charge or RCT applies, this is stated on the invoice.
Please tell us promptly if anything on this invoice looks wrong so we can sort it out.
Late payment may incur interest and reasonable recovery costs as allowed by law. Materials supplied remain our property until paid for in full, where allowed by law.`;
export const VARIATION_TERMS=`This variation is extra or changed work compared with the original quotation. The price impact shown is ex VAT unless stated otherwise; VAT is charged at the rate shown.
Work on this variation will only go ahead after you approve it. Approved variations are added to the final invoice. If you reject it, the original quoted work continues unchanged.
Any effect on the completion date will be agreed with you.`;
export const SNAG_TERMS=`By signing off, you confirm the snag items marked approved have been completed to a reasonable standard, based on what could be seen at the time.
Signing off does not remove your rights for hidden defects or anything covered by a guarantee or by law. Please report any new issues promptly.`;
export function standardTerms(kind:string):string{
 return kind==='invoice'?INVOICE_TERMS:kind==='variation'?VARIATION_TERMS:kind==='snag'?SNAG_TERMS:QUOTATION_TERMS;
}
export function isFullName(name:string):boolean{
 return name.trim().split(/\s+/).filter(Boolean).length>=2;
}
