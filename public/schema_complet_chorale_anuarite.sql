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
-- ============================================================================
-- CHORALE ANUARITE — MIGRATION 002 : FONCTIONS ATOMIQUES & SÉCURITÉ FINANCIÈRE
-- ============================================================================

-- Vérifie si l'utilisateur courant est un membre autorisé (actif)
CREATE OR REPLACE FUNCTION public.is_authorized_member()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND is_active = true
  );
$$;

-- Vérifie si l'utilisateur courant est l'administrateur/trésorier unique
CREATE OR REPLACE FUNCTION public.is_admin_tresorier()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin_tresorier' AND is_active = true
  );
$$;

-- Génère une référence unique lisible
CREATE OR REPLACE FUNCTION public.gen_reference(p_prefix text)
RETURNS text
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN p_prefix || '-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
END;
$$;

-- Vérifie qu'une période mensuelle n'est pas verrouillée
CREATE OR REPLACE FUNCTION public.assert_period_open(p_date timestamptz)
RETURNS void
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_year integer := extract(year FROM p_date AT TIME ZONE 'Africa/Kinshasa');
  v_month integer := extract(month FROM p_date AT TIME ZONE 'Africa/Kinshasa');
  v_locked boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.monthly_closures
    WHERE period_year = v_year
      AND period_month = v_month
      AND status = 'verrouillee'
  ) INTO v_locked;

  IF v_locked THEN
    RAISE EXCEPTION 'La période %/% est clôturée et verrouillée. Réouverture par l''administrateur requise.', lpad(v_month::text, 2, '0'), v_year;
  END IF;
END;
$$;

