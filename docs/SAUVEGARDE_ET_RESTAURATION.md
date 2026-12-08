# Procédure de Sauvegarde et de Restauration — Chorale Anuarite

## 1. Sauvegardes automatiques Supabase
- Activez les sauvegardes quotidiennes (**Database → Backups**) dans votre projet Supabase.
- Pour une sauvegarde manuelle complète avant toute opération majeure :

```bash
pg_dump "$SUPABASE_DB_URL" --format=custom --no-owner --no-privileges -f "backup_chorale_anuarite_$(date +%Y%m%d).dump"
```

## 2. Restauration de la base PostgreSQL
```bash
pg_restore --dbname="$SUPABASE_DB_URL" --clean --if-exists "backup_chorale_anuarite_YYYYMMDD.dump"
```

## 3. Sauvegarde des documents (Reçus PDF & Justificatifs)
Les reçus PDF et justificatifs sont stockés dans le bucket privé `chorale-documents` sur Supabase Storage. Exportez également chaque mois les rapports PDF et Excel depuis l'onglet **Rapports** pour archivage externe.
