-- ============================================================================
-- CHORALE ANUARITE — MIGRATION 001 : SCHÉMA RELATIONNEL POSTGRESQL (CDF)
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Fonction utilitaire de mise à jour automatique de updated_at
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 1. PROFILES (Strictement limité à 4 comptes : 1 admin_tresorier + 3 lecteurs)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL CHECK (char_length(trim(full_name)) >= 2),
  role text NOT NULL CHECK (role IN ('admin_tresorier', 'lecteur')),
  account_slot smallint NOT NULL UNIQUE CHECK (account_slot BETWEEN 1 AND 4),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_single_admin
  ON public.profiles (role)
  WHERE role = 'admin_tresorier';

CREATE OR REPLACE FUNCTION public.enforce_profile_limits()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM public.profiles;
  IF TG_OP = 'INSERT' AND v_count >= 4 THEN
    RAISE EXCEPTION 'Limite atteinte : l''application Chorale Anuarite autorise exactement 4 comptes utilisateurs maximum.';
  END IF;
  IF NEW.role = 'admin_tresorier' AND NEW.account_slot <> 1 THEN
    RAISE EXCEPTION 'Le compte administrateur/trésorier doit occuper le slot 1.';
  END IF;
  IF NEW.role = 'lecteur' AND NEW.account_slot = 1 THEN
    RAISE EXCEPTION 'Le slot 1 est réservé exclusivement à l''administrateur/trésorier.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_limits ON public.profiles;
CREATE TRIGGER trg_profiles_limits
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_profile_limits();

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. CHORISTERS (Jamais de suppression physique, WhatsApp obligatoire format E.164)
CREATE TABLE IF NOT EXISTS public.choristers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nom text NOT NULL CHECK (char_length(trim(nom)) >= 1),
  postnom text NOT NULL CHECK (char_length(trim(postnom)) >= 1),
  prenom text NOT NULL CHECK (char_length(trim(prenom)) >= 1),
  telephone text,
  whatsapp_number text NOT NULL CHECK (whatsapp_number ~ '^\+[1-9][0-9]{7,14}$'),
  pupitre text CHECK (pupitre IS NULL OR pupitre IN ('Soprano', 'Alto', 'Ténor', 'Basse', 'Instrumentiste', 'Autre')),
  date_adhesion date NOT NULL DEFAULT CURRENT_DATE,
  photo_url text,
  status text NOT NULL DEFAULT 'actif' CHECK (status IN ('actif', 'inactif', 'ancien')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_choristers_status ON public.choristers (status);
CREATE INDEX IF NOT EXISTS idx_choristers_nom ON public.choristers (nom, postnom, prenom);

DROP TRIGGER IF EXISTS trg_choristers_updated_at ON public.choristers;
CREATE TRIGGER trg_choristers_updated_at
  BEFORE UPDATE ON public.choristers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. CONTRIBUTION_CATEGORIES
CREATE TABLE IF NOT EXISTS public.contribution_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (char_length(trim(name)) >= 2),
  description text,
  nature text NOT NULL CHECK (nature IN ('mensuelle', 'deces', 'mariage', 'anniversaire', 'concert', 'deplacement', 'evenementielle', 'autre')),
  indicative_amount numeric(14,2) CHECK (indicative_amount IS NULL OR indicative_amount >= 0),
  allow_partial boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'actif' CHECK (status IN ('actif', 'archive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_contribution_categories_updated_at ON public.contribution_categories;
CREATE TRIGGER trg_contribution_categories_updated_at
  BEFORE UPDATE ON public.contribution_categories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. CAMPAIGNS
CREATE TABLE IF NOT EXISTS public.campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) >= 2),
  category_id uuid NOT NULL REFERENCES public.contribution_categories(id),
  description text,
  start_date date NOT NULL DEFAULT CURRENT_DATE,
  due_date date,
  default_expected_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (default_expected_amount >= 0),
  allow_advance_payment boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('preparation', 'active', 'terminee', 'archivee')),
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (due_date IS NULL OR due_date >= start_date)
);

CREATE INDEX IF NOT EXISTS idx_campaigns_status ON public.campaigns (status);
CREATE INDEX IF NOT EXISTS idx_campaigns_category ON public.campaigns (category_id);

