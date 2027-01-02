import React, { useEffect, useMemo, useState } from 'react';
import { toolsService, ToolRecord } from '../services/toolsService';
import { PRICE_BOOK_PRESETS, PRICE_BOOK_TRADES, PRICE_CATEGORIES, PRICE_UNITS, marginPct, searchPriceItems, type PriceItem } from '../utils/priceBook';
import { IE_VAT_RATES } from '../utils/businessDocuments';

const inp = 'c-input w-full px-3 py-2.5 text-sm min-h-[44px]';
const lbl = 'c-label';
const btn = 'c-btn-primary px-4 py-2.5 min-h-[44px] text-sm';
const btn2 = 'c-btn-secondary px-3 py-2 min-h-[44px] text-sm';
const card = 'c-card p-4 sm:p-5 space-y-3';
const eur = (n: number) => `€${(Number(n) || 0).toFixed(2)}`;
export const recordToPriceItem = (r: ToolRecord): PriceItem & { id: string } => ({
  id: r.id, name: r.title, category: r.data.category || 'Materials', unit: r.data.unit || 'item',
  price: Number(r.data.price ?? r.amount) || 0, vatRate: Number(r.data.vatRate) || 0,
  costPrice: r.data.costPrice ? Number(r.data.costPrice) : undefined, notes: r.data.notes || '', trade: r.data.trade || '',
});

