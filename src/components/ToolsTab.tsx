import React, { useEffect, useMemo, useState } from 'react';
import { toolsService, ToolRecord, ToolKind } from '../services/toolsService';
import { BusinessDocuments } from './BusinessDocuments';
import { BillingHistory } from './BillingHistory';
import { useTheme } from '../context/ThemeContext';
import { Calculator, BookOpen, Wrench, ClipboardList, PlusCircle, Users, Clock, Car, Receipt, BadgeCheck, Package, BellRing, Star, HardHat, FileText, CreditCard, Search, ChevronRight, ChevronLeft, LayoutDashboard, FolderArchive } from 'lucide-react';
import { priceJob, estimateMaterial, toCsv, FREE_RECORD_LIMIT } from '../utils/tradesTools';
import { PriceBook } from './PriceBook';
import { JobTracker } from './JobTracker';
import { AccountantPacks } from './AccountantPacks';
import { normalizeSnagItems, snagProgress, variationInvoiceLine, type SnagItem } from '../utils/variations';
import { EXPENSE_CATEGORIES, filterExpenses, expenseSummary, expenseCsvRows, accountantHtml } from '../utils/expenses';
import { takePhoto, isNativeApp } from '../services/native';

const input = 'c-input w-full px-3 py-2.5 text-sm min-h-[44px]';
const label = 'c-label';
const btn = 'c-btn-primary px-4 py-2.5 min-h-[44px] text-sm';
const btn2 = 'c-btn-secondary px-3 py-2 min-h-[44px] text-sm';
const card = 'c-card p-4 sm:p-5 space-y-3';
const eur = (n: number) => `€${(Number(n) || 0).toFixed(2)}`;
const num = (v: any) => parseFloat(v) || 0;

function Field({ l, children }: any) { return <div><span className={label}>{l}</span>{children}</div>; }
function N({ l, v, set, step = 'any' }: any) {
  return <Field l={l}><input className={input} type="number" inputMode="decimal" step={step} value={v} onChange={(e) => set(e.target.value)} /></Field>;
}
function T({ l, v, set, ph = '' }: any) {
  return <Field l={l}><input className={input} value={v} placeholder={ph} onChange={(e) => set(e.target.value)} /></Field>;
}

const SECTIONS = [
  ['job_tracker', 'Job Tracker & Calendar'],
  ['documents', 'Quotes, Invoices & POs'], ['billing', 'Billing history'],
  ['calc', 'Money & Pricing'], ['pricebook', 'My Prices & Services'], ['accountant', 'Accountant packs'],
  ['timesheet', 'Timesheets'], ['mileage', 'Mileage'], ['expense', 'Expenses'],
  ['tool', 'Tool register'], ['snag', 'Snag lists'], ['variation', 'Job Variations / Extras'], ['cert', 'Certs & tickets'],
  ['rams', 'RAMS'], ['stock', 'Van stock'],
  ['customer', 'Customers'], ['reminder', 'Reminders'], ['review_request', 'Reviews'],
] as const;

const SECTION_ICONS: Record<string, any> = {
  job_tracker: LayoutDashboard, documents: FileText, billing: CreditCard, calc: Calculator, pricebook: BookOpen, accountant: FolderArchive, timesheet: Clock, mileage: Car, expense: Receipt,
  tool: Wrench, snag: ClipboardList, variation: PlusCircle, cert: BadgeCheck, rams: HardHat,
  stock: Package, customer: Users, reminder: BellRing, review_request: Star,
};

const GROUPS: [string, string[]][] = [
  ['Jobs', ['job_tracker']],
  ['Documents', ['documents', 'billing']],
  ['Money', ['calc', 'pricebook', 'accountant', 'timesheet', 'mileage', 'expense']],
  ['Site', ['tool', 'snag', 'variation', 'cert', 'rams', 'stock']],
  ['Business', ['customer', 'reminder', 'review_request']],
];
const sectionLabel = (id: string) => SECTIONS.find(([s]) => s === id)?.[1] || id;

const KIND_FIELDS: Record<string, [string, string, string?][]> = {
  tool: [['brand', 'Brand'], ['model', 'Model'], ['serial', 'Serial number'], ['marks', 'Distinguishing marks']],
  snag: [['client', 'Client'], ['job', 'Job / address'], ['terms', 'Sign-off terms (editable — blank uses standard wording)', 'textarea']],
  variation: [['customer', 'Customer'], ['job', 'Job / address'], ['originalQuote', 'Original quote ref'], ['description', 'What changed / extra work', 'textarea'], ['priceImpact', 'Price impact € ex VAT (+ extra, − omission)', 'number'], ['vatRate', 'VAT %', 'number'], ['terms', 'Variation terms (editable — blank uses standard wording)', 'textarea']],
  customer: [['phone', 'Phone'], ['email', 'Email'], ['address', 'Address'], ['notes', 'Notes', 'textarea']],
  timesheet: [['job', 'Job / client'], ['hours', 'Hours', 'number'], ['rate', 'Rate €/hr', 'number']],
  mileage: [['from', 'From'], ['to', 'To'], ['km', 'Kilometres', 'number'], ['ratePerKm', 'Rate €/km', 'number']],
  expense: [['category', 'Category'], ['supplier', 'Supplier'], ['vatRate', 'VAT % on receipt', 'number']],
  cert: [['number', 'Cert / card number'], ['issuer', 'Issuer (SOLAS, Safe Pass…)']],
  stock: [['qty', 'Qty in van', 'number'], ['minQty', 'Reorder below', 'number'], ['supplier', 'Usual supplier']],
  reminder: [['customer', 'Customer'], ['notes', 'Notes', 'textarea']],
  review_request: [['client', 'Client name'], ['job', 'Job done']],
  rams: [['job', 'Job / site'], ['hazards', 'Hazards', 'textarea'], ['controls', 'Control measures', 'textarea'], ['ppe', 'PPE required']],
};
const TITLES: Record<string, string> = {
  tool: 'Tool name', snag: 'Snag list title', customer: 'Customer name', timesheet: 'Timesheet',
  mileage: 'Trip', expense: 'Expense', cert: 'Certification (e.g. Safe Pass)', stock: 'Stock item',
  variation: 'Variation title (e.g. Extra sockets in kitchen)', reminder: 'Reminder (e.g. annual service)', review_request: 'Review request', rams: 'RAMS title',
};

