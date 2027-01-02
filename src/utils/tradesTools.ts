// Pure calculators for Crafted trades tools. All results are estimates.
export const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export interface PricingInput {
  dayRate: number; days: number; labourHours?: number; hourlyRate?: number;
  materials: number; materialsMarkupPct: number; otherCosts: number;
  marginPct: number; vatRate: number;
}
const nn = (n?: number) => Math.max(0, Number(n) || 0);
export function priceJob(i: PricingInput) {
  const labour = round2(nn(i.dayRate) * nn(i.days) + nn(i.hourlyRate) * nn(i.labourHours));
  const materials = round2(nn(i.materials) * (1 + nn(i.materialsMarkupPct) / 100));
  const subtotal = round2(labour + materials + nn(i.otherCosts));
  const margin = round2(subtotal * (i.marginPct || 0) / 100);
  const exVat = round2(subtotal + margin);
  const vat = round2(exVat * (i.vatRate || 0) / 100);
  return { labour, materials, subtotal, margin, exVat, vat, total: round2(exVat + vat) };
}

/** Materials estimator: returns quantity to order incl. waste, rounded up to pack. */
export function estimateMaterial(kind: string, a: number, b: number, wastePct = 10) {
  a = Math.max(0, Number(a) || 0); b = Math.max(0, Number(b) || 0);
  const waste = 1 + Math.max(0, Number(wastePct) || 0) / 100;
  switch (kind) {
    case 'cable': return { qty: Math.ceil(a * waste), unit: 'm of cable', note: 'Route length incl. drops/terminations allowance via waste %. Estimate only.' };
    case 'pipe': return { qty: Math.ceil(a * waste), unit: 'm of pipe', note: 'Add fittings separately. Estimate only.' };
    case 'timber': { const lengths = Math.ceil((a / Math.max(b, 0.1)) * waste); return { qty: lengths, unit: `lengths of ${b}m`, note: 'Total metres ÷ stock length, rounded up. Estimate only.' }; }
    case 'plasterboard': { const sheets = Math.ceil((a / 2.88) * waste); return { qty: sheets, unit: 'sheets 2400×1200', note: 'Area m² ÷ 2.88m² per sheet. Estimate only.' }; }
    case 'paint': { const litres = round2((a * b / 10) * waste); return { qty: litres, unit: 'litres', note: 'Area × coats ÷ 10m²/L coverage. Estimate only.' }; }
    default: return { qty: 0, unit: '', note: '' };
  }
}

export const CONVERSIONS: Record<string, { label: string; toBase: number; base: string }> = {
  mm: { label: 'Millimetres', toBase: 0.001, base: 'm' },
  cm: { label: 'Centimetres', toBase: 0.01, base: 'm' },
  m: { label: 'Metres', toBase: 1, base: 'm' },
  inch: { label: 'Inches', toBase: 0.0254, base: 'm' },
  ft: { label: 'Feet', toBase: 0.3048, base: 'm' },
  yd: { label: 'Yards', toBase: 0.9144, base: 'm' },
};
export function convertLength(value: number, from: string, to: string) {
  const f = CONVERSIONS[from], t = CONVERSIONS[to];
  if (!f || !t) return 0;
  return round2(value * f.toBase / t.toBase * 1000) / 1000;
}
export const kwToAmps = (kw: number, volts = 230, pf = 1) => round2(kw * 1000 / (volts * pf));
export const ampsToKw = (amps: number, volts = 230, pf = 1) => round2(amps * volts * pf / 1000);
/** Ohm's law: solve missing of V, I, R (pass 0 for unknown). */
export function ohmsLaw(v: number, i: number, r: number) {
  if (!v && i && r) v = i * r;
  if (!i && v && r) i = v / r;
  if (!r && v && i) r = v / i;
  return { volts: round2(v), amps: round2(i), ohms: round2(r), watts: round2(v * i) };
}
/** Voltage drop estimate: mV/A/m × A × length(m) ÷ 1000. */
export function voltageDrop(mvPerAmpMetre: number, amps: number, lengthM: number, supplyV = 230) {
  const drop = round2(mvPerAmpMetre * amps * lengthM / 1000);
  return { dropVolts: drop, dropPct: round2(drop / supplyV * 100) };
}
export function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  // Quote every cell; prefix spreadsheet-formula leaders so an accountant
  // opening the CSV cannot execute a crafted title/supplier as a formula.
  const esc = (v: unknown) => { const s = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
  return [keys.map(esc).join(','), ...rows.map((r) => keys.map((k) => esc(r[k])).join(','))].join('\n');
}
export const FREE_RECORD_LIMIT = 50;
