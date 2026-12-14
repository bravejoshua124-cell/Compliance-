import React, { useMemo, useState } from 'react';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, Save } from 'lucide-react';
import type {
  CashFlowStatement,
  DisplayMode,
  ParsedReturn,
  ReconciliationCheck,
  RiskFlag,
  RiskReviewState,
} from '../types/ura';
import { formatPercent, formatSignedUgx, formatUgx } from '../engine/comparativeEngine';
import {
  buildPivotedReconciliationRows,
  getPeriodDurationDays,
} from '../engine/riskAndValidationEngine';
import type { StandardCheckStatus } from '../engine/financialStatementsEngine';

function cleanTechLabels(text: string): string {
  return text
    .replace(/\s*\([a-z]+[A-Z][A-Za-z0-9_]*(?::[^)]*)?\)/g, '')
    .replace(/\(Source ID:\s*[^)]+\)/gi, '')
    .replace(/Source HTML field\s+[A-Za-z0-9_]+\s+is blank\s*\(""\)/gi, 'Reported total field is blank')
    .replace(/\bwdvValBegOfYearTotal\b/gi, 'Opening WDV Total field')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

interface RiskAnalysisViewProps {
  sortedReturns: ParsedReturn[];
  risks: RiskFlag[];
  riskReviews: Record<string, RiskReviewState>;
  displayMode?: DisplayMode;
  onSaveReview: (review: RiskReviewState) => void;
}

