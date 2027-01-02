import { supabase, isSupabaseConfigured } from './supabaseClient';
import { uploadImageFile } from './mediaUpload';

export type ToolKind = 'tool'|'snag'|'customer'|'timesheet'|'mileage'|'expense'|'cert'|'stock'|'reminder'|'review_request'|'rams'|'price_item'|'expense_category'|'variation'|'job'|'accountant_pack';
export interface ToolRecord {
  id: string; owner_id: string; kind: ToolKind; title: string;
  data: Record<string, any>; status: string; due_date: string | null;
  amount: number | null; share_token: string; share_enabled: boolean;
  view_count: number; created_at: string; updated_at: string;
}
const COLS = 'id,owner_id,kind,title,data,status,due_date,amount,share_token,share_enabled,view_count,created_at,updated_at';

async function uid(): Promise<string> {
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error('Sign in to use Tools.');
  return data.user.id;
}
export const toolsService = {
  configured: () => isSupabaseConfigured(),
  async list(kind?: ToolKind): Promise<ToolRecord[]> {
    let q = supabase.from('tool_records').select(COLS).order('created_at', { ascending: false }).limit(500);
    if (kind) q = q.eq('kind', kind);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return ((data || []) as any[]).map((r) => ({
      ...r,
      title: String(r.title ?? ''),
      status: String(r.status ?? 'active'),
      data: r.data && typeof r.data === 'object' && !Array.isArray(r.data) ? r.data : {},
      amount: r.amount == null ? null : Number(r.amount),
      view_count: Number(r.view_count) || 0,
    })) as ToolRecord[];
  },
  async create(kind: ToolKind, title: string, data: Record<string, any>, extra: Partial<ToolRecord> = {}): Promise<ToolRecord> {
    const owner_id = await uid();
    const { data: row, error } = await supabase.from('tool_records')
      .insert({ owner_id, kind, title, data, status: extra.status || 'active',
        due_date: extra.due_date || null, amount: extra.amount ?? null,
        share_enabled: Boolean(extra.share_enabled) })
      .select(COLS).single();
    if (error) throw new Error(error.message);
    return row as ToolRecord;
  },
  async update(id: string, patch: Partial<ToolRecord>): Promise<void> {
    const { error } = await supabase.from('tool_records')
      .update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) throw new Error(error.message);
  },
  async remove(id: string): Promise<void> {
    const { error } = await supabase.from('tool_records').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },
  async uploadPhoto(file: File): Promise<string> {
    const up = await uploadImageFile(file);
    return up.url;
  },
  async checkReminders(): Promise<void> {
    try { await supabase.rpc('check_my_tool_reminders'); } catch { /* non-fatal */ }
  },
  async reviews(): Promise<any[]> {
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return [];
    return this.reviewsFor(u.user.id);
  },
  /** Reviews are public reputation: readable for any profile owner. */
  async reviewsFor(ownerId: string): Promise<any[]> {
    if (!ownerId) return [];
    const { data, error } = await supabase.from('tool_reviews')
      .select('id,record_id,owner_id,rating,reviewer_name,body,created_at,owner_reply,owner_reply_at,is_hidden,reported_at')
      .eq('owner_id', ownerId)
      .order('created_at', { ascending: false }).limit(100);
    if (error) return [];
    return data || [];
  },
  /** One-tap stolen alert from a registered tool (free local tier). */
  async reportToolStolen(rec: ToolRecord, user: any, location: any): Promise<void> {
    const owner_id = await uid();
    const { data: alert, error } = await supabase.from('stolen_gear_alerts').insert({
      reporter_id: owner_id,
      reporter_phone: user?.phone || '',
      reporter_trade: user?.trade || 'Electrician',
      item_title: rec.title,
      item_description: rec.data.description || rec.title,
      serial_numbers: rec.data.serial || null,
      distinguishing_marks: rec.data.marks || null,
      theft_location_town: location?.town || 'Sligo Town',
      theft_location_county: location?.county || 'Sligo',
      county: location?.county || 'Sligo',
      latitude: location?.latitude ?? 54.2766,
      longitude: location?.longitude ?? -8.4761,
      date_stolen: new Date().toISOString().split('T')[0],
      images: rec.data.photo ? [rec.data.photo] : [],
      tier: 'local', urgency: 'CRITICAL', status: 'ACTIVE_ALERT',
    }).select('id').single();
    if (error) throw new Error(error.message);
    try { await supabase.rpc('broadcast_stolen_alert', { p_alert_id: alert.id }); } catch { /* alert still live */ }
    await this.update(rec.id, { status: 'stolen' });
  },
  /** Create a draft quotation/invoice/PO from a tool workflow. */
  async createDocument(docType: 'quotation'|'invoice'|'purchase_order',
    lines: { description: string; qty: number; unit: string; unitPrice: number; vatRate: number }[],
    opts: { clientName?: string; clientEmail?: string; reference?: string; user?: any } = {}): Promise<string> {
    const owner_id = await uid();
    const { data, error } = await supabase.from('business_documents').insert({
      owner_id, doc_type: docType, status: 'draft',
      issue_date: new Date().toISOString().slice(0, 10),
      due_date: new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10),
      business_name: opts.user?.companyName || opts.user?.name || '',
      business_email: opts.user?.email || '', business_phone: opts.user?.phone || '',
      client_name: opts.clientName || '', client_email: opts.clientEmail || '', reference: opts.reference || 'From Business Tools',
      line_items: lines, reverse_charge: false, rct_rate: 0,
      terms: docType === 'quotation' ? 'Quotation valid for 30 days.' : 'Payment due within 14 days of invoice date.',
    }).select('doc_number').single();
    if (error) throw new Error(error.message);
    return data.doc_number;
  },
  /** Draft classified from a registered tool (pay/publish in Classifieds). */
  async sellTool(rec: ToolRecord, price: number, location: any): Promise<void> {
    const seller_id = await uid();
    const { error } = await supabase.from('marketplace_items').insert({
      seller_id, title: rec.title, category: 'Tools', price_euros: price,
      description: [rec.data.brand, rec.data.model, rec.data.marks].filter(Boolean).join(' · ') || rec.title,
      images: rec.data.photo ? [rec.data.photo] : [],
      town: location?.town || 'Sligo Town', county: location?.county || 'Sligo',
      latitude: location?.latitude ?? 54.2766, longitude: location?.longitude ?? -8.4761,
      tier: 'standard', status: 'draft',
    });
    if (error) throw new Error(error.message);
  },
  async receivedDocuments(): Promise<any[]> {
    const { data: u } = await supabase.auth.getUser();
    const email = u.user?.email || '';
    if (!email) return [];
    const { data, error } = await supabase.from('business_documents').select('*')
      .ilike('client_email', email.replace(/[%_\\]/g, '\\$&')).neq('status', 'draft')
      .order('created_at', { ascending: false }).limit(100);
    if (error) return [];
    return (data || []).filter((d: any) => d.owner_id !== u.user?.id);
  },
  async recipientDocAction(id: string, action: 'accept'|'paid_claim'): Promise<boolean> {
    const { data, error } = await supabase.rpc('recipient_doc_action', { p_id: id, p_action: action });
    if (error) throw new Error(error.message);
    return Boolean(data);
  },
  shareUrl(rec: ToolRecord): string {
    return `${window.location.origin}/?tool=${rec.share_token}`;
  },
};