const PURPOSE: Record<string, string> = {
  accountant: 'Bundle invoices, receipts, jobs and timesheets by month, quarter or year and send one pack to your accountant.',
  job_tracker: 'Every job from enquiry to paid and sent to accountant — pipeline, calendar, profit estimate, overdue alerts.',
  calc: 'Price a job properly, then turn it into a quotation in one tap.',
  pricebook: 'Your saved prices per m, m², each, hour or job — pick them straight into quotes.',
  tool: 'Register serials/photos so a stolen alert (or a sale listing) is one tap.',
  snag: 'Multiple snag items per job, each with photo/status — client approves per item or whole list.',
  variation: 'Capture extras/changes from the quote, get customer approval by link before proceeding, then add to invoice.',
  customer: 'Your client list — start quotes, reviews and reminders from a customer.',
  timesheet: 'Log hours, export for payroll/accountant, or bill them on an invoice.',
  mileage: 'Log trips for expenses; export CSV or bill mileage.',
  expense: 'Snap receipts, track spend, pass costs onto an invoice.',
  cert: 'Safe Pass / ticket expiry reminders before they lapse.',
  stock: 'Van stock levels with a reorder list that becomes a purchase order.',
  reminder: 'Repeat-job and service reminders so work comes back to you.',
  review_request: 'After an invoice is paid, send a review link and build your reputation.',
  rams: 'Printable risk assessment / method statement template per job.',
  documents: 'Quotations, invoices and POs with shareable print links.',
  billing: 'Your Crafted subscription invoices and VAT details.',
};

const PHOTO_KINDS = ['tool', 'snag', 'expense', 'variation'];

