import React, { useMemo, useState } from 'react';
import {
  Edit3,
  FileDown,
  History,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { choraleRepo } from '../services/choraleRepository';
import { downloadBlob, generateChoristerReportPDF } from '../services/pdfService';
import type {
  Campaign,
  CampaignParticipant,
  Chorister,
  ChoristerStatus,
  Contribution,
  ContributionCategory,
  VoicePart,
} from '../types/database';
import {
  CHORISTER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  extractReceipt,
  formatCDF,
  formatDateFR,
  normalizeWhatsAppNumber,
  toLocalDateInputValue,
} from '../utils/formatters';
import { ConfirmDialog } from './ConfirmDialog';

interface ChoristersViewProps {
  isAdmin: boolean;
  isOnline: boolean;
  choristers: Chorister[];
  contributions: Contribution[];
  participants: CampaignParticipant[];
  categories: ContributionCategory[];
  campaigns: Campaign[];
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const VOICE_PARTS: VoicePart[] = ['Soprano', 'Alto', 'Ténor', 'Basse', 'Instrumentiste', 'Autre'];

export const ChoristersView: React.FC<ChoristersViewProps> = ({
  isAdmin,
  isOnline,
  choristers,
  contributions,
  participants,
  categories,
  campaigns,
  onRefresh,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ChoristerStatus>('all');
  const [pupitreFilter, setPupitreFilter] = useState<'all' | VoicePart>('all');

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Chorister | null>(null);
  const [selectedChorister, setSelectedChorister] = useState<Chorister | null>(null);

  // Filtres pour le relevé individuel du choriste sélectionné
  const [filterYear, setFilterYear] = useState<string>('all');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterCampaign, setFilterCampaign] = useState<string>('all');
  const [filterPeriodStart, setFilterPeriodStart] = useState<string>('');
  const [filterPeriodEnd, setFilterPeriodEnd] = useState<string>('');

  // Champs formulaire
  const [nom, setNom] = useState('');
  const [postnom, setPostnom] = useState('');
  const [prenom, setPrenom] = useState('');
  const [telephone, setTelephone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [pupitre, setPupitre] = useState<VoicePart | ''>('');
  const [dateAdhesion, setDateAdhesion] = useState(toLocalDateInputValue());
  const [status, setStatus] = useState<ChoristerStatus>('actif');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Chorister | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filteredChoristers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return choristers.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (pupitreFilter !== 'all' && c.pupitre !== pupitreFilter) return false;
      if (!q) return true;
      const hay = `${c.nom} ${c.postnom} ${c.prenom} ${c.whatsapp_number} ${c.telephone ?? ''} ${c.pupitre ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [choristers, search, statusFilter, pupitreFilter]);

  const openCreateForm = () => {
    setEditing(null);
    setNom('');
    setPostnom('');
    setPrenom('');
    setTelephone('');
    setWhatsapp('+243');
    setPupitre('');
    setDateAdhesion(toLocalDateInputValue());
    setStatus('actif');
    setShowForm(true);
  };

  const openEditForm = (c: Chorister) => {
    setEditing(c);
    setNom(c.nom);
    setPostnom(c.postnom);
    setPrenom(c.prenom);
    setTelephone(c.telephone ?? '');
    setWhatsapp(c.whatsapp_number);
    setPupitre(c.pupitre ?? '');
    setDateAdhesion(c.date_adhesion);
    setStatus(c.status);
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      onNotify('error', 'Connexion requise', 'Impossible de modifier les choristes hors ligne.');
      return;
    }

    const normalizedWa = normalizeWhatsAppNumber(whatsapp);
    if (!normalizedWa) {
      onNotify(
        'error',
        'Numéro WhatsApp obligatoire invalide',
        'Utilisez le format international (ex : +243812345678 ou 0812345678).'
      );
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await choraleRepo.updateChorister(editing.id, {
          nom: nom.trim(),
          postnom: postnom.trim(),
          prenom: prenom.trim(),
          telephone: telephone.trim() || null,
          whatsapp_number: normalizedWa,
          pupitre: pupitre || null,
          date_adhesion: dateAdhesion,
          status,
        });
        onNotify('success', 'Fiche choriste mise à jour', `${nom} ${prenom} a été modifié.`);
      } else {
        await choraleRepo.createChorister({
          nom,
          postnom,
          prenom,
          telephone,
          whatsapp_number: normalizedWa,
          pupitre: pupitre || null,
          date_adhesion: dateAdhesion,
          status,
        });
        onNotify('success', 'Choriste enregistré', `${nom} ${prenom} a été ajouté (${normalizedWa}).`);
      }
      setShowForm(false);
      await onRefresh();
    } catch (err) {
      onNotify('error', 'Erreur d’enregistrement', err instanceof Error ? err.message : 'Échec de l’opération');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !isOnline) return;
    setDeleting(true);
    try {
      await choraleRepo.deleteChorister(deleteTarget.id);
      onNotify(
        'success',
        'Choriste supprimé',
        `${deleteTarget.nom} ${deleteTarget.postnom} ${deleteTarget.prenom} a été supprimé définitivement.`
      );
      if (selectedChorister?.id === deleteTarget.id) {
        setSelectedChorister(null);
      }
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Suppression impossible';
      onNotify(
        'error',
        'Suppression impossible',
        msg.includes('Could not find the function')
          ? 'Exécutez d’abord le script SQL de mise à jour dans Paramètres -> Mise à jour SQL.'
          : msg
      );
    } finally {
      setDeleting(false);
    }
  };

  const selectedData = useMemo(() => {
    if (!selectedChorister) return null;
    const allContribs = contributions.filter((c) => c.chorister_id === selectedChorister.id);
    const filtered = allContribs.filter((c) => {
      const dt = new Date(c.paid_at);
      if (filterYear !== 'all' && String(dt.getFullYear()) !== filterYear) return false;
      if (filterCategory !== 'all' && c.category_id !== filterCategory) return false;
      if (filterCampaign !== 'all' && c.campaign_id !== filterCampaign) return false;
      if (filterPeriodStart && dt < new Date(filterPeriodStart)) return false;
      if (filterPeriodEnd) {
        const end = new Date(filterPeriodEnd);
        end.setHours(23, 59, 59, 999);
        if (dt > end) return false;
      }
      return true;
    });
    const parts = participants.filter((p) => p.chorister_id === selectedChorister.id);
    const totalValid = filtered
      .filter((c) => c.status === 'validee')
      .reduce((acc, c) => acc + Number(c.amount_cdf), 0);
    const totalRemaining = parts.reduce(
      (acc, p) => acc + Math.max(0, Number(p.expected_amount) - Number(p.paid_amount)),
      0
    );
    return { filtered, parts, totalValid, totalRemaining };
  }, [
    selectedChorister,
    contributions,
    participants,
    filterYear,
    filterCategory,
    filterCampaign,
    filterPeriodStart,
    filterPeriodEnd,
  ]);

  const handleDownloadIndividualPdf = async () => {
    if (!selectedChorister || !selectedData) return;
    const summaryParts: string[] = [];
    if (filterYear !== 'all') summaryParts.push(`Année ${filterYear}`);
    if (filterCategory !== 'all') {
      summaryParts.push(categories.find((c) => c.id === filterCategory)?.name ?? 'Catégorie');
    }
    if (filterCampaign !== 'all') {
      summaryParts.push(campaigns.find((c) => c.id === filterCampaign)?.name ?? 'Campagne');
    }
    if (filterPeriodStart || filterPeriodEnd) {
      summaryParts.push(`${filterPeriodStart || '...'} au ${filterPeriodEnd || '...'}`);
    }

    const { blob, filename } = await generateChoristerReportPDF({
      chorister: selectedChorister,
      contributions: selectedData.filtered,
      participations: selectedData.parts,
      filterSummary: summaryParts.length > 0 ? summaryParts.join(' · ') : 'Historique complet',
    });
    downloadBlob(blob, filename);
    onNotify('success', 'Rapport individuel PDF généré', filename);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 sm:text-2xl">
            Gestion des choristes
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Fiches membres, numéro WhatsApp international obligatoire et historique financier individuel.
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Ajouter un choriste</span>
          </button>
        )}
      </div>

      {/* Barre de recherche et filtres */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par nom, postnom, prénom ou numéro WhatsApp..."
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 text-sm text-slate-900 focus:border-blue-900 focus:bg-white focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | ChoristerStatus)}
            className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700"
          >
            <option value="all">Tous les statuts</option>
            <option value="actif">Actifs</option>
            <option value="inactif">Inactifs</option>
            <option value="ancien">Anciens</option>
          </select>
          <select
            value={pupitreFilter}
            onChange={(e) => setPupitreFilter(e.target.value as 'all' | VoicePart)}
            className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700"
          >
            <option value="all">Tous les pupitres</option>
            {VOICE_PARTS.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Liste des choristes */}
      {filteredChoristers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-sm font-medium text-slate-700">
            Aucun choriste trouvé pour ces critères.
          </p>
          {isAdmin && choristers.length === 0 && (
            <button
              type="button"
              onClick={openCreateForm}
              className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-900 px-4 py-2 text-sm font-semibold text-white"
            >
              <Plus className="h-4 w-4" />
              <span>Enregistrer le premier choriste</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Cartes mobiles Android (zéro débordement horizontal) */}
          <div className="space-y-3 md:hidden">
            {filteredChoristers.map((c) => {
              const total = contributions
                .filter((ct) => ct.chorister_id === c.id && ct.status === 'validee')
                .reduce((s, ct) => s + Number(ct.amount_cdf), 0);
              return (
                <div key={c.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">
                        {c.nom} {c.postnom} {c.prenom}
                      </p>
                      <p className="mt-0.5 font-mono text-xs text-slate-600">{c.whatsapp_number}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {c.pupitre || 'Pupitre non défini'} · {CHORISTER_STATUS_LABELS[c.status]}
                      </p>
                    </div>
                    <p className="shrink-0 font-mono text-sm font-bold text-slate-900 tabular-nums">
                      {formatCDF(total)}
                    </p>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => setSelectedChorister(c)}
                      className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <History className="h-3.5 w-3.5" />
                      <span>Historique</span>
                    </button>
                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditForm(c)}
                          className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-medium text-blue-900 hover:bg-blue-50"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>Modifier</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(c)}
                          className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-red-200 px-3 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Supprimer</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Tableau Desktop / Tablette */}
          <div className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3.5">Nom complet</th>
                    <th className="px-4 py-3.5">WhatsApp</th>
                    <th className="px-4 py-3.5">Pupitre</th>
                    <th className="px-4 py-3.5">Statut</th>
                    <th className="px-4 py-3.5 text-right">Total contribué</th>
                    <th className="px-4 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredChoristers.map((c) => {
                    const total = contributions
                      .filter((ct) => ct.chorister_id === c.id && ct.status === 'validee')
                      .reduce((s, ct) => s + Number(ct.amount_cdf), 0);
                    return (
                      <tr key={c.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3.5">
                          <p className="font-semibold text-slate-900">
                            {c.nom} {c.postnom} {c.prenom}
                          </p>
                          <p className="text-xs text-slate-500">
                            Adhésion : {formatDateFR(c.date_adhesion)}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 font-mono text-xs text-slate-700">
                          {c.whatsapp_number}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-700">
                          {c.pupitre || '—'}
                        </td>
                        <td className="px-4 py-3.5 text-xs">
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              c.status === 'actif'
                                ? 'text-emerald-700'
                                : c.status === 'inactif'
                                  ? 'text-amber-700'
                                  : 'text-slate-500'
                            }`}
                          >
                            {c.status === 'actif' ? (
                              <UserCheck className="h-3.5 w-3.5" />
                            ) : (
                              <UserX className="h-3.5 w-3.5" />
                            )}
                            {CHORISTER_STATUS_LABELS[c.status]}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-sm font-semibold text-slate-900 tabular-nums">
                          {formatCDF(total)}
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedChorister(c)}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                            >
                              <History className="h-3.5 w-3.5" />
                              <span>Historique</span>
                            </button>
                            {isAdmin && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditForm(c)}
                                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-blue-900 hover:bg-blue-50"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                  <span>Modifier</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(c)}
                                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  <span>Supprimer</span>
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Modal Ajout / Édition Choriste */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">
                {editing ? 'Modifier la fiche du choriste' : 'Nouveau choriste'}
              </h3>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSave(e)} className="mt-5 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Nom *</label>
                  <input
                    required
                    value={nom}
                    onChange={(e) => setNom(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Postnom *</label>
                  <input
                    required
                    value={postnom}
                    onChange={(e) => setPostnom(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Prénom *</label>
                  <input
                    required
                    value={prenom}
                    onChange={(e) => setPrenom(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Numéro WhatsApp obligatoire *
                  </label>
                  <input
                    required
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    placeholder="+243812345678"
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Format international normalisé (ex: +243...).
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Téléphone secondaire
                  </label>
                  <input
                    value={telephone}
                    onChange={(e) => setTelephone(e.target.value)}
                    placeholder="+243..."
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Voix / Pupitre</label>
                  <select
                    value={pupitre}
                    onChange={(e) => setPupitre(e.target.value as VoicePart | '')}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="">Non précisé</option>
                    {VOICE_PARTS.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Date d&apos;adhésion *</label>
                  <input
                    type="date"
                    required
                    value={dateAdhesion}
                    onChange={(e) => setDateAdhesion(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Statut *</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ChoristerStatus)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="actif">Actif</option>
                    <option value="inactif">Inactif (historique conservé)</option>
                    <option value="ancien">Ancien</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="min-h-[44px] rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] rounded-xl bg-blue-900 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {saving ? 'Enregistrement...' : editing ? 'Enregistrer les modifications' : 'Créer le choriste'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Historique financier individuel & Rapport PDF */}
      {selectedChorister && selectedData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-xl font-bold text-slate-900">
                  {selectedChorister.nom} {selectedChorister.postnom} {selectedChorister.prenom}
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  WhatsApp : {selectedChorister.whatsapp_number} · Pupitre :{' '}
                  {selectedChorister.pupitre || 'Non défini'} · Statut :{' '}
                  {CHORISTER_STATUS_LABELS[selectedChorister.status]}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownloadIndividualPdf()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                >
                  <FileDown className="h-4 w-4" />
                  <span>Exporter Relevé PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedChorister(null)}
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <span className="text-xs text-slate-500">Total cumulé (sélection)</span>
                <p className="mt-1 font-mono text-xl font-bold text-emerald-700 tabular-nums">
                  {formatCDF(selectedData.totalValid)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <span className="text-xs text-slate-500">Reste à payer sur campagnes</span>
                <p className="mt-1 font-mono text-xl font-bold text-amber-800 tabular-nums">
                  {formatCDF(selectedData.totalRemaining)}
                </p>
              </div>
            </div>

            {/* Filtres du relevé individuel */}
            <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-5">
              <select
                value={filterYear}
                onChange={(e) => setFilterYear(e.target.value)}
                className="min-h-[38px] rounded-lg border border-slate-200 px-2.5 text-xs"
              >
                <option value="all">Toutes années</option>
                {[2025, 2026, 2027, 2028].map((y) => (
                  <option key={y} value={String(y)}>
                    {y}
                  </option>
                ))}
              </select>
              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className="min-h-[38px] rounded-lg border border-slate-200 px-2.5 text-xs"
              >
                <option value="all">Toutes catégories</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
              <select
                value={filterCampaign}
                onChange={(e) => setFilterCampaign(e.target.value)}
                className="min-h-[38px] rounded-lg border border-slate-200 px-2.5 text-xs"
              >
                <option value="all">Toutes campagnes</option>
                {campaigns.map((camp) => (
                  <option key={camp.id} value={camp.id}>
                    {camp.name}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={filterPeriodStart}
                onChange={(e) => setFilterPeriodStart(e.target.value)}
                className="min-h-[38px] rounded-lg border border-slate-200 px-2.5 text-xs"
                title="Date de début"
              />
              <input
                type="date"
                value={filterPeriodEnd}
                onChange={(e) => setFilterPeriodEnd(e.target.value)}
                className="min-h-[38px] rounded-lg border border-slate-200 px-2.5 text-xs"
                title="Date de fin"
              />
            </div>

            {/* Campagnes du choriste */}
            {selectedData.parts.length > 0 && (
              <div className="mt-5">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Campagnes associées
                </h4>
                <div className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {selectedData.parts.map((p) => {
                    const rem = Math.max(0, Number(p.expected_amount) - Number(p.paid_amount));
                    return (
                      <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                        <span className="font-medium text-slate-900">{p.campaigns?.name}</span>
                        <span className="font-mono text-slate-700 tabular-nums">
                          Payé : {formatCDF(p.paid_amount)} / {formatCDF(p.expected_amount)} · Reste :{' '}
                          <strong className={rem > 0 ? 'text-amber-800' : 'text-emerald-700'}>
                            {formatCDF(rem)}
                          </strong>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Historique chronologique des contributions */}
            <div className="mt-5">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Historique des paiements ({selectedData.filtered.length})
              </h4>
              {selectedData.filtered.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">Aucun paiement correspondant aux filtres.</p>
              ) : (
                <div className="mt-2 overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-3 py-2.5">Date</th>
                        <th className="px-3 py-2.5">Reçu</th>
                        <th className="px-3 py-2.5">Motif / Campagne</th>
                        <th className="px-3 py-2.5">Mode</th>
                        <th className="px-3 py-2.5 text-right">Montant</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedData.filtered.map((ct) => (
                        <tr key={ct.id}>
                          <td className="px-3 py-2.5 text-slate-700">{formatDateFR(ct.paid_at)}</td>
                          <td className="px-3 py-2.5 font-mono text-slate-700">
                            {extractReceipt(ct.receipts)?.receipt_number || ct.reference}
                          </td>
                          <td className="px-3 py-2.5 text-slate-900">
                            {ct.contribution_categories?.name}
                            {ct.campaigns ? ` · ${ct.campaigns.name}` : ''}
                            {ct.status === 'annulee' ? ' (Annulée)' : ''}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600">
                            {PAYMENT_METHOD_LABELS[ct.payment_method]}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums">
                            {formatCDF(ct.amount_cdf)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Supprimer définitivement ce choriste ?"
        description={`${deleteTarget ? `${deleteTarget.nom} ${deleteTarget.postnom} ${deleteTarget.prenom}` : 'Ce choriste'} ainsi que ses cotisations, reçus et écritures liées seront supprimés définitivement.`}
        confirmLabel="Supprimer définitivement"
        danger
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
};
