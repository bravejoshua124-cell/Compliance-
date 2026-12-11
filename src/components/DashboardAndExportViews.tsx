import React, { useMemo, useState } from 'react';
import {
  Download,
  Upload,
  FileSpreadsheet,
  AlertTriangle,
  CheckCircle2,
  ArrowLeftRight,
  AlertCircle,
  Info,
} from 'lucide-react';
import type {
  AppView,
  DisplayMode,
  ExcelExportOptions,
  OpeningClosingCheck,
  ParsedReturn,
  ReconciliationCheck,
  ReportValidationSummaryItem,
  RiskFlag,
  TaxpayerWorkspace,
  ExternalSummaryRecord,
} from '../types/ura';
import {
  computeYearIndicators,
  formatPercent,
  formatSignedUgx,
  formatUgx,
} from '../engine/comparativeEngine';
import { buildExternalVarianceAnalysis, getPeriodDurationDays } from '../engine/riskAndValidationEngine';
import { TrendChartsGrid } from './TrendCharts';

interface DashboardViewProps {
  workspace: TaxpayerWorkspace | null;
  sortedReturns: ParsedReturn[];
  risks: RiskFlag[];
  reconChecks: ReconciliationCheck[];
  openingClosingChecks: OpeningClosingCheck[];
  externalRecords: ExternalSummaryRecord[];
  displayMode?: DisplayMode;
  onNavigate: (view: AppView) => void;
  onLoadSampleReturns: () => Promise<void>;
}

