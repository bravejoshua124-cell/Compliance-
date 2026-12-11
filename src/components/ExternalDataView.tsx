import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ExternalSourceType,
  ExternalSummaryRecord,
  ParsedReturn,
  TaxpayerWorkspace,
} from '../types/ura';
import {
  buildExternalRecordsFromSheet,
  downloadExternalTemplate,
  EXTERNAL_SOURCE_CATALOG,
  inspectExternalFile,
  type ColumnMappingConfig,
  type InspectedExternalFile,
} from '../engine/externalDataParser';
import { formatPercent, formatSignedUgx, formatUgx } from '../engine/comparativeEngine';
import {
  buildExternalVarianceAnalysis,
  buildExternalTransactionReconciliation,
  assessWhtTaxCalculation,
  getPeriodDurationDays,
} from '../engine/riskAndValidationEngine';
import type { StandardCheckStatus } from '../engine/financialStatementsEngine';

interface ExternalDataViewProps {
  workspace: TaxpayerWorkspace | null;
  sortedReturns: ParsedReturn[];
  externalRecords: ExternalSummaryRecord[];
  onAddExternalRecords: (records: ExternalSummaryRecord[]) => void;
  onDeleteExternalRecord: (recordId: string) => void;
}



export const ExternalDataView: React.FC<ExternalDataViewProps> = ({
  workspace,
  sortedReturns,
  externalRecords,
  onAddExternalRecords,
  onDeleteExternalRecord,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedSourceType, setSelectedSourceType] = useState<ExternalSourceType>('vat_return');
  const [entryTab, setEntryTab] = useState<'upload' | 'manual'>('upload');
  const [isDragging, setIsDragging] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Pending file inspection & column mapping state
  const [inspected, setInspected] = useState<InspectedExternalFile | null>(null);
  const [selectedSheetIdx, setSelectedSheetIdx] = useState(0);
  const [mapping, setMapping] = useState<ColumnMappingConfig | null>(null);
  const [overrideFy, setOverrideFy] = useState<string>('AUTO');
  const [uploadNotes, setUploadNotes] = useState('');

  // Manual summary entry state
  const availableFys = useMemo(
    () =>
      sortedReturns.length > 0
        ? sortedReturns.map((r) => r.metadata.financialYear)
        : ['2023/24', '2024/25'],
    [sortedReturns]
  );
  const [manualFy, setManualFy] = useState<string>(() => availableFys[availableFys.length - 1] || '2024/25');
  const [manualSales, setManualSales] = useState('');
  const [manualPurchases, setManualPurchases] = useState('');
  const [manualTax, setManualTax] = useState('');
  const [manualCoverage, setManualCoverage] = useState('Annual / 12-Month Summary');
  const [manualNotes, setManualNotes] = useState('');

  const varianceByYear = useMemo(
    () => buildExternalVarianceAnalysis(sortedReturns, externalRecords),
    [sortedReturns, externalRecords]
  );
  const transactionReconciliation = useMemo(
    () => buildExternalTransactionReconciliation(externalRecords),
    [externalRecords]
  );

  const kpiSummary = useMemo(() => {
    const shortfalls = varianceByYear
      .map((y) => y.maxSalesShortfall)
      .filter((x): x is number => x !== null);
    const unsupported = varianceByYear
      .map((y) => y.maxUnsupportedPurchases)
      .filter((x): x is number => x !== null);
    const coveredFys = new Set(externalRecords.map((r) => r.financialYear)).size;
    return {
      datasetCount: externalRecords.length,
      coveredFys,
      maxShortfall: shortfalls.length > 0 ? Math.max(...shortfalls) : null,
      maxUnsupported: unsupported.length > 0 ? Math.max(...unsupported) : null,
    };
  }, [varianceByYear, externalRecords]);

  const activeSheet = inspected?.sheets[selectedSheetIdx] ?? null;

  const previewAggregated = useMemo(() => {
    if (!inspected || !activeSheet || !mapping) return [];
    return buildExternalRecordsFromSheet({
      fileName: inspected.fileName,
      sourceType: selectedSourceType,
      sheet: activeSheet,
      mapping,
      workspaceReturns: sortedReturns,
      overrideFinancialYear: overrideFy,
      notes: uploadNotes.trim() || undefined,
    });
  }, [inspected, activeSheet, mapping, selectedSourceType, sortedReturns, overrideFy, uploadNotes]);

  const handleFileChosen = async (file: File | undefined) => {
    if (!file) return;
    setStatusMsg(null);
    try {
      const res = await inspectExternalFile(file, sortedReturns);
      if (res.sheets.length === 0) {
        setStatusMsg({
          type: 'err',
          text: `${file.name}: No tabular rows with headers were detected. Download a CSV template or verify the spreadsheet layout.`,
        });
        return;
      }
      setInspected(res);
      setSelectedSourceType(res.suggestedSourceType);
      setSelectedSheetIdx(0);
      setMapping(res.sheets[0].suggestedMapping);
      setOverrideFy('AUTO');
      setUploadNotes('');
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: `${file.name}: Unable to inspect file (${err instanceof Error ? err.message : 'Unknown error'}).`,
      });
    }
  };

  const handleConfirmImport = () => {
    if (previewAggregated.length === 0) {
      setStatusMsg({
        type: 'err',
        text: 'No numeric sales, purchase, VAT, tax, or payroll amounts were matched with the current column mapping.',
      });
      return;
    }
    onAddExternalRecords(previewAggregated);
    setStatusMsg({
      type: 'ok',
      text: `Saved ${previewAggregated.length} external dataset summary record(s) from ${inspected?.fileName}.`,
    });
    setInspected(null);
    setMapping(null);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parseOpt = (raw: string): number | null => {
      const cleaned = raw.replace(/,/g, '').trim();
      if (!cleaned) return null;
      const n = Number(cleaned);
      return Number.isFinite(n) ? n : null;
    };
    const salesVal = parseOpt(manualSales);
    const purchVal = parseOpt(manualPurchases);
    const taxVal = parseOpt(manualTax);

    if (salesVal === null && purchVal === null && taxVal === null) {
      setStatusMsg({
        type: 'err',
        text: 'Enter at least one Sales, Purchases, or Tax amount before saving.',
      });
      return;
    }

    const meta = EXTERNAL_SOURCE_CATALOG[selectedSourceType];
    const finalSales =
      salesVal !== null
        ? salesVal
        : selectedSourceType === 'wht_sales' && taxVal !== null
        ? Number((taxVal / 0.06).toFixed(2))
        : null;

    const record: ExternalSummaryRecord = {
      id: `ext_man_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      sourceType: selectedSourceType,
      financialYear: manualFy || availableFys[availableFys.length - 1] || '2024/25',
      fileName: `Manual Entry — ${meta.shortLabel}`,
      uploadedAt: new Date().toISOString(),
      entryMode: 'manual_entry',
      salesAmount: finalSales,
      purchasesAmount: purchVal,
      taxAmount: taxVal,
      recordCount: 1,
      periodCoverage: manualCoverage.trim() || 'Manual Summary',
      notes: manualNotes.trim() || undefined,
    };

    onAddExternalRecords([record]);
    setStatusMsg({
      type: 'ok',
      text: `Saved ${meta.shortLabel} summary for FY ${record.financialYear}.`,
    });
    setManualSales('');
    setManualPurchases('');
    setManualTax('');
    setManualNotes('');
  };

  if (!workspace) {
    return (
      <div className="border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
        Upload taxpayer Income Tax returns first before attaching VAT, EFRIS, IFMIS, WHT, or PAYE verification schedules.
      </div>
    );
  }

  const renderStatus = (status: StandardCheckStatus) => {
    const Icon =
      status === 'PASS' ? CheckCircle2 :
      status === 'FAILED' ? AlertCircle :
      status === 'REVIEW' || status === 'INSUFFICIENT DATA' ? AlertTriangle : Info;
    const tone =
      status === 'PASS' ? 'text-emerald-700 bg-emerald-50 border-emerald-200' :
      status === 'FAILED' ? 'text-rose-700 bg-rose-50 border-rose-200' :
      status === 'REVIEW' || status === 'INSUFFICIENT DATA' ? 'text-amber-800 bg-amber-50 border-amber-200' :
      'text-slate-600 bg-slate-50 border-slate-200';
    const label =
      status === 'PASS' ? 'Consistent' :
      status === 'FAILED' ? 'Difference flagged' :
      status === 'REVIEW' ? 'Needs checking' :
      status === 'INSUFFICIENT DATA' ? 'Missing information' : 'Not applicable';
    return <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${tone}`}><Icon className="h-3.5 w-3.5 shrink-0" />{label}</span>;
  };

  const displayDomain = (domain: string) =>
    domain === 'Sales Verification' ? 'Sales checks' :
    domain === 'Purchases & Expenses Verification' ? 'Purchases and expense checks' :
    domain === 'Employment Tax Verification' ? 'Payroll checks' :
    domain === 'Tax Credits Verification' ? 'Tax credit checks' : domain;
  const displaySourceLabel = (label: string) =>
    label === 'VAT Return Sales' ? 'VAT sales reported' :
    label === 'EFRIS Issued Sales' ? 'EFRIS sales invoices' :
    label === 'IFMIS Govt Payments' ? 'Government payments (IFMIS)' :
    label === 'WHT 3rd-Party Sales' ? 'Customer payments reported under WHT' :
    label === 'VAT Return Purchases' ? 'VAT purchases reported' :
    label === 'EFRIS Purchases' ? 'EFRIS supplier invoices' :
    label === 'PAYE Gross Emoluments' ? 'Payroll gross pay' :
    label === 'PAYE Tax Remitted' ? 'PAYE payments made' : label;
  const displayFinding = (finding: string) =>
    finding.replaceAll('P&L', 'Income Tax return').replaceAll('3rd-Party', 'third-party');
  const activeMeta = EXTERNAL_SOURCE_CATALOG[selectedSourceType];

  return (
    <div className="space-y-5">
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4"><div className="text-xs text-slate-500">Evidence files added</div><div className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{kpiSummary.datasetCount}</div><p className="mt-1 text-[11px] text-slate-500">Uploaded schedules and manual summaries.</p></div>
        <div className="rounded-lg border border-slate-200 bg-white p-4"><div className="text-xs text-slate-500">Financial years covered</div><div className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{kpiSummary.coveredFys}</div><p className="mt-1 text-[11px] text-slate-500">Years represented by the evidence.</p></div>
        <div className="rounded-lg border border-slate-200 bg-white p-4"><div className="text-xs text-slate-500">Largest sales difference</div><div className={`mt-1 text-lg font-semibold tabular-nums ${kpiSummary.maxShortfall ? 'text-rose-700' : 'text-slate-900'}`}>{kpiSummary.maxShortfall ? 'UGX ' + formatUgx(kpiSummary.maxShortfall) : 'None identified'}</div><p className="mt-1 text-[11px] text-slate-500">Largest gap between declared sales and available third-party figures.</p></div>
        <div className="rounded-lg border border-slate-200 bg-white p-4"><div className="text-xs text-slate-500">Largest expense evidence gap</div><div className={`mt-1 text-lg font-semibold tabular-nums ${kpiSummary.maxUnsupported ? 'text-amber-700' : 'text-slate-900'}`}>{kpiSummary.maxUnsupported ? 'UGX ' + formatUgx(kpiSummary.maxUnsupported) : 'None identified'}</div><p className="mt-1 text-[11px] text-slate-500">Expenses needing more supporting evidence.</p></div>
      </section>

      {/* Ingestion Panel */}
      <div className="border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Add evidence for examination
            </h3>
            <p className="text-xs text-slate-500">
              Compare the taxpayer’s declarations with independent records to identify differences that may need checking.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded border border-slate-200 bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setEntryTab('upload')}
              className={`rounded px-3 py-1 font-medium whitespace-nowrap ${
                entryTab === 'upload'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Upload a file
            </button>
            <button
              type="button"
              onClick={() => setEntryTab('manual')}
              disabled={selectedSourceType === 'paye'}
              className={`rounded px-3 py-1 font-medium whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40 ${
                entryTab === 'manual'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Enter totals manually
            </button>
          </div>
        </div>

        <div className="space-y-4 p-4">
          {/* Source Type Selector */}
          <div>
            <div className="mb-2 text-xs font-medium text-slate-700">Choose the type of evidence you want to add</div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              <button type="button" onClick={() => setSelectedSourceType('vat_return')} className={`rounded-lg border p-4 text-left transition-colors ${selectedSourceType === 'vat_return' ? 'border-blue-700 bg-blue-50 ring-1 ring-blue-700' : 'border-slate-200 bg-white hover:border-slate-400'}`}>
                <div className="flex items-center justify-between"><span className="text-sm font-semibold text-slate-900">VAT returns</span>{selectedSourceType === 'vat_return' && <CheckCircle2 className="h-4 w-4 text-blue-700"/>}</div>
                <p className="mt-1 text-xs text-slate-600">Declared sales, purchases and VAT by category.</p><span className="mt-3 inline-block text-xs font-medium text-blue-800">Upload VAT return →</span>
              </button>
              <div className={`rounded-lg border p-4 ${selectedSourceType === 'efris_sales' || selectedSourceType === 'efris_purchases' ? 'border-blue-700 bg-blue-50 ring-1 ring-blue-700' : 'border-slate-200 bg-white'}`}>
                <div className="text-sm font-semibold text-slate-900">EFRIS invoices</div><p className="mt-1 text-xs text-slate-600">Invoices issued to customers or received from suppliers.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => setSelectedSourceType('efris_sales')} className={`rounded-md px-3 py-1.5 text-xs font-medium ${selectedSourceType === 'efris_sales' ? 'bg-blue-800 text-white' : 'border border-slate-300 bg-white text-slate-700'}`}>Sales invoices issued</button>
                  <button type="button" onClick={() => setSelectedSourceType('efris_purchases')} className={`rounded-md px-3 py-1.5 text-xs font-medium ${selectedSourceType === 'efris_purchases' ? 'bg-blue-800 text-white' : 'border border-slate-300 bg-white text-slate-700'}`}>Purchase invoices received</button>
                </div>
              </div>
              <button type="button" onClick={() => setSelectedSourceType('ifmis')} className={`rounded-lg border p-4 text-left transition-colors ${selectedSourceType === 'ifmis' ? 'border-blue-700 bg-blue-50 ring-1 ring-blue-700' : 'border-slate-200 bg-white hover:border-slate-400'}`}>
                <div className="flex items-center justify-between"><span className="text-sm font-semibold text-slate-900">IFMIS payments</span>{selectedSourceType === 'ifmis' && <CheckCircle2 className="h-4 w-4 text-blue-700"/>}</div>
                <p className="mt-1 text-xs text-slate-600">Government payments made to the taxpayer.</p><span className="mt-3 inline-block text-xs font-medium text-blue-800">Upload payment schedule →</span>
              </button>
              <div className={`rounded-lg border p-4 ${selectedSourceType === 'wht_sales' || selectedSourceType === 'wht_purchases' ? 'border-blue-700 bg-blue-50 ring-1 ring-blue-700' : 'border-slate-200 bg-white'}`}>
                <div className="text-sm font-semibold text-slate-900">Withholding tax (WHT)</div><p className="mt-1 text-xs text-slate-600">Tax withheld from payments to the taxpayer or from payments to suppliers.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => setSelectedSourceType('wht_sales')} className={`rounded-md px-3 py-1.5 text-xs font-medium ${selectedSourceType === 'wht_sales' ? 'bg-blue-800 text-white' : 'border border-slate-300 bg-white text-slate-700'}`}>WHT received</button>
                  <button type="button" onClick={() => setSelectedSourceType('wht_purchases')} className={`rounded-md px-3 py-1.5 text-xs font-medium ${selectedSourceType === 'wht_purchases' ? 'bg-blue-800 text-white' : 'border border-slate-300 bg-white text-slate-700'}`}>WHT deducted from suppliers</button>
                </div>
              </div>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2 rounded-md bg-slate-50 px-3 py-2"><p className="text-xs text-slate-600">Also available: PAYE payroll evidence.</p><button type="button" onClick={() => { setSelectedSourceType('paye'); setEntryTab('upload'); }} className="text-xs font-medium text-slate-700 underline">PAYE payroll</button></div>
            {selectedSourceType === 'paye' && (
              <div role="note" className="mt-3 border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-950">
                <strong>PAYE note:</strong> the imported figures are reported payroll totals. The application checks payroll totals and remittances but does not calculate each employee’s statutory PAYE liability.
              </div>
            )}
            {selectedSourceType === 'vat_return' && (
              <div role="note" className="mt-3 border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-950">
                <strong>Check the VAT columns:</strong> standard-rated, zero-rated and exempt sales are different categories. Keep sales values separate from VAT amounts and purchase values. If the report headings are unclear, do not guess.
              </div>
            )}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>{activeMeta.description}</span>
              <button
                type="button"
                onClick={() => downloadExternalTemplate(selectedSourceType)}
                className="inline-flex items-center gap-1.5 font-medium text-slate-800 underline hover:text-slate-950 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Download {activeMeta.shortLabel} CSV Template
              </button>
            </div>
          </div>

          {entryTab === 'upload' ? (
            <>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  void handleFileChosen(e.dataTransfer.files?.[0]);
                }}
                className={`flex flex-col items-center justify-center border-2 border-dashed px-6 py-7 text-center transition-colors ${
                  isDragging ? 'border-slate-900 bg-slate-100' : 'border-slate-300 bg-slate-50/50'
                }`}
              >
                <FileSpreadsheet className="h-7 w-7 text-slate-600" />
                <div className="mt-2 text-xs font-semibold text-slate-900">
                  Drop your {activeMeta.shortLabel} file here
                </div>
                <p className="mt-1 max-w-lg text-[11px] text-slate-500">
                  Excel, CSV and HTML files are supported. The application will try to identify the columns and reporting year.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.html,.htm"
                  className="hidden"
                  onChange={(e) => {
                    void handleFileChosen(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-3 inline-flex items-center gap-2 rounded bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Choose file
                </button>
              </div>

              {/* Column Mapping & Preview Panel */}
              {inspected && activeSheet && mapping && (
                <div className="border border-slate-300 bg-slate-50 p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                    <div className="text-xs">
                      <span className="font-semibold text-slate-900">Mapping Preview:</span>{' '}
                      <span className="font-mono text-slate-700">{inspected.fileName}</span>{' '}
                      <span className="text-slate-500">· {activeSheet.rows.length} rows detected</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setInspected(null);
                        setMapping(null);
                      }}
                      className="text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      Cancel
                    </button>
                  </div>

                  <details className="rounded-lg border border-slate-200 bg-white">
                    <summary className="cursor-pointer px-3 py-3 text-sm font-semibold text-slate-800">Check or change how the file columns were identified</summary>
                    <p className="px-3 pb-3 text-xs text-slate-600">The application has suggested a mapping. Open this section only if a total looks wrong or a column was not identified correctly.</p>
                    <div className="border-t border-slate-200 p-3">
                  <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                    {inspected.sheets.length > 1 && (
                      <div>
                        <label className="block font-medium text-slate-700">Worksheet</label>
                        <select
                          value={selectedSheetIdx}
                          onChange={(e) => {
                            const idx = Number(e.target.value);
                            setSelectedSheetIdx(idx);
                            setMapping(inspected.sheets[idx].suggestedMapping);
                          }}
                          className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                        >
                          {inspected.sheets.map((s, idx) => (
                            <option key={s.sheetName} value={idx}>
                              {s.sheetName} ({s.rows.length} rows)
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div>
                      <label className="block font-medium text-slate-700">Target Financial Year</label>
                      <select
                        value={overrideFy}
                        onChange={(e) => setOverrideFy(e.target.value)}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                      >
                        <option value="AUTO">Auto-detect from FY / Date column</option>
                        {availableFys.map((fy) => (
                          <option key={fy} value={fy}>
                            Assign all rows to FY {fy}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-medium text-slate-700">Financial Year / Period Column</label>
                      <select
                        value={mapping.fyCol}
                        onChange={(e) => setMapping({ ...mapping, fyCol: e.target.value })}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                      >
                        <option value="">-- None --</option>
                        {activeSheet.headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-medium text-slate-700">Date Column</label>
                      <select
                        value={mapping.dateCol}
                        onChange={(e) => setMapping({ ...mapping, dateCol: e.target.value })}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                      >
                        <option value="">-- None --</option>
                        {activeSheet.headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-medium text-slate-700">
                        Sales / Gross Receipts Column
                      </label>
                      <select
                        value={mapping.salesCol}
                        onChange={(e) => setMapping({ ...mapping, salesCol: e.target.value })}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                      >
                        <option value="">-- None --</option>
                        {activeSheet.headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-medium text-slate-700">
                        Purchases / Expenses Column
                      </label>
                      <select
                        value={mapping.purchasesCol}
                        onChange={(e) => setMapping({ ...mapping, purchasesCol: e.target.value })}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                      >
                        <option value="">-- None --</option>
                        {activeSheet.headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-medium text-slate-700">
                        Tax / VAT / WHT Column
                      </label>
                      <select
                        value={mapping.taxCol}
                        onChange={(e) => setMapping({ ...mapping, taxCol: e.target.value })}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                      >
                        <option value="">-- None --</option>
                        {activeSheet.headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>

                    {selectedSourceType === 'paye' && (
                      <div className="sm:col-span-2 lg:col-span-4 border-t border-slate-200 pt-3">
                        <div className="mb-2 font-semibold text-slate-800">PAYE payroll fields</div>
                        <p className="mb-3 text-[11px] text-slate-500">Map gross emoluments and taxable pay separately. Employer TIN and employee identifiers are retained to support taxpayer and employee-level traceability.</p>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          {([
                            ['payeGrossPayCol', 'Gross emoluments / gross pay'],
                            ['payeTaxablePayCol', 'Taxable pay'],
                          ] as const).map(([key, label]) => (
                            <div key={key}>
                              <label className="block font-medium text-slate-700">{label} column</label>
                              <select value={mapping[key] || ''} onChange={(e) => setMapping({ ...mapping, [key]: e.target.value })} className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5">
                                <option value="">-- Not mapped --</option>
                                {activeSheet.headers.map((header) => <option key={header} value={header}>{header}</option>)}
                              </select>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedSourceType === 'vat_return' && (
                      <div className="sm:col-span-2 lg:col-span-4 border-t border-slate-200 pt-3">
                        <div className="mb-2 font-semibold text-slate-800">Separate VAT return bases</div>
                        <p className="mb-3 text-[11px] text-slate-500">
                          Map only columns that are explicitly identified in the source report. Each category is retained separately; the application will not add unlike tax bases together.
                        </p>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          {([
                            ['vatStandardRatedSalesCol', 'Standard-rated sales'],
                            ['vatZeroRatedSalesCol', 'Zero-rated sales'],
                            ['vatExemptSalesCol', 'Exempt sales'],
                            ['vatCapitalGoodsSalesCol', 'Capital goods sold'],
                            ['vatOutputTaxCol', 'Output VAT / VAT charged'],
                            ['vatDeemedSalesCol', 'Deemed sales / supplies'],
                            ['vatLocalPurchasesCol', 'Local purchases'],
                            ['vatImportPurchasesCol', 'Imported purchases'],
                            ['vatInputTaxCol', 'Input VAT'],
                            ['vatImportedServicesCol', 'Imported services'],
                          ] as const).map(([key, label]) => (
                            <div key={key}>
                              <label className="block font-medium text-slate-700">{label} column</label>
                              <select
                                value={mapping[key] || ''}
                                onChange={(e) => setMapping({ ...mapping, [key]: e.target.value })}
                                className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                              >
                                <option value="">-- Not mapped --</option>
                                {activeSheet.headers.map((header) => (
                                  <option key={header} value={header}>{header}</option>
                                ))}
                              </select>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {([
                      ['taxpayerTinCol', 'Taxpayer TIN Column'],
                      ['taxpayerNameCol', 'Taxpayer / Supplier Name Column'],
                      ['counterpartyTinCol', 'Counterparty / Employee TIN Column'],
                      ['counterpartyCol', 'Counterparty / Employee Name Column'],
                      ['refCol', 'Reference / Employee Number Column'],
                      ['returnNumberCol', 'WHT Return Number Column'],
                      ['taxRateCol', 'Tax Rate Column'],
                      ['taxRemittedCol', 'Tax Remitted Column'],
                      ['descriptionCol', 'Transaction Description Column'],
                    ] as const).map(([key, label]) => (
                      <div key={key}>
                        <label className="block font-medium text-slate-700">{label}</label>
                        <select
                          value={mapping[key]}
                          onChange={(e) => setMapping({ ...mapping, [key]: e.target.value })}
                          className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                        >
                          <option value="">-- None --</option>
                          {activeSheet.headers.map((header) => <option key={header} value={header}>{header}</option>)}
                        </select>
                      </div>
                    ))}

                    <div>
                      <label className="block font-medium text-slate-700">Notes (Optional)</label>
                      <input
                        type="text"
                        value={uploadNotes}
                        onChange={(e) => setUploadNotes(e.target.value)}
                        placeholder="e.g., eTax VAT dump verified"
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                      />
                    </div>
                  </div>
                    </div>
                  </details>

                  {selectedSourceType === 'wht_sales' && !mapping.salesCol && mapping.taxCol && (
                    <label className="flex items-center gap-2 text-xs text-slate-800">
                      <input
                        type="checkbox"
                        checked={mapping.grossUpWhtSalesAt6Pct}
                        onChange={(e) =>
                          setMapping({ ...mapping, grossUpWhtSalesAt6Pct: e.target.checked })
                        }
                      />
                      <span>
                        Imply gross supplies from 6% WHT deducted (<code>WHT ÷ 0.06</code>) when no Gross Amount column is mapped
                      </span>
                    </label>
                  )}

                  {/* Compact preview for sales / payment schedules */}
                  {selectedSourceType !== 'vat_return' && selectedSourceType !== 'paye' && (
                    <section className="space-y-3">
                      <div><h4 className="text-sm font-semibold text-slate-900">Totals found in this file</h4><p className="mt-1 text-xs text-slate-600">Check the reporting year and amounts before adding this evidence to the examination.</p></div>
                      {previewAggregated.length === 0 ? <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">No amounts were identified. Open “Check or change how the file columns were identified” and confirm the amount columns.</p> : (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          {previewAggregated.map((rec) => {
                            const meta = EXTERNAL_SOURCE_CATALOG[rec.sourceType];
                            const amount = meta.tracksSales ? rec.salesAmount : rec.purchasesAmount;
                            const amountLabel = rec.sourceType === 'ifmis' ? 'Government payments received' : rec.sourceType === 'efris_sales' ? 'Sales invoices issued' : rec.sourceType === 'efris_purchases' ? 'Supplier invoices received' : rec.sourceType === 'wht_sales' ? 'Supplies reported by customers' : 'Supplier payments';
                            return <article key={rec.id} className="rounded-lg border border-slate-200 bg-white p-4">
                              <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-slate-700">Financial year {rec.financialYear}</span><span className="text-[11px] text-slate-500">{rec.recordCount} rows</span></div>
                              <div className="mt-3"><div className="text-[11px] text-slate-500">{amountLabel}</div><div className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{amount == null ? 'Not mapped' : 'UGX ' + formatUgx(amount)}</div></div>
                              {rec.taxAmount !== null && <div className="mt-2 border-t border-slate-100 pt-2"><div className="text-[11px] text-slate-500">{rec.sourceType.startsWith('wht') ? 'Tax withheld' : 'Tax / VAT amount'}</div><div className="text-sm font-semibold tabular-nums text-slate-800">UGX {formatUgx(rec.taxAmount)}</div></div>}
                              <p className="mt-2 text-[10px] text-slate-500">{meta.description}</p>
                            </article>;
                          })}
                        </div>
                      )}
                    </section>
                  )}


                  {selectedSourceType === 'vat_return' && (
                    <section className="space-y-3">
                      <div><h4 className="text-sm font-semibold text-slate-900">VAT figures found in this file</h4><p className="mt-1 text-xs text-slate-600">Sales categories and purchase figures are shown separately. They are not added together because they represent different VAT treatments.</p></div>
                      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                        {previewAggregated.map((rec) => {
                          const vat = rec.vatBreakdown;
                          const sales = [['Standard-rated sales', vat?.standardRatedSales], ['Zero-rated sales', vat?.zeroRatedSales], ['Exempt sales', vat?.exemptSales], ['Capital goods sold', vat?.capitalGoodsSales], ['Deemed sales / supplies', vat?.deemedSales], ['Output VAT charged', vat?.outputVat]] as const;
                          const purchases = [['Local purchases', vat?.localPurchases], ['Imported purchases', vat?.importPurchases], ['Input VAT', vat?.inputVat], ['Imported services', vat?.importedServices]] as const;
                          return <article key={rec.id} className="rounded-lg border border-slate-200 bg-white p-4">
                            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2"><h5 className="font-semibold text-slate-900">Financial year {rec.financialYear}</h5><span className="text-xs text-slate-500">{rec.recordCount} rows</span></div>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                              <div><h6 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Sales reported</h6><dl className="space-y-2">{sales.map(([label,value]) => <div key={label} className="flex items-start justify-between gap-3 text-xs"><dt className="text-slate-600">{label}</dt><dd className="text-right font-semibold tabular-nums text-slate-900">{value == null ? 'Not mapped' : 'UGX ' + formatUgx(value)}</dd></div>)}</dl></div>
                              <div><h6 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Purchases and tax</h6><dl className="space-y-2">{purchases.map(([label,value]) => <div key={label} className="flex items-start justify-between gap-3 text-xs"><dt className="text-slate-600">{label}</dt><dd className="text-right font-semibold tabular-nums text-slate-900">{value == null ? 'Not mapped' : 'UGX ' + formatUgx(value)}</dd></div>)}</dl></div>
                            </div>
                          </article>;
                        })}
                      </div>
                      <p className="text-[11px] text-slate-500">A figure marked “Not mapped” was not identified in the selected columns. Check the original VAT report before saving or relying on these figures.</p>
                    </section>
                  )}

                  {selectedSourceType === 'paye' && (
                    <div className="border border-slate-200 bg-white">
                      <div className="border-b border-slate-200 px-3 py-2 text-xs font-semibold text-slate-800">PAYE payroll totals — separate bases</div>
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-left text-xs">
                          <thead><tr className="border-b border-slate-200 bg-slate-100 text-slate-700">
                            <th className="px-3 py-1.5">FY</th>
                            <th className="px-3 py-1.5 text-right">Employees / rows</th>
                            <th className="px-3 py-1.5 text-right">Gross emoluments</th>
                            <th className="px-3 py-1.5 text-right">Taxable pay</th>
                            <th className="px-3 py-1.5 text-right">PAYE deducted</th>
                            <th className="px-3 py-1.5 text-right">PAYE remitted</th>
                          </tr></thead>
                          <tbody className="divide-y divide-slate-100">
                            {previewAggregated.map((rec) => (
                              <tr key={rec.id}>
                                <td className="px-3 py-1.5 font-mono">{rec.financialYear}</td>
                                <td className="px-3 py-1.5 text-right font-mono-num">{rec.payeSummary?.employeeCount ?? rec.recordCount}</td>
                                <td className="px-3 py-1.5 text-right font-mono-num">{rec.payeSummary?.grossEmoluments == null ? '—' : formatUgx(rec.payeSummary.grossEmoluments)}</td>
                                <td className="px-3 py-1.5 text-right font-mono-num">{rec.payeSummary?.taxablePay == null ? '—' : formatUgx(rec.payeSummary.taxablePay)}</td>
                                <td className="px-3 py-1.5 text-right font-mono-num">{rec.payeSummary?.taxDeducted == null ? '—' : formatUgx(rec.payeSummary.taxDeducted)}</td>
                                <td className="px-3 py-1.5 text-right font-mono-num">{rec.payeSummary?.taxRemitted == null ? '—' : formatUgx(rec.payeSummary.taxRemitted)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <p className="px-3 py-2 text-[11px] text-slate-500">Totals are imported as reported. No PAYE bands or employee tax liability are recalculated by this summary.</p>
                    </div>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleConfirmImport}
                      className="inline-flex items-center gap-1.5 rounded bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add this evidence
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <form onSubmit={handleManualSubmit} className="grid grid-cols-1 gap-3 border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="block font-medium text-slate-700">Financial Year</label>
                <select
                  value={manualFy}
                  onChange={(e) => setManualFy(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                >
                  {availableFys.map((fy) => (
                    <option key={fy} value={fy}>
                      {fy}
                    </option>
                  ))}
                </select>
              </div>

              {(activeMeta.tracksSales || selectedSourceType === 'vat_return') && (
                <div>
                  <label className="block font-medium text-slate-700">
                    {selectedSourceType === 'ifmis'
                      ? 'Government Payments Received (UGX)'
                      : selectedSourceType === 'wht_sales'
                      ? 'WHT Gross Supplies (UGX)'
                      : `${activeMeta.shortLabel} Sales (UGX)`}
                  </label>
                  <input
                    type="text"
                    value={manualSales}
                    onChange={(e) => setManualSales(e.target.value)}
                    placeholder="e.g. 371215000"
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono-num"
                  />
                </div>
              )}

              {(activeMeta.tracksPurchases || selectedSourceType === 'vat_return') && (
                <div>
                  <label className="block font-medium text-slate-700">
                    {activeMeta.shortLabel} Purchases / Expenses (UGX)
                  </label>
                  <input
                    type="text"
                    value={manualPurchases}
                    onChange={(e) => setManualPurchases(e.target.value)}
                    placeholder="e.g. 280000000"
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono-num"
                  />
                </div>
              )}

              <div>
                <label className="block font-medium text-slate-700">
                  Tax withheld / VAT amount (UGX, optional)
                </label>
                <input
                  type="text"
                  value={manualTax}
                  onChange={(e) => setManualTax(e.target.value)}
                  placeholder="Optional"
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono-num"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">Period / Coverage</label>
                <input
                  type="text"
                  value={manualCoverage}
                  onChange={(e) => setManualCoverage(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700">Notes (Optional)</label>
                <input
                  type="text"
                  value={manualNotes}
                  onChange={(e) => setManualNotes(e.target.value)}
                  placeholder="e.g. Verified from eTax ledger"
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>

              <div className="flex items-end sm:col-span-2 lg:col-span-3">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Save {activeMeta.shortLabel} Summary
                </button>
              </div>
            </form>
          )}

          {statusMsg && (
            <div
              className={`border px-3.5 py-2.5 text-xs ${
                statusMsg.type === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-rose-200 bg-rose-50 text-rose-900'
              }`}
            >
              {statusMsg.text}
            </div>
          )}
        </div>
      </div>

      {/* Plain-language examination results */}
      {sortedReturns.length > 0 && (
        <section className="space-y-4">
          <div><h3 className="text-base font-semibold text-slate-900">What needs attention?</h3><p className="mt-1 text-xs text-slate-600">These checks compare the taxpayer’s return with the evidence uploaded above. A difference is a reason to review the records, not an automatic tax assessment.</p></div>
          {varianceByYear.map((yr) => {
            const ret = sortedReturns.find((r) => r.id === yr.returnId);
            const days = ret ? getPeriodDurationDays(ret.metadata.periodFrom, ret.metadata.periodTo) : null;
            const isShort = days !== null && days < 330;
            const rows = [...yr.salesRows, ...yr.expenseRows];
            return <div key={yr.returnId} className="rounded-lg border border-slate-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3"><div><h4 className="text-sm font-semibold text-slate-900">Financial year {yr.financialYear}</h4><p className="mt-0.5 text-[11px] text-slate-500">{isShort ? 'Short reporting period (' + days + ' days)' : 'Return figures compared with uploaded evidence'}</p></div><div className="text-right text-[11px] text-slate-500">Sales in Income Tax return: <strong className="text-slate-800">UGX {formatUgx(yr.plSales)}</strong></div></div>
              <div className="grid grid-cols-1 gap-3 p-3 md:grid-cols-2">
                {rows.map((row) => <article key={row.id} className="rounded-md border border-slate-200 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2"><div><div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{displayDomain(row.domain)}</div><h5 className="mt-1 text-sm font-semibold text-slate-900">{displaySourceLabel(row.sourceLabel)}</h5></div>{renderStatus(row.status)}</div>
                  <div className="mt-3 grid grid-cols-2 gap-2"><div className="rounded bg-slate-50 p-2"><div className="text-[10px] text-slate-500">In the tax return</div><div className="mt-1 text-xs font-semibold tabular-nums text-slate-900">{row.returnAmount == null ? 'Not available' : 'UGX ' + formatUgx(row.returnAmount)}</div></div><div className="rounded bg-slate-50 p-2"><div className="text-[10px] text-slate-500">In the uploaded records</div><div className="mt-1 text-xs font-semibold tabular-nums text-slate-900">{row.externalAmount == null ? 'Not uploaded / not mapped' : 'UGX ' + formatUgx(row.externalAmount)}</div></div></div>
                  {row.varianceAmount !== null && <div className="mt-2 flex items-center justify-between gap-2 text-xs"><span className="text-slate-500">Difference</span><strong className={row.status === 'FAILED' ? 'text-rose-700' : row.status === 'REVIEW' ? 'text-amber-700' : 'text-slate-800'}>{formatSignedUgx(row.varianceAmount)} UGX {row.variancePct !== null ? '(' + formatPercent(row.variancePct) + ')' : ''}</strong></div>}
                  <p className="mt-3 border-t border-slate-100 pt-2 text-xs leading-relaxed text-slate-700">{displayFinding(row.finding)}</p>
                </article>)}
              </div>
            </div>;
          })}
        </section>
      )}

      {/* Transaction-level EFRIS / WHT reconciliation */}
      {(transactionReconciliation.efrisCount > 0 || transactionReconciliation.whtCount > 0) && (
        <section className="border border-slate-200 bg-white">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
            <h3 className="text-sm font-semibold text-slate-900">Check customer payments against EFRIS sales invoices</h3>
            <p className="mt-1 text-xs text-slate-600">The application looks for an EFRIS invoice from the same customer near the payment date and for a similar amount. A suggested match still needs officer confirmation.</p>
          </div>
          <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
            {[
              ['EFRIS sales invoices', transactionReconciliation.efrisCount],
              ['Customer payments with WHT', transactionReconciliation.whtCount],
              ['Possible invoice matches', transactionReconciliation.matchedCount],
              ['Payments needing checking', transactionReconciliation.unmatchedCount],
            ].map(([label, value]) => (
              <div key={label} className="bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">{label}</div>
                <div className="mt-1 text-lg font-semibold tabular-nums">{value}</div>
              </div>
            ))}
          </div>
          {transactionReconciliation.truncated && (
            <p className="mx-4 mb-3 border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">At least one imported dataset exceeded the 5,000 transaction-per-financial-year review limit. Some rows are retained only in the annual totals and are excluded from matching. Re-import by period or split the file to review all transactions.</p>
          )}
          {transactionReconciliation.rows.length > 0 ? (
            <details className="border-t border-slate-200"><summary className="cursor-pointer px-4 py-3 text-xs font-semibold text-slate-700">View invoice-by-invoice matching details</summary><div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-slate-100 text-slate-700"><tr>
                  {['WHT payment date', 'Supplier / taxpayer', 'Withholding agent', 'Amount paid (UGX)', 'WHT deducted (UGX)', 'Rate', 'Expected WHT (UGX)', 'WHT arithmetic check', 'Tax remitted (UGX)', 'EFRIS date / reference', 'Match result', 'Source'].map((label) => <th key={label} className="px-3 py-2 font-semibold">{label}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {transactionReconciliation.rows.slice(0, 200).map((row) => {
                    const whtValidation = assessWhtTaxCalculation(row.payment);
                    return (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 whitespace-nowrap">{row.payment.transactionDate || '—'}</td>
                      <td className="px-3 py-2">{row.payment.taxpayerName || row.payment.taxpayerTin || 'TIN missing'}<span className="block text-[10px] text-slate-500">{row.payment.taxpayerTin}</span></td>
                      <td className="px-3 py-2">{row.payment.counterpartyName || row.payment.counterpartyTin || '—'}</td>
                      <td className="px-3 py-2 text-right font-mono-num">{row.payment.grossAmount !== null ? formatUgx(row.payment.grossAmount) : row.payment.amount !== null ? formatUgx(row.payment.amount) : '—'}</td>
                      <td className="px-3 py-2 text-right font-mono-num">{row.payment.taxDeducted !== null ? formatUgx(row.payment.taxDeducted) : '—'}</td>
                      <td className="px-3 py-2">{row.payment.taxRate !== null ? `${row.payment.taxRate}%` : '—'}</td>
                      <td className="px-3 py-2 text-right font-mono-num">{whtValidation.expectedTax !== null ? formatUgx(whtValidation.expectedTax) : '—'}</td>
                      <td className="px-3 py-2">
                        <span className={whtValidation.status === 'CONSISTENT' ? 'font-semibold text-emerald-700' : whtValidation.status === 'REVIEW' ? 'font-semibold text-amber-700' : 'font-semibold text-slate-500'}>{whtValidation.status}</span>
                        {whtValidation.deductionVariance !== null && <div className="mt-0.5 text-[10px] text-slate-600">Deducted less expected: {formatSignedUgx(whtValidation.deductionVariance)}</div>}
                        {whtValidation.remittanceVariance !== null && <div className="text-[10px] text-slate-600">Remitted less deducted: {formatSignedUgx(whtValidation.remittanceVariance)}</div>}
                        <div className="mt-0.5 text-[10px] text-slate-500">{whtValidation.note}</div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num">{row.payment.taxRemitted !== null ? formatUgx(row.payment.taxRemitted) : '—'}</td>
                      <td className="px-3 py-2">{row.invoice ? `${row.invoice.transactionDate || 'Date n/a'} · ${row.invoice.reference || 'No FDN'}` : '—'}</td>
                      <td className="px-3 py-2">{row.status.startsWith('Possible match') ? 'Likely match — confirm' : row.status.startsWith('Possible – partial') ? 'Possible partial payment' : row.status.startsWith('Possible – multiple') ? 'May cover several invoices' : row.status.startsWith('Timing difference') ? 'Timing difference — check' : 'No invoice match found'}</td>
                      <td className="px-3 py-2 text-slate-500">{row.payment.sourceFile} · row {row.payment.sourceRow}</td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div></details>
          ) : (
            <p className="px-4 pb-4 text-xs text-slate-500">Add line-by-line EFRIS sales invoices and customer WHT payment schedules to see whether payments relate to issued invoices.</p>
          )}
        </section>
      )}

      {(transactionReconciliation.efrisPurchaseCount > 0 || transactionReconciliation.whtPurchaseCount > 0) && (
        <section className="border border-slate-200 bg-white">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
            <h3 className="text-sm font-semibold text-slate-900">Check supplier payments against EFRIS purchase invoices</h3>
            <p className="mt-1 text-xs text-slate-600">The application looks for an incoming EFRIS invoice from the same supplier near the payment date. A match does not by itself prove that an expense is deductible or that input VAT can be claimed.</p>
          </div>
          <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
            {[
              ['EFRIS purchase invoices', transactionReconciliation.efrisPurchaseCount],
              ['Supplier payments with WHT', transactionReconciliation.whtPurchaseCount],
              ['Possible invoice matches', transactionReconciliation.purchaseMatchedCount],
              ['Payments needing checking', transactionReconciliation.purchaseUnmatchedCount],
            ].map(([label, value]) => (
              <div key={label} className="bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">{label}</div>
                <div className="mt-1 text-lg font-semibold tabular-nums">{value}</div>
              </div>
            ))}
          </div>
          {transactionReconciliation.purchaseRows.length > 0 ? (
            <details className="border-t border-slate-200"><summary className="cursor-pointer px-4 py-3 text-xs font-semibold text-slate-700">View supplier invoice matching details</summary><div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-slate-100 text-slate-700"><tr>
                  {['Payment date', 'Supplier / payee', 'Supplier TIN', 'Taxpayer / payer', 'Amount paid (UGX)', 'WHT deducted (UGX)', 'Expected WHT (UGX)', 'WHT arithmetic check', 'EFRIS date / FDN', 'Match result', 'Source'].map((label) => <th key={label} className="px-3 py-2 font-semibold">{label}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {transactionReconciliation.purchaseRows.slice(0, 200).map((row) => {
                    const whtValidation = assessWhtTaxCalculation(row.payment);
                    return (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 whitespace-nowrap">{row.payment.transactionDate || '—'}</td>
                      <td className="px-3 py-2">{row.payment.counterpartyName || '—'}</td>
                      <td className="px-3 py-2">{row.payment.counterpartyTin || '—'}</td>
                      <td className="px-3 py-2">{row.payment.taxpayerName || row.payment.taxpayerTin || '—'}</td>
                      <td className="px-3 py-2 text-right font-mono-num">{row.payment.grossAmount !== null ? formatUgx(row.payment.grossAmount) : row.payment.amount !== null ? formatUgx(row.payment.amount) : '—'}</td>
                      <td className="px-3 py-2 text-right font-mono-num">{row.payment.taxDeducted !== null ? formatUgx(row.payment.taxDeducted) : '—'}</td>
                      <td className="px-3 py-2 text-right font-mono-num">{whtValidation.expectedTax !== null ? formatUgx(whtValidation.expectedTax) : '—'}</td>
                      <td className="px-3 py-2">
                        <span className={whtValidation.status === 'CONSISTENT' ? 'font-semibold text-emerald-700' : whtValidation.status === 'REVIEW' ? 'font-semibold text-amber-700' : 'font-semibold text-slate-500'}>{whtValidation.status}</span>
                        {whtValidation.deductionVariance !== null && <div className="mt-0.5 text-[10px] text-slate-600">Deducted less expected: {formatSignedUgx(whtValidation.deductionVariance)}</div>}
                        {whtValidation.remittanceVariance !== null && <div className="text-[10px] text-slate-600">Remitted less deducted: {formatSignedUgx(whtValidation.remittanceVariance)}</div>}
                        <div className="mt-0.5 text-[10px] text-slate-500">{whtValidation.note}</div>
                      </td>
                      <td className="px-3 py-2">{row.invoice ? `${row.invoice.transactionDate || 'Date n/a'} · ${row.invoice.reference || 'No FDN'}` : '—'}</td>
                      <td className="px-3 py-2">{row.status.startsWith('Possible match') ? 'Likely match — confirm' : row.status.startsWith('Possible – partial') ? 'Possible partial payment' : row.status.startsWith('Possible – multiple') ? 'May cover several invoices' : row.status.startsWith('Timing difference') ? 'Timing difference — check' : 'No invoice match found'}</td>
                      <td className="px-3 py-2 text-slate-500">{row.payment.sourceFile} · row {row.payment.sourceRow}</td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div></details>
          ) : (
            <p className="px-4 pb-4 text-xs text-slate-500">Add incoming EFRIS invoices and supplier WHT payment schedules to compare supplier invoices with payments.</p>
          )}
        </section>
      )}

      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3"><div><h3 className="text-sm font-semibold text-slate-900">Evidence added to this examination</h3><p className="mt-0.5 text-xs text-slate-500">Review the files already attached to this taxpayer.</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{externalRecords.length} files / summaries</span></div>
        {externalRecords.length === 0 ? <div className="p-6 text-center"><FileSpreadsheet className="mx-auto h-8 w-8 text-slate-300"/><p className="mt-2 text-sm font-medium text-slate-800">No evidence has been added yet</p><p className="mt-1 text-xs text-slate-500">Start by adding a VAT return, EFRIS report, IFMIS payment schedule or WHT report for {workspace.name}.</p></div> : (
          <div className="grid grid-cols-1 gap-3 p-3 lg:grid-cols-2">
            {externalRecords.map((rec) => <article key={rec.id} className="rounded-lg border border-slate-200 p-3">
              <div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-800">{EXTERNAL_SOURCE_CATALOG[rec.sourceType].shortLabel}</span><span className="text-xs font-semibold text-slate-700">FY {rec.financialYear}</span></div><h4 className="mt-2 break-words text-xs font-semibold text-slate-900">{rec.fileName}</h4><p className="mt-1 text-[11px] text-slate-500">{rec.periodCoverage} · {rec.recordCount} rows</p>{rec.notes && <p className="mt-1 text-[11px] text-slate-600">{rec.notes}</p>}{rec.transactionRowsTruncated && <p className="mt-1 text-[11px] text-amber-700">Detailed matching is limited to 5,000 rows for this financial year.</p>}</div><button type="button" onClick={() => onDeleteExternalRecord(rec.id)} className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700" aria-label={`Remove ${rec.fileName}`}><Trash2 className="h-3 w-3"/> Remove</button></div>
              {rec.sourceType === 'vat_return' && rec.vatBreakdown ? <details className="mt-3 border-t border-slate-100 pt-2"><summary className="cursor-pointer text-[11px] font-semibold text-slate-600">View VAT category totals</summary><div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[11px]">{([['Standard-rated sales',rec.vatBreakdown.standardRatedSales],['Zero-rated sales',rec.vatBreakdown.zeroRatedSales],['Exempt sales',rec.vatBreakdown.exemptSales],['Capital goods sold',rec.vatBreakdown.capitalGoodsSales],['Output VAT',rec.vatBreakdown.outputVat],['Deemed sales',rec.vatBreakdown.deemedSales],['Local purchases',rec.vatBreakdown.localPurchases],['Imported purchases',rec.vatBreakdown.importPurchases],['Input VAT',rec.vatBreakdown.inputVat],['Imported services',rec.vatBreakdown.importedServices]] as const).map(([label,value]) => <div key={label} className="flex justify-between gap-2"><span className="text-slate-500">{label}</span><strong className="text-right tabular-nums text-slate-800">{value == null ? '—' : formatUgx(value)}</strong></div>)}</div></details> : rec.sourceType === 'paye' && rec.payeSummary ? <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-2 text-[11px]"><div><span className="text-slate-500">Gross pay</span><strong className="block text-slate-800">{rec.payeSummary.grossEmoluments == null ? '—' : formatUgx(rec.payeSummary.grossEmoluments)}</strong></div><div><span className="text-slate-500">PAYE deducted</span><strong className="block text-slate-800">{rec.payeSummary.taxDeducted == null ? '—' : formatUgx(rec.payeSummary.taxDeducted)}</strong></div><div><span className="text-slate-500">PAYE remitted</span><strong className="block text-slate-800">{rec.payeSummary.taxRemitted == null ? '—' : formatUgx(rec.payeSummary.taxRemitted)}</strong></div><div><span className="text-slate-500">Employees / rows</span><strong className="block text-slate-800">{rec.payeSummary.employeeCount}</strong></div></div> : <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-2 text-[11px] sm:grid-cols-3"><div><span className="text-slate-500">Sales / payments</span><strong className="block text-slate-800">{rec.salesAmount == null ? '—' : 'UGX ' + formatUgx(rec.salesAmount)}</strong></div><div><span className="text-slate-500">Purchases / expenses</span><strong className="block text-slate-800">{rec.purchasesAmount == null ? '—' : 'UGX ' + formatUgx(rec.purchasesAmount)}</strong></div><div><span className="text-slate-500">Tax deducted / charged</span><strong className="block text-slate-800">{rec.taxAmount == null ? '—' : 'UGX ' + formatUgx(rec.taxAmount)}</strong></div></div>}
            </article>)}
          </div>
        )}
      </section>
    </div>
  );
};