DROP TRIGGER IF EXISTS trg_campaigns_updated_at ON public.campaigns;
CREATE TRIGGER trg_campaigns_updated_at
  BEFORE UPDATE ON public.campaigns
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. CAMPAIGN_PARTICIPANTS
CREATE TABLE IF NOT EXISTS public.campaign_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
  chorister_id uuid NOT NULL REFERENCES public.choristers(id),
  expected_amount numeric(14,2) NOT NULL CHECK (expected_amount >= 0),
  paid_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, chorister_id)
);

CREATE INDEX IF NOT EXISTS idx_campaign_participants_campaign ON public.campaign_participants (campaign_id);
CREATE INDEX IF NOT EXISTS idx_campaign_participants_chorister ON public.campaign_participants (chorister_id);

DROP TRIGGER IF EXISTS trg_campaign_participants_updated_at ON public.campaign_participants;
CREATE TRIGGER trg_campaign_participants_updated_at
  BEFORE UPDATE ON public.campaign_participants
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6. CONTRIBUTIONS
CREATE TABLE IF NOT EXISTS public.contributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE,
  idempotency_key text UNIQUE,
  chorister_id uuid NOT NULL REFERENCES public.choristers(id),
  category_id uuid NOT NULL REFERENCES public.contribution_categories(id),
  campaign_id uuid REFERENCES public.campaigns(id),
  amount_cdf numeric(14,2) NOT NULL CHECK (amount_cdf > 0),
  paid_at timestamptz NOT NULL DEFAULT now(),
  payment_method text NOT NULL CHECK (payment_method IN ('especes', 'mobile_money', 'virement_bancaire', 'autre')),
  transaction_ref text,
  recorded_by uuid NOT NULL REFERENCES public.profiles(id),
  note text,
  status text NOT NULL DEFAULT 'validee' CHECK (status IN ('validee', 'annulee')),
  cancelled_at timestamptz,
  cancelled_by uuid REFERENCES public.profiles(id),
  cancellation_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_contributions_chorister ON public.contributions (chorister_id);
CREATE INDEX IF NOT EXISTS idx_contributions_campaign ON public.contributions (campaign_id);
CREATE INDEX IF NOT EXISTS idx_contributions_paid_at ON public.contributions (paid_at DESC);

DROP TRIGGER IF EXISTS trg_contributions_updated_at ON public.contributions;
CREATE TRIGGER trg_contributions_updated_at
  BEFORE UPDATE ON public.contributions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 7. EXPENSE_CATEGORIES