export const HomeDashboardView: React.FC<DashboardViewProps> = ({
  workspace,
  sortedReturns,
  risks,
  reconChecks,
  openingClosingChecks,
  externalRecords,
  displayMode = 'clean',
  onNavigate,
  onLoadSampleReturns,
}) => {
  const [selectedReturnId, setSelectedReturnId] = useState<string>('');
  const [loadingSample, setLoadingSample] = useState(false);

  const allIndicators = useMemo(
    () => sortedReturns.map((r) => computeYearIndicators(r)),
    [sortedReturns]
  );

  const externalVariance = useMemo(
    () => buildExternalVarianceAnalysis(sortedReturns, externalRecords),
    [sortedReturns, externalRecords]
  );

  if (!workspace || sortedReturns.length === 0) {
    return (
      <div className="border border-slate-200 bg-white p-10 text-center">
        <h2 className="text-lg font-semibold text-slate-900">
          URA Financial Statements Extractor & Tax Analysis System
        </h2>
        <p className="mx-auto mt-2 max-w-2xl text-xs leading-relaxed text-slate-600">
          Upload one or more Uganda Revenue Authority (URA) income tax return HTML files to extract
          financial statements, generate Cash Flow and Changes in Equity schedules, verify opening
          and closing continuity, and export formatted Excel reports.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('upload')}
            className="inline-flex items-center gap-2 rounded bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
          >
            <Upload className="h-4 w-4" />
            Upload URA HTML Returns
          </button>
          <button
            type="button"
            disabled={loadingSample}
            onClick={async () => {
              setLoadingSample(true);
              try {
                await onLoadSampleReturns();
              } finally {
                setLoadingSample(false);
              }
            }}
            className="inline-flex items-center gap-2 rounded border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            {loadingSample
              ? 'Extracting Sample Returns...'
              : 'Load Sample Returns (Ductus Pharmaceuticals)'}
          </button>
        </div>
      </div>
    );
  }

  const activeIdx = Math.max(
    0,
    selectedReturnId
      ? sortedReturns.findIndex((r) => r.id === selectedReturnId)
      : sortedReturns.length - 1
  );
  const current = allIndicators[activeIdx] || allIndicators[allIndicators.length - 1];
  const prev = activeIdx > 0 ? allIndicators[activeIdx - 1] : null;
  const activeRet = sortedReturns[activeIdx] || sortedReturns[sortedReturns.length - 1];
  const activeDays = getPeriodDurationDays(
    activeRet.metadata.periodFrom,
    activeRet.metadata.periodTo
  );
  const shortPeriodReturns = sortedReturns
    .map((r) => ({
      fy: r.metadata.financialYear,
      from: r.metadata.periodFrom,
      to: r.metadata.periodTo,
      days: getPeriodDurationDays(r.metadata.periodFrom, r.metadata.periodTo),
    }))
    .filter((x) => x.days !== null && x.days < 330);

  const pctMove = (curr: number | null, prior: number | null): number | null => {
    if (curr === null || prior === null || prior === 0) return null;
    return Number((((curr - prior) / Math.abs(prior)) * 100).toFixed(2));
  };

  const highMedRisks = risks.filter((r) => r.severity === 'High' || r.severity === 'Medium').length;
  const failedRecon = reconChecks.filter((c) => c.status === 'Failed').length;
  const reviewRecon = reconChecks.filter((c) => c.status === 'Requires manual review').length;
  const failedOc = openingClosingChecks.filter(
    (c) => c.status === 'Failed – reconciliation required'
  ).length;
  const passedOc = openingClosingChecks.filter((c) => c.status === 'Passed').length;

  return (
    <div className="space-y-5">
      {/* Header Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border border-slate-200 bg-white px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">{workspace.name}</h2>
          <p className="text-xs text-slate-500">
            {displayMode === 'detailed' ? `TIN ${workspace.tin} · ` : ''}
            {sortedReturns.length} Financial Year(s):{' '}
            {sortedReturns.map((r) => r.metadata.financialYear).join(', ')} · Period{' '}
            {activeRet.metadata.periodFrom || 'N/A'} – {activeRet.metadata.periodTo || 'N/A'}
            {activeDays !== null ? ` (${activeDays} days)` : ''}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label className="text-xs font-medium text-slate-600">Spotlight Year:</label>
          <select
            value={activeRet.id}
            onChange={(e) => setSelectedReturnId(e.target.value)}
            className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900"
          >
            {sortedReturns.map((r) => (
              <option key={r.id} value={r.id}>
                FY {r.metadata.financialYear}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Short Accounting Period Notice */}
      {shortPeriodReturns.length > 0 && (
        <div className="flex items-start gap-3 border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div>
            <span className="font-semibold">Short Period:</span>{' '}
            {shortPeriodReturns
              .map((s) => `FY ${s.fy} (${s.days} days: ${s.from} – ${s.to})`)
              .join('; ')}
            . Reported amounts preserved as filed (not annualized).
          </div>
        </div>
      )}

      {/* Compliance & Continuity Attention Strip */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <button
          type="button"
          onClick={() => onNavigate('opening-closing')}
          className="flex items-center justify-between border border-slate-200 bg-white px-4 py-3 text-left hover:bg-slate-50"
        >
          <div className="flex items-center gap-3">
            <ArrowLeftRight
              className={`h-4 w-4 shrink-0 ${
                failedOc > 0 ? 'text-rose-600' : 'text-emerald-600'
              }`}
            />
            <div>
              <div className="text-xs font-semibold text-slate-900">
                Opening & Closing Continuity
              </div>
              <div className="text-[11px] text-slate-500">
                {openingClosingChecks.length === 0
                  ? 'Requires 2+ consecutive years'
                  : `${passedOc} Passed · ${failedOc} Failed`}
              </div>
            </div>
          </div>
          <span className="text-xs font-medium text-slate-700 whitespace-nowrap">Review →</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('reconciliation')}
          className="flex items-center justify-between border border-slate-200 bg-white px-4 py-3 text-left hover:bg-slate-50"
        >
          <div className="flex items-center gap-3">
            <CheckCircle2
              className={`h-4 w-4 shrink-0 ${
                failedRecon > 0
                  ? 'text-rose-600'
                  : reviewRecon > 0
                  ? 'text-amber-600'
                  : 'text-emerald-600'
              }`}
            />
            <div>
              <div className="text-xs font-semibold text-slate-900">
                Reconciliation Checks
              </div>
              <div className="text-[11px] text-slate-500">
                {failedRecon} Failed · {reviewRecon} Manual Review
              </div>
            </div>
          </div>
          <span className="text-xs font-medium text-slate-700 whitespace-nowrap">Inspect →</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('risk-analysis')}
          className="flex items-center justify-between border border-slate-200 bg-white px-4 py-3 text-left hover:bg-slate-50"
        >
          <div className="flex items-center gap-3">
            <AlertTriangle
              className={`h-4 w-4 shrink-0 ${
                highMedRisks > 0 ? 'text-amber-600' : 'text-emerald-600'
              }`}
            />
            <div>
              <div className="text-xs font-semibold text-slate-900">
                Preliminary Risk Indicators
              </div>
              <div className="text-[11px] text-slate-500">
                {risks.length} Identified ({highMedRisks} High/Medium)
              </div>
            </div>
          </div>
          <span className="text-xs font-medium text-slate-700 whitespace-nowrap">Review →</span>
        </button>
      </div>

      {/* Balance Sheet Indicators */}
      <section className="border border-slate-200 bg-white">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800">
          Balance Sheet Indicators — FY {current.financialYear}
        </div>
        <div className="grid grid-cols-2 divide-x divide-y divide-slate-100 md:grid-cols-4">
          <KpiCell
            label="Gross Assets (NBV + Current)"
            value={current.grossAssets}
            pctDelta={prev ? pctMove(current.grossAssets, prev.grossAssets) : null}
          />
          <KpiCell
            label="Total Liabilities"
            value={current.totalLiabilities}
            pctDelta={prev ? pctMove(current.totalLiabilities, prev.totalLiabilities) : null}
          />
          <KpiCell
            label="Net Assets (App. of Funds)"
            value={current.netAssetsApplicationOfFunds}
            pctDelta={
              prev
                ? pctMove(
                    current.netAssetsApplicationOfFunds,
                    prev.netAssetsApplicationOfFunds
                  )
                : null
            }
          />
          <KpiCell
            label="Working Capital & Current Ratio"
            value={current.workingCapital}
            extraText={
              current.currentRatio !== null
                ? `Current Ratio: ${current.currentRatio.toFixed(2)}x`
                : 'Ratio: N/A'
            }
          />
          <KpiCell
            label="Inventory"
            value={current.inventory}
            pctDelta={prev ? pctMove(current.inventory, prev.inventory) : null}
          />
          <KpiCell
            label="Trade Receivables (Debtors)"
            value={current.tradeReceivables}
            pctDelta={prev ? pctMove(current.tradeReceivables, prev.tradeReceivables) : null}
          />
          <KpiCell
            label="Trade Payables (Creditors)"
            value={current.tradePayables}
            pctDelta={prev ? pctMove(current.tradePayables, prev.tradePayables) : null}
          />
          <KpiCell
            label="Retained Earnings"
            value={current.retainedEarnings}
            pctDelta={prev ? pctMove(current.retainedEarnings, prev.retainedEarnings) : null}
          />
        </div>
      </section>

      {/* Profitability Indicators */}
      <section className="border border-slate-200 bg-white">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800">
          Profitability Indicators — FY {current.financialYear}
        </div>
        <div className="grid grid-cols-2 divide-x divide-y divide-slate-100 md:grid-cols-4">
          <KpiCell
            label="Total Sales / Turnover"
            value={current.sales}
            pctDelta={prev ? pctMove(current.sales, prev.sales) : null}
          />
          <KpiCell
            label="Gross Profit & GP Margin"
            value={current.grossProfit}
            extraText={
              current.grossProfitMarginPct !== null
                ? `GP Margin: ${current.grossProfitMarginPct.toFixed(2)}%`
                : 'GP Margin: N/A'
            }
          />
          <KpiCell
            label="Profit Before Tax (PBT)"
            value={current.profitBeforeTax}
            pctDelta={prev ? pctMove(current.profitBeforeTax, prev.profitBeforeTax) : null}
          />
          <KpiCell
            label="Profit After Tax (PAT)"
            value={current.profitAfterTax}
            extraText={
              current.netProfitMarginPct !== null
                ? `Net Margin: ${current.netProfitMarginPct.toFixed(2)}%`
                : 'Net Margin: N/A'
            }
          />
        </div>
      </section>

      {/* Tax Indicators */}
      <section className="border border-slate-200 bg-white">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800">
          Tax Computation & Capital Allowance Indicators — FY {current.financialYear}
        </div>
        <div className="grid grid-cols-2 divide-x divide-y divide-slate-100 md:grid-cols-4">
          <KpiCell
            label="Tax-Adjusted Business Income"
            value={current.taxAdjustedProfit}
            extraText={
              current.chargeableIncome !== null
                ? `Chargeable: ${formatUgx(current.chargeableIncome)}`
                : 'Chargeable: N/A'
            }
          />
          <KpiCell
            label="Tax Assessed / Payable"
            value={current.taxAssessed}
            extraText={
              current.effectiveTaxRatePct !== null
                ? `Effective Rate on PBT: ${current.effectiveTaxRatePct.toFixed(2)}%`
                : 'Credits: ' + (current.taxCredits !== null ? formatUgx(current.taxCredits) : 'N/A')
            }
          />
          <KpiCell
            label="Accounting Depreciation"
            value={current.accountingDepreciation}
            extraText="Added back in Schedule 1"
          />
          <KpiCell
            label="Tax Capital Allowances (Sched. 2)"
            value={current.taxCapitalAllowances}
            extraText={
              current.depreciationVsCapAllowDiff !== null
                ? `Acct - Tax Diff: ${formatSignedUgx(current.depreciationVsCapAllowDiff)}`
                : 'Diff: N/A'
            }
          />
        </div>
      </section>

      {/* External evidence examination queue */}
      <section className="border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Sales & Purchase Evidence Review</h3>
            <p className="mt-0.5 text-[11px] text-slate-500">Compare filed Income Tax figures with VAT, EFRIS, IFMIS and WHT evidence. Differences are examination leads, not assessments.</p>
          </div>
          <button type="button" onClick={() => onNavigate('external-data')} className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100">
            {externalRecords.length > 0 ? 'Review source data' : 'Upload third-party data'}
          </button>
        </div>
        {externalRecords.length === 0 ? (
          <div className="px-4 py-5 text-xs text-slate-600">
            No third-party schedules have been attached to this taxpayer workspace. Upload available VAT returns, EFRIS sales and purchases, IFMIS payment schedules, and WHT third-party reports to start verification. Missing evidence is not treated as zero.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {externalVariance.map((year) => {
              const rows = [...year.salesRows, ...year.expenseRows];
              const flagged = rows.filter((row) => row.status === 'FAILED' || row.status === 'REVIEW');
              const incomplete = rows.filter((row) => row.status === 'INSUFFICIENT DATA');
              return (
                <div key={year.returnId} className="p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-slate-900">FY {year.financialYear}</div>
                    <div className="flex flex-wrap gap-2 text-[11px]">
                      <span className={flagged.length > 0 ? 'font-semibold text-amber-700' : 'text-emerald-700'}>{flagged.length} variance(s) for review</span>
                      <span className="text-slate-500">{incomplete.length} comparison(s) with insufficient data</span>
                    </div>
                  </div>
                  <div className="grid gap-3 lg:grid-cols-2">
                    {[{ title: 'Sales / income', items: year.salesRows }, { title: 'Purchases / expenses', items: year.expenseRows }].map((group) => (
                      <div key={group.title} className="rounded border border-slate-100">
                        <div className="border-b border-slate-100 bg-slate-50 px-3 py-2 text-[11px] font-semibold text-slate-700">{group.title}</div>
                        <div className="divide-y divide-slate-100">
                          {group.items.map((row) => (
                            <div key={row.id} className="px-3 py-2.5">
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="text-[11px] font-medium text-slate-800">{row.sourceLabel}</div>
                                <span className={row.status === 'FAILED' ? 'text-[10px] font-semibold text-rose-700' : row.status === 'REVIEW' ? 'text-[10px] font-semibold text-amber-700' : row.status === 'PASS' ? 'text-[10px] font-semibold text-emerald-700' : 'text-[10px] font-semibold text-slate-500'}>{row.status}</span>
                              </div>
                              <p className="mt-1 text-[11px] leading-relaxed text-slate-600">{row.finding}</p>
                              {row.varianceAmount !== null && <div className="mt-1 font-mono-num text-[11px] text-slate-700">Variance (P&L less source): UGX {formatSignedUgx(row.varianceAmount)}{row.variancePct !== null ? ` · ${row.variancePct.toFixed(2)}%` : ''}</div>}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Interactive Trend Charts */}
      <TrendChartsGrid indicators={allIndicators} />
    </div>
  );
};

const KpiCell: React.FC<{
  label: string;
  value: number | null;
  pctDelta?: number | null;
  extraText?: string;
}> = ({ label, value, pctDelta, extraText }) => (
  <div className="p-3.5">
    <div className="text-[11px] font-medium text-slate-500">{label}</div>
    <div className="mt-1 text-base font-semibold font-mono-num text-slate-900">
      {value !== null ? formatUgx(value) : 'N/A'}
    </div>
    <div className="mt-1 text-[11px] text-slate-500 font-mono-num">
      {pctDelta !== undefined && pctDelta !== null ? (
        <span className={pctDelta >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
          {formatPercent(pctDelta)} vs prior yr
        </span>
      ) : extraText ? (
        <span className="font-sans text-slate-600">{extraText}</span>
      ) : (
        <span className="font-sans text-slate-400">UGX</span>
      )}
    </div>
  </div>
);

interface ExportExcelViewProps {
  workspace: TaxpayerWorkspace | null;
  sortedReturns: ParsedReturn[];
  validationSummary: ReportValidationSummaryItem[];
  exportOptions: ExcelExportOptions;
  onChangeExportOptions: (opts: ExcelExportOptions) => void;
  onExportWorkbook: (opts: ExcelExportOptions) => Promise<void>;
}

const STANDARD_WORKSHEET_INDEX: Array<{ num: number; name: string; scope: string }> = [
  { num: 1, name: 'Cover and Summary', scope: 'Profile, period scope, highlights & validation summary' },
  { num: 2, name: 'Comparative Balance Sheet', scope: 'Pivoted Balance Sheet with UGX & % variance' },
  { num: 3, name: 'Comparative Profit and Loss', scope: 'Pivoted Profit & Loss with UGX & % variance' },
  { num: 4, name: 'Statement of Cash Flows', scope: 'Pivoted indirect Cash Flow Statement across years' },
  { num: 5, name: 'Statement of Changes in Equity', scope: 'Pivoted Equity & Retained Earnings reconciliation' },
  { num: 6, name: 'Tax Computation', scope: 'Pivoted Schedule 1 adjustments & tax assessed' },
  { num: 7, name: 'Wear and Tear', scope: 'Pivoted Classes I–IV & accounting vs tax depreciation' },
  { num: 8, name: 'Other Expenses', scope: 'Pivoted itemized Other Expenses across years' },
  { num: 9, name: 'Opening-Closing Balance Checks', scope: 'Pivoted prior closing vs current opening balance checks' },
  { num: 10, name: 'Reconciliation Checks', scope: 'Pivoted BS, Cash Flow, Tax, Wear & Tear & declaration checks' },
  { num: 11, name: 'Tax Risk Indicators', scope: 'Compliance risk indicators, differences & review notes' },
];

const AUDIT_TRAIL_SHEETS: Array<{ num: number; name: string; scope: string }> = [
  { num: 12, name: 'Taxpayer Metadata', scope: 'Return IDs, TIN, receipt details & source files' },
  { num: 13, name: 'Source Field Mapping', scope: 'HTML element IDs & raw extracted strings' },
];

export const ExportExcelView: React.FC<ExportExcelViewProps> = ({
  workspace,
  sortedReturns,
  validationSummary,
  exportOptions,
  onChangeExportOptions,
  onExportWorkbook,
}) => {
  const [exporting, setExporting] = useState(false);
  const [lastExported, setLastExported] = useState<string | null>(null);

  if (!workspace || sortedReturns.length === 0) {
    return (
      <div className="border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
        Upload taxpayer returns before validating and exporting the Excel workbook.
      </div>
    );
  }

  const failedChecksCount = validationSummary.filter((v) => v.status === 'Failed').length;
  const reviewChecksCount = validationSummary.filter((v) => v.status === 'Requires Review').length;
  const activeSheetList = exportOptions.includeTechnicalAuditTrail
    ? [...STANDARD_WORKSHEET_INDEX, ...AUDIT_TRAIL_SHEETS]
    : STANDARD_WORKSHEET_INDEX;

  return (
    <div className="space-y-4">
      {/* Export Trigger & Options Header */}
      <div className="border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <FileSpreadsheet className="mt-0.5 h-6 w-6 shrink-0 text-emerald-700" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Export Formatted Tax & Financial Analysis Workbook (.xlsx)
              </h3>
              <p className="mt-1 text-xs text-slate-600">
                Taxpayer: <strong>{workspace.name}</strong> ·{' '}
                {sortedReturns.length} Financial Year(s):{' '}
                {sortedReturns.map((r) => r.metadata.financialYear).join(', ')} ·{' '}
                {activeSheetList.length} Worksheets
              </p>
              {lastExported && (
                <p className="mt-1 text-xs font-medium text-emerald-700">
                  Workbook downloaded successfully at {lastExported}.
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={exporting}
            onClick={async () => {
              setExporting(true);
              try {
                await onExportWorkbook(exportOptions);
                setLastExported(new Date().toLocaleTimeString());
              } finally {
                setExporting(false);
              }
            }}
            className="inline-flex items-center gap-2 rounded bg-slate-900 px-4 py-2.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            {exporting ? 'Generating Workbook...' : 'Download Excel Workbook (.xlsx)'}
          </button>
        </div>

        {/* Report Presentation & Audit Trail Settings */}
        <div className="mt-4 flex flex-wrap gap-6 border-t border-slate-200 pt-4 text-xs text-slate-700">
          <label className="inline-flex cursor-pointer items-center gap-2 select-none">
            <input
              type="checkbox"
              checked={exportOptions.includeTechnicalAuditTrail}
              onChange={(e) =>
                onChangeExportOptions({
                  ...exportOptions,
                  includeTechnicalAuditTrail: e.target.checked,
                })
              }
              className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900"
            />
            <span>
              <strong>Include Technical Audit Trail</strong> (appends Taxpayer Metadata & Source
              Field Mapping sheets; off by default for clean reporting)
            </span>
          </label>

          <label className="inline-flex cursor-pointer items-center gap-2 select-none">
            <input
              type="checkbox"
              checked={exportOptions.includeTinInHeaders}
              onChange={(e) =>
                onChangeExportOptions({
                  ...exportOptions,
                  includeTinInHeaders: e.target.checked,
                })
              }
              className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900"
            />
            <span>Include TIN in sheet header banners</span>
          </label>
        </div>
      </div>

      {/* Automated Pre-Export Report Validation Summary */}
      <div className="border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
          <div>
            <div className="text-xs font-semibold text-slate-900">
              Report Validation Summary (Pre-Export Check)
            </div>
            <div className="text-[11px] text-slate-500">
              Export remains enabled even when exceptions exist so officers can review issues
              directly in the workbook.
            </div>
          </div>
          <div className="text-xs font-medium">
            {failedChecksCount > 0 ? (
              <span className="text-rose-700">
                {failedChecksCount} Failed · {reviewChecksCount} Requires Review
              </span>
            ) : reviewChecksCount > 0 ? (
              <span className="text-amber-700">{reviewChecksCount} Requires Review</span>
            ) : (
              <span className="text-emerald-700">All Checks Passed</span>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-900 text-white">
                <th className="w-64 px-3 py-2 font-semibold">Validation Area</th>
                <th className="w-40 px-3 py-2 font-semibold">Status</th>
                <th className="w-64 px-3 py-2 font-semibold">Summary</th>
                <th className="px-3 py-2 font-semibold">Findings & Scope</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {validationSummary.map((item) => {
                const Icon =
                  item.status === 'Passed'
                    ? CheckCircle2
                    : item.status === 'Failed'
                    ? AlertCircle
                    : item.status === 'Requires Review'
                    ? AlertTriangle
                    : Info;
                const tone =
                  item.status === 'Passed'
                    ? 'text-emerald-700'
                    : item.status === 'Failed'
                    ? 'text-rose-700'
                    : item.status === 'Requires Review'
                    ? 'text-amber-700'
                    : 'text-slate-500';

                return (
                  <tr key={item.id} className="align-top hover:bg-slate-50">
                    <td className="px-3 py-2">
                      <div className="font-semibold text-slate-900">{item.area}</div>
                      <div className="text-[11px] text-slate-500">{item.checkScope}</div>
                    </td>
                    <td className={`px-3 py-2 font-semibold whitespace-nowrap ${tone}`}>
                      <span className="inline-flex items-center gap-1.5">
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        {item.status}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-medium text-slate-800">{item.summary}</td>
                    <td className="px-3 py-2 text-slate-600">{item.details || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Worksheet Index Preview */}
      <div className="border border-slate-200 bg-white">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-800">
          Included Worksheets ({activeSheetList.length} Sheets · UGX Negative Brackets · Frozen
          Headers · Auto-Filters)
        </div>
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-900 text-white">
              <th className="w-14 px-3 py-2 font-semibold">#</th>
              <th className="w-64 px-3 py-2 font-semibold">Worksheet Name</th>
              <th className="px-3 py-2 font-semibold">Contents & Presentation Scope</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {activeSheetList.map((ws) => (
              <tr key={ws.num} className="hover:bg-slate-50">
                <td className="px-3 py-2 font-mono text-slate-500">{ws.num}</td>
                <td className="px-3 py-2 font-semibold text-slate-900">{ws.name}</td>
                <td className="px-3 py-2 text-slate-600">{ws.scope}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