-- Résumé calculé en temps réel de la Caisse Centrale
CREATE OR REPLACE FUNCTION public.get_cash_summary()
RETURNS TABLE (
  cash_account_id uuid,
  account_name text,
  initial_balance_cdf numeric(14,2),
  initial_balance_locked boolean,
  total_entries_cdf numeric(14,2),
  total_exits_cdf numeric(14,2),
  current_balance_cdf numeric(14,2)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_authorized_member() THEN
    RAISE EXCEPTION 'Accès non autorisé.';
  END IF;

  RETURN QUERY
  SELECT
    ca.id,
    ca.name,
    ca.initial_balance_cdf,
    ca.initial_balance_locked,
    COALESCE(SUM(CASE WHEN ct.direction = 'entree' THEN ct.amount_cdf ELSE 0 END), 0)::numeric(14,2) AS total_entries_cdf,
    COALESCE(SUM(CASE WHEN ct.direction = 'sortie' THEN ct.amount_cdf ELSE 0 END), 0)::numeric(14,2) AS total_exits_cdf,
    (
      ca.initial_balance_cdf
      + COALESCE(SUM(CASE WHEN ct.direction = 'entree' THEN ct.amount_cdf ELSE 0 END), 0)
      - COALESCE(SUM(CASE WHEN ct.direction = 'sortie' THEN ct.amount_cdf ELSE 0 END), 0)
    )::numeric(14,2) AS current_balance_cdf
  FROM public.cash_accounts ca
  LEFT JOIN public.cash_transactions ct ON ct.cash_account_id = ca.id
  WHERE ca.code = 'CAISSE_CENTRALE'
  GROUP BY ca.id, ca.name, ca.initial_balance_cdf, ca.initial_balance_locked;
END;
$$;

-- Enregistrement unique et verrouillé du solde initial
CREATE OR REPLACE FUNCTION public.set_initial_cash_balance(
  p_amount numeric,
  p_reason text DEFAULT 'Mise en service de la caisse centrale'
)
RETURNS public.cash_accounts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account public.cash_accounts;
  v_actor_name text;
BEGIN
  IF NOT public.is_admin_tresorier() THEN
    RAISE EXCEPTION 'Action réservée à l''administrateur / trésorier.';
  END IF;
  IF p_amount IS NULL OR p_amount < 0 THEN
    RAISE EXCEPTION 'Le solde initial doit être positif ou nul.';
  END IF;

  SELECT * INTO v_account
  FROM public.cash_accounts
  WHERE code = 'CAISSE_CENTRALE'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Caisse centrale introuvable.';
  END IF;

  IF v_account.initial_balance_locked THEN
    RAISE EXCEPTION 'Le solde initial a déjà été enregistré et verrouillé. Toute modification directe est interdite.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid();

  UPDATE public.cash_accounts
  SET
    initial_balance_cdf = round(p_amount, 2),
    initial_balance_locked = true,
    initial_balance_set_by = auth.uid(),
    initial_balance_set_at = now()
  WHERE id = v_account.id
  RETURNING * INTO v_account;

  INSERT INTO public.audit_logs (actor_id, actor_name, action, entity_table, entity_id, old_values, new_values, reason)
  VALUES (
    auth.uid(),
    COALESCE(v_actor_name, 'Administrateur'),
    'SOLDE_INITIAL_DEFINI',
    'cash_accounts',
    v_account.id,
    jsonb_build_object('initial_balance_cdf', 0),
    jsonb_build_object('initial_balance_cdf', v_account.initial_balance_cdf),
    COALESCE(NULLIF(trim(p_reason), ''), 'Mise en service de la caisse centrale')
  );

  RETURN v_account;
END;
$$;

-- Enregistrement atomique d'une contribution + 1 entrée caisse + 1 reçu + MAJ campagne + audit
CREATE OR REPLACE FUNCTION public.record_contribution(
  p_chorister_id uuid,
  p_category_id uuid,
  p_campaign_id uuid,
  p_amount_cdf numeric,
  p_payment_method text,
  p_transaction_ref text,
  p_note text,
  p_paid_at timestamptz,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.contributions;
  v_existing_receipt public.receipts;
  v_chorister public.choristers;
  v_category public.contribution_categories;
  v_campaign public.campaigns;
  v_account_id uuid;
  v_actor_name text;
  v_paid_at timestamptz := COALESCE(p_paid_at, now());
  v_contrib public.contributions;
  v_receipt public.receipts;
  v_cash_tx public.cash_transactions;
  v_ref text;
  v_receipt_num text;
  v_label text;
BEGIN
  IF NOT public.is_admin_tresorier() THEN
    RAISE EXCEPTION 'Seul l''administrateur / trésorier peut enregistrer une contribution.';
  END IF;

  IF p_idempotency_key IS NOT NULL AND trim(p_idempotency_key) <> '' THEN
    SELECT * INTO v_existing FROM public.contributions WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      SELECT * INTO v_existing_receipt FROM public.receipts WHERE contribution_id = v_existing.id;
      RETURN jsonb_build_object(
        'contribution', to_jsonb(v_existing),
        'receipt', to_jsonb(v_existing_receipt),
        'deduplicated', true
      );
    END IF;
  END IF;

  IF p_amount_cdf IS NULL OR p_amount_cdf <= 0 THEN
    RAISE EXCEPTION 'Le montant de la contribution doit être strictement supérieur à 0 CDF.';
  END IF;

  PERFORM public.assert_period_open(v_paid_at);

  SELECT * INTO v_chorister FROM public.choristers WHERE id = p_chorister_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Choriste introuvable.';
  END IF;

  SELECT * INTO v_category FROM public.contribution_categories WHERE id = p_category_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Catégorie de cotisation introuvable.';
  END IF;

  IF p_campaign_id IS NOT NULL THEN
    SELECT * INTO v_campaign FROM public.campaigns WHERE id = p_campaign_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Campagne introuvable.';
    END IF;
    IF v_campaign.status NOT IN ('active', 'preparation') THEN
      RAISE EXCEPTION 'Cette campagne est clôturée ou archivée.';
    END IF;
    IF v_campaign.status = 'preparation' AND NOT v_campaign.allow_advance_payment THEN
      RAISE EXCEPTION 'Les paiements anticipés ne sont pas autorisés pour cette campagne en préparation.';
    END IF;
  END IF;

  SELECT id INTO v_account_id FROM public.cash_accounts WHERE code = 'CAISSE_CENTRALE' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Caisse centrale non initialisée.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid();

  v_ref := public.gen_reference('CTR');
  v_receipt_num := public.gen_reference('REC');

  INSERT INTO public.contributions (
    reference, idempotency_key, chorister_id, category_id, campaign_id,
    amount_cdf, paid_at, payment_method, transaction_ref, recorded_by, note, status
  )
  VALUES (
    v_ref, NULLIF(trim(p_idempotency_key), ''), p_chorister_id, p_category_id, p_campaign_id,
    round(p_amount_cdf, 2), v_paid_at, p_payment_method, NULLIF(trim(p_transaction_ref), ''),
    auth.uid(), NULLIF(trim(p_note), ''), 'validee'
  )
  RETURNING * INTO v_contrib;

  IF p_campaign_id IS NOT NULL THEN
    INSERT INTO public.campaign_participants (campaign_id, chorister_id, expected_amount, paid_amount)
    VALUES (p_campaign_id, p_chorister_id, v_campaign.default_expected_amount, round(p_amount_cdf, 2))
    ON CONFLICT (campaign_id, chorister_id)
    DO UPDATE SET paid_amount = public.campaign_participants.paid_amount + round(p_amount_cdf, 2);
  END IF;

  v_label := 'Contribution ' || v_chorister.nom || ' ' || v_chorister.prenom || ' — ' || v_category.name;
  IF v_campaign.id IS NOT NULL THEN
    v_label := v_label || ' (' || v_campaign.name || ')';
  END IF;

  INSERT INTO public.cash_transactions (
    cash_account_id, reference, idempotency_key, direction, source_type,
    contribution_id, amount_cdf, label, payment_method, occurred_at, recorded_by, status
  )
  VALUES (
    v_account_id, public.gen_reference('MVT'),
    CASE WHEN p_idempotency_key IS NOT NULL AND trim(p_idempotency_key) <> '' THEN 'mvt-' || p_idempotency_key ELSE NULL END,
    'entree', 'contribution', v_contrib.id, round(p_amount_cdf, 2), v_label,
    p_payment_method, v_paid_at, auth.uid(), 'valide'
  )
  RETURNING * INTO v_cash_tx;

  INSERT INTO public.receipts (
    receipt_number, contribution_id, chorister_id, amount_cdf, issued_by, issued_at
  )
  VALUES (
    v_receipt_num, v_contrib.id, p_chorister_id, round(p_amount_cdf, 2), auth.uid(), now()
  )
  RETURNING * INTO v_receipt;

  INSERT INTO public.audit_logs (actor_id, actor_name, action, entity_table, entity_id, new_values)
  VALUES (
    auth.uid(),
    COALESCE(v_actor_name, 'Trésorier'),
    'CONTRIBUTION_ENREGISTREE',
    'contributions',
    v_contrib.id,
    jsonb_build_object(
      'reference', v_contrib.reference,
      'receipt_number', v_receipt.receipt_number,
      'amount_cdf', v_contrib.amount_cdf,
      'chorister_id', v_contrib.chorister_id,
      'cash_transaction_id', v_cash_tx.id
    )
  );

  RETURN jsonb_build_object(
    'contribution', to_jsonb(v_contrib),
    'receipt', to_jsonb(v_receipt),
    'cash_transaction', to_jsonb(v_cash_tx),
    'deduplicated', false
  );
END;
$$;

-- Enregistrement atomique d'une autre recette (don, offrande, concert, exceptionnelle)
CREATE OR REPLACE FUNCTION public.record_other_receipt(
  p_kind text,
  p_label text,
  p_amount_cdf numeric,
  p_payment_method text,
  p_occurred_at timestamptz,
  p_idempotency_key text
)
RETURNS public.cash_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.cash_transactions;
  v_account_id uuid;
  v_actor_name text;
  v_tx public.cash_transactions;
  v_occurred timestamptz := COALESCE(p_occurred_at, now());
BEGIN
  IF NOT public.is_admin_tresorier() THEN
    RAISE EXCEPTION 'Action réservée à l''administrateur / trésorier.';
  END IF;

  IF p_idempotency_key IS NOT NULL AND trim(p_idempotency_key) <> '' THEN
    SELECT * INTO v_existing FROM public.cash_transactions WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  IF p_amount_cdf IS NULL OR p_amount_cdf <= 0 THEN
    RAISE EXCEPTION 'Le montant doit être supérieur à 0 CDF.';
  END IF;

  PERFORM public.assert_period_open(v_occurred);

  SELECT id INTO v_account_id FROM public.cash_accounts WHERE code = 'CAISSE_CENTRALE' FOR UPDATE;
  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid();

  INSERT INTO public.cash_transactions (
    cash_account_id, reference, idempotency_key, direction, source_type,
    other_receipt_kind, amount_cdf, label, payment_method, occurred_at, recorded_by, status
  )
  VALUES (
    v_account_id, public.gen_reference('REC-AUT'), NULLIF(trim(p_idempotency_key), ''),
    'entree', 'autre_recette', p_kind, round(p_amount_cdf, 2), trim(p_label),
    p_payment_method, v_occurred, auth.uid(), 'valide'
  )
  RETURNING * INTO v_tx;

  INSERT INTO public.audit_logs (actor_id, actor_name, action, entity_table, entity_id, new_values)
  VALUES (
    auth.uid(),
    COALESCE(v_actor_name, 'Trésorier'),
    'AUTRE_RECETTE_ENREGISTREE',
    'cash_transactions',
    v_tx.id,
    jsonb_build_object('reference', v_tx.reference, 'kind', p_kind, 'amount_cdf', v_tx.amount_cdf, 'label', v_tx.label)
  );

  RETURN v_tx;
END;
$$;

-- Enregistrement atomique d'une dépense + vérification du solde disponible + 1 sortie caisse + audit
CREATE OR REPLACE FUNCTION public.record_expense(
  p_category_id uuid,
  p_motif text,
  p_amount_cdf numeric,
  p_beneficiary text,
  p_payment_method text,
  p_expense_date timestamptz,
  p_attachment_path text,
  p_note text,
  p_is_exceptional_overdraft boolean,
  p_overdraft_justification text,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.expenses;
  v_account public.cash_accounts;
  v_current_balance numeric(14,2);
  v_actor_name text;
  v_expense public.expenses;
  v_cash_tx public.cash_transactions;
  v_date timestamptz := COALESCE(p_expense_date, now());
BEGIN
  IF NOT public.is_admin_tresorier() THEN
    RAISE EXCEPTION 'Seul l''administrateur / trésorier peut enregistrer une dépense.';
  END IF;

  IF p_idempotency_key IS NOT NULL AND trim(p_idempotency_key) <> '' THEN
    SELECT * INTO v_existing FROM public.expenses WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object('expense', to_jsonb(v_existing), 'deduplicated', true);
    END IF;
  END IF;

  IF p_amount_cdf IS NULL OR p_amount_cdf <= 0 THEN
    RAISE EXCEPTION 'Le montant de la dépense doit être supérieur à 0 CDF.';
  END IF;

  PERFORM public.assert_period_open(v_date);

  SELECT * INTO v_account FROM public.cash_accounts WHERE code = 'CAISSE_CENTRALE' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Caisse centrale introuvable.';
  END IF;

  SELECT (
    v_account.initial_balance_cdf
    + COALESCE(SUM(CASE WHEN direction = 'entree' THEN amount_cdf ELSE 0 END), 0)
    - COALESCE(SUM(CASE WHEN direction = 'sortie' THEN amount_cdf ELSE 0 END), 0)
  )::numeric(14,2)
  INTO v_current_balance
  FROM public.cash_transactions
  WHERE cash_account_id = v_account.id;

  IF round(p_amount_cdf, 2) > v_current_balance THEN
    IF NOT COALESCE(p_is_exceptional_overdraft, false) OR trim(COALESCE(p_overdraft_justification, '')) = '' THEN
      RAISE EXCEPTION 'Solde insuffisant (% CDF disponible). Une dépense supérieure au solde exige une autorisation exceptionnelle justifiée.', v_current_balance;
    END IF;
  END IF;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid();

  INSERT INTO public.expenses (
    reference, idempotency_key, expense_date, category_id, motif, amount_cdf,
    beneficiary, payment_method, attachment_path, note,
    is_exceptional_overdraft, overdraft_justification, recorded_by, status
  )
  VALUES (
    public.gen_reference('DEP'), NULLIF(trim(p_idempotency_key), ''), v_date,
    p_category_id, trim(p_motif), round(p_amount_cdf, 2), trim(p_beneficiary),
    p_payment_method, NULLIF(trim(p_attachment_path), ''), NULLIF(trim(p_note), ''),
    COALESCE(p_is_exceptional_overdraft, false), NULLIF(trim(p_overdraft_justification), ''),
    auth.uid(), 'validee'
  )
  RETURNING * INTO v_expense;

  INSERT INTO public.cash_transactions (
    cash_account_id, reference, idempotency_key, direction, source_type,
    expense_id, amount_cdf, label, payment_method, occurred_at, recorded_by, status
  )
  VALUES (
    v_account.id, public.gen_reference('MVT'),
    CASE WHEN p_idempotency_key IS NOT NULL AND trim(p_idempotency_key) <> '' THEN 'mvt-' || p_idempotency_key ELSE NULL END,
    'sortie', 'depense', v_expense.id, round(p_amount_cdf, 2),
    'Dépense — ' || trim(p_motif) || ' (' || trim(p_beneficiary) || ')',
    p_payment_method, v_date, auth.uid(), 'valide'
  )
  RETURNING * INTO v_cash_tx;

  INSERT INTO public.audit_logs (actor_id, actor_name, action, entity_table, entity_id, new_values, reason)
  VALUES (
    auth.uid(),
    COALESCE(v_actor_name, 'Trésorier'),
    CASE WHEN COALESCE(p_is_exceptional_overdraft, false) THEN 'DEPENSE_EXCEPTIONNELLE_ENREGISTREE' ELSE 'DEPENSE_ENREGISTREE' END,
    'expenses',
    v_expense.id,
    jsonb_build_object('reference', v_expense.reference, 'amount_cdf', v_expense.amount_cdf, 'beneficiary', v_expense.beneficiary),
    NULLIF(trim(p_overdraft_justification), '')
  );

  RETURN jsonb_build_object(
    'expense', to_jsonb(v_expense),
    'cash_transaction', to_jsonb(v_cash_tx),
    'deduplicated', false
  );
END;
$$;

-- Annulation traçable (écriture inverse) d'une contribution
CREATE OR REPLACE FUNCTION public.cancel_contribution(
  p_contribution_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_contrib public.contributions;
  v_orig_tx public.cash_transactions;
  v_rev_tx public.cash_transactions;
  v_actor_name text;
BEGIN
  IF NOT public.is_admin_tresorier() THEN
    RAISE EXCEPTION 'Seul l''administrateur / trésorier peut annuler une opération.';
  END IF;
  IF trim(COALESCE(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Un motif d''annulation est obligatoire.';
  END IF;

  SELECT * INTO v_contrib FROM public.contributions WHERE id = p_contribution_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contribution introuvable.';
  END IF;
  IF v_contrib.status = 'annulee' THEN
    RAISE EXCEPTION 'Cette contribution est déjà annulée.';
  END IF;

  PERFORM public.assert_period_open(v_contrib.paid_at);

  SELECT * INTO v_orig_tx FROM public.cash_transactions WHERE contribution_id = v_contrib.id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Écriture de caisse originale introuvable.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid();

  UPDATE public.contributions
  SET status = 'annulee', cancelled_at = now(), cancelled_by = auth.uid(), cancellation_reason = trim(p_reason)
  WHERE id = v_contrib.id
  RETURNING * INTO v_contrib;

  UPDATE public.cash_transactions SET status = 'annule' WHERE id = v_orig_tx.id;

  INSERT INTO public.cash_transactions (
    cash_account_id, reference, direction, source_type, reversed_transaction_id,
    amount_cdf, label, payment_method, occurred_at, recorded_by, status
  )
  VALUES (
    v_orig_tx.cash_account_id, public.gen_reference('ANN'), 'sortie', 'annulation_contribution',
    v_orig_tx.id, v_orig_tx.amount_cdf,
    'Annulation (' || v_contrib.reference || ') : ' || trim(p_reason),
    v_orig_tx.payment_method, now(), auth.uid(), 'valide'
  )
  RETURNING * INTO v_rev_tx;

  IF v_contrib.campaign_id IS NOT NULL THEN
    UPDATE public.campaign_participants
    SET paid_amount = GREATEST(0, paid_amount - v_contrib.amount_cdf)
    WHERE campaign_id = v_contrib.campaign_id AND chorister_id = v_contrib.chorister_id;
  END IF;

  INSERT INTO public.audit_logs (actor_id, actor_name, action, entity_table, entity_id, old_values, new_values, reason)
  VALUES (
    auth.uid(),
    COALESCE(v_actor_name, 'Trésorier'),
    'CONTRIBUTION_ANNULEE',
    'contributions',
    v_contrib.id,
    jsonb_build_object('status', 'validee', 'amount_cdf', v_contrib.amount_cdf),
    jsonb_build_object('status', 'annulee', 'reversal_tx_id', v_rev_tx.id),
    trim(p_reason)
  );

  RETURN jsonb_build_object('contribution', to_jsonb(v_contrib), 'reversal_transaction', to_jsonb(v_rev_tx));
END;
$$;

-- Annulation traçable (écriture inverse) d'une dépense
CREATE OR REPLACE FUNCTION public.cancel_expense(
  p_expense_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expense public.expenses;
  v_orig_tx public.cash_transactions;
  v_rev_tx public.cash_transactions;
  v_actor_name text;
BEGIN
  IF NOT public.is_admin_tresorier() THEN
    RAISE EXCEPTION 'Seul l''administrateur / trésorier peut annuler une dépense.';
  END IF;
  IF trim(COALESCE(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Un motif d''annulation est obligatoire.';
  END IF;

  SELECT * INTO v_expense FROM public.expenses WHERE id = p_expense_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dépense introuvable.';
  END IF;
  IF v_expense.status = 'annulee' THEN
    RAISE EXCEPTION 'Cette dépense est déjà annulée.';
  END IF;

  PERFORM public.assert_period_open(v_expense.expense_date);

  SELECT * INTO v_orig_tx FROM public.cash_transactions WHERE expense_id = v_expense.id FOR UPDATE;
  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid();

  UPDATE public.expenses
  SET status = 'annulee', cancelled_at = now(), cancelled_by = auth.uid(), cancellation_reason = trim(p_reason)
  WHERE id = v_expense.id
  RETURNING * INTO v_expense;

  UPDATE public.cash_transactions SET status = 'annule' WHERE id = v_orig_tx.id;

  INSERT INTO public.cash_transactions (
    cash_account_id, reference, direction, source_type, reversed_transaction_id,
    amount_cdf, label, payment_method, occurred_at, recorded_by, status
  )
  VALUES (
    v_orig_tx.cash_account_id, public.gen_reference('ANN-DEP'), 'entree', 'annulation_depense',
    v_orig_tx.id, v_orig_tx.amount_cdf,
    'Annulation dépense (' || v_expense.reference || ') : ' || trim(p_reason),
    v_orig_tx.payment_method, now(), auth.uid(), 'valide'
  )
  RETURNING * INTO v_rev_tx;

  INSERT INTO public.audit_logs (actor_id, actor_name, action, entity_table, entity_id, old_values, new_values, reason)
  VALUES (
    auth.uid(),
    COALESCE(v_actor_name, 'Trésorier'),
    'DEPENSE_ANNULEE',
    'expenses',
    v_expense.id,
    jsonb_build_object('status', 'validee', 'amount_cdf', v_expense.amount_cdf),
    jsonb_build_object('status', 'annulee', 'reversal_tx_id', v_rev_tx.id),
    trim(p_reason)
  );

  RETURN jsonb_build_object('expense', to_jsonb(v_expense), 'reversal_transaction', to_jsonb(v_rev_tx));
END;
$$;

-- Clôture mensuelle
CREATE OR REPLACE FUNCTION public.close_monthly_period(
  p_year integer,
  p_month integer,
  p_physical_balance numeric,
  p_explanation text
)
RETURNS public.monthly_closures
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account public.cash_accounts;
  v_period_end timestamptz;
  v_entries numeric(14,2);
  v_exits numeric(14,2);
  v_theoretical numeric(14,2);
  v_discrepancy numeric(14,2);
  v_closure public.monthly_closures;
  v_actor_name text;
  v_label text;
BEGIN
  IF NOT public.is_admin_tresorier() THEN
    RAISE EXCEPTION 'Seul l''administrateur / trésorier peut effectuer une clôture mensuelle.';
  END IF;

  v_period_end := (make_date(p_year, p_month, 1) + interval '1 month')::timestamptz;
  v_label := lpad(p_month::text, 2, '0') || '/' || p_year::text;

  SELECT * INTO v_account FROM public.cash_accounts WHERE code = 'CAISSE_CENTRALE';

  SELECT
    COALESCE(SUM(CASE WHEN direction = 'entree' THEN amount_cdf ELSE 0 END), 0)::numeric(14,2),
    COALESCE(SUM(CASE WHEN direction = 'sortie' THEN amount_cdf ELSE 0 END), 0)::numeric(14,2)
  INTO v_entries, v_exits
  FROM public.cash_transactions
  WHERE cash_account_id = v_account.id
    AND occurred_at < v_period_end;

  v_theoretical := round(v_account.initial_balance_cdf + v_entries - v_exits, 2);
  v_discrepancy := round(p_physical_balance - v_theoretical, 2);

  IF v_discrepancy <> 0 AND trim(COALESCE(p_explanation, '')) = '' THEN
    RAISE EXCEPTION 'Un écart de % CDF a été constaté. Une explication écrite est obligatoire.', v_discrepancy;
  END IF;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid();

  INSERT INTO public.monthly_closures (
    period_year, period_month, period_label,
    total_entries_cdf, total_exits_cdf, theoretical_balance_cdf,
    physical_balance_cdf, discrepancy_cdf, explanation, status, closed_by, closed_at
  )
  VALUES (
    p_year, p_month, v_label,
    v_entries, v_exits, v_theoretical,
    round(p_physical_balance, 2), v_discrepancy, NULLIF(trim(p_explanation), ''),
    'verrouillee', auth.uid(), now()
  )
  ON CONFLICT (period_year, period_month) DO UPDATE SET
    total_entries_cdf = EXCLUDED.total_entries_cdf,
    total_exits_cdf = EXCLUDED.total_exits_cdf,
    theoretical_balance_cdf = EXCLUDED.theoretical_balance_cdf,
    physical_balance_cdf = EXCLUDED.physical_balance_cdf,
    discrepancy_cdf = EXCLUDED.discrepancy_cdf,
    explanation = EXCLUDED.explanation,
    status = 'verrouillee',
    closed_by = auth.uid(),
    closed_at = now()
  RETURNING * INTO v_closure;

  INSERT INTO public.audit_logs (actor_id, actor_name, action, entity_table, entity_id, new_values, reason)
  VALUES (
    auth.uid(),
    COALESCE(v_actor_name, 'Administrateur'),
    'CLOTURE_MENSUELLE_VERROUILLEE',
    'monthly_closures',
    v_closure.id,
    jsonb_build_object(
      'period', v_label,
      'theoretical_balance_cdf', v_theoretical,
      'physical_balance_cdf', round(p_physical_balance, 2),
      'discrepancy_cdf', v_discrepancy
    ),
    NULLIF(trim(p_explanation), '')
  );

  RETURN v_closure;
END;
$$;

-- Réouverture traçable d'une période clôturée
CREATE OR REPLACE FUNCTION public.reopen_monthly_period(
  p_closure_id uuid,
  p_reason text
)
RETURNS public.monthly_closures
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_closure public.monthly_closures;
  v_actor_name text;
BEGIN
  IF NOT public.is_admin_tresorier() THEN
    RAISE EXCEPTION 'Seul l''administrateur peut rouvrir une période clôturée.';
  END IF;
  IF trim(COALESCE(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Une justification écrite est obligatoire pour rouvrir une période.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid();

  UPDATE public.monthly_closures
  SET status = 'reouverte', reopened_by = auth.uid(), reopened_at = now(), reopen_reason = trim(p_reason)
  WHERE id = p_closure_id
  RETURNING * INTO v_closure;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Clôture introuvable.';
  END IF;

  INSERT INTO public.audit_logs (actor_id, actor_name, action, entity_table, entity_id, new_values, reason)
  VALUES (
    auth.uid(),
    COALESCE(v_actor_name, 'Administrateur'),
    'CLOTURE_MENSUELLE_REOUVERTE',
    'monthly_closures',
    v_closure.id,
    jsonb_build_object('period', v_closure.period_label, 'status', 'reouverte'),
    trim(p_reason)
  );

  RETURN v_closure;
END;
$$;

-- Trace le lancement du partage WhatsApp (sans prétendre à une confirmation de lecture/livraison)
CREATE OR REPLACE FUNCTION public.mark_whatsapp_prepared(p_receipt_id uuid)
RETURNS public.receipts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_receipt public.receipts;
  v_actor_name text;
BEGIN
  IF NOT public.is_authorized_member() THEN
    RAISE EXCEPTION 'Accès non autorisé.';
  END IF;

  UPDATE public.receipts
  SET
    whatsapp_prepared_at = now(),
    whatsapp_launched_count = whatsapp_launched_count + 1
  WHERE id = p_receipt_id
  RETURNING * INTO v_receipt;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reçu introuvable.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid();

  INSERT INTO public.audit_logs (actor_id, actor_name, action, entity_table, entity_id, new_values, reason)
  VALUES (
    auth.uid(),
    COALESCE(v_actor_name, 'Utilisateur'),
    'PARTAGE_WHATSAPP_PREPARE',
    'receipts',
    v_receipt.id,
    jsonb_build_object('receipt_number', v_receipt.receipt_number, 'launch_count', v_receipt.whatsapp_launched_count),
    'Message WhatsApp prérempli préparé pour envoi manuel'
  );

  RETURN v_receipt;
END;
$$;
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
-- ============================================================================
-- CHORALE ANUARITE — MIGRATION 004 : DONNÉES INITIALES & PROVISIONING 4 COMPTES
-- ============================================================================

-- Caisse centrale unique
INSERT INTO public.cash_accounts (code, name, initial_balance_cdf, initial_balance_locked)
VALUES ('CAISSE_CENTRALE', 'Caisse Centrale — Chorale Anuarite', 0, false)
ON CONFLICT (code) DO NOTHING;

-- Paramètres généraux par défaut
INSERT INTO public.app_settings (key, choir_name, parish_name, currency)
VALUES ('default', 'Chorale Anuarite', 'Paroisse', 'CDF')
ON CONFLICT (key) DO NOTHING;

-- Catégories initiales de cotisations
INSERT INTO public.contribution_categories (name, description, nature, indicative_amount, allow_partial, status)
VALUES
  ('Cotisation mensuelle', 'Cotisation ordinaire mensuelle des membres de la chorale', 'mensuelle', 5000, true, 'actif'),
  ('Cotisation décès', 'Assistance solidarité en cas de deuil d''un choriste ou proche', 'deces', NULL, true, 'actif'),
  ('Cotisation mariage', 'Soutien fraternel pour le mariage d''un membre', 'mariage', NULL, true, 'actif'),
  ('Cotisation anniversaire', 'Participation aux célébrations d''anniversaire', 'anniversaire', NULL, true, 'actif'),
  ('Cotisation concert', 'Préparation et organisation des concerts de la chorale', 'concert', NULL, true, 'actif'),
  ('Cotisation déplacement', 'Frais de transport et sorties chorales', 'deplacement', NULL, true, 'actif'),
  ('Cotisation événementielle', 'Événements paroissiaux et fêtes liturgiques', 'evenementielle', NULL, true, 'actif')
ON CONFLICT (name) DO NOTHING;

-- Catégories initiales de dépenses
INSERT INTO public.expense_categories (name, description, status)
VALUES
  ('Transport', 'Déplacements des choristes et matériel', 'actif'),
  ('Restauration', 'Collation et repas lors des répétitions ou prestations', 'actif'),
  ('Matériel', 'Partitions, instruments, tenues et sonorisation', 'actif'),
  ('Location', 'Location de salle, matériel ou véhicules', 'actif'),
  ('Événement', 'Organisation de concerts et célébrations', 'actif'),
  ('Assistance', 'Soutien social et entraide envers les membres', 'actif'),
  ('Communication', 'Impression, affiches et crédits de communication', 'actif'),
  ('Autres', 'Autres dépenses exceptionnelles justifiées', 'actif')
ON CONFLICT (name) DO NOTHING;

-- Attribution automatique sécurisée du profil lors de la création d'un compte Auth :
--   - Le 1er compte créé devient automatiquement Administrateur / Trésorier (slot 1)
--   - Les comptes 2, 3 et 4 deviennent automatiquement Lecteurs (slots 2 à 4)
--   - Tout 5e compte est bloqué au niveau PostgreSQL
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
  v_role text;
  v_slot smallint;
  v_full_name text;
BEGIN
  PERFORM pg_advisory_xact_lock(9842103);

  SELECT count(*) INTO v_count FROM public.profiles;
  IF v_count >= 4 THEN
    RAISE EXCEPTION 'Limite maximale de 4 comptes utilisateurs atteinte pour Chorale Anuarite.';
  END IF;

  IF v_count = 0 THEN
    v_role := 'admin_tresorier';
    v_slot := 1;
  ELSE
    v_role := 'lecteur';
    SELECT min(s)::smallint INTO v_slot
    FROM generate_series(2, 4) AS s
    WHERE NOT EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.account_slot = s
    );

    IF v_slot IS NULL THEN
      RAISE EXCEPTION 'Aucun emplacement lecteur disponible (maximum 3 lecteurs).';
    END IF;
  END IF;

  v_full_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    split_part(COALESCE(NEW.email, 'Membre'), '@', 1)
  );

  INSERT INTO public.profiles (id, email, full_name, role, account_slot, is_active)
  VALUES (NEW.id, lower(trim(NEW.email)), v_full_name, v_role, v_slot, true)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_chorale ON auth.users;
CREATE TRIGGER on_auth_user_created_chorale
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- Fonction complémentaire de provisioning manuel depuis le SQL Editor Supabase
CREATE OR REPLACE FUNCTION public.provision_chorale_account(
  p_email text,
  p_full_name text,
  p_role text,
  p_account_slot smallint
)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_user_id uuid;
  v_profile public.profiles;
BEGIN
  SELECT id INTO v_user_id FROM auth.users WHERE lower(email) = lower(trim(p_email)) LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aucun compte Supabase Auth trouvé pour %.', p_email;
  END IF;

  INSERT INTO public.profiles (id, email, full_name, role, account_slot, is_active)
  VALUES (v_user_id, lower(trim(p_email)), trim(p_full_name), p_role, p_account_slot, true)
  ON CONFLICT (id) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    role = EXCLUDED.role,
    account_slot = EXCLUDED.account_slot,
    is_active = true
  RETURNING * INTO v_profile;

  RETURN v_profile;
END;
$$;

REVOKE ALL ON FUNCTION public.provision_chorale_account(text, text, text, smallint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_profile_limits() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- CHORALE ANUARITE — MULTI-UTILISATEUR ILLIMITÉ, SUPPRESSION & RÉINITIALISATION
-- ============================================================================
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_account_slot_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_account_slot_check CHECK (account_slot >= 1);
DROP INDEX IF EXISTS public.idx_profiles_single_admin;

CREATE OR REPLACE FUNCTION public.enforce_profile_limits()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.account_slot IS NULL OR NEW.account_slot < 1 THEN
    NEW.account_slot := 1;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_has_admin boolean;
  v_next_slot integer;
  v_role text;
  v_full_name text;
BEGIN
  PERFORM pg_advisory_xact_lock(9842103);

  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE role = 'admin_tresorier' AND is_active = true
  ) INTO v_has_admin;

  SELECT COALESCE(MAX(account_slot), 0) + 1 INTO v_next_slot FROM public.profiles;

  IF NOT v_has_admin THEN
    v_role := 'admin_tresorier';
  ELSE
    v_role := 'lecteur';
  END IF;

  v_full_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    split_part(COALESCE(NEW.email, 'Membre'), '@', 1)
  );

  INSERT INTO public.profiles (id, email, full_name, role, account_slot, is_active)
  VALUES (NEW.id, lower(trim(NEW.email)), v_full_name, v_role, v_next_slot, true)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_profile_limits() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;

UPDATE public.app_settings
SET parish_name = 'Diocèse de Kindu · Paroisse Saint-Esprit Cathédrale · B.P 18 · Chorale Bienheureuse Anuarite'
WHERE key = 'default' AND parish_name = 'Paroisse';

CREATE OR REPLACE FUNCTION public.admin_update_user_access(
  p_target_user_id uuid,
  p_role text,
  p_is_active boolean
)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target public.profiles;
  v_other_admins integer;
  v_actor_name text;
BEGIN
  IF NOT public.is_admin_tresorier() THEN
    RAISE EXCEPTION 'Action réservée à l''administrateur / trésorier.';
  END IF;

  IF p_role NOT IN ('admin_tresorier', 'lecteur') THEN
    RAISE EXCEPTION 'Rôle invalide.';
  END IF;

  SELECT * INTO v_target FROM public.profiles WHERE id = p_target_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Utilisateur introuvable.';
  END IF;

  IF v_target.role = 'admin_tresorier' AND (p_role <> 'admin_tresorier' OR NOT p_is_active) THEN
    SELECT count(*) INTO v_other_admins
    FROM public.profiles
    WHERE id <> p_target_user_id AND role = 'admin_tresorier' AND is_active = true;

    IF v_other_admins = 0 THEN
      RAISE EXCEPTION 'Impossible : il doit rester au moins un administrateur actif.';
    END IF;
  END IF;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid();

  UPDATE public.profiles
  SET role = p_role, is_active = p_is_active
  WHERE id = p_target_user_id
  RETURNING * INTO v_target;

  INSERT INTO public.audit_logs (actor_id, actor_name, action, entity_table, entity_id, new_values)
  VALUES (
    auth.uid(),
    COALESCE(v_actor_name, 'Administrateur'),
    'UTILISATEUR_MODIFIE',
    'profiles',
    v_target.id,
    jsonb_build_object('email', v_target.email, 'role', p_role, 'is_active', p_is_active)
  );

  RETURN v_target;
END;
$$;

DROP POLICY IF EXISTS "choristers_delete_admin" ON public.choristers;
CREATE POLICY "choristers_delete_admin" ON public.choristers
  FOR DELETE TO authenticated
  USING (public.is_admin_tresorier());

DROP POLICY IF EXISTS "contrib_cat_delete_admin" ON public.contribution_categories;
CREATE POLICY "contrib_cat_delete_admin" ON public.contribution_categories
  FOR DELETE TO authenticated
  USING (public.is_admin_tresorier());

DROP POLICY IF EXISTS "campaigns_delete_admin" ON public.campaigns;
CREATE POLICY "campaigns_delete_admin" ON public.campaigns
  FOR DELETE TO authenticated
  USING (public.is_admin_tresorier());

CREATE OR REPLACE FUNCTION public.delete_chorister(p_chorister_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_chorister public.choristers;
  v_actor_name text;
  v_tx_ids uuid[];
BEGIN
  IF NOT public.is_admin_tresorier() THEN
    RAISE EXCEPTION 'Seul l''administrateur / trésorier peut supprimer un choriste.';
  END IF;

  SELECT * INTO v_chorister FROM public.choristers WHERE id = p_chorister_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Choriste introuvable.';
  END IF;

  SELECT COALESCE(array_agg(ct.id), ARRAY[]::uuid[])
  INTO v_tx_ids
  FROM public.cash_transactions ct
  JOIN public.contributions c ON ct.contribution_id = c.id
  WHERE c.chorister_id = p_chorister_id;

  DELETE FROM public.receipts
  WHERE chorister_id = p_chorister_id
     OR contribution_id IN (SELECT id FROM public.contributions WHERE chorister_id = p_chorister_id);

  IF array_length(v_tx_ids, 1) IS NOT NULL THEN
    DELETE FROM public.cash_transactions WHERE reversed_transaction_id = ANY(v_tx_ids);
    DELETE FROM public.cash_transactions WHERE id = ANY(v_tx_ids);
  END IF;

  DELETE FROM public.contributions WHERE chorister_id = p_chorister_id;
  DELETE FROM public.campaign_participants WHERE chorister_id = p_chorister_id;
  DELETE FROM public.choristers WHERE id = p_chorister_id;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid();

  INSERT INTO public.audit_logs (actor_id, actor_name, action, entity_table, entity_id, old_values)
  VALUES (
    auth.uid(),
    COALESCE(v_actor_name, 'Administrateur'),
    'CHORISTE_SUPPRIME',
    'choristers',
    p_chorister_id,
    jsonb_build_object(
      'nom', v_chorister.nom,
      'postnom', v_chorister.postnom,
      'prenom', v_chorister.prenom,
      'whatsapp_number', v_chorister.whatsapp_number
    )
  );

  RETURN jsonb_build_object('deleted', true, 'id', p_chorister_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_contribution(p_contribution_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_contrib public.contributions;
  v_orig_tx_id uuid;
  v_actor_name text;
BEGIN
  IF NOT public.is_admin_tresorier() THEN
    RAISE EXCEPTION 'Seul l''administrateur / trésorier peut supprimer une cotisation.';
  END IF;

  SELECT * INTO v_contrib FROM public.contributions WHERE id = p_contribution_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contribution introuvable.';
  END IF;

  PERFORM public.assert_period_open(v_contrib.paid_at);

  DELETE FROM public.receipts WHERE contribution_id = p_contribution_id;

  IF v_contrib.campaign_id IS NOT NULL AND v_contrib.status = 'validee' THEN
    UPDATE public.campaign_participants
    SET paid_amount = GREATEST(0, paid_amount - v_contrib.amount_cdf)
    WHERE campaign_id = v_contrib.campaign_id AND chorister_id = v_contrib.chorister_id;
  END IF;

  SELECT id INTO v_orig_tx_id
  FROM public.cash_transactions
  WHERE contribution_id = p_contribution_id
  FOR UPDATE;

  IF v_orig_tx_id IS NOT NULL THEN
    DELETE FROM public.cash_transactions WHERE reversed_transaction_id = v_orig_tx_id;
    DELETE FROM public.cash_transactions WHERE id = v_orig_tx_id;
  END IF;

  DELETE FROM public.contributions WHERE id = p_contribution_id;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid();

  INSERT INTO public.audit_logs (actor_id, actor_name, action, entity_table, entity_id, old_values)
  VALUES (
    auth.uid(),
    COALESCE(v_actor_name, 'Administrateur'),
    'CONTRIBUTION_SUPPRIMEE',
    'contributions',
    p_contribution_id,
    jsonb_build_object(
      'reference', v_contrib.reference,
      'amount_cdf', v_contrib.amount_cdf,
      'chorister_id', v_contrib.chorister_id
    )
  );

  RETURN jsonb_build_object('deleted', true, 'id', p_contribution_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.reset_all_chorale_data(p_confirm text DEFAULT 'REINITIALISER')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_name text;
BEGIN
  IF NOT public.is_admin_tresorier() THEN
    RAISE EXCEPTION 'Action réservée à l''administrateur / trésorier.';
  END IF;

  IF trim(COALESCE(p_confirm, '')) <> 'REINITIALISER' THEN
    RAISE EXCEPTION 'Confirmation invalide pour la réinitialisation.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid();

  DELETE FROM public.receipts;
  UPDATE public.cash_transactions SET reversed_transaction_id = NULL WHERE reversed_transaction_id IS NOT NULL;
  DELETE FROM public.cash_transactions;
  DELETE FROM public.contributions;
  DELETE FROM public.expenses;
  DELETE FROM public.campaign_participants;
  DELETE FROM public.campaigns;
  DELETE FROM public.choristers;
  DELETE FROM public.monthly_closures;
  DELETE FROM public.audit_logs;

  UPDATE public.cash_accounts
  SET
    initial_balance_cdf = 0,
    initial_balance_locked = false,
    initial_balance_set_by = NULL,
    initial_balance_set_at = NULL
  WHERE code = 'CAISSE_CENTRALE';

  INSERT INTO public.audit_logs (actor_id, actor_name, action, entity_table, reason)
  VALUES (
    auth.uid(),
    COALESCE(v_actor_name, 'Administrateur'),
    'DONNEES_REINITIALISEES',
    'system',
    'Suppression complète des données financières et des fiches choristes'
  );

  RETURN jsonb_build_object('reset', true);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_user_access(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_user_access(uuid, text, boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.delete_chorister(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_chorister(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.delete_contribution(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_contribution(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.reset_all_chorale_data(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_all_chorale_data(text) TO authenticated;