CREATE TABLE IF NOT EXISTS public.expense_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (char_length(trim(name)) >= 2),
  description text,
  status text NOT NULL DEFAULT 'actif' CHECK (status IN ('actif', 'archive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_expense_categories_updated_at ON public.expense_categories;
CREATE TRIGGER trg_expense_categories_updated_at
  BEFORE UPDATE ON public.expense_categories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 8. EXPENSES
CREATE TABLE IF NOT EXISTS public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE,
  idempotency_key text UNIQUE,
  expense_date timestamptz NOT NULL DEFAULT now(),
  category_id uuid NOT NULL REFERENCES public.expense_categories(id),
  motif text NOT NULL CHECK (char_length(trim(motif)) >= 2),
  amount_cdf numeric(14,2) NOT NULL CHECK (amount_cdf > 0),
  beneficiary text NOT NULL CHECK (char_length(trim(beneficiary)) >= 2),
  payment_method text NOT NULL CHECK (payment_method IN ('especes', 'mobile_money', 'virement_bancaire', 'autre')),
  attachment_path text,
  note text,
  is_exceptional_overdraft boolean NOT NULL DEFAULT false,
  overdraft_justification text,
  recorded_by uuid NOT NULL REFERENCES public.profiles(id),
  status text NOT NULL DEFAULT 'validee' CHECK (status IN ('validee', 'annulee')),
  cancelled_at timestamptz,
  cancelled_by uuid REFERENCES public.profiles(id),
  cancellation_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expenses_date ON public.expenses (expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_category ON public.expenses (category_id);

DROP TRIGGER IF EXISTS trg_expenses_updated_at ON public.expenses;
CREATE TRIGGER trg_expenses_updated_at
  BEFORE UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 9. CASH_ACCOUNTS (Caisse centrale unique)
CREATE TABLE IF NOT EXISTS public.cash_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE DEFAULT 'CAISSE_CENTRALE',
  name text NOT NULL DEFAULT 'Caisse Centrale — Chorale Anuarite',
  initial_balance_cdf numeric(14,2) NOT NULL DEFAULT 0 CHECK (initial_balance_cdf >= 0),
  initial_balance_locked boolean NOT NULL DEFAULT false,
  initial_balance_set_by uuid REFERENCES public.profiles(id),
  initial_balance_set_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_cash_accounts_updated_at ON public.cash_accounts;
CREATE TRIGGER trg_cash_accounts_updated_at
  BEFORE UPDATE ON public.cash_accounts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 10. CASH_TRANSACTIONS (Source de vérité unique des mouvements)
CREATE TABLE IF NOT EXISTS public.cash_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cash_account_id uuid NOT NULL REFERENCES public.cash_accounts(id),
  reference text NOT NULL UNIQUE,
  idempotency_key text UNIQUE,
  direction text NOT NULL CHECK (direction IN ('entree', 'sortie')),
  source_type text NOT NULL CHECK (
    source_type IN (
      'contribution',
      'autre_recette',
      'depense',
      'annulation_contribution',
      'annulation_depense',
      'annulation_autre_recette'
    )
  ),
  other_receipt_kind text CHECK (
    other_receipt_kind IS NULL OR other_receipt_kind IN ('don', 'offrande', 'concert', 'exceptionnelle')
  ),
  contribution_id uuid UNIQUE REFERENCES public.contributions(id),
  expense_id uuid UNIQUE REFERENCES public.expenses(id),
  reversed_transaction_id uuid UNIQUE REFERENCES public.cash_transactions(id),
  amount_cdf numeric(14,2) NOT NULL CHECK (amount_cdf > 0),
  label text NOT NULL,
  payment_method text NOT NULL DEFAULT 'especes' CHECK (payment_method IN ('especes', 'mobile_money', 'virement_bancaire', 'autre')),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  recorded_by uuid NOT NULL REFERENCES public.profiles(id),
  status text NOT NULL DEFAULT 'valide' CHECK (status IN ('valide', 'annule')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cash_tx_occurred ON public.cash_transactions (occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_cash_tx_direction ON public.cash_transactions (direction);

-- 11. RECEIPTS (Reçus officiels PDF)
CREATE TABLE IF NOT EXISTS public.receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number text NOT NULL UNIQUE,
  contribution_id uuid NOT NULL UNIQUE REFERENCES public.contributions(id),
  chorister_id uuid NOT NULL REFERENCES public.choristers(id),
  amount_cdf numeric(14,2) NOT NULL CHECK (amount_cdf > 0),
  pdf_storage_path text,
  whatsapp_prepared_at timestamptz,
  whatsapp_launched_count integer NOT NULL DEFAULT 0,
  issued_by uuid NOT NULL REFERENCES public.profiles(id),
  issued_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_receipts_chorister ON public.receipts (chorister_id);

-- 12. AUDIT_LOGS (Journal d'audit immuable)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id),
  actor_name text NOT NULL,
  action text NOT NULL,
  entity_table text NOT NULL,
  entity_id uuid,
  old_values jsonb,
  new_values jsonb,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs (created_at DESC);

-- 13. MONTHLY_CLOSURES (Clôtures mensuelles)
CREATE TABLE IF NOT EXISTS public.monthly_closures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_year integer NOT NULL CHECK (period_year BETWEEN 2020 AND 2100),
  period_month integer NOT NULL CHECK (period_month BETWEEN 1 AND 12),
  period_label text NOT NULL,
  total_entries_cdf numeric(14,2) NOT NULL,
  total_exits_cdf numeric(14,2) NOT NULL,
  theoretical_balance_cdf numeric(14,2) NOT NULL,
  physical_balance_cdf numeric(14,2) NOT NULL,
  discrepancy_cdf numeric(14,2) NOT NULL,
  explanation text,
  status text NOT NULL DEFAULT 'verrouillee' CHECK (status IN ('verrouillee', 'reouverte')),
  closed_by uuid NOT NULL REFERENCES public.profiles(id),
  closed_at timestamptz NOT NULL DEFAULT now(),
  reopened_by uuid REFERENCES public.profiles(id),
  reopened_at timestamptz,
  reopen_reason text,
  UNIQUE (period_year, period_month)
);

-- 14. APP_SETTINGS
CREATE TABLE IF NOT EXISTS public.app_settings (
  key text PRIMARY KEY DEFAULT 'default',
  choir_name text NOT NULL DEFAULT 'Chorale Anuarite',
  parish_name text DEFAULT 'Paroisse',
  logo_storage_path text,
  currency text NOT NULL DEFAULT 'CDF' CHECK (currency = 'CDF'),
  updated_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
