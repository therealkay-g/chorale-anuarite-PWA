import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Database,
  Download,
  FileDown,
  Lock,
  LockOpen,
  Shield,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import { createEphemeralSupabaseClient, formatSupabaseError } from '../lib/supabase';
import { choraleRepo } from '../services/choraleRepository';
import { downloadBlob, generateGeneralReportPDF } from '../services/pdfService';
import type {
  AppSettings,
  AuditLog,
  CashSummary,
  MonthlyClosure,
  Profile,
} from '../types/database';
import {
  CHOIR_PARISH_MENTION,
  DEFAULT_LOGO_ASSET,
  MONTH_NAMES_FR,
  formatCDF,
  formatDateTimeFR,
  resolveParishMention,
} from '../utils/formatters';
import { ConfirmDialog } from './ConfirmDialog';

interface ClosuresAuditSettingsViewProps {
  isAdmin: boolean;
  isOnline: boolean;
  cashSummary: CashSummary | null;
  closures: MonthlyClosure[];
  auditLogs: AuditLog[];
  profiles: Profile[];
  settings: AppSettings | null;
  customLogoUrl: string | null;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export const ClosuresAuditSettingsView: React.FC<ClosuresAuditSettingsViewProps> = ({
  isAdmin,
  isOnline,
  cashSummary,
  closures,
  auditLogs,
  profiles,
  settings,
  customLogoUrl,
  onRefresh,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<'closures' | 'audit' | 'settings'>('closures');

  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [physicalBalance, setPhysicalBalance] = useState(String(cashSummary?.current_balance_cdf ?? 0));
  const [explanation, setExplanation] = useState('');
  const [reopenTarget, setReopenTarget] = useState<MonthlyClosure | null>(null);
  const [busy, setBusy] = useState(false);

  const [parishName, setParishName] = useState(() => resolveParishMention(settings?.parish_name));
  const [showResetDialog, setShowResetDialog] = useState(false);
  const [copiedMigrationSql, setCopiedMigrationSql] = useState(false);
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);

  useEffect(() => {
    setParishName(resolveParishMention(settings?.parish_name));
  }, [settings?.parish_name]);

  const handleCopyMigrationSql = async () => {
    try {
      const res = await fetch('/migration_005_mise_a_jour.sql');
      const sql = await res.text();
      await navigator.clipboard.writeText(sql);
      setCopiedMigrationSql(true);
      onNotify(
        'success',
        'Script SQL copié',
        'Collez-le dans Supabase -> SQL Editor et cliquez sur Run pour vider les données et activer toutes les fonctions.'
      );
      setTimeout(() => setCopiedMigrationSql(false), 4000);
    } catch {
      onNotify('error', 'Copie impossible', 'Utilisez le bouton Télécharger .sql.');
    }
  };

  const handleToggleUserRole = async (p: Profile) => {
    if (!isAdmin || !isOnline) return;
    setUpdatingUserId(p.id);
    try {
      const nextRole = p.role === 'admin_tresorier' ? 'lecteur' : 'admin_tresorier';
      await choraleRepo.updateUserAccess({
        userId: p.id,
        role: nextRole,
        isActive: p.is_active,
      });
      onNotify(
        'success',
        'Rôle mis à jour',
        `${p.full_name} est maintenant ${nextRole === 'admin_tresorier' ? 'Administrateur / Trésorier' : 'Lecteur'}.`
      );
      await onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Modification impossible';
      onNotify(
        'error',
        'Mise à jour impossible',
        msg.includes('Could not find the function')
          ? 'Exécutez d’abord le script SQL de mise à jour ci-dessous dans Supabase.'
          : msg
      );
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleToggleUserActive = async (p: Profile) => {
    if (!isAdmin || !isOnline) return;
    setUpdatingUserId(p.id);
    try {
      await choraleRepo.updateUserAccess({
        userId: p.id,
        role: p.role,
        isActive: !p.is_active,
      });
      onNotify(
        'success',
        p.is_active ? 'Compte désactivé' : 'Compte activé',
        `${p.full_name} a été mis à jour.`
      );
      await onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Modification impossible';
      onNotify(
        'error',
        'Mise à jour impossible',
        msg.includes('Could not find the function')
          ? 'Exécutez d’abord le script SQL de mise à jour ci-dessous dans Supabase.'
          : msg
      );
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleConfirmResetAll = async () => {
    if (!isAdmin || !isOnline) return;
    setBusy(true);
    try {
      await choraleRepo.resetAllData();
      setShowResetDialog(false);
      onNotify(
        'success',
        'Toutes les données ont été supprimées',
        'Les choristes, cotisations, reçus, campagnes, dépenses et clôtures ont été effacés.'
      );
      await onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Réinitialisation impossible';
      onNotify(
        'error',
        'Réinitialisation impossible',
        msg.includes('Could not find the function')
          ? 'Exécutez le script SQL de mise à jour (bouton Copier / Télécharger juste au-dessus) dans Supabase SQL Editor.'
          : msg
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCloseMonth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      onNotify('error', 'Connexion requise', 'Opération impossible hors ligne.');
      return;
    }
    setBusy(true);
    try {
      const closed = await choraleRepo.closeMonthlyPeriod({
        year,
        month,
        physical_balance: Number(physicalBalance),
        explanation,
      });
      onNotify(
        'success',
        `Période ${closed.period_label} clôturée`,
        `Écart constaté : ${formatCDF(closed.discrepancy_cdf)}`
      );
      setExplanation('');
      await onRefresh();
    } catch (err) {
      onNotify('error', 'Clôture refusée', err instanceof Error ? err.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  };

  const handleReopenConfirm = async (reason: string) => {
    if (!reopenTarget || !isOnline) return;
    setBusy(true);
    try {
      await choraleRepo.reopenMonthlyPeriod(reopenTarget.id, reason);
      onNotify('success', 'Période réouverte', `${reopenTarget.period_label} est déverrouillée.`);
      setReopenTarget(null);
      await onRefresh();
    } catch (err) {
      onNotify('error', 'Réouverture refusée', err instanceof Error ? err.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadClosurePdf = async (cl: MonthlyClosure) => {
    const { blob, filename } = await generateGeneralReportPDF({
      title: `Clôture mensuelle ${cl.period_label}`,
      subtitle: `Statut : ${cl.status === 'verrouillee' ? 'Verrouillée' : 'Réouverte'}`,
      summaryLines: [
        ['Total entrées cumulées', formatCDF(cl.total_entries_cdf)],
        ['Total sorties cumulées', formatCDF(cl.total_exits_cdf)],
        ['Solde théorique calculé', formatCDF(cl.theoretical_balance_cdf)],
        ['Solde physique compté', formatCDF(cl.physical_balance_cdf)],
        ['Écart constaté', formatCDF(cl.discrepancy_cdf)],
        ['Explication', cl.explanation || 'Aucun écart signalé'],
      ],
      columns: ['Période', 'Théorique', 'Physique', 'Écart', 'Statut', 'Date clôture'],
      rows: [
        [
          cl.period_label,
          formatCDF(cl.theoretical_balance_cdf),
          formatCDF(cl.physical_balance_cdf),
          formatCDF(cl.discrepancy_cdf),
          cl.status,
          formatDateTimeFR(cl.closed_at),
        ],
      ],
    });
    downloadBlob(blob, filename);
  };

  const handleLogoUpload = async (file: File | undefined) => {
    if (!file || !isAdmin || !isOnline) return;
    setBusy(true);
    try {
      const ext = file.name.split('.').pop() || 'png';
      const path = `branding/logo_chorale_${Date.now()}.${ext}`;
      const uploaded = await choraleRepo.uploadPrivateFile(path, file, file.type || 'image/png');
      if (!uploaded) throw new Error('Échec de l’envoi du logo vers Supabase Storage.');
      await choraleRepo.updateSettings({
        choir_name: 'Chorale Anuarite',
        parish_name: parishName,
        logo_storage_path: uploaded,
      });
      onNotify('success', 'Logo mis à jour', 'Le logo sera utilisé sur l’interface et les reçus PDF.');
      await onRefresh();
    } catch (err) {
      onNotify('error', 'Erreur upload logo', err instanceof Error ? err.message : 'Échec');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !isOnline) return;
    setBusy(true);
    try {
      await choraleRepo.updateSettings({
        choir_name: 'Chorale Anuarite',
        parish_name: parishName,
        logo_storage_path: settings?.logo_storage_path ?? null,
      });
      onNotify('success', 'Paramètres enregistrés');
      await onRefresh();
    } catch (err) {
      onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Échec');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 sm:text-2xl">
            Clôture, Audit &amp; Administration
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Verrouillage mensuel des comptes, traçabilité complète et gestion multi-utilisateurs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-200/70 p-1 w-full sm:w-fit">
          <button
            type="button"
            onClick={() => setSubTab('closures')}
            className={`min-h-[38px] flex-1 sm:flex-initial rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              subTab === 'closures' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Clôtures mensuelles
          </button>
          <button
            type="button"
            onClick={() => setSubTab('audit')}
            className={`min-h-[38px] flex-1 sm:flex-initial rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              subTab === 'audit' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Journal d&apos;audit ({auditLogs.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('settings')}
            className={`min-h-[38px] flex-1 sm:flex-initial rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              subTab === 'settings' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Paramètres &amp; Comptes
          </button>
        </div>
      </div>

      {subTab === 'closures' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {isAdmin && (
            <form
              onSubmit={(e) => void handleCloseMonth(e)}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5"
            >
              <h3 className="font-display text-base font-bold text-slate-900">
                Clôturer et verrouiller un mois
              </h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Mois</label>
                  <select
                    value={month}
                    onChange={(e) => setMonth(Number(e.target.value))}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    {MONTH_NAMES_FR.map((name, idx) => (
                      <option key={name} value={idx + 1}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Année</label>
                  <input
                    type="number"
                    min="2020"
                    max="2100"
                    value={year}
                    onChange={(e) => setYear(Number(e.target.value))}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Solde physique compté en caisse (CDF) *
                </label>
                <input
                  type="number"
                  required
                  min="0"
                  value={physicalBalance}
                  onChange={(e) => setPhysicalBalance(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Solde théorique actuel : {formatCDF(cashSummary?.current_balance_cdf ?? 0)}
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Explication (obligatoire en cas d&apos;écart)
                </label>
                <textarea
                  rows={3}
                  value={explanation}
                  onChange={(e) => setExplanation(e.target.value)}
                  placeholder="Observations de clôture ou justification d'écart..."
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={busy || !isOnline}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-blue-900 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                <Lock className="h-4 w-4" />
                <span>{busy ? 'Clôture en cours...' : 'Clôturer et verrouiller la période'}</span>
              </button>
            </form>
          )}

          <div className={`space-y-3 ${isAdmin ? 'lg:col-span-7' : 'lg:col-span-12'}`}>
            {closures.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
                Aucune clôture mensuelle enregistrée pour le moment.
              </div>
            ) : (
              closures.map((cl) => (
                <div key={cl.id} className="rounded-2xl border border-slate-200 bg-white p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-slate-500">
                        Période {cl.period_label} · {cl.status === 'verrouillee' ? 'Verrouillée' : 'Réouverte'}
                      </p>
                      <h4 className="mt-0.5 font-display text-base font-bold text-slate-900">
                        Théorique : <span className="font-mono">{formatCDF(cl.theoretical_balance_cdf)}</span> · Physique :{' '}
                        <span className="font-mono">{formatCDF(cl.physical_balance_cdf)}</span>
                      </h4>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleDownloadClosurePdf(cl)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-blue-900 hover:bg-blue-50"
                      >
                        <FileDown className="h-3.5 w-3.5" />
                        <span>Rapport PDF</span>
                      </button>
                      {isAdmin && cl.status === 'verrouillee' && (
                        <button
                          type="button"
                          onClick={() => setReopenTarget(cl)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-amber-300 px-2.5 text-xs font-medium text-amber-900 hover:bg-amber-50"
                        >
                          <LockOpen className="h-3.5 w-3.5" />
                          <span>Réouvrir</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-600">
                    <span>
                      Écart :{' '}
                      <strong
                        className={`font-mono ${
                          Number(cl.discrepancy_cdf) === 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {formatCDF(cl.discrepancy_cdf)}
                      </strong>
                    </span>
                    {cl.explanation && <span>Motif : {cl.explanation}</span>}
                    {cl.reopen_reason && (
                      <span className="text-amber-800">Réouverture : {cl.reopen_reason}</span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === 'audit' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="divide-y divide-slate-100 md:hidden">
            {auditLogs.map((log) => (
              <div key={log.id} className="space-y-1 p-4 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold text-blue-900 break-all">
                    {log.action}
                  </span>
                  <span className="shrink-0 text-[11px] text-slate-500">
                    {formatDateTimeFR(log.created_at)}
                  </span>
                </div>
                <p className="font-medium text-slate-900">
                  {log.actor_name} · <span className="font-mono text-slate-500">{log.entity_table}</span>
                </p>
                <p className="break-words text-slate-600">
                  {log.reason || (log.new_values ? JSON.stringify(log.new_values) : '—')}
                </p>
              </div>
            ))}
          </div>

          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Date et heure</th>
                  <th className="px-4 py-3">Utilisateur</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Table</th>
                  <th className="px-4 py-3">Détails / Motif</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 whitespace-nowrap text-slate-600">
                      {formatDateTimeFR(log.created_at)}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">{log.actor_name}</td>
                    <td className="px-4 py-3 font-mono text-[11px] font-semibold text-blue-900">
                      {log.action}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500">{log.entity_table}</td>
                    <td className="px-4 py-3 text-slate-700">
                      {log.reason || (log.new_values ? JSON.stringify(log.new_values) : '—')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'settings' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Gestion multi-utilisateur illimitée */}
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-blue-900" />
              <h3 className="font-display text-base font-bold text-slate-900">
                Multi-utilisateur ({profiles.length} comptes)
              </h3>
            </div>
            <p className="text-xs text-slate-500">
              Plusieurs membres peuvent utiliser l&apos;application simultanément en ligne (Administrateurs/Trésoriers et comptes en lecture seule).
            </p>
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {profiles.map((p) => (
                <div key={p.id} className="flex flex-col gap-2 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-900">
                      {p.full_name} {!p.is_active && <span className="text-red-600">(Désactivé)</span>}
                    </p>
                    <p className="truncate text-slate-500">{p.email}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`font-semibold ${
                        p.role === 'admin_tresorier' ? 'text-blue-900' : 'text-slate-600'
                      }`}
                    >
                      {p.role === 'admin_tresorier' ? 'Admin / Trésorier' : 'Lecture seule'}
                    </span>
                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          disabled={updatingUserId === p.id}
                          onClick={() => void handleToggleUserRole(p)}
                          className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          {p.role === 'admin_tresorier' ? 'Passer Lecteur' : 'Passer Admin'}
                        </button>
                        <button
                          type="button"
                          disabled={updatingUserId === p.id}
                          onClick={() => void handleToggleUserActive(p)}
                          className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          {p.is_active ? 'Désactiver' : 'Réactiver'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {isAdmin && (
              <AdminCreateReaderForm
                isOnline={isOnline}
                onCreated={onRefresh}
                onNotify={onNotify}
              />
            )}
          </div>

          {/* Identité & Logo */}
          <form onSubmit={(e) => void handleSaveSettings(e)} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
            <h3 className="font-display text-base font-bold text-slate-900">
              Identité visuelle — Chorale Anuarite
            </h3>
            <div className="flex items-center gap-4">
              <img
                src={customLogoUrl || DEFAULT_LOGO_ASSET}
                alt="Logo Chorale Anuarite"
                referrerPolicy="no-referrer"
                className={`h-16 w-16 rounded-2xl border border-slate-200 bg-white ${customLogoUrl ? 'object-contain p-1.5' : 'object-cover'}`}
              />
              {isAdmin && (
                <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50">
                  <Upload className="h-4 w-4 text-blue-900" />
                  <span>Importer un logo personnalisé</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => void handleLogoUpload(e.target.files?.[0])}
                  />
                </label>
              )}
            </div>
            <div className="rounded-xl border border-blue-100 bg-blue-50/70 px-3.5 py-2.5 text-xs font-medium text-blue-950">
              {CHOIR_PARISH_MENTION}
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Nom officiel</label>
              <input
                disabled
                value="Chorale Anuarite"
                className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Paroisse / Mention</label>
              <input
                disabled={!isAdmin}
                value={parishName}
                onChange={(e) => setParishName(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-sm disabled:bg-slate-50"
              />
            </div>
            {isAdmin && (
              <button
                type="submit"
                disabled={busy}
                className="min-h-[42px] rounded-xl bg-blue-900 px-4 text-sm font-semibold text-white hover:bg-blue-800"
              >
                Enregistrer les paramètres
              </button>
            )}
          </form>

          {isAdmin && (
            <div className="space-y-4 rounded-2xl border border-red-200 bg-red-50/50 p-5 lg:col-span-2">
              <div className="flex items-start gap-3">
                <Database className="mt-0.5 h-5 w-5 shrink-0 text-blue-900" />
                <div className="min-w-0 flex-1">
                  <h3 className="font-display text-base font-bold text-slate-900">
                    Mise à jour SQL Supabase &amp; Suppression complète des données
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700">
                    Pour activer la suppression de choristes/cotisations, le mode multi-utilisateur illimité et vider immédiatement toutes les données existantes, exécutez le script SQL ci-dessous dans <strong>Supabase → SQL Editor</strong>.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyMigrationSql()}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-900 px-3.5 text-xs font-semibold text-white hover:bg-blue-800"
                    >
                      {copiedMigrationSql ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                      <span>{copiedMigrationSql ? 'Script SQL copié' : 'Copier le script SQL de mise à jour'}</span>
                    </button>
                    <a
                      href="/migration_005_mise_a_jour.sql"
                      download="migration_005_mise_a_jour.sql"
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      <Download className="h-4 w-4" />
                      <span>Télécharger .sql</span>
                    </a>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-3 border-t border-red-200/80 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
                  <div>
                    <p className="text-xs font-bold text-red-950">
                      Réinitialiser toutes les données de l&apos;application
                    </p>
                    <p className="text-xs text-red-800">
                      Supprime tous les choristes, cotisations, reçus, campagnes, dépenses, mouvements de caisse et clôtures (conserve les comptes utilisateurs).
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy || !isOnline}
                  onClick={() => setShowResetDialog(true)}
                  className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-red-700 px-4 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-60"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Supprimer toutes les données</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(reopenTarget)}
        title={`Réouvrir la période ${reopenTarget?.period_label ?? ''} ?`}
        description="La réouverture autorise à nouveau des écritures sur ce mois et sera enregistrée dans le journal d'audit."
        confirmLabel="Réouvrir la période"
        requireReason
        loading={busy}
        onCancel={() => setReopenTarget(null)}
        onConfirm={handleReopenConfirm}
      />

      <ConfirmDialog
        open={showResetDialog}
        title="Supprimer toutes les données de l'application ?"
        description="Cette action effacera définitivement tous les choristes, cotisations, reçus, campagnes, dépenses, mouvements de caisse (solde remis à 0 CDF) et clôtures."
        confirmLabel="Tout supprimer définitivement"
        danger
        loading={busy}
        onCancel={() => setShowResetDialog(false)}
        onConfirm={() => void handleConfirmResetAll()}
      />
    </div>
  );
};

const AdminCreateReaderForm: React.FC<{
  isOnline: boolean;
  onCreated: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}> = ({ isOnline, onCreated, onNotify }) => {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [creating, setCreating] = useState(false);

  const handleCreateReader = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      onNotify('error', 'Connexion requise', 'Impossible de créer un compte hors ligne.');
      return;
    }
    if (password.length < 8) {
      onNotify('error', 'Mot de passe trop court', 'Utilisez au moins 8 caractères.');
      return;
    }

    setCreating(true);
    try {
      const ephemeral = createEphemeralSupabaseClient();
      const { data, error } = await ephemeral.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          data: { full_name: fullName.trim() },
        },
      });
      if (error) {
        throw new Error(formatSupabaseError(error));
      }
      setFullName('');
      setEmail('');
      setPassword('');
      await onCreated();
      onNotify(
        'success',
        'Compte lecteur créé',
        data.session
          ? 'Le compte lecteur est actif et prêt à être utilisé.'
          : 'Un e-mail de confirmation a été envoyé au destinataire avant sa première connexion.'
      );
    } catch (err) {
      onNotify('error', 'Création impossible', err instanceof Error ? err.message : 'Erreur');
    } finally {
      setCreating(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleCreateReader(e)}
      className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4"
    >
      <p className="text-xs font-semibold text-slate-900">
        Créer un compte en lecture seule
      </p>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <input
          type="text"
          required
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          placeholder="Nom complet"
          className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
        />
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Adresse e-mail"
          className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
        />
      </div>
      <div className="flex flex-col gap-2.5 sm:flex-row">
        <input
          type="password"
          required
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Mot de passe (min. 8 caractères)"
          className="min-h-[40px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs"
        />
        <button
          type="submit"
          disabled={creating || !isOnline}
          className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-blue-900 px-4 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
        >
          <UserPlus className="h-3.5 w-3.5" />
          <span>{creating ? 'Création...' : 'Créer lecteur'}</span>
        </button>
      </div>
    </form>
  );
};
