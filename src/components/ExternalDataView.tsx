import React, { useMemo, useRef, useState } from 'react';
import { FileSpreadsheet, Trash2, Upload } from 'lucide-react';
import type {
  ExternalSummaryRecord,
  ExternalSourceType,
  ParsedReturn,
  TaxpayerWorkspace,
} from '../types/ura';
import {
  buildExternalRecordsFromSheet,
  downloadExternalTemplate,
  inspectExternalFile,
  suggestExternalColumnMapping,
  type ColumnMappingConfig,
  type InspectedExternalFile,
} from '../engine/externalDataParser';
import { formatSignedUgx, formatUgx } from '../engine/comparativeEngine';
import { buildExternalVarianceAnalysis, buildExternalTransactionReconciliation } from '../engine/riskAndValidationEngine';
import { findIfmisWhtOverlaps } from '../engine/thirdPartyOverlap';
import { buildIfmisEfrisReconciliation } from '../engine/ifmisEfrisReconciliation';
import { buildIfmisBuyerYearComparison } from '../engine/ifmisBuyerComparison';

interface ExternalDataViewProps {
  workspace: TaxpayerWorkspace | null;
  sortedReturns: ParsedReturn[];
  externalRecords: ExternalSummaryRecord[];
  onAddExternalRecords: (records: ExternalSummaryRecord[]) => void;
  onDeleteExternalRecord: (recordId: string) => void;
  mode?: 'analysis' | 'upload';
}

