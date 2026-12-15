import React, { useState } from 'react';
import { areConsecutiveFinancialYears, formatUgx } from '../engine/comparativeEngine';
import type { DashboardYearIndicators } from '../engine/comparativeEngine';

interface SeriesDef {
  key: string;
  label: string;
  color: string;
  values: Array<number | null>;
}

interface MiniChartProps {
  title: string;
  subtitle: string;
  years: string[];
  series: SeriesDef[];
  kind: 'bar' | 'line';
}

function formatCompactUgx(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(0)}K`;
  return `${sign}${abs.toFixed(0)}`;
}

const FinancialChartCard: React.FC<MiniChartProps> = ({
  title,
  subtitle,
  years,
  series,
  kind,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const allVals = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  const hasData = allVals.length > 0 && years.length > 0;

  const minRaw = hasData ? Math.min(0, ...allVals) : 0;
  const maxRaw = hasData ? Math.max(0, ...allVals) : 100;
  const span = maxRaw - minRaw || 1;
  const padMax = maxRaw + span * 0.1;
  const padMin = minRaw < 0 ? minRaw - span * 0.08 : 0;
  const totalRange = padMax - padMin || 1;

  const width = 460;
  const height = 210;
  const margin = { top: 16, right: 16, bottom: 32, left: 56 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;

  const yFor = (val: number) => margin.top + plotH - ((val - padMin) / totalRange) * plotH;
  const zeroY = yFor(0);

  const ticks = 4;
  const yTicks = Array.from({ length: ticks + 1 }, (_, i) => padMin + (totalRange * i) / ticks);

  return (
    <div className="border border-slate-200 bg-white p-4">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
          <p className="text-xs text-slate-500">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {series.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <span className="h-2 w-2 rounded-xs" style={{ backgroundColor: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      </div>

      {!hasData ? (
        <div className="flex h-44 items-center justify-center border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500">
          N/A — Required figures not present in uploaded returns
        </div>
      ) : (
        <div className="relative">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-48 w-full overflow-visible select-none"
            onMouseLeave={() => setHoverIdx(null)}
          >
            {/* Gridlines */}
            {yTicks.map((t, i) => {
              const y = yFor(t);
              return (
                <g key={i}>
                  <line
                    x1={margin.left}
                    y1={y}
                    x2={width - margin.right}
                    y2={y}
                    stroke={Math.abs(t) < 0.01 ? '#94a3b8' : '#e2e8f0'}
                    strokeDasharray={Math.abs(t) < 0.01 ? undefined : '2,2'}
                  />
                  <text
                    x={margin.left - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-slate-500 text-[10px] font-mono"
                  >
                    {formatCompactUgx(t)}
                  </text>
                </g>
              );
            })}

            {/* Bars or Lines */}
            {kind === 'bar' &&
              years.map((yr, yi) => {
                const groupW = plotW / years.length;
                const barAreaW = Math.min(groupW * 0.68, 72);
                const barW = Math.max(8, (barAreaW - (series.length - 1) * 4) / series.length);
                const groupStart = margin.left + yi * groupW + (groupW - barAreaW) / 2;
                const xCenter = margin.left + yi * groupW + groupW / 2;

                return (
                  <g
                    key={`${yr}_${yi}`}
                    onMouseEnter={() => setHoverIdx(yi)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={margin.left + yi * groupW}
                      y={margin.top}
                      width={groupW}
                      height={plotH}
                      fill={hoverIdx === yi ? '#f8fafc' : 'transparent'}
                    />
                    {series.map((s, si) => {
                      const val = s.values[yi];
                      if (val === null) return null;
                      const topY = val >= 0 ? yFor(val) : zeroY;
                      const barH = Math.max(2, Math.abs(yFor(val) - zeroY));
                      return (
                        <rect
                          key={s.key}
                          x={groupStart + si * (barW + 4)}
                          y={topY}
                          width={barW}
                          height={barH}
                          fill={s.color}
                          rx={2}
                          opacity={hoverIdx === null || hoverIdx === yi ? 0.92 : 0.45}
                        />
                      );
                    })}
                    <text
                      x={xCenter}
                      y={height - 10}
                      textAnchor="middle"
                      className="fill-slate-600 text-[11px] font-medium"
                    >
                      {yr}
                    </text>
                  </g>
                );
              })}

            {kind === 'line' && (
              <>
                {series.map((s) => {
                  const pts = years
                    .map((_, yi) => {
                      const val = s.values[yi];
                      if (val === null) return null;
                      const x =
                        years.length === 1
                          ? margin.left + plotW / 2
                          : margin.left + (yi * plotW) / (years.length - 1);
                      return { x, y: yFor(val), yi, val };
                    })
                    .filter((p): p is { x: number; y: number; yi: number; val: number } => p !== null);

                  const pathD =
                    pts.length > 1
                      ? pts.map((p, idx) => {
                          const previousPoint = pts[idx - 1];
                          const canConnect =
                            previousPoint !== undefined &&
                            p.yi === previousPoint.yi + 1 &&
                            areConsecutiveFinancialYears(years[previousPoint.yi], years[p.yi]);
                          return `${canConnect ? 'L' : 'M'} ${p.x} ${p.y}`;
                        }).join(' ')
                      : '';

                  return (
                    <g key={s.key}>
                      {pathD && (
                        <path
                          d={pathD}
                          fill="none"
                          stroke={s.color}
                          strokeWidth={2.25}
                          strokeLinejoin="round"
                        />
                      )}
                      {pts.map((p) => (
                        <circle
                          key={p.yi}
                          cx={p.x}
                          cy={p.y}
                          r={hoverIdx === p.yi ? 5 : 3.5}
                          fill={s.color}
                          stroke="#ffffff"
                          strokeWidth={1.5}
                        />
                      ))}
                    </g>
                  );
                })}
                {years.map((yr, yi) => {
                  const x =
                    years.length === 1
                      ? margin.left + plotW / 2
                      : margin.left + (yi * plotW) / (years.length - 1);
                  const sliceW = plotW / years.length;
                  return (
                    <g key={`${yr}_${yi}`} onMouseEnter={() => setHoverIdx(yi)} className="cursor-pointer">
                      <rect
                        x={x - sliceW / 2}
                        y={margin.top}
                        width={sliceW}
                        height={plotH}
                        fill="transparent"
                      />
                      <text
                        x={x}
                        y={height - 10}
                        textAnchor="middle"
                        className="fill-slate-600 text-[11px] font-medium"
                      >
                        {yr}
                      </text>
                    </g>
                  );
                })}
              </>
            )}
          </svg>

          {hoverIdx !== null && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs">
              <span className="font-semibold text-slate-800">{years[hoverIdx]}</span>
              <div className="flex flex-wrap gap-4">
                {series.map((s) => (
                  <span key={s.key} className="font-mono-num text-slate-700">
                    <span className="text-slate-500">{s.label}:</span>{' '}
                    {s.values[hoverIdx] !== null ? `UGX ${formatUgx(s.values[hoverIdx])}` : 'Missing'}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const TrendChartsGrid: React.FC<{ indicators: DashboardYearIndicators[] }> = ({
  indicators,
}) => {
  const years = indicators.map((i) => i.financialYear);
  const hasSkippedFinancialYears = indicators.some((item, index) =>
    index > 0 && !areConsecutiveFinancialYears(indicators[index - 1].financialYear, item.financialYear)
  );

  return (
    <div className="space-y-4">
      {hasSkippedFinancialYears && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-xs leading-relaxed text-sky-900">
          The uploaded returns contain gaps between financial years. Charts show the selected return snapshots only; omitted years are not interpolated or annualised, and line charts break across those gaps.
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <FinancialChartCard
        title="Sales & Gross Profit Trend"
        subtitle="Turnover vs Gross Profit across extracted returns (UGX)"
        years={years}
        kind="bar"
        series={[
          { key: 'sales', label: 'Sales', color: '#0f172a', values: indicators.map((i) => i.sales) },
          {
            key: 'gp',
            label: 'Gross Profit',
            color: '#0284c7',
            values: indicators.map((i) => i.grossProfit),
          },
        ]}
      />

      <FinancialChartCard
        title="Profitability Trend (PBT & PAT)"
        subtitle="Profit before tax vs profit after tax (UGX)"
        years={years}
        kind="line"
        series={[
          {
            key: 'pbt',
            label: 'PBT',
            color: '#0f172a',
            values: indicators.map((i) => i.profitBeforeTax),
          },
          {
            key: 'pat',
            label: 'PAT',
            color: '#16a34a',
            values: indicators.map((i) => i.profitAfterTax),
          },
        ]}
      />

      <FinancialChartCard
        title="Inventory Trend"
        subtitle="Closing inventory balance reported on Balance Sheet (UGX)"
        years={years}
        kind="bar"
        series={[
          {
            key: 'inv',
            label: 'Inventory',
            color: '#d97706',
            values: indicators.map((i) => i.inventory),
          },
        ]}
      />

      <FinancialChartCard
        title="Debtors & Creditors Trend"
        subtitle="Trade receivables vs trade payables comparison (UGX)"
        years={years}
        kind="bar"
        series={[
          {
            key: 'debtors',
            label: 'Trade Receivables',
            color: '#2563eb',
            values: indicators.map((i) => i.tradeReceivables),
          },
          {
            key: 'creditors',
            label: 'Trade Payables',
            color: '#64748b',
            values: indicators.map((i) => i.tradePayables),
          },
        ]}
      />

      <FinancialChartCard
        title="Asset & Liability Structure"
        subtitle="Gross assets vs total liabilities vs net assets (UGX)"
        years={years}
        kind="bar"
        series={[
          {
            key: 'grossAssets',
            label: 'Gross Assets',
            color: '#0f172a',
            values: indicators.map((i) => i.grossAssets),
          },
          {
            key: 'totalLiab',
            label: 'Total Liabilities',
            color: '#dc2626',
            values: indicators.map((i) => i.totalLiabilities),
          },
          {
            key: 'netAssets',
            label: 'Net Assets',
            color: '#16a34a',
            values: indicators.map((i) => i.netAssetsApplicationOfFunds),
          },
        ]}
      />

      <FinancialChartCard
        title="Taxable Income & Tax Liability Trend"
        subtitle="Chargeable income vs tax assessed (UGX)"
        years={years}
        kind="bar"
        series={[
          {
            key: 'ci',
            label: 'Chargeable Income',
            color: '#334155',
            values: indicators.map((i) => i.chargeableIncome),
          },
          {
            key: 'tax',
            label: 'Tax Assessed',
            color: '#0284c7',
            values: indicators.map((i) => i.taxAssessed),
          },
        ]}
      />
      </div>
    </div>
  );
};
