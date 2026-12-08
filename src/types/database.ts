export type UserRole = 'admin_tresorier' | 'lecteur';

export type ChoristerStatus = 'actif' | 'inactif' | 'ancien';
export type VoicePart = 'Soprano' | 'Alto' | 'Ténor' | 'Basse' | 'Instrumentiste' | 'Autre';
export type ContributionNature =
  | 'mensuelle'
  | 'deces'
  | 'mariage'
  | 'anniversaire'
  | 'concert'
  | 'deplacement'
  | 'evenementielle'
  | 'autre';
export type CategoryStatus = 'actif' | 'archive';
export type CampaignStatus = 'preparation' | 'active' | 'terminee' | 'archivee';
export type PaymentMethod = 'especes' | 'mobile_money' | 'virement_bancaire' | 'autre';
export type OperationStatus = 'validee' | 'annulee';
export type CashDirection = 'entree' | 'sortie';
export type OtherReceiptKind = 'don' | 'offrande' | 'concert' | 'exceptionnelle';

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  account_slot: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Chorister {
  id: string;
  nom: string;
  postnom: string;
  prenom: string;
  telephone: string | null;
  whatsapp_number: string;
  pupitre: VoicePart | null;
  date_adhesion: string;
  photo_url: string | null;
  status: ChoristerStatus;
  created_at: string;
  updated_at: string;
}

export interface ContributionCategory {
  id: string;
  name: string;
  description: string | null;
  nature: ContributionNature;
  indicative_amount: number | null;
  allow_partial: boolean;
  status: CategoryStatus;
  created_at: string;
  updated_at: string;
}

export interface Campaign {
  id: string;
  name: string;
  category_id: string;
  description: string | null;
  start_date: string;
  due_date: string | null;
  default_expected_amount: number;
  allow_advance_payment: boolean;
  status: CampaignStatus;
  created_by: string;
  created_at: string;
  updated_at: string;
  contribution_categories?: Pick<ContributionCategory, 'id' | 'name' | 'nature'>;
}

export interface CampaignParticipant {
  id: string;
  campaign_id: string;
  chorister_id: string;
  expected_amount: number;
  paid_amount: number;
  created_at: string;
  updated_at: string;
  choristers?: Pick<Chorister, 'id' | 'nom' | 'postnom' | 'prenom' | 'whatsapp_number' | 'pupitre' | 'status'>;
  campaigns?: Pick<Campaign, 'id' | 'name' | 'status' | 'due_date' | 'category_id'>;
}

export interface Contribution {
  id: string;
  reference: string;
  idempotency_key: string | null;
  chorister_id: string;
  category_id: string;
  campaign_id: string | null;
  amount_cdf: number;
  paid_at: string;
  payment_method: PaymentMethod;
  transaction_ref: string | null;
  recorded_by: string;
  note: string | null;
  status: OperationStatus;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancellation_reason: string | null;
  created_at: string;
  choristers?: Pick<Chorister, 'id' | 'nom' | 'postnom' | 'prenom' | 'whatsapp_number' | 'pupitre'>;
  contribution_categories?: Pick<ContributionCategory, 'id' | 'name' | 'nature'>;
  campaigns?: Pick<Campaign, 'id' | 'name'> | null;
  profiles?: Pick<Profile, 'id' | 'full_name'>;
  receipts?: Receipt | Receipt[] | null;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  description: string | null;
  status: CategoryStatus;
  created_at: string;
  updated_at: string;
}

export interface Expense {
  id: string;
  reference: string;
  idempotency_key: string | null;
  expense_date: string;
  category_id: string;
  motif: string;
  amount_cdf: number;
  beneficiary: string;
  payment_method: PaymentMethod;
  attachment_path: string | null;
  note: string | null;
  is_exceptional_overdraft: boolean;
  overdraft_justification: string | null;
  recorded_by: string;
  status: OperationStatus;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancellation_reason: string | null;
  created_at: string;
  expense_categories?: Pick<ExpenseCategory, 'id' | 'name'>;
  profiles?: Pick<Profile, 'id' | 'full_name'>;
}

export interface CashSummary {
  cash_account_id: string;
  account_name: string;
  initial_balance_cdf: number;
  initial_balance_locked: boolean;
  total_entries_cdf: number;
  total_exits_cdf: number;
  current_balance_cdf: number;
}

export interface CashTransaction {
  id: string;
  cash_account_id: string;
  reference: string;
  direction: CashDirection;
  source_type:
    | 'contribution'
    | 'autre_recette'
    | 'depense'
    | 'annulation_contribution'
    | 'annulation_depense'
    | 'annulation_autre_recette';
  other_receipt_kind: OtherReceiptKind | null;
  contribution_id: string | null;
  expense_id: string | null;
  reversed_transaction_id: string | null;
  amount_cdf: number;
  label: string;
  payment_method: PaymentMethod;
  occurred_at: string;
  recorded_by: string;
  status: 'valide' | 'annule';
  created_at: string;
  profiles?: Pick<Profile, 'id' | 'full_name'>;
}

export interface Receipt {
  id: string;
  receipt_number: string;
  contribution_id: string;
  chorister_id: string;
  amount_cdf: number;
  pdf_storage_path: string | null;
  whatsapp_prepared_at: string | null;
  whatsapp_launched_count: number;
  issued_by: string;
  issued_at: string;
}

export interface AuditLog {
  id: string;
  actor_id: string | null;
  actor_name: string;
  action: string;
  entity_table: string;
  entity_id: string | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  reason: string | null;
  created_at: string;
}

export interface MonthlyClosure {
  id: string;
  period_year: number;
  period_month: number;
  period_label: string;
  total_entries_cdf: number;
  total_exits_cdf: number;
  theoretical_balance_cdf: number;
  physical_balance_cdf: number;
  discrepancy_cdf: number;
  explanation: string | null;
  status: 'verrouillee' | 'reouverte';
  closed_by: string;
  closed_at: string;
  reopened_by: string | null;
  reopened_at: string | null;
  reopen_reason: string | null;
}

export interface AppSettings {
  key: string;
  choir_name: string;
  parish_name: string | null;
  logo_storage_path: string | null;
  currency: 'CDF';
  updated_by: string | null;
  updated_at: string;
}
