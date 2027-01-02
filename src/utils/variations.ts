import type { DocLine } from './businessDocuments';
export interface SnagItem { text: string; status: 'open' | 'done' | 'approved'; photo?: string; approvedBy?: string }
export const normalizeSnagItems = (raw: any): SnagItem[] => {
  if (Array.isArray(raw)) return raw.map((i) => ({ text: String(i?.text || ''), status: ['open','done','approved'].includes(i?.status) ? i.status : 'open', photo: i?.photo || '', approvedBy: i?.approvedBy || '' })).filter((i) => i.text);
  return String(raw || '').split('\n').filter(Boolean).map((text) => ({ text, status: 'open' as const }));
};
export const snagProgress = (items: SnagItem[]) => ({
  total: items.length, approved: items.filter((i) => i.status === 'approved').length,
  done: items.filter((i) => i.status === 'done' || i.status === 'approved').length,
});
/** Approved variation -> invoice line (price impact ex VAT, may be negative for omissions). */
export function variationInvoiceLine(rec: { title: string; amount: number | null; data: Record<string, any> }): DocLine {
  return { description: `Variation: ${rec.title}${rec.data?.description ? ' — ' + rec.data.description : ''}`,
    qty: 1, unit: 'job', unitPrice: Number(rec.data?.priceImpact ?? rec.amount) || 0,
    vatRate: rec.data?.vatRate === undefined || rec.data?.vatRate === null || rec.data?.vatRate === '' ? 13.5 : Number(rec.data.vatRate) || 0 };
}
