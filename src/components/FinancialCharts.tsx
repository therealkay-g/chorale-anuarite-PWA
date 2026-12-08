import React, { useMemo, useState } from 'react';
import type { CashTransaction } from '../types/database';
import { MONTH_NAMES_FR, formatCDF } from '../utils/formatters';

interface FinancialChartsProps {
  transactions: CashTransaction[];
  initialBalance: number;
}

export const FinancialCharts: React.FC<FinancialChartsProps> = ({
  transactions,
  initialBalance,
}) => {
  const [activeMonthIdx, setActiveMonthIdx] = useState<number | null>(null);

  const monthlySeries = useMemo(() => {
    const now = new Date();
    const months: Array<{
      key: string;
      label: string;
      year: number;
      month: number;
      entries: number;
      exits: number;
      endBalance: number;
    }> = [];

    for (let offset = 5; offset >= 0; offset -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      const year = d.getFullYear();
      const month = d.getMonth() + 1;
      const key = `${year}-${String(month).padStart(2, '0')}`;
      const label = `${MONTH_NAMES_FR[d.getMonth()].slice(0, 4)}.`;
      months.push({ key, label, year, month, entries: 0, exits: 0, endBalance: initialBalance });
    }

    const sortedTx = [...transactions].sort(
      (a, b) => new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime()
    );

    for (const tx of sortedTx) {
      const dt = new Date(tx.occurred_at);
      const txKey = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const bucket = months.find((m) => m.key === txKey);
      if (bucket) {
        if (tx.direction === 'entree') bucket.entries += Number(tx.amount_cdf);
        else bucket.exits += Number(tx.amount_cdf);
      }
    }

    // Solde cumulé à la fin de chaque mois affiché
    for (const m of months) {
      const periodEnd = new Date(m.year, m.month, 1).getTime();
      let bal = Number(initialBalance);
      for (const tx of sortedTx) {
        if (new Date(tx.occurred_at).getTime() < periodEnd) {
          bal += tx.direction === 'entree' ? Number(tx.amount_cdf) : -Number(tx.amount_cdf);
        }
      }
      m.endBalance = bal;
    }

    return months;
  }, [transactions, initialBalance]);

  const maxFlow = Math.max(
    1000,
    ...monthlySeries.flatMap((m) => [m.entries, m.exits])
  );
  const balances = monthlySeries.map((m) => m.endBalance);
  const minBal = Math.min(0, ...balances);
  const maxBal = Math.max(1000, ...balances);
  const balSpan = Math.max(1, maxBal - minBal);

  const focused = activeMonthIdx !== null ? monthlySeries[activeMonthIdx] : monthlySeries[monthlySeries.length - 1];

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
      {/* Graphique Recettes vs Dépenses */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              Recettes et dépenses (6 derniers mois)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {focused
                ? `${focused.label} ${focused.year} : +${formatCDF(focused.entries)} / -${formatCDF(focused.exits)}`
                : 'Données réelles du journal de caisse'}
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-600" />
              Entrées
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-red-600" />
              Sorties
            </span>
          </div>
        </div>

        <div className="mt-5 h-52">
          <svg viewBox="0 0 420 180" className="h-full w-full overflow-visible" role="img" aria-label="Graphique des recettes et dépenses">
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const y = 148 - t * 124;
              return (
                <line
                  key={t}
                  x1={10}
                  x2={410}
                  y1={y}
                  y2={y}
                  stroke="#E2E8F0"
                  strokeDasharray={t === 0 ? undefined : '3 3'}
                />
              );
            })}

            {monthlySeries.map((m, i) => {
              const groupX = 24 + i * 64;
              const entryH = Math.max(2, (m.entries / maxFlow) * 124);
              const exitH = Math.max(2, (m.exits / maxFlow) * 124);
              const isSelected = activeMonthIdx === i;

              return (
                <g
                  key={m.key}
                  className="cursor-pointer"
                  onMouseEnter={() => setActiveMonthIdx(i)}
                  onClick={() => setActiveMonthIdx(i)}
                >
                  <rect
                    x={groupX - 4}
                    y={16}
                    width={46}
                    height={148}
                    rx={6}
                    fill={isSelected ? '#F1F5F9' : 'transparent'}
                  />
                  <rect
                    x={groupX}
                    y={148 - (m.entries > 0 ? entryH : 0)}
                    width={16}
                    height={m.entries > 0 ? entryH : 2}
                    rx={3}
                    fill={m.entries > 0 ? '#16A34A' : '#CBD5E1'}
                  />
                  <rect
                    x={groupX + 20}
                    y={148 - (m.exits > 0 ? exitH : 0)}
                    width={16}
                    height={m.exits > 0 ? exitH : 2}
                    rx={3}
                    fill={m.exits > 0 ? '#DC2626' : '#E2E8F0'}
                  />
                  <text
                    x={groupX + 18}
                    y={168}
                    textAnchor="middle"
                    className="fill-slate-600 text-[10px] font-medium"
                  >
                    {m.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Évolution du solde */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              Évolution du solde de caisse
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {focused
                ? `Solde fin ${focused.label} ${focused.year} : ${formatCDF(focused.endBalance)}`
                : 'Solde cumulé en CDF'}
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-blue-900 tabular-nums">
            {formatCDF(monthlySeries[monthlySeries.length - 1]?.endBalance ?? initialBalance)}
          </span>
        </div>

        <div className="mt-5 h-52">
          <svg viewBox="0 0 420 180" className="h-full w-full overflow-visible" role="img" aria-label="Courbe d'évolution du solde">
            {[0, 0.5, 1].map((t) => {
              const y = 148 - t * 124;
              return <line key={t} x1={16} x2={404} y1={y} y2={y} stroke="#E2E8F0" strokeDasharray="3 3" />;
            })}

            {(() => {
              const pts = monthlySeries.map((m, i) => {
                const x = 36 + i * 68;
                const y = 148 - ((m.endBalance - minBal) / balSpan) * 120;
                return { x, y, m, i };
              });
              const linePath = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
              const areaPath = `${linePath} L ${pts[pts.length - 1].x} 148 L ${pts[0].x} 148 Z`;

              return (
                <>
                  <path d={areaPath} fill="#1E3A8A" fillOpacity="0.08" />
                  <path d={linePath} fill="none" stroke="#1E3A8A" strokeWidth="2.5" strokeLinejoin="round" />
                  {pts.map(({ x, y, m, i }) => (
                    <g
                      key={m.key}
                      className="cursor-pointer"
                      onMouseEnter={() => setActiveMonthIdx(i)}
                      onClick={() => setActiveMonthIdx(i)}
                    >
                      <circle cx={x} cy={y} r={activeMonthIdx === i ? 6 : 4} fill="#1E3A8A" stroke="#FFFFFF" strokeWidth="2" />
                      <text x={x} y={168} textAnchor="middle" className="fill-slate-600 text-[10px] font-medium">
                        {m.label}
                      </text>
                    </g>
                  ))}
                </>
              );
            })()}
          </svg>
        </div>
      </div>
    </div>
  );
};
