import { formatSupabaseError, supabase } from '../lib/supabase';
import type {
  AppSettings,
  AuditLog,
  Campaign,
  CampaignParticipant,
  CashSummary,
  CashTransaction,
  Chorister,
  ChoristerStatus,
  Contribution,
  ContributionCategory,
  ContributionNature,
  Expense,
  ExpenseCategory,
  MonthlyClosure,
  OtherReceiptKind,
  PaymentMethod,
  Profile,
  VoicePart,
} from '../types/database';

function unwrap<T>(data: T | null, error: unknown): T {
  if (error) {
    throw new Error(formatSupabaseError(error));
  }
  return data as T;
}

export const choraleRepo = {
  // PROFILES & SETTINGS
  async getProfiles(): Promise<Profile[]> {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .order('account_slot', { ascending: true });
    return unwrap(data, error) ?? [];
  },

  async updateUserAccess(input: {
    userId: string;
    role: 'admin_tresorier' | 'lecteur';
    isActive: boolean;
  }): Promise<Profile> {
    const { data, error } = await supabase.rpc('admin_update_user_access', {
      p_target_user_id: input.userId,
      p_role: input.role,
      p_is_active: input.isActive,
    });
    return unwrap(data, error) as Profile;
  },

  async resetAllData(): Promise<void> {
    const { error } = await supabase.rpc('reset_all_chorale_data', {
      p_confirm: 'REINITIALISER',
    });
    if (error) throw new Error(formatSupabaseError(error));
  },

  async getSettings(): Promise<AppSettings | null> {
    const { data, error } = await supabase
      .from('app_settings')
      .select('*')
      .eq('key', 'default')
      .maybeSingle();
    if (error) throw new Error(formatSupabaseError(error));
    return data as AppSettings | null;
  },

  async updateSettings(payload: { choir_name: string; parish_name?: string | null; logo_storage_path?: string | null }) {
    const { data: userData } = await supabase.auth.getUser();
    const { data, error } = await supabase
      .from('app_settings')
      .upsert({
        key: 'default',
        choir_name: payload.choir_name.trim(),
        parish_name: payload.parish_name?.trim() || null,
        logo_storage_path: payload.logo_storage_path ?? null,
        currency: 'CDF',
        updated_by: userData.user?.id ?? null,
      })
      .select()
      .single();
    return unwrap(data, error) as AppSettings;
  },

  // CHORISTES
  async getChoristers(): Promise<Chorister[]> {
    const { data, error } = await supabase
      .from('choristers')
      .select('*')
      .order('nom', { ascending: true })
      .order('postnom', { ascending: true });
    return unwrap(data, error) ?? [];
  },

  async createChorister(input: {
    nom: string;
    postnom: string;
    prenom: string;
    telephone?: string;
    whatsapp_number: string;
    pupitre?: VoicePart | null;
    date_adhesion: string;
    status: ChoristerStatus;
  }): Promise<Chorister> {
    const { data, error } = await supabase
      .from('choristers')
      .insert({
        nom: input.nom.trim(),
        postnom: input.postnom.trim(),
        prenom: input.prenom.trim(),
        telephone: input.telephone?.trim() || null,
        whatsapp_number: input.whatsapp_number,
        pupitre: input.pupitre || null,
        date_adhesion: input.date_adhesion,
        status: input.status,
      })
      .select()
      .single();
    return unwrap(data, error) as Chorister;
  },

  async updateChorister(
    id: string,
    input: Partial<{
      nom: string;
      postnom: string;
      prenom: string;
      telephone: string | null;
      whatsapp_number: string;
      pupitre: VoicePart | null;
      date_adhesion: string;
      status: ChoristerStatus;
      photo_url: string | null;
    }>
  ): Promise<Chorister> {
    const { data, error } = await supabase
      .from('choristers')
      .update(input)
      .eq('id', id)
      .select()
      .single();
    return unwrap(data, error) as Chorister;
  },

  async deleteChorister(choristerId: string): Promise<void> {
    const { error } = await supabase.rpc('delete_chorister', {
      p_chorister_id: choristerId,
    });
    if (error) throw new Error(formatSupabaseError(error));
  },

  // CATÉGORIES DE COTISATIONS
  async getContributionCategories(): Promise<ContributionCategory[]> {
    const { data, error } = await supabase
      .from('contribution_categories')
      .select('*')
      .order('name', { ascending: true });
    return unwrap(data, error) ?? [];
  },

  async createContributionCategory(input: {
    name: string;
    description?: string;
    nature: ContributionNature;
    indicative_amount?: number | null;
    allow_partial: boolean;
  }): Promise<ContributionCategory> {
    const { data, error } = await supabase
      .from('contribution_categories')
      .insert({
        name: input.name.trim(),
        description: input.description?.trim() || null,
        nature: input.nature,
        indicative_amount: input.indicative_amount ?? null,
        allow_partial: input.allow_partial,
        status: 'actif',
      })
      .select()
      .single();
    return unwrap(data, error) as ContributionCategory;
  },

  async updateContributionCategoryStatus(id: string, status: 'actif' | 'archive'): Promise<void> {
    const { error } = await supabase
      .from('contribution_categories')
      .update({ status })
      .eq('id', id);
    if (error) throw new Error(formatSupabaseError(error));
  },

  // CAMPAGNES & PARTICIPANTS
  async getCampaigns(): Promise<Campaign[]> {
    const { data, error } = await supabase
      .from('campaigns')
      .select('*, contribution_categories(id, name, nature)')
      .order('created_at', { ascending: false });
    return unwrap(data, error) ?? [];
  },

  async getCampaignParticipants(campaignId?: string): Promise<CampaignParticipant[]> {
    let query = supabase
      .from('campaign_participants')
      .select(
        '*, choristers(id, nom, postnom, prenom, whatsapp_number, pupitre, status), campaigns(id, name, status, due_date, category_id)'
      );
    if (campaignId) {
      query = query.eq('campaign_id', campaignId);
    }
    const { data, error } = await query;
    return unwrap(data, error) ?? [];
  },

  async createCampaign(input: {
    name: string;
    category_id: string;
    description?: string;
    start_date: string;
    due_date?: string | null;
    default_expected_amount: number;
    allow_advance_payment: boolean;
    status: 'preparation' | 'active';
    created_by: string;
    participants: Array<{ chorister_id: string; expected_amount: number }>;
  }): Promise<Campaign> {
    const { data, error } = await supabase
      .from('campaigns')
      .insert({
        name: input.name.trim(),
        category_id: input.category_id,
        description: input.description?.trim() || null,
        start_date: input.start_date,
        due_date: input.due_date || null,
        default_expected_amount: input.default_expected_amount,
        allow_advance_payment: input.allow_advance_payment,
        status: input.status,
        created_by: input.created_by,
      })
      .select('*, contribution_categories(id, name, nature)')
      .single();

    const created = unwrap(data, error) as Campaign;

    if (input.participants.length > 0) {
      const rows = input.participants.map((p) => ({
        campaign_id: created.id,
        chorister_id: p.chorister_id,
        expected_amount: p.expected_amount,
        paid_amount: 0,
      }));
      const { error: partErr } = await supabase.from('campaign_participants').insert(rows);
      if (partErr) throw new Error(formatSupabaseError(partErr));
    }

    return created;
  },

  async updateCampaignStatus(id: string, status: Campaign['status']): Promise<void> {
    const { error } = await supabase.from('campaigns').update({ status }).eq('id', id);
    if (error) throw new Error(formatSupabaseError(error));
  },

  async upsertCampaignParticipants(
    campaignId: string,
    rows: Array<{ chorister_id: string; expected_amount: number }>
  ): Promise<void> {
    if (rows.length === 0) return;
    const payload = rows.map((r) => ({
      campaign_id: campaignId,
      chorister_id: r.chorister_id,
      expected_amount: r.expected_amount,
    }));
    const { error } = await supabase
      .from('campaign_participants')
      .upsert(payload, { onConflict: 'campaign_id,chorister_id' });
    if (error) throw new Error(formatSupabaseError(error));
  },

  // CONTRIBUTIONS (ATOMIQUE VIA RPC)
  async getContributions(): Promise<Contribution[]> {
    const { data, error } = await supabase
      .from('contributions')
      .select(
        '*, choristers(id, nom, postnom, prenom, whatsapp_number, pupitre), contribution_categories(id, name, nature), campaigns(id, name), profiles:recorded_by(id, full_name), receipts(*)'
      )
      .order('paid_at', { ascending: false });
    return unwrap(data, error) ?? [];
  },

  async recordContribution(input: {
    chorister_id: string;
    category_id: string;
    campaign_id: string | null;
    amount_cdf: number;
    payment_method: PaymentMethod;
    transaction_ref?: string;
    note?: string;
    paid_at?: string;
    idempotency_key: string;
  }) {
    const { data, error } = await supabase.rpc('record_contribution', {
      p_chorister_id: input.chorister_id,
      p_category_id: input.category_id,
      p_campaign_id: input.campaign_id,
      p_amount_cdf: input.amount_cdf,
      p_payment_method: input.payment_method,
      p_transaction_ref: input.transaction_ref || null,
      p_note: input.note || null,
      p_paid_at: input.paid_at || new Date().toISOString(),
      p_idempotency_key: input.idempotency_key,
    });
    return unwrap(data, error) as {
      contribution: { id: string; reference: string; amount_cdf: number; paid_at: string };
      receipt: { id: string; receipt_number: string };
      deduplicated: boolean;
    };
  },

  async cancelContribution(contributionId: string, reason: string) {
    const { data, error } = await supabase.rpc('cancel_contribution', {
      p_contribution_id: contributionId,
      p_reason: reason,
    });
    return unwrap(data, error);
  },

  async deleteContribution(contributionId: string): Promise<void> {
    const { error } = await supabase.rpc('delete_contribution', {
      p_contribution_id: contributionId,
    });
    if (error) throw new Error(formatSupabaseError(error));
  },

  // CAISSE CENTRALE
  async getCashSummary(): Promise<CashSummary | null> {
    const { data, error } = await supabase.rpc('get_cash_summary');
    if (error) throw new Error(formatSupabaseError(error));
    const rows = (data as CashSummary[] | null) ?? [];
    return rows[0] ?? null;
  },

  async setInitialBalance(amountCdf: number, reason: string) {
    const { data, error } = await supabase.rpc('set_initial_cash_balance', {
      p_amount: amountCdf,
      p_reason: reason,
    });
    return unwrap(data, error);
  },

  async getCashTransactions(): Promise<CashTransaction[]> {
    const { data, error } = await supabase
      .from('cash_transactions')
      .select('*, profiles:recorded_by(id, full_name)')
      .order('occurred_at', { ascending: false });
    return unwrap(data, error) ?? [];
  },

  async recordOtherReceipt(input: {
    kind: OtherReceiptKind;
    label: string;
    amount_cdf: number;
    payment_method: PaymentMethod;
    occurred_at?: string;
    idempotency_key: string;
  }) {
    const { data, error } = await supabase.rpc('record_other_receipt', {
      p_kind: input.kind,
      p_label: input.label,
      p_amount_cdf: input.amount_cdf,
      p_payment_method: input.payment_method,
      p_occurred_at: input.occurred_at || new Date().toISOString(),
      p_idempotency_key: input.idempotency_key,
    });
    return unwrap(data, error);
  },

  // DÉPENSES
  async getExpenseCategories(): Promise<ExpenseCategory[]> {
    const { data, error } = await supabase
      .from('expense_categories')
      .select('*')
      .order('name', { ascending: true });
    return unwrap(data, error) ?? [];
  },

  async createExpenseCategory(input: { name: string; description?: string }): Promise<ExpenseCategory> {
    const { data, error } = await supabase
      .from('expense_categories')
      .insert({
        name: input.name.trim(),
        description: input.description?.trim() || null,
        status: 'actif',
      })
      .select()
      .single();
    return unwrap(data, error) as ExpenseCategory;
  },

  async getExpenses(): Promise<Expense[]> {
    const { data, error } = await supabase
      .from('expenses')
      .select('*, expense_categories(id, name), profiles:recorded_by(id, full_name)')
      .order('expense_date', { ascending: false });
    return unwrap(data, error) ?? [];
  },

  async recordExpense(input: {
    category_id: string;
    motif: string;
    amount_cdf: number;
    beneficiary: string;
    payment_method: PaymentMethod;
    expense_date?: string;
    attachment_path?: string | null;
    note?: string;
    is_exceptional_overdraft: boolean;
    overdraft_justification?: string;
    idempotency_key: string;
  }) {
    const { data, error } = await supabase.rpc('record_expense', {
      p_category_id: input.category_id,
      p_motif: input.motif,
      p_amount_cdf: input.amount_cdf,
      p_beneficiary: input.beneficiary,
      p_payment_method: input.payment_method,
      p_expense_date: input.expense_date || new Date().toISOString(),
      p_attachment_path: input.attachment_path || null,
      p_note: input.note || null,
      p_is_exceptional_overdraft: input.is_exceptional_overdraft,
      p_overdraft_justification: input.overdraft_justification || null,
      p_idempotency_key: input.idempotency_key,
    });
    return unwrap(data, error);
  },

  async cancelExpense(expenseId: string, reason: string) {
    const { data, error } = await supabase.rpc('cancel_expense', {
      p_expense_id: expenseId,
      p_reason: reason,
    });
    return unwrap(data, error);
  },

  // STORAGE PRIVÉ (Reçus, Justificatifs, Logo)
  async uploadPrivateFile(path: string, file: Blob, contentType: string): Promise<string | null> {
    const { error } = await supabase.storage
      .from('chorale-documents')
      .upload(path, file, { contentType, upsert: true });
    if (error) {
      return null;
    }
    return path;
  },

  async getSignedFileUrl(path: string): Promise<string | null> {
    const { data, error } = await supabase.storage
      .from('chorale-documents')
      .createSignedUrl(path, 300);
    if (error) return null;
    return data.signedUrl;
  },

  async attachReceiptStoragePath(receiptId: string, path: string): Promise<void> {
    await supabase.from('receipts').update({ pdf_storage_path: path }).eq('id', receiptId);
  },

  async markWhatsAppPrepared(receiptId: string): Promise<void> {
    const { error } = await supabase.rpc('mark_whatsapp_prepared', {
      p_receipt_id: receiptId,
    });
    if (error) throw new Error(formatSupabaseError(error));
  },

  // CLÔTURES MENSUELLES & AUDIT
  async getMonthlyClosures(): Promise<MonthlyClosure[]> {
    const { data, error } = await supabase
      .from('monthly_closures')
      .select('*')
      .order('period_year', { ascending: false })
      .order('period_month', { ascending: false });
    return unwrap(data, error) ?? [];
  },

  async closeMonthlyPeriod(input: {
    year: number;
    month: number;
    physical_balance: number;
    explanation: string;
  }) {
    const { data, error } = await supabase.rpc('close_monthly_period', {
      p_year: input.year,
      p_month: input.month,
      p_physical_balance: input.physical_balance,
      p_explanation: input.explanation,
    });
    return unwrap(data, error) as MonthlyClosure;
  },

  async reopenMonthlyPeriod(closureId: string, reason: string) {
    const { data, error } = await supabase.rpc('reopen_monthly_period', {
      p_closure_id: closureId,
      p_reason: reason,
    });
    return unwrap(data, error) as MonthlyClosure;
  },

  async getAuditLogs(limit = 200): Promise<AuditLog[]> {
    const { data, error } = await supabase
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    return unwrap(data, error) ?? [];
  },
};
