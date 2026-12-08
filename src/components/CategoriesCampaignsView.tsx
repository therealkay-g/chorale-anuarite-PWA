import React, { useMemo, useState } from 'react';
import { Archive, CheckCircle2, FolderKanban, Plus, Tag, Users, X } from 'lucide-react';
import { choraleRepo } from '../services/choraleRepository';
import type {
  Campaign,
  CampaignParticipant,
  CampaignStatus,
  Chorister,
  ContributionCategory,
  ContributionNature,
} from '../types/database';
import {
  CAMPAIGN_STATUS_LABELS,
  CONTRIBUTION_NATURE_LABELS,
  formatCDF,
  formatDateFR,
  toLocalDateInputValue,
} from '../utils/formatters';

interface CategoriesCampaignsViewProps {
  isAdmin: boolean;
  isOnline: boolean;
  currentUserId: string;
  categories: ContributionCategory[];
  campaigns: Campaign[];
  participants: CampaignParticipant[];
  choristers: Chorister[];
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export const CategoriesCampaignsView: React.FC<CategoriesCampaignsViewProps> = ({
  isAdmin,
  isOnline,
  currentUserId,
  categories,
  campaigns,
  participants,
  choristers,
  onRefresh,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<'campaigns' | 'categories'>('campaigns');

  // Formulaire catégorie
  const [showCatModal, setShowCatModal] = useState(false);
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catNature, setCatNature] = useState<ContributionNature>('mensuelle');
  const [catIndicative, setCatIndicative] = useState('');
  const [catAllowPartial, setCatAllowPartial] = useState(true);

  // Formulaire campagne
  const [showCampModal, setShowCampModal] = useState(false);
  const [campName, setCampName] = useState('');
  const [campCategoryId, setCampCategoryId] = useState('');
  const [campDesc, setCampDesc] = useState('');
  const [campStart, setCampStart] = useState(toLocalDateInputValue());
  const [campDue, setCampDue] = useState('');
  const [campDefaultAmount, setCampDefaultAmount] = useState('5000');
  const [campAllowAdvance, setCampAllowAdvance] = useState(true);
  const [campInitialStatus, setCampInitialStatus] = useState<'preparation' | 'active'>('active');
  const [selectedParticipantAmounts, setSelectedParticipantAmounts] = useState<Record<string, string>>({});

  // Détail campagne
  const [selectedCampaign, setSelectedCampaign] = useState<Campaign | null>(null);
  const [saving, setSaving] = useState(false);

  const activeChoristers = useMemo(
    () => choristers.filter((c) => c.status === 'actif'),
    [choristers]
  );

  const openCampaignModal = () => {
    const firstActiveCat = categories.find((c) => c.status === 'actif');
    setCampName('');
    setCampCategoryId(firstActiveCat?.id || '');
    setCampDesc('');
    setCampStart(toLocalDateInputValue());
    setCampDue('');
    const defaultAmt = firstActiveCat?.indicative_amount ? String(firstActiveCat.indicative_amount) : '5000';
    setCampDefaultAmount(defaultAmt);
    const initialMap: Record<string, string> = {};
    activeChoristers.forEach((ch) => {
      initialMap[ch.id] = defaultAmt;
    });
    setSelectedParticipantAmounts(initialMap);
    setShowCampModal(true);
  };

  const applyDefaultToSelected = (amt: string) => {
    setCampDefaultAmount(amt);
    setSelectedParticipantAmounts((prev) => {
      const next: Record<string, string> = {};
      Object.keys(prev).forEach((id) => {
        next[id] = amt;
      });
      return next;
    });
  };

  const toggleChoristerSelection = (id: string) => {
    setSelectedParticipantAmounts((prev) => {
      const next = { ...prev };
      if (id in next) {
        delete next[id];
      } else {
        next[id] = campDefaultAmount || '0';
      }
      return next;
    });
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      onNotify('error', 'Connexion requise', 'Opération impossible hors ligne.');
      return;
    }
    setSaving(true);
    try {
      await choraleRepo.createContributionCategory({
        name: catName,
        description: catDesc,
        nature: catNature,
        indicative_amount: catIndicative ? Number(catIndicative) : null,
        allow_partial: catAllowPartial,
      });
      onNotify('success', 'Catégorie créée', `${catName} est prête à être utilisée.`);
      setShowCatModal(false);
      setCatName('');
      setCatDesc('');
      setCatIndicative('');
      await onRefresh();
    } catch (err) {
      onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Échec création catégorie');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      onNotify('error', 'Connexion requise', 'Opération impossible hors ligne.');
      return;
    }
    const entries = Object.entries(selectedParticipantAmounts);
    if (entries.length === 0) {
      onNotify('error', 'Participants requis', 'Sélectionnez au moins un choriste concerné.');
      return;
    }

    setSaving(true);
    try {
      await choraleRepo.createCampaign({
        name: campName,
        category_id: campCategoryId,
        description: campDesc,
        start_date: campStart,
        due_date: campDue || null,
        default_expected_amount: Number(campDefaultAmount || 0),
        allow_advance_payment: campAllowAdvance,
        status: campInitialStatus,
        created_by: currentUserId,
        participants: entries.map(([chorister_id, amt]) => ({
          chorister_id,
          expected_amount: Math.max(0, Number(amt || 0)),
        })),
      });
      onNotify('success', 'Campagne créée', `${campName} avec ${entries.length} choristes.`);
      setShowCampModal(false);
      await onRefresh();
    } catch (err) {
      onNotify('error', 'Erreur création campagne', err instanceof Error ? err.message : 'Échec');
    } finally {
      setSaving(false);
    }
  };

