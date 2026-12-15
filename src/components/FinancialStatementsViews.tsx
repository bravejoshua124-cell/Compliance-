import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  AlertCircle,
  Edit3,
  Save,
  X,
  Info,
} from 'lucide-react';
import type {
  CashFlowStatement,
  DisplayMode,
  ChangesInEquityYear,
  OpeningClosingCheck,
  OpeningClosingNoteState,
  ParsedReturn,
  ManualStatementEntry,
} from '../types/ura';
import { formatUgx } from '../engine/comparativeEngine';
import {
  buildPivotedCashFlowRows,
  buildPivotedOpeningClosingRows,
  type StandardCheckStatus,
} from '../engine/financialStatementsEngine';
import { getPeriodDurationDays } from '../engine/riskAndValidationEngine';
import { ManualStatementEntryControl } from './ManualStatementEntryControl';

const CALCULATED_CASH_FLOW_ROW_IDS = new Set([
  'cf_op_before_wc',
  'cf_wc_missing',
  'cf_depr',
  'cf_disp_gl',
  'cf_ufx',
  'cf_wc_inv',
  'cf_wc_rec',
  'cf_wc_oca',
  'cf_wc_pay',
  'cf_wc_ocl',
  'cf_cash_ops',
  'cf_net_op',
  'cf_net_inv',
  'cf_net_fin',
  'cf_net_change',
  'cf_calc_close',
  'cf_variance',
]);

const MANUAL_CASH_FLOW_INPUT_ROW_IDS = new Set([
  'cf_tax_paid', 'cf_inv_ppe', 'cf_inv_disp', 'cf_inv_invest',
  'cf_fin_sc', 'cf_fin_loans', 'cf_fin_div',
]);

function formatAccountingUgx(val: number | null): string {
  if (val === null) return 'Not available';
  const abs = Math.abs(val);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return val < 0 ? `(${formatted})` : formatted;
}

function getReturnPeriodInfo(sortedReturns: ParsedReturn[] | undefined, returnId: string) {
  const ret = sortedReturns?.find((r) => r.id === returnId);
  if (!ret) return { days: null, isShort: false, subtitle: 'UGX' };
  const days = getPeriodDurationDays(ret.metadata.periodFrom, ret.metadata.periodTo);
  const isShort = days !== null && days < 330;
  const subtitle =
    ret.metadata.periodFrom && ret.metadata.periodTo
      ? `${ret.metadata.periodFrom} – ${ret.metadata.periodTo} (UGX)`
      : 'UGX';
  return { days, isShort, subtitle };
}

// ==================== 1. Statement of Cash Flows View ====================
interface CashFlowStatementViewProps {
  statements: CashFlowStatement[];
  sortedReturns?: ParsedReturn[];
  displayMode?: DisplayMode;
  manualEntries?: ManualStatementEntry[];
  onSaveManualEntry?: (entry: Omit<ManualStatementEntry, 'id' | 'updatedAt'>) => void;
}

