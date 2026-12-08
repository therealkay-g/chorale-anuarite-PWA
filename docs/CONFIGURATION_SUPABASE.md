# Procédure de Configuration Supabase — Chorale Anuarite

## Étape 1 : Déployer le schéma SQL, les fonctions et RLS
1. Connectez-vous à votre tableau de bord Supabase (`https://supabase.com/dashboard`).
2. Ouvrez **SQL Editor** → **New Query**.
3. Copiez l'intégralité du fichier `supabase/schema_complet_chorale_anuarite.sql` et cliquez sur **Run**.

## Étape 2 : Créer les 4 comptes autorisés
1. Dans Supabase, ouvrez **Authentication → Providers → Email** et désactivez l'inscription publique (**Allow new users to sign up** = OFF).
2. Allez dans **Authentication → Users → Add user → Create new user** et créez exactement 4 comptes avec des mots de passe forts (ex. : 1 trésorier + 3 lecteurs).
3. Dans **SQL Editor**, associez leurs rôles (slots 1 à 4) :

```sql
SELECT public.provision_chorale_account('tresorier@chorale-anuarite.org', 'Nom du Trésorier', 'admin_tresorier', 1);
SELECT public.provision_chorale_account('lecteur1@chorale-anuarite.org', 'Responsable Lecture 1', 'lecteur', 2);
SELECT public.provision_chorale_account('lecteur2@chorale-anuarite.org', 'Responsable Lecture 2', 'lecteur', 3);
SELECT public.provision_chorale_account('lecteur3@chorale-anuarite.org', 'Responsable Lecture 3', 'lecteur', 4);
```

## Étape 3 : Mise en service de la caisse
1. Connectez-vous avec le compte Administrateur / Trésorier (slot 1).
2. Ouvrez **Caisse & Dépenses → Définir solde initial** et saisissez le montant de départ en CDF (verrouillé après validation).
