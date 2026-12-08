-- ============================================================================
-- CHORALE ANUARITE — MIGRATION 005 :
--   1) MULTI-UTILISATEUR ILLIMITÉ & GESTION DES RÔLES
--   2) SUPPRESSION SÉCURISÉE D'UN CHORISTE ET D'UNE COTISATION
--   3) RÉINITIALISATION COMPLÈTE DES DONNÉES
--   4) NETTOYAGE IMMÉDIAT DES DONNÉES EXISTANTES
-- ============================================================================

-- 1. PASSAGE EN MULTI-UTILISATEUR (suppression du plafond de 4 comptes)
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

-- Gestion multi-utilisateur par l'administrateur (promouvoir/rétrograder ou activer/désactiver)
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

-- Autorisations DELETE RLS complémentaires pour l'administrateur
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

-- 2. SUPPRESSION ATOMIQUE D'UN CHORISTE ET DE SES OPÉRATIONS LIÉES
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

-- 3. SUPPRESSION ATOMIQUE D'UNE COTISATION / CONTRIBUTION (avec mise à jour de caisse & campagne)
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

-- 4. RÉINITIALISATION COMPLÈTE DES DONNÉES PAR L'ADMINISTRATEUR (conserve les comptes utilisateurs & paramètres)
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

-- 5. SUPPRESSION IMMÉDIATE DE TOUTES LES DONNÉES EXISTANTES LORS DE L'EXÉCUTION DE CETTE MIGRATION
UPDATE public.app_settings
SET parish_name = 'Diocèse de Kindu · Paroisse Saint-Esprit Cathédrale · B.P 18 · Chorale Bienheureuse Anuarite'
WHERE key = 'default';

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
