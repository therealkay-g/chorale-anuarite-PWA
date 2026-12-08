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
