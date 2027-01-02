import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, Download, ExternalLink,
  LayoutDashboard, List, Plus, Search, X,
} from 'lucide-react';
import { toolsService, type ToolRecord } from '../services/toolsService';
import { supabase } from '../services/supabaseClient';
import { useTheme } from '../context/ThemeContext';
import {
  JOB_STAGES, googleCalendarUrl, isJobOverdue, jobClashes, jobEnd, jobIcs, jobStart,
  monthGrid, nextStage, prevStage, profitEstimate, sameDay, stageLabel, toLocalInput, weekDays,
} from '../utils/jobTracker';

const input = 'c-input w-full px-3 py-2.5 text-sm min-h-[44px]';
const btn = 'c-btn-primary px-4 py-2.5 min-h-[44px] text-sm';
const btn2 = 'c-btn-secondary px-3 py-2 min-h-[44px] text-sm';
const card = 'c-card p-4 sm:p-5 space-y-3';
const eur = (n: number) => `€${(Number(n) || 0).toFixed(2)}`;
const eur0 = (n: number) => `€${Math.round(Number(n) || 0).toLocaleString('en-IE')}`;
const num = (v: any) => parseFloat(v) || 0;
const fmtDT = (d: Date | null) => d
  ? d.toLocaleString('en-IE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  : 'Not scheduled';

type View = 'pipeline' | 'list' | 'calendar';
type CalMode = 'month' | 'week' | 'day';

const LINK_KINDS: [string, string][] = [
  ['expense', 'Receipts / expenses'], ['timesheet', 'Timesheets'],
  ['snag', 'Snag lists'], ['variation', 'Variations'], ['review_request', 'Review requests'],
];

export const JobTracker: React.FC<{ currentUser: any }> = ({ currentUser }) => {
  const { isDark } = useTheme();
  const [records, setRecords] = useState<ToolRecord[]>([]);
  const [docs, setDocs] = useState<any[]>([]);
  const [view, setView] = useState<View>('pipeline');
  const [calMode, setCalMode] = useState<CalMode>('month');
  const [cursor, setCursor] = useState(new Date());
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState('all');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [msg, setMsg] = useState('');
  const [editing, setEditing] = useState<ToolRecord | null>(null);
  const [form, setForm] = useState<Record<string, any> | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const [recs, docRes] = await Promise.all([
        toolsService.list(),
        supabase.from('business_documents')
          .select('id,doc_type,doc_number,status,client_name,line_items,discount_type,discount_value,due_date,share_token')
          .eq('owner_id', currentUser.id)
          .order('created_at', { ascending: false }).limit(200),
      ]);
      setRecords(recs);
      setDocs(docRes.data || []);
      void toolsService.checkReminders();
    } catch (e: any) { setMsg(e.message || 'Could not load jobs.'); }
  };
  useEffect(() => { void load(); }, []);
  // Notification deep link: search to the exact job record.
  useEffect(() => {
    try {
      const id = sessionStorage.getItem('crafted-deep-link-job-record');
      if (!id || !records.length) return;
      const job = records.find((r) => r.id === id && r.kind === 'job');
      if (job) { setSearch(job.title); setView('list'); setMsg(`Opened from notification: ${job.title}`); }
      sessionStorage.removeItem('crafted-deep-link-job-record');
    } catch { /* ignore */ }
  }, [records.length]);

  const jobs = useMemo(() => records.filter((r) => r.kind === 'job'), [records]);
  const customers = records.filter((r) => r.kind === 'customer');
  const byId = useMemo(() => new Map(records.map((r) => [r.id, r])), [records]);

  const linkedSums = (job: ToolRecord) => {
    const ids: Record<string, string[]> = job.data?.linked || {};
    const sum = (kind: string) => (ids[kind] || [])
      .reduce((a, id) => a + (Number(byId.get(id)?.amount) || 0), 0);
    return { expenses: sum('expense'), timesheets: sum('timesheet') };
  };
  const profitOf = (job: ToolRecord) => profitEstimate(job, linkedSums(job));

  const visible = jobs.filter((j) =>
    (stageFilter === 'all' || j.status === stageFilter)
    && (!overdueOnly || isJobOverdue(j))
    && (!search || `${j.title} ${j.data?.customerName || ''} ${j.data?.address || ''}`
      .toLowerCase().includes(search.toLowerCase())));

  const overdueCount = jobs.filter((j) => isJobOverdue(j)).length;
  const activeValue = jobs
    .filter((j) => !['paid', 'review_requested', 'ready_for_accountant', 'sent_to_accountant'].includes(j.status))
    .reduce((a, j) => a + (Number(j.amount) || 0), 0);

  const setStage = async (job: ToolRecord, stage: string) => {
    try {
      await toolsService.update(job.id, { status: stage });
      setMsg(`${job.title} → ${stageLabel(stage)}`);
      await load();
    } catch (e: any) { setMsg(e.message || 'Could not move job.'); }
  };

  const reschedule = async (job: ToolRecord, day: Date) => {
    const s = jobStart(job); const e = jobEnd(job);
    if (!s || !e) return;
    const duration = e.getTime() - s.getTime();
    const ns = new Date(day); ns.setHours(s.getHours(), s.getMinutes(), 0, 0);
    const ne = new Date(ns.getTime() + duration);
    const moved = { ...job, data: { ...job.data, startAt: ns.toISOString(), endAt: ne.toISOString() } };
    const clashes = jobClashes(moved as ToolRecord, jobs);
    try {
      await toolsService.update(job.id, {
        data: moved.data,
        due_date: `${ns.getFullYear()}-${String(ns.getMonth() + 1).padStart(2, '0')}-${String(ns.getDate()).padStart(2, '0')}`,
        status: job.status === 'accepted' ? 'scheduled' : job.status,
      });
      setMsg(clashes.length
        ? `Rescheduled — warning: clashes with ${clashes.map((c) => c.title).join(', ')}.`
        : `${job.title} rescheduled to ${fmtDT(ns)}.`);
      await load();
    } catch (err: any) { setMsg(err.message || 'Reschedule failed.'); }
  };

  const openForm = (job?: ToolRecord) => {
    setEditing(job || null);
    setForm(job ? {
      title: job.title, status: job.status, amount: job.amount ?? '',
      customerId: job.data?.customerId || '', customerName: job.data?.customerName || '',
      address: job.data?.address || '', phone: job.data?.phone || '', email: job.data?.email || '',
      startAt: toLocalInput(jobStart(job)), endAt: toLocalInput(jobEnd(job)),
      reminderAt: job.data?.reminderAt ? toLocalInput(new Date(job.data.reminderAt)) : '',
      dueDate: job.due_date || '', otherCosts: job.data?.otherCosts || '',
      notes: job.data?.notes || '', quoteId: job.data?.quoteId || '', invoiceId: job.data?.invoiceId || '',
      linked: job.data?.linked || {}, photos: job.data?.photos || [],
    } : {
      title: '', status: 'enquiry', amount: '', customerId: '', customerName: '', address: '',
      phone: '', email: '', startAt: '', endAt: '', reminderAt: '', dueDate: '',
      otherCosts: '', notes: '', quoteId: '', invoiceId: '', linked: {}, photos: [],
    });
  };

  const formClashes = useMemo(() => {
    if (!form?.startAt) return [];
    const probe = {
      id: editing?.id || 'new', title: form.title, status: form.status,
      amount: num(form.amount), due_date: form.dueDate || null,
      data: { startAt: new Date(form.startAt).toISOString(), endAt: form.endAt ? new Date(form.endAt).toISOString() : undefined },
    } as ToolRecord;
    return jobClashes(probe, jobs);
  }, [form, jobs, editing]);

  const save = async () => {
    if (!form?.title.trim()) { setMsg('Give the job a title first.'); return; }
    if (form.startAt && form.endAt && new Date(form.endAt) <= new Date(form.startAt)) {
      setMsg('End must be after start.'); return;
    }
    setBusy(true);
    try {
      const customer = customers.find((c) => c.id === form.customerId);
      const data = {
        ...(editing?.data || {}),
        customerId: form.customerId || '',
        customerName: form.customerName || customer?.title || '',
        address: form.address || customer?.data?.address || '',
        phone: form.phone || customer?.data?.phone || '',
        email: form.email || customer?.data?.email || '',
        startAt: form.startAt ? new Date(form.startAt).toISOString() : '',
        endAt: form.endAt ? new Date(form.endAt).toISOString() : '',
        reminderAt: form.reminderAt ? new Date(form.reminderAt).toISOString() : '',
        otherCosts: num(form.otherCosts), notes: form.notes,
        quoteId: form.quoteId || '', invoiceId: form.invoiceId || '',
        linked: form.linked || {}, photos: form.photos || [],
      };
      const patch = {
        title: form.title.trim(), data, status: form.status,
        amount: form.amount === '' ? null : num(form.amount),
        due_date: form.dueDate || (form.startAt ? form.startAt.slice(0, 10) : null),
      };
      if (editing) await toolsService.update(editing.id, patch);
      else await toolsService.create('job', patch.title, data, patch);
      setForm(null); setEditing(null);
      setMsg(formClashes.length
        ? `Saved — warning: clashes with ${formClashes.map((c) => c.title).join(', ')}.`
        : 'Job saved.');
      await load();
    } catch (e: any) { setMsg(e.message || 'Save failed.'); }
    setBusy(false);
  };

  const createDocForJob = async (job: ToolRecord, type: 'quotation' | 'invoice') => {
    try {
      const n = await toolsService.createDocument(type, [{
        description: job.title, qty: 1, unit: 'job',
        unitPrice: Number(job.amount) || 0, vatRate: 13.5,
      }], { user: currentUser, clientName: job.data?.customerName || '', clientEmail: job.data?.email || '', reference: `Job: ${job.title}` });
      const { data } = await supabase.from('business_documents').select('id').eq('doc_number', n).eq('owner_id', currentUser.id).maybeSingle();
      await toolsService.update(job.id, {
        data: { ...job.data, [type === 'quotation' ? 'quoteId' : 'invoiceId']: data?.id || '' },
        status: type === 'quotation' && job.status === 'enquiry' ? 'quoted'
          : type === 'invoice' && ['finished', 'snags_variations'].includes(job.status) ? 'invoiced' : job.status,
      });
      setMsg(`Draft ${type} ${n} created and linked — open Quotes / Invoices / POs to send it.`);
      await load();
    } catch (e: any) { setMsg(e.message || 'Could not create document.'); }
  };

  const requestReview = async (job: ToolRecord) => {
    try {
      const rec = await toolsService.create('review_request', `Review — ${job.title}`,
        { client: job.data?.customerName || '', job: job.title }, { share_enabled: true });
      await toolsService.update(job.id, {
        data: { ...job.data, linked: { ...(job.data?.linked || {}), review_request: [...(job.data?.linked?.review_request || []), rec.id] } },
        status: 'review_requested',
      });
      const url = toolsService.shareUrl(rec);
      try { await navigator.share({ title: rec.title, url }); }
      catch { await navigator.clipboard?.writeText(url); setMsg(`Review link copied: ${url}`); }
      await load();
    } catch (e: any) { setMsg(e.message || 'Could not create review request.'); }
  };

  const downloadIcs = (list: ToolRecord[], name: string) => {
    const blob = new Blob([jobIcs(list)], { type: 'text/calendar' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    URL.revokeObjectURL(a.href);
  };

  const docLabel = (id?: string) => {
    const d = docs.find((x) => x.id === id);
    return d ? `${d.doc_number} (${d.status})` : '';
  };

  const jobCard = (job: ToolRecord, draggable = false) => {
    const p = profitOf(job);
    const overdue = isJobOverdue(job);
    const clashes = jobClashes(job, jobs);
    return (
      <div key={job.id} draggable={draggable}
        onDragStart={(e) => e.dataTransfer.setData('text/plain', job.id)}
        className={`${card} !p-3.5 space-y-2 ${overdue ? 'outline outline-2 outline-red-500/60' : ''}`}>
        <div className="flex items-start justify-between gap-2">
          <b className="break-words text-sm">{job.title}</b>
          <span className="text-[11px] font-bold shrink-0 text-amber-600 dark:text-amber-400">{stageLabel(job.status)}</span>
        </div>
        <div className="text-xs c-muted space-y-0.5">
          {job.data?.customerName && <p>{job.data.customerName}{job.data?.address ? ` · ${job.data.address}` : ''}</p>}
          <p>{fmtDT(jobStart(job))}{jobEnd(job) ? ` → ${fmtDT(jobEnd(job))}` : ''}</p>
          {job.amount != null && <p>Value <b>{eur(p.value)}</b> ex VAT · costs {eur(p.costs)} · profit est. <b className={p.profit < 0 ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400'}>{eur(p.profit)}</b>{p.marginPct != null ? ` (${p.marginPct.toFixed(0)}%)` : ''}</p>}
          {(job.data?.quoteId || job.data?.invoiceId) && <p>{[docLabel(job.data?.quoteId) && `Quote ${docLabel(job.data?.quoteId)}`, docLabel(job.data?.invoiceId) && `Invoice ${docLabel(job.data?.invoiceId)}`].filter(Boolean).join(' · ')}</p>}
          {overdue && <p className="text-red-500 font-bold flex items-center gap-1"><AlertTriangle size={13} /> Overdue — needs attention</p>}
          {clashes.length > 0 && <p className="text-amber-600 dark:text-amber-400 font-bold flex items-center gap-1"><AlertTriangle size={13} /> Clashes with {clashes.map((c) => c.title).join(', ')}</p>}
        </div>
        {(job.data?.photos || []).length > 0 && (
          <div className="flex gap-1.5 flex-wrap">{job.data.photos.map((src: string, i: number) =>
            <img key={i} src={src} alt="" className="w-12 h-12 object-cover rounded-lg" />)}</div>
        )}
        <div className="flex flex-wrap gap-1.5">
          <button className={btn2} onClick={() => openForm(job)}>Open / edit</button>
          <button className={btn2} aria-label="Move back a stage" onClick={() => void setStage(job, prevStage(job.status))}>← Stage</button>
          <button className={btn2} onClick={() => void setStage(job, nextStage(job.status))}>Next: {stageLabel(nextStage(job.status))} →</button>
          {!job.data?.quoteId && <button className={btn2} onClick={() => void createDocForJob(job, 'quotation')}>Create quote</button>}
          {!job.data?.invoiceId && ['finished', 'snags_variations', 'in_progress'].includes(job.status) &&
            <button className={btn2} onClick={() => void createDocForJob(job, 'invoice')}>Create invoice</button>}
          {job.status === 'paid' && <button className={btn2} onClick={() => void requestReview(job)}>Request review</button>}
          {jobStart(job) && <>
            <a className={`${btn2} inline-flex items-center gap-1`} href={googleCalendarUrl(job)} target="_blank" rel="noreferrer">
              <ExternalLink size={14} /> Google Calendar</a>
            <button className={btn2} onClick={() => downloadIcs([job], 'crafted-job.ics')}>ICS</button>
          </>}
        </div>
      </div>
    );
  };

  const shiftCursor = (dir: number) => {
    const d = new Date(cursor);
    if (calMode === 'month') d.setMonth(d.getMonth() + dir);
    else if (calMode === 'week') d.setDate(d.getDate() + dir * 7);
    else d.setDate(d.getDate() + dir);
    setCursor(d);
  };
  const jobsOn = (day: Date) => visible
    .filter((j) => { const s = jobStart(j); return s && sameDay(s, day); })
    .sort((a, b) => (jobStart(a)?.getTime() || 0) - (jobStart(b)?.getTime() || 0));
  const dropOnDay = (day: Date) => (e: React.DragEvent) => {
    e.preventDefault();
    const job = jobs.find((j) => j.id === e.dataTransfer.getData('text/plain'));
    if (job) void reschedule(job, day);
  };
  const dayCell = (day: Date) => {
    const dayJobs = jobsOn(day);
    const selected = sameDay(day, cursor);
    return (
      <button key={day.toISOString()} type="button" onClick={() => setCursor(day)}
        onDragOver={(e) => e.preventDefault()} onDrop={dropOnDay(day)}
        aria-label={`${day.toLocaleDateString('en-IE', { weekday: 'long', day: 'numeric', month: 'long' })}${dayJobs.length ? `, ${dayJobs.length} job${dayJobs.length === 1 ? '' : 's'}` : ''}`}
        aria-pressed={selected}
        className={`min-h-[56px] min-w-0 rounded-xl border p-1.5 flex flex-col items-center gap-1 cursor-pointer ${
          selected ? 'c-chip-active' : sameDay(day, new Date()) ? 'border-amber-500' : isDark ? 'border-slate-800 bg-slate-900/60' : 'border-slate-200 bg-white'}`}>
        <span className="text-xs font-bold leading-none">{day.getDate()}</span>
        {dayJobs.length > 0 && (
          <span className="flex items-center gap-0.5" aria-hidden>
            {dayJobs.slice(0, 3).map((jb) => (
              <span key={jb.id} className={`w-1.5 h-1.5 rounded-full ${isJobOverdue(jb) ? 'bg-red-500' : 'bg-amber-500'}`} />
            ))}
            {dayJobs.length > 3 && <span className="text-[10px] font-bold leading-none">+{dayJobs.length - 3}</span>}
          </span>
        )}
      </button>
    );
  };
  const agenda = (day: Date) => (
    <div className="space-y-2" onDragOver={(e) => e.preventDefault()} onDrop={dropOnDay(day)}>
      <h4 className="text-sm font-black">{day.toLocaleDateString('en-IE', { weekday: 'long', day: 'numeric', month: 'long' })}</h4>
      {jobsOn(day).length === 0
        ? <p className="text-sm c-muted">No jobs scheduled this day.</p>
        : jobsOn(day).map((jb) => jobCard(jb, true))}
    </div>
  );

  const setF = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }));
  const toggleLinked = (kind: string, id: string) => setForm((f: any) => {
    const linked = { ...(f.linked || {}) };
    const list: string[] = linked[kind] || [];
    linked[kind] = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
    return { ...f, linked };
  });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2 text-center min-w-0">
        <div className={card + ' !p-3'}><p className="text-base sm:text-lg font-black whitespace-nowrap">{jobs.length}</p><p className="text-[11px] c-muted">Jobs</p></div>
        <div className={card + ' !p-3'}><p className="text-base sm:text-lg font-black whitespace-nowrap">{eur0(activeValue)}</p><p className="text-[11px] c-muted">Open value ex VAT</p></div>
        <div className={card + ' !p-3'}><p className={`text-base sm:text-lg font-black whitespace-nowrap ${overdueCount ? 'text-red-500' : ''}`}>{overdueCount}</p><p className="text-[11px] c-muted">Overdue</p></div>
      </div>

      <div className="flex gap-1 p-1 rounded-full border min-w-0" style={{ borderColor: 'var(--c-border)', background: 'var(--c-surface-2)' }} role="tablist" aria-label="Job view">
        {([['pipeline', 'Pipeline', LayoutDashboard], ['list', 'List', List], ['calendar', 'Calendar', CalendarDays]] as const).map(([v, l, Icon]) => (
          <button key={v} onClick={() => setView(v)} aria-pressed={view === v} role="tab" aria-selected={view === v}
            className={`flex-1 min-w-0 rounded-full px-2 py-2 text-[13px] font-bold min-h-[44px] inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${view === v ? 'c-chip-active' : ''}`}
            style={view === v ? undefined : { color: 'var(--c-muted)' }}>
            <Icon size={15} className="shrink-0" /> {l}</button>
        ))}
      </div>
      <div className="flex gap-2 items-center">
        <button className={`${btn} inline-flex items-center justify-center gap-1.5 flex-1`} onClick={() => openForm()}>
          <Plus size={16} /> New job</button>
        <button className={`${btn2} inline-flex items-center justify-center min-w-[44px]`} aria-label="Export jobs as ICS calendar file" title="Export ICS"
          onClick={() => downloadIcs(jobs, 'crafted-jobs.ics')}>
          <Download size={16} /></button>
      </div>

      <div className="flex flex-wrap gap-2">
        <span className="relative flex-1 min-w-[180px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 c-muted pointer-events-none" />
          <input className={`${input} pl-9`} placeholder="Search jobs, customer, address…"
            value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search jobs" />
        </span>
        <select className={`${input} w-auto`} value={stageFilter} onChange={(e) => setStageFilter(e.target.value)} aria-label="Stage filter">
          <option value="all">All stages</option>
          {JOB_STAGES.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
        </select>
        <label className="inline-flex items-center gap-2 text-sm font-semibold min-h-[44px]">
          <input type="checkbox" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} /> Overdue only
        </label>
      </div>

      {msg && <div className="c-surface-2 rounded-xl px-3 py-2 text-sm break-words">{msg}</div>}
      {jobs.length === 0 && <p className="text-sm c-muted">No jobs yet — tap New job to start tracking from enquiry to paid.</p>}

      {view === 'pipeline' && (
        <div className="flex gap-3 overflow-x-auto pb-3 -mx-3 px-3 snap-x">
          {JOB_STAGES.map(([stage, label]) => {
            const col = visible.filter((j) => j.status === stage);
            return (
              <section key={stage} className="w-[270px] shrink-0 snap-start space-y-2"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const job = jobs.find((j) => j.id === e.dataTransfer.getData('text/plain'));
                  if (job && job.status !== stage) void setStage(job, stage);
                }}>
                <h3 className="text-xs font-black uppercase tracking-wider px-1">
                  {label} <span className="c-muted">({col.length})</span>
                  {col.length > 0 && <span className="block normal-case tracking-normal c-muted font-semibold">
                    {eur(col.reduce((a, j) => a + (Number(j.amount) || 0), 0))} ex VAT</span>}
                </h3>
                {col.map((j) => jobCard(j, true))}
                {col.length === 0 && <p className="text-xs c-muted px-1 py-3">Drag jobs here, or use Next stage.</p>}
              </section>
            );
          })}
        </div>
      )}

      {view === 'list' && (
        <div className="space-y-3">
          {visible.length === 0 && <p className="text-sm c-muted">No jobs match these filters.</p>}
          {[...visible]
            .sort((a, b) => (jobStart(a)?.getTime() || Infinity) - (jobStart(b)?.getTime() || Infinity))
            .map((j) => jobCard(j))}
        </div>
      )}

      {view === 'calendar' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {(['month', 'week', 'day'] as CalMode[]).map((m) => (
              <button key={m} onClick={() => setCalMode(m)} aria-pressed={calMode === m}
                className={`rounded-full px-4 py-2 text-sm font-bold min-h-[44px] capitalize ${calMode === m ? 'c-chip-active' : 'c-btn-secondary'}`}>{m}</button>
            ))}
            <span className="inline-flex items-center gap-1 ml-auto">
              <button className={btn2} aria-label="Previous" onClick={() => shiftCursor(-1)}><ChevronLeft size={16} /></button>
              <button className={btn2} onClick={() => setCursor(new Date())}>Today</button>
              <button className={btn2} aria-label="Next" onClick={() => shiftCursor(1)}><ChevronRight size={16} /></button>
            </span>
          </div>
          <h3 className="font-black">
            {calMode === 'day'
              ? cursor.toLocaleDateString('en-IE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
              : cursor.toLocaleDateString('en-IE', { month: 'long', year: 'numeric' })}
          </h3>
          <p className="text-xs c-muted">Tap a day to see its jobs below. Drag a job onto another day to reschedule.</p>
          {calMode === 'month' && (
            <>
              <div className="grid grid-cols-7 gap-1 min-w-0">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) =>
                  <p key={d} className="text-[11px] font-bold text-center c-muted whitespace-nowrap">{d}</p>)}
                {monthGrid(cursor).map((d) => dayCell(d))}
              </div>
              {agenda(cursor)}
            </>
          )}
          {calMode === 'week' && (
            <div className="space-y-4">
              {weekDays(cursor).map((d) => <div key={d.toISOString()}>{agenda(d)}</div>)}
            </div>
          )}
          {calMode === 'day' && agenda(cursor)}
        </div>
      )}

      {form && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={editing ? 'Edit job' : 'New job'}>
          <div className={`${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'} border rounded-t-3xl sm:rounded-3xl max-w-2xl w-full max-h-[94vh] overflow-y-auto p-4 sm:p-5 space-y-3`}>
            <div className="flex items-center justify-between">
              <h2 className="font-black text-lg">{editing ? 'Edit job' : 'New job'}</h2>
              <button aria-label="Close" className={btn2} onClick={() => { setForm(null); setEditing(null); }}><X size={16} /></button>
            </div>
            <label className="block"><span className="c-label">Job title</span>
              <input className={input} value={form.title} onChange={(e) => setF('title', e.target.value)} placeholder="e.g. Consumer unit upgrade" /></label>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block"><span className="c-label">Stage</span>
                <select className={input} value={form.status} onChange={(e) => setF('status', e.target.value)}>
                  {JOB_STAGES.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
                </select></label>
              <label className="block"><span className="c-label">Value € ex VAT</span>
                <input className={input} type="number" inputMode="decimal" value={form.amount} onChange={(e) => setF('amount', e.target.value)} /></label>
              <label className="block"><span className="c-label">Customer (from your list)</span>
                <select className={input} value={form.customerId} onChange={(e) => {
                  const c = customers.find((x) => x.id === e.target.value);
                  setForm((f: any) => ({
                    ...f, customerId: e.target.value,
                    customerName: c?.title || f.customerName,
                    address: c?.data?.address || f.address,
                    phone: c?.data?.phone || f.phone, email: c?.data?.email || f.email,
                  }));
                }}>
                  <option value="">— manual / none —</option>
                  {customers.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                </select></label>
              <label className="block"><span className="c-label">Customer name</span>
                <input className={input} value={form.customerName} onChange={(e) => setF('customerName', e.target.value)} /></label>
              <label className="block sm:col-span-2"><span className="c-label">Address</span>
                <input className={input} value={form.address} onChange={(e) => setF('address', e.target.value)} /></label>
              <label className="block"><span className="c-label">Phone</span>
                <input className={input} value={form.phone} onChange={(e) => setF('phone', e.target.value)} /></label>
              <label className="block"><span className="c-label">Email</span>
                <input className={input} value={form.email} onChange={(e) => setF('email', e.target.value)} /></label>
              <label className="block"><span className="c-label">Start</span>
                <input className={input} type="datetime-local" value={form.startAt} onChange={(e) => setF('startAt', e.target.value)} /></label>
              <label className="block"><span className="c-label">End</span>
                <input className={input} type="datetime-local" value={form.endAt} onChange={(e) => setF('endAt', e.target.value)} /></label>
              <label className="block"><span className="c-label">Reminder (notification)</span>
                <input className={input} type="datetime-local" value={form.reminderAt} onChange={(e) => setF('reminderAt', e.target.value)} /></label>
              <label className="block"><span className="c-label">Due date (quote/invoice chase)</span>
                <input className={input} type="date" value={form.dueDate} onChange={(e) => setF('dueDate', e.target.value)} /></label>
              <label className="block"><span className="c-label">Other costs € (profit estimate)</span>
                <input className={input} type="number" inputMode="decimal" value={form.otherCosts} onChange={(e) => setF('otherCosts', e.target.value)} /></label>
              <label className="block"><span className="c-label">Linked quotation</span>
                <select className={input} value={form.quoteId} onChange={(e) => setF('quoteId', e.target.value)}>
                  <option value="">— none —</option>
                  {docs.filter((d) => d.doc_type === 'quotation').map((d) =>
                    <option key={d.id} value={d.id}>{d.doc_number} · {d.client_name} ({d.status})</option>)}
                </select></label>
              <label className="block"><span className="c-label">Linked invoice</span>
                <select className={input} value={form.invoiceId} onChange={(e) => setF('invoiceId', e.target.value)}>
                  <option value="">— none —</option>
                  {docs.filter((d) => d.doc_type === 'invoice').map((d) =>
                    <option key={d.id} value={d.id}>{d.doc_number} · {d.client_name} ({d.status})</option>)}
                </select></label>
            </div>
            {formClashes.length > 0 && (
              <p className="text-sm font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                <AlertTriangle size={15} /> Clash warning: overlaps {formClashes.map((c) => `${c.title} (${fmtDT(jobStart(c))})`).join(', ')}.
              </p>
            )}
            <label className="block"><span className="c-label">Notes</span>
              <textarea className={input} rows={3} value={form.notes} onChange={(e) => setF('notes', e.target.value)} /></label>

            <div className="space-y-2">
              <span className="c-label">Job photos</span>
              <div className="flex flex-wrap gap-2 items-center">
                {(form.photos || []).map((src: string, i: number) => (
                  <span key={i} className="relative">
                    <img src={src} alt="" className="w-16 h-16 object-cover rounded-xl" />
                    <button aria-label="Remove photo" className="absolute -top-1 -right-1 bg-red-600 text-white rounded-full w-6 h-6 text-xs"
                      onClick={() => setF('photos', form.photos.filter((_: string, j: number) => j !== i))}>×</button>
                  </span>
                ))}
                <label className={`${btn2} cursor-pointer inline-flex items-center`}>Take photo
                  <input className="sr-only" type="file" accept="image/*" capture="environment" onChange={async (e) => {
                    const f = e.target.files?.[0]; if (!f) return;
                    try { const url = await toolsService.uploadPhoto(f); setF('photos', [...(form.photos || []), url]); }
                    catch (err: any) { setMsg(err.message || 'Photo upload failed.'); }
                  }} /></label>
                <label className={`${btn2} cursor-pointer inline-flex items-center`}>Upload photo
                  <input className="sr-only" type="file" accept="image/*" onChange={async (e) => {
                    const f = e.target.files?.[0]; if (!f) return;
                    try { const url = await toolsService.uploadPhoto(f); setF('photos', [...(form.photos || []), url]); }
                    catch (err: any) { setMsg(err.message || 'Photo upload failed.'); }
                  }} /></label>
              </div>
            </div>

            {LINK_KINDS.map(([kind, label]) => {
              const options = records.filter((r) => r.kind === kind);
              if (!options.length) return null;
              return (
                <fieldset key={kind} className="space-y-1">
                  <legend className="c-label">Link {label}</legend>
                  <div className="max-h-36 overflow-y-auto space-y-1 rounded-xl border border-slate-200 dark:border-slate-800 p-2">
                    {options.map((r) => (
                      <label key={r.id} className="flex items-center gap-2 text-sm min-h-[36px]">
                        <input type="checkbox" checked={(form.linked?.[kind] || []).includes(r.id)}
                          onChange={() => toggleLinked(kind, r.id)} />
                        <span className="break-words">{r.title}{r.amount != null ? ` · ${eur(Number(r.amount))}` : ''} <span className="c-muted">({r.status})</span></span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              );
            })}

            <div className="flex flex-wrap gap-2 pt-1">
              <button className={btn} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save job'}</button>
              {editing && <button className={btn2} onClick={async () => {
                if (!confirm(`Delete job "${editing.title}"? Linked records are kept.`)) return;
                await toolsService.remove(editing.id); setForm(null); setEditing(null); await load();
              }}>Delete job</button>}
              <button className={btn2} onClick={() => { setForm(null); setEditing(null); }}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
