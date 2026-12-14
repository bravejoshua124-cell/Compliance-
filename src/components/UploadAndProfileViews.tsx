import React, { useRef, useState } from 'react';
import {
  Upload,
  FileCode2,
  Trash2,
  Edit3,
  Check,
  X,
  FolderOpen,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import type {
  AuditLogEntry,
  DisplayMode,
  ParsedReturn,
  ReturnMetadata,
  TaxpayerWorkspace,
  TaxpayerExaminationProfile,
} from '../types/ura';
import { parseSpreadsheetReturn, parseUraHtmlString } from '../engine/uraHtmlParser';
import { ExternalDataView } from './ExternalDataView';
import type { ExternalSummaryRecord } from '../types/ura';
import { ExaminationReadinessPanel } from './ExaminationReadinessPanel';

interface UploadReturnsViewProps {
  onReturnsParsed: (returns: ParsedReturn[]) => void;
  onLoadSampleReturns: () => Promise<void>;
  activeWorkspace: TaxpayerWorkspace | null;
  sortedReturns: ParsedReturn[];
  externalRecords: ExternalSummaryRecord[];
  onAddExternalRecords: (records: ExternalSummaryRecord[]) => void;
  onDeleteExternalRecord: (recordId: string) => void;
}

export const UploadReturnsView: React.FC<UploadReturnsViewProps> = ({
  onReturnsParsed,
  onLoadSampleReturns,
  activeWorkspace,
  sortedReturns,
  externalRecords,
  onAddExternalRecords,
  onDeleteExternalRecord,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [messages, setMessages] = useState<Array<{ type: 'ok' | 'warn' | 'err'; text: string }>>(
    []
  );

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setProcessing(true);
    const parsedBatch: ParsedReturn[] = [];
    const logs: Array<{ type: 'ok' | 'warn' | 'err'; text: string }> = [];

    for (const file of Array.from(fileList)) {
      const lower = file.name.toLowerCase();
      try {
        if (lower.endsWith('.html') || lower.endsWith('.htm')) {
          const text = await file.text();
          const parsed = parseUraHtmlString(text, file.name, file.size);
          parsedBatch.push(parsed);
          logs.push({
            type: parsed.extractionWarnings.length > 0 ? 'warn' : 'ok',
            text: `Extracted ${file.name} → ${parsed.metadata.taxpayerName} (TIN ${parsed.metadata.tin}), FY ${parsed.metadata.financialYear} (${parsed.orderedFields.length} fields, ${parsed.otherExpenses.length} other expense rows). ${parsed.extractionWarnings.length ? `Review: ${parsed.extractionWarnings.join(' ')}` : 'No extraction warnings generated.'}`,
          });
        } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
          const buf = await file.arrayBuffer();
          const parsed = parseSpreadsheetReturn(buf, file.name, file.size, {
            tin: activeWorkspace?.tin,
            taxpayerName: activeWorkspace?.name,
          });
          parsedBatch.push(parsed);
          logs.push({
            type: 'warn',
            text: `Imported supporting spreadsheet ${file.name} (${parsed.orderedFields.length} mapped items). Verify TIN and Financial Year in Taxpayer Profile.`,
          });
        } else if (lower.endsWith('.pdf')) {
          logs.push({
            type: 'err',
            text: `${file.name}: PDF financial statements require manual verification or URA HTML export because browser-local processing does not run OCR on binary PDFs without external transfer.`,
          });
        } else {
          logs.push({
            type: 'err',
            text: `${file.name}: Unsupported file type. Upload saved URA HTML income tax returns (.html/.htm) or supporting Excel/CSV files.`,
          });
        }
      } catch (err) {
        logs.push({
          type: 'err',
          text: `${file.name}: Extraction failed (${err instanceof Error ? err.message : 'Unknown error'}).`,
        });
      }
    }

    if (parsedBatch.length > 0) {
      onReturnsParsed(parsedBatch);
    }
    setMessages(logs);
    setProcessing(false);
  };

  return (
    <div className="space-y-5">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          void handleFiles(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center border-2 border-dashed p-10 text-center transition-colors ${
          isDragging ? 'border-slate-900 bg-slate-100' : 'border-slate-300 bg-white'
        }`}
      >
        <Upload className="h-8 w-8 text-slate-600" />
        <h3 className="mt-3 text-base font-semibold text-slate-900">
          Upload URA Income Tax Return HTML Files
        </h3>
        <p className="mt-1 max-w-xl text-xs text-slate-600">
          Select one or multiple saved URA eTax HTML returns (across different financial years or
          different taxpayers) or supporting Excel/CSV schedules. Files are parsed locally in your
          browser—no taxpayer records are sent to external servers.
        </p>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".html,.htm,.xlsx,.xls,.csv,.pdf"
          className="hidden"
          onChange={(e) => {
            void handleFiles(e.target.files);
            e.target.value = '';
          }}
        />

        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            disabled={processing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <FolderOpen className="h-4 w-4" />
            {processing ? 'Processing Returns...' : 'Select URA HTML Files'}
          </button>

          <button
            type="button"
            disabled={processing}
            onClick={async () => {
              setProcessing(true);
              try {
                await onLoadSampleReturns();
                setMessages([
                  {
                    type: 'ok',
                    text: 'Loaded two sample URA HTML returns for DUCTUS PHARMACEUTICALS LIMITED (TIN 1043537243) covering FY 2023/24 and FY 2024/25.',
                  },
                ]);
              } catch (err) {
                setMessages([
                  {
                    type: 'err',
                    text:
                      err instanceof Error ? err.message : 'Unable to load sample URA HTML returns.',
                  },
                ]);
              } finally {
                setProcessing(false);
              }
            }}
            className="inline-flex items-center gap-2 rounded border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <FileCode2 className="h-4 w-4" />
            Load Sample URA Returns (Ductus Pharmaceuticals)
          </button>
        </div>
      </div>

      {messages.length > 0 && (
        <div className="border border-slate-200 bg-white p-4">
          <h4 className="text-xs font-semibold tracking-wide text-slate-700 uppercase">
            Batch Extraction Results
          </h4>
          <ul className="mt-2 space-y-2 text-xs">
            {messages.map((m, i) => (
              <li
                key={i}
                className={`border-l-2 pl-3 py-0.5 ${
                  m.type === 'ok'
                    ? 'border-emerald-600 text-slate-800'
                    : m.type === 'warn'
                    ? 'border-amber-600 text-amber-900'
                    : 'border-rose-600 text-rose-800'
                }`}
              >
                {m.text}
              </li>
            ))}
          </ul>
        </div>
      )}
      <ExternalDataView
        mode="upload"
        workspace={activeWorkspace}
        sortedReturns={sortedReturns}
        externalRecords={externalRecords}
        onAddExternalRecords={onAddExternalRecords}
        onDeleteExternalRecord={onDeleteExternalRecord}
      />
    </div>
  );
};

interface TaxpayerProfileViewProps {
  workspace: TaxpayerWorkspace | null;
  sortedReturns: ParsedReturn[];
  auditLog: AuditLogEntry[];
  displayMode?: DisplayMode;
  onUpdateMetadata: (
    returnId: string,
    patch: Partial<ReturnMetadata>,
    reason: string
  ) => void;
  onDeleteReturn: (returnId: string) => void;
  onSaveExaminationProfile: (profile: TaxpayerExaminationProfile) => void;
}

export const TaxpayerProfileView: React.FC<TaxpayerProfileViewProps> = ({
  workspace,
  sortedReturns,
  auditLog,
  displayMode = 'clean',
  onUpdateMetadata,
  onDeleteReturn,
  onSaveExaminationProfile,
}) => {
  const [editingRetId, setEditingRetId] = useState<string | null>(null);
  const [showTechnicalPanel, setShowTechnicalPanel] = useState<boolean>(displayMode === 'detailed');
  const [formState, setFormState] = useState<{
    taxpayerName: string;
    tin: string;
    financialYear: string;
    periodFrom: string;
    periodTo: string;
    returnType: ReturnMetadata['returnType'];
    reason: string;
  }>({
    taxpayerName: '',
    tin: '',
    financialYear: '',
    periodFrom: '',
    periodTo: '',
    returnType: 'Not specified in HTML',
    reason: '',
  });

  if (!workspace) {
    return (
      <div className="border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
        No taxpayer workspace selected. Upload returns to view taxpayer identity and metadata.
      </div>
    );
  }

  const startEdit = (r: ParsedReturn) => {
    setEditingRetId(r.id);
    setFormState({
      taxpayerName: r.metadata.taxpayerName,
      tin: r.metadata.tin,
      financialYear: r.metadata.financialYear,
      periodFrom: r.metadata.periodFrom,
      periodTo: r.metadata.periodTo,
      returnType: r.metadata.returnType,
      reason: 'Manual verification of taxpayer identity / period',
    });
  };

  const tpLogs = auditLog.filter((a) => a.taxpayerTin === workspace.tin);

  return (
    <div className="space-y-5">
      <div className="border border-slate-200 bg-white p-5">
        <h3 className="text-base font-semibold text-slate-900">{workspace.name}</h3>
        <p className="mt-1 text-xs text-slate-600">
          TIN: <span className="font-mono font-semibold text-slate-900">{workspace.tin}</span> ·{' '}
          {workspace.entityType || 'Non-Individual Entity'} · {sortedReturns.length} Uploaded
          Return(s)
        </p>
      </div>

      <ExaminationReadinessPanel workspace={workspace} onSave={onSaveExaminationProfile} />

      <div className="border border-slate-200 bg-white">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-800">
          Extracted Return Periods & Metadata (Editable Without Altering Source HTML Values)
        </div>
        <div className="divide-y divide-slate-200">
          {sortedReturns.map((r) => {
            const isEditing = editingRetId === r.id;
            return (
              <div key={r.id} className="p-4 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold text-slate-900">
                      FY {r.metadata.financialYear}
                      {displayMode === 'detailed' ? ` · ${r.fileName}` : ''}
                    </div>
                    <div className="mt-1 text-slate-600">
                      Period: {r.metadata.periodFrom || 'N/A'} to {r.metadata.periodTo || 'N/A'} ·
                      Return Type: {r.metadata.returnType}
                      {displayMode === 'detailed' && (
                        <>
                          {' '}
                          · URA Ref ID:{' '}
                          <span className="font-mono">{r.metadata.refId || 'N/A'}</span>
                        </>
                      )}
                    </div>
                    {r.metadata.manuallyCorrected && (
                      <div className="mt-1 text-sky-700">
                        Manual correction applied ({r.metadata.correctionReason || 'Officer update'})
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => (isEditing ? setEditingRetId(null) : startEdit(r))}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {isEditing ? <X className="h-3.5 w-3.5" /> : <Edit3 className="h-3.5 w-3.5" />}
                      {isEditing ? 'Cancel' : 'Correct Identity / FY'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteReturn(r.id)}
                      className="inline-flex items-center gap-1 rounded border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-3">
                    <div>
                      <label className="block font-medium text-slate-700">Taxpayer Name</label>
                      <input
                        type="text"
                        value={formState.taxpayerName}
                        onChange={(e) =>
                          setFormState((s) => ({ ...s, taxpayerName: e.target.value }))
                        }
                        className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700">TIN</label>
                      <input
                        type="text"
                        value={formState.tin}
                        onChange={(e) => setFormState((s) => ({ ...s, tin: e.target.value }))}
                        className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700">Financial Year</label>
                      <input
                        type="text"
                        value={formState.financialYear}
                        onChange={(e) =>
                          setFormState((s) => ({ ...s, financialYear: e.target.value }))
                        }
                        className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700">
                        Period From (DD/MM/YYYY)
                      </label>
                      <input
                        type="text"
                        value={formState.periodFrom}
                        onChange={(e) =>
                          setFormState((s) => ({ ...s, periodFrom: e.target.value }))
                        }
                        className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700">
                        Period To (DD/MM/YYYY)
                      </label>
                      <input
                        type="text"
                        value={formState.periodTo}
                        onChange={(e) => setFormState((s) => ({ ...s, periodTo: e.target.value }))}
                        className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700">Return Type</label>
                      <select
                        value={formState.returnType}
                        onChange={(e) =>
                          setFormState((s) => ({
                            ...s,
                            returnType: e.target.value as ReturnMetadata['returnType'],
                          }))
                        }
                        className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                      >
                        <option value="Original">Original</option>
                        <option value="Amended">Amended</option>
                        <option value="Not specified in HTML">Not specified in HTML</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block font-medium text-slate-700">
                        Audit Reason for Correction
                      </label>
                      <input
                        type="text"
                        value={formState.reason}
                        onChange={(e) => setFormState((s) => ({ ...s, reason: e.target.value }))}
                        className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5"
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateMetadata(
                            r.id,
                            {
                              taxpayerName: formState.taxpayerName.trim(),
                              tin: formState.tin.trim(),
                              financialYear: formState.financialYear.trim(),
                              periodFrom: formState.periodFrom.trim(),
                              periodTo: formState.periodTo.trim(),
                              returnType: formState.returnType,
                            },
                            formState.reason.trim() || 'Manual metadata correction'
                          );
                          setEditingRetId(null);
                        }}
                        className="inline-flex items-center gap-1.5 rounded bg-slate-900 px-4 py-1.5 font-medium text-white hover:bg-slate-800"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Save Metadata
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="border border-slate-200 bg-white">
        <button
          type="button"
          onClick={() => setShowTechnicalPanel((v) => !v)}
          className="flex w-full items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-left text-xs font-semibold text-slate-800 hover:bg-slate-100"
        >
          <span>
            Technical Diagnostics & Audit Log ({tpLogs.length} entries)
          </span>
          {showTechnicalPanel ? (
            <ChevronDown className="h-4 w-4 text-slate-500" />
          ) : (
            <ChevronRight className="h-4 w-4 text-slate-500" />
          )}
        </button>

        {showTechnicalPanel && (
          <div>
            {sortedReturns.some((r) => r.extractionWarnings.length > 0) && (
              <div className="border-b border-slate-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
                <div className="font-semibold">Extraction Diagnostics</div>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {sortedReturns.flatMap((r) =>
                    r.extractionWarnings.map((w, idx) => (
                      <li key={`${r.id}_${idx}`}>
                        FY {r.metadata.financialYear} ({r.fileName}): {w}
                      </li>
                    ))
                  )}
                </ul>
              </div>
            )}

            {tpLogs.length === 0 ? (
              <div className="p-4 text-xs text-slate-500">No audit events recorded yet.</div>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                {tpLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2 text-xs"
                  >
                    <div>
                      <span className="font-mono text-[11px] font-semibold uppercase text-slate-600">
                        [{log.actionType}]
                      </span>{' '}
                      <span className="text-slate-900">{log.summary}</span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400">
                      {new Date(log.timestamp).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