export const ToolsTab: React.FC<{ currentUser: any; currentLocation: any }> = ({ currentUser, currentLocation }) => {
  const [section, setSection] = useState<string | null>(null);
  const [favourites, setFavourites] = useState<string[]>(() => { try { const v = JSON.parse(localStorage.getItem('crafted-tool-favourites') || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } });
  const [recent, setRecent] = useState<string[]>(() => { try { const v = JSON.parse(localStorage.getItem('crafted-tool-recent') || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } });
  const openSection = (id: string) => {
    setSection(id); setMsg('');
    setRecent((r) => { const next = [id, ...r.filter((x) => x !== id)].slice(0, 4); try { localStorage.setItem('crafted-tool-recent', JSON.stringify(next)); } catch {} return next; });
  };
  const toggleFavourite = (id: string) => setFavourites((f) => {
    const next = f.includes(id) ? f.filter((x) => x !== id) : [...f, id];
    try { localStorage.setItem('crafted-tool-favourites', JSON.stringify(next)); } catch {}
    return next;
  });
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
      setReceivedDocs(await toolsService.receivedDocuments());
      void toolsService.checkReminders();
    } catch (e: any) { setMsg(e.message || 'Could not load tools data.'); }
  };
  useEffect(() => { void load(); }, []);
  // Notification deep link: open the exact section/record.
  useEffect(() => {
    try {
      const dl = JSON.parse(sessionStorage.getItem('crafted-deep-link') || 'null');
      if (!dl || Date.now() - dl.at > 5 * 60 * 1000) return;
      if (String(dl.type).startsWith('document') || dl.linkType === 'document') {
        setSection('documents');
        setMsg('Opened from notification — your document is in the list below.');
        sessionStorage.removeItem('crafted-deep-link');
      } else if (String(dl.type).startsWith('credit') || String(dl.type).startsWith('billing')
        || String(dl.type).startsWith('payment') || String(dl.type) === 'receipt' || dl.linkType === 'billing') {
        setSection('billing');
        sessionStorage.removeItem('crafted-deep-link');
      } else if (dl.linkId && records.length) {
        const rec = records.find((r) => r.id === dl.linkId);
        if (rec) {
          const sectionFor: Record<string, string> = { job: 'job_tracker', price_item: 'pricebook',
            expense_category: 'expense', accountant_pack: 'accountant' };
          setSection(sectionFor[rec.kind] || rec.kind);
          if (rec.kind === 'job') { try { sessionStorage.setItem('crafted-deep-link-job-record', rec.id); } catch {} }
          else setListSearch(rec.title);
          setMsg(`Opened from notification: ${rec.title}`);
          sessionStorage.removeItem('crafted-deep-link');
        }
      }
    } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [records.length]);

  // Calculators state
  const [dayRate, setDayRate] = useState('300'); const [days, setDays] = useState('1');
  const [hours, setHours] = useState('0'); const [hourly, setHourly] = useState('45');
  const [mats, setMats] = useState('0'); const [markup, setMarkup] = useState('20');
  const [other, setOther] = useState('0'); const [margin, setMargin] = useState('10'); const [vat, setVat] = useState('13.5');
  const priced = priceJob({ dayRate: num(dayRate), days: num(days), labourHours: num(hours), hourlyRate: num(hourly), materials: num(mats), materialsMarkupPct: num(markup), otherCosts: num(other), marginPct: num(margin), vatRate: num(vat) });

  const [matPrice, setMatPrice] = useState(''); const [matKind, setMatKind] = useState('plasterboard'); const [matA, setMatA] = useState(''); const [matB, setMatB] = useState('2'); const [waste, setWaste] = useState('10');
  const mat = estimateMaterial(matKind, num(matA), num(matB), num(waste));


  // Record form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [listSearch, setListSearch] = useState('');
  const [expRange, setExpRange] = useState('all'); const [expMonth, setExpMonth] = useState(''); const [customCat, setCustomCat] = useState(''); const [snagItems, setSnagItems] = useState<SnagItem[]>([{ text: '', status: 'open' }]);
  const [matLines, setMatLines] = useState<any[]>([]);
  const [docTab, setDocTab] = useState<'created'|'received'|'all'>('created');
  const [receivedDocs, setReceivedDocs] = useState<any[]>([]);
  const [title, setTitle] = useState(''); const [fields, setFields] = useState<Record<string, string>>({});
  const [due, setDue] = useState(''); const [amount, setAmount] = useState(''); const [photo, setPhoto] = useState('');
  const setF = (k: string, v: string) => setFields((f) => ({ ...f, [k]: v }));

  const kindRecords = useMemo(() => {
    let list = records.filter((r) => r.kind === section)
      .filter((r) => !listSearch || `${r.title} ${JSON.stringify(r.data)}`.toLowerCase().includes(listSearch.toLowerCase()));
    if (section === 'expense') list = filterExpenses(list, expRange, expMonth);
    return list;
  }, [records, section, listSearch, expRange, expMonth]);
  const customCategories = records.filter((r) => r.kind === 'expense_category').map((r) => r.title);
  const expenseCats = [...EXPENSE_CATEGORIES, ...customCategories.filter((c) => !EXPENSE_CATEGORIES.includes(c))];
  const lowStock = records.filter((r) => r.kind === 'stock' && num(r.data.qty) <= num(r.data.minQty));

  const addRecord = async () => {
    if (!title.trim()) { setMsg('Give it a title first.'); return; }
    if (!editingId && !paid && records.length >= FREE_RECORD_LIMIT) {
      setMsg(`Free limit of ${FREE_RECORD_LIMIT} tool records reached — paid plans / Tools Unlimited benefit raise it.`); return;
    }
    setBusy(true);
    try {
      const data: Record<string, any> = { ...fields };
      if (section === 'snag') data.items = snagItems.filter((i) => i.text.trim());
      if (photo) data.photo = photo;
      let amt = amount ? num(amount) : null;
      if (section === 'variation') amt = num(fields.priceImpact);
      if (section === 'timesheet') amt = num(fields.hours) * num(fields.rate);
      if (section === 'mileage') amt = num(fields.km) * (num(fields.ratePerKm) || 0.45);
      const share = section === 'snag' || section === 'review_request' || section === 'variation';
      if (editingId) {
        await toolsService.update(editingId, { title: title.trim(), data, due_date: due || null, amount: amt });
        setEditingId(null);
      } else {
        await toolsService.create(section as ToolKind, title.trim(), data,
          { due_date: due || null, amount: amt, share_enabled: share, status: section === 'variation' ? 'pending' : 'active' });
      }
      setTitle(''); setFields({}); setDue(''); setAmount(''); setPhoto(''); setSnagItems([{ text: '', status: 'open' }]);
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

  const rowCls = `w-full flex items-center gap-3 px-4 py-3.5 min-h-[60px] text-left transition-colors ${isDark ? 'hover:bg-slate-800/70 active:bg-slate-800' : 'hover:bg-slate-50 active:bg-slate-100'}`;
  const groupCard = `rounded-2xl border overflow-hidden divide-y ${isDark ? 'bg-slate-900 border-slate-800 divide-slate-800' : 'bg-white border-slate-200 divide-slate-100 shadow-sm'}`;
  const renderRow = (id: string) => {
    const Icon = SECTION_ICONS[id] || Wrench;
    const fav = favourites.includes(id);
    return (
      <div key={id} className="flex items-stretch">
        <button onClick={() => openSection(id)} className={rowCls} aria-label={sectionLabel(id)}>
          <span className={`shrink-0 w-10 h-10 rounded-xl flex items-center justify-center ${isDark ? 'bg-amber-500/10 text-amber-400' : 'bg-amber-50 text-amber-600'}`}>
            <Icon size={20} strokeWidth={1.8} />
          </span>
          <span className="flex-1 min-w-0">
            <span className={`block text-[15px] font-semibold leading-tight ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>{sectionLabel(id)}</span>
            <span className={`block text-[13px] leading-snug mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{PURPOSE[id]}</span>
          </span>
          <ChevronRight size={18} className={isDark ? 'text-slate-600 shrink-0' : 'text-slate-300 shrink-0'} />
        </button>
        <button onClick={() => toggleFavourite(id)} aria-label={fav ? `Remove ${sectionLabel(id)} from favourites` : `Add ${sectionLabel(id)} to favourites`}
          className={`shrink-0 w-11 flex items-center justify-center ${fav ? 'text-amber-500' : isDark ? 'text-slate-600' : 'text-slate-300'}`}>
          <Star size={18} fill={fav ? 'currentColor' : 'none'} />
        </button>
      </div>
    );
  };
  const query = hubSearch.trim().toLowerCase();
  const matches = (id: string) => !query || sectionLabel(id).toLowerCase().includes(query) || (PURPOSE[id] || '').toLowerCase().includes(query);

  return (
    <div className="w-full max-w-3xl mx-auto px-3 py-4 space-y-5">
      {section === null ? (
        <>
          <div>
            <h1 className={`text-xl font-black ${isDark ? 'text-white' : 'text-slate-900'}`}>Business Tools</h1>
            <p className={`text-sm mt-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Quotes, invoices, calculators, register and more. Records are private to you; calculator results are estimates — always verify on site.</p>
          </div>
          <div className="relative">
            <Search size={18} className={`absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${isDark ? 'text-slate-500' : 'text-slate-400'}`} />
            <input className={`${input} pl-10`} placeholder="Search tools — invoice, snag, Safe Pass, stock…"
              value={hubSearch} onChange={(e) => setHubSearch(e.target.value)} aria-label="Search business tools" />
          </div>
          {!query && favourites.length > 0 && (
            <section>
              <h2 className={`text-xs font-bold uppercase tracking-wider mb-2 px-1 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>Favourites</h2>
              <div className={groupCard}>{favourites.filter((id) => SECTION_ICONS[id]).map(renderRow)}</div>
            </section>
          )}
          {!query && recent.length > 0 && (
            <section>
              <h2 className={`text-xs font-bold uppercase tracking-wider mb-2 px-1 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>Recently used</h2>
              <div className={groupCard}>{recent.filter((id) => SECTION_ICONS[id]).map(renderRow)}</div>
            </section>
          )}
          {GROUPS.map(([group, ids]) => {
            const visible = ids.filter(matches);
            if (!visible.length) return null;
            return (
              <section key={group}>
                <h2 className={`text-xs font-bold uppercase tracking-wider mb-2 px-1 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>{group}</h2>
                <div className={groupCard}>{visible.map(renderRow)}</div>
              </section>
            );
          })}
          {query && !SECTIONS.some(([id]) => matches(id)) && (
            <p className={`text-sm text-center py-8 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>No tools match “{hubSearch}”.</p>
          )}
        </>
      ) : (
        <div className="flex items-center gap-2">
          <button onClick={() => { setSection(null); setMsg(''); }} aria-label="Back to Business Tools"
            className={`shrink-0 w-11 h-11 rounded-xl border flex items-center justify-center ${isDark ? 'bg-slate-900 border-slate-800 text-slate-200' : 'bg-white border-slate-200 text-slate-700 shadow-sm'}`}>
            <ChevronLeft size={20} />
          </button>
          <div className="min-w-0">
            <h1 className={`text-lg font-black leading-tight break-words ${isDark ? 'text-white' : 'text-slate-900'}`}>{sectionLabel(section)}</h1>
            {PURPOSE[section] && <p className={`text-[13px] leading-snug ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{PURPOSE[section]}</p>}
          </div>
        </div>
      )}
      {section === 'documents' && (
        <div className="space-y-3">
          <div className="flex gap-2" role="tablist" aria-label="Documents">
            {(['created', 'received', 'all'] as const).map((t) => (
              <button key={t} role="tab" aria-selected={docTab === t} onClick={() => setDocTab(t)}
                className={`rounded-full px-4 py-2 text-sm font-bold min-h-[44px] capitalize ${docTab === t ? 'bg-amber-500 text-slate-950' : 'c-btn-secondary'}`}>
                {t}{t === 'received' && receivedDocs.length ? ` (${receivedDocs.length})` : ''}
              </button>
            ))}
          </div>
          {(docTab === 'created' || docTab === 'all') &&
            <BusinessDocuments currentUser={currentUser} isDark={isDark} />}
          {(docTab === 'received' || docTab === 'all') && (
            <div className={card}>
              <h3 className="font-black">Received documents</h3>
              <p className="text-sm text-slate-400">Quotes/invoices sent to your email. Read-only — accept a quote or tell the sender you've paid.</p>
              {receivedDocs.length === 0 && <p className="text-sm text-slate-400">None received yet.</p>}
              {receivedDocs.map((d) => (
                <div key={d.id} className="c-surface-2 rounded-xl p-3 space-y-2">
                  <b>{d.doc_type.replace('_', ' ')} {d.doc_number}</b>
                  <p className="text-sm c-muted">From {d.business_name || 'a business'} · {d.status} · due {d.due_date || '—'}</p>
                  <div className="text-sm">{(d.line_items || []).map((l: any, i: number) =>
                    <p key={i}>{l.description} — {l.qty} × {eur(l.unitPrice ?? l.unit_price ?? 0)}</p>)}</div>
                  <div className="flex flex-wrap gap-2">
                    <a className={btn2} href={`/?doc=${d.share_token}`} target="_blank" rel="noreferrer">View / print</a>
                    {d.doc_type === 'quotation' && d.status === 'sent' &&
                      <a className={btn} href={`/?doc=${d.share_token}`} target="_blank" rel="noreferrer">Review &amp; accept (two-step)</a>}
                    {d.doc_type === 'invoice' && ['sent', 'overdue'].includes(d.status) &&
                      <button className={btn} onClick={async () => {
                        try { const ok = await toolsService.recipientDocAction(d.id, 'paid_claim');
                          setMsg(ok ? 'Sender notified you have paid.' : 'Could not notify sender.'); }
                        catch (e: any) { setMsg(e.message || 'Could not notify sender.'); }
                      }}>I've paid</button>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {section === 'billing' && <BillingHistory isDark={isDark} />}
      {section === 'job_tracker' && <JobTracker currentUser={currentUser} />}
      {section === 'accountant' && <AccountantPacks currentUser={currentUser} />}
      {msg && <div className="c-surface-2 rounded-xl px-3 py-2 text-sm break-words">{msg}</div>}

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
            <p className="text-slate-400">Estimate only.</p>
            <button className={btn} onClick={async () => {
              try {
                const n = await toolsService.createDocument('quotation', [
                  { description: `Labour (${days} day(s)${num(hours) ? ` + ${hours}h` : ''})`, qty: 1, unit: 'job', unitPrice: priced.labour, vatRate: num(vat) },
                  ...(priced.materials ? [{ description: 'Materials (incl. markup)', qty: 1, unit: 'job', unitPrice: priced.materials, vatRate: num(vat) }] : []),
                  ...(num(other) ? [{ description: 'Other costs', qty: 1, unit: 'job', unitPrice: num(other), vatRate: num(vat) }] : []),
                  ...(priced.margin ? [{ description: 'Margin', qty: 1, unit: 'job', unitPrice: priced.margin, vatRate: num(vat) }] : []),
                ], { user: currentUser, reference: 'From pricing calculator' });
                setMsg(`Draft quotation ${n} created — open Quotes / Invoices / POs to add the client and send.`);
                openSection('documents');
              } catch (e: any) { setMsg(e.message || 'Could not create quotation.'); }
            }}>Create quotation from this price</button>
          </div>
        </div>
      )}

      {section === 'pricebook' && <PriceBook />}
      {section === 'calc' && (
        <div className={card}>
          <h2 className="font-black">Quantity estimator (for Price Book items)</h2><p className="text-sm text-slate-400">Work out how many m / m² / sheets you need, then use that quantity with your saved Price Book price in a quote.</p>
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
          <N l="Unit price € (optional)" v={matPrice} set={setMatPrice} />
          <button className={btn2} onClick={() => setMatLines((l) => [...l,
            { description: `${matKind} — approx. ${mat.qty} ${mat.unit}`, qty: mat.qty, unit: mat.unit, unitPrice: num(matPrice), vatRate: 23 }])}>
            + Add this material to estimate ({matLines.length} added)</button>
          {matLines.map((l, i) => (
            <div key={i} className="flex items-center justify-between gap-2 text-sm">
              <span>{l.description} @ {eur(l.unitPrice)}</span>
              <button className={btn2} onClick={() => setMatLines(matLines.filter((_, j) => j !== i))}>Remove</button>
            </div>
          ))}
          <button className={btn} onClick={async () => {
            try {
              const lines = matLines.length ? matLines
                : [{ description: `${matKind} — approx. ${mat.qty} ${mat.unit}`, qty: mat.qty, unit: mat.unit, unitPrice: num(matPrice), vatRate: 23 }];
              const n = await toolsService.createDocument('quotation', lines,
                { user: currentUser, reference: 'From materials estimator' });
              setMsg(`Draft quotation ${n} created with this materials line — add client/labour in Documents.`);
              openSection('documents');
            } catch (e: any) { setMsg(e.message || 'Could not create quotation.'); }
          }}>Add to a quotation</button>
        </div>
      )}

      {KIND_FIELDS[section ?? ''] && (
        <>
          <div className={card}>
            <h2 className="font-black">Add {SECTIONS.find(([id]) => id === section)?.[1]}</h2>
            <T l={TITLES[section ?? '']} v={title} set={setTitle} />
            <div className="grid sm:grid-cols-2 gap-3">
              {KIND_FIELDS[section ?? ''].map(([k, l, type]) => section === 'expense' && k === 'category'
                ? <Field key={k} l="Category"><select className={input} value={fields.category || 'Other'} onChange={(e) => setF('category', e.target.value)}>
                    {expenseCats.map((c) => <option key={c}>{c}</option>)}</select>
                    <span className="flex gap-2 mt-2"><input className={input} placeholder="Add custom category…" value={customCat} onChange={(e) => setCustomCat(e.target.value)} />
                    <button type="button" className={btn2} onClick={async () => { const c = customCat.trim(); if (!c) return;
                      try { await toolsService.create('expense_category', c, {}); setF('category', c); setCustomCat(''); await load(); setMsg(`Category "${c}" saved for you.`); }
                      catch (e: any) { setMsg(e.message || 'Could not save category.'); } }}>+ Add</button></span></Field>
                : type === 'textarea'
                ? <div key={k} className="sm:col-span-2"><Field l={l}>
                    <textarea className={input} rows={3} value={fields[k] || ''} onChange={(e) => setF(k, e.target.value)} /></Field></div>
                : <Field key={k} l={l}><input className={input} type={type || 'text'}
                    inputMode={type === 'number' ? 'decimal' : undefined}
                    value={fields[k] || ''} onChange={(e) => setF(k, e.target.value)} /></Field>)}
              {['timesheet', 'mileage', 'expense'].includes(section ?? '') &&
                <Field l="Date"><input className={input} type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>}
              {section === 'cert' &&
                <Field l="Expiry date (reminder 30 days before)"><input className={input} type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>}
              {section === 'reminder' &&
                <Field l="Due date"><input className={input} type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>}
              {section === 'expense' && <N l="Amount €" v={amount} set={setAmount} />}
            </div>
            {section === 'snag' && <div className="space-y-2">
              <span className={label}>Snag items (each with status + photo)</span>
              {snagItems.map((it, i) => <div key={i} className="flex flex-wrap gap-2 items-center">
                <input className={`${input} flex-1 min-w-[160px]`} placeholder={`Snag item ${i + 1}`} value={it.text}
                  onChange={(e) => setSnagItems(snagItems.map((x, j) => j === i ? { ...x, text: e.target.value } : x))} />
                <select className={`${input} w-auto`} value={it.status} aria-label="Item status"
                  onChange={(e) => setSnagItems(snagItems.map((x, j) => j === i ? { ...x, status: e.target.value as SnagItem['status'] } : x))}>
                  <option value="open">Open</option><option value="done">Done</option><option value="approved">Approved</option></select>
                <label className={`${btn2} cursor-pointer`}>Photo<input className="sr-only" type="file" accept="image/*" capture="environment"
                  onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return;
                    try { const url = await toolsService.uploadPhoto(f);
                      setSnagItems((prev) => prev.map((x, j) => j === i ? { ...x, photo: url } : x)); }
                    catch (err: any) { setMsg(err.message || 'Photo upload failed.'); } }} /></label>
                {it.photo && <img src={it.photo} alt="" className="w-12 h-12 object-cover rounded-lg" />}
                <button type="button" className={btn2} onClick={() => setSnagItems(snagItems.filter((_, j) => j !== i))}>Remove</button>
              </div>)}
              <button type="button" className={btn2} onClick={() => setSnagItems([...snagItems, { text: '', status: 'open' }])}>+ Add snag item</button>
            </div>}
            {PHOTO_KINDS.includes(section ?? '') && (
              <Field l={section === 'expense' ? 'Receipt photo' : 'Photo'}>
                <span className="flex flex-wrap gap-2">
                  <label className={`${btn2} inline-flex items-center cursor-pointer`}>Take photo
                    <input className="sr-only" type="file" accept="image/*" capture="environment" onChange={async (e) => {
                      const f = e.target.files?.[0]; if (!f) return;
                      try { setPhoto(await toolsService.uploadPhoto(f)); setMsg('Photo uploaded.'); }
                      catch (err: any) { setMsg(err.message || 'Photo upload failed.'); } }} /></label>
                  <label className={`${btn2} inline-flex items-center cursor-pointer`}>Upload photo
                    <input className="sr-only" type="file" accept="image/*" onChange={async (e) => {
                      const f = e.target.files?.[0]; if (!f) return;
                      try { setPhoto(await toolsService.uploadPhoto(f)); setMsg('Photo uploaded.'); }
                      catch (err: any) { setMsg(err.message || 'Photo upload failed.'); } }} /></label>
                  {isNativeApp() && <button type="button" className={btn2} onClick={async () => {
                    try { const url = await takePhoto(); if (url) { setPhoto(url); setMsg('Photo uploaded.'); } else setMsg('Camera cancelled or permission denied — use Take photo / Upload photo instead.'); }
                    catch (err: any) { setMsg(err.message || 'Camera failed.'); } }}>Open camera</button>}
                </span>
              </Field>
            )}
            {photo && <img src={photo} alt="" className="w-24 h-24 object-cover rounded-xl" />}
            <button className={btn} disabled={busy} onClick={addRecord}>{busy ? 'Saving…' : editingId ? 'Save changes' : 'Save'}</button>
            {['timesheet', 'mileage', 'expense'].includes(section ?? '') &&
              <button className={btn2} onClick={() => exportCsv(section ?? '')}>⬇ Export CSV for accountant</button>}
            {section === 'stock' && lowStock.length > 0 && (
              <button className={btn2} onClick={async () => {
                const text = 'Reorder list:\n' + lowStock.map((r) =>
                  `- ${r.title} (have ${r.data.qty || 0}, min ${r.data.minQty || 0})${r.data.supplier ? ' — ' + r.data.supplier : ''}`).join('\n');
                try { await navigator.share({ title: 'Reorder list', text }); }
                catch { await navigator.clipboard?.writeText(text); setMsg('Reorder list copied — send it to your supplier.'); }
              }}>Share reorder list ({lowStock.length} low)</button>
            )}
            {section === 'stock' && lowStock.length > 0 && (
              <button className={btn} onClick={async () => {
                try {
                  const n = await toolsService.createDocument('purchase_order',
                    lowStock.map((r) => ({ description: r.title, qty: Math.max(1, num(r.data.minQty) - num(r.data.qty) + 1), unit: 'item', unitPrice: 0, vatRate: 23 })),
                    { user: currentUser, clientName: lowStock[0]?.data.supplier || '', reference: 'Van stock reorder' });
                  setMsg(`Draft purchase order ${n} created — open Documents to add prices/supplier and send.`); openSection('documents');
                } catch (e: any) { setMsg(e.message || 'Could not create PO.'); }
              }}>Create purchase order</button>
            )}
            {section === 'review_request' && <p className="text-sm text-slate-400">
              Create after an invoice is paid, share the link — client leaves a star review, you get notified.</p>}
            {section === 'review_request' && (
              <div className={card}>
                <h3 className="font-black">Reviews received{(() => { const vis = reviews.filter((r) => !r.is_hidden); return vis.length > 0 ? ` — ${(vis.reduce((a, r) => a + Number(r.rating || 0), 0) / vis.length).toFixed(1)} average from ${vis.length} review${vis.length === 1 ? '' : 's'}` : ''; })()}</h3>
                {reviews.length === 0 && <p className="text-sm c-muted">No reviews yet. Share a review link after a paid job and reviews will appear here and on your profile.</p>}
                {reviews.map((r) => (
                  <div key={r.id} className="text-sm space-y-0.5">
                    <p><span className="text-amber-500 font-black">{'★'.repeat(Math.max(0, Math.min(5, Number(r.rating) || 0)))}{'☆'.repeat(5 - Math.max(0, Math.min(5, Number(r.rating) || 0)))}</span>{' '}
                      <b>{r.reviewer_name || 'Customer'}</b>{r.is_hidden ? <span className="text-red-400 font-bold"> · hidden by admin</span> : null}{r.created_at ? <span className="c-muted"> · {new Date(r.created_at).toLocaleDateString('en-IE', { day: 'numeric', month: 'short', year: 'numeric' })}</span> : null}</p>
                    {r.body && <p className="c-muted">{r.body}</p>}
                  </div>
                ))}
                <p className="text-xs c-muted">Also shown on your public profile.</p>
              </div>
            )}
          </div>

          {section === 'expense' && (() => { const s = expenseSummary(kindRecords); return (
            <div className={card}>
              <h3 className="font-black">Receipts by timeframe</h3>
              <div className="flex flex-wrap gap-2">
                <select className={`${input} w-auto`} value={expRange} onChange={(e) => setExpRange(e.target.value)} aria-label="Timeframe">
                  <option value="all">All time</option><option value="month">Month…</option>
                  <option value="lastMonth">Last month</option><option value="quarter">Last 3 months</option>
                  <option value="year">This year</option></select>
                {expRange === 'month' && <input className={`${input} w-auto`} type="month" value={expMonth} onChange={(e) => setExpMonth(e.target.value)} aria-label="Month" />}
              </div>
              <p className="text-sm">{s.count} receipts · Gross <b>{eur(s.gross)}</b> · VAT {eur(s.vat)} · Net {eur(s.net)}</p>
              <div className="text-sm space-y-0.5">{Object.entries(s.byCategory).sort((a, b) => b[1].gross - a[1].gross)
                .map(([c, v]) => <p key={c}>{c}: {v.count} · {eur(v.gross)} (VAT {eur(v.vat)})</p>)}</div>
              <div className="flex flex-wrap gap-2">
                <button className={btn} onClick={() => {
                  const label = expRange === 'month' && expMonth ? expMonth : expRange;
                  const w = window.open('', '_blank'); if (!w) { setMsg('Allow pop-ups to print the accountant file.'); return; }
                  w.document.write(accountantHtml(kindRecords, label, currentUser?.companyName || currentUser?.name || ''));
                  w.document.close(); w.focus(); w.print();
                }}>Accountant file (PDF summary + receipt images)</button>
                <button className={btn2} onClick={() => {
                  const blob = new Blob([toCsv(expenseCsvRows(kindRecords))], { type: 'text/csv' });
                  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
                  a.download = 'crafted-expenses.csv'; a.click(); URL.revokeObjectURL(a.href);
                }}>⬇ Export CSV</button>
              </div>
            </div>); })()}
          <input className={input} placeholder={`Search ${section.replace('_',' ')} list…`}
            value={listSearch} onChange={(e) => setListSearch(e.target.value)} aria-label="Search list" />
          <div className="space-y-3">
            {kindRecords.length === 0 && <p className="text-sm text-slate-400">Nothing saved yet.</p>}
            {kindRecords.map((rec) => (
              <div key={rec.id} className={card}>
                <div className="flex items-start justify-between gap-2">
                  <b className="break-words">{rec.title}</b>
                  <span className="text-xs text-slate-400 shrink-0">{rec.status}{rec.due_date ? ` · ${rec.due_date}` : ''}</span>
                </div>
                {rec.data.photo && <img src={rec.data.photo} alt="" className="w-full max-h-48 object-cover rounded-xl" />}
                {rec.kind === 'snag' && (() => { const items = normalizeSnagItems(rec.data.items); const pr = snagProgress(items); return (
                  <div className="text-sm space-y-1"><p className="font-bold">{pr.approved}/{pr.total} approved · {pr.done}/{pr.total} done</p>
                  {items.map((it, i) => <p key={i}>{it.status === 'approved' ? '✓' : it.status === 'done' ? '✓' : '•'} {it.text}
                    {it.photo && <img src={it.photo} alt="" className="w-16 h-16 object-cover rounded-lg mt-1" />}</p>)}</div>); })()}
                <div className="text-sm c-muted space-y-0.5 break-words">
                  {Object.entries(rec.data).filter(([k]) => k !== 'photo' && k !== 'items').map(([k, v]) =>
                    <p key={k}><span className="text-slate-500">{k}:</span> {String(v)}</p>)}
                  {rec.amount != null && <p className="font-bold text-amber-400">{eur(rec.amount)}</p>}
                  {rec.kind === 'stock' && num(rec.data.qty) <= num(rec.data.minQty) &&
                    <p className="text-red-400 font-bold">Low — reorder</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {(rec.kind === 'snag' || rec.kind === 'review_request' || rec.kind === 'variation') &&
                    <button className={btn2} onClick={() => share(rec)}>Share link{rec.view_count ? ` (${rec.view_count} views)` : ''}</button>}
                  {rec.kind === 'tool' && rec.status !== 'stolen' &&
                    <button className="rounded-xl bg-red-600 text-white font-bold px-3 py-2 min-h-[44px] text-sm"
                      onClick={async () => {
                        if (!confirm(`Report ${rec.title} stolen? Local alert broadcasts free to nearby members.`)) return;
                        try { await toolsService.reportToolStolen(rec, currentUser, currentLocation); setMsg('Stolen alert broadcast.'); await load(); }
                        catch (e: any) { setMsg(e.message || 'Alert failed.'); }
                      }}>Report stolen</button>}
                  {rec.kind === 'rams' &&
                    <button className={btn2} onClick={() => {
                      const w = window.open('', '_blank'); if (!w) return;
                      const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
                      w.document.write(`<title>RAMS — ${esc(rec.title)}</title><body style="font-family:sans-serif;padding:24px">
                        <h1>Risk Assessment &amp; Method Statement</h1><h2>${esc(rec.title)}</h2>
                        <p><b>Job/site:</b> ${esc(rec.data.job || '')}</p><p><b>Hazards:</b><br>${esc(rec.data.hazards || '').replace(/\n/g, '<br>')}</p>
                        <p><b>Controls:</b><br>${esc(rec.data.controls || '').replace(/\n/g, '<br>')}</p>
                        <p><b>PPE:</b> ${esc(rec.data.ppe || '')}</p><p>Template only — complete for the specific site before work.</p></body>`);
                      w.document.close(); w.print();
                    }}>Print RAMS</button>}
                  {rec.kind === 'stock' && <>
                    <button className={btn2} onClick={async () => { await toolsService.update(rec.id, { data: { ...rec.data, qty: String(num(rec.data.qty) + 1) } }); await load(); }}>+1</button>
                    <button className={btn2} onClick={async () => { await toolsService.update(rec.id, { data: { ...rec.data, qty: String(Math.max(0, num(rec.data.qty) - 1)) } }); await load(); }}>−1</button>
                  </>}
                  {(rec.kind === 'timesheet' || rec.kind === 'expense' || rec.kind === 'mileage') && rec.status !== 'invoiced' &&
                    <button className={btn2} onClick={async () => {
                      try {
                        const gross = Number(rec.amount) || 0;
                        const vatRate = rec.kind === 'expense' ? (Number(rec.data.vatRate) || 0) : 13.5;
                        const net = rec.kind === 'expense' && vatRate ? Math.round(gross / (1 + vatRate / 100) * 100) / 100 : gross;
                        const n = await toolsService.createDocument('invoice',
                          [{ description: `${rec.title}${rec.data.job ? ' — ' + rec.data.job : ''}`, qty: 1, unit: 'job', unitPrice: net, vatRate }],
                          { user: currentUser, reference: `From ${rec.kind}` });
                        await toolsService.update(rec.id, { status: 'invoiced' }); await load();
                        setMsg(`Draft invoice ${n} created — open Documents to add the client and send.`);
                      } catch (e: any) { setMsg(e.message || 'Could not create invoice.'); }
                    }}>Bill on invoice</button>}
                  {rec.kind === 'variation' && rec.status === 'approved' &&
                    <button className={btn} onClick={async () => {
                      try { const n = await toolsService.createDocument('invoice', [variationInvoiceLine(rec)],
                        { user: currentUser, clientName: rec.data.customer || '', clientEmail: rec.data.customerEmail || '', reference: `Approved variation ${rec.data.originalQuote || ''}` });
                        await toolsService.update(rec.id, { status: 'invoiced' });
                        setMsg(`Draft invoice ${n} created with the approved variation — open Documents to send.`); openSection('documents'); }
                      catch (e: any) { setMsg(e.message || 'Could not create invoice.'); }
                    }}>Add to invoice</button>}
                  {rec.kind === 'variation' && rec.status === 'pending' &&
                    <span className="text-sm text-amber-400 font-bold">⏳ Awaiting customer approval — share the link before proceeding.</span>}
                  {rec.kind === 'customer' && <>
                    <button className={btn2} onClick={async () => {
                      try {
                        const n = await toolsService.createDocument('quotation',
                          [{ description: 'Work as discussed', qty: 1, unit: 'job', unitPrice: 0, vatRate: 13.5 }],
                          { user: currentUser, clientName: rec.title, clientEmail: rec.data.email || '', reference: 'For customer' });
                        setMsg(`Draft quotation ${n} for ${rec.title} — open Documents to price and send.`); openSection('documents');
                      } catch (e: any) { setMsg(e.message || 'Failed.'); }
                    }}>New quotation</button>
                    <button className={btn2} onClick={() => { openSection('review_request'); setTitle(`Review — ${rec.title}`); setFields({ client: rec.title }); }}>⭐ Request review</button>
                    <button className={btn2} onClick={() => { openSection('reminder'); setTitle(`Follow up ${rec.title}`); setFields({ customer: rec.title }); }}>Set reminder</button>
                  </>}
                  {rec.kind === 'tool' &&
                    <button className={btn2} onClick={async () => {
                      const price = num(prompt('Asking price € for the classified draft:') || '');
                      if (!price) return;
                      try { await toolsService.sellTool(rec, price, currentLocation); setMsg('Draft classified created — open Classifieds to publish it.'); }
                      catch (e: any) { setMsg(e.message || 'Could not create listing.'); }
                    }}>Sell in Classifieds</button>}
                  <button className={btn2} onClick={() => {
                    setEditingId(rec.id); setTitle(rec.title);
                    setFields(Object.fromEntries(Object.entries(rec.data).filter(([k]) => k !== 'photo').map(([k, v]) => [k, String(v ?? '')])));
                    setDue(rec.due_date || ''); setAmount(rec.amount != null ? String(rec.amount) : '');
                    setPhoto(rec.data.photo || ''); if (rec.kind === 'snag') setSnagItems(normalizeSnagItems(rec.data.items).length ? normalizeSnagItems(rec.data.items) : [{ text: '', status: 'open' }]); window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}>Edit</button>
                  <button className={btn2} onClick={async () => {
                    if (!confirm('Delete this record?')) return;
                    await toolsService.remove(rec.id); await load();
                  }}>Delete</button>
                </div>
              </div>
            ))}
          </div>

        </>
      )}
    </div>
  );
};
