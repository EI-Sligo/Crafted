// Receipts/expenses: categories, timeframe filtering, accountant summary.
export const EXPENSE_CATEGORIES = ['Fuel', 'Materials', 'Tools', 'Van', 'Insurance', 'Phone', 'Training', 'Other'];
export interface ExpenseLike { title: string; amount: number | null; due_date: string | null; created_at: string; data: Record<string, any>; }
export const expenseDate = (e: ExpenseLike) => (e.due_date || e.created_at || '').slice(0, 10);
/** month = 'YYYY-MM' or '' for all; range = all|month|lastMonth|quarter|year */
export function filterExpenses<T extends ExpenseLike>(list: T[], range: string, month = '', now = new Date()): T[] {
  if (range === 'all') return list;
  const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  return list.filter((e) => {
    const d = expenseDate(e); if (!d) return false;
    if (range === 'month') return month ? d.startsWith(month) : d.startsWith(ym(now));
    if (range === 'lastMonth') { const p = new Date(now.getFullYear(), now.getMonth() - 1, 1); return d.startsWith(ym(p)); }
    if (range === 'quarter') { const q = new Date(now.getFullYear(), now.getMonth() - 2, 1); const end = new Date(now.getFullYear(), now.getMonth() + 1, 0); const iso = (x: Date) => `${ym(x)}-${String(x.getDate()).padStart(2, '0')}`; return d >= `${ym(q)}-01` && d <= iso(end); }
    if (range === 'year') return d.startsWith(String(now.getFullYear())) && d <= `${ym(now)}-${String(now.getDate()).padStart(2, '0')}`;
    return true;
  });
}
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
/** Amounts are gross (incl VAT); VAT portion extracted per receipt rate. */
export function expenseSummary(list: ExpenseLike[]) {
  const byCategory: Record<string, { count: number; gross: number; vat: number; net: number }> = {};
  let gross = 0, vat = 0;
  for (const e of list) {
    const g = r2(Number(e.amount) || 0); const rate = Number(e.data?.vatRate) || 0;
    const v = rate ? r2(g * rate / (100 + rate)) : 0;
    const cat = String(e.data?.category || 'Other');
    byCategory[cat] = byCategory[cat] || { count: 0, gross: 0, vat: 0, net: 0 };
    byCategory[cat].count++; byCategory[cat].gross = r2(byCategory[cat].gross + g);
    byCategory[cat].vat = r2(byCategory[cat].vat + v); byCategory[cat].net = r2(byCategory[cat].net + g - v);
    gross = r2(gross + g); vat = r2(vat + v);
  }
  return { count: list.length, gross, vat, net: r2(gross - vat), byCategory };
}
export function expenseCsvRows(list: ExpenseLike[]) {
  return list.map((e) => {
    const g = r2(Number(e.amount) || 0); const rate = Number(e.data?.vatRate) || 0;
    const v = rate ? r2(g * rate / (100 + rate)) : 0;
    return { date: expenseDate(e), title: e.title, category: e.data?.category || 'Other',
      supplier: e.data?.supplier || '', gross_eur: g, vat_rate_pct: rate, vat_eur: v, net_eur: r2(g - v),
      receipt: e.data?.photo || '' };
  });
}
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
/** One printable accountant file: summary + totals by category/VAT + receipt images. Print -> Save PDF. */
export function accountantHtml(list: ExpenseLike[], label: string, business = ''): string {
  const s = expenseSummary(list);
  const cats = Object.entries(s.byCategory).sort((a, b) => b[1].gross - a[1].gross)
    .map(([c, v]) => `<tr><td>${esc(c)}</td><td>${v.count}</td><td>€${v.net.toFixed(2)}</td><td>€${v.vat.toFixed(2)}</td><td><b>€${v.gross.toFixed(2)}</b></td></tr>`).join('');
  const rows = list.map((e) => { const g = Number(e.amount) || 0; const rate = Number(e.data?.vatRate) || 0;
    const v = rate ? g * rate / (100 + rate) : 0;
    return `<tr><td>${esc(expenseDate(e))}</td><td>${esc(e.title)}</td><td>${esc(e.data?.category || 'Other')}</td><td>${esc(e.data?.supplier || '')}</td><td>€${(g - v).toFixed(2)}</td><td>${rate}% €${v.toFixed(2)}</td><td><b>€${g.toFixed(2)}</b></td></tr>`; }).join('');
  const imgs = list.filter((e) => e.data?.photo)
    .map((e) => `<figure style="break-inside:avoid;margin:12px 0"><img src="${esc(e.data.photo)}" style="max-width:100%;max-height:520px"/><figcaption>${esc(expenseDate(e))} — ${esc(e.title)} — €${(Number(e.amount) || 0).toFixed(2)}</figcaption></figure>`).join('');
  return `<!doctype html><title>Expenses — ${esc(label)}</title><body style="font-family:sans-serif;padding:24px;color:#111">
  <h1>Expenses &amp; receipts</h1><p>${esc(business)} · ${esc(label)} · ${s.count} receipts</p>
  <h2>Totals by category</h2><table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse">
  <tr><th>Category</th><th>Receipts</th><th>Net</th><th>VAT</th><th>Gross</th></tr>${cats}
  <tr><td><b>Total</b></td><td><b>${s.count}</b></td><td><b>€${s.net.toFixed(2)}</b></td><td><b>€${s.vat.toFixed(2)}</b></td><td><b>€${s.gross.toFixed(2)}</b></td></tr></table>
  <h2>Receipts</h2><table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse">
  <tr><th>Date</th><th>Title</th><th>Category</th><th>Supplier</th><th>Net</th><th>VAT</th><th>Gross</th></tr>${rows}</table>
  <h2>Receipt images</h2>${imgs || '<p>No receipt images attached.</p>'}
  <p style="color:#666;font-size:12px">Generated by Crafted. Amounts gross incl. VAT; VAT portion extracted at each receipt's rate.</p></body>`;
}
