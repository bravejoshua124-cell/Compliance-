import React, { useMemo, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, FileSpreadsheet, Info, Trash2, Upload } from 'lucide-react';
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
import { formatPercent, formatSignedUgx, formatUgx } from '../engine/comparativeEngine';
import { buildExternalVarianceAnalysis } from '../engine/riskAndValidationEngine';
import type { StandardCheckStatus } from '../engine/financialStatementsEngine';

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

  const efrisRecords = useMemo(
    () => externalRecords.filter((record) => record.sourceType === 'efris_sales'),
    [externalRecords]
  );
  const analysis = useMemo(
    () => buildExternalVarianceAnalysis(sortedReturns, efrisRecords),
    [sortedReturns, efrisRecords]
  );
  const activeSheet = inspected?.sheets[selectedSheetIdx] ?? null;
  const comparisonYears = useMemo(() => Array.from(new Set([
    ...sortedReturns.map((ret) => ret.metadata.financialYear),
    ...externalRecords.filter((record) => record.sourceType === 'vat_return' || record.sourceType === 'efris_sales').map((record) => record.financialYear),
  ])).sort((a, b) => Number(a.slice(0, 4)) - Number(b.slice(0, 4))), [sortedReturns, externalRecords]);
  const getItSales = (financialYear: string): number | null => {
    const ret = sortedReturns.find((item) => item.metadata.financialYear === financialYear);
    const value = ret?.fields?.prftLossCrdtTotSales?.value;
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  };
  const getEvidenceAmount = (sourceType: 'vat_return' | 'efris_sales', financialYear: string) => {
    const records = externalRecords.filter((record) => record.sourceType === sourceType && record.financialYear === financialYear);
    return { amount: records.length === 1 ? records[0].salesAmount : null, duplicate: records.length > 1, missing: records.length === 0 };
  };
  const comparisonCell = (amount: number | null, duplicate = false) => {
    if (duplicate) return <span className="font-semibold text-amber-800">Multiple uploads</span>;
    return amount === null ? <span className="text-slate-400">Not uploaded / unavailable</span> : <span className="tabular-nums">{formatUgx(amount)}</span>;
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
      setStatusMsg({ type: 'err', text: 'The active taxpayer TIN is unavailable. Confirm the taxpayer profile before importing EFRIS data.' });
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
    if (selectedSourceType === 'vat_return' && activeSheet?.reportTaxpayerTin?.replace(/\\D/g, '') !== workspace.tin.replace(/\\D/g, '')) {
      setStatusMsg({ type: 'err', text: 'The TIN in the VAT report header does not match the active taxpayer. The workbook has not been imported.' });
      return;
    }
    if (!mapping.salesCol) {
      setStatusMsg({ type: 'err', text: 'Map the EFRIS sales amount column before importing.' });
      return;
    }
    if (previewRecords.length === 0) {
      setStatusMsg({
        type: 'err',
        text: 'No EFRIS sales rows matched this taxpayer TIN and financial year. Check the Seller TIN mapping and the uploaded worksheet.',
      });
      return;
    }
    onAddExternalRecords(previewRecords);
    setStatusMsg({
      type: 'ok',
      text: 'Imported ' + previewRecords.reduce((sum, record) => sum + record.recordCount, 0) +
        ' ' + (selectedSourceType === 'vat_return' ? 'VAT monthly records' : 'EFRIS sales rows') + ' across ' + previewRecords.length + ' financial year(s).',
    });
    setInspected(null);
    setMapping(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const renderStatus = (status: StandardCheckStatus) => {
    const Icon = status === 'PASS' ? CheckCircle2 :
      status === 'FAILED' ? AlertCircle :
      status === 'REVIEW' || status === 'INSUFFICIENT DATA' ? AlertTriangle : Info;
    const label = status === 'PASS' ? 'Consistent' :
      status === 'FAILED' ? 'Difference flagged' :
      status === 'REVIEW' ? 'Needs checking' :
      status === 'INSUFFICIENT DATA' ? 'Missing information' : 'Not applicable';
    const tone = status === 'PASS' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' :
      status === 'FAILED' ? 'border-rose-200 bg-rose-50 text-rose-800' :
      status === 'REVIEW' || status === 'INSUFFICIENT DATA' ? 'border-amber-200 bg-amber-50 text-amber-900' :
      'border-slate-200 bg-slate-50 text-slate-600';
    return <span className={'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold ' + tone}>
      <Icon className="h-3.5 w-3.5" />{label}
    </span>;
  };

  if (!workspace) {
    return <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
      Upload an Income Tax return first. The application uses the taxpayer TIN and financial-year details from the return to validate the EFRIS sales extract.
    </div>;
  }

  return (
    <div className="space-y-5">
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-blue-700">{mode === 'upload' ? 'Evidence management' : 'Sales verification · Analysis 01'}</div>
            <h2 className="mt-1 text-lg font-semibold text-slate-900">{mode === 'upload' ? 'Upload external evidence' : 'Income Tax sales vs EFRIS sales'}</h2>
            <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-600">
              {mode === 'upload' ? 'Upload and manage VAT and EFRIS supporting evidence here. The analysis page contains the reconciliation results only.' : 'Compare turnover declared in the Income Tax return with sales invoices fiscalised by this taxpayer in EFRIS. The analysis page presents the reconciliation results only.'}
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
            <div className="text-xs text-slate-500">EFRIS sales datasets</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{efrisRecords.length}</div>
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
          <p className="mt-1 text-xs text-slate-600">Upload an EFRIS sales extract or the taxpayer's VAT periodwise summary workbook. VAT reports are validated using the TIN in the report header.</p>
          <label className="mt-3 block max-w-sm text-xs font-medium text-slate-700">
            Evidence source
            <select value={selectedSourceType} onChange={(event) => { setSelectedSourceType(event.target.value as ExternalSourceType); setInspected(null); setMapping(null); setStatusMsg(null); }} className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="efris_sales">EFRIS issued-sales extract</option>
              <option value="vat_return">VAT periodwise sales summary</option>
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
              <div className="mt-3 text-sm font-semibold text-slate-900">{selectedSourceType === 'vat_return' ? 'VAT periodwise summary workbook' : 'EFRIS sales extract'}</div>
              <p className="mt-1 max-w-xl text-xs text-slate-600">Excel or CSV · Seller TIN · Financial Year or invoice date · sales amount</p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 inline-flex items-center gap-2 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700"
              >
                <Upload className="h-4 w-4" />{selectedSourceType === 'vat_return' ? 'Choose VAT workbook' : 'Choose EFRIS sales file'}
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
                        <div className="mt-1 text-sm font-semibold tabular-nums text-slate-900">UGX {formatUgx(record.salesAmount)}</div>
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
                  disabled={(selectedSourceType === 'efris_sales' && (!mapping?.salesCol || !mapping?.taxpayerTinCol)) || (selectedSourceType === 'vat_return' && (!activeSheet?.reportTaxpayerTin || activeSheet.reportTaxpayerTin.replace(/\\D/g, '') !== workspace.tin.replace(/\\D/g, ''))) || previewRecords.length === 0}
                  className="mt-3 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {selectedSourceType === 'vat_return' ? 'Import VAT sales summary' : 'Import matched EFRIS sales'}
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
            <strong>Comparison basis:</strong> the EFRIS sales amount is taken from the selected column. Where the report provides “Net Amount Ugx + LED Payable”, that is suggested ahead of “Net Amount Ugx”. Confirm that the selected basis is appropriate for comparison with Income Tax turnover. Credit notes, cancellations, exemptions, non-EFRIS revenue and timing differences require officer review.
          </div>
        </div>
      </section>
      )}

      {mode === 'upload' && efrisRecords.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3">
            <h3 className="text-sm font-semibold text-slate-900">2. Imported EFRIS sales evidence</h3>
            <p className="mt-1 text-xs text-slate-600">Only the EFRIS sales datasets are included in this analysis.</p>
          </div>
          <div className="divide-y divide-slate-100">
            {efrisRecords.map((record) => (
              <div key={record.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div>
                  <div className="text-sm font-medium text-slate-900">{record.fileName}</div>
                  <div className="mt-1 text-xs text-slate-500">FY {record.financialYear} · {record.recordCount} invoice rows · {record.periodCoverage}</div>
                  <div className="mt-1 text-xs font-semibold tabular-nums text-slate-800">UGX {formatUgx(record.salesAmount)}</div>
                </div>
                <button type="button" onClick={() => onDeleteExternalRecord(record.id)} className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 hover:text-rose-900">
                  <Trash2 className="h-3.5 w-3.5" />Remove
                </button>
              </div>
            ))}
          </div>
              {mode === 'analysis' && (
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3">
            <h3 className="text-sm font-semibold text-slate-900">IT, VAT and EFRIS sales reconciliation</h3>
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
                    {comparisonYears.map((fy) => { const e = getEvidenceAmount('vat_return', fy); return <td key={fy} className="px-3 py-3 text-right">{comparisonCell(e.amount, e.duplicate)}</td>; })}
                  </tr>
                  <tr className="border-b border-slate-100">
                    <th className="sticky left-0 border-r border-slate-100 bg-white px-3 py-3 text-left font-medium text-slate-700">EFRIS issued sales</th>
                    {comparisonYears.map((fy) => { const e = getEvidenceAmount('efris_sales', fy); return <td key={fy} className="px-3 py-3 text-right">{comparisonCell(e.amount, e.duplicate)}</td>; })}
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
      )}}

      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">3. IT vs EFRIS sales result</h3>
          <p className="mt-1 text-xs text-slate-600">The comparison is performed separately for each Income Tax financial year. Difference = IT declared sales minus EFRIS sales.</p>
        </div>
        {analysis.map((year) => {
          const row = year.salesRows.find((item) => item.id === 'ext_efris');
          if (!row) return null;
          return (
            <article key={year.returnId} className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-slate-500">Financial year {year.financialYear}</div>
                  <h4 className="mt-1 text-base font-semibold text-slate-900">Declared turnover compared with EFRIS invoices</h4>
                </div>
                {renderStatus(row.status)}
              </div>
              <div className="mt-4 grid gap-3 md:grid-cols-3">
                <div className="rounded-md bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">Income Tax declared sales</div>
                  <div className="mt-1 text-base font-semibold tabular-nums text-slate-900">{row.returnAmount === null ? 'Not available' : 'UGX ' + formatUgx(row.returnAmount)}</div>
                </div>
                <div className="rounded-md bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">EFRIS sales invoices</div>
                  <div className="mt-1 text-base font-semibold tabular-nums text-slate-900">{row.externalAmount === null ? 'Not uploaded / not mapped' : 'UGX ' + formatUgx(row.externalAmount)}</div>
                </div>
                <div className="rounded-md bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">Difference (IT less EFRIS)</div>
                  <div className={'mt-1 text-base font-semibold tabular-nums ' +
                    (row.varianceAmount === null ? 'text-slate-500' : row.varianceAmount < 0 ? 'text-rose-700' : 'text-slate-900')}>
                    {row.varianceAmount === null ? 'Not calculated' : formatSignedUgx(row.varianceAmount) + ' UGX'}
                  </div>
                  {row.variancePct !== null && <div className="mt-1 text-xs text-slate-500">{formatPercent(row.variancePct)} of IT declared sales</div>}
                </div>
              </div>
              <p className="mt-3 border-t border-slate-100 pt-3 text-sm leading-relaxed text-slate-700">{row.finding}</p>
              <p className="mt-2 text-xs leading-relaxed text-slate-500">This is an examination indicator, not an assessment. Verify the EFRIS sales basis, accounting treatment, credit notes, reporting cut-off and any non-EFRIS or exempt income before reaching a conclusion.</p>
            </article>
          );
        })}
        {analysis.length === 0 && (
          <div className="rounded-lg border border-slate-200 bg-white p-5 text-sm text-slate-600">No Income Tax financial years are available for comparison.</div>
        )}
      </section>
      )}
    </div>
  );
};
