# Documentation Technique — Chorale Anuarite

## 1. Architecture générale
- **Frontend Mobile-First & PWA Installable Android** : React 19, TypeScript, Vite, Tailwind CSS v4, `vite-plugin-pwa`.
- **Backend & Base de données** : Supabase (PostgreSQL managé, Supabase Auth, Row Level Security, Storage privé).
- **Monnaie** : Franc Congolais (`CDF`) exclusivement, sans conversion, stocké en `numeric(14,2)` exact côté PostgreSQL.
- **Fonctionnement** : 100 % en ligne (`useOnlineStatus` bloque toute validation financière en cas de coupure réseau).

## 2. Schéma PostgreSQL (`supabase/migrations/`)
1. `001_schema.sql` : 14 tables normalisées (`profiles`, `choristers`, `contribution_categories`, `campaigns`, `campaign_participants`, `contributions`, `expense_categories`, `expenses`, `cash_accounts`, `cash_transactions`, `receipts`, `audit_logs`, `monthly_closures`, `app_settings`).
2. `002_rpc_functions.sql` : Fonctions atomiques PL/pgSQL (`record_contribution`, `record_other_receipt`, `record_expense`, `cancel_contribution`, `cancel_expense`, `set_initial_cash_balance`, `close_monthly_period`, `reopen_monthly_period`, `get_cash_summary`, `mark_whatsapp_prepared`).
3. `003_rls_and_storage.sql` : Politiques RLS strictes différenciant `admin_tresorier` (slot 1) et les 3 comptes `lecteur` (slots 2 à 4), et bucket privé `chorale-documents`.
4. `004_seed_initial_data.sql` : Caisse centrale unique, catégories initiales, et fonction `provision_chorale_account` réservée au SQL Editor Supabase.

## 3. Intégrité financière & Sécurité
- **Unicité & Anti-doublon** : `idempotency_key` unique sur `contributions`, `expenses`, et `cash_transactions`, plus contrainte `UNIQUE (contribution_id)` et `UNIQUE (expense_id)` garantissant qu'une opération ne produit qu'un seul mouvement de caisse.
- **Solde calculé** : `Solde actuel = Solde initial + Total entrées - Total sorties`, calculé dynamiquement depuis `cash_transactions`.
- **Zéro suppression physique** : Les choristes sont désactivés (`inactif` / `ancien`) ; les contributions et dépenses annulées génèrent une écriture inverse traçable dans `cash_transactions` et `audit_logs`.
- **Clés** : Aucune clé `service_role` n'est intégrée dans le code client. Seule la clé publique `publishable` est utilisée côté navigateur avec RLS activé.