export const PriceBook: React.FC = () => {
  const [records, setRecords] = useState<ToolRecord[]>([]);
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const [q, setQ] = useState(''); const [cat, setCat] = useState('All');
  const [trade, setTrade] = useState('Electrician');
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', category: 'Materials', unit: 'm2', price: '', costPrice: '', vatRate: '13.5', notes: '' });
  const load = async () => { try { setRecords(await toolsService.list('price_item')); } catch (e: any) { setMsg(e.message); } };
  useEffect(() => { void load(); }, []);
  const items = useMemo(() => searchPriceItems(records.map(recordToPriceItem), q, cat), [records, q, cat]);
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    if (!form.name.trim() || !(parseFloat(form.price) >= 0)) { setMsg('Name and price (ex VAT) required.'); return; }
    setBusy(true);
    const data = { category: form.category, unit: form.unit, price: parseFloat(form.price) || 0,
      costPrice: form.costPrice ? parseFloat(form.costPrice) : null, vatRate: parseFloat(form.vatRate) || 0, notes: form.notes };
    try {
      if (editId) { const prev = records.find((r) => r.id === editId); await toolsService.update(editId, { title: form.name.trim(), data: { ...data, trade: prev?.data.trade || '' }, amount: data.price }); }
      else await toolsService.create('price_item', form.name.trim(), data, { amount: data.price });
      setForm({ name: '', category: 'Materials', unit: 'm2', price: '', costPrice: '', vatRate: '13.5', notes: '' });
      setEditId(null); setMsg('Saved to your Price Book.'); await load();
    } catch (e: any) { setMsg(e.message || 'Save failed.'); }
    setBusy(false);
  };
  const importPack = async () => {
    setBusy(true);
    const existing = new Set(records.map((r) => `${r.title.toLowerCase()}|${r.data.unit || ''}|${r.data.category || ''}`));
    let added = 0;
    try {
      for (const p of PRICE_BOOK_PRESETS[trade]) {
        if (existing.has(`${p.name.toLowerCase()}|${p.unit}|${p.category}`)) continue;
        await toolsService.create('price_item', p.name,
          { category: p.category, unit: p.unit, price: p.price, vatRate: p.vatRate, trade: p.trade, costPrice: null },
          { amount: p.price });
        added++;
      }
      setMsg(added ? `Imported ${added} ${trade} starter items — edit the prices to your own.` : 'That starter pack is already in your Price Book.');
      await load();
    } catch (e: any) { setMsg(e.message || 'Import failed.'); }
    setBusy(false);
  };

  return <div className="space-y-4">
    <div className={card}>
      <h2 className="font-black">My Prices &amp; Services</h2>
      <p className="text-sm c-muted">Set your prices once — plasterboard per m², cable per metre, a twin socket each.
        Then in any quote, invoice or PO tap <b>Add from Price Book</b>, pick the item and enter the quantity. Prices are ex VAT.</p>
      <div className="flex flex-wrap gap-2 items-end">
        <div className="flex-1 min-w-[160px]"><span className={lbl}>Starter pack by trade (example prices — edit after import)</span>
          <select className={inp} value={trade} onChange={(e) => setTrade(e.target.value)}>
            {PRICE_BOOK_TRADES.map((t) => <option key={t}>{t}</option>)}
          </select></div>
        <button className={btn2} disabled={busy} onClick={() => void importPack()}>Import {trade} pack</button>
      </div>
    </div>

    <div className={card}>
      <h3 className="font-black">{editId ? 'Edit item' : 'Add item'}</h3>
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2"><span className={lbl}>Name (as it appears on the quote)</span>
          <input className={inp} value={form.name} placeholder="e.g. Plasterboard supplied & fitted" onChange={(e) => set('name', e.target.value)} /></div>
        <div><span className={lbl}>Category</span>
          <select className={inp} value={form.category} onChange={(e) => set('category', e.target.value)}>
            {PRICE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></div>
        <div><span className={lbl}>Unit</span>
          <select className={inp} value={form.unit} onChange={(e) => set('unit', e.target.value)}>
            {PRICE_UNITS.map((u) => <option key={u} value={u}>{u === 'm2' ? 'm²' : u}</option>)}</select></div>
        <div><span className={lbl}>Your price € ex VAT (per unit)</span>
          <input className={inp} type="number" inputMode="decimal" step="any" value={form.price} onChange={(e) => set('price', e.target.value)} /></div>
        <div><span className={lbl}>Cost price € (optional, shows margin)</span>
          <input className={inp} type="number" inputMode="decimal" step="any" value={form.costPrice} onChange={(e) => set('costPrice', e.target.value)} /></div>
        <div><span className={lbl}>VAT %</span>
          <select className={inp} value={form.vatRate} onChange={(e) => set('vatRate', e.target.value)}>
            {IE_VAT_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}</select></div>
        <div><span className={lbl}>Notes (private)</span>
          <input className={inp} value={form.notes} onChange={(e) => set('notes', e.target.value)} /></div>
      </div>
      {form.costPrice && form.price && <p className="text-sm c-muted">
        Margin {marginPct({ price: parseFloat(form.price), costPrice: parseFloat(form.costPrice) })}% on selling price.</p>}
      <div className="flex gap-2">
        <button className={btn} disabled={busy} onClick={() => void save()}>{editId ? 'Save changes' : '+ Add to Price Book'}</button>
        {editId && <button className={btn2} onClick={() => { setEditId(null); setForm({ name: '', category: 'Materials', unit: 'm2', price: '', costPrice: '', vatRate: '13.5', notes: '' }); }}>Cancel</button>}
      </div>
      {msg && <p className="text-sm font-bold text-amber-400">{msg}</p>}
    </div>

    <div className={card}>
      <div className="flex flex-wrap gap-2">
        <input className={`${inp} flex-1 min-w-[160px]`} placeholder="Search your prices…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className={`${inp} w-auto`} value={cat} onChange={(e) => setCat(e.target.value)}>
          <option>All</option>{PRICE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
      </div>
      {items.length === 0 && <p className="text-sm c-muted">No items yet — import a starter pack above or add your first price.</p>}
      {items.map((i) => { const m = marginPct(i); return (
        <div key={i.id} className="flex flex-wrap items-center gap-2 c-surface-2 rounded-xl p-3">
          <div className="flex-1 min-w-[180px]">
            <b className="text-sm">{i.name}</b>
            <p className="text-xs c-muted">{i.category} · {eur(i.price)} / {i.unit === 'm2' ? 'm²' : i.unit} ex VAT · VAT {i.vatRate}%
              {i.costPrice ? ` · cost ${eur(i.costPrice)} · margin ${m}%` : ''}</p>
          </div>
          <button className={btn2} onClick={() => { setEditId(i.id);
            setForm({ name: i.name, category: i.category, unit: i.unit, price: String(i.price),
              costPrice: i.costPrice ? String(i.costPrice) : '', vatRate: String(i.vatRate), notes: i.notes || '' }); }}>Edit</button>
          <button className={btn2} onClick={async () => { if (confirm(`Delete "${i.name}" from Price Book?`)) { await toolsService.remove(i.id); await load(); } }}>Delete</button>
        </div>); })}
    </div>
  </div>;
};
