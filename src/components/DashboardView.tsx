import React from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Plus,
  Users,
  Wallet,
} from 'lucide-react';
import type {
  Campaign,
  CampaignParticipant,
  CashSummary,
  CashTransaction,
  Chorister,
  Contribution,
  Expense,
} from '../types/database';
import { formatCDF, formatDateFR } from '../utils/formatters';
import { FinancialCharts } from './FinancialCharts';

interface DashboardViewProps {
  isAdmin: boolean;
  cashSummary: CashSummary | null;
  choristers: Chorister[];
  campaigns: Campaign[];
  participants: CampaignParticipant[];
  contributions: Contribution[];
  expenses: Expense[];
  transactions: CashTransaction[];
  onQuickAction: (action: 'new_contribution' | 'new_expense' | 'campaigns' | 'cash') => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  isAdmin,
  cashSummary,
  choristers,
  campaigns,
  participants,
  contributions,
  expenses,
  transactions,
  onQuickAction,
}) => {
  const activeChoristers = choristers.filter((c) => c.status === 'actif').length;
  const activeCampaigns = campaigns.filter((c) => c.status === 'active');

  const now = new Date();
  const monthContributionsTotal = contributions
    .filter((c) => {
      if (c.status !== 'validee') return false;
      const d = new Date(c.paid_at);
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    })
    .reduce((sum, c) => sum + Number(c.amount_cdf), 0);

  // Alertes sur campagnes actives incomplètes
  const campaignAlerts = activeCampaigns
    .map((camp) => {
      const campParts = participants.filter((p) => p.campaign_id === camp.id);
      const expected = campParts.reduce((s, p) => s + Number(p.expected_amount), 0);
      const paid = campParts.reduce((s, p) => s + Number(p.paid_amount), 0);
      const remaining = Math.max(0, expected - paid);
      const pct = expected > 0 ? Math.min(100, Math.round((paid / expected) * 100)) : 0;
      const unpaidCount = campParts.filter((p) => Number(p.paid_amount) < Number(p.expected_amount)).length;
      return { camp, expected, paid, remaining, pct, unpaidCount };
    })
    .filter((item) => item.remaining > 0 || item.unpaidCount > 0);

  const recentContributions = contributions.slice(0, 5);
  const recentExpenses = expenses.slice(0, 5);

  return (
    <div className="space-y-6">
      {/* En-tête d'actions rapides */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 sm:text-2xl">
            Tableau de bord financier
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Situation en temps réel de la Caisse Centrale et des cotisations (CDF).
          </p>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onQuickAction('new_contribution')}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>Nouvelle contribution</span>
            </button>
            <button
              type="button"
              onClick={() => onQuickAction('new_expense')}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <ArrowUpRight className="h-4 w-4 text-red-700" />
              <span>Enregistrer dépense</span>
            </button>
          </div>
        )}
      </div>

      {/* Cartes KPI principales */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Solde actuel de la caisse</span>
            <Wallet className="h-4 w-4 text-blue-900" />
          </div>
          <p className="mt-3 font-mono text-2xl font-bold text-slate-900 tabular-nums sm:text-3xl">
            {formatCDF(cashSummary?.current_balance_cdf ?? 0)}
          </p>
          <p className="mt-2 text-xs text-slate-500">
            Solde initial :{' '}
            <span className="font-mono font-medium text-slate-700 tabular-nums">
              {formatCDF(cashSummary?.initial_balance_cdf ?? 0)}
            </span>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total des entrées / sorties</span>
            <ArrowDownLeft className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <span className="text-xs text-slate-500">Entrées</span>
              <p className="font-mono text-lg font-bold text-emerald-700 tabular-nums">
                {formatCDF(cashSummary?.total_entries_cdf ?? 0)}
              </p>
            </div>
            <div className="text-right">
              <span className="text-xs text-slate-500">Sorties</span>
              <p className="font-mono text-lg font-bold text-red-700 tabular-nums">
                {formatCDF(cashSummary?.total_exits_cdf ?? 0)}
              </p>
            </div>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Contributions du mois :{' '}
            <span className="font-mono font-semibold text-slate-800 tabular-nums">
              {formatCDF(monthContributionsTotal)}
            </span>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:col-span-2 xl:col-span-1">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Choristes &amp; Campagnes</span>
            <Users className="h-4 w-4 text-blue-900" />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-4">
            <div>
              <span className="text-xs text-slate-500">Choristes actifs</span>
              <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {activeChoristers}
              </p>
            </div>
            <div>
              <span className="text-xs text-slate-500">Campagnes actives</span>
              <p className="font-mono text-2xl font-bold text-blue-900 tabular-nums">
                {activeCampaigns.length}
              </p>
            </div>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Total fiches enregistrées : {choristers.length}
          </p>
        </div>
      </div>

      {/* Graphiques financiers réels */}
      <FinancialCharts
        transactions={transactions}
        initialBalance={Number(cashSummary?.initial_balance_cdf ?? 0)}
      />

      {/* Alertes campagnes incomplètes */}
      {campaignAlerts.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-5 w-5 text-amber-700" />
              <h3 className="font-display text-base font-semibold text-slate-900">
                Alertes sur les campagnes incomplètes
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onQuickAction('campaigns')}
              className="text-xs font-semibold text-blue-900 hover:underline"
            >
              Voir toutes les campagnes
            </button>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {campaignAlerts.slice(0, 4).map(({ camp, expected, paid, remaining, pct, unpaidCount }) => (
              <div
                key={camp.id}
                className="rounded-xl border border-amber-200/80 bg-white p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-sm font-semibold text-slate-900">{camp.name}</p>
                  <span className="font-mono text-xs font-semibold text-amber-800 tabular-nums">
                    {pct}%
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full bg-blue-900" style={{ width: `${pct}%` }} />
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>
                    Collecté : <strong className="font-mono tabular-nums">{formatCDF(paid)}</strong> /{' '}
                    <span className="font-mono tabular-nums">{formatCDF(expected)}</span>
                  </span>
                  <span className="font-medium text-amber-800">
                    Reste : <span className="font-mono tabular-nums">{formatCDF(remaining)}</span> · {unpaidCount} en attente
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Dernières contributions & Dernières dépenses */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Dernières contributions
          </h3>
          {recentContributions.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">Aucune contribution enregistrée pour le moment.</p>
          ) : (
            <div className="mt-3 divide-y divide-slate-100">
              {recentContributions.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {c.choristers ? `${c.choristers.nom} ${c.choristers.prenom}` : 'Choriste'}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {c.contribution_categories?.name || 'Cotisation'} · {formatDateFR(c.paid_at)}
                      {c.status === 'annulee' ? ' · Annulée' : ''}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 font-mono text-sm font-semibold tabular-nums ${
                      c.status === 'annulee' ? 'text-slate-400 line-through' : 'text-emerald-700'
                    }`}
                  >
                    +{formatCDF(c.amount_cdf)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Dernières dépenses
          </h3>
          {recentExpenses.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">Aucune dépense enregistrée pour le moment.</p>
          ) : (
            <div className="mt-3 divide-y divide-slate-100">
              {recentExpenses.map((exp) => (
                <div key={exp.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">{exp.motif}</p>
                    <p className="truncate text-xs text-slate-500">
                      {exp.beneficiary} · {exp.expense_categories?.name || 'Dépense'} · {formatDateFR(exp.expense_date)}
                      {exp.status === 'annulee' ? ' · Annulée' : ''}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 font-mono text-sm font-semibold tabular-nums ${
                      exp.status === 'annulee' ? 'text-slate-400 line-through' : 'text-red-700'
                    }`}
                  >
                    -{formatCDF(exp.amount_cdf)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
