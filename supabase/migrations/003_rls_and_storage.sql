-- ============================================================================
-- CHORALE ANUARITE — MIGRATION 003 : ROW LEVEL SECURITY (RLS) & STORAGE
-- ============================================================================

-- Activer RLS sur toutes les tables exposées
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.choristers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contribution_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaign_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_closures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

-- PROFILES
DROP POLICY IF EXISTS "profiles_select_authorized" ON public.profiles;
CREATE POLICY "profiles_select_authorized" ON public.profiles
  FOR SELECT TO authenticated
  USING (public.is_authorized_member());

-- CHORISTERS (Lecture pour les 4 comptes, écriture admin uniquement, aucune suppression physique)
DROP POLICY IF EXISTS "choristers_select_authorized" ON public.choristers;
CREATE POLICY "choristers_select_authorized" ON public.choristers
  FOR SELECT TO authenticated
  USING (public.is_authorized_member());

DROP POLICY IF EXISTS "choristers_insert_admin" ON public.choristers;
CREATE POLICY "choristers_insert_admin" ON public.choristers
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_tresorier());

DROP POLICY IF EXISTS "choristers_update_admin" ON public.choristers;
CREATE POLICY "choristers_update_admin" ON public.choristers
  FOR UPDATE TO authenticated
  USING (public.is_admin_tresorier())
  WITH CHECK (public.is_admin_tresorier());

-- CONTRIBUTION_CATEGORIES
DROP POLICY IF EXISTS "contrib_cat_select" ON public.contribution_categories;
CREATE POLICY "contrib_cat_select" ON public.contribution_categories
  FOR SELECT TO authenticated
  USING (public.is_authorized_member());

DROP POLICY IF EXISTS "contrib_cat_insert_admin" ON public.contribution_categories;
CREATE POLICY "contrib_cat_insert_admin" ON public.contribution_categories
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_tresorier());

DROP POLICY IF EXISTS "contrib_cat_update_admin" ON public.contribution_categories;
CREATE POLICY "contrib_cat_update_admin" ON public.contribution_categories
  FOR UPDATE TO authenticated
  USING (public.is_admin_tresorier())
  WITH CHECK (public.is_admin_tresorier());

-- CAMPAIGNS
DROP POLICY IF EXISTS "campaigns_select" ON public.campaigns;
CREATE POLICY "campaigns_select" ON public.campaigns
  FOR SELECT TO authenticated
  USING (public.is_authorized_member());

DROP POLICY IF EXISTS "campaigns_insert_admin" ON public.campaigns;
CREATE POLICY "campaigns_insert_admin" ON public.campaigns
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_tresorier());

DROP POLICY IF EXISTS "campaigns_update_admin" ON public.campaigns;
CREATE POLICY "campaigns_update_admin" ON public.campaigns
  FOR UPDATE TO authenticated
  USING (public.is_admin_tresorier())
  WITH CHECK (public.is_admin_tresorier());

-- CAMPAIGN_PARTICIPANTS
DROP POLICY IF EXISTS "campaign_participants_select" ON public.campaign_participants;
CREATE POLICY "campaign_participants_select" ON public.campaign_participants
  FOR SELECT TO authenticated
  USING (public.is_authorized_member());

DROP POLICY IF EXISTS "campaign_participants_write_admin" ON public.campaign_participants;
CREATE POLICY "campaign_participants_write_admin" ON public.campaign_participants
  FOR ALL TO authenticated
  USING (public.is_admin_tresorier())
  WITH CHECK (public.is_admin_tresorier());

-- CONTRIBUTIONS (Lecture seule pour les 4 ; insertion/annulation uniquement via fonctions RPC atomiques)
DROP POLICY IF EXISTS "contributions_select" ON public.contributions;
CREATE POLICY "contributions_select" ON public.contributions
  FOR SELECT TO authenticated
  USING (public.is_authorized_member());

-- EXPENSE_CATEGORIES
DROP POLICY IF EXISTS "expense_cat_select" ON public.expense_categories;
CREATE POLICY "expense_cat_select" ON public.expense_categories
  FOR SELECT TO authenticated
  USING (public.is_authorized_member());

