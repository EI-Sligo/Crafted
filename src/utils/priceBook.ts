// My Prices & Services (Price Book): reusable priced items for quotes/invoices/POs.
import type { DocLine } from './businessDocuments';
export type PriceCategory = 'Materials' | 'Labour' | 'Services';
export const PRICE_CATEGORIES: PriceCategory[] = ['Materials', 'Labour', 'Services'];
export const PRICE_UNITS = ['m', 'm2', 'each', 'hour', 'day', 'job', 'item', 'sheet', 'litre', 'kg', 'length'];
export interface PriceItem {
  id?: string; name: string; category: PriceCategory; unit: string;
  price: number; // ex VAT, per unit
  vatRate: number; costPrice?: number; notes?: string; trade?: string;
}
export const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
/** Margin % on selling price, or null when no cost set. */
export function marginPct(item: Pick<PriceItem, 'price' | 'costPrice'>): number | null {
  const cost = Number(item.costPrice) || 0; const price = Number(item.price) || 0;
  if (!cost || !price) return null;
  return round2((price - cost) / price * 100);
}
export function lineFromPriceItem(item: PriceItem, qty: number): DocLine {
  return {
    description: item.name, qty: Number(qty) || 0, unit: item.unit || 'item',
    unitPrice: round2(item.price), vatRate: Number(item.vatRate) || 0,
  };
}
export function searchPriceItems<T extends PriceItem>(items: T[], query: string, category = 'All'): T[] {
  const q = query.trim().toLowerCase();
  return items.filter((i) => (category === 'All' || i.category === category)
    && (!q || `${i.name} ${i.category} ${i.unit} ${i.trade || ''}`.toLowerCase().includes(q)));
}
/** Starter packs — example prices only, fully editable after import. */
export const PRICE_BOOK_PRESETS: Record<string, PriceItem[]> = {
  Electrician: [
    { name: 'Twin & earth cable 2.5mm²', category: 'Materials', unit: 'm', price: 1.85, vatRate: 23, trade: 'Electrician' },
    { name: 'Twin & earth cable 1.5mm²', category: 'Materials', unit: 'm', price: 1.25, vatRate: 23, trade: 'Electrician' },
    { name: 'SWA cable 3-core 6mm²', category: 'Materials', unit: 'm', price: 4.90, vatRate: 23, trade: 'Electrician' },
    { name: 'Twin socket outlet (supplied & fitted)', category: 'Services', unit: 'each', price: 65, vatRate: 13.5, trade: 'Electrician' },
    { name: 'Consumer unit upgrade incl. RCBOs', category: 'Services', unit: 'job', price: 850, vatRate: 13.5, trade: 'Electrician' },
    { name: 'Call-out (first hour)', category: 'Labour', unit: 'job', price: 85, vatRate: 13.5, trade: 'Electrician' },
    { name: 'Electrician labour', category: 'Labour', unit: 'hour', price: 55, vatRate: 13.5, trade: 'Electrician' },
    { name: 'Certification & testing', category: 'Services', unit: 'job', price: 180, vatRate: 13.5, trade: 'Electrician' },
  ],
  Plumber: [
    { name: 'Copper pipe 15mm', category: 'Materials', unit: 'm', price: 6.50, vatRate: 23, trade: 'Plumber' },
    { name: 'PEX pipe 15mm', category: 'Materials', unit: 'm', price: 1.60, vatRate: 23, trade: 'Plumber' },
    { name: 'Call-out (first hour)', category: 'Labour', unit: 'job', price: 90, vatRate: 13.5, trade: 'Plumber' },
    { name: 'Plumber labour', category: 'Labour', unit: 'hour', price: 60, vatRate: 13.5, trade: 'Plumber' },
    { name: 'Immersion heater replacement', category: 'Services', unit: 'job', price: 320, vatRate: 13.5, trade: 'Plumber' },
  ],
  'Carpenter / Joiner': [
    { name: 'Skirting board supplied & fitted', category: 'Services', unit: 'm', price: 18, vatRate: 13.5, trade: 'Carpenter / Joiner' },
    { name: 'Internal door hung (door supplied by client)', category: 'Services', unit: 'each', price: 140, vatRate: 13.5, trade: 'Carpenter / Joiner' },
    { name: 'Stud wall framed & boarded', category: 'Services', unit: 'm2', price: 75, vatRate: 13.5, trade: 'Carpenter / Joiner' },
    { name: 'Carpenter labour', category: 'Labour', unit: 'day', price: 320, vatRate: 13.5, trade: 'Carpenter / Joiner' },
  ],
  Plasterer: [
    { name: 'Plasterboard supplied & fitted', category: 'Materials', unit: 'm2', price: 28, vatRate: 13.5, trade: 'Plasterer' },
    { name: 'Skim coat walls', category: 'Services', unit: 'm2', price: 22, vatRate: 13.5, trade: 'Plasterer' },
    { name: 'Plasterer labour', category: 'Labour', unit: 'day', price: 300, vatRate: 13.5, trade: 'Plasterer' },
  ],
  Painter: [
    { name: 'Walls painted (2 coats, paint included)', category: 'Services', unit: 'm2', price: 14, vatRate: 13.5, trade: 'Painter' },
    { name: 'Ceiling painted', category: 'Services', unit: 'm2', price: 11, vatRate: 13.5, trade: 'Painter' },
    { name: 'Painter labour', category: 'Labour', unit: 'day', price: 260, vatRate: 13.5, trade: 'Painter' },
  ],
  General: [
    { name: 'Labour', category: 'Labour', unit: 'hour', price: 45, vatRate: 13.5, trade: 'General' },
    { name: 'Labour', category: 'Labour', unit: 'day', price: 300, vatRate: 13.5, trade: 'General' },
    { name: 'Call-out', category: 'Labour', unit: 'job', price: 75, vatRate: 13.5, trade: 'General' },
    { name: 'Materials (at cost + markup in price)', category: 'Materials', unit: 'job', price: 0, vatRate: 23, trade: 'General' },
  ],
};
export const PRICE_BOOK_TRADES = Object.keys(PRICE_BOOK_PRESETS);
