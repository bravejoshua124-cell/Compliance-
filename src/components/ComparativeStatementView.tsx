import React, { useMemo, useState } from 'react';
import { Search, ArrowUpRight, ArrowDownRight, Minus } from 'lucide-react';
import type { ComparativeRow, DisplayMode, ExtractedField, ParsedReturn } from '../types/ura';
import {
  buildComparativeOtherExpenses,
  buildComparativeRows,
  formatSignedUgx,
  formatUgx,
} from '../engine/comparativeEngine';
import { getPeriodDurationDays } from '../engine/riskAndValidationEngine';

interface ComparativeStatementViewProps {
  statementType: 'Balance Sheet' | 'Profit and Loss';
  sortedReturns: ParsedReturn[];
  displayMode?: DisplayMode;
  onInspectField: (field: ExtractedField, financialYear: string, returnId: string) => void;
}

export const ComparativeStatementView: React.FC<ComparativeStatementViewProps> = ({
  statementType,
  sortedReturns,
  displayMode = 'clean',
  onInspectField,
}) => {
  const [search, setSearch] = useState('');
  const [showZeroRows, setShowZeroRows] = useState(false);
  const [showMovements, setShowMovements] = useState(true);
  const [activeSubTab, setActiveSubTab] = useState<'statement' | 'other-expenses'>('statement');

  const mainRows = useMemo(
    () => buildComparativeRows(sortedReturns, statementType, showZeroRows),
    [sortedReturns, statementType, showZeroRows]
  );

  const otherExpenseRows = useMemo(
    () => (statementType === 'Profit and Loss' ? buildComparativeOtherExpenses(sortedReturns) : []),
    [sortedReturns, statementType]
  );

  const activeRows: ComparativeRow[] =
    statementType === 'Profit and Loss' && activeSubTab === 'other-expenses'
      ? otherExpenseRows
      : mainRows;

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return activeRows;
    return activeRows.filter(
      (r) =>
        r.label.toLowerCase().includes(q) ||
        r.subsection.toLowerCase().includes(q) ||
        r.sourceIds.some((id) => id.toLowerCase().includes(q))
    );
  }, [activeRows, search]);

  if (sortedReturns.length === 0) {
    return (
      <div className="border border-slate-200 bg-white p-8 text-center">
        <p className="text-sm font-medium text-slate-900">No returns loaded for comparison</p>
        <p className="mt-1 text-xs text-slate-500">
          Upload one or more URA income tax return HTML files to view side-by-side {statementType}{' '}
          comparisons.
        </p>
      </div>
    );
  }

  const showVarianceColumns =
    showMovements && sortedReturns.length >= 2 && activeSubTab === 'statement';
  const prevComparableRet = showVarianceColumns
    ? sortedReturns[sortedReturns.length - 2]
    : null;
  const currComparableRet = showVarianceColumns
    ? sortedReturns[sortedReturns.length - 1]
    : null;

  const totalColSpan = 1 + sortedReturns.length + (showVarianceColumns ? 2 : 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          {statementType === 'Profit and Loss' && (
            <div className="flex rounded border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setActiveSubTab('statement')}
                className={`rounded px-3 py-1.5 font-medium whitespace-nowrap ${
                  activeSubTab === 'statement'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Profit & Loss Account
              </button>
              <button
                type="button"
                onClick={() => setActiveSubTab('other-expenses')}
                className={`rounded px-3 py-1.5 font-medium whitespace-nowrap ${
                  activeSubTab === 'other-expenses'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Itemized Other Expenses ({otherExpenseRows.length})
              </button>
            </div>
          )}

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                displayMode === 'detailed'
                  ? 'Filter line items or field ID...'
                  : 'Filter line items...'
              }
              className="w-60 rounded border border-slate-200 py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
          {activeSubTab === 'statement' && (
            <label className="inline-flex cursor-pointer items-center gap-2 select-none">
              <input
                type="checkbox"
                checked={showZeroRows}
                onChange={(e) => setShowZeroRows(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900"
              />
              Include all zero-balance lines
            </label>
          )}
          {sortedReturns.length >= 2 && activeSubTab === 'statement' && (
            <label className="inline-flex cursor-pointer items-center gap-2 select-none">
              <input
                type="checkbox"
                checked={showMovements}
                onChange={(e) => setShowMovements(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900"
              />
              Show comparative variance columns
            </label>
          )}
        </div>
      </div>

      {sortedReturns.some((ret) => ret.extractionWarnings.length > 0 || ret.orderedFields.some((field) => field.status === 'not_extracted' || field.status === 'blank' || (field.subsection.toLowerCase().includes('additional') && field.value !== null))) && (
        <details className="border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          <summary className="cursor-pointer font-semibold">Extraction quality review — check missing and unmapped source values</summary>
          <div className="mt-3 space-y-3">
            {sortedReturns.map((ret) => {
              const missing = ret.orderedFields.filter((field) => field.status === 'not_extracted');
              const blank = ret.orderedFields.filter((field) => field.status === 'blank');
              const additional = ret.orderedFields.filter((field) => field.subsection.toLowerCase().includes('additional') && field.value !== null);
              if (missing.length === 0 && blank.length === 0 && additional.length === 0 && ret.extractionWarnings.length === 0) return null;
              return (
                <div key={ret.id} className="border-t border-amber-200 pt-2 first:border-0 first:pt-0">
                  <div className="font-semibold">{ret.metadata.financialYear} · {ret.fileName}</div>
                  <div className="mt-1">Not matched to source: {missing.length} · Found but blank: {blank.length} · Additional extracted fields needing mapping review: {additional.length}</div>
                  {ret.extractionWarnings.map((warning, index) => <p key={index} className="mt-1">{warning}</p>)}
                  {additional.length > 0 && <p className="mt-1"><strong>Additional values:</strong> {additional.slice(0, 8).map((field) => `${field.label} [${field.sourceId}]`).join('; ')}</p>}
                  {missing.length > 0 && <p className="mt-1"><strong>Unmatched fields:</strong> {missing.slice(0, 8).map((field) => field.label).join('; ')}{missing.length > 8 ? '; …' : ''}</p>}
                </div>
              );
            })}
          </div>
          <p className="mt-3 border-t border-amber-200 pt-2">Open Source Trace for an individual line to inspect its original source identifier and raw value. Do not enter zero where the source value is missing or blank.</p>
        </details>
      )}

      <div className="overflow-x-auto border border-slate-200 bg-white">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-900 text-white">
              <th className="sticky left-0 z-10 min-w-[260px] bg-slate-900 px-3 py-2.5 font-semibold">
                {statementType === 'Profit and Loss' && activeSubTab === 'other-expenses'
                  ? 'Other Expense Description'
                  : `${statementType} Line Item`}
              </th>
              {sortedReturns.map((ret) => {
                const days = getPeriodDurationDays(ret.metadata.periodFrom, ret.metadata.periodTo);
                const isShort = days !== null && days < 330;
                return (
                  <th
                    key={ret.id}
                    className="min-w-[145px] px-3 py-2.5 text-right font-semibold whitespace-nowrap"
                  >
                    <div className="flex items-center justify-end gap-1.5">
                      <span>{ret.metadata.financialYear}</span>
                      {isShort && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">
                          Short ({days}d)
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] font-normal text-slate-300">
                      {ret.metadata.periodFrom && ret.metadata.periodTo
                        ? `${ret.metadata.periodFrom} – ${ret.metadata.periodTo} (UGX)`
                        : 'UGX'}
                    </div>
                  </th>
                );
              })}
              {showVarianceColumns && prevComparableRet && currComparableRet && (
                <>
                  <th className="min-w-[155px] border-l border-slate-700 px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                    <div>
                      Absolute Change ({prevComparableRet.metadata.financialYear} →{' '}
                      {currComparableRet.metadata.financialYear})
                    </div>
                    <div className="text-[10px] font-normal text-slate-300">UGX</div>
                  </th>
                  <th className="min-w-[125px] border-l border-slate-700 px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                    <div>
                      Percentage Change ({prevComparableRet.metadata.financialYear} →{' '}
                      {currComparableRet.metadata.financialYear})
                    </div>
                    <div className="text-[10px] font-normal text-slate-300">%</div>
                  </th>
                </>
              )}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100">
            {filteredRows.map((row, idx) => {
              const prevSub = idx > 0 ? filteredRows[idx - 1].subsection : '';
              const showGroupHeader = row.subsection !== prevSub;

              const prevVal =
                prevComparableRet ? row.valuesByReturnId[prevComparableRet.id]?.value ?? null : null;
              const currVal =
                currComparableRet ? row.valuesByReturnId[currComparableRet.id]?.value ?? null : null;
              const absChange =
                prevVal !== null && currVal !== null
                  ? Number((currVal - prevVal).toFixed(2))
                  : null;
              const pctChange =
                absChange !== null && prevVal !== null && prevVal !== 0
                  ? Number(((absChange / prevVal) * 100).toFixed(2))
                  : null;

              return (
                <React.Fragment key={row.key}>
                  {showGroupHeader && (
                    <tr className="bg-slate-100/90">
                      <td
                        colSpan={totalColSpan}
                        className="px-3 py-1.5 text-[11px] font-semibold tracking-wide text-slate-700 uppercase"
                      >
                        {row.subsection}
                      </td>
                    </tr>
                  )}
                  <tr
                    className={`hover:bg-slate-50/80 ${
                      row.isTotal ? 'bg-slate-50 font-semibold text-slate-900' : 'text-slate-700'
                    }`}
                  >
                    <td
                      className={`sticky left-0 z-10 px-3 py-2 ${
                        row.isTotal ? 'bg-slate-50 font-semibold' : 'bg-white'
                      }`}
                    >
                      <div className="text-slate-900">{row.label}</div>
                      {displayMode === 'detailed' && (
                        <div className="font-mono text-[10px] text-slate-400">
                          {row.sourceIds.slice(0, 2).join(', ')}
                        </div>
                      )}
                    </td>

                    {sortedReturns.map((ret) => {
                      const cell = row.valuesByReturnId[ret.id];
                      const fieldObj = ret.fields[row.key];
                      const isModified =
                        cell.manualOverride !== undefined && cell.manualOverride !== null;
                      const inspectField: ExtractedField = fieldObj || {
                        key: row.key,
                        label: row.label,
                        section: row.section,
                        subsection: row.subsection,
                        sourceId: 'not_extracted',
                        sourceName: 'No source field was extracted',
                        sourceFile: ret.fileName,
                        rawValue: '',
                        value: null,
                        status: 'not_extracted',
                        originalValue: null,
                        originalRawValue: '',
                        originalStatus: 'not_extracted',
                      };

                      return (
                        <td
                          key={ret.id}
                          onClick={() => onInspectField(inspectField, ret.metadata.financialYear, ret.id)}
                          title={
                            displayMode === 'detailed' && fieldObj
                              ? `Click to inspect HTML source (${cell.sourceId}) or apply manual correction`
                              : fieldObj
                              ? 'Click to view or override figure'
                              : 'Information is missing. Click to enter it manually.'
                          }
                          className="cursor-pointer px-3 py-2 text-right font-mono-num whitespace-nowrap hover:bg-sky-50/60"
                        >
                          {cell.value !== null ? (
                            <span className={isModified ? 'text-sky-700 underline decoration-dotted' : ''}>
                              {formatUgx(cell.value)}
                            </span>
                          ) : (
                            <span className="font-sans text-[11px] italic text-amber-700">
                              {cell.status === 'blank'
                                ? 'Missing (Blank)'
                                : cell.status === 'section_unavailable'
                                ? fieldObj?.manualEntryStatus === 'confirmed_unavailable'
                                  ? 'Officer reviewed — unavailable'
                                  : 'Unavailable'
                                : 'Not Extracted'}
                            </span>
                          )}
                        </td>
                      );
                    })}

                    {showVarianceColumns && (
                      <>
                        <td className="border-l border-slate-100 px-3 py-2 text-right font-mono-num whitespace-nowrap">
                          {absChange === null ? (
                            <span className="font-sans text-[11px] text-slate-400">N/A</span>
                          ) : (
                            <span
                              className={`inline-flex items-center gap-0.5 ${
                                absChange > 0
                                  ? 'text-emerald-700'
                                  : absChange < 0
                                  ? 'text-rose-700'
                                  : 'text-slate-500'
                              }`}
                            >
                              {absChange > 0 && <ArrowUpRight className="h-3 w-3" />}
                              {absChange < 0 && <ArrowDownRight className="h-3 w-3" />}
                              {absChange === 0 && <Minus className="h-3 w-3" />}
                              {formatSignedUgx(absChange)}
                            </span>
                          )}
                        </td>
                        <td className="border-l border-slate-100 px-3 py-2 text-right font-mono-num whitespace-nowrap">
                          {pctChange === null ? (
                            <span className="font-sans text-[11px] text-slate-400">N/A</span>
                          ) : (
                            <span
                              className={
                                pctChange > 0
                                  ? 'text-emerald-700'
                                  : pctChange < 0
                                  ? 'text-rose-700'
                                  : 'text-slate-500'
                              }
                            >
                              {pctChange > 0 ? `+${pctChange.toFixed(2)}%` : `${pctChange.toFixed(2)}%`}
                            </span>
                          )}
                        </td>
                      </>
                    )}
                  </tr>
                </React.Fragment>
              );
            })}
            {filteredRows.length === 0 && (
              <tr>
                <td colSpan={totalColSpan} className="px-4 py-8 text-center text-xs text-slate-500">
                  No line items match your current filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {displayMode === 'detailed' ? (
        <p className="text-[11px] text-slate-500">
          Detailed Review Mode: click any extracted figure to inspect its URA HTML field identifier,
          raw string, and source file, or apply an auditable override.
        </p>
      ) : (
        <p className="text-[11px] text-slate-500">
          Amounts in Uganda Shillings (UGX). Short accounting periods (&lt;330 days) are labeled
          without annualization.
        </p>
      )}
    </div>
  );
};