  const handleCampaignStatusChange = async (campId: string, nextStatus: CampaignStatus) => {
    if (!isOnline) {
      onNotify('error', 'Connexion requise', 'Opération bloquée hors ligne.');
      return;
    }
    try {
      await choraleRepo.updateCampaignStatus(campId, nextStatus);
      onNotify('success', 'Statut mis à jour', `Campagne passée en statut « ${CAMPAIGN_STATUS_LABELS[nextStatus]} ».`);
      await onRefresh();
      setSelectedCampaign((prev) => (prev && prev.id === campId ? { ...prev, status: nextStatus } : prev));
    } catch (err) {
      onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Échec mise à jour');
    }
  };

  const detailParticipants = useMemo(() => {
    if (!selectedCampaign) return [];
    return participants.filter((p) => p.campaign_id === selectedCampaign.id);
  }, [selectedCampaign, participants]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 sm:text-2xl">
            Catégories &amp; Campagnes de cotisation
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Distinguez les catégories permanentes des campagnes ciblées avec suivi individuel des montants.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex w-full sm:w-auto items-center gap-1 rounded-xl bg-slate-200/70 p-1">
            <button
              type="button"
              onClick={() => setSubTab('campaigns')}
              className={`min-h-[38px] flex-1 sm:flex-initial rounded-lg px-3.5 text-xs font-semibold transition ${
                subTab === 'campaigns' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Campagnes ({campaigns.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('categories')}
              className={`min-h-[38px] flex-1 sm:flex-initial rounded-lg px-3.5 text-xs font-semibold transition ${
                subTab === 'categories' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Catégories ({categories.length})
            </button>
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={() => (subTab === 'campaigns' ? openCampaignModal() : setShowCatModal(true))}
              className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>{subTab === 'campaigns' ? 'Nouvelle campagne' : 'Nouvelle catégorie'}</span>
            </button>
          )}
        </div>
      </div>

      {subTab === 'campaigns' ? (
        campaigns.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <FolderKanban className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2 text-sm font-medium text-slate-700">Aucune campagne créée pour le moment.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {campaigns.map((camp) => {
              const campParts = participants.filter((p) => p.campaign_id === camp.id);
              const expected = campParts.reduce((s, p) => s + Number(p.expected_amount), 0);
              const paid = campParts.reduce((s, p) => s + Number(p.paid_amount), 0);
              const remaining = Math.max(0, expected - paid);
              const pct = expected > 0 ? Math.min(100, Math.round((paid / expected) * 100)) : 0;
              const paidMembers = campParts.filter((p) => Number(p.paid_amount) > 0).length;

              return (
                <div
                  key={camp.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium text-slate-500">
                          {camp.contribution_categories?.name || 'Catégorie'} · {CAMPAIGN_STATUS_LABELS[camp.status]}
                        </p>
                        <h3 className="mt-1 font-display text-lg font-bold text-slate-900">
                          {camp.name}
                        </h3>
                      </div>
                      <span className="font-mono text-sm font-bold text-blue-900 tabular-nums">
                        {pct}%
                      </span>
                    </div>

                    {camp.description && (
                      <p className="mt-2 text-xs leading-relaxed text-slate-600">{camp.description}</p>
                    )}

                    <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full bg-blue-900 transition-all" style={{ width: `${pct}%` }} />
                    </div>

                    <div className="mt-4 grid grid-cols-3 gap-3 text-xs">
                      <div>
                        <span className="text-slate-500">Attendu</span>
                        <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                          {formatCDF(expected)}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-500">Payé</span>
                        <p className="mt-0.5 font-mono font-semibold text-emerald-700 tabular-nums">
                          {formatCDF(paid)}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-500">Restant</span>
                        <p className="mt-0.5 font-mono font-semibold text-amber-800 tabular-nums">
                          {formatCDF(remaining)}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
                    <span>
                      {paidMembers}/{campParts.length} participants ayant cotisé · Début {formatDateFR(camp.start_date)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedCampaign(camp)}
                      className="font-semibold text-blue-900 hover:underline"
                    >
                      Détails participants →
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {categories.map((cat) => (
            <div key={cat.id} className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs text-slate-500">
                      {CONTRIBUTION_NATURE_LABELS[cat.nature]} · {cat.status === 'actif' ? 'Active' : 'Archivée'}
                    </p>
                    <h3 className="mt-1 font-display text-base font-bold text-slate-900">{cat.name}</h3>
                  </div>
                  <Tag className="h-4 w-4 text-blue-900" />
                </div>
                {cat.description && <p className="mt-2 text-xs text-slate-600">{cat.description}</p>}
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-600">
                <span>
                  Montant indicatif :{' '}
                  <strong className="font-mono text-slate-900 tabular-nums">
                    {cat.indicative_amount ? formatCDF(cat.indicative_amount) : 'Variable'}
                  </strong>
                </span>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() =>
                      void choraleRepo
                        .updateContributionCategoryStatus(cat.id, cat.status === 'actif' ? 'archive' : 'actif')
                        .then(onRefresh)
                    }
                    className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-blue-900"
                  >
                    <Archive className="h-3.5 w-3.5" />
                    <span>{cat.status === 'actif' ? 'Archiver' : 'Réactiver'}</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal Nouvelle Catégorie */}
      {showCatModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">Nouvelle catégorie de cotisation</h3>
              <button
                type="button"
                onClick={() => setShowCatModal(false)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateCategory(e)} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Nom de la catégorie *</label>
                <input
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="Ex : Cotisation uniforme chorale"
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Nature *</label>
                <select
                  value={catNature}
                  onChange={(e) => setCatNature(e.target.value as ContributionNature)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                >
                  {Object.entries(CONTRIBUTION_NATURE_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Montant indicatif en CDF (facultatif)</label>
                <input
                  type="number"
                  min="0"
                  step="100"
                  value={catIndicative}
                  onChange={(e) => setCatIndicative(e.target.value)}
                  placeholder="Laisser vide si variable"
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Description</label>
                <textarea
                  rows={2}
                  value={catDesc}
                  onChange={(e) => setCatDesc(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={catAllowPartial}
                  onChange={(e) => setCatAllowPartial(e.target.checked)}
                />
                Autoriser les paiements partiels et échelonnés
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCatModal(false)}
                  className="min-h-[42px] rounded-xl border border-slate-300 px-4 text-sm font-medium text-slate-700"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[42px] rounded-xl bg-blue-900 px-4 text-sm font-semibold text-white hover:bg-blue-800"
                >
                  {saving ? 'Création...' : 'Créer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Nouvelle Campagne */}
      {showCampModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">Nouvelle campagne de cotisation</h3>
              <button
                type="button"
                onClick={() => setShowCampModal(false)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateCampaign(e)} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Nom de la campagne *</label>
                  <input
                    required
                    value={campName}
                    onChange={(e) => setCampName(e.target.value)}
                    placeholder="Ex : Soutien famille X — Janvier 2027"
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Catégorie associée *</label>
                  <select
                    required
                    value={campCategoryId}
                    onChange={(e) => setCampCategoryId(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    {categories
                      .filter((c) => c.status === 'actif')
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Date de début *</label>
                  <input
                    type="date"
                    required
                    value={campStart}
                    onChange={(e) => setCampStart(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Date limite</label>
                  <input
                    type="date"
                    value={campDue}
                    onChange={(e) => setCampDue(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Montant par défaut (CDF)</label>
                  <input
                    type="number"
                    min="0"
                    value={campDefaultAmount}
                    onChange={(e) => applyDefaultToSelected(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Statut initial</label>
                  <select
                    value={campInitialStatus}
                    onChange={(e) => setCampInitialStatus(e.target.value as 'preparation' | 'active')}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="active">Active immédiatement</option>
                    <option value="preparation">En préparation</option>
                  </select>
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={campAllowAdvance}
                      onChange={(e) => setCampAllowAdvance(e.target.checked)}
                    />
                    Autoriser paiements anticipés en préparation
                  </label>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">
                    Choristes concernés &amp; montant individuel attendu ({Object.keys(selectedParticipantAmounts).length} sélectionnés)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const all: Record<string, string> = {};
                      activeChoristers.forEach((c) => {
                        all[c.id] = campDefaultAmount || '0';
                      });
                      setSelectedParticipantAmounts(all);
                    }}
                    className="text-xs font-semibold text-blue-900 hover:underline"
                  >
                    Tout sélectionner ({activeChoristers.length})
                  </button>
                </div>
                <div className="mt-2 max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
                  {activeChoristers.map((ch) => {
                    const checked = ch.id in selectedParticipantAmounts;
                    return (
                      <div key={ch.id} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                        <label className="flex flex-1 cursor-pointer items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleChoristerSelection(ch.id)}
                          />
                          <span className="font-medium text-slate-800">
                            {ch.nom} {ch.postnom} {ch.prenom}
                          </span>
                        </label>
                        {checked && (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min="0"
                              value={selectedParticipantAmounts[ch.id]}
                              onChange={(e) =>
                                setSelectedParticipantAmounts((prev) => ({
                                  ...prev,
                                  [ch.id]: e.target.value,
                                }))
                              }
                              className="w-28 rounded-lg border border-slate-300 px-2 py-1 text-right font-mono text-xs"
                            />
                            <span className="text-slate-500">CDF</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCampModal(false)}
                  className="min-h-[44px] rounded-xl border border-slate-300 px-4 text-sm font-medium text-slate-700"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] rounded-xl bg-blue-900 px-5 text-sm font-semibold text-white hover:bg-blue-800"
                >
                  {saving ? 'Création...' : 'Créer la campagne'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Détails Campagne & Paiements */}
      {selectedCampaign && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs text-slate-500">
                  {selectedCampaign.contribution_categories?.name} · {CAMPAIGN_STATUS_LABELS[selectedCampaign.status]}
                </p>
                <h3 className="font-display text-xl font-bold text-slate-900">{selectedCampaign.name}</h3>
              </div>
              <div className="flex items-center gap-2">
                {isAdmin && (
                  <select
                    value={selectedCampaign.status}
                    onChange={(e) =>
                      void handleCampaignStatusChange(selectedCampaign.id, e.target.value as CampaignStatus)
                    }
                    className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
                  >
                    <option value="preparation">En préparation</option>
                    <option value="active">Active</option>
                    <option value="terminee">Terminée</option>
                    <option value="archivee">Archivée</option>
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedCampaign(null)}
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="mt-5 overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">Choriste</th>
                    <th className="px-3 py-2.5 text-right">Attendu</th>
                    <th className="px-3 py-2.5 text-right">Déjà payé</th>
                    <th className="px-3 py-2.5 text-right">Restant</th>
                    <th className="px-3 py-2.5 text-right">État</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {detailParticipants.map((p) => {
                    const rem = Math.max(0, Number(p.expected_amount) - Number(p.paid_amount));
                    const isDone = rem === 0 && Number(p.expected_amount) > 0;
                    const isPartial = Number(p.paid_amount) > 0 && rem > 0;
                    return (
                      <tr key={p.id}>
                        <td className="px-3 py-2.5 font-medium text-slate-900">
                          {p.choristers ? `${p.choristers.nom} ${p.choristers.postnom} ${p.choristers.prenom}` : 'Choriste'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {formatCDF(p.expected_amount)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-emerald-700 tabular-nums">
                          {formatCDF(p.paid_amount)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-amber-800 tabular-nums">
                          {formatCDF(rem)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-medium">
                          {isDone ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Soldé
                            </span>
                          ) : isPartial ? (
                            <span className="text-blue-900">Partiel</span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-slate-500">
                              <Users className="h-3.5 w-3.5" /> En attente
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
