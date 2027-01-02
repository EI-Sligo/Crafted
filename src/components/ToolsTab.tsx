import React, { useEffect, useMemo, useState } from 'react';
import { toolsService, ToolRecord, ToolKind } from '../services/toolsService';
import { BusinessDocuments } from './BusinessDocuments';
import { BillingHistory } from './BillingHistory';
import { useTheme } from '../context/ThemeContext';
import { priceJob, estimateMaterial, convertLength, CONVERSIONS, ohmsLaw, voltageDrop, kwToAmps, ampsToKw, toCsv, FREE_RECORD_LIMIT } from '../utils/tradesTools';

const input = 'w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2.5 text-sm text-slate-100 min-h-[44px]';
const label = 'block text-xs font-bold text-slate-400 mb-1';
const btn = 'rounded-xl bg-amber-500 text-slate-950 font-bold px-4 py-2.5 min-h-[44px] text-sm';
const btn2 = 'rounded-xl bg-slate-800 border border-slate-700 text-slate-100 font-bold px-3 py-2 min-h-[44px] text-sm';
const card = 'rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3';
const eur = (n: number) => `€${(Number(n) || 0).toFixed(2)}`;
const num = (v: string) => parseFloat(v) || 0;

function Field({ l, children }: any) { return <div><span className={label}>{l}</span>{children}</div>; }
function N({ l, v, set, step = 'any' }: any) {
  return <Field l={l}><input className={input} type="number" inputMode="decimal" step={step} value={v} onChange={(e) => set(e.target.value)} /></Field>;
}
function T({ l, v, set, ph = '' }: any) {
  return <Field l={l}><input className={input} value={v} placeholder={ph} onChange={(e) => set(e.target.value)} /></Field>;
}

const SECTIONS = [
  ['calc', '💶 Pricing'], ['materials', '🧱 Materials'], ['convert', '🔢 Converters'],
  ['tool', '🧰 Tool register'], ['snag', '📋 Snag lists'], ['customer', '👥 Customers'],
  ['timesheet', '🕐 Timesheets'], ['mileage', '🚐 Mileage'], ['expense', '🧾 Expenses'],
  ['cert', '🎫 Certs'], ['stock', '📦 Van stock'], ['reminder', '🔁 Reminders'],
  ['review_request', '⭐ Reviews'], ['rams', '🦺 RAMS'],
  ['documents', '🧾 Quotes / Invoices / POs'], ['billing', '💳 Billing history'],
] as const;

const KIND_FIELDS: Record<string, [string, string, string?][]> = {
  tool: [['brand', 'Brand'], ['model', 'Model'], ['serial', 'Serial number'], ['marks', 'Distinguishing marks']],
  snag: [['client', 'Client'], ['job', 'Job / address'], ['items', 'Snag items (one per line)', 'textarea']],
  customer: [['phone', 'Phone'], ['email', 'Email'], ['address', 'Address'], ['notes', 'Notes', 'textarea']],
  timesheet: [['job', 'Job / client'], ['hours', 'Hours', 'number'], ['rate', 'Rate €/hr', 'number']],
  mileage: [['from', 'From'], ['to', 'To'], ['km', 'Kilometres', 'number'], ['ratePerKm', 'Rate €/km', 'number']],
  expense: [['category', 'Category (fuel, materials…)'], ['supplier', 'Supplier']],
  cert: [['number', 'Cert / card number'], ['issuer', 'Issuer (SOLAS, Safe Pass…)']],
  stock: [['qty', 'Qty in van', 'number'], ['minQty', 'Reorder below', 'number'], ['supplier', 'Usual supplier']],
  reminder: [['customer', 'Customer'], ['notes', 'Notes', 'textarea']],
  review_request: [['client', 'Client name'], ['job', 'Job done']],
  rams: [['job', 'Job / site'], ['hazards', 'Hazards', 'textarea'], ['controls', 'Control measures', 'textarea'], ['ppe', 'PPE required']],
};
const TITLES: Record<string, string> = {
  tool: 'Tool name', snag: 'Snag list title', customer: 'Customer name', timesheet: 'Timesheet',
  mileage: 'Trip', expense: 'Expense', cert: 'Certification (e.g. Safe Pass)', stock: 'Stock item',
  reminder: 'Reminder (e.g. annual service)', review_request: 'Review request', rams: 'RAMS title',
};
const PHOTO_KINDS = ['tool', 'snag', 'expense'];

