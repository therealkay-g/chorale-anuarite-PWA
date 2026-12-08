import React, { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  Lock,
  Paperclip,
  Plus,
  Wallet,
  X,
} from 'lucide-react';
import { choraleRepo } from '../services/choraleRepository';
import type {
  CashSummary,
  CashTransaction,
  Expense,
  ExpenseCategory,
  OtherReceiptKind,
  PaymentMethod,
} from '../types/database';
import {
  OTHER_RECEIPT_KIND_LABELS,
  PAYMENT_METHOD_LABELS,
  formatCDF,
  formatDateTimeFR,
  generateIdempotencyKey,
  toLocalDateTimeInputValue,
} from '../utils/formatters';
import { ConfirmDialog } from './ConfirmDialog';

interface CashAndExpensesViewProps {
  isAdmin: boolean;
  isOnline: boolean;
  cashSummary: CashSummary | null;
  transactions: CashTransaction[];
  expenses: Expense[];
  expenseCategories: ExpenseCategory[];
  openExpenseInitially?: boolean;
  onExpenseConsumed?: () => void;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export const CashAndExpensesView: React.FC<CashAndExpensesViewProps> = ({
  isAdmin,
  isOnline,
  cashSummary,
  transactions,
  expenses,
  expenseCategories,
  openExpenseInitially,
  onExpenseConsumed,
  onRefresh,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<'ledger' | 'expenses'>(
    openExpenseInitially ? 'expenses' : 'ledger'
  );

  // Solde initial
  const [showInitialModal, setShowInitialModal] = useState(false);
  const [initAmount, setInitAmount] = useState('0');
  const [initReason, setInitReason] = useState('Mise en service de la caisse centrale');

  // Autre recette
  const [showOtherReceiptModal, setShowOtherReceiptModal] = useState(false);
  const [otherKind, setOtherKind] = useState<OtherReceiptKind>('offrande');
  const [otherLabel, setOtherLabel] = useState('');
  const [otherAmount, setOtherAmount] = useState('');
  const [otherMethod, setOtherMethod] = useState<PaymentMethod>('especes');
  const [otherDate, setOtherDate] = useState(toLocalDateTimeInputValue());
  const [otherIdemKey, setOtherIdemKey] = useState(() => generateIdempotencyKey('aut'));

  // Dépense
  const [showExpenseModal, setShowExpenseModal] = useState(Boolean(openExpenseInitially));
  const [expCatId, setExpCatId] = useState('');
  const [expMotif, setExpMotif] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expBeneficiary, setExpBeneficiary] = useState('');
  const [expMethod, setExpMethod] = useState<PaymentMethod>('especes');
  const [expDate, setExpDate] = useState(toLocalDateTimeInputValue());
  const [expNote, setExpNote] = useState('');
  const [expFile, setExpFile] = useState<File | null>(null);
  const [isOverdraft, setIsOverdraft] = useState(false);
  const [overdraftReason, setOverdraftReason] = useState('');
  const [expIdemKey, setExpIdemKey] = useState(() => generateIdempotencyKey('dep'));

  // Catégorie de dépense personnalisée
  const [showNewExpCat, setShowNewExpCat] = useState(false);
  const [newExpCatName, setNewExpCatName] = useState('');

  const [cancelExpenseTarget, setCancelExpenseTarget] = useState<Expense | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (openExpenseInitially) {
      setSubTab('expenses');
      setShowExpenseModal(true);
      onExpenseConsumed?.();
    }
  }, [openExpenseInitially, onExpenseConsumed]);

  const openExpenseForm = () => {
    setExpCatId(expenseCategories.find((c) => c.status === 'actif')?.id ?? '');
    setExpMotif('');
    setExpAmount('');
    setExpBeneficiary('');
    setExpMethod('especes');
    setExpDate(toLocalDateTimeInputValue());
    setExpNote('');
    setExpFile(null);
    setIsOverdraft(false);
    setOverdraftReason('');
    setExpIdemKey(generateIdempotencyKey('dep'));
    setShowExpenseModal(true);
  };

  const handleSetInitialBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      onNotify('error', 'Connexion requise', 'Impossible hors ligne.');
      return;
    }
    setBusy(true);
    try {
      await choraleRepo.setInitialBalance(Number(initAmount), initReason);
      onNotify('success', 'Solde initial enregistré', 'Le solde initial est désormais verrouillé et audité.');
      setShowInitialModal(false);
      await onRefresh();
    } catch (err) {
      onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Échec');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordOtherReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      onNotify('error', 'Connexion requise', 'Opération bloquée hors ligne.');
      return;
    }
    setBusy(true);
    try {
      await choraleRepo.recordOtherReceipt({
        kind: otherKind,
        label: otherLabel,
        amount_cdf: Number(otherAmount),
        payment_method: otherMethod,
        occurred_at: new Date(otherDate).toISOString(),
        idempotency_key: otherIdemKey,
      });
      onNotify('success', 'Recette enregistrée en caisse', `${otherLabel} (+${formatCDF(otherAmount)})`);
      setShowOtherReceiptModal(false);
      setOtherLabel('');
      setOtherAmount('');
      setOtherIdemKey(generateIdempotencyKey('aut'));
      await onRefresh();
    } catch (err) {
      onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Échec');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      onNotify('error', 'Connexion requise', 'Validation des dépenses bloquée hors ligne.');
      return;
    }
    const amt = Number(expAmount);
    const available = Number(cashSummary?.current_balance_cdf ?? 0);
    if (amt > available && (!isOverdraft || overdraftReason.trim().length < 5)) {
      onNotify(
        'error',
        'Solde insuffisant',
        `Solde disponible : ${formatCDF(available)}. Cochez l’autorisation exceptionnelle justifiée si nécessaire.`
      );
      return;
    }

    setBusy(true);
    try {
      let attachmentPath: string | null = null;
      if (expFile) {
        const cleanName = expFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const path = `justificatifs/${Date.now()}_${cleanName}`;
        attachmentPath = await choraleRepo.uploadPrivateFile(path, expFile, expFile.type || 'application/octet-stream');
      }

      await choraleRepo.recordExpense({
        category_id: expCatId,
        motif: expMotif,
        amount_cdf: amt,
        beneficiary: expBeneficiary,
        payment_method: expMethod,
        expense_date: new Date(expDate).toISOString(),
        attachment_path: attachmentPath,
        note: expNote,
        is_exceptional_overdraft: isOverdraft,
        overdraft_justification: overdraftReason,
        idempotency_key: expIdemKey,
      });

      onNotify('success', 'Dépense validée', `Sortie de caisse de ${formatCDF(amt)} enregistrée.`);
      setShowExpenseModal(false);
      await onRefresh();
    } catch (err) {
      onNotify('error', 'Dépense refusée', err instanceof Error ? err.message : 'Échec');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenAttachment = async (path: string) => {
    const url = await choraleRepo.getSignedFileUrl(path);
    if (!url) {
      onNotify('error', 'Justificatif inaccessible', 'Impossible de générer le lien sécurisé.');
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleConfirmCancelExpense = async (reason: string) => {
    if (!cancelExpenseTarget || !isOnline) return;
    setBusy(true);
    try {
      await choraleRepo.cancelExpense(cancelExpenseTarget.id, reason);
      onNotify('success', 'Dépense annulée', 'Écriture inverse enregistrée en caisse.');
      setCancelExpenseTarget(null);
      await onRefresh();
    } catch (err) {
      onNotify('error', 'Annulation refusée', err instanceof Error ? err.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateExpenseCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newExpCatName.trim()) return;
    try {
      const created = await choraleRepo.createExpenseCategory({ name: newExpCatName });
      setNewExpCatName('');
      setShowNewExpCat(false);
      await onRefresh();
      setExpCatId(created.id);
      onNotify('success', 'Catégorie de dépense ajoutée', created.name);
    } catch (err) {
      onNotify('error', 'Erreur', err instanceof Error ? err.message : 'Échec');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 sm:text-2xl">
            Caisse centrale &amp; Dépenses
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Solde calculé automatiquement : Solde initial + Total entrées − Total sorties.
          </p>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            {cashSummary && !cashSummary.initial_balance_locked && (
              <button
                type="button"
                onClick={() => setShowInitialModal(true)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                <Lock className="h-4 w-4" />
                <span>Définir solde initial</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setOtherIdemKey(generateIdempotencyKey('aut'));
                setShowOtherReceiptModal(true);
              }}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <ArrowDownLeft className="h-4 w-4 text-emerald-700" />
              <span>Autre recette</span>
            </button>
            <button
              type="button"
              onClick={openExpenseForm}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-blue-900 px-4 text-xs font-semibold text-white hover:bg-blue-800"
            >
              <Plus className="h-4 w-4" />
              <span>Nouvelle dépense</span>
            </button>
          </div>
        )}
      </div>

      {/* Bandeau formule de caisse */}
      <div className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-4">
        <div>
          <span className="text-xs text-slate-500">Solde initial</span>
          <p className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">
            {formatCDF(cashSummary?.initial_balance_cdf ?? 0)}
          </p>
        </div>
        <div>
          <span className="text-xs text-slate-500">+ Total entrées</span>
          <p className="mt-1 font-mono text-base font-bold text-emerald-700 tabular-nums">
            +{formatCDF(cashSummary?.total_entries_cdf ?? 0)}
          </p>
        </div>
        <div>
          <span className="text-xs text-slate-500">− Total sorties</span>
          <p className="mt-1 font-mono text-base font-bold text-red-700 tabular-nums">
            −{formatCDF(cashSummary?.total_exits_cdf ?? 0)}
          </p>
        </div>
        <div className="border-t border-slate-100 pt-3 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-900">
            <Wallet className="h-3.5 w-3.5" /> = Solde actuel
          </span>
          <p className="mt-1 font-mono text-xl font-bold text-blue-900 tabular-nums">
            {formatCDF(cashSummary?.current_balance_cdf ?? 0)}
          </p>
        </div>
      </div>

      {/* Onglets Journal de caisse / Dépenses */}
      <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-200/70 p-1 w-full sm:w-fit">
        <button
          type="button"
          onClick={() => setSubTab('ledger')}
          className={`min-h-[38px] flex-1 sm:flex-initial rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            subTab === 'ledger' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          Journal des mouvements ({transactions.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('expenses')}
          className={`min-h-[38px] flex-1 sm:flex-initial rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            subTab === 'expenses' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          Registre des dépenses ({expenses.length})
        </button>
      </div>

      {subTab === 'ledger' ? (
        <>
          <div className="space-y-3 md:hidden">
            {transactions.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                Aucun mouvement enregistré dans le journal de caisse.
              </div>
            ) : (
              transactions.map((tx) => (
                <div key={tx.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900">{tx.label}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {tx.reference} · {formatDateTimeFR(tx.occurred_at)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {PAYMENT_METHOD_LABELS[tx.payment_method]} · {tx.profiles?.full_name || 'Système'}
                      </p>
                    </div>
                    <p
                      className={`shrink-0 font-mono text-sm font-bold tabular-nums ${
                        tx.direction === 'entree' ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {tx.direction === 'entree' ? '+' : '−'}
                      {formatCDF(tx.amount_cdf)}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3.5">Date &amp; Réf.</th>
                    <th className="px-4 py-3.5">Libellé</th>
                    <th className="px-4 py-3.5">Mode</th>
                    <th className="px-4 py-3.5">Enregistré par</th>
                    <th className="px-4 py-3.5 text-right">Mouvement (CDF)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {transactions.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                        Aucun mouvement enregistré dans le journal de caisse.
                      </td>
                    </tr>
                  ) : (
                    transactions.map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3.5">
                          <p className="font-mono text-xs font-semibold text-slate-900">{tx.reference}</p>
                          <p className="text-xs text-slate-500">{formatDateTimeFR(tx.occurred_at)}</p>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-800">{tx.label}</td>
                        <td className="px-4 py-3.5 text-xs text-slate-600">
                          {PAYMENT_METHOD_LABELS[tx.payment_method]}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-600">
                          {tx.profiles?.full_name || 'Système'}
                        </td>
                        <td
                          className={`px-4 py-3.5 text-right font-mono text-sm font-semibold tabular-nums ${
                            tx.direction === 'entree' ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {tx.direction === 'entree' ? '+' : '−'}
                          {formatCDF(tx.amount_cdf)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="space-y-3 md:hidden">
            {expenses.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                Aucune dépense enregistrée.
              </div>
            ) : (
              expenses.map((exp) => (
                <div key={exp.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">{exp.motif}</p>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {exp.beneficiary} · {exp.expense_categories?.name}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {exp.reference} · {formatDateTimeFR(exp.expense_date)}
                      </p>
                      {exp.status === 'annulee' && (
                        <p className="mt-1 text-xs font-semibold text-red-700">
                          Annulée : {exp.cancellation_reason}
                        </p>
                      )}
                    </div>
                    <p
                      className={`shrink-0 font-mono text-sm font-bold tabular-nums ${
                        exp.status === 'annulee' ? 'text-slate-400 line-through' : 'text-red-700'
                      }`}
                    >
                      −{formatCDF(exp.amount_cdf)}
                    </p>
                  </div>
                  {(exp.attachment_path || (isAdmin && exp.status === 'validee')) && (
                    <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                      {exp.attachment_path && (
                        <button
                          type="button"
                          onClick={() => void handleOpenAttachment(exp.attachment_path!)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Paperclip className="h-3.5 w-3.5" />
                          <span>Justificatif</span>
                        </button>
                      )}
                      {isAdmin && exp.status === 'validee' && (
                        <button
                          type="button"
                          onClick={() => setCancelExpenseTarget(exp)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-200 px-2.5 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          <span>Annuler</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3.5">Réf. &amp; Date</th>
                    <th className="px-4 py-3.5">Motif &amp; Catégorie</th>
                    <th className="px-4 py-3.5">Bénéficiaire</th>
                    <th className="px-4 py-3.5 text-right">Montant</th>
                    <th className="px-4 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {expenses.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                        Aucune dépense enregistrée.
                      </td>
                    </tr>
                  ) : (
                    expenses.map((exp) => (
                      <tr key={exp.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3.5">
                          <p className="font-mono text-xs font-semibold text-slate-900">{exp.reference}</p>
                          <p className="text-xs text-slate-500">{formatDateTimeFR(exp.expense_date)}</p>
                        </td>
                        <td className="px-4 py-3.5 text-xs">
                          <p className="font-semibold text-slate-900">{exp.motif}</p>
                          <p className="text-slate-500">
                            {exp.expense_categories?.name} · {PAYMENT_METHOD_LABELS[exp.payment_method]}
                            {exp.is_exceptional_overdraft ? ' · Dépassement exceptionnel autorisé' : ''}
                          </p>
                          {exp.status === 'annulee' && (
                            <p className="font-semibold text-red-700">Annulée : {exp.cancellation_reason}</p>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-700">{exp.beneficiary}</td>
                        <td
                          className={`px-4 py-3.5 text-right font-mono text-sm font-semibold tabular-nums ${
                            exp.status === 'annulee' ? 'text-slate-400 line-through' : 'text-red-700'
                          }`}
                        >
                          −{formatCDF(exp.amount_cdf)}
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {exp.attachment_path && (
                              <button
                                type="button"
                                onClick={() => void handleOpenAttachment(exp.attachment_path!)}
                                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                              >
                                <Paperclip className="h-3.5 w-3.5" />
                                <span>Justificatif</span>
                              </button>
                            )}
                            {isAdmin && exp.status === 'validee' && (
                              <button
                                type="button"
                                onClick={() => setCancelExpenseTarget(exp)}
                                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-200 px-2.5 text-xs font-medium text-red-700 hover:bg-red-50"
                              >
                                <Ban className="h-3.5 w-3.5" />
                                <span>Annuler</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Modal Solde Initial */}
      {showInitialModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="font-display text-lg font-bold text-slate-900">
              Enregistrer le solde initial de la caisse
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Opération unique à la mise en service. Ce solde ne pourra plus être modifié directement ensuite.
            </p>
            <form onSubmit={(e) => void handleSetInitialBalance(e)} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Solde initial (CDF) *</label>
                <input
                  type="number"
                  min="0"
                  required
                  value={initAmount}
                  onChange={(e) => setInitAmount(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Justification / Procès-verbal *</label>
                <input
                  required
                  value={initReason}
                  onChange={(e) => setInitReason(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowInitialModal(false)}
                  className="min-h-[42px] rounded-xl border border-slate-300 px-4 text-sm"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[42px] rounded-xl bg-blue-900 px-4 text-sm font-semibold text-white"
                >
                  Verrouiller le solde initial
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Autre Recette */}
      {showOtherReceiptModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900">Enregistrer une autre recette</h3>
              <button type="button" onClick={() => setShowOtherReceiptModal(false)} className="p-2 text-slate-500">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handleRecordOtherReceipt(e)} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Type de recette *</label>
                <select
                  value={otherKind}
                  onChange={(e) => setOtherKind(e.target.value as OtherReceiptKind)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                >
                  {Object.entries(OTHER_RECEIPT_KIND_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Libellé *</label>
                <input
                  required
                  value={otherLabel}
                  onChange={(e) => setOtherLabel(e.target.value)}
                  placeholder="Ex : Offrande messe d'action de grâce"
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Montant (CDF) *</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={otherAmount}
                    onChange={(e) => setOtherAmount(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Mode *</label>
                  <select
                    value={otherMethod}
                    onChange={(e) => setOtherMethod(e.target.value as PaymentMethod)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    {Object.entries(PAYMENT_METHOD_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Date et heure *</label>
                <input
                  type="datetime-local"
                  required
                  value={otherDate}
                  onChange={(e) => setOtherDate(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowOtherReceiptModal(false)}
                  className="min-h-[42px] rounded-xl border border-slate-300 px-4 text-sm"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[42px] rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white"
                >
                  {busy ? 'Enregistrement...' : 'Encaisser'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Nouvelle Dépense */}
      {showExpenseModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">Enregistrer une dépense</h3>
                <p className="text-xs text-slate-500">
                  Solde disponible :{' '}
                  <strong className="font-mono text-slate-900">
                    {formatCDF(cashSummary?.current_balance_cdf ?? 0)}
                  </strong>
                </p>
              </div>
              <button type="button" onClick={() => setShowExpenseModal(false)} className="p-2 text-slate-500">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleRecordExpense(e)} className="mt-4 space-y-4">
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">Catégorie *</label>
                  <button
                    type="button"
                    onClick={() => setShowNewExpCat((v) => !v)}
                    className="text-xs font-semibold text-blue-900 hover:underline"
                  >
                    + Catégorie personnalisée
                  </button>
                </div>
                {showNewExpCat ? (
                  <div className="mt-1 flex gap-2">
                    <input
                      value={newExpCatName}
                      onChange={(e) => setNewExpCatName(e.target.value)}
                      placeholder="Nom de la nouvelle catégorie"
                      className="min-h-[40px] flex-1 rounded-xl border border-slate-300 px-3 text-sm"
                    />
                    <button
                      type="button"
                      onClick={(e) => void handleCreateExpenseCategory(e)}
                      className="rounded-xl bg-blue-900 px-3 text-xs font-semibold text-white"
                    >
                      Ajouter
                    </button>
                  </div>
                ) : (
                  <select
                    required
                    value={expCatId}
                    onChange={(e) => setExpCatId(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    {expenseCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Motif de la dépense *</label>
                <input
                  required
                  value={expMotif}
                  onChange={(e) => setExpMotif(e.target.value)}
                  placeholder="Ex : Achat partitions liturgiques"
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Montant (CDF) *</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Bénéficiaire *</label>
                  <input
                    required
                    value={expBeneficiary}
                    onChange={(e) => setExpBeneficiary(e.target.value)}
                    placeholder="Nom ou fournisseur"
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Mode de paiement *</label>
                  <select
                    value={expMethod}
                    onChange={(e) => setExpMethod(e.target.value as PaymentMethod)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    {Object.entries(PAYMENT_METHOD_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Date et heure *</label>
                  <input
                    type="datetime-local"
                    required
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Justificatif photo ou PDF (facultatif)
                </label>
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  onChange={(e) => setExpFile(e.target.files?.[0] ?? null)}
                  className="mt-1 block w-full text-xs text-slate-600"
                />
              </div>

              {Number(expAmount) > Number(cashSummary?.current_balance_cdf ?? 0) && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                  <p className="font-semibold">
                    Attention : ce montant dépasse le solde disponible ({formatCDF(cashSummary?.current_balance_cdf ?? 0)}).
                  </p>
                  <label className="mt-2 flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={isOverdraft}
                      onChange={(e) => setIsOverdraft(e.target.checked)}
                    />
                    Autorisation exceptionnelle justifiée et auditée
                  </label>
                  {isOverdraft && (
                    <textarea
                      required
                      rows={2}
                      value={overdraftReason}
                      onChange={(e) => setOverdraftReason(e.target.value)}
                      placeholder="Justification obligatoire du dépassement..."
                      className="mt-2 w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowExpenseModal(false)}
                  className="min-h-[44px] rounded-xl border border-slate-300 px-4 text-sm"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={busy || !isOnline}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-blue-900 px-5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  <ArrowUpRight className="h-4 w-4" />
                  <span>{busy ? 'Validation...' : 'Valider la dépense'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(cancelExpenseTarget)}
        title="Annuler cette dépense ?"
        description={`Une écriture inverse de +${formatCDF(cancelExpenseTarget?.amount_cdf ?? 0)} sera enregistrée en caisse.`}
        confirmLabel="Confirmer l'annulation"
        requireReason
        danger
        loading={busy}
        onCancel={() => setCancelExpenseTarget(null)}
        onConfirm={handleConfirmCancelExpense}
      />
    </div>
  );
};
