import React, { useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  ExternalLink,
  FileDown,
  MessageCircle,
  Plus,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { choraleRepo } from '../services/choraleRepository';
import { downloadBlob, generateContributionReceiptPDF } from '../services/pdfService';
import { launchManualWhatsAppShare } from '../services/whatsappService';
import type {
  AppSettings,
  Campaign,
  Chorister,
  Contribution,
  ContributionCategory,
  PaymentMethod,
  Profile,
} from '../types/database';
import {
  PAYMENT_METHOD_LABELS,
  extractReceipt,
  formatCDF,
  formatDateTimeFR,
  formatReceiptFC,
  generateIdempotencyKey,
  resolveParishMention,
  toLocalDateTimeInputValue,
} from '../utils/formatters';
import { ConfirmDialog } from './ConfirmDialog';

interface ContributionsViewProps {
  isAdmin: boolean;
  isOnline: boolean;
  profile: Profile;
  settings: AppSettings | null;
  customLogoUrl: string | null;
  choristers: Chorister[];
  categories: ContributionCategory[];
  campaigns: Campaign[];
  contributions: Contribution[];
  openCreateInitially?: boolean;
  onCreateConsumed?: () => void;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

interface ReadyReceiptModalState {
  receiptId: string;
  receiptNumber: string;
  operationRef: string;
  choristerName: string;
  whatsappNumber: string;
  categoryName: string;
  campaignName: string | null;
  amountCdf: number;
  paidAt: string;
  paymentMethod: PaymentMethod;
  transactionRef: string | null;
  treasurerName: string;
  blob: Blob;
  filename: string;
  whatsappMessage: string;
  whatsappUrl: string | null;
}

export const ContributionsView: React.FC<ContributionsViewProps> = ({
  isAdmin,
  isOnline,
  profile,
  settings,
  customLogoUrl,
  choristers,
  categories,
  campaigns,
  contributions,
  openCreateInitially,
  onCreateConsumed,
  onRefresh,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'validee' | 'annulee'>('all');

  const [showForm, setShowForm] = useState(Boolean(openCreateInitially));
  const [choristerId, setChoristerId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [campaignId, setCampaignId] = useState('');
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('especes');
  const [transactionRef, setTransactionRef] = useState('');
  const [paidAt, setPaidAt] = useState(toLocalDateTimeInputValue());
  const [note, setNote] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey('ctr'));
  const [submitting, setSubmitting] = useState(false);

  const [showNewCategory, setShowNewCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [creatingCategory, setCreatingCategory] = useState(false);

  const [readyReceipt, setReadyReceipt] = useState<ReadyReceiptModalState | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Contribution | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Contribution | null>(null);
  const [deleting, setDeleting] = useState(false);

  React.useEffect(() => {
    if (openCreateInitially) {
      setShowForm(true);
      onCreateConsumed?.();
    }
  }, [openCreateInitially, onCreateConsumed]);

  const activeCategories = useMemo(
    () => categories.filter((c) => c.status === 'actif'),
    [categories]
  );

  const openCampaignsForCategory = useMemo(() => {
    return campaigns.filter((camp) => {
      if (!['active', 'preparation'].includes(camp.status)) return false;
      if (categoryId && camp.category_id !== categoryId) return false;
      return true;
    });
  }, [campaigns, categoryId]);

  const filteredContributions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contributions.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!q) return true;
      const ch = c.choristers ? `${c.choristers.nom} ${c.choristers.postnom} ${c.choristers.prenom}` : '';
      const rec = extractReceipt(c.receipts)?.receipt_number ?? '';
      const hay = `${ch} ${c.reference} ${rec} ${c.contribution_categories?.name ?? ''} ${c.campaigns?.name ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [contributions, search, statusFilter]);

  const openNewContribution = () => {
    const firstCat = activeCategories[0];
    setChoristerId('');
    setCategoryId(firstCat?.id ?? '');
    setCampaignId('');
    setAmount(firstCat?.indicative_amount ? String(firstCat.indicative_amount) : '');
    setPaymentMethod('especes');
    setTransactionRef('');
    setPaidAt(toLocalDateTimeInputValue());
    setNote('');
    setShowNewCategory(false);
    setNewCategoryName('');
    setIdempotencyKey(generateIdempotencyKey('ctr'));
    setShowForm(true);
  };

  const handleQuickCreateCategory = async () => {
    const trimmed = newCategoryName.trim();
    if (trimmed.length < 2) {
      onNotify('error', 'Nom invalide', 'Saisissez un nom d’au moins 2 caractères.');
      return;
    }
    if (!isOnline) {
      onNotify('error', 'Connexion requise', 'Impossible de créer une catégorie hors ligne.');
      return;
    }
    setCreatingCategory(true);
    try {
      const created = await choraleRepo.createContributionCategory({
        name: trimmed,
        nature: 'autre',
        allow_partial: true,
      });
      await onRefresh();
      setCategoryId(created.id);
      setCampaignId('');
      setShowNewCategory(false);
      setNewCategoryName('');
      onNotify('success', 'Catégorie personnalisée créée', `${created.name} est sélectionnée.`);
    } catch (err) {
      onNotify('error', 'Erreur création catégorie', err instanceof Error ? err.message : 'Échec');
    } finally {
      setCreatingCategory(false);
    }
  };

  const handleSelectCategory = (nextCatId: string) => {
    setCategoryId(nextCatId);
    setCampaignId('');
    const cat = categories.find((c) => c.id === nextCatId);
    if (cat?.indicative_amount && !amount) {
      setAmount(String(cat.indicative_amount));
    }
  };

  const buildAndOpenReceipt = async (params: {
    receiptId: string | null;
    receiptNumber: string;
    operationRef: string;
    chorister: Pick<Chorister, 'nom' | 'postnom' | 'prenom' | 'whatsapp_number'>;
    categoryName: string;
    campaignName: string | null;
    amountCdf: number;
    paidAt: string;
    paymentMethod: PaymentMethod;
    transactionRef: string | null;
    treasurerName: string;
    status?: 'validee' | 'annulee';
    uploadToStorage?: boolean;
  }) => {
    const choristerName = `${params.chorister.nom} ${params.chorister.postnom} ${params.chorister.prenom}`;
    const { blob, filename } = await generateContributionReceiptPDF({
      receiptNumber: params.receiptNumber,
      operationReference: params.operationRef,
      choristerName,
      categoryName: params.categoryName,
      campaignName: params.campaignName,
      amountCdf: params.amountCdf,
      paidAt: params.paidAt,
      paymentMethod: params.paymentMethod,
      transactionRef: params.transactionRef,
      treasurerName: params.treasurerName,
      parishName: resolveParishMention(settings?.parish_name),
      customLogoUrl,
      status: params.status,
    });

    if (params.uploadToStorage && isAdmin && params.receiptId) {
      const storagePath = `receipts/${params.receiptNumber}.pdf`;
      const uploaded = await choraleRepo.uploadPrivateFile(storagePath, blob, 'application/pdf');
      if (uploaded) {
        await choraleRepo.attachReceiptStoragePath(params.receiptId, uploaded);
      }
    }

    const reasonLabel = params.campaignName
      ? `${params.categoryName} / ${params.campaignName}`
      : params.categoryName;

    const digits = params.chorister.whatsapp_number.replace(/[^0-9]/g, '');
    const msg = [
      `Bonjour ${choristerName},`,
      '',
      'Nous confirmons la réception de votre contribution.',
      '',
      `Montant : ${formatCDF(params.amountCdf)}`,
      `Motif : ${reasonLabel}`,
      `Date : ${formatDateTimeFR(params.paidAt)}`,
      `Référence : ${params.receiptNumber}`,
      '',
      'Votre reçu officiel est joint à ce message.',
      '',
      'Merci pour votre contribution et votre engagement envers notre chorale.',
      '',
      'CHORALE ANUARITE',
    ].join('\n');

    setReadyReceipt({
      receiptId: params.receiptId || '',
      receiptNumber: params.receiptNumber,
      operationRef: params.operationRef,
      choristerName,
      whatsappNumber: params.chorister.whatsapp_number,
      categoryName: params.categoryName,
      campaignName: params.campaignName,
      amountCdf: params.amountCdf,
      paidAt: params.paidAt,
      paymentMethod: params.paymentMethod,
      transactionRef: params.transactionRef,
      treasurerName: params.treasurerName,
      blob,
      filename,
      whatsappMessage: msg,
      whatsappUrl: `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`,
    });
  };

  const handleSubmitContribution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      onNotify(
        'error',
        'Connexion Internet requise',
        'Validation bloquée hors ligne. Aucune contribution n’a été enregistrée.'
      );
      return;
    }

    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      onNotify('error', 'Montant invalide', 'Saisissez un montant supérieur à 0 CDF.');
      return;
    }

    const selectedChorister = choristers.find((c) => c.id === choristerId);
    const selectedCategory = categories.find((c) => c.id === categoryId);
    const selectedCampaign = campaigns.find((c) => c.id === campaignId) ?? null;

    if (!selectedChorister || !selectedCategory) {
      onNotify('error', 'Formulaire incomplet', 'Sélectionnez un choriste et une catégorie.');
      return;
    }

    setSubmitting(true);
    try {
      const isoPaidAt = new Date(paidAt).toISOString();
      const result = await choraleRepo.recordContribution({
        chorister_id: selectedChorister.id,
        category_id: selectedCategory.id,
        campaign_id: selectedCampaign?.id ?? null,
        amount_cdf: numericAmount,
        payment_method: paymentMethod,
        transaction_ref: transactionRef,
        note,
        paid_at: isoPaidAt,
        idempotency_key: idempotencyKey,
      });

      setShowForm(false);
      await onRefresh();

      onNotify(
        'success',
        result.deduplicated ? 'Contribution déjà enregistrée (anti-doublon)' : 'Contribution validée et encaissée',
        `Reçu ${result.receipt.receipt_number} généré (${formatCDF(numericAmount)}).`
      );

      await buildAndOpenReceipt({
        receiptId: result.receipt.id,
        receiptNumber: result.receipt.receipt_number,
        operationRef: result.contribution.reference,
        chorister: selectedChorister,
        categoryName: selectedCategory.name,
        campaignName: selectedCampaign?.name ?? null,
        amountCdf: numericAmount,
        paidAt: result.contribution.paid_at || isoPaidAt,
        paymentMethod,
        transactionRef: transactionRef || null,
        treasurerName: profile.full_name,
        status: 'validee',
        uploadToStorage: true,
      });
    } catch (err) {
      onNotify(
        'error',
        'Validation refusée',
        err instanceof Error ? err.message : 'Erreur lors de l’enregistrement'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenExistingReceipt = async (c: Contribution) => {
    const ch = choristers.find((x) => x.id === c.chorister_id) ?? c.choristers;
    if (!ch) {
      onNotify('error', 'Reçu indisponible', 'Informations du choriste introuvables.');
      return;
    }
    const receipt = extractReceipt(c.receipts);
    await buildAndOpenReceipt({
      receiptId: receipt?.id ?? null,
      receiptNumber: receipt?.receipt_number ?? c.reference,
      operationRef: c.reference,
      chorister: ch,
      categoryName: c.contribution_categories?.name || 'Cotisation',
      campaignName: c.campaigns?.name ?? null,
      amountCdf: Number(c.amount_cdf),
      paidAt: c.paid_at,
      paymentMethod: c.payment_method,
      transactionRef: c.transaction_ref,
      treasurerName: c.profiles?.full_name || 'Trésorier',
      status: c.status,
      uploadToStorage: false,
    });
  };

  const handleWhatsAppShareAction = async () => {
    if (!readyReceipt) return;
    try {
      const reasonLabel = readyReceipt.campaignName
        ? `${readyReceipt.categoryName} / ${readyReceipt.campaignName}`
        : readyReceipt.categoryName;

      const shareRes = await launchManualWhatsAppShare({
        choristerName: readyReceipt.choristerName,
        whatsappNumber: readyReceipt.whatsappNumber,
        amountCdf: readyReceipt.amountCdf,
        reasonLabel,
        paidAt: readyReceipt.paidAt,
        receiptNumber: readyReceipt.receiptNumber,
        pdfBlob: readyReceipt.blob,
        pdfFilename: readyReceipt.filename,
      });

      if (readyReceipt.receiptId) {
        await choraleRepo.markWhatsAppPrepared(readyReceipt.receiptId);
      }

      if (shareRes.mode === 'whatsapp_url_with_download') {
        if (readyReceipt.whatsappUrl) {
          window.open(readyReceipt.whatsappUrl, '_blank', 'noopener,noreferrer');
        }
        onNotify(
          'info',
          'Reçu PDF téléchargé & WhatsApp ouvert',
          'Dans WhatsApp, appuyez sur l’icône trombone (📎) → Document pour joindre le PDF téléchargé, puis envoyez.'
        );
      } else {
        onNotify(
          'success',
          'Partage Android préparé',
          'Le PDF et le texte sont joints : vérifiez le destinataire dans WhatsApp puis appuyez sur Envoyer.'
        );
      }
      await onRefresh();
    } catch (err) {
      onNotify('error', 'Partage interrompu', err instanceof Error ? err.message : 'Erreur partage');
    }
  };

  const handleConfirmCancel = async (reason: string) => {
    if (!cancelTarget || !isOnline) return;
    setCancelling(true);
    try {
      await choraleRepo.cancelContribution(cancelTarget.id, reason);
      onNotify(
        'success',
        'Contribution annulée (écriture inverse)',
        `L’opération ${cancelTarget.reference} a été annulée dans le journal de caisse.`
      );
      setCancelTarget(null);
      await onRefresh();
    } catch (err) {
      onNotify('error', 'Annulation impossible', err instanceof Error ? err.message : 'Erreur');
    } finally {
      setCancelling(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !isOnline) return;
    setDeleting(true);
    try {
      await choraleRepo.deleteContribution(deleteTarget.id);
      onNotify(
        'success',
        'Cotisation supprimée',
        `La cotisation ${deleteTarget.reference} a été supprimée et le solde de caisse mis à jour.`
      );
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 sm:text-2xl">
            Contributions &amp; Reçus PDF
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Validation atomique en caisse, génération automatique du reçu PDF et partage WhatsApp préparé.
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={openNewContribution}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Enregistrer une contribution</span>
          </button>
        )}
      </div>

      {/* Filtres */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par choriste, référence reçu, catégorie ou campagne..."
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 text-sm text-slate-900 focus:border-blue-900 focus:bg-white focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'validee' | 'annulee')}
          className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700"
        >
          <option value="all">Tous les statuts</option>
          <option value="validee">Validées uniquement</option>
          <option value="annulee">Annulées</option>
        </select>
      </div>

      {/* Tableau contributions */}
      {filteredContributions.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-sm font-medium text-slate-700">Aucune contribution enregistrée.</p>
        </div>
      ) : (
        <>
          {/* Cartes mobiles Android (zéro débordement horizontal) */}
          <div className="space-y-3 md:hidden">
            {filteredContributions.map((c) => {
              const receiptNum = extractReceipt(c.receipts)?.receipt_number;
              const name = c.choristers
                ? `${c.choristers.nom} ${c.choristers.postnom} ${c.choristers.prenom}`
                : 'Choriste';
              return (
                <div key={c.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">{name}</p>
                      <p className="mt-0.5 text-xs font-medium text-slate-700">
                        {c.contribution_categories?.name}
                        {c.campaigns ? ` · ${c.campaigns.name}` : ''}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {receiptNum || c.reference} · {formatDateTimeFR(c.paid_at)}
                      </p>
                      {c.status === 'annulee' && (
                        <p className="mt-1 text-xs font-semibold text-red-700">
                          Annulée : {c.cancellation_reason}
                        </p>
                      )}
                    </div>
                    <div className="shrink-0 text-right">
                      <p
                        className={`font-mono text-sm font-bold tabular-nums ${
                          c.status === 'annulee' ? 'text-slate-400 line-through' : 'text-emerald-700'
                        }`}
                      >
                        {formatCDF(c.amount_cdf)}
                      </p>
                      <p className="text-[11px] text-slate-500">{PAYMENT_METHOD_LABELS[c.payment_method]}</p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => void handleOpenExistingReceipt(c)}
                      className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-blue-900 hover:bg-blue-50"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      <span>Reçu / WhatsApp</span>
                    </button>
                    {isAdmin && c.status === 'validee' && (
                      <button
                        type="button"
                        onClick={() => setCancelTarget(c)}
                        className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-amber-200 px-2.5 text-xs font-medium text-amber-800 hover:bg-amber-50"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        <span>Annuler</span>
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(c)}
                        className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-red-200 px-2.5 text-xs font-medium text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Supprimer</span>
                      </button>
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
                    <th className="px-4 py-3.5">Date &amp; Réf.</th>
                    <th className="px-4 py-3.5">Choriste</th>
                    <th className="px-4 py-3.5">Catégorie / Campagne</th>
                    <th className="px-4 py-3.5">Mode</th>
                    <th className="px-4 py-3.5 text-right">Montant</th>
                    <th className="px-4 py-3.5 text-right">Reçu &amp; Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredContributions.map((c) => {
                    const receiptNum = extractReceipt(c.receipts)?.receipt_number;
                    return (
                      <tr key={c.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3.5">
                          <p className="font-mono text-xs font-semibold text-slate-900">
                            {receiptNum || c.reference}
                          </p>
                          <p className="text-xs text-slate-500">{formatDateTimeFR(c.paid_at)}</p>
                        </td>
                        <td className="px-4 py-3.5 font-medium text-slate-900">
                          {c.choristers ? `${c.choristers.nom} ${c.choristers.postnom} ${c.choristers.prenom}` : 'Choriste'}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-700">
                          <p className="font-medium text-slate-900">{c.contribution_categories?.name}</p>
                          {c.campaigns && <p className="text-slate-500">{c.campaigns.name}</p>}
                          {c.status === 'annulee' && (
                            <p className="font-semibold text-red-700">Annulée : {c.cancellation_reason}</p>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-600">
                          {PAYMENT_METHOD_LABELS[c.payment_method]}
                        </td>
                        <td
                          className={`px-4 py-3.5 text-right font-mono text-sm font-semibold tabular-nums ${
                            c.status === 'annulee' ? 'text-slate-400 line-through' : 'text-emerald-700'
                          }`}
                        >
                          {formatCDF(c.amount_cdf)}
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleOpenExistingReceipt(c)}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-blue-900 hover:bg-blue-50"
                            >
                              <FileDown className="h-3.5 w-3.5" />
                              <span>Reçu / WhatsApp</span>
                            </button>
                            {isAdmin && c.status === 'validee' && (
                              <button
                                type="button"
                                onClick={() => setCancelTarget(c)}
                                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-amber-200 px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-50"
                              >
                                <Ban className="h-3.5 w-3.5" />
                                <span>Annuler</span>
                              </button>
                            )}
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(c)}
                                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>Supprimer</span>
                              </button>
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

      {/* Modal Enregistrement Contribution */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">
                Enregistrer une contribution (CDF)
              </h3>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitContribution(e)} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Choriste *</label>
                <select
                  required
                  value={choristerId}
                  onChange={(e) => setChoristerId(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="">Sélectionner un choriste...</option>
                  {choristers
                    .filter((c) => c.status === 'actif')
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nom} {c.postnom} {c.prenom} ({c.whatsapp_number})
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-semibold text-slate-700">Catégorie *</label>
                    <button
                      type="button"
                      onClick={() => setShowNewCategory((v) => !v)}
                      className="text-[11px] font-semibold text-blue-900 hover:underline"
                    >
                      {showNewCategory ? 'Choisir dans la liste' : '+ Personnalisée'}
                    </button>
                  </div>
                  {showNewCategory ? (
                    <div className="mt-1 flex gap-1.5">
                      <input
                        type="text"
                        value={newCategoryName}
                        onChange={(e) => setNewCategoryName(e.target.value)}
                        placeholder="Ex : Cotisation uniforme..."
                        className="min-h-[44px] flex-1 rounded-xl border border-slate-300 px-3 text-sm"
                      />
                      <button
                        type="button"
                        disabled={creatingCategory}
                        onClick={() => void handleQuickCreateCategory()}
                        className="min-h-[44px] rounded-xl bg-blue-900 px-3 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                      >
                        {creatingCategory ? '...' : 'Ajouter'}
                      </button>
                    </div>
                  ) : (
                    <select
                      required
                      value={categoryId}
                      onChange={(e) => handleSelectCategory(e.target.value)}
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="">Choisir...</option>
                      {activeCategories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Campagne (facultatif)</label>
                  <select
                    value={campaignId}
                    onChange={(e) => setCampaignId(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="">Hors campagne</option>
                    {openCampaignsForCategory.map((camp) => (
                      <option key={camp.id} value={camp.id}>
                        {camp.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Montant payé (CDF) *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="1"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="Ex : 5000"
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Mode de paiement *</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    {Object.entries(PAYMENT_METHOD_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Date et heure *</label>
                  <input
                    type="datetime-local"
                    required
                    value={paidAt}
                    onChange={(e) => setPaidAt(e.target.value)}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Réf. transaction (Mobile Money / Banque)
                  </label>
                  <input
                    value={transactionRef}
                    onChange={(e) => setTransactionRef(e.target.value)}
                    placeholder="Facultatif"
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Note facultative</label>
                <textarea
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  disabled={submitting}
                  className="min-h-[44px] rounded-xl border border-slate-300 px-4 text-sm font-medium text-slate-700"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submitting || !isOnline}
                  className="min-h-[44px] rounded-xl bg-blue-900 px-5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {submitting ? 'Validation en cours...' : 'Valider et générer le reçu'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Reçu PDF + Partage WhatsApp manuel */}
      {readyReceipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="h-6 w-6 text-emerald-700" />
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900">
                    Reçu officiel N° {readyReceipt.receiptNumber}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {readyReceipt.choristerName} · {formatReceiptFC(readyReceipt.amountCdf)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReadyReceipt(null)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-semibold text-slate-700">
                Aperçu du message WhatsApp prérempli ({readyReceipt.whatsappNumber}) :
              </p>
              <pre className="mt-2 whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-700">
                {readyReceipt.whatsappMessage}
              </pre>
              <p className="mt-3 text-[11px] leading-relaxed font-medium text-amber-800">
                Envoi manuel requis : sur Android (application installée), « Partager le reçu PDF + message » joint directement le PDF à WhatsApp. Sur ordinateur ou navigateur web, le PDF est téléchargé automatiquement pour que vous le joigniez via le trombone (📎) dans WhatsApp.
              </p>
            </div>

            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => void handleWhatsAppShareAction()}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                <Share2 className="h-4 w-4" />
                <span>Partager le reçu PDF + message (WhatsApp / Android)</span>
              </button>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => downloadBlob(readyReceipt.blob, readyReceipt.filename)}
                  className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <FileDown className="h-4 w-4 text-blue-900" />
                  <span>Télécharger le PDF</span>
                </button>

                {readyReceipt.whatsappUrl && (
                  <a
                    href={readyReceipt.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      downloadBlob(readyReceipt.blob, readyReceipt.filename);
                      if (readyReceipt.receiptId) {
                        void choraleRepo.markWhatsAppPrepared(readyReceipt.receiptId);
                      }
                      onNotify(
                        'info',
                        'PDF téléchargé pour WhatsApp',
                        'Joignez le PDF téléchargé dans la conversation WhatsApp puis appuyez sur Envoyer.'
                      );
                    }}
                    className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                  >
                    <MessageCircle className="h-4 w-4" />
                    <span>WhatsApp + PDF téléchargé</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Annuler cette contribution ?"
        description={`Une écriture inverse de ${formatCDF(cancelTarget?.amount_cdf ?? 0)} sera créée dans le journal de caisse. L'opération d'origine reste visible pour l'audit.`}
        confirmLabel="Confirmer l'annulation"
        requireReason
        danger
        loading={cancelling}
        onCancel={() => setCancelTarget(null)}
        onConfirm={handleConfirmCancel}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Supprimer définitivement cette cotisation ?"
        description={`La cotisation de ${formatCDF(deleteTarget?.amount_cdf ?? 0)} (${deleteTarget?.reference ?? ''}), son reçu et son mouvement de caisse seront supprimés définitivement.`}
        confirmLabel="Supprimer définitivement"
        danger
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
};