export const RiskAnalysisView: React.FC<RiskAnalysisViewProps> = ({
  sortedReturns,
  risks,
  riskReviews,
  displayMode = 'clean',
  onSaveReview,
}) => {
  const [severityFilter, setSeverityFilter] = useState<'All' | RiskFlag['severity']>('All');
  const [reviewFilter, setReviewFilter] = useState<'all' | 'pending' | 'reviewed'>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftComment, setDraftComment] = useState('');
  const [draftAction, setDraftAction] = useState('');
  const [draftDocuments, setDraftDocuments] = useState('');
  const [draftTaxpayerExplanation, setDraftTaxpayerExplanation] = useState('');
  const [draftConclusion, setDraftConclusion] = useState('');
  const [draftManualLabel, setDraftManualLabel] = useState('');
  const [draftManualValue, setDraftManualValue] = useState('');
  const [draftManualSource, setDraftManualSource] = useState('');
  const [draftManualNote, setDraftManualNote] = useState('');
  const [draftManualUnavailable, setDraftManualUnavailable] = useState(false);

  const filtered = useMemo(() => {
    return risks.filter((r) => {
      if (severityFilter !== 'All' && r.severity !== severityFilter) return false;
      const rev = riskReviews[r.id];
      if (reviewFilter === 'pending' && rev?.reviewed) return false;
      if (reviewFilter === 'reviewed' && !rev?.reviewed) return false;
      return true;
    });
  }, [risks, severityFilter, reviewFilter, riskReviews]);

  if (sortedReturns.length === 0) {
    return (
      <div className="border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
        Upload taxpayer returns to generate preliminary compliance risk indicators.
      </div>
    );
  }

  const startEdit = (r: RiskFlag) => {
    const existing = riskReviews[r.id];
    setEditingId(r.id);
    setDraftComment(existing?.comment || '');
    setDraftAction(existing?.actionTaken || '');
    setDraftDocuments(existing?.documentsRequested || '');
    setDraftTaxpayerExplanation(existing?.taxpayerExplanation || '');
    setDraftConclusion(existing?.officerConclusion || '');
    setDraftManualLabel(existing?.manualEntryLabel || '');
    setDraftManualValue(existing?.manualEntryValue === null || existing?.manualEntryValue === undefined ? '' : String(existing.manualEntryValue));
    setDraftManualSource(existing?.manualEntrySourceReference || '');
    setDraftManualNote(existing?.manualEntryNote || '');
    setDraftManualUnavailable(existing?.manualEntryStatus === 'confirmed_unavailable');
  };

  return (
    <div className="space-y-4">
      <div className="border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
        <span className="font-semibold text-slate-900">Officer Findings Register:</span>{' '}
        Automated risk indicators are preliminary examination leads. Record evidence requested, taxpayer explanations, officer conclusions and follow-up actions before closing an issue.
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium text-slate-600">Severity:</span>
          {(['All', 'High', 'Medium', 'Low', 'Info'] as const).map((sev) => (
            <button
              key={sev}
              type="button"
              onClick={() => setSeverityFilter(sev)}
              className={`rounded border px-2.5 py-1 font-medium whitespace-nowrap ${
                severityFilter === sev
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {sev}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="font-medium text-slate-600">Review Status:</span>
          <select
            value={reviewFilter}
            onChange={(e) => setReviewFilter(e.target.value as 'all' | 'pending' | 'reviewed')}
            className="rounded border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-900"
          >
            <option value="all">All Indicators ({risks.length})</option>
            <option value="pending">Pending Review</option>
            <option value="reviewed">Reviewed</option>
          </select>
        </div>
      </div>

      <div className="space-y-3">
        {filtered.map((r) => {
          const rev = riskReviews[r.id];
          const isEditing = editingId === r.id;
          const sevColor =
            r.severity === 'High'
              ? 'text-rose-700'
              : r.severity === 'Medium'
              ? 'text-amber-700'
              : r.severity === 'Low'
              ? 'text-sky-700'
              : 'text-slate-600';

          return (
            <div key={r.id} className="border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`font-semibold ${sevColor}`}>{r.severity} Indicator</span>
                    <span className="text-slate-300">·</span>
                    <span className="font-medium text-slate-600">{r.category}</span>
                    <span className="text-slate-300">·</span>
                    <span className="font-mono text-slate-600">{r.yearsCompared}</span>
                    {rev?.reviewed && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Reviewed
                        </span>
                      </>
                    )}
                  </div>
                  <h4 className="mt-1 text-sm font-semibold text-slate-900">{r.title}</h4>
                </div>

                <div className="flex items-center gap-4 text-right font-mono-num text-xs">
                  {r.amountMovement !== null && (
                    <div>
                      <div className="text-[10px] font-sans text-slate-500">Movement (UGX)</div>
                      <div className="font-semibold text-slate-900">
                        {formatSignedUgx(r.amountMovement)}
                      </div>
                    </div>
                  )}
                  {r.percentMovement !== null && (
                    <div>
                      <div className="text-[10px] font-sans text-slate-500">Change (%)</div>
                      <div className="font-semibold text-slate-900">
                        {formatPercent(r.percentMovement)}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 text-xs md:grid-cols-3">
                <div>
                  <div className="font-medium text-slate-500">Analytical Rationale</div>
                  <p className="mt-0.5 text-slate-800">{r.reason}</p>
                </div>
                <div>
                  <div className="font-medium text-slate-500">Supporting Figures</div>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-800">
                    {displayMode === 'detailed'
                      ? r.supportingFigures
                      : cleanTechLabels(r.supportingFigures)}
                  </p>
                </div>
                <div>
                  <div className="font-medium text-slate-500">Suggested Officer Verification</div>
                  <p className="mt-0.5 text-slate-800">{r.suggestedVerification}</p>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <div className="text-xs text-slate-600">
                  {rev?.comment || rev?.actionTaken || rev?.documentsRequested || rev?.taxpayerExplanation || rev?.officerConclusion ? (
                    <span>
                      <strong className="text-slate-800">Officer Note:</strong>{' '}
                      {rev.comment || 'No comment'}{' '}
                      {rev.documentsRequested ? `| Documents requested: ${rev.documentsRequested}` : ''}
                      {rev.taxpayerExplanation ? `| Taxpayer response: ${rev.taxpayerExplanation}` : ''}
                      {rev.officerConclusion ? `| Officer conclusion: ${rev.officerConclusion}` : ''}
                      {rev.actionTaken ? `| Action: ${rev.actionTaken}` : ''}
                      {rev.manualEntryLabel ? `| Manual entry: ${rev.manualEntryLabel} — ${rev.manualEntryStatus === 'confirmed_unavailable' ? 'Confirmed unavailable' : (rev.manualEntryValue === null || rev.manualEntryValue === undefined ? 'Value not entered' : `UGX ${formatUgx(rev.manualEntryValue)}`)}` : ''}
                    </span>
                  ) : (
                    <span className="text-slate-400">No officer review notes recorded yet.</span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onSaveReview({
                        riskId: r.id,
                        reviewed: !rev?.reviewed,
                        comment: rev?.comment || '',
                        actionTaken: rev?.actionTaken || '',
                        documentsRequested: rev?.documentsRequested || '',
                        taxpayerExplanation: rev?.taxpayerExplanation || '',
                        officerConclusion: rev?.officerConclusion || '',
                        manualEntryLabel: rev?.manualEntryLabel,
                        manualEntryValue: rev?.manualEntryValue,
                        manualEntryStatus: rev?.manualEntryStatus,
                        manualEntrySourceReference: rev?.manualEntrySourceReference,
                        manualEntryNote: rev?.manualEntryNote,
                        reviewedAt: new Date().toISOString(),
                      })
                    }
                    className={`rounded border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                      rev?.reviewed
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {rev?.reviewed ? 'Marked Reviewed' : 'Mark as Reviewed'}
                  </button>
                  <button
                    type="button"
                    onClick={() => (isEditing ? setEditingId(null) : startEdit(r))}
                    className="rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    {isEditing ? 'Cancel' : 'Add Note / Action'}
                  </button>
                </div>
              </div>

              {isEditing && (
                <div className="mt-3 space-y-3 border-t border-slate-200 bg-slate-50 p-3">
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Officer Verification Comment</label>
                      <textarea rows={2} value={draftComment} onChange={(e) => setDraftComment(e.target.value)} placeholder="Record the checks performed and evidence examined." className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Documents / Information Requested</label>
                      <textarea rows={2} value={draftDocuments} onChange={(e) => setDraftDocuments(e.target.value)} placeholder="List the schedules, invoices, contracts or explanations requested." className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Taxpayer Explanation / Response</label>
                      <textarea rows={2} value={draftTaxpayerExplanation} onChange={(e) => setDraftTaxpayerExplanation(e.target.value)} placeholder="Summarise the taxpayer's response and any evidence provided." className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Officer Conclusion</label>
                      <textarea rows={2} value={draftConclusion} onChange={(e) => setDraftConclusion(e.target.value)} placeholder="State whether the issue is resolved, remains open, or requires further verification." className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Action Taken / Next Action</label>
                      <textarea rows={2} value={draftAction} onChange={(e) => setDraftAction(e.target.value)} placeholder="Record the action taken, referral or proposed follow-up." className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900" />
                    </div>
                  </div>
                  <div className="border border-slate-200 bg-white p-3 space-y-3">
                    <div>
                      <h5 className="text-xs font-semibold text-slate-900">Manual data completion</h5>
                      <p className="mt-1 text-[11px] text-slate-500">Use this when the examination information or supporting figure is missing, incomplete or requires manual verification. The entry is identified as officer-provided and does not overwrite the imported source.</p>
                    </div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <label className="block text-xs font-medium text-slate-700">Data item / figure description
                        <input value={draftManualLabel} onChange={(e) => setDraftManualLabel(e.target.value)} placeholder="e.g. Verified sales per sales ledger" className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
                      </label>
                      {!draftManualUnavailable && <label className="block text-xs font-medium text-slate-700">Verified amount (UGX)
                        <input value={draftManualValue} onChange={(e) => setDraftManualValue(e.target.value)} inputMode="decimal" placeholder="Enter verified amount" className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs font-mono-num" />
                      </label>}
                      <label className="block text-xs font-medium text-slate-700">Source / document reference
                        <input value={draftManualSource} onChange={(e) => setDraftManualSource(e.target.value)} placeholder="Ledger, invoice schedule, bank statement, etc." className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
                      </label>
                      <label className="block text-xs font-medium text-slate-700">Officer basis / note
                        <textarea rows={2} value={draftManualNote} onChange={(e) => setDraftManualNote(e.target.value)} placeholder="Explain how the value was verified or why it is unavailable." className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
                      </label>
                    </div>
                    <label className="flex items-start gap-2 text-xs text-slate-700">
                      <input type="checkbox" checked={draftManualUnavailable} onChange={(e) => setDraftManualUnavailable(e.target.checked)} className="mt-0.5 h-3.5 w-3.5" />
                      <span>Reviewed and confirmed unavailable. This records the review outcome and does not substitute zero.</span>
                    </label>
                  </div>
                  <div className="flex justify-end">
                    <button type="button" onClick={() => {
                      onSaveReview({
                        riskId: r.id,
                        reviewed: true,
                        comment: draftComment.trim(),
                        actionTaken: draftAction.trim(),
                        documentsRequested: draftDocuments.trim(),
                        taxpayerExplanation: draftTaxpayerExplanation.trim(),
                        officerConclusion: draftConclusion.trim(),
                        manualEntryLabel: draftManualLabel.trim() || undefined,
                        manualEntryValue: draftManualUnavailable ? null : (draftManualValue.trim() === '' ? undefined : Number(draftManualValue.replace(/,/g, ''))),
                        manualEntryStatus: draftManualUnavailable ? 'confirmed_unavailable' : (draftManualValue.trim() !== '' ? 'entered' : undefined),
                        manualEntrySourceReference: draftManualSource.trim() || undefined,
                        manualEntryNote: draftManualNote.trim() || undefined,
                        reviewedAt: new Date().toISOString(),
                      });
                      setEditingId(null);
                    }} className="inline-flex items-center gap-1 rounded bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap">
                      <Save className="h-3.5 w-3.5" /> Save Examination Note
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
            No risk indicators match the selected filters.
          </div>
        )}
      </div>
    </div>
  );
};

export const ReconciliationView: React.FC<{
  checks: ReconciliationCheck[];
  sortedReturns?: ParsedReturn[];
  cashFlows?: CashFlowStatement[];
  displayMode?: DisplayMode;
  onOpenExternalUpload?: () => void;
}> = ({ checks, sortedReturns = [], cashFlows = [], displayMode = 'clean', onOpenExternalUpload }) => {
  const [statusFilter, setStatusFilter] = useState<'All' | StandardCheckStatus>('All');

  const pivotedRows = useMemo(
    () => buildPivotedReconciliationRows(sortedReturns, checks, cashFlows),
    [sortedReturns, checks, cashFlows]
  );

  const counts = useMemo(() => {
    const res: Record<StandardCheckStatus, number> = {
      PASS: 0,
      REVIEW: 0,
      FAILED: 0,
      'INSUFFICIENT DATA': 0,
      'NOT APPLICABLE': 0,
    };
    for (const row of pivotedRows) {
      for (const cell of Object.values(row.cellsByReturnId)) {
        res[cell.status] = (res[cell.status] || 0) + 1;
      }
    }
    return res;
  }, [pivotedRows]);

  const filteredRows = useMemo(() => {
    if (statusFilter === 'All') return pivotedRows;
    return pivotedRows.filter((row) =>
      Object.values(row.cellsByReturnId).some((c) => c.status === statusFilter)
    );
  }, [pivotedRows, statusFilter]);

  if (sortedReturns.length === 0 || pivotedRows.length === 0) {
    return (
      <div className="border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
        Upload returns to execute automated reconciliation and data-quality validation checks.
      </div>
    );
  }

  const renderStatusCell = (status: StandardCheckStatus, displayText: string, note: string) => {
    const Icon =
      status === 'PASS'
        ? CheckCircle2
        : status === 'FAILED'
        ? AlertCircle
        : status === 'REVIEW' || status === 'INSUFFICIENT DATA'
        ? AlertTriangle
        : Info;
    const tone =
      status === 'PASS'
        ? 'text-emerald-700'
        : status === 'FAILED'
        ? 'text-rose-700'
        : status === 'REVIEW' || status === 'INSUFFICIENT DATA'
        ? 'text-amber-700'
        : 'text-slate-500';
    const subNote = displayMode === 'detailed' ? note : cleanTechLabels(note);

    return (
      <div>
        <span className={`inline-flex items-center gap-1.5 font-semibold ${tone}`}>
          <Icon className="h-3.5 w-3.5 shrink-0" />
          {displayText}
        </span>
        {displayMode === 'detailed' && subNote && (
          <div className="mt-0.5 text-[11px] text-slate-500">{subNote}</div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="border border-slate-200 bg-white p-3.5">
          <div className="text-xs text-slate-500">Reconciliation Checks</div>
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
          <div className="text-xs text-amber-700">REVIEW / INSUFFICIENT DATA</div>
          <div className="mt-1 font-mono-num text-xl font-semibold text-amber-700">
            {counts.REVIEW + counts['INSUFFICIENT DATA']}
          </div>
        </div>
        <div className="border border-slate-200 bg-white p-3.5">
          <div className="text-xs text-rose-700">FAILED</div>
          <div className="mt-1 font-mono-num text-xl font-semibold text-rose-700">
            {counts.FAILED}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border border-slate-200 bg-white px-4 py-2.5 text-xs">
        <div className="flex flex-wrap gap-2">
          {(['All', 'FAILED', 'REVIEW', 'PASS', 'INSUFFICIENT DATA'] as const).map((st) => (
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
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-slate-500">
            Reported figures are never altered automatically to force reconciliation.
          </span>
          {onOpenExternalUpload && (
            <button
              type="button"
              onClick={onOpenExternalUpload}
              className="rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              Upload VAT / EFRIS / IFMIS / WHT →
            </button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto border border-slate-200 bg-white">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-900 text-white">
              <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Category</th>
              <th className="sticky left-0 z-10 min-w-[260px] bg-slate-900 px-3 py-2.5 font-semibold">
                Reconciliation Check & Formula
              </th>
              {sortedReturns.map((ret) => {
                const days = getPeriodDurationDays(ret.metadata.periodFrom, ret.metadata.periodTo);
                const isShort = days !== null && days < 330;
                return (
                  <th
                    key={ret.id}
                    className="min-w-[210px] px-3 py-2.5 font-semibold whitespace-nowrap"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>{ret.metadata.financialYear}</span>
                      {isShort && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">
                          Short ({days}d)
                        </span>
                      )}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredRows.map((row) => (
              <tr key={row.canonicalKey} className="align-top hover:bg-slate-50/70">
                <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{row.category}</td>
                <td className="sticky left-0 z-10 bg-white px-3 py-2.5">
                  <div className="font-semibold text-slate-900">{row.checkName}</div>
                  <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                    {row.expectedFormula}
                  </div>
                </td>
                {sortedReturns.map((ret) => {
                  const cell = row.cellsByReturnId[ret.id];
                  if (!cell) {
                    return (
                      <td key={ret.id} className="px-3 py-2.5 text-slate-400">
                        NOT APPLICABLE
                      </td>
                    );
                  }
                  const bgTone =
                    cell.status === 'FAILED'
                      ? 'bg-rose-50/60'
                      : cell.status === 'PASS'
                      ? 'bg-emerald-50/40'
                      : cell.status === 'REVIEW' || cell.status === 'INSUFFICIENT DATA'
                      ? 'bg-amber-50/40'
                      : 'bg-slate-50/40';
                  return (
                    <td key={ret.id} className={`px-3 py-2.5 ${bgTone}`}>
                      {renderStatusCell(cell.status, cell.displayText, cell.note)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
