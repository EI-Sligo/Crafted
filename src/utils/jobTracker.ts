export const JOB_STAGES = [
  ['enquiry', 'Enquiry'],
  ['quoted', 'Quoted'],
  ['accepted', 'Accepted'],
  ['scheduled', 'Scheduled'],
  ['in_progress', 'In progress'],
  ['snags_variations', 'Snags / Variations'],
  ['finished', 'Finished'],
  ['invoiced', 'Invoiced'],
  ['paid', 'Paid'],
  ['review_requested', 'Review requested'],
  ['ready_for_accountant', 'Ready for accountant'],
  ['sent_to_accountant', 'Sent to accountant (in pack)'],
] as const;

export type JobStage = (typeof JOB_STAGES)[number][0];
export const stageLabel = (s: string) => JOB_STAGES.find(([id]) => id === s)?.[1] || s;
export const stageIndex = (s: string) => Math.max(0, JOB_STAGES.findIndex(([id]) => id === s));
export const nextStage = (s: string): JobStage =>
  JOB_STAGES[Math.min(JOB_STAGES.length - 1, stageIndex(s) + 1)][0];
export const prevStage = (s: string): JobStage =>
  JOB_STAGES[Math.max(0, stageIndex(s) - 1)][0];

/** Stages where a passed end/due date means the job needs attention. */
const OPEN_STAGES = new Set(['enquiry', 'quoted', 'accepted', 'scheduled', 'in_progress', 'snags_variations', 'invoiced']);

export interface JobLike {
  id: string;
  title: string;
  status: string;
  amount: number | null;
  due_date: string | null;
  data: Record<string, any>;
}

export const jobStart = (j: JobLike): Date | null => {
  const v = j.data?.startAt || (j.due_date ? `${j.due_date}T09:00` : null);
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};
export const jobEnd = (j: JobLike): Date | null => {
  const v = j.data?.endAt;
  const d = v ? new Date(v) : null;
  if (d && !Number.isNaN(d.getTime())) return d;
  const s = jobStart(j);
  return s ? new Date(s.getTime() + 60 * 60 * 1000) : null;
};

export const isJobOverdue = (j: JobLike, now = new Date()): boolean => {
  if (!OPEN_STAGES.has(j.status)) return false;
  const end = jobEnd(j);
  if (j.status === 'invoiced') {
    // Invoice overdue once its due date (stored on the job) has passed.
    return Boolean(j.due_date && new Date(`${j.due_date}T23:59`) < now);
  }
  return Boolean(end && end < now && ['scheduled', 'in_progress', 'snags_variations'].includes(j.status))
    || Boolean(j.due_date && new Date(`${j.due_date}T23:59`) < now && ['enquiry', 'quoted', 'accepted'].includes(j.status));
};

/** Overlapping scheduled jobs (excluding itself). */
export const jobClashes = (job: JobLike, all: JobLike[]): JobLike[] => {
  const s = jobStart(job); const e = jobEnd(job);
  if (!s || !e) return [];
  const DONE = new Set(['finished', 'invoiced', 'paid', 'review_requested', 'ready_for_accountant', 'sent_to_accountant']);
  if (DONE.has(job.status)) return [];
  return all.filter((o) => {
    if (o.id === job.id || DONE.has(o.status)) return false;
    const os = jobStart(o); const oe = jobEnd(o);
    return Boolean(os && oe && s < oe && os < e);
  });
};

export interface ProfitEstimate { value: number; costs: number; profit: number; marginPct: number | null }

/**
 * Profit estimate: job value (ex VAT) minus linked receipts/expenses,
 * linked timesheet labour and any manual other-costs figure.
 */
export const profitEstimate = (
  job: JobLike,
  linkedAmounts: { expenses?: number; timesheets?: number } = {},
): ProfitEstimate => {
  const value = Number(job.amount) || 0;
  const costs = (Number(linkedAmounts.expenses) || 0)
    + (Number(linkedAmounts.timesheets) || 0)
    + (Number(job.data?.otherCosts) || 0);
  const profit = value - costs;
  return { value, costs, profit, marginPct: value > 0 ? (profit / value) * 100 : null };
};

const icsDate = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const escIcs = (s: string) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

export const jobIcs = (jobs: JobLike[]): string => {
  const events = jobs.filter((j) => jobStart(j)).map((j) => {
    const s = jobStart(j)!; const e = jobEnd(j)!;
    const desc = [j.data?.customerName, j.data?.notes, `Stage: ${stageLabel(j.status)}`].filter(Boolean).join('\n');
    return [
      'BEGIN:VEVENT',
      `UID:crafted-job-${j.id}@crafted-3k9.pages.dev`,
      `DTSTAMP:${icsDate(new Date())}`,
      `DTSTART:${icsDate(s)}`,
      `DTEND:${icsDate(e)}`,
      `SUMMARY:${escIcs(j.title)}`,
      j.data?.address ? `LOCATION:${escIcs(j.data.address)}` : '',
      desc ? `DESCRIPTION:${escIcs(desc)}` : '',
      'END:VEVENT',
    ].filter(Boolean).join('\r\n');
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Crafted//Job Tracker//EN', ...events, 'END:VCALENDAR'].join('\r\n');
};

export const googleCalendarUrl = (j: JobLike): string => {
  const s = jobStart(j); const e = jobEnd(j);
  if (!s || !e) return '';
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: j.title,
    dates: `${icsDate(s)}/${icsDate(e)}`,
    details: [j.data?.customerName, j.data?.notes, `Crafted stage: ${stageLabel(j.status)}`].filter(Boolean).join('\n'),
    location: j.data?.address || '',
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
};

/** Monday-first month grid (42 cells) for the calendar view. */
export const monthGrid = (cursor: Date): Date[] => {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7; // Mon=0
  const start = new Date(first); start.setDate(first.getDate() - offset);
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start); d.setDate(start.getDate() + i); return d;
  });
};
export const weekDays = (cursor: Date): Date[] => {
  const offset = (cursor.getDay() + 6) % 7;
  const monday = new Date(cursor); monday.setDate(cursor.getDate() - offset);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday); d.setDate(monday.getDate() + i); return d;
  });
};
export const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
export const toLocalInput = (d: Date | null): string => {
  if (!d) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
