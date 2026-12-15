import React, { useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  Upload,
  Building2,
  Scale,
  TrendingUp,
  Banknote,
  Layers,
  Calculator,
  Wrench,
  ArrowLeftRight,
  AlertTriangle,
  CheckSquare,
  FileSpreadsheet,
  FileCheck2,
  Menu,
  X,
  Download,
  FileText,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import type {
  AppView,
  AuditLogEntry,
  DisplayMode,
  ExcelExportOptions,
  ExternalSummaryRecord,
  ExtractedField,
  ManualStatementEntry,
  OpeningClosingNoteState,
  ParsedReturn,
  ReturnMetadata,
  RiskReviewState,
  TaxpayerWorkspace,
  TaxpayerExaminationProfile,
} from './types/ura';
import { sortReturnsChronologically } from './engine/comparativeEngine';
import { runReconciliationChecks, runRiskAnalysis } from './engine/riskAndValidationEngine';
import {
  buildCashFlowStatements,
  buildChangesInEquity,
  buildOpeningClosingChecks,
  buildReportValidationSummary,
} from './engine/financialStatementsEngine';
import { downloadExcelWorkbook } from './engine/excelExporter';
import {
  applyFieldManualOverride,
  applyMetadataOverride,
  createAuditEntry,
  deleteExternalRecordFromWorkspace,
  loadActiveTaxpayerId,
  loadAuditLog,
  loadSampleUraReturns,
  loadWorkspaces,
  saveActiveTaxpayerId,
  saveAuditLog,
  saveWorkspaces,
  updateContinuityNoteState,
  updateRiskReviewState,
  upsertExternalRecordsIntoWorkspace,
  upsertReturnIntoWorkspaces,
} from './engine/storage';
import { HomeDashboardView, ExportExcelView } from './components/DashboardAndExportViews';
import { ComparativeStatementView } from './components/ComparativeStatementView';
import {
  CashFlowStatementView,
  ChangesInEquityView,
  OpeningClosingChecksView,
} from './components/FinancialStatementsViews';
import {
  TaxComputationView,
  WearAndTearView,
} from './components/TaxComputationAndWearTearView';
import { RiskAnalysisView, ReconciliationView } from './components/RiskAndReconViews';
import {
  TaxpayerProfileView,
  UploadReturnsView,
} from './components/UploadAndProfileViews';
import { ExternalDataView } from './components/ExternalDataView';
import { PurchasesAnalysisView } from './components/PurchasesAnalysisView';
import { SourceTraceDrawer } from './components/SourceTraceDrawer';
import { ExaminationReportView } from './components/ExaminationReportView';

const NAV_GROUPS: Array<{
  id: string;
  label: string;
  items: Array<{
    id: AppView;
    label: string;
    icon: React.FC<{ className?: string }>;
  }>;
}> = [
  {
    id: 'workspace',
    label: 'Workspace',
    items: [
      { id: 'dashboard', label: 'Taxpayer Overview', icon: LayoutDashboard },
      { id: 'profile', label: 'Taxpayer Profile', icon: Building2 },
    ],
  },
  {
    id: 'data',
    label: 'Data & Evidence',
    items: [
      { id: 'upload', label: 'Upload Returns', icon: Upload },
      { id: 'external-data', label: 'Sales & Third-Party Evidence', icon: FileCheck2 },
      { id: 'purchases', label: 'Purchases Reconciliation', icon: FileSpreadsheet },
    ],
  },
  {
    id: 'examination',
    label: 'Examination',
    items: [
      { id: 'balance-sheet', label: 'Balance Sheet', icon: Scale },
      { id: 'profit-loss', label: 'Profit & Loss', icon: TrendingUp },
      { id: 'cash-flows', label: 'Statement of Cash Flows', icon: Banknote },
      { id: 'changes-equity', label: 'Changes in Equity', icon: Layers },
      { id: 'tax-computation', label: 'Tax Computation', icon: Calculator },
      { id: 'wear-tear', label: 'Wear & Tear', icon: Wrench },
      { id: 'opening-closing', label: 'Opening & Closing Checks', icon: ArrowLeftRight },
      { id: 'reconciliation', label: 'Reconciliation Checks', icon: CheckSquare },
      { id: 'risk-analysis', label: 'Findings & Officer Review', icon: AlertTriangle },
    ],
  },
  {
    id: 'reporting',
    label: 'Reporting',
    items: [
      { id: 'examination-report', label: 'Examination Working Paper', icon: FileText },
      { id: 'export', label: 'Export to Excel', icon: FileSpreadsheet },
    ],
  },
];

export default function App() {
  const [workspaces, setWorkspaces] = useState<TaxpayerWorkspace[]>(() => loadWorkspaces());
  const [activeTaxpayerId, setActiveTaxpayerId] = useState<string | null>(() => {
    const saved = loadActiveTaxpayerId();
    const loaded = loadWorkspaces();
    if (saved && loaded.some((w) => w.id === saved)) return saved;
    return loaded[0]?.id ?? null;
  });
  const [auditLog, setAuditLog] = useState<AuditLogEntry[]>(() => loadAuditLog());
  const [activeView, setActiveView] = useState<AppView>('dashboard');
  const [displayMode, setDisplayMode] = useState<DisplayMode>('clean');
  const [exportOptions, setExportOptions] = useState<ExcelExportOptions>({
    includeTechnicalAuditTrail: false,
    includeTinInHeaders: false,
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [expandedNavGroup, setExpandedNavGroup] = useState('workspace');

  // Source traceability drawer state
  const [inspected, setInspected] = useState<{
    field: ExtractedField;
    financialYear: string;
    returnId: string;
  } | null>(null);

  useEffect(() => {
    saveWorkspaces(workspaces);
  }, [workspaces]);

  useEffect(() => {
    saveActiveTaxpayerId(activeTaxpayerId);
  }, [activeTaxpayerId]);

  useEffect(() => {
    saveAuditLog(auditLog);
  }, [auditLog]);

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeTaxpayerId) || workspaces[0] || null,
    [workspaces, activeTaxpayerId]
  );

  const sortedReturns = useMemo(
    () => (activeWorkspace ? sortReturnsChronologically(activeWorkspace.returns) : []),
    [activeWorkspace]
  );

  const externalRecords = useMemo(
    () => activeWorkspace?.externalRecords || [],
    [activeWorkspace?.externalRecords]
  );

  const reconChecks = useMemo(
    () => runReconciliationChecks(sortedReturns, externalRecords),
    [sortedReturns, externalRecords]
  );

  const risks = useMemo(
    () => runRiskAnalysis(sortedReturns, reconChecks, externalRecords),
    [sortedReturns, reconChecks, externalRecords]
  );

  const openingClosingChecks = useMemo(
    () => buildOpeningClosingChecks(sortedReturns, activeWorkspace?.continuityNotes || {}),
    [sortedReturns, activeWorkspace?.continuityNotes]
  );

  const manualStatementEntries = activeWorkspace?.manualStatementEntries || [];
  const cashFlowStatements = useMemo(
    () => buildCashFlowStatements(sortedReturns, manualStatementEntries, activeWorkspace?.examinationProfile),
    [sortedReturns, manualStatementEntries, activeWorkspace?.examinationProfile]
  );

  const changesInEquity = useMemo(
    () => buildChangesInEquity(sortedReturns, manualStatementEntries),
    [sortedReturns, manualStatementEntries]
  );

  const validationSummary = useMemo(
    () =>
      buildReportValidationSummary(
        sortedReturns,
        reconChecks,
        openingClosingChecks,
        cashFlowStatements,
        changesInEquity
      ),
    [sortedReturns, reconChecks, openingClosingChecks, cashFlowStatements, changesInEquity]
  );

  const appendLogs = (entries: AuditLogEntry[]) => {
    setAuditLog((prev) => [...entries, ...prev].slice(0, 250));
  };

  const handleReturnsParsed = (parsedList: ParsedReturn[]) => {
    let nextWs = [...workspaces];
    let lastSelectedId = activeTaxpayerId;
    const newLogs: AuditLogEntry[] = [];

    for (const parsed of parsedList) {
      const res = upsertReturnIntoWorkspaces(nextWs, parsed);
      nextWs = res.updated;
      lastSelectedId = res.workspaceId;
      newLogs.push(
        createAuditEntry(
          'upload',
          parsed.metadata.tin,
          parsed.metadata.taxpayerName,
          `Uploaded and extracted ${parsed.fileName} (FY ${parsed.metadata.financialYear}, ${parsed.orderedFields.length} fields).`,
          { returnId: parsed.id, financialYear: parsed.metadata.financialYear }
        )
      );
    }

    setWorkspaces(nextWs);
    setActiveTaxpayerId(lastSelectedId);
    appendLogs(newLogs);
    if (activeView === 'upload' && parsedList.length > 0) {
      setActiveView('dashboard');
    }
  };

  const handleLoadSampleReturns = async () => {
    const sampleReturns = await loadSampleUraReturns();
    handleReturnsParsed(sampleReturns);
  };

  const handleUpdateMetadata = (
    returnId: string,
    patch: Partial<ReturnMetadata>,
    reason: string
  ) => {
    if (!activeWorkspace) return;
    setWorkspaces((prev) =>
      applyMetadataOverride(prev, activeWorkspace.id, returnId, patch, reason)
    );
    appendLogs([
      createAuditEntry(
        'correction',
        patch.tin || activeWorkspace.tin,
        patch.taxpayerName || activeWorkspace.name,
        `Updated metadata for return (${reason}).`,
        { returnId, financialYear: patch.financialYear }
      ),
    ]);
  };

  const handleApplyFieldOverride = (
    fieldKey: string,
    value: number | null,
    note: string,
    status: 'entered' | 'confirmed_unavailable' = 'entered'
  ) => {
    if (!activeWorkspace || !inspected) return;
    setWorkspaces((prev) =>
      applyFieldManualOverride(
        prev,
        activeWorkspace.id,
        inspected.returnId,
        fieldKey,
        value,
        note,
        { label: inspected.field.label, section: inspected.field.section, subsection: inspected.field.subsection },
        status
      )
    );
    appendLogs([
      createAuditEntry(
        'correction',
        activeWorkspace.tin,
        activeWorkspace.name,
        `${value === null ? 'Reverted' : 'Overrode'} field "${inspected.field.label}" (${inspected.financialYear}) ${value !== null ? `to UGX ${value}` : ''}. Note: ${note}`,
        { returnId: inspected.returnId, financialYear: inspected.financialYear }
      ),
    ]);
  };

  const handleDeleteReturn = (returnId: string) => {
    if (!activeWorkspace) return;
    const targetRet = activeWorkspace.returns.find((r) => r.id === returnId);
    setWorkspaces((prev) => {
      const mapped = prev
        .map((w) => {
          if (w.id !== activeWorkspace.id) return w;
          return { ...w, returns: w.returns.filter((r) => r.id !== returnId) };
        })
        .filter((w) => w.returns.length > 0);
      if (!mapped.some((w) => w.id === activeTaxpayerId)) {
        setActiveTaxpayerId(mapped[0]?.id ?? null);
      }
      return mapped;
    });
    if (targetRet) {
      appendLogs([
        createAuditEntry(
          'delete',
          activeWorkspace.tin,
          activeWorkspace.name,
          `Removed return ${targetRet.fileName} (FY ${targetRet.metadata.financialYear}).`,
          { returnId, financialYear: targetRet.metadata.financialYear }
        ),
      ]);
    }
  };

  const handleSaveRiskReview = (review: RiskReviewState) => {
    if (!activeWorkspace) return;
    setWorkspaces((prev) => updateRiskReviewState(prev, activeWorkspace.id, review));
    appendLogs([
      createAuditEntry(
        'risk_review',
        activeWorkspace.tin,
        activeWorkspace.name,
        `Examination finding ${review.reviewed ? 'reviewed' : 'updated'}. ${[
          review.comment ? `Verification: ${review.comment}` : '',
          review.documentsRequested ? `Documents requested: ${review.documentsRequested}` : '',
          review.taxpayerExplanation ? `Taxpayer response: ${review.taxpayerExplanation}` : '',
          review.officerConclusion ? `Conclusion: ${review.officerConclusion}` : '',
          review.actionTaken ? `Action: ${review.actionTaken}` : '',
          review.manualEntryLabel ? `Manual examination entry: ${review.manualEntryLabel} — ${review.manualEntryStatus === 'confirmed_unavailable' ? 'confirmed unavailable' : (review.manualEntryValue === null || review.manualEntryValue === undefined ? 'value not entered' : `UGX ${review.manualEntryValue}`)}` : '',
          review.manualEntrySourceReference ? `Source: ${review.manualEntrySourceReference}` : '',
          review.manualEntryNote ? `Manual entry basis: ${review.manualEntryNote}` : '',
        ].filter(Boolean).join(' | ')}`
      ),
    ]);
  };

  const handleSaveExaminationProfile = (profile: TaxpayerExaminationProfile) => {
    if (!activeWorkspace) return;
    setWorkspaces((prev) => prev.map((ws) =>
      ws.id === activeWorkspace.id ? { ...ws, examinationProfile: profile } : ws
    ));
    appendLogs([createAuditEntry(
      'correction',
      activeWorkspace.tin,
      activeWorkspace.name,
      `Updated taxpayer examination profile. Return history: ${profile.returnHistory || 'not classified'}; commencement: ${profile.businessCommencementDate || 'not recorded'}; tax registration: ${profile.taxRegistrationDate || 'not recorded'}.`
    )]);
  };

  const handleSaveContinuityNote = (note: OpeningClosingNoteState) => {
    if (!activeWorkspace) return;
    setWorkspaces((prev) => updateContinuityNoteState(prev, activeWorkspace.id, note));
    appendLogs([
      createAuditEntry(
        'correction',
        activeWorkspace.tin,
        activeWorkspace.name,
        `Recorded opening/closing continuity note (${note.explanationAdjustment || note.reviewComments}).`
      ),
    ]);
  };

  const handleAddExternalRecords = (records: ExternalSummaryRecord[]) => {
    if (!activeWorkspace || records.length === 0) return;
    setWorkspaces((prev) =>
      upsertExternalRecordsIntoWorkspace(prev, activeWorkspace.id, records)
    );
    appendLogs(
      records.map((r) =>
        createAuditEntry(
          'upload',
          activeWorkspace.tin,
          activeWorkspace.name,
          `Added external ${r.sourceType} summary for FY ${r.financialYear} (${r.fileName}).`,
          { financialYear: r.financialYear }
        )
      )
    );
  };

  const handleSaveManualStatementEntry = (entry: Omit<ManualStatementEntry, 'id' | 'updatedAt'>) => {
    if (!activeWorkspace) return;
    const saved: ManualStatementEntry = {
      ...entry,
      id: `manual_${entry.statementType.replace(/\s+/g, '_')}_${entry.financialYear}_${entry.itemKey}`,
      updatedAt: new Date().toISOString(),
    };
    setWorkspaces((prev) => prev.map((ws) => {
      if (ws.id !== activeWorkspace.id) return ws;
      const existing = (ws.manualStatementEntries || []).filter((item) => !(item.statementType === saved.statementType && item.financialYear === saved.financialYear && item.itemKey === saved.itemKey));
      return { ...ws, manualStatementEntries: [...existing, saved] };
    }));
    appendLogs([createAuditEntry(
      'correction',
      activeWorkspace.tin,
      activeWorkspace.name,
      `${saved.status === 'confirmed_unavailable' ? 'Confirmed unavailable' : 'Manually entered'} ${saved.statementType} item "${saved.itemLabel}" for FY ${saved.financialYear}. ${saved.note}`,
      { financialYear: saved.financialYear, details: saved.sourceReference }
    )]);
  };

  const handleDeleteExternalRecord = (recordId: string) => {
    if (!activeWorkspace) return;
    const target = (activeWorkspace.externalRecords || []).find((r) => r.id === recordId);
    setWorkspaces((prev) =>
      deleteExternalRecordFromWorkspace(prev, activeWorkspace.id, recordId)
    );
    if (target) {
      appendLogs([
        createAuditEntry(
          'delete',
          activeWorkspace.tin,
          activeWorkspace.name,
          `Removed external ${target.sourceType} record for FY ${target.financialYear}.`,
          { financialYear: target.financialYear }
        ),
      ]);
    }
  };

  const handleExportWorkbook = async (opts: ExcelExportOptions = exportOptions) => {
    if (!activeWorkspace) return;
    const fileName = await downloadExcelWorkbook(activeWorkspace, opts);
    appendLogs([
      createAuditEntry(
        'export',
        activeWorkspace.tin,
        activeWorkspace.name,
        `Exported ${opts.includeTechnicalAuditTrail ? '13-worksheet (with Audit Trail)' : '11-worksheet'} Excel workbook (${fileName}).`
      ),
    ]);
  };

  const activeNavLabel = NAV_GROUPS.flatMap((group) => group.items).find((item) => item.id === activeView)?.label || 'Taxpayer Overview';

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {mobileMenuOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-30 bg-slate-950/30 lg:hidden"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-4">
          <div>
            <div className="text-sm font-bold tracking-tight text-slate-900">
              URA Tax Analysis
            </div>
            <div className="text-[11px] text-slate-500">
              Financial Statements & Compliance
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded p-1 text-slate-500 hover:bg-slate-100 lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Taxpayer Switcher */}
        <div className="border-b border-slate-200 p-3">
          <label className="block text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
            Active Taxpayer Workspace
          </label>
          {workspaces.length === 0 ? (
            <div className="mt-1.5 text-xs text-slate-500">No taxpayer loaded yet</div>
          ) : (
            <select
              value={activeWorkspace?.id || ''}
              onChange={(e) => setActiveTaxpayerId(e.target.value)}
              className="mt-1.5 w-full rounded border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-slate-900 focus:outline-none"
            >
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {displayMode === 'detailed' ? `${w.name} (${w.tin})` : w.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <nav aria-label="Main navigation" className="flex-1 space-y-2 overflow-y-auto p-2.5">
          {NAV_GROUPS.map((group) => {
            const isExpanded = expandedNavGroup === group.id;
            const containsActiveView = group.items.some((item) => item.id === activeView);
            return (
              <section key={group.id} className="overflow-hidden rounded border border-slate-100">
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => setExpandedNavGroup(isExpanded ? '' : group.id)}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide transition-colors ${
                    containsActiveView ? 'bg-slate-100 text-slate-900' : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span>{group.label}</span>
                  {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                </button>
                {isExpanded && (
                  <div className="space-y-0.5 border-t border-slate-100 p-1">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const isActive = activeView === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setActiveView(item.id);
                            setExpandedNavGroup(group.id);
                            setMobileMenuOpen(false);
                          }}
                          className={`flex w-full items-center gap-2.5 rounded px-3 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap ${
                            isActive
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                          }`}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 px-3 py-3 text-[11px] text-slate-500">
          <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500 lg:hidden">
            View mode
          </div>
          <div className="mb-2 flex gap-1 lg:hidden" role="group" aria-label="Mobile display mode">
            <button
              type="button"
              onClick={() => setDisplayMode('clean')}
              className={`flex-1 rounded border px-2 py-1.5 text-[10px] font-medium ${displayMode === 'clean' ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600'}`}
            >
              Clean
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode('detailed')}
              className={`flex-1 rounded border px-2 py-1.5 text-[10px] font-medium ${displayMode === 'detailed' ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600'}`}
            >
              Detailed
            </button>
          </div>
          <div>Local browser processing · UGX</div>
        </div>
      </aside>

      {/* Main Content Viewport */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-50 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="truncate text-xs text-slate-500">
              <span>URA Tax Analysis</span>
              {activeWorkspace && (
                <>
                  <span className="mx-1.5 text-slate-300">/</span>
                  <span className="font-medium text-slate-700">{activeWorkspace.name}</span>
                </>
              )}
              <span className="mx-1.5 text-slate-300">/</span>
              <span className="font-semibold text-slate-900">{activeNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Clean vs Detailed Mode Switch */}
            <div
              className="hidden sm:flex rounded border border-slate-200 bg-slate-50 p-0.5 text-[11px]"
              role="group"
              aria-label="Display mode"
            >
              <button
                type="button"
                onClick={() => setDisplayMode('clean')}
                className={`rounded px-2.5 py-1 font-medium whitespace-nowrap ${
                  displayMode === 'clean'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Clean Report View
              </button>
              <button
                type="button"
                onClick={() => setDisplayMode('detailed')}
                className={`rounded px-2.5 py-1 font-medium whitespace-nowrap ${
                  displayMode === 'detailed'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Detailed Review View
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setActiveView('upload');
                setMobileMenuOpen(false);
              }}
              className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload Returns
            </button>
            {activeWorkspace && sortedReturns.length > 0 && (
              <button
                type="button"
                onClick={() => void handleExportWorkbook(exportOptions)}
                className="inline-flex items-center gap-1.5 rounded bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                Export Excel
              </button>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 lg:p-6">
          {activeView === 'dashboard' && (
            <HomeDashboardView
              workspace={activeWorkspace}
              sortedReturns={sortedReturns}
              risks={risks}
              reconChecks={reconChecks}
              openingClosingChecks={openingClosingChecks}
              externalRecords={activeWorkspace?.externalRecords || []}
              displayMode={displayMode}
              onNavigate={setActiveView}
              onLoadSampleReturns={handleLoadSampleReturns}
            />
          )}

          {activeView === 'upload' && (
            <UploadReturnsView
              onReturnsParsed={handleReturnsParsed}
              onLoadSampleReturns={handleLoadSampleReturns}
              activeWorkspace={activeWorkspace}
              sortedReturns={sortedReturns}
              externalRecords={externalRecords}
              onAddExternalRecords={handleAddExternalRecords}
              onDeleteExternalRecord={handleDeleteExternalRecord}
            />
          )}

          {activeView === 'external-data' && (
            <ExternalDataView
              workspace={activeWorkspace}
              sortedReturns={sortedReturns}
              externalRecords={externalRecords}
              onAddExternalRecords={handleAddExternalRecords}
              onDeleteExternalRecord={handleDeleteExternalRecord}
            />
          )}

          {activeView === 'purchases' && (
            <PurchasesAnalysisView
              workspace={activeWorkspace}
              sortedReturns={sortedReturns}
              externalRecords={externalRecords}
              onNavigate={setActiveView}
              onAddExternalRecords={handleAddExternalRecords}
              onInspectItPurchases={(field, financialYear, returnId) =>
                setInspected({ field, financialYear, returnId })
              }
            />
          )}

          {activeView === 'profile' && (
            <TaxpayerProfileView
              workspace={activeWorkspace}
              sortedReturns={sortedReturns}
              auditLog={auditLog}
              displayMode={displayMode}
              onUpdateMetadata={handleUpdateMetadata}
              onDeleteReturn={handleDeleteReturn}
              onSaveExaminationProfile={handleSaveExaminationProfile}
            />
          )}

          {activeView === 'balance-sheet' && (
            <ComparativeStatementView
              statementType="Balance Sheet"
              sortedReturns={sortedReturns}
              displayMode={displayMode}
              onInspectField={(field, financialYear, returnId) =>
                setInspected({ field, financialYear, returnId })
              }
            />
          )}

          {activeView === 'profit-loss' && (
            <ComparativeStatementView
              statementType="Profit and Loss"
              sortedReturns={sortedReturns}
              displayMode={displayMode}
              onInspectField={(field, financialYear, returnId) =>
                setInspected({ field, financialYear, returnId })
              }
            />
          )}

          {activeView === 'cash-flows' && (
            <CashFlowStatementView
              statements={cashFlowStatements}
              sortedReturns={sortedReturns}
              displayMode={displayMode}
              manualEntries={activeWorkspace?.manualStatementEntries || []}
              onSaveManualEntry={handleSaveManualStatementEntry}
            />
          )}

          {activeView === 'changes-equity' && (
            <ChangesInEquityView
              equityYears={changesInEquity}
              sortedReturns={sortedReturns}
              manualEntries={activeWorkspace?.manualStatementEntries || []}
              onSaveManualEntry={handleSaveManualStatementEntry}
            />
          )}

          {activeView === 'tax-computation' && (
            <TaxComputationView
              sortedReturns={sortedReturns}
              displayMode={displayMode}
              onInspectField={(field, financialYear, returnId) =>
                setInspected({ field, financialYear, returnId })
              }
            />
          )}

          {activeView === 'wear-tear' && (
            <WearAndTearView
              sortedReturns={sortedReturns}
              displayMode={displayMode}
              onInspectField={(field, financialYear, returnId) =>
                setInspected({ field, financialYear, returnId })
              }
            />
          )}

          {activeView === 'opening-closing' && (
            <OpeningClosingChecksView
              checks={openingClosingChecks}
              sortedReturns={sortedReturns}
              onSaveContinuityNote={handleSaveContinuityNote}
            />
          )}

          {activeView === 'risk-analysis' && (
            <RiskAnalysisView
              sortedReturns={sortedReturns}
              risks={risks}
              riskReviews={activeWorkspace?.riskReviews || {}}
              displayMode={displayMode}
              onSaveReview={handleSaveRiskReview}
            />
          )}

          {activeView === 'reconciliation' && (
            <ReconciliationView
              checks={reconChecks}
              sortedReturns={sortedReturns}
              cashFlows={cashFlowStatements}
              displayMode={displayMode}
              onOpenExternalUpload={() => setActiveView('external-data')}
            />
          )}

          {activeView === 'examination-report' && (
            <ExaminationReportView
              workspace={activeWorkspace}
              sortedReturns={sortedReturns}
              risks={risks}
              riskReviews={activeWorkspace?.riskReviews || {}}
              reconChecks={reconChecks}
              openingClosingChecks={openingClosingChecks}
              auditLog={auditLog}
              examinationProfile={activeWorkspace?.examinationProfile}
            />
          )}

          {activeView === 'export' && (
            <ExportExcelView
              workspace={activeWorkspace}
              sortedReturns={sortedReturns}
              validationSummary={validationSummary}
              exportOptions={exportOptions}
              onChangeExportOptions={setExportOptions}
              onExportWorkbook={handleExportWorkbook}
            />
          )}
        </main>
      </div>

      <SourceTraceDrawer
        isOpen={Boolean(inspected)}
        onClose={() => setInspected(null)}
        field={
          inspected && activeWorkspace
            ? activeWorkspace.returns
                .find((r) => r.id === inspected.returnId)
                ?.fields[inspected.field.key] ?? inspected.field
            : null
        }
        financialYear={inspected?.financialYear || ''}
        onApplyOverride={handleApplyFieldOverride}
      />
    </div>
  );
}
