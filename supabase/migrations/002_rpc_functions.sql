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