export const ExternalDataView: React.FC<ExternalDataViewProps> = ({
  workspace,
  sortedReturns,
  externalRecords,
  onAddExternalRecords,
  onDeleteExternalRecord,
  mode = 'analysis',
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [inspected, setInspected] = useState<InspectedExternalFile | null>(null);
  const [selectedSheetIdx, setSelectedSheetIdx] = useState(0);
  const [mapping, setMapping] = useState<ColumnMappingConfig | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [selectedSourceType, setSelectedSourceType] = useState<ExternalSourceType>('efris_sales');
  const ifmisRecords = useMemo(() => externalRecords.filter((record) => record.sourceType === 'ifmis'), [externalRecords]);
  const ifmisReconciliation = useMemo(() => buildIfmisEfrisReconciliation(externalRecords), [externalRecords]);
  const ifmisBuyerComparison = useMemo(() => buildIfmisBuyerYearComparison(externalRecords), [externalRecords]);
  const buyerPivotYears = ifmisBuyerComparison.financialYears;
  const buyerPivotNames = Array.from(new Set(ifmisBuyerComparison.rows.map((row) => row.buyerName))).sort((a, b) => a.localeCompare(b));
  const buyerPivotGrandTotal = (key: 'ifmisPayments' | 'efrisSales' | 'paymentsNotMatchedToEfris' | 'efrisExcessOverIfmis') => {
    const values = ifmisBuyerComparison.totalsByYear.map((row) => row[key]);
    return values.length > 0 && values.every((value) => value !== null)
      ? values.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null;
  };
  const buyerPivotDisplay = (value: number | null) => value === null
    ? <span className="text-slate-400">Not available</span>
    : value === 0 ? <span className="text-slate-400">—</span>
    : <span className="tabular-nums">{formatUgx(value)}</span>;
  const whtSalesRecords = useMemo(() => externalRecords.filter((record) => record.sourceType === 'wht_sales'), [externalRecords]);
  const whtReconciliation = useMemo(() => buildExternalTransactionReconciliation(externalRecords), [externalRecords]);
  const ifmisWhtOverlap = useMemo(() => findIfmisWhtOverlaps(externalRecords), [externalRecords]);

  const efrisRecords = useMemo(
    () => externalRecords.filter((record) => record.sourceType === 'efris_sales'),
    [externalRecords]
  );
  const salesEvidenceRecords = useMemo(
    () => externalRecords.filter((record) => record.sourceType === 'efris_sales' || record.sourceType === 'vat_return'),
    [externalRecords]
  );
  const analysis = useMemo(
    () => buildExternalVarianceAnalysis(sortedReturns, efrisRecords),
    [sortedReturns, efrisRecords]
  );
  const activeSheet = inspected?.sheets[selectedSheetIdx] ?? null;
  const comparisonYears = useMemo(() => Array.from(new Set([
    ...sortedReturns.map((ret) => ret.metadata.financialYear),
    ...externalRecords.filter((record) => record.sourceType === 'vat_return' || record.sourceType === 'efris_sales' || record.sourceType === 'ifmis').map((record) => record.financialYear),
  ])).sort((a, b) => Number(a.slice(0, 4)) - Number(b.slice(0, 4))), [sortedReturns, externalRecords]);
  const getItSales = (financialYear: string): number | null => {
    const ret = sortedReturns.find((item) => item.metadata.financialYear === financialYear);
    const value = ret?.fields?.prftLossCrdtTotSales?.value;
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  };
  const getEvidenceAmount = (sourceType: 'vat_return' | 'efris_sales', financialYear: string) => {
    const records = externalRecords.filter((record) => record.sourceType === sourceType && record.financialYear === financialYear);
    return {
      amount: records.length === 1 ? records[0].salesAmount : null,
      duplicate: records.length > 1,
      missing: records.length === 0,
      incomplete: records.length === 1 && records[0].salesAmount === null,
    };
  };
  const comparisonCell = (amount: number | null, duplicate = false, incomplete = false) => {
    if (duplicate) return <span className="font-semibold text-amber-800">Multiple uploads</span>;
    if (incomplete) return <span className="font-semibold text-amber-800">Incomplete</span>;
    return amount === null ? <span className="text-slate-400">Not uploaded</span> : <span className="tabular-nums">{formatUgx(amount)}</span>;
  };
  const varianceCell = (left: number | null, right: number | null) =>
    left === null || right === null ? <span className="text-slate-400">—</span> :
      <span className={'tabular-nums font-medium ' + (left - right < 0 ? 'text-rose-700' : 'text-slate-800')}>{formatSignedUgx(left - right)}</span>;

  const previewRecords = useMemo(() => {
    if (!inspected || !activeSheet || !mapping || !workspace) return [];
    return buildExternalRecordsFromSheet({
      fileName: inspected.fileName,
      sourceType: selectedSourceType,
      sheet: activeSheet,
      mapping,
      workspaceReturns: sortedReturns,
      activeTaxpayerTin: workspace.tin,
    });
  }, [inspected, activeSheet, mapping, workspace, sortedReturns]);

  const handleFileChosen = async (file: File | undefined) => {
    if (!file || !workspace) return;
    setStatusMsg(null);
    try {
      const result = await inspectExternalFile(file, sortedReturns, selectedSourceType);
      if (result.sheets.length === 0) {
        setStatusMsg({ type: 'err', text: 'No readable worksheet or CSV table was found in this file.' });
        return;
      }
      const salesSheets = result.sheets.map((sheet) => ({
        ...sheet,
        suggestedMapping: suggestExternalColumnMapping(sheet.headers, selectedSourceType),
      }));
      setInspected({ ...result, suggestedSourceType: selectedSourceType, sheets: salesSheets });
      setSelectedSheetIdx(0);
      setMapping(salesSheets[0].suggestedMapping);
    } catch (error) {
      setStatusMsg({
        type: 'err',
        text: 'The file could not be inspected: ' + (error instanceof Error ? error.message : 'Unknown error'),
      });
    }
  };

  const handleSheetChange = (value: string) => {
    const nextIndex = Number(value);
    setSelectedSheetIdx(nextIndex);
    setMapping(inspected?.sheets[nextIndex]?.suggestedMapping ?? null);
  };

  const handleImport = () => {
    if (!workspace || !activeSheet || !mapping) return;
    if (!workspace.tin.trim()) {
      setStatusMsg({ type: 'err', text: 'The active taxpayer TIN is unavailable. Confirm the taxpayer profile before importing external evidence.' });
      return;
    }
    if (selectedSourceType === 'efris_sales' && !mapping.taxpayerTinCol) {
      setStatusMsg({ type: 'err', text: 'Map the Seller TIN column before importing. The application must confirm that the invoices belong to this taxpayer.' });
      return;
    }
    if (selectedSourceType === 'vat_return' && !activeSheet?.reportTaxpayerTin) {
      setStatusMsg({ type: 'err', text: 'The VAT report does not expose a taxpayer TIN in its report header. Do not import it until the taxpayer identity can be verified.' });
      return;
    }
    if (selectedSourceType === 'vat_return' && activeSheet?.reportTaxpayerTin?.replace(/\D/g, '') !== workspace.tin.replace(/\D/g, '')) {
      setStatusMsg({ type: 'err', text: 'The TIN in the VAT report header does not match the active taxpayer. The workbook has not been imported.' });
      return;
    }
    if (selectedSourceType === 'efris_sales' && !mapping.salesCol) {
      setStatusMsg({ type: 'err', text: 'Map the EFRIS sales amount column before importing.' });
      return;
    }
    if (previewRecords.length === 0) {
      setStatusMsg({
        type: 'err',
        text: 'No matching sales records were found. Check the taxpayer identity, reporting period and workbook structure.',
      });
      return;
    }
    onAddExternalRecords(previewRecords);
    setStatusMsg({
      type: 'ok',
      text: 'Imported ' + previewRecords.reduce((sum, record) => sum + record.recordCount, 0) +
        ' ' + (selectedSourceType === 'vat_return' ? 'VAT monthly records' : selectedSourceType === 'ifmis' ? 'IFMIS payment rows' : 'EFRIS sales rows') + ' across ' + previewRecords.length + ' financial year(s).' +
        (selectedSourceType === 'vat_return' && previewRecords.some((record) => record.salesAmount === null) ? ' One or more financial years are marked incomplete for officer review.' : ''),
    });
    setInspected(null);
    setMapping(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };



  if (!workspace) {
    return <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
      Upload an Income Tax return first. The application uses the taxpayer TIN and financial-year details from the return to validate external evidence.
    </div>;
  }

  return (
    <div className="space-y-5">
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-blue-700">{mode === 'upload' ? 'Evidence management' : 'Sales verification · Analysis 01'}</div>
            <h2 className="mt-1 text-lg font-semibold text-slate-900">{mode === 'upload' ? 'Upload external evidence' : 'IT, VAT and EFRIS sales reconciliation'}</h2>
            <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-600">
              {mode === 'upload' ? 'Upload and manage VAT, EFRIS and IFMIS supporting evidence here. The analysis page contains the reconciliation results only.' : 'Compare Income Tax turnover, VAT-declared sales and EFRIS-fiscalised sales for each financial year. The analysis page presents the reconciliation results only.'}
            </p>
          </div>
          <div className="rounded-md bg-slate-50 px-3 py-2 text-right">
            <div className="text-xs text-slate-500">Active taxpayer</div>
            <div className="text-sm font-semibold text-slate-900">{workspace.name}</div>
            <div className="font-mono text-xs text-slate-600">{workspace.tin}</div>
          </div>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <div className="rounded-md bg-slate-50 p-3">
            <div className="text-xs text-slate-500">Income Tax returns loaded</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{sortedReturns.length}</div>
          </div>
          <div className="rounded-md bg-slate-50 p-3">
            <div className="text-xs text-slate-500">External evidence datasets</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{salesEvidenceRecords.length}</div>
          </div>
          <div className="rounded-md bg-slate-50 p-3">
            <div className="text-xs text-slate-500">Financial years compared</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{analysis.length}</div>
          </div>
        </div>
      </section>

      {mode === 'upload' && (
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-4 py-3">
          <h3 className="text-sm font-semibold text-slate-900">Upload supporting sales evidence</h3>
          <p className="mt-1 text-xs text-slate-600">Upload an EFRIS sales extract, the taxpayer's VAT periodwise summary workbook, or an IFMIS supplier payment report. VAT reports are validated using the TIN in the report header.</p>
          <label className="mt-3 block max-w-sm text-xs font-medium text-slate-700">
            Evidence source
            <select value={selectedSourceType} onChange={(event) => { setSelectedSourceType(event.target.value as ExternalSourceType); setInspected(null); setMapping(null); setStatusMsg(null); }} className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="efris_sales">EFRIS issued-sales extract</option>
              <option value="vat_return">VAT periodwise sales summary</option>
              <option value="ifmis">IFMIS supplier payment report</option>
            </select>
          </label>
        </div>
        <div className="space-y-4 p-4">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(event) => void handleFileChosen(event.target.files?.[0])}
          />
          {!inspected ? (
            <div
              onDragOver={(event) => { event.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setIsDragging(false);
                void handleFileChosen(event.dataTransfer.files?.[0]);
              }}
              className={'flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-5 py-9 text-center ' +
                (isDragging ? 'border-blue-600 bg-blue-50' : 'border-slate-300 bg-slate-50')}
            >
              <FileSpreadsheet className="h-8 w-8 text-slate-500" />
              <div className="mt-3 text-sm font-semibold text-slate-900">{selectedSourceType === 'vat_return' ? 'VAT periodwise summary workbook' : selectedSourceType === 'ifmis' ? 'IFMIS supplier payment report' : 'EFRIS sales extract'}</div>
              <p className="mt-1 max-w-xl text-xs text-slate-600">Excel or CSV · Seller TIN · Financial Year or invoice date · sales amount</p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 inline-flex items-center gap-2 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700"
              >
                <Upload className="h-4 w-4" />{selectedSourceType === 'vat_return' ? 'Choose VAT workbook' : selectedSourceType === 'ifmis' ? 'Choose IFMIS report' : 'Choose EFRIS sales file'}
              </button>
              <button
                type="button"
                onClick={() => downloadExternalTemplate('efris_sales')}
                className="mt-3 text-xs font-medium text-slate-700 underline"
              >
                {selectedSourceType === 'vat_return' ? 'Use the original URA VAT periodwise summary workbook' : 'Download EFRIS sales template'}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-slate-50 p-3">
                <div>
                  <div className="text-sm font-semibold text-slate-900">{inspected.fileName}</div>
                  <div className="text-xs text-slate-500">{inspected.sheets.length} worksheet(s) detected</div>
                </div>
                <button type="button" onClick={() => { setInspected(null); setMapping(null); if (fileInputRef.current) fileInputRef.current.value = ''; }} className="text-xs font-medium text-rose-700 underline">Choose another file</button>
              </div>
              {inspected.sheets.length > 1 && (
                <label className="block text-xs font-medium text-slate-700">
                  Worksheet
                  <select value={selectedSheetIdx} onChange={(event) => handleSheetChange(event.target.value)} className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
                    {inspected.sheets.map((sheet, index) => <option key={sheet.sheetName} value={index}>{sheet.sheetName}</option>)}
                  </select>
                </label>
              )}
              {mapping && activeSheet && selectedSourceType === 'efris_sales' && (
                <div className="grid gap-3 md:grid-cols-3">
                  <label className="block text-xs font-medium text-slate-700">
                    EFRIS sales amount column
                    <select value={mapping.salesCol} onChange={(event) => setMapping({ ...mapping, salesCol: event.target.value })} className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
                      <option value="">Select column</option>
                      {activeSheet.headers.map((header, index) => <option key={header + index} value={header}>{header}</option>)}
                    </select>
                  </label>
                  <label className="block text-xs font-medium text-slate-700">
                    Seller TIN column
                    <select value={mapping.taxpayerTinCol} onChange={(event) => setMapping({ ...mapping, taxpayerTinCol: event.target.value })} className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
                      <option value="">Select column</option>
                      {activeSheet.headers.map((header, index) => <option key={header + index} value={header}>{header}</option>)}
                    </select>
                  </label>
                  <label className="block text-xs font-medium text-slate-700">
                    Financial year column
                    <select value={mapping.fyCol} onChange={(event) => setMapping({ ...mapping, fyCol: event.target.value })} className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
                      <option value="">Derive from invoice date</option>
                      {activeSheet.headers.map((header, index) => <option key={header + index} value={header}>{header}</option>)}
                    </select>
                  </label>
                </div>
              )}
              <div className="rounded-md border border-slate-200 p-3">
                <div className="text-xs font-semibold text-slate-800">Import preview</div>
                {selectedSourceType === 'vat_return' && activeSheet?.reportTaxpayerTin && <p className="mt-2 text-xs text-slate-600">Report TIN: <strong>{activeSheet.reportTaxpayerTin}</strong> · Active taxpayer TIN: <strong>{workspace.tin}</strong></p>}
                {previewRecords.length > 0 ? (
                  <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {previewRecords.map((record) => (
                      <div key={record.id} className="rounded-md bg-slate-50 p-3">
                        <div className="text-xs text-slate-500">FY {record.financialYear}</div>
                        <div className="mt-1 text-sm font-semibold tabular-nums text-slate-900">UGX {record.salesAmount === null ? 'Incomplete' : formatUgx(record.salesAmount)}</div>
                        <div className="mt-1 text-xs text-slate-600">{record.recordCount} {selectedSourceType === 'vat_return' ? 'monthly VAT rows' : 'matched invoice rows'}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-amber-800">No rows currently match. Confirm the Seller TIN and sales amount mappings, and check that the report belongs to this taxpayer.</p>
                )}
                <button
                  type="button"
                  onClick={handleImport}
                  disabled={(selectedSourceType === 'efris_sales' && (!mapping?.salesCol || !mapping?.taxpayerTinCol)) || (selectedSourceType === 'vat_return' && (!activeSheet?.reportTaxpayerTin || activeSheet.reportTaxpayerTin.replace(/\D/g, '') !== workspace.tin.replace(/\D/g, ''))) || previewRecords.length === 0}
                  className="mt-3 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {selectedSourceType === 'vat_return' ? 'Import VAT sales summary' : selectedSourceType === 'ifmis' ? 'Import IFMIS payments' : 'Import matched EFRIS sales'}
                </button>
              </div>
            </div>
          )}
          {statusMsg && (
            <div role="status" className={'rounded-md border px-3 py-2 text-xs ' +
              (statusMsg.type === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800')}>
              {statusMsg.text}
            </div>
          )}
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950">
            <strong>Comparison basis:</strong> {selectedSourceType === 'vat_return' ? 'VAT sales are derived from the monthly sales categories in the VAT report; capital goods disposals and imported services are excluded.' : 'The EFRIS sales amount is taken from the selected column. Where the report provides “Net Amount Ugx + LED Payable”, that is suggested ahead of “Net Amount Ugx”.'} Confirm that the selected basis is appropriate for comparison with Income Tax turnover. Credit notes, cancellations, exemptions, non-EFRIS revenue and timing differences require officer review.
          </div>
        </div>
      </section>
      )}

      {mode === 'upload' && salesEvidenceRecords.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3">
            <h3 className="text-sm font-semibold text-slate-900">Imported sales evidence</h3>
            <p className="mt-1 text-xs text-slate-600">Each source is retained by financial year. Multiple uploads for the same source and year are flagged in the analysis rather than added together.</p>
          </div>
          <div className="divide-y divide-slate-100">
            {salesEvidenceRecords.map((record) => (
              <div key={record.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div>
                  <div className="text-sm font-medium text-slate-900">{record.fileName}</div>
                  <div className="mt-1 text-xs text-slate-500">{record.sourceType === 'vat_return' ? 'VAT return' : record.sourceType === 'ifmis' ? 'IFMIS payments' : 'EFRIS sales'} · FY {record.financialYear} · {record.recordCount} source rows · {record.periodCoverage}</div>
                  <div className="mt-1 text-xs font-semibold tabular-nums text-slate-800">{record.salesAmount === null ? 'Incomplete' : 'UGX ' + formatUgx(record.salesAmount)}</div>
                </div>
                <button type="button" onClick={() => onDeleteExternalRecord(record.id)} className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 hover:text-rose-900">
                  <Trash2 className="h-3.5 w-3.5" />Remove
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {mode === 'analysis' && (
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3">
            <h3 className="text-sm font-semibold text-slate-900">Annual sales comparison</h3>
            <p className="mt-1 text-xs text-slate-600">Financial years are shown as columns. Differences are examination indicators and require verification before any assessment action.</p>
          </div>
          {comparisonYears.length === 0 ? (
            <div className="p-5 text-sm text-slate-600">No financial years are available for comparison.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full border-collapse text-xs">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="sticky left-0 min-w-48 border-b border-r border-slate-200 bg-slate-50 px-3 py-3 text-left font-semibold text-slate-700">Comparison measure</th>
                    {comparisonYears.map((fy) => <th key={fy} className="min-w-40 border-b border-slate-200 px-3 py-3 text-right font-semibold text-slate-800">FY {fy}</th>)}
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-slate-100">
                    <th className="sticky left-0 border-r border-slate-100 bg-white px-3 py-3 text-left font-medium text-slate-700">Income Tax declared sales</th>
                    {comparisonYears.map((fy) => <td key={fy} className="px-3 py-3 text-right">{comparisonCell(getItSales(fy))}</td>)}
                  </tr>
                  <tr className="border-b border-slate-100">
                    <th className="sticky left-0 border-r border-slate-100 bg-white px-3 py-3 text-left font-medium text-slate-700">VAT declared sales</th>
                    {comparisonYears.map((fy) => { const e = getEvidenceAmount('vat_return', fy); return <td key={fy} className="px-3 py-3 text-right">{comparisonCell(e.amount, e.duplicate, e.incomplete)}</td>; })}
                  </tr>
                  <tr className="border-b border-slate-100">
                    <th className="sticky left-0 border-r border-slate-100 bg-white px-3 py-3 text-left font-medium text-slate-700">EFRIS issued sales</th>
                    {comparisonYears.map((fy) => { const e = getEvidenceAmount('efris_sales', fy); return <td key={fy} className="px-3 py-3 text-right">{comparisonCell(e.amount, e.duplicate, e.incomplete)}</td>; })}
                  </tr>
                  <tr className="border-b border-slate-100">
                    <th className="sticky left-0 border-r border-slate-100 bg-white px-3 py-3 text-left font-medium text-slate-700">IFMIS invoice amount paid</th>
                    {comparisonYears.map((fy) => {
                      const records = ifmisRecords.filter((record) => record.financialYear === fy);
                      const amount = records.length === 1 ? records[0].salesAmount : null;
                      return <td key={fy} className="px-3 py-3 text-right">{records.length > 1 ? <span className="font-semibold text-amber-800">Multiple uploads</span> : amount === null ? <span className="text-slate-400">Not uploaded</span> : <span className="tabular-nums">{formatUgx(amount)}</span>}</td>;
                    })}
                  </tr>
                  <tr className="border-b border-slate-100">
                    <th className="sticky left-0 border-r border-slate-100 bg-white px-3 py-3 text-left font-medium text-slate-700">IFMIS payments without FDN recorded</th>
                    {comparisonYears.map((fy) => {
                      const records = ifmisRecords.filter((record) => record.financialYear === fy);
                      const txns = records.flatMap((record) => record.transactionRows ?? []);
                      const count = txns.filter((row) => !row.ifmisFdn?.trim()).length;
                      return <td key={fy} className="px-3 py-3 text-right">{records.length === 0 ? <span className="text-slate-400">Not uploaded</span> : <span className="tabular-nums">{count} / {txns.length} payments</span>}</td>;
                    })}
                  </tr>
                  <tr className="border-b border-slate-100">
                    <th className="sticky left-0 border-r border-slate-100 bg-white px-3 py-3 text-left font-medium text-slate-700">IFMIS payments potentially not fiscalised (gross/payment basis)</th>
                    {comparisonYears.map((fy) => {
                      const rows = ifmisReconciliation.rows.filter((row) => row.payment.financialYear === fy && row.potentialUndeclaredSales);
                      const amount = rows.reduce((sum, row) => sum + (row.potentialSalesAmountInclusive ?? 0), 0);
                      const sourceRows = ifmisRecords.filter((record) => record.financialYear === fy);
                      return <td key={fy} className="px-3 py-3 text-right">{sourceRows.length === 0 ? <span className="text-slate-400">Not uploaded</span> : <><div className="font-semibold tabular-nums">{formatUgx(amount)}</div><div className="text-slate-500">{rows.length} flagged payments</div></>}</td>;
                    })}
                  </tr>
                  <tr className="border-b border-slate-100 bg-slate-50/70">
                    <th className="sticky left-0 border-r border-slate-100 bg-slate-50 px-3 py-3 text-left font-semibold text-slate-800">IT less VAT</th>
                    {comparisonYears.map((fy) => <td key={fy} className="px-3 py-3 text-right">{varianceCell(getItSales(fy), getEvidenceAmount('vat_return', fy).amount)}</td>)}
                  </tr>
                  <tr className="border-b border-slate-100 bg-slate-50/70">
                    <th className="sticky left-0 border-r border-slate-100 bg-slate-50 px-3 py-3 text-left font-semibold text-slate-800">VAT less EFRIS</th>
                    {comparisonYears.map((fy) => <td key={fy} className="px-3 py-3 text-right">{varianceCell(getEvidenceAmount('vat_return', fy).amount, getEvidenceAmount('efris_sales', fy).amount)}</td>)}
                  </tr>
                  <tr className="border-b border-slate-100 bg-slate-50/70">
                    <th className="sticky left-0 border-r border-slate-100 bg-slate-50 px-3 py-3 text-left font-semibold text-slate-800">IT less EFRIS</th>
                    {comparisonYears.map((fy) => <td key={fy} className="px-3 py-3 text-right">{varianceCell(getItSales(fy), getEvidenceAmount('efris_sales', fy).amount)}</td>)}
                  </tr>
                  <tr>
                    <th className="sticky left-0 border-r border-slate-100 bg-white px-3 py-3 text-left font-medium text-slate-700">Evidence status</th>
                    {comparisonYears.map((fy) => {
                      const it = getItSales(fy);
                      const vat = getEvidenceAmount('vat_return', fy);
                      const efris = getEvidenceAmount('efris_sales', fy);
                      const duplicate = vat.duplicate || efris.duplicate;
                      const complete = it !== null && vat.amount !== null && efris.amount !== null;
                      const hasDifference = complete && (it !== vat.amount || vat.amount !== efris.amount || it !== efris.amount);
                      return <td key={fy} className="px-3 py-3 text-right"><span className={duplicate ? 'font-semibold text-amber-800' : !complete ? 'text-amber-800' : hasDifference ? 'font-semibold text-blue-800' : 'font-semibold text-emerald-800'}>{duplicate ? 'Duplicate source' : !complete ? 'Evidence incomplete' : hasDifference ? 'Differences to review' : 'Amounts agree'}</span></td>;
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
          )}
          <div className="border-t border-slate-100 px-4 py-3 text-xs leading-relaxed text-slate-600">
            <strong>VAT sales basis:</strong> zero-rated local and export sales, exempt local sales, standard-rated VAT-charged sales and standard-rated deemed sales. Capital goods disposals and imported services are excluded from operating sales. Missing evidence is not treated as zero. Multiple uploads for the same source and year are flagged rather than added together.
          </div>
          <div className="px-4 pb-3 text-xs text-slate-500">This reconciliation is an examination lead, not an assessment. Confirm accounting treatment, reporting periods, credit notes, non-VATable income and timing differences.</div>
        </section>
       )}

      {mode === 'analysis' && ifmisBuyerComparison.rows.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-blue-700">Third-party comparison · Buyer / vote analysis</div>
            <h3 className="mt-1 text-sm font-semibold text-slate-900">IFMIS payments compared with EFRIS sales by buyer and financial year</h3>
            <p className="mt-1 max-w-4xl text-xs leading-relaxed text-slate-600">This comparison follows the buyer/vote pivot approach: aggregate IFMIS payment records and EFRIS sales records separately for each buyer and financial year, then identify the positive IFMIS excess for each buyer. Buyers present in only one source remain visible.</p>
          </div>
          <div className="space-y-5 p-4">
            {([
              { key: 'ifmisPayments', title: 'IFMIS Payments', totalKey: 'ifmisPayments', description: 'Payments grouped by IFMIS Buyer / Vote Name.' },
              { key: 'efrisSales', title: 'EFRIS Sales', totalKey: 'efrisSales', description: 'EFRIS sales grouped by the corresponding buyer name.' },
              { key: 'paymentsNotMatchedToEfris', title: 'Payments not matched to EFRIS (positive difference only)', totalKey: 'paymentsNotMatchedToEfris', description: 'IFMIS payments less EFRIS sales for each buyer and financial year, floored at zero. EFRIS-only or higher EFRIS values do not create a negative undeclared-sales figure.' },
              { key: 'efrisExcessOverIfmis', title: 'EFRIS sales exceeding IFMIS payments', totalKey: 'efrisExcessOverIfmis', description: 'Shown separately so that an EFRIS excess is not offset against another buyer’s IFMIS payment excess.' },
            ] as const).map((metric) => (
              <div key={metric.key}>
                <div className="mb-2">
                  <h4 className="text-xs font-semibold text-slate-800">{metric.title}</h4>
                  <p className="mt-1 text-xs text-slate-500">{metric.description}</p>
                </div>
                <div className="overflow-x-auto rounded-md border border-slate-200">
                  <table className="min-w-full border-collapse text-xs">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="sticky left-0 min-w-64 border-b border-r border-slate-200 bg-slate-50 px-3 py-2 text-left font-semibold text-slate-700">Buyer / Vote Name</th>
                        {buyerPivotYears.map((fy) => <th key={fy} className="min-w-36 border-b border-slate-200 px-3 py-2 text-right font-semibold text-slate-700">{fy}</th>)}
                        <th className="min-w-40 border-b border-slate-200 px-3 py-2 text-right font-semibold text-slate-800">Grand Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {buyerPivotNames.map((buyerName) => (
                        <tr key={buyerName} className="border-b border-slate-100">
                          <th className="sticky left-0 border-r border-slate-100 bg-white px-3 py-2 text-left font-medium text-slate-700">{buyerName}</th>
                          {buyerPivotYears.map((fy) => {
                            const row = ifmisBuyerComparison.rows.find((item) => item.buyerName === buyerName && item.financialYear === fy);
                            return <td key={fy} className="px-3 py-2 text-right">{buyerPivotDisplay(row ? row[metric.key] : null)}</td>;
                          })}
                          <td className="px-3 py-2 text-right font-semibold">{buyerPivotDisplay(buyerPivotYears.every((fy) => {
                            const row = ifmisBuyerComparison.rows.find((item) => item.buyerName === buyerName && item.financialYear === fy);
                            return row && row[metric.key] !== null;
                          }) ? buyerPivotYears.reduce((sum, fy) => sum + (ifmisBuyerComparison.rows.find((item) => item.buyerName === buyerName && item.financialYear === fy)?.[metric.key] ?? 0), 0) : null)}</td>
                        </tr>
                      ))}
                      <tr className="bg-slate-50">
                        <th className="sticky left-0 border-r border-slate-200 bg-slate-50 px-3 py-2 text-left font-semibold text-slate-800">Grand Total</th>
                        {buyerPivotYears.map((fy) => {
                          const total = ifmisBuyerComparison.totalsByYear.find((item) => item.financialYear === fy);
                          return <td key={fy} className="px-3 py-2 text-right font-semibold">{buyerPivotDisplay(total?.[metric.totalKey] ?? null)}</td>;
                        })}
                        <td className="px-3 py-2 text-right font-bold">{buyerPivotDisplay(buyerPivotGrandTotal(metric.totalKey))}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
          <div className="border-t border-slate-100 px-4 py-3 text-xs leading-relaxed text-slate-600">
            <strong>Interpretation and limitations:</strong> IFMIS uses the invoice amount paid where available (otherwise the parsed payment amount); EFRIS uses the parsed net sales amount. Confirm that both amounts are on a comparable VAT-inclusive or VAT-exclusive basis, and examine payment timing, prior-period invoices, partial settlements, retentions, credit notes, exemptions and non-taxable supplies. Buyer matching uses normalized Buyer / Vote Name; spelling or naming differences may require manual confirmation. A positive difference is an examination lead only and does not by itself establish that the amount was omitted from VAT or Income Tax returns.
            {ifmisBuyerComparison.truncated && <span className="ml-1 font-semibold text-amber-800">One or more source transaction populations were truncated; totals are incomplete.</span>}
          </div>
        </section>
      )}

      {mode === 'analysis' && ifmisRecords.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-blue-700">Third-party verification · IFMIS</div>
            <h3 className="mt-1 text-sm font-semibold text-slate-900">IFMIS FDN verification against EFRIS</h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">The IFMIS FDN amount is shown once, VAT-inclusive. Payments with no FDN, an FDN not traceable in EFRIS, or no matching paying-entity TIN on the invoice are flagged as potentially un-fiscalised sales. Where an FDN is matched, the application compares exclusive amounts.</p>
          </div>
          <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div><div className="text-xs text-slate-500">IFMIS payments reviewed</div><div className="mt-1 text-lg font-semibold tabular-nums">{ifmisReconciliation.payments}</div></div>
            <div><div className="text-xs text-slate-500">Payer appears on EFRIS invoice</div><div className="mt-1 text-lg font-semibold tabular-nums">{ifmisReconciliation.payerAppears}</div></div>
            <div><div className="text-xs text-slate-500">Exclusive amounts agree</div><div className="mt-1 text-lg font-semibold tabular-nums">{ifmisReconciliation.amountsAgree}</div></div>
            <div><div className="text-xs text-slate-500">Different amounts – review</div><div className="mt-1 text-lg font-semibold tabular-nums">{ifmisReconciliation.amountDifferences}</div></div>
            <div><div className="text-xs text-slate-500">Potentially not fiscalised</div><div className="mt-1 text-lg font-semibold tabular-nums">{ifmisReconciliation.potentialUndeclaredCount}</div><div className="text-xs text-slate-500">Gross/payment basis: {formatUgx(ifmisReconciliation.potentialUndeclaredAmountInclusive)}</div></div>
          </div>
          {ifmisReconciliation.rows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="min-w-full border-collapse text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold">Payment date</th>
                    <th className="px-3 py-2 text-left font-semibold">FDN</th>
                    <th className="px-3 py-2 text-left font-semibold">Paying entity</th>
                    <th className="px-3 py-2 text-right font-semibold">FDN amount incl. VAT (UGX)</th>
                    <th className="px-3 py-2 text-right font-semibold">Potential payment value (UGX)</th>
                    <th className="px-3 py-2 text-left font-semibold">EFRIS invoice</th>
                    <th className="px-3 py-2 text-right font-semibold">EFRIS amount excl. VAT (UGX)</th>
                    <th className="px-3 py-2 text-left font-semibold">Verification result</th>
                  </tr>
                </thead>
                <tbody>
                  {ifmisReconciliation.rows.map((row) => (
                    <tr key={row.id} className="border-t border-slate-100 align-top">
                      <td className="px-3 py-2">{row.payment.transactionDate || 'Date unavailable'}</td>
                      <td className="px-3 py-2 font-mono text-slate-700">{row.payment.ifmisFdn || 'Not recorded'}</td>
                      <td className="px-3 py-2"><div>{row.payment.ifmisBuyerName || row.payment.counterpartyName || 'Not recorded'}</div><div className="mt-1 text-slate-500">{row.payment.ifmisBuyerTin || row.payment.counterpartyTin || ''}</div></td>
                      <td className="px-3 py-2 text-right tabular-nums">{row.fdnAmountInclusive == null ? '—' : formatUgx(row.fdnAmountInclusive)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{row.potentialUndeclaredSales ? (row.potentialSalesAmountInclusive == null ? 'Unavailable' : formatUgx(row.potentialSalesAmountInclusive)) : '—'}</td>
                      <td className="px-3 py-2 font-mono text-slate-700">{row.invoice?.reference || '—'}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{row.efrisAmountExclusive == null ? '—' : formatUgx(row.efrisAmountExclusive)}</td>
                      <td className="px-3 py-2"><div className={row.status === 'Invoice issued – exclusive amounts agree' ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-800'}>{row.status}</div>{row.exclusiveDifference !== null && <div className="mt-1 text-slate-500">Exclusive-basis difference: {formatSignedUgx(row.exclusiveDifference)}</div>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <div className="p-4 text-xs text-slate-500">No transaction-level IFMIS rows are available in the uploaded report.</div>}
          {ifmisReconciliation.truncated && <div className="border-t border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">The IFMIS or EFRIS transaction list was truncated. The verification population is incomplete.</div>}
          <div className="border-t border-slate-100 px-4 py-3 text-xs leading-relaxed text-slate-500">No-FDN payments, FDNs not found in EFRIS and payments whose IFMIS paying-entity TIN is not shown on the linked EFRIS invoice are flagged as potential undeclared sales. The displayed amount is the IFMIS payment/invoice-paid value on a gross/payment basis; it is not automatically a VAT-exclusive sales base or an assessment. Verify the underlying supply, payment basis, period, retentions, partial settlements and any exemption or non-taxable treatment.</div>
        </section>
      )}

      {mode === 'analysis' && whtSalesRecords.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-blue-700">Third-party verification · WHT</div>
            <h3 className="mt-1 text-sm font-semibold text-slate-900">Withholding-agent payments matched to EFRIS sales</h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">The supplier TIN identifies the taxpayer; the taxpayer TIN on the WHT schedule identifies the withholding agent / payer. Amount Paid is the transaction/payment base. Tax Deducted and Tax Remitted are separate withholding-tax amounts and are not treated as sales.</p>
          </div>
          <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2 lg:grid-cols-5">
            <div><div className="text-xs text-slate-500">WHT payments reviewed</div><div className="mt-1 text-lg font-semibold tabular-nums">{whtReconciliation.whtCount}</div></div>
            <div><div className="text-xs text-slate-500">EFRIS invoices linked</div><div className="mt-1 text-lg font-semibold tabular-nums">{whtReconciliation.matchedCount}</div></div>
            <div><div className="text-xs text-slate-500">No same-party invoice</div><div className="mt-1 text-lg font-semibold tabular-nums">{whtReconciliation.unmatchedCount}</div></div>
            <div><div className="text-xs text-slate-500">IFMIS / WHT likely overlaps</div><div className="mt-1 text-lg font-semibold tabular-nums">{ifmisWhtOverlap.pairs.length}</div></div>
            <div><div className="text-xs text-slate-500">Overlap needs review</div><div className="mt-1 text-lg font-semibold tabular-nums">{ifmisWhtOverlap.ambiguousWhtIds.length}</div></div>
          </div>
          <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-3 text-xs leading-relaxed text-slate-600">
            <strong>Cross-source duplication control:</strong> {ifmisWhtOverlap.pairs.length} WHT payment(s) also appear to correspond to an IFMIS payment based on supplier TIN, payer/buyer TIN, amount and payment date. These are linked as overlapping evidence, not added as separate turnover. {ifmisWhtOverlap.ambiguousWhtIds.length > 0 ? `${ifmisWhtOverlap.ambiguousWhtIds.length} WHT record(s) have more than one possible IFMIS counterpart and require manual review.` : ''}
          </div>
          {whtReconciliation.rows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="min-w-full border-collapse text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold">Payment date / WHT return</th>
                    <th className="px-3 py-2 text-left font-semibold">Withholding agent / payer</th>
                    <th className="px-3 py-2 text-right font-semibold">Amount paid (UGX)</th>
                    <th className="px-3 py-2 text-right font-semibold">Tax deducted (UGX)</th>
                    <th className="px-3 py-2 text-left font-semibold">EFRIS invoice</th>
                    <th className="px-3 py-2 text-right font-semibold">EFRIS amount (UGX)</th>
                    <th className="px-3 py-2 text-left font-semibold">Reconciliation result</th>
                    <th className="px-3 py-2 text-left font-semibold">IFMIS overlap</th>
                  </tr>
                </thead>
                <tbody>
                  {whtReconciliation.rows.map((row) => {
                    const invoiceAmount = row.invoice ? (row.invoice.grossAmount ?? row.invoice.netAmount ?? row.invoice.amount) : null;
                    const overlap = ifmisWhtOverlap.pairs.find((pair) => pair.wht.id === row.payment.id);
                    const overlapAmbiguous = ifmisWhtOverlap.ambiguousWhtIds.includes(row.payment.id);
                    return (
                      <tr key={row.id} className="border-t border-slate-100 align-top">
                        <td className="px-3 py-2"><div className="font-medium text-slate-800">{row.payment.transactionDate || 'Date unavailable'}</div><div className="mt-1 text-slate-500">{row.payment.returnNumber || row.payment.reference || 'No return reference'}</div></td>
                        <td className="px-3 py-2"><div>{row.payment.counterpartyName || 'Not recorded'}</div><div className="mt-1 text-slate-500">{row.payment.counterpartyTin || ''}</div></td>
                        <td className="px-3 py-2 text-right tabular-nums">{row.payment.amount == null ? '—' : formatUgx(row.payment.amount)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{row.payment.taxDeducted == null ? '—' : formatUgx(row.payment.taxDeducted)}</td>
                        <td className="px-3 py-2 font-mono text-slate-700">{row.invoice?.reference || '—'}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{invoiceAmount == null ? '—' : formatUgx(invoiceAmount)}</td>
                        <td className="px-3 py-2"><div className={row.invoice ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-800'}>{row.status}</div><div className="mt-1 max-w-xs text-slate-500">{row.invoice ? 'Candidate link only; verify invoice/payment basis and period.' : 'Review EFRIS coverage, timing, partial payments, retentions and non-taxable/exempt treatment.'}</div></td>
                        <td className="px-3 py-2">{overlap ? <div className="font-semibold text-blue-800">Also in IFMIS<div className="mt-1 font-normal text-slate-500">{overlap.dayDifference} day(s) apart; difference {formatSignedUgx(overlap.amountDifference)}</div></div> : overlapAmbiguous ? <span className="font-semibold text-amber-800">Multiple IFMIS candidates</span> : <span className="text-slate-500">No likely IFMIS duplicate</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <div className="p-4 text-xs text-slate-500">No WHT third-party transaction rows are available in the uploaded schedule.</div>}
          {whtReconciliation.truncated && <div className="border-t border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">One or more evidence transaction lists were truncated. This reconciliation is incomplete and must not be relied on as a complete population.</div>}
          <div className="border-t border-slate-100 px-4 py-3 text-xs leading-relaxed text-slate-500">An unmatched WHT payment is an examination lead only. Confirm the withholding schedule, underlying contract/payment certificate, EFRIS invoice, credit notes, VAT return period and whether the amount represents a partial or net payment before concluding that a supply was omitted.</div>
        </section>
      )}



    </div>
  );
};
