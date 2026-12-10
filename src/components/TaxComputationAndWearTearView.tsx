import React, { useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { DisplayMode, ExtractedField, ParsedReturn } from '../types/ura';
import {
  buildComparativeRows,
  formatUgx,
  getEffectiveFieldStatus,
  getEffectiveFieldValue,
} from '../engine/comparativeEngine';
import { getPeriodDurationDays } from '../engine/riskAndValidationEngine';

interface TaxComputationViewProps {
  sortedReturns: ParsedReturn[];
  displayMode?: DisplayMode;
  onInspectField: (field: ExtractedField, financialYear: string, returnId: string) => void;
}

const FyHeaderCells: React.FC<{ sortedReturns: ParsedReturn[] }> = ({ sortedReturns }) => (
  <>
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
  </>
);

const SEC_CH_KEYS = [
  'chrgIncmTaxAsetBusiness',
  'chrgIncmTaxAsetBsnsTaxRate',
  'chrgIncmTaxAsetBsnsTaxAmnt',
  'chrgIncmTaxAsetLossTaxAmnt',
  'compuTaxLiaAggregateTaxLia',
  'compuTaxLiaTotProvTax',
  'compuTaxLiaTaxWithHeld',
  'compuTaxLiaTotTaxPaid',
  'incomeTaxPayableNewlyAdded',
  'compuTaxLiaRefund',
];

export const TaxComputationView: React.FC<TaxComputationViewProps> = ({
  sortedReturns,
  displayMode = 'clean',
  onInspectField,
}) => {
  const tcRows = useMemo(
    () => buildComparativeRows(sortedReturns, 'Tax Computation', true),
    [sortedReturns]
  );

  const missingReturns = sortedReturns.filter((r) => !r.sectionAvailability.taxComputation);

  const dynamicNonAllowable = useMemo(
    () => buildPivotedDynamicItems(sortedReturns, (r) => r.nonAllowableDynamic),
    [sortedReturns]
  );
  const dynamicAllowable = useMemo(
    () => buildPivotedDynamicItems(sortedReturns, (r) => r.allowableDynamic),
    [sortedReturns]
  );

  if (sortedReturns.length === 0) {
    return (
      <div className="border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
        Upload URA HTML returns to inspect Schedule 1 Tax Computation and Section C/H Tax Liability.
      </div>
    );
  }

  const colSpan = 2 + (displayMode === 'detailed' ? 1 : 0) + sortedReturns.length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-slate-200 bg-white px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Schedule 1 Tax Computation & Section C/H Liability (Comparative)
          </h3>
          <p className="text-xs text-slate-500">
            Reconciliation from Accounting Profit Before Tax to Chargeable Income and Tax Payable
            across financial years
          </p>
        </div>
        <div className="text-xs text-slate-500">
          {sortedReturns.length} financial year{sortedReturns.length > 1 ? 's' : ''} compared · UGX
        </div>
      </div>

      {missingReturns.length > 0 && (
        <div className="flex items-start gap-3 border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div>
            <p className="font-semibold">
              Tax computation schedule not found in{' '}
              {missingReturns.map((r) => `${r.metadata.financialYear} (${r.fileName})`).join(', ')} –
              manual review required.
            </p>
            <p className="mt-1 text-amber-800">
              No statutory tax rates or adjustments have been assumed or fabricated for unavailable
              returns.
            </p>
          </div>
        </div>
      )}

      <div className="overflow-x-auto border border-slate-200 bg-white">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-900 text-white">
              <th className="px-3 py-2.5 font-semibold">Schedule Section</th>
              <th className="sticky left-0 z-10 min-w-[260px] bg-slate-900 px-3 py-2.5 font-semibold">
                Line Item Description
              </th>
              {displayMode === 'detailed' && (
                <th className="px-3 py-2.5 font-semibold">Source Field ID</th>
              )}
              <FyHeaderCells sortedReturns={sortedReturns} />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {tcRows.map((row, idx) => {
              const prevSub = idx > 0 ? tcRows[idx - 1].subsection : '';
              const showGroup = row.subsection !== prevSub;
              return (
                <React.Fragment key={row.key}>
                  {showGroup && (
                    <tr className="bg-slate-100/90">
                      <td
                        colSpan={colSpan}
                        className="px-3 py-1.5 text-[11px] font-semibold tracking-wide text-slate-700 uppercase"
                      >
                        {row.subsection}
                      </td>
                    </tr>
                  )}
                  <tr
                    className={`hover:bg-slate-50/70 ${
                      row.isTotal ? 'bg-slate-50 font-semibold text-slate-900' : 'text-slate-700'
                    }`}
                  >
                    <td className="px-3 py-2 text-slate-500">{row.subsection}</td>
                    <td
                      className={`sticky left-0 z-10 px-3 py-2 text-slate-900 ${
                        row.isTotal ? 'bg-slate-50 font-semibold' : 'bg-white'
                      }`}
                    >
                      {row.label}
                    </td>
                    {displayMode === 'detailed' && (
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-500">
                        {row.sourceIds.slice(0, 2).join(', ')}
                      </td>
                    )}
                    {sortedReturns.map((ret) => {
                      const cell = row.valuesByReturnId[ret.id];
                      const fld = ret.fields[row.key];
                      const isModified =
                        cell.manualOverride !== undefined && cell.manualOverride !== null;
                      return (
                        <td
                          key={ret.id}
                          onClick={() => {
                            if (fld) onInspectField(fld, ret.metadata.financialYear, ret.id);
                          }}
                          className={`px-3 py-2 text-right font-mono-num whitespace-nowrap ${
                            fld ? 'cursor-pointer hover:bg-sky-50/60' : ''
                          }`}
                        >
                          {cell.value !== null ? (
                            <span
                              className={isModified ? 'text-sky-700 underline decoration-dotted' : ''}
                            >
                              {formatUgx(cell.value)}
                            </span>
                          ) : (
                            <span className="font-sans text-[11px] italic text-amber-700">
                              {cell.status === 'blank'
                                ? 'Missing (Blank)'
                                : cell.status === 'section_unavailable'
                                ? 'Unavailable'
                                : 'Not Extracted'}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                </React.Fragment>
              );
            })}

            {SEC_CH_KEYS.some((k) => sortedReturns.some((r) => Boolean(r.fields[k]))) && (
              <tr className="bg-slate-100/90">
                <td
                  colSpan={colSpan}
                  className="px-3 py-1.5 text-[11px] font-semibold tracking-wide text-slate-700 uppercase"
                >
                  Tax Liability & Credits (Section C & H)
                </td>
              </tr>
            )}
            {SEC_CH_KEYS.map((k) => {
              const sample = sortedReturns.map((r) => r.fields[k]).find(Boolean);
              if (!sample) return null;
              const isTotal =
                k === 'compuTaxLiaAggregateTaxLia' || k === 'incomeTaxPayableNewlyAdded';
              return (
                <tr
                  key={k}
                  className={`hover:bg-slate-50/70 ${
                    isTotal ? 'bg-slate-50 font-semibold text-slate-900' : 'text-slate-700'
                  }`}
                >
                  <td className="px-3 py-2 text-slate-500">{sample.subsection}</td>
                  <td
                    className={`sticky left-0 z-10 px-3 py-2 text-slate-900 ${
                      isTotal ? 'bg-slate-50 font-semibold' : 'bg-white'
                    }`}
                  >
                    {sample.label}
                  </td>
                  {displayMode === 'detailed' && (
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-500">
                      {sample.sourceId}
                    </td>
                  )}
                  {sortedReturns.map((ret) => {
                    const fld = ret.fields[k];
                    const val = getEffectiveFieldValue(fld);
                    const status = getEffectiveFieldStatus(fld);
                    return (
                      <td
                        key={ret.id}
                        onClick={() => {
                          if (fld) onInspectField(fld, ret.metadata.financialYear, ret.id);
                        }}
                        className={`px-3 py-2 text-right font-mono-num whitespace-nowrap ${
                          fld ? 'cursor-pointer hover:bg-sky-50/60' : ''
                        }`}
                      >
                        {val !== null ? (
                          k === 'chrgIncmTaxAsetBsnsTaxRate' ? (
                            `${val}%`
                          ) : (
                            formatUgx(val)
                          )
                        ) : (
                          <span className="font-sans text-[11px] italic text-amber-700">
                            {status === 'blank'
                              ? 'Missing (Blank)'
                              : status === 'section_unavailable'
                              ? 'Unavailable'
                              : 'Not Extracted'}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {(dynamicNonAllowable.length > 0 || dynamicAllowable.length > 0) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <PivotedDynamicScheduleCard
            title="Schedule 1A: Dynamic Other Non-Allowable Expenses"
            rows={dynamicNonAllowable}
            sortedReturns={sortedReturns}
          />
          <PivotedDynamicScheduleCard
            title="Schedule 1B: Dynamic Other Allowable Deductions"
            rows={dynamicAllowable}
            sortedReturns={sortedReturns}
          />
        </div>
      )}
    </div>
  );
};

interface PivotedDynamicItem {
  key: string;
  description: string;
  valuesByReturnId: Record<string, { amount: number | null; status: string }>;
}

function buildPivotedDynamicItems(
  sortedReturns: ParsedReturn[],
  selector: (ret: ParsedReturn) => ParsedReturn['nonAllowableDynamic']
): PivotedDynamicItem[] {
  const descMap = new Map<string, string>();
  for (const ret of sortedReturns) {
    for (const item of selector(ret)) {
      const norm = item.description.trim().toLowerCase().replace(/\s+/g, ' ');
      if (!descMap.has(norm)) descMap.set(norm, item.description.trim());
    }
  }
  const rows: PivotedDynamicItem[] = [];
  for (const [norm, description] of descMap.entries()) {
    const valuesByReturnId: PivotedDynamicItem['valuesByReturnId'] = {};
    for (const ret of sortedReturns) {
      const matches = selector(ret).filter(
        (d) => d.description.trim().toLowerCase().replace(/\s+/g, ' ') === norm
      );
      if (matches.length === 0) {
        valuesByReturnId[ret.id] = {
          amount: ret.sectionAvailability.taxComputation ? 0 : null,
          status: ret.sectionAvailability.taxComputation ? 'zero' : 'section_unavailable',
        };
      } else {
        const valid = matches.filter((m) => m.amount !== null);
        valuesByReturnId[ret.id] = {
          amount:
            valid.length > 0
              ? Number(valid.reduce((s, m) => s + (m.amount ?? 0), 0).toFixed(2))
              : null,
          status: valid.length > 0 ? 'reported' : 'blank',
        };
      }
    }
    rows.push({ key: norm, description, valuesByReturnId });
  }
  return rows;
}

const PivotedDynamicScheduleCard: React.FC<{
  title: string;
  rows: PivotedDynamicItem[];
  sortedReturns: ParsedReturn[];
}> = ({ title, rows, sortedReturns }) => (
  <div className="overflow-x-auto border border-slate-200 bg-white">
    <div className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800">
      {title}
    </div>
    {rows.length === 0 ? (
      <div className="p-4 text-xs text-slate-500">No itemized entries reported.</div>
    ) : (
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-900 text-white">
            <th className="px-3 py-2 text-left font-semibold">Description</th>
            {sortedReturns.map((ret) => (
              <th key={ret.id} className="px-3 py-2 text-right font-semibold whitespace-nowrap">
                {ret.metadata.financialYear} (UGX)
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.key}>
              <td className="px-3 py-2 text-slate-800">{r.description}</td>
              {sortedReturns.map((ret) => {
                const cell = r.valuesByReturnId[ret.id];
                return (
                  <td
                    key={ret.id}
                    className="px-3 py-2 text-right font-mono-num whitespace-nowrap text-slate-900"
                  >
                    {cell.amount !== null ? formatUgx(cell.amount) : 'Missing'}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    )}
  </div>
);

export const WearAndTearView: React.FC<TaxComputationViewProps> = ({
  sortedReturns,
  displayMode = 'clean',
  onInspectField,
}) => {
  if (sortedReturns.length === 0) {
    return (
      <div className="border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
        Upload URA HTML returns to inspect Schedule 2 Wear and Tear & Capital Allowances.
      </div>
    );
  }

  const missingReturns = sortedReturns.filter((r) => !r.sectionAvailability.wearAndTear);
  const colSpan = 2 + sortedReturns.length;

  const classOrder: Array<{
    classKey: '40' | '35' | '30' | '20' | 'Total';
    defaultTitle: string;
  }> = [
    { classKey: '40', defaultTitle: 'Part 3: Class I — Computers & Data Handling (40%)' },
    { classKey: '35', defaultTitle: 'Part 3: Class II — Automobiles, Buses & Heavy Equipment (35%)' },
    { classKey: '30', defaultTitle: 'Part 3: Class III — Other Motor Vehicles & Machinery (30%)' },
    { classKey: '20', defaultTitle: 'Part 3: Class IV — Furniture, Fixtures & Other Assets (20%)' },
    { classKey: 'Total', defaultTitle: 'Part 3: Total Wear & Tear Schedule (Classes I–IV)' },
  ];

  const metricSpecs: Array<{
    key: string;
    label: string;
    isTotal?: boolean;
    pick: (
      cls: ParsedReturn['wearAndTearClasses'][number]
    ) => ParsedReturn['wearAndTearClasses'][number]['openingWdv'];
  }> = [
    { key: 'open', label: 'Opening Written-Down Value (WDV)', pick: (c) => c.openingWdv },
    { key: 'add', label: 'Additions During the Year', pick: (c) => c.additions },
    { key: 'disp', label: 'Disposals During the Year', pick: (c) => c.disposals },
    { key: 'net', label: 'Net Amount', pick: (c) => c.netAmount },
    {
      key: 'allow',
      label: 'Wear & Tear Allowance',
      pick: (c) => c.wearAndTearAllowance,
      isTotal: true,
    },
    {
      key: 'close',
      label: 'Closing Written-Down Value (WDV)',
      pick: (c) => c.closingWdv,
      isTotal: true,
    },
  ];

  const summaryKeys = [
    'initialAllowPlantMachine',
    'depreciationAllowance',
    'initialAllowIndstryBuild',
    'indusBuildDed',
    'startUpCostMain',
    'intangibleAssets',
    'dedcOnAcquisition',
    'totalAllowance',
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-slate-200 bg-white px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Schedule 2 — Wear and Tear & Capital Allowance Schedules (Comparative)
          </h3>
          <p className="text-xs text-slate-500">
            Class I (40%), Class II (35%), Class III (30%), Class IV (20%), Summary Totals, and
            Accounting Depreciation vs Tax Capital Allowances
          </p>
        </div>
        <div className="text-xs text-slate-500">
          {sortedReturns.length} financial year{sortedReturns.length > 1 ? 's' : ''} compared · UGX
        </div>
      </div>

      {missingReturns.length > 0 && (
        <div className="flex items-start gap-3 border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div>
            <p className="font-semibold">
              Wear and Tear schedule not found in{' '}
              {missingReturns.map((r) => `${r.metadata.financialYear} (${r.fileName})`).join(', ')} –
              manual review required.
            </p>
            <p className="mt-1 text-amber-800">
              Schedule 2 capital allowance sections were not present in those return file(s).
            </p>
          </div>
        </div>
      )}

      <div className="overflow-x-auto border border-slate-200 bg-white">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-900 text-white">
              <th className="px-3 py-2.5 font-semibold">Schedule Section / Asset Class</th>
              <th className="sticky left-0 z-10 min-w-[260px] bg-slate-900 px-3 py-2.5 font-semibold">
                Line Item Description
              </th>
              <FyHeaderCells sortedReturns={sortedReturns} />
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100">
            {/* Group 1: Depreciation vs Capital Allowance Comparison */}
            <tr className="bg-slate-100/90">
              <td
                colSpan={colSpan}
                className="px-3 py-1.5 text-[11px] font-semibold tracking-wide text-slate-700 uppercase"
              >
                Depreciation vs Tax Capital Allowances Comparison
              </td>
            </tr>
            {[
              {
                key: 'acc_depr',
                label: 'Accounting Depreciation (P&L / Schedule 1)',
                getField: (r: ParsedReturn) =>
                  r.fields['addDepreciation'] ?? r.fields['prftLossDepreciation'],
              },
              {
                key: 'tax_cap',
                label: 'Tax Capital Allowances Claimed (Schedule 2)',
                getField: (r: ParsedReturn) =>
                  r.fields['totalAllowance'] ?? r.fields['capitalDeduct'],
              },
            ].map((item) => (
              <tr key={item.key} className="text-slate-700 hover:bg-slate-50/70">
                <td className="px-3 py-2 text-slate-500">Comparison</td>
                <td className="sticky left-0 z-10 bg-white px-3 py-2 text-slate-900">
                  {item.label}
                </td>
                {sortedReturns.map((ret) => {
                  const fld = item.getField(ret);
                  const val = getEffectiveFieldValue(fld);
                  const st = getEffectiveFieldStatus(fld);
                  return (
                    <td
                      key={ret.id}
                      onClick={() => {
                        if (fld) onInspectField(fld, ret.metadata.financialYear, ret.id);
                      }}
                      title={
                        displayMode === 'detailed' && fld
                          ? `Inspect ${fld.sourceId}`
                          : fld
                          ? 'Click to inspect or override'
                          : undefined
                      }
                      className={`px-3 py-2 text-right font-mono-num whitespace-nowrap ${
                        fld ? 'cursor-pointer hover:bg-sky-50/50' : ''
                      }`}
                    >
                      {val !== null ? (
                        formatUgx(val)
                      ) : (
                        <span className="font-sans text-[11px] italic text-amber-700">
                          {st === 'blank' ? 'Missing (Blank)' : 'Not Extracted'}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="bg-slate-50 font-semibold text-slate-900">
              <td className="px-3 py-2 text-slate-500">Comparison</td>
              <td className="sticky left-0 z-10 bg-slate-50 px-3 py-2 font-semibold text-slate-900">
                Timing / Rate Difference (Accounting Depr - Tax Capital Allowances)
              </td>
              {sortedReturns.map((ret) => {
                const acc = getEffectiveFieldValue(
                  ret.fields['addDepreciation'] ?? ret.fields['prftLossDepreciation']
                );
                const cap = getEffectiveFieldValue(
                  ret.fields['totalAllowance'] ?? ret.fields['capitalDeduct']
                );
                const diff =
                  acc !== null && cap !== null ? Number((acc - cap).toFixed(2)) : null;
                return (
                  <td key={ret.id} className="px-3 py-2 text-right font-mono-num whitespace-nowrap">
                    {diff !== null ? (
                      formatUgx(diff)
                    ) : (
                      <span className="font-sans text-[11px] text-slate-400">N/A</span>
                    )}
                  </td>
                );
              })}
            </tr>

            {/* Group 2: Part 3 Classes I-IV + Total */}
            {classOrder.map((cOrd) => {
              const sampleCls = sortedReturns
                .flatMap((ret) => ret.wearAndTearClasses)
                .find((c) => c.classKey === cOrd.classKey);
              const sectionTitle = sampleCls
                ? `Part 3: ${sampleCls.className}${sampleCls.rateLabel ? ` (${sampleCls.rateLabel})` : ''}`
                : cOrd.defaultTitle;
              const isTotalClass = cOrd.classKey === 'Total';

              return (
                <React.Fragment key={cOrd.classKey}>
                  <tr className="bg-slate-100/90">
                    <td
                      colSpan={colSpan}
                      className="px-3 py-1.5 text-[11px] font-semibold tracking-wide text-slate-700 uppercase"
                    >
                      {sectionTitle}
                    </td>
                  </tr>
                  {metricSpecs.map((mSpec) => {
                    const rowBold = isTotalClass || Boolean(mSpec.isTotal);
                    return (
                      <tr
                        key={`${cOrd.classKey}_${mSpec.key}`}
                        className={`hover:bg-slate-50/70 ${
                          rowBold ? 'bg-slate-50 font-semibold text-slate-900' : 'text-slate-700'
                        }`}
                      >
                        <td className="px-3 py-2 text-slate-500">
                          {sampleCls ? sampleCls.className : cOrd.classKey}
                        </td>
                        <td
                          className={`sticky left-0 z-10 px-3 py-2 text-slate-900 ${
                            rowBold ? 'bg-slate-50 font-semibold' : 'bg-white'
                          }`}
                        >
                          {mSpec.label}
                        </td>
                        {sortedReturns.map((ret) => {
                          if (!ret.sectionAvailability.wearAndTear) {
                            return (
                              <td
                                key={ret.id}
                                className="px-3 py-2 text-right font-sans text-[11px] italic text-amber-700 whitespace-nowrap"
                              >
                                Unavailable
                              </td>
                            );
                          }
                          const cls = ret.wearAndTearClasses.find(
                            (c) => c.classKey === cOrd.classKey
                          );
                          if (!cls) {
                            return (
                              <td
                                key={ret.id}
                                className="px-3 py-2 text-right font-sans text-[11px] italic text-amber-700 whitespace-nowrap"
                              >
                                Not Extracted
                              </td>
                            );
                          }
                          const fld = mSpec.pick(cls);
                          const val = getEffectiveFieldValue(fld);
                          const st = getEffectiveFieldStatus(fld);
                          return (
                            <td
                              key={ret.id}
                              onClick={() =>
                                onInspectField(fld, ret.metadata.financialYear, ret.id)
                              }
                              title={
                                displayMode === 'detailed'
                                  ? `Inspect ${fld.sourceId}`
                                  : 'Click to inspect or override'
                              }
                              className="cursor-pointer px-3 py-2 text-right font-mono-num whitespace-nowrap hover:bg-sky-50/50"
                            >
                              {val !== null ? (
                                formatUgx(val)
                              ) : (
                                <span className="font-sans text-[11px] italic text-amber-700">
                                  {st === 'blank' ? 'Missing (Blank)' : 'Not Extracted'}
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </React.Fragment>
              );
            })}

            {/* Group 3: Schedule 2 Summary */}
            <tr className="bg-slate-100/90">
              <td
                colSpan={colSpan}
                className="px-3 py-1.5 text-[11px] font-semibold tracking-wide text-slate-700 uppercase"
              >
                Schedule 2 Capital Allowance Summary (Parts 1–6 Totals)
              </td>
            </tr>
            {summaryKeys.map((k) => {
              const sampleFld = sortedReturns.map((r) => r.fields[k]).find(Boolean);
              if (!sampleFld) return null;
              const isTot = k === 'totalAllowance';
              return (
                <tr
                  key={k}
                  className={`hover:bg-slate-50/70 ${
                    isTot ? 'bg-slate-50 font-semibold text-slate-900' : 'text-slate-700'
                  }`}
                >
                  <td className="px-3 py-2 text-slate-500">Schedule 2 Summary</td>
                  <td
                    className={`sticky left-0 z-10 px-3 py-2 text-slate-900 ${
                      isTot ? 'bg-slate-50 font-semibold' : 'bg-white'
                    }`}
                  >
                    {sampleFld.label}
                  </td>
                  {sortedReturns.map((ret) => {
                    const fld = ret.fields[k];
                    const val = getEffectiveFieldValue(fld);
                    const st = getEffectiveFieldStatus(fld);
                    return (
                      <td
                        key={ret.id}
                        onClick={() => {
                          if (fld) onInspectField(fld, ret.metadata.financialYear, ret.id);
                        }}
                        className={`px-3 py-2 text-right font-mono-num whitespace-nowrap ${
                          fld ? 'cursor-pointer hover:bg-sky-50/50' : ''
                        }`}
                      >
                        {val !== null ? (
                          formatUgx(val)
                        ) : (
                          <span className="font-sans text-[11px] italic text-amber-700">
                            {st === 'blank'
                              ? 'Missing (Blank)'
                              : st === 'section_unavailable'
                              ? 'Unavailable'
                              : 'Not Extracted'}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