export const ToolsTab: React.FC<{ currentUser: any; currentLocation: any }> = ({ currentUser, currentLocation }) => {
  const [section, setSection] = useState<string>('calc');
  const [hubSearch, setHubSearch] = useState('');
  const { isDark } = useTheme();
  const [records, setRecords] = useState<ToolRecord[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const paid = Boolean(currentUser?.premiumTier && currentUser.premiumTier !== 'none')
    || Boolean(currentUser?.businessTier && currentUser.businessTier !== 'standard')
    || Boolean(currentUser?.providerPlan && currentUser.providerPlan !== 'none');

  const load = async () => {
    try {
      setRecords(await toolsService.list());
      setReviews(await toolsService.reviews());
      void toolsService.checkReminders();
    } catch (e: any) { setMsg(e.message || 'Could not load tools data.'); }
  };
  useEffect(() => { void load(); }, []);

  // Calculators state
  const [dayRate, setDayRate] = useState('300'); const [days, setDays] = useState('1');
  const [hours, setHours] = useState('0'); const [hourly, setHourly] = useState('45');
  const [mats, setMats] = useState('0'); const [markup, setMarkup] = useState('20');
  const [other, setOther] = useState('0'); const [margin, setMargin] = useState('10'); const [vat, setVat] = useState('13.5');
  const priced = priceJob({ dayRate: num(dayRate), days: num(days), labourHours: num(hours), hourlyRate: num(hourly), materials: num(mats), materialsMarkupPct: num(markup), otherCosts: num(other), marginPct: num(margin), vatRate: num(vat) });

  const [matKind, setMatKind] = useState('plasterboard'); const [matA, setMatA] = useState(''); const [matB, setMatB] = useState('2'); const [waste, setWaste] = useState('10');
  const mat = estimateMaterial(matKind, num(matA), num(matB), num(waste));

  const [convV, setConvV] = useState('1'); const [convFrom, setConvFrom] = useState('ft'); const [convTo, setConvTo] = useState('m');
  const [ov, setOv] = useState('230'); const [oi, setOi] = useState(''); const [or, setOr] = useState('');
  const ohm = ohmsLaw(num(ov), num(oi), num(or));
  const [vdMv, setVdMv] = useState('7.3'); const [vdA, setVdA] = useState('16'); const [vdL, setVdL] = useState('20');
  const vd = voltageDrop(num(vdMv), num(vdA), num(vdL));
  const [kw, setKw] = useState('2.3');

  // Record form state
  const [title, setTitle] = useState(''); const [fields, setFields] = useState<Record<string, string>>({});
  const [due, setDue] = useState(''); const [amount, setAmount] = useState(''); const [photo, setPhoto] = useState('');
  const setF = (k: string, v: string) => setFields((f) => ({ ...f, [k]: v }));

  const kindRecords = useMemo(() => records.filter((r) => r.kind === section), [records, section]);
  const lowStock = records.filter((r) => r.kind === 'stock' && num(r.data.qty) <= num(r.data.minQty));

  const addRecord = async () => {
    if (!title.trim()) { setMsg('Give it a title first.'); return; }
    if (!paid && records.length >= FREE_RECORD_LIMIT) {
      setMsg(`Free limit of ${FREE_RECORD_LIMIT} tool records reached — paid plans / Tools Unlimited benefit raise it.`); return;
    }
    setBusy(true);
    try {
      const data: Record<string, any> = { ...fields };
      if (photo) data.photo = photo;
      let amt = amount ? num(amount) : null;
      if (section === 'timesheet') amt = num(fields.hours) * num(fields.rate);
      if (section === 'mileage') amt = num(fields.km) * (num(fields.ratePerKm) || 0.45);
      const share = section === 'snag' || section === 'review_request';
      await toolsService.create(section as ToolKind, title.trim(), data,
        { due_date: due || null, amount: amt, share_enabled: share });
      setTitle(''); setFields({}); setDue(''); setAmount(''); setPhoto('');
      setMsg('Saved.'); await load();
    } catch (e: any) { setMsg(e.message || 'Save failed.'); }
    setBusy(false);
  };

  const share = async (rec: ToolRecord) => {
    const url = toolsService.shareUrl(rec);
    try { await navigator.share({ title: rec.title, url }); }
    catch { await navigator.clipboard?.writeText(url); setMsg(`Link copied: ${url}`); }
  };
  const exportCsv = (kind: string) => {
    const rows = records.filter((r) => r.kind === kind).map((r) => ({
      date: r.due_date || r.created_at.slice(0, 10), title: r.title, amount: r.amount ?? '', ...r.data,
    }));
    const blob = new Blob([toCsv(rows)], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `crafted-${kind}.csv`; a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="w-full max-w-3xl mx-auto px-3 py-4 space-y-4">
      <h1 className="text-xl font-black">🛠 Business Tools</h1>
      <p className="text-sm text-slate-400">Quotes, invoices, calculators, register, timesheets and more. Records are private to you. Calculator results are estimates — always verify on site.</p>
      <input className={input} placeholder="Search tools… (invoice, snag, Safe Pass, stock)"
        value={hubSearch} onChange={(e) => setHubSearch(e.target.value)} aria-label="Search business tools" />
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {SECTIONS.filter(([, labelText]) => labelText.toLowerCase().includes(hubSearch.trim().toLowerCase())).map(([id, labelText]) => (
          <button key={id} onClick={() => { setSection(id); setMsg(''); }}
            className={`rounded-2xl px-3 py-3 text-sm font-bold min-h-[56px] text-left ${section === id ? 'bg-amber-500 text-slate-950' : 'bg-slate-900 border border-slate-800 text-slate-200'}`}>
            {labelText}
          </button>
        ))}
      </div>
      {section === 'documents' && <BusinessDocuments currentUser={currentUser} isDark={isDark} />}
      {section === 'billing' && <BillingHistory isDark={isDark} />}
      {msg && <div className="rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm break-words">{msg}</div>}

      {section === 'calc' && (
        <div className={card}>
          <h2 className="font-black">Day-rate / job pricing calculator</h2>
          <div className="grid grid-cols-2 gap-3">
            <N l="Day rate €" v={dayRate} set={setDayRate} /><N l="Days" v={days} set={setDays} />
            <N l="Extra hours" v={hours} set={setHours} /><N l="Hourly rate €" v={hourly} set={setHourly} />
            <N l="Materials €" v={mats} set={setMats} /><N l="Materials markup %" v={markup} set={setMarkup} />
            <N l="Other costs €" v={other} set={setOther} /><N l="Margin %" v={margin} set={setMargin} />
            <N l="VAT %" v={vat} set={setVat} />
          </div>
          <div className="text-sm space-y-1">
            <p>Labour {eur(priced.labour)} · Materials {eur(priced.materials)} · Margin {eur(priced.margin)}</p>
            <p>Ex VAT <b>{eur(priced.exVat)}</b> · VAT {eur(priced.vat)}</p>
            <p className="text-lg font-black text-amber-400">Total {eur(priced.total)}</p>
            <p className="text-slate-400">Estimate only. Use Quotations in Profile to send it properly.</p>
          </div>
        </div>
      )}

      {section === 'materials' && (
        <div className={card}>
          <h2 className="font-black">Materials estimator</h2>
          <Field l="Material">
            <select className={input} value={matKind} onChange={(e) => setMatKind(e.target.value)}>
              <option value="cable">Cable (route length m)</option>
              <option value="pipe">Pipe (length m)</option>
              <option value="timber">Timber (total m ÷ stock length)</option>
              <option value="plasterboard">Plasterboard (area m²)</option>
              <option value="paint">Paint (area m² × coats)</option>
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <N l={matKind === 'timber' ? 'Total metres needed' : matKind === 'plasterboard' || matKind === 'paint' ? 'Area m²' : 'Length m'} v={matA} set={setMatA} />
            {(matKind === 'timber' || matKind === 'paint') && <N l={matKind === 'timber' ? 'Stock length m' : 'Coats'} v={matB} set={setMatB} />}
            <N l="Waste %" v={waste} set={setWaste} />
          </div>
          <p className="text-lg font-black text-amber-400">Order approx. {mat.qty} {mat.unit}</p>
          <p className="text-sm text-slate-400">{mat.note}</p>
        </div>
      )}

      {section === 'convert' && (
        <div className="space-y-4">
          <div className={card}>
            <h2 className="font-black">Length converter</h2>
            <div className="grid grid-cols-3 gap-2">
              <N l="Value" v={convV} set={setConvV} />
              <Field l="From"><select className={input} value={convFrom} onChange={(e) => setConvFrom(e.target.value)}>
                {Object.entries(CONVERSIONS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
              <Field l="To"><select className={input} value={convTo} onChange={(e) => setConvTo(e.target.value)}>
                {Object.entries(CONVERSIONS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
            </div>
            <p className="font-black text-amber-400">= {convertLength(num(convV), convFrom, convTo)} {convTo}</p>
          </div>
          <div className={card}>
            <h2 className="font-black">Ohm's law (fill any two)</h2>
            <div className="grid grid-cols-3 gap-2">
              <N l="Volts" v={ov} set={setOv} /><N l="Amps" v={oi} set={setOi} /><N l="Ohms" v={or} set={setOr} />
            </div>
            <p className="text-sm">{ohm.volts}V · {ohm.amps}A · {ohm.ohms}Ω · {ohm.watts}W <span className="text-slate-400">(estimate)</span></p>
            <N l="kW (single phase 230V)" v={kw} set={setKw} />
            <p className="text-sm">{kw}kW ≈ {kwToAmps(num(kw))}A · {kwToAmps(num(kw))}A ≈ {ampsToKw(kwToAmps(num(kw)))}kW</p>
          </div>
          <div className={card}>
            <h2 className="font-black">Voltage drop estimate</h2>
            <div className="grid grid-cols-3 gap-2">
              <N l="mV/A/m" v={vdMv} set={setVdMv} /><N l="Amps" v={vdA} set={setVdA} /><N l="Length m" v={vdL} set={setVdL} />
            </div>
            <p className="text-sm">Drop ≈ <b>{vd.dropVolts}V ({vd.dropPct}%)</b> of 230V. Estimate only — check cable tables / regs for design.</p>
          </div>
        </div>
      )}

      {KIND_FIELDS[section] && (
        <>
          <div className={card}>
            <h2 className="font-black">Add {SECTIONS.find(([id]) => id === section)?.[1]}</h2>
            <T l={TITLES[section]} v={title} set={setTitle} />
            <div className="grid sm:grid-cols-2 gap-3">
              {KIND_FIELDS[section].map(([k, l, type]) => type === 'textarea'
                ? <div key={k} className="sm:col-span-2"><Field l={l}>
                    <textarea className={input} rows={3} value={fields[k] || ''} onChange={(e) => setF(k, e.target.value)} /></Field></div>
                : <Field key={k} l={l}><input className={input} type={type || 'text'}
                    inputMode={type === 'number' ? 'decimal' : undefined}
                    value={fields[k] || ''} onChange={(e) => setF(k, e.target.value)} /></Field>)}
              {['timesheet', 'mileage', 'expense'].includes(section) &&
                <Field l="Date"><input className={input} type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>}
              {section === 'cert' &&
                <Field l="Expiry date (reminder 30 days before)"><input className={input} type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>}
              {section === 'reminder' &&
                <Field l="Due date"><input className={input} type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>}
              {section === 'expense' && <N l="Amount €" v={amount} set={setAmount} />}
            </div>
            {PHOTO_KINDS.includes(section) && (
              <Field l={section === 'expense' ? 'Receipt photo' : 'Photo'}>
                <input className={input} type="file" accept="image/*" onChange={async (e) => {
                  const f = e.target.files?.[0]; if (!f) return;
                  try { setPhoto(await toolsService.uploadPhoto(f)); setMsg('Photo uploaded.'); }
                  catch (err: any) { setMsg(err.message || 'Photo upload failed.'); }
                }} />
              </Field>
            )}
            {photo && <img src={photo} alt="" className="w-24 h-24 object-cover rounded-xl" />}
            <button className={btn} disabled={busy} onClick={addRecord}>{busy ? 'Saving…' : 'Save'}</button>
            {['timesheet', 'mileage', 'expense'].includes(section) &&
              <button className={btn2} onClick={() => exportCsv(section)}>⬇ Export CSV for accountant</button>}
            {section === 'stock' && lowStock.length > 0 && (
              <button className={btn2} onClick={async () => {
                const text = 'Reorder list:\n' + lowStock.map((r) =>
                  `- ${r.title} (have ${r.data.qty || 0}, min ${r.data.minQty || 0})${r.data.supplier ? ' — ' + r.data.supplier : ''}`).join('\n');
                try { await navigator.share({ title: 'Reorder list', text }); }
                catch { await navigator.clipboard?.writeText(text); setMsg('Reorder list copied — send it to your supplier.'); }
              }}>📋 Share reorder list ({lowStock.length} low)</button>
            )}
            {section === 'review_request' && <p className="text-sm text-slate-400">
              Create after an invoice is paid, share the link — client leaves a star review, you get notified.</p>}
          </div>

          <div className="space-y-3">
            {kindRecords.length === 0 && <p className="text-sm text-slate-400">Nothing saved yet.</p>}
            {kindRecords.map((rec) => (
              <div key={rec.id} className={card}>
                <div className="flex items-start justify-between gap-2">
                  <b className="break-words">{rec.title}</b>
                  <span className="text-xs text-slate-400 shrink-0">{rec.status}{rec.due_date ? ` · ${rec.due_date}` : ''}</span>
                </div>
                {rec.data.photo && <img src={rec.data.photo} alt="" className="w-full max-h-48 object-cover rounded-xl" />}
                <div className="text-sm text-slate-300 space-y-0.5 break-words">
                  {Object.entries(rec.data).filter(([k]) => k !== 'photo').map(([k, v]) =>
                    <p key={k}><span className="text-slate-500">{k}:</span> {String(v)}</p>)}
                  {rec.amount != null && <p className="font-bold text-amber-400">{eur(rec.amount)}</p>}
                  {rec.kind === 'stock' && num(rec.data.qty) <= num(rec.data.minQty) &&
                    <p className="text-red-400 font-bold">⚠ Low — reorder</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {(rec.kind === 'snag' || rec.kind === 'review_request') &&
                    <button className={btn2} onClick={() => share(rec)}>🔗 Share link{rec.view_count ? ` (${rec.view_count} views)` : ''}</button>}
                  {rec.kind === 'tool' && rec.status !== 'stolen' &&
                    <button className="rounded-xl bg-red-600 text-white font-bold px-3 py-2 min-h-[44px] text-sm"
                      onClick={async () => {
                        if (!confirm(`Report ${rec.title} stolen? Local alert broadcasts free to nearby members.`)) return;
                        try { await toolsService.reportToolStolen(rec, currentUser, currentLocation); setMsg('Stolen alert broadcast.'); await load(); }
                        catch (e: any) { setMsg(e.message || 'Alert failed.'); }
                      }}>🚨 Report stolen</button>}
                  {rec.kind === 'rams' &&
                    <button className={btn2} onClick={() => {
                      const w = window.open('', '_blank'); if (!w) return;
                      w.document.write(`<title>RAMS — ${rec.title}</title><body style="font-family:sans-serif;padding:24px">
                        <h1>Risk Assessment & Method Statement</h1><h2>${rec.title}</h2>
                        <p><b>Job/site:</b> ${rec.data.job || ''}</p><p><b>Hazards:</b><br>${(rec.data.hazards || '').replace(/\n/g, '<br>')}</p>
                        <p><b>Controls:</b><br>${(rec.data.controls || '').replace(/\n/g, '<br>')}</p>
                        <p><b>PPE:</b> ${rec.data.ppe || ''}</p><p>Template only — complete for the specific site before work.</p></body>`);
                      w.document.close(); w.print();
                    }}>🖨 Print RAMS</button>}
                  {rec.kind === 'stock' && <>
                    <button className={btn2} onClick={async () => { await toolsService.update(rec.id, { data: { ...rec.data, qty: String(num(rec.data.qty) + 1) } }); await load(); }}>+1</button>
                    <button className={btn2} onClick={async () => { await toolsService.update(rec.id, { data: { ...rec.data, qty: String(Math.max(0, num(rec.data.qty) - 1)) } }); await load(); }}>−1</button>
                  </>}
                  <button className={btn2} onClick={async () => {
                    if (!confirm('Delete this record?')) return;
                    await toolsService.remove(rec.id); await load();
                  }}>Delete</button>
                </div>
              </div>
            ))}
          </div>
          {section === 'review_request' && reviews.length > 0 && (
            <div className={card}><h3 className="font-black">Reviews received</h3>
              {reviews.map((r) => <p key={r.id} className="text-sm">{'⭐'.repeat(r.rating)} {r.reviewer_name} — {r.body}</p>)}
            </div>
          )}
        </>
      )}
    </div>
  );
};