DROP POLICY IF EXISTS "expense_cat_insert_admin" ON public.expense_categories;
CREATE POLICY "expense_cat_insert_admin" ON public.expense_categories
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_tresorier());

DROP POLICY IF EXISTS "expense_cat_update_admin" ON public.expense_categories;
CREATE POLICY "expense_cat_update_admin" ON public.expense_categories
  FOR UPDATE TO authenticated
  USING (public.is_admin_tresorier())
  WITH CHECK (public.is_admin_tresorier());

-- EXPENSES (Lecture pour les 4 ; écriture uniquement via RPC record_expense / cancel_expense)
DROP POLICY IF EXISTS "expenses_select" ON public.expenses;
CREATE POLICY "expenses_select" ON public.expenses
  FOR SELECT TO authenticated
  USING (public.is_authorized_member());

-- CASH_ACCOUNTS & CASH_TRANSACTIONS (Lecture pour les 4 ; mutations uniquement via RPC)
DROP POLICY IF EXISTS "cash_accounts_select" ON public.cash_accounts;
CREATE POLICY "cash_accounts_select" ON public.cash_accounts
  FOR SELECT TO authenticated
  USING (public.is_authorized_member());

DROP POLICY IF EXISTS "cash_transactions_select" ON public.cash_transactions;
CREATE POLICY "cash_transactions_select" ON public.cash_transactions
  FOR SELECT TO authenticated
  USING (public.is_authorized_member());

-- RECEIPTS
DROP POLICY IF EXISTS "receipts_select" ON public.receipts;
CREATE POLICY "receipts_select" ON public.receipts
  FOR SELECT TO authenticated
  USING (public.is_authorized_member());

DROP POLICY IF EXISTS "receipts_update_admin_pdf" ON public.receipts;
CREATE POLICY "receipts_update_admin_pdf" ON public.receipts
  FOR UPDATE TO authenticated
  USING (public.is_admin_tresorier())
  WITH CHECK (public.is_admin_tresorier());

-- AUDIT_LOGS (Lecture pour les 4 ; insertion par admin ou fonctions SECURITY DEFINER uniquement)
DROP POLICY IF EXISTS "audit_logs_select" ON public.audit_logs;
CREATE POLICY "audit_logs_select" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.is_authorized_member());

DROP POLICY IF EXISTS "audit_logs_insert_admin" ON public.audit_logs;
CREATE POLICY "audit_logs_insert_admin" ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_tresorier());

-- MONTHLY_CLOSURES
DROP POLICY IF EXISTS "monthly_closures_select" ON public.monthly_closures;
CREATE POLICY "monthly_closures_select" ON public.monthly_closures
  FOR SELECT TO authenticated
  USING (public.is_authorized_member());

-- APP_SETTINGS
DROP POLICY IF EXISTS "app_settings_select" ON public.app_settings;
CREATE POLICY "app_settings_select" ON public.app_settings
  FOR SELECT TO authenticated
  USING (public.is_authorized_member());

DROP POLICY IF EXISTS "app_settings_update_admin" ON public.app_settings;
CREATE POLICY "app_settings_update_admin" ON public.app_settings
  FOR ALL TO authenticated
  USING (public.is_admin_tresorier())
  WITH CHECK (public.is_admin_tresorier());

-- BUCKET STORAGE PRIVÉ (Reçus PDF, justificatifs dépenses, logo)
INSERT INTO storage.buckets (id, name, public)
VALUES ('chorale-documents', 'chorale-documents', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "storage_read_authorized" ON storage.objects;
CREATE POLICY "storage_read_authorized" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'chorale-documents' AND public.is_authorized_member());

DROP POLICY IF EXISTS "storage_write_admin" ON storage.objects;
CREATE POLICY "storage_write_admin" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'chorale-documents' AND public.is_admin_tresorier());

DROP POLICY IF EXISTS "storage_update_admin" ON storage.objects;
CREATE POLICY "storage_update_admin" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'chorale-documents' AND public.is_admin_tresorier());