export const CashFlowStatementView: React.FC<CashFlowStatementViewProps> = ({
  statements,
  sortedReturns,
  displayMode = 'clean',
  manualEntries = [],
  onSaveManualEntry,
}) => {
  const pivotedRows = useMemo(() => buildPivotedCashFlowRows(statements), [statements]);

  if (statements.length === 0) {
    return (
      <div className="border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
        Upload taxpayer returns to generate the indirect-method Statement of Cash Flows.
      </div>
    );
  }

  const showTechnicalNotes = displayMode === 'detailed';
  const colSpan = 1 + statements.length + (showTechnicalNotes ? 2 : 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-slate-200 bg-white px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Statement of Cash Flows (Indirect Method — Comparative)
          </h3>
          <p className="text-xs text-slate-500">
            Operating, Investing & Financing cash flows (UGX; outflows in brackets)
          </p>
          <p className="mt-2 max-w-4xl text-[11px] leading-relaxed text-slate-600">
            Reported values come from the filed return. Calculated values are derived from disclosed figures. Estimates are balance-sheet proxies, not confirmed cash movements. Section C tax assessed is not cash paid; cash tax uses Section H payment lines and excludes WHT credits.
            {showTechnicalNotes ? ' Detailed mode shows the calculation basis and supporting notes.' : ' Estimated movements include a short explanation; Detailed Review View shows the full notes.'}
          </p>
          <div className="mt-3 flex flex-wrap gap-2 text-[10px] font-semibold">
            <span className="rounded-md border border-slate-200 bg-white px-2 py-1 text-slate-700">Reported · filed return</span>
            <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-slate-600">Calc. · derived</span>
            <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-amber-800">Est. · verify cash movement</span>
            <span className="rounded-md border border-sky-200 bg-sky-50 px-2 py-1 text-sky-800">N/A · baseline</span>
          </div>
        </div>
        <div className="text-xs text-slate-500">
          {statements.length} financial year{statements.length > 1 ? 's' : ''} · UGX
        </div>
      </div>

      {/* Per-Year Completeness & Summary Cards */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {statements.map((stmt) => {
          const isComplete = stmt.completenessStatus === 'Complete';
          const pInfo = getReturnPeriodInfo(sortedReturns, stmt.returnId);
          return (
            <div
              key={stmt.returnId}
              className={`rounded-xl border p-4 text-xs shadow-sm ${
                isComplete
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                  : stmt.baselinePeriod
                    ? 'border-sky-200 bg-sky-50/70 text-sky-950'
                    : 'border-amber-200 bg-amber-50/70 text-amber-950'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {isComplete ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                ) : stmt.baselinePeriod ? (
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                    <span>
                      FY {stmt.financialYear}
                      {pInfo.isShort ? ` (Short Period: ${pInfo.days}d)` : ''}
                    </span>
                    <span>{isComplete ? 'Reconciled' : stmt.baselinePeriod ? 'Examination baseline' : 'Incomplete — review required'}</span>
                  </div>
                  {stmt.baselinePeriod && (
                    <p className="text-[11px] leading-relaxed text-sky-900">This is the baseline period for the analysis. No preceding return is available for year-on-year movements; opening balances are not assumed to be nil and should be supported where relevant.</p>
                  )}
                  {stmt.warnings.length > 0 ? (
                    <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-amber-900">
                      {stmt.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  ) : isComplete ? (
                    <p className="text-[11px]">Calculated closing cash agrees with reported Balance Sheet cash within UGX 1. Verify the supporting records before relying on the result.</p>
                  ) : null}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        {showTechnicalNotes && (
          <div className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
            Detailed review: scroll horizontally to inspect the basis and supporting notes.
          </div>
        )}
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-900 text-white">
              <th className="sticky left-0 z-10 min-w-[260px] bg-slate-900 px-3 py-2.5 font-semibold">
                Line Item Description
              </th>
              {statements.map((stmt) => {
                const pInfo = getReturnPeriodInfo(sortedReturns, stmt.returnId);
                return (
                  <th
                    key={stmt.returnId}
                    className="min-w-[145px] px-3 py-2.5 text-right font-semibold whitespace-nowrap"
                  >
                    <div className="flex items-center justify-end gap-1.5">
                      <span>{stmt.financialYear}</span>
                      {pInfo.isShort && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">
                          Short ({pInfo.days}d)
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] font-normal text-slate-300">{pInfo.subtitle}</div>
                  </th>
                );
              })}
{showTechnicalNotes && (
                <>
                  <th className="min-w-[160px] border-l border-slate-700 px-3 py-2.5 font-semibold">
                    Basis / Classification
                  </th>
                  <th className="min-w-[240px] px-3 py-2.5 font-semibold">Assumptions & Notes</th>
                </>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {pivotedRows.map((row, idx) => {
              const prevSection = idx > 0 ? pivotedRows[idx - 1].section : '';
              const showSectionHeader = row.section !== prevSection;

              return (
                <React.Fragment key={row.canonicalId}>
                  {showSectionHeader && (
                    <tr className="bg-slate-100">
                      <td
                        colSpan={colSpan}
                        className="px-3 py-1.5 text-[11px] font-semibold tracking-wide text-slate-700 uppercase"
                      >
                        {row.section}
                      </td>
                    </tr>
                  )}
                  <tr
                    className={
                      row.isSubtotal
                        ? 'bg-slate-50 font-semibold text-slate-900'
                        : 'text-slate-700 hover:bg-slate-50/70'
                    }
                  >
                    <td
                      className={`sticky left-0 z-10 px-3 py-2 text-slate-900 ${
                        row.isSubtotal ? 'bg-slate-50 font-semibold' : 'bg-white'
                      }`}
                    >
                      {row.label}
                    </td>
                    {statements.map((stmt) => {
                      const cell = row.cellsByReturnId[stmt.returnId];
                      const isCalculatedTotal = CALCULATED_CASH_FLOW_ROW_IDS.has(row.canonicalId);
                      const manual = MANUAL_CASH_FLOW_INPUT_ROW_IDS.has(row.canonicalId) ? manualEntries.find((entry) => entry.statementType === 'Cash Flow' && entry.financialYear === stmt.financialYear && entry.itemKey === row.canonicalId) : undefined;
                      const amount = isCalculatedTotal ? cell?.amount ?? null : (manual ? manual.value : cell?.amount ?? null);
                      return (
                        <td key={stmt.returnId} className="px-3 py-2 text-right font-mono-num whitespace-nowrap">
                          {manual?.status === 'confirmed_unavailable' ? (
                            <span className="font-sans text-[11px] italic text-slate-500">Officer reviewed — unavailable</span>
                          ) : amount !== null ? (
                            <div>
                              <div className="font-semibold text-slate-900">{formatAccountingUgx(amount)}</div>
                              {manual ? <div className="mt-0.5 text-[10px] font-semibold text-sky-700">Manual entry</div> : !showTechnicalNotes && cell?.basis === 'Estimated' ? <div className="mt-0.5 text-[10px] font-semibold text-amber-700">Est. · verify cash movement</div> : !showTechnicalNotes && cell?.basis === 'Calculated' ? <div className="mt-0.5 text-[10px] text-slate-500">Calc.</div> : null}
                              {!showTechnicalNotes && cell?.basis === 'Estimated' && row.canonicalId === 'cf_fin_loans' && (
                                <div className="mt-1 max-w-[190px] whitespace-normal text-[10px] leading-snug text-amber-800">
                                  {amount < 0 ? 'Loan balance reduced; actual repayments are not confirmed.' : amount > 0 ? 'Loan balance increased; actual drawdowns are not confirmed.' : 'No net loan balance movement; gross cash movements may still exist.'}
                                </div>
                              )}
                              {!showTechnicalNotes && cell?.basis === 'Estimated' && row.canonicalId === 'cf_inv_ppe' && (
                                <div className="mt-1 max-w-[190px] whitespace-normal text-[10px] leading-snug text-amber-800">Asset additions are not proof of cash paid.</div>
                              )}
                            </div>
                          ) : cell?.basis === 'Not applicable' ? (
                            <span className="font-sans text-[11px] font-medium text-sky-700">N/A · baseline</span>
                          ) : (
                            <span className="font-sans text-[11px] italic text-amber-700">
                              {cell?.basis === 'Requires supporting information' ? 'Review required' : cell?.basis || 'Not available'}
                            </span>
                          )}
                          {!showTechnicalNotes && isCalculatedTotal && cell?.basis === 'Calculated' ? (
                            <div className="mt-0.5 text-[10px] text-slate-500">Calc.</div>
                          ) : onSaveManualEntry && MANUAL_CASH_FLOW_INPUT_ROW_IDS.has(row.canonicalId) && (amount === null || cell?.basis === 'Requires supporting information' || cell?.basis === 'Estimated' || Boolean(manual)) && (
                            <div className="flex justify-end">
                              <ManualStatementEntryControl
                                statementType="Cash Flow"
                                financialYear={stmt.financialYear}
                                itemKey={row.canonicalId}
                                itemLabel={row.label}
                                existing={manual}
                                onSave={onSaveManualEntry}
                              />
                            </div>
                          )}
                        </td>
                      );
                    })}
{showTechnicalNotes && (
                      <>
                        <td className="border-l border-slate-100 px-3 py-2 text-slate-600">
                          {row.basisSummary}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{row.notesSummary}</td>
                      </>
                    )}
                  </tr>
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// ==================== 2. Statement of Changes in Equity View ====================
interface ChangesInEquityViewProps {
  equityYears: ChangesInEquityYear[];
  sortedReturns?: ParsedReturn[];
  manualEntries?: ManualStatementEntry[];
  onSaveManualEntry?: (entry: Omit<ManualStatementEntry, 'id' | 'updatedAt'>) => void;
}

export const ChangesInEquityView: React.FC<ChangesInEquityViewProps> = ({
  equityYears,
  sortedReturns,
  manualEntries = [],
  onSaveManualEntry,
}) => {
  const [viewMode, setViewMode] = useState<'comparative' | 'detailed'>('comparative');

  if (equityYears.length === 0) {
    return (
      <div className="border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
        Upload taxpayer returns to inspect the Statement of Changes in Equity.
      </div>
    );
  }

  const equitySpecGroups: Array<{
    component: string;
    rows: Array<{
      label: string;
      get: (e: ChangesInEquityYear) => number | null;
      fallback?: string;
      bold?: boolean;
      manualInput?: boolean;
    }>;
  }> = [
    {
      component: 'Issued Share Capital',
      rows: [
        {
          label: 'Opening Share Capital',
          get: (e) => e.openingShareCapital,
          fallback: 'Not disclosed',
          manualInput: true,
        },
        {
          label: 'Issue of Share Capital / Capital Introduced',
          get: (e) => e.shareCapitalIntroduced,
          fallback: 'N/A',
        },
        {
          label: 'Calculated Closing Share Capital',
          get: (e) => e.closingShareCapitalCalculated,
          fallback: 'N/A',
          bold: true,
        },
        {
          label: 'Reported Closing Share Capital (Balance Sheet)',
          get: (e) => e.closingShareCapitalReported,
          bold: true,
          manualInput: true,
        },
      ],
    },
    {
      component: 'Other Reserves',
      rows: [
        {
          label: 'Opening Other Reserves',
          get: (e) => e.openingOtherReserves,
          fallback: 'Not disclosed',
          manualInput: true,
        },
        {
          label: 'Other Reserve Movements',
          get: (e) => e.otherReservesMovements,
          fallback: 'N/A',
        },
        {
          label: 'Calculated Closing Other Reserves',
          get: (e) => e.closingOtherReservesCalculated,
          fallback: 'N/A',
          bold: true,
        },
        {
          label: 'Reported Closing Other Reserves (Balance Sheet)',
          get: (e) => e.closingOtherReservesReported,
          bold: true,
        },
      ],
    },
    {
      component: 'Retained Earnings',
      rows: [
        {
          label: 'Opening Retained Earnings (P&L Profit Brought Forward)',
          get: (e) => e.openingRetainedEarnings,
          fallback: 'Not disclosed',
          manualInput: true,
        },
        {
          label: 'Profit / (Loss) After Tax for the Year',
          get: (e) => e.profitForYear,
          manualInput: true,
        },
        {
          label: 'Dividends Declared / Proposed',
          get: (e) => (e.dividendsDeclared !== null ? -e.dividendsDeclared : null),
          manualInput: true,
        },
        {
          label: 'Prior-Period Adjustments (net)',
          get: (e) => e.priorPeriodAdjustments,
          fallback: 'Not entered / confirmed',
          manualInput: true,
        },
        {
          label: 'Calculated Closing Retained Earnings',
          get: (e) => e.closingRetainedEarningsCalculated,
          bold: true,
        },
        {
          label: 'Reported Closing Retained Earnings (Balance Sheet)',
          get: (e) => e.closingRetainedEarningsReported,
          bold: true,
          manualInput: true,
        },
        {
          label: 'Retained Earnings Variance (Reported - Calculated)',
          get: (e) => e.retainedEarningsVariance,
          bold: true,
        },
        {
          label: 'Continuity Variance vs Prior Closing Retained Earnings',
          get: (e) => e.continuityVarianceFromPriorClosing,
          fallback: 'N/A',
        },
      ],
    },
    {
      component: "Total Shareholders' Equity",
      rows: [
        {
          label: 'Opening Total Equity',
          get: (e) => e.openingTotalEquity,
          fallback: 'Not disclosed',
        },
        {
          label: 'Calculated Closing Total Equity',
          get: (e) => e.closingTotalEquityCalculated,
          bold: true,
        },
        {
          label: 'Reported Total Shareholders’ Equity (Balance Sheet)',
          get: (e) => e.closingTotalEquityReported,
          bold: true,
          manualInput: true,
        },
        {
          label: 'Unexplained Total Equity Variance (Reported - Calculated)',
          get: (e) => e.totalEquityVariance,
          bold: true,
        },
      ],
    },
  ];

  const compColSpan = 2 + equityYears.length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-slate-200 bg-white px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Statement of Changes in Equity (Comparative)
          </h3>
          <p className="text-xs text-slate-500">
            Share Capital, Other Reserves & Retained Earnings roll-forward (UGX)
          </p>
        </div>

        <div className="flex rounded border border-slate-200 bg-slate-50 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setViewMode('comparative')}
            className={`rounded px-3 py-1.5 font-medium whitespace-nowrap ${
              viewMode === 'comparative'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Comparative by Year
          </button>
          <button
            type="button"
            onClick={() => setViewMode('detailed')}
            className={`rounded px-3 py-1.5 font-medium whitespace-nowrap ${
              viewMode === 'detailed'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Equity Roll-Forward Matrix
          </button>
        </div>
      </div>

      {viewMode === 'comparative' ? (
        <div className="overflow-x-auto border border-slate-200 bg-white">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-900 text-white">
                <th className="px-3 py-2.5 font-semibold">Equity Component</th>
                <th className="sticky left-0 z-10 min-w-[260px] bg-slate-900 px-3 py-2.5 font-semibold">
                  Line Item Description
                </th>
                {equityYears.map((eq) => {
                  const pInfo = getReturnPeriodInfo(sortedReturns, eq.returnId);
                  return (
                    <th
                      key={eq.returnId}
                      className="min-w-[145px] px-3 py-2.5 text-right font-semibold whitespace-nowrap"
                    >
                      <div className="flex items-center justify-end gap-1.5">
                        <span>{eq.financialYear}</span>
                        {pInfo.isShort && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">
                            Short ({pInfo.days}d)
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] font-normal text-slate-300">{pInfo.subtitle}</div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {equitySpecGroups.map((grp) => (
                <React.Fragment key={grp.component}>
                  <tr className="bg-slate-100/90">
                    <td
                      colSpan={compColSpan}
                      className="px-3 py-1.5 text-[11px] font-semibold tracking-wide text-slate-700 uppercase"
                    >
                      {grp.component}
                    </td>
                  </tr>
                  {grp.rows.map((row) => (
                    <tr
                      key={`${grp.component}_${row.label}`}
                      className={
                        row.bold
                          ? 'bg-slate-50 font-semibold text-slate-900'
                          : 'text-slate-700 hover:bg-slate-50/70'
                      }
                    >
                      <td className="px-3 py-2 text-slate-500">{grp.component}</td>
                      <td
                        className={`sticky left-0 z-10 px-3 py-2 text-slate-900 ${
                          row.bold ? 'bg-slate-50 font-semibold' : 'bg-white'
                        }`}
                      >
                        {row.label}
                      </td>
                      {equityYears.map((eq) => {
                        const itemKey = `${grp.component}:${row.label}`;
                        const manual = row.manualInput ? manualEntries.find((entry) => entry.statementType === 'Changes in Equity' && entry.financialYear === eq.financialYear && entry.itemKey === itemKey) : undefined;
                        const val = row.get(eq);
                        return (
                          <td key={eq.returnId} className="px-3 py-2 text-right font-mono-num whitespace-nowrap">
                            {manual?.status === 'confirmed_unavailable' ? (
                              <span className="font-sans text-[11px] italic text-slate-500">Officer reviewed — unavailable</span>
                            ) : val !== null ? (
                              <div>
                                <div>{formatAccountingUgx(val)}</div>
                                {manual && <div className="mt-0.5 text-[10px] font-semibold text-sky-700">Manual entry</div>}
                              </div>
                            ) : (
                              <span className="font-sans text-[11px] italic text-amber-700">{row.fallback || 'Not available'}</span>
                            )}
                            {onSaveManualEntry && row.manualInput && (val === null || Boolean(manual)) && (
                              <div className="flex justify-end">
                                <ManualStatementEntryControl
                                  statementType="Changes in Equity"
                                  financialYear={eq.financialYear}
                                  itemKey={itemKey}
                                  itemLabel={row.label}
                                  existing={manual}
                                  onSave={onSaveManualEntry}
                                />
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </React.Fragment>
              ))}

              <tr className="bg-slate-100/90">
                <td
                  colSpan={compColSpan}
                  className="px-3 py-1.5 text-[11px] font-semibold tracking-wide text-slate-700 uppercase"
                >
                  Validation & Continuity Status
                </td>
              </tr>
              <tr className="bg-slate-50 font-semibold">
                <td className="px-3 py-2 text-slate-500">Validation</td>
                <td className="sticky left-0 z-10 bg-slate-50 px-3 py-2 text-slate-900">
                  Validation Status
                </td>
                {equityYears.map((eq) => (
                  <td
                    key={eq.returnId}
                    className={`px-3 py-2 text-right whitespace-nowrap ${
                      eq.validationStatus === 'Passed'
                        ? 'text-emerald-700'
                        : eq.validationStatus === 'Failed'
                        ? 'text-rose-700'
                        : 'text-amber-700'
                    }`}
                  >
                    {eq.validationStatus}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="px-3 py-2 text-slate-500">Validation</td>
                <td className="sticky left-0 z-10 bg-white px-3 py-2 text-slate-900">
                  Affected Equity Component
                </td>
                {equityYears.map((eq) => (
                  <td key={eq.returnId} className="px-3 py-2 text-right text-slate-700">
                    {eq.affectedComponent}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="px-3 py-2 text-slate-500">Validation</td>
                <td className="sticky left-0 z-10 bg-white px-3 py-2 text-slate-900">
                  Continuity & Variance Notes
                </td>
                {equityYears.map((eq) => (
                  <td
                    key={eq.returnId}
                    className="max-w-[260px] px-3 py-2 text-right text-[11px] text-slate-600"
                  >
                    {eq.notes.length > 0 ? eq.notes.join(' | ') : 'No exceptions noted'}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-4">
          {equityYears.map((eq) => {
            const hasFailure = eq.validationStatus === 'Failed';
            const statusTone =
              eq.validationStatus === 'Passed'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : hasFailure
                ? 'border-rose-200 bg-rose-50 text-rose-900'
                : 'border-amber-200 bg-amber-50 text-amber-900';

            return (
              <div key={eq.returnId} className="border border-slate-200 bg-white">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                  <div className="text-xs font-semibold text-slate-900">
                    Statement of Changes in Equity — FY {eq.financialYear}
                  </div>
                  <div
                    className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${statusTone}`}
                  >
                    {eq.validationStatus}
                    {eq.affectedComponent !== 'None' ? ` · ${eq.affectedComponent}` : ''}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-900 text-white">
                        <th className="px-3 py-2 font-semibold">Equity Movement</th>
                        <th className="px-3 py-2 text-right font-semibold">Share Capital (UGX)</th>
                        <th className="px-3 py-2 text-right font-semibold">Other Reserves (UGX)</th>
                        <th className="px-3 py-2 text-right font-semibold">Retained Earnings (UGX)</th>
                        <th className="px-3 py-2 text-right font-semibold">Total Equity (UGX)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      <tr>
                        <td className="px-3 py-2 text-slate-800">Opening Balance</td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {formatAccountingUgx(eq.openingShareCapital)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {formatAccountingUgx(eq.openingOtherReserves)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {formatAccountingUgx(eq.openingRetainedEarnings)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {formatAccountingUgx(eq.openingTotalEquity)}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-2 text-slate-800">Share Capital Introduced</td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {formatAccountingUgx(eq.shareCapitalIntroduced)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">—</td>
                        <td className="px-3 py-2 text-right font-mono-num">—</td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {formatAccountingUgx(eq.shareCapitalIntroduced)}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-2 text-slate-800">Other Reserves Movement</td>
                        <td className="px-3 py-2 text-right font-mono-num">—</td>
                        <td className="px-3 py-2 text-right font-mono-num">{formatAccountingUgx(eq.otherReservesMovements)}</td>
                        <td className="px-3 py-2 text-right font-mono-num">—</td>
                        <td className="px-3 py-2 text-right font-mono-num">{formatAccountingUgx(eq.otherReservesMovements)}</td>
                      </tr>
                      <tr>
                        <td className="px-3 py-2 text-slate-800">Profit / (Loss) for the Year</td>
                        <td className="px-3 py-2 text-right font-mono-num">—</td>
                        <td className="px-3 py-2 text-right font-mono-num">—</td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {formatAccountingUgx(eq.profitForYear)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {formatAccountingUgx(eq.profitForYear)}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-2 text-slate-800">Dividends Declared / Proposed</td>
                        <td className="px-3 py-2 text-right font-mono-num">—</td>
                        <td className="px-3 py-2 text-right font-mono-num">—</td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {eq.dividendsDeclared !== null
                            ? formatAccountingUgx(-eq.dividendsDeclared)
                            : 'N/A'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {eq.dividendsDeclared !== null
                            ? formatAccountingUgx(-eq.dividendsDeclared)
                            : 'N/A'}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-2 text-slate-800">Prior-Period Adjustments (net)</td>
                        <td className="px-3 py-2 text-right font-mono-num">—</td>
                        <td className="px-3 py-2 text-right font-mono-num">—</td>
                        <td className="px-3 py-2 text-right font-mono-num">{formatAccountingUgx(eq.priorPeriodAdjustments)}</td>
                        <td className="px-3 py-2 text-right font-mono-num">{formatAccountingUgx(eq.priorPeriodAdjustments)}</td>
                      </tr>
                      <tr className="bg-slate-50 font-semibold">
                        <td className="px-3 py-2 text-slate-900">Calculated Closing Balance</td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {formatAccountingUgx(eq.closingShareCapitalCalculated)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {formatAccountingUgx(eq.closingOtherReservesCalculated)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {formatAccountingUgx(eq.closingRetainedEarningsCalculated)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {formatAccountingUgx(eq.closingTotalEquityCalculated)}
                        </td>
                      </tr>
                      <tr className="bg-slate-50 font-semibold">
                        <td className="px-3 py-2 text-slate-900">
                          Reported Closing Balance (Balance Sheet)
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {formatAccountingUgx(eq.closingShareCapitalReported)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {formatAccountingUgx(eq.closingOtherReservesReported)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {formatAccountingUgx(eq.closingRetainedEarningsReported)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {formatAccountingUgx(eq.closingTotalEquityReported)}
                        </td>
                      </tr>
                      <tr
                        className={
                          hasFailure
                            ? 'bg-rose-50/70 font-semibold text-rose-900'
                            : 'bg-slate-50 font-semibold text-slate-900'
                        }
                      >
                        <td className="px-3 py-2">Unexplained Variance (Reported - Calculated)</td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {eq.closingShareCapitalReported !== null && eq.closingShareCapitalCalculated !== null ? formatAccountingUgx(eq.closingShareCapitalReported - eq.closingShareCapitalCalculated) : 'N/A'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {eq.closingOtherReservesReported !== null && eq.closingOtherReservesCalculated !== null ? formatAccountingUgx(eq.closingOtherReservesReported - eq.closingOtherReservesCalculated) : 'N/A'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {formatAccountingUgx(eq.retainedEarningsVariance)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {formatAccountingUgx(eq.totalEquityVariance)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {eq.notes.length > 0 && (
                  <div className="border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
                    <ul className="list-disc space-y-0.5 pl-4">
                      {eq.notes.map((n, idx) => (
                        <li key={idx}>{n}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ==================== 3. Opening and Closing Balance Checks View (Pivoted) ====================
interface OpeningClosingChecksViewProps {
  checks: OpeningClosingCheck[];
  sortedReturns?: ParsedReturn[];
  onSaveContinuityNote: (note: OpeningClosingNoteState) => void;
}

export const OpeningClosingChecksView: React.FC<OpeningClosingChecksViewProps> = ({
  checks,
  sortedReturns = [],
  onSaveContinuityNote,
}) => {
  const [statusFilter, setStatusFilter] = useState<'All' | StandardCheckStatus>('All');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftExplanation, setDraftExplanation] = useState('');
  const [draftComments, setDraftComments] = useState('');

  const pivotedRows = useMemo(
    () => buildPivotedOpeningClosingRows(sortedReturns, checks),
    [sortedReturns, checks]
  );

  const counts = useMemo(() => {
    const res = { PASS: 0, FAILED: 0, 'INSUFFICIENT DATA': 0 };
    for (const c of checks) {
      if (c.status === 'Passed') res.PASS += 1;
      else if (c.status === 'Failed – reconciliation required') res.FAILED += 1;
      else res['INSUFFICIENT DATA'] += 1;
    }
    return res;
  }, [checks]);

  const filteredRows = useMemo(() => {
    if (statusFilter === 'All') return pivotedRows;
    return pivotedRows.filter((row) =>
      Object.values(row.cellsByReturnId).some((cell) => cell.status === statusFilter)
    );
  }, [pivotedRows, statusFilter]);

  if (sortedReturns.length < 2 || pivotedRows.length === 0) {
    return (
      <div className="border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
        Continuity checks are generated only between adjacent financial years. The earliest uploaded
        return is the baseline; no movement is inferred across missing intervening years. Upload the
        intervening return or verify the opening balances from independent records.
      </div>
    );
  }

  const startEdit = (checkId: string, explanation: string, comments: string) => {
    setEditingId(checkId);
    setDraftExplanation(explanation);
    setDraftComments(comments);
  };

  const renderCellBadge = (st: StandardCheckStatus) => {
    if (st === 'PASS') {
      return (
        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          PASS
        </span>
      );
    }
    if (st === 'FAILED') {
      return (
        <span className="inline-flex items-center gap-1 font-semibold text-rose-700">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          FAILED
        </span>
      );
    }
    if (st === 'NOT APPLICABLE') {
      return <span className="font-medium text-slate-500">NOT APPLICABLE</span>;
    }
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
        <Info className="h-3.5 w-3.5 shrink-0" />
        INSUFFICIENT DATA
      </span>
    );
  };

  const totalColSpan = 4 + sortedReturns.length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="border border-slate-200 bg-white p-3.5">
          <div className="text-xs text-slate-500">Relevant Balance Items</div>
          <div className="mt-1 font-mono-num text-xl font-semibold text-slate-900">
            {pivotedRows.length}
          </div>
        </div>
        <div className="border border-slate-200 bg-white p-3.5">
          <div className="text-xs text-emerald-700">PASS</div>
          <div className="mt-1 font-mono-num text-xl font-semibold text-emerald-700">
            {counts.PASS}
          </div>
        </div>
        <div className="border border-slate-200 bg-white p-3.5">
          <div className="text-xs text-rose-700">FAILED</div>
          <div className="mt-1 font-mono-num text-xl font-semibold text-rose-700">
            {counts.FAILED}
          </div>
        </div>
        <div className="border border-slate-200 bg-white p-3.5">
          <div className="text-xs text-amber-700">INSUFFICIENT DATA</div>
          <div className="mt-1 font-mono-num text-xl font-semibold text-amber-700">
            {counts['INSUFFICIENT DATA']}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border border-slate-200 bg-white px-4 py-2.5 text-xs">
        <div className="flex flex-wrap gap-2">
          {(['All', 'FAILED', 'PASS', 'INSUFFICIENT DATA'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded border px-2.5 py-1 font-medium whitespace-nowrap ${
                statusFilter === st
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
        <span className="text-slate-500">
          Missing balances are never treated as zero. The first uploaded year is a baseline; gaps
          between uploaded financial years are not treated as year-on-year movements.
        </span>
      </div>

      <div className="overflow-x-auto border border-slate-200 bg-white">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-900 text-white">
              <th className="sticky left-0 z-10 min-w-[230px] bg-slate-900 px-3 py-2.5 font-semibold">
                Balance Item & Basis
              </th>
              {sortedReturns.map((ret) => {
                const pInfo = getReturnPeriodInfo(sortedReturns, ret.id);
                return (
                  <th
                    key={ret.id}
                    className="min-w-[210px] px-3 py-2.5 font-semibold whitespace-nowrap"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>{ret.metadata.financialYear}</span>
                      {pInfo.isShort && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">
                          Short ({pInfo.days}d)
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] font-normal text-slate-300">{pInfo.subtitle}</div>
                  </th>
                );
              })}
              <th className="min-w-[130px] px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                Latest Diff (UGX)
              </th>
              <th className="min-w-[240px] px-3 py-2.5 font-semibold">
                Officer Note / Adjustment
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredRows.map((row) => {
              const checkId = row.latestCheckId;
              const isEditing = Boolean(checkId && editingId === checkId);

              return (
                <React.Fragment key={row.canonicalKey}>
                  <tr className="align-top hover:bg-slate-50/70">
                    <td className="sticky left-0 z-10 bg-white px-3 py-2.5">
                      <div className="font-semibold text-slate-900">{row.accountItem}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {row.checkDescription}
                      </div>
                    </td>

                    {sortedReturns.map((ret) => {
                      const cell = row.cellsByReturnId[ret.id];
                      if (!cell) {
                        return (
                          <td key={ret.id} className="px-3 py-2.5 text-slate-400">
                            N/A
                          </td>
                        );
                      }
                      const cellBg =
                        cell.status === 'FAILED'
                          ? 'bg-rose-50/60'
                          : cell.status === 'PASS'
                          ? 'bg-emerald-50/40'
                          : 'bg-amber-50/40';

                      return (
                        <td key={ret.id} className={`px-3 py-2.5 ${cellBg}`}>
                          <div>{renderCellBadge(cell.status)}</div>
                          <div className="mt-1 space-y-0.5 font-mono-num text-[11px] text-slate-700">
                            {cell.previousClosingBalance !== null && (
                              <div>Prev Close: {formatUgx(cell.previousClosingBalance)}</div>
                            )}
                            <div>
                              Open:{' '}
                              {cell.currentOpeningBalance !== null
                                ? formatUgx(cell.currentOpeningBalance)
                                : cell.previousFinancialYear
                                ? 'Blank'
                                : 'N/A'}
                            </div>
                            {cell.difference !== null && Math.abs(cell.difference) > 0.01 && (
                              <div className="font-semibold text-rose-700">
                                Diff: {formatAccountingUgx(cell.difference)}
                              </div>
                            )}
                          </div>
                        </td>
                      );
                    })}

                    <td className="px-3 py-2.5 text-right font-mono-num whitespace-nowrap font-semibold text-slate-900">
                      {row.latestDifference !== null
                        ? formatAccountingUgx(row.latestDifference)
                        : 'N/A'}
                    </td>

                    <td className="px-3 py-2.5">
                      {row.explanationAdjustment || row.reviewComments ? (
                        <div className="space-y-1 text-slate-700">
                          {row.explanationAdjustment && (
                            <div>
                              <span className="font-semibold text-slate-900">Adjustment:</span>{' '}
                              {row.explanationAdjustment}
                            </div>
                          )}
                          {row.reviewComments && (
                            <div>
                              <span className="font-semibold text-slate-900">Comment:</span>{' '}
                              {row.reviewComments}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">No note recorded.</span>
                      )}
                      {checkId && (
                        <div className="mt-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              isEditing
                                ? setEditingId(null)
                                : startEdit(checkId, row.explanationAdjustment, row.reviewComments)
                            }
                            className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            {isEditing ? (
                              <>
                                <X className="h-3 w-3" /> Cancel
                              </>
                            ) : (
                              <>
                                <Edit3 className="h-3 w-3" /> Record Note / Adjustment
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>

                  {isEditing && checkId && (
                    <tr className="bg-slate-50">
                      <td colSpan={totalColSpan} className="px-4 py-3">
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                          <div>
                            <label className="block font-medium text-slate-700">
                              Explanation / Identifiable Adjustment (preserves original figures)
                            </label>
                            <input
                              type="text"
                              value={draftExplanation}
                              onChange={(e) => setDraftExplanation(e.target.value)}
                              placeholder="e.g., Prior year income tax adjustment posted directly to opening equity"
                              className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                            />
                          </div>
                          <div>
                            <label className="block font-medium text-slate-700">
                              Officer Review Comments
                            </label>
                            <div className="mt-1 flex gap-2">
                              <input
                                type="text"
                                value={draftComments}
                                onChange={(e) => setDraftComments(e.target.value)}
                                placeholder="e.g., Requested reconciliation schedule from taxpayer"
                                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  onSaveContinuityNote({
                                    checkId,
                                    explanationAdjustment: draftExplanation.trim(),
                                    reviewComments: draftComments.trim(),
                                    updatedAt: new Date().toISOString(),
                                  });
                                  setEditingId(null);
                                }}
                                className="inline-flex items-center gap-1 rounded bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                              >
                                <Save className="h-3.5 w-3.5" />
                                Save
                              </button>
                            </div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
