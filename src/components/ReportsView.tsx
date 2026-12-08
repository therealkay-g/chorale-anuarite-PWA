import React, { useMemo, useState } from 'react';
import { FileDown, FileSpreadsheet } from 'lucide-react';
import { exportGeneralReportExcel } from '../services/excelService';
import { downloadBlob, generateGeneralReportPDF } from '../services/pdfService';
import type {
  Campaign,
  CampaignParticipant,
  CashSummary,
  CashTransaction,
  Chorister,
  Contribution,
  ContributionCategory,
  Expense,
} from '../types/database';
import {
  PAYMENT_METHOD_LABELS,
  formatCDF,
  formatDateFR,
  formatDateTimeFR,
  toLocalDateInputValue,
} from '../utils/formatters';

type ReportKind =
  | 'journalier'
  | 'hebdomadaire'
  | 'mensuel'
  | 'annuel'
  | 'recettes'
  | 'depenses'
  | 'caisse'
  | 'par_choriste'
  | 'par_categorie'
  | 'par_campagne';

interface ReportsViewProps {
  cashSummary: CashSummary | null;
  transactions: CashTransaction[];
  contributions: Contribution[];
  expenses: Expense[];
  choristers: Chorister[];
  categories: ContributionCategory[];
  campaigns: Campaign[];
  participants: CampaignParticipant[];
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const REPORT_OPTIONS: Array<{ id: ReportKind; label: string }> = [
  { id: 'journalier', label: 'Rapport journalier' },
  { id: 'hebdomadaire', label: 'Rapport hebdomadaire' },
  { id: 'mensuel', label: 'Rapport mensuel' },
  { id: 'annuel', label: 'Rapport annuel' },
  { id: 'recettes', label: 'Rapport des recettes' },
  { id: 'depenses', label: 'Rapport des dépenses' },
  { id: 'caisse', label: 'Rapport complet de caisse' },
  { id: 'par_choriste', label: 'Contributions par choriste' },
  { id: 'par_categorie', label: 'Rapport par catégorie' },
  { id: 'par_campagne', label: 'Rapport par campagne' },
];

export const ReportsView: React.FC<ReportsViewProps> = ({
  cashSummary,
  transactions,
  contributions,
  expenses,
  choristers,
  categories,
  campaigns,
  participants,
  onNotify,
}) => {
  const [kind, setKind] = useState<ReportKind>('mensuel');
  const [refDate, setRefDate] = useState(toLocalDateInputValue());

  const reportData = useMemo(() => {
    const target = new Date(refDate || new Date().toISOString().slice(0, 10));
    const y = target.getFullYear();
    const m = target.getMonth();
    const d = target.getDate();

    const sameDay = (iso: string) => {
      const dt = new Date(iso);
      return dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d;
    };
    const sameWeek = (iso: string) => {
      const dt = new Date(iso).getTime();
      const start = new Date(target);
      start.setDate(d - ((target.getDay() + 6) % 7));
      start.setHours(0, 0, 0, 0);
      const end = new Date(start);
      end.setDate(start.getDate() + 7);
      return dt >= start.getTime() && dt < end.getTime();
    };
    const sameMonth = (iso: string) => {
      const dt = new Date(iso);
      return dt.getFullYear() === y && dt.getMonth() === m;
    };
    const sameYear = (iso: string) => new Date(iso).getFullYear() === y;

    if (kind === 'journalier' || kind === 'hebdomadaire' || kind === 'mensuel' || kind === 'annuel' || kind === 'caisse') {
      const filtered = transactions.filter((tx) => {
        if (kind === 'journalier') return sameDay(tx.occurred_at);
        if (kind === 'hebdomadaire') return sameWeek(tx.occurred_at);
        if (kind === 'mensuel') return sameMonth(tx.occurred_at);
        if (kind === 'annuel') return sameYear(tx.occurred_at);
        return true;
      });
      const ent = filtered.filter((t) => t.direction === 'entree').reduce((s, t) => s + Number(t.amount_cdf), 0);
      const sort = filtered.filter((t) => t.direction === 'sortie').reduce((s, t) => s + Number(t.amount_cdf), 0);

      return {
        title: REPORT_OPTIONS.find((o) => o.id === kind)?.label ?? 'Rapport',
        subtitle: kind === 'caisse' ? `Solde actuel : ${formatCDF(cashSummary?.current_balance_cdf ?? 0)}` : `Date de référence : ${formatDateFR(refDate)}`,
        summary: [
          ['Total entrées période', formatCDF(ent)],
          ['Total sorties période', formatCDF(sort)],
          ['Solde net période', formatCDF(ent - sort)],
          ['Solde actuel Caisse Centrale', formatCDF(cashSummary?.current_balance_cdf ?? 0)],
        ] as Array<[string, string]>,
        columns: ['Référence', 'Date', 'Libellé', 'Type', 'Mode', 'Montant (CDF)'],
        rows: filtered.map((t) => [
          t.reference,
          formatDateTimeFR(t.occurred_at),
          t.label,
          t.direction === 'entree' ? 'Entrée' : 'Sortie',
          PAYMENT_METHOD_LABELS[t.payment_method],
          `${t.direction === 'entree' ? '+' : '-'}${formatCDF(t.amount_cdf)}`,
        ]),
      };
    }

    if (kind === 'recettes') {
      const entries = transactions.filter((t) => t.direction === 'entree');
      const total = entries.reduce((s, t) => s + Number(t.amount_cdf), 0);
      return {
        title: 'Rapport des recettes',
        subtitle: `Toutes les entrées en caisse (${entries.length} opérations)`,
        summary: [['Total des recettes', formatCDF(total)]] as Array<[string, string]>,
        columns: ['Référence', 'Date', 'Source', 'Libellé', 'Mode', 'Montant (CDF)'],
        rows: entries.map((t) => [
          t.reference,
          formatDateTimeFR(t.occurred_at),
          t.source_type,
          t.label,
          PAYMENT_METHOD_LABELS[t.payment_method],
          formatCDF(t.amount_cdf),
        ]),
      };
    }

    if (kind === 'depenses') {
      const valid = expenses.filter((e) => e.status === 'validee');
      const total = valid.reduce((s, e) => s + Number(e.amount_cdf), 0);
      return {
        title: 'Rapport des dépenses',
        subtitle: `${valid.length} dépenses validées`,
        summary: [['Total des dépenses validées', formatCDF(total)]] as Array<[string, string]>,
        columns: ['Référence', 'Date', 'Catégorie', 'Motif', 'Bénéficiaire', 'Statut', 'Montant (CDF)'],
        rows: expenses.map((e) => [
          e.reference,
          formatDateTimeFR(e.expense_date),
          e.expense_categories?.name || '—',
          e.motif,
          e.beneficiary,
          e.status === 'validee' ? 'Validée' : 'Annulée',
          formatCDF(e.amount_cdf),
        ]),
      };
    }

    if (kind === 'par_choriste') {
      const rows = choristers.map((ch) => {
        const valid = contributions.filter((c) => c.chorister_id === ch.id && c.status === 'validee');
        const total = valid.reduce((s, c) => s + Number(c.amount_cdf), 0);
        const rem = participants
          .filter((p) => p.chorister_id === ch.id)
          .reduce((s, p) => s + Math.max(0, Number(p.expected_amount) - Number(p.paid_amount)), 0);
        return [
          `${ch.nom} ${ch.postnom} ${ch.prenom}`,
          ch.pupitre || '—',
          ch.whatsapp_number,
          String(valid.length),
          formatCDF(total),
          formatCDF(rem),
        ];
      });
      return {
        title: 'Contributions par choriste',
        subtitle: `${choristers.length} choristes enregistrés`,
        summary: [
          [
            'Total général contribué',
            formatCDF(
              contributions
                .filter((c) => c.status === 'validee')
                .reduce((s, c) => s + Number(c.amount_cdf), 0)
            ),
          ],
        ] as Array<[string, string]>,
        columns: ['Choriste', 'Pupitre', 'WhatsApp', 'Nb paiements', 'Total payé (CDF)', 'Reste campagnes (CDF)'],
        rows,
      };
    }

    if (kind === 'par_categorie') {
      const rows = categories.map((cat) => {
        const valid = contributions.filter((c) => c.category_id === cat.id && c.status === 'validee');
        const total = valid.reduce((s, c) => s + Number(c.amount_cdf), 0);
        return [cat.name, cat.nature, String(valid.length), formatCDF(total)];
      });
      return {
        title: 'Rapport par catégorie de cotisation',
        subtitle: `${categories.length} catégories`,
        summary: [] as Array<[string, string]>,
        columns: ['Catégorie', 'Nature', 'Nb contributions', 'Montant total (CDF)'],
        rows,
      };
    }

    // par_campagne
    const rows = campaigns.map((camp) => {
      const parts = participants.filter((p) => p.campaign_id === camp.id);
      const expected = parts.reduce((s, p) => s + Number(p.expected_amount), 0);
      const paid = parts.reduce((s, p) => s + Number(p.paid_amount), 0);
      const pct = expected > 0 ? Math.round((paid / expected) * 100) : 0;
      return [
        camp.name,
        camp.contribution_categories?.name || '—',
        `${parts.length}`,
        formatCDF(expected),
        formatCDF(paid),
        formatCDF(Math.max(0, expected - paid)),
        `${pct}%`,
      ];
    });
    return {
      title: 'Rapport par campagne',
      subtitle: `${campaigns.length} campagnes`,
      summary: [] as Array<[string, string]>,
      columns: ['Campagne', 'Catégorie', 'Participants', 'Attendu (CDF)', 'Payé (CDF)', 'Restant (CDF)', 'Taux'],
      rows,
    };
  }, [kind, refDate, transactions, cashSummary, expenses, choristers, contributions, participants, categories, campaigns]);

  const handleExportPdf = async () => {
    const { blob, filename } = await generateGeneralReportPDF({
      title: reportData.title,
      subtitle: reportData.subtitle,
      columns: reportData.columns,
      rows: reportData.rows,
      summaryLines: reportData.summary,
    });
    downloadBlob(blob, filename);
    onNotify('success', 'Export PDF prêt', filename);
  };

  const handleExportExcel = async () => {
    try {
      const slug = kind;
      await exportGeneralReportExcel({
        sheetName: reportData.title,
        filename: `Chorale_Anuarite_${slug}_${refDate}.xlsx`,
        columns: reportData.columns,
        rows: reportData.rows,
        summaryRows: reportData.summary,
      });
      onNotify('success', 'Export Excel (.xlsx) prêt', `Chorale_Anuarite_${slug}_${refDate}.xlsx`);
    } catch (err) {
      onNotify('error', 'Erreur export Excel', err instanceof Error ? err.message : 'Échec');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 sm:text-2xl">
            Rapports financiers officiels
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Calculés à partir des données réelles PostgreSQL et exportables en PDF et Excel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExportPdf()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-900 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
          >
            <FileDown className="h-4 w-4" />
            <span>Exporter PDF</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportExcel()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-emerald-700 bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>Exporter Excel (.xlsx)</span>
          </button>
        </div>
      </div>

      {/* Sélecteur de rapport */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as ReportKind)}
          className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900"
        >
          {REPORT_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>

        {['journalier', 'hebdomadaire', 'mensuel', 'annuel'].includes(kind) && (
          <input
            type="date"
            value={refDate}
            onChange={(e) => setRefDate(e.target.value)}
            className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
        )}
      </div>

      {/* Synthèse du rapport */}
      {reportData.summary.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {reportData.summary.map(([lbl, val]) => (
            <div key={lbl} className="rounded-2xl border border-slate-200 bg-white p-4">
              <span className="text-xs text-slate-500">{lbl}</span>
              <p className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">{val}</p>
            </div>
          ))}
        </div>
      )}

      {/* Aperçu tabulaire */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
              <tr>
                {reportData.columns.map((col) => (
                  <th key={col} className="px-4 py-3">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reportData.rows.length === 0 ? (
                <tr>
                  <td colSpan={reportData.columns.length} className="px-4 py-8 text-center text-slate-500">
                    Aucune donnée disponible pour ce rapport.
                  </td>
                </tr>
              ) : (
                reportData.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70">
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-4 py-3 text-slate-800">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
