import React from 'react';
import { Download, FileText } from 'lucide-react';
import type {
  AuditLogEntry,
  OpeningClosingCheck,
  ParsedReturn,
  ReconciliationCheck,
  RiskFlag,
  RiskReviewState,
  TaxpayerWorkspace,
  TaxpayerExaminationProfile,
} from '../types/ura';
import { formatUgx } from '../engine/comparativeEngine';
import { buildExternalVarianceAnalysis } from '../engine/riskAndValidationEngine';
import { buildTaxRiskRegister } from '../engine/riskRegisterEngine';
import { buildExaminationReadiness } from '../engine/examinationReadiness';

interface ExaminationReportViewProps {
  workspace: TaxpayerWorkspace | null;
  sortedReturns: ParsedReturn[];
  risks: RiskFlag[];
  riskReviews: Record<string, RiskReviewState>;
  reconChecks: ReconciliationCheck[];
  openingClosingChecks: OpeningClosingCheck[];
  auditLog: AuditLogEntry[];
  examinationProfile?: TaxpayerExaminationProfile;
}

const money = (value: number | null | undefined) =>
  value === null || value === undefined || !Number.isFinite(value) ? 'Not available' : `UGX ${formatUgx(value)}`;

const sourceLabel = (sourceType: string) => ({
  vat_return: 'VAT return',
  efris_sales: 'EFRIS sales',
  efris_purchases: 'EFRIS purchases',
  ifmis: 'IFMIS',
  wht_sales: 'WHT third-party sales',
  wht_purchases: 'WHT supplier payments',
}[sourceType] || sourceType);

export const ExaminationReportView: React.FC<ExaminationReportViewProps> = ({
  workspace,
  sortedReturns,
  risks,
  riskReviews,
  reconChecks,
  openingClosingChecks,
  auditLog,
  examinationProfile,
}) => {
  if (!workspace) {
    return <div className="border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">Load a taxpayer return before preparing an examination report.</div>;
  }

  const readiness = buildExaminationReadiness({ ...workspace, examinationProfile: examinationProfile || workspace.examinationProfile });
  const reviewedCount = risks.filter((risk) => riskReviews[risk.id]?.reviewed).length;
  const pendingCount = risks.length - reviewedCount;
  const failedCount = reconChecks.filter((check) => check.status === 'Failed').length;
  const manualCount = reconChecks.filter((check) => check.status === 'Requires manual review').length;
  const unresolvedContinuity = openingClosingChecks.filter((check) => check.status !== 'Passed').length;
  const generatedAt = new Date().toLocaleString();
  const externalComparisons = buildExternalVarianceAnalysis(sortedReturns, workspace.externalRecords || []);
  const riskRegister = buildTaxRiskRegister(risks, sortedReturns, workspace.externalRecords || [], riskReviews);

  return (
    <div className="space-y-5">
      <div className="print:hidden flex flex-wrap items-center justify-between gap-3 border border-slate-200 bg-white p-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Examination Working Paper Report</h2>
          <p className="mt-1 text-xs text-slate-600">A consolidated, printable record of analytical leads, reconciliation exceptions, officer review and source documents.</p>
        </div>
        <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800">
          <Download className="h-4 w-4" /> Print / Save as PDF
        </button>
      </div>

      <article className="examination-report space-y-6 border border-slate-200 bg-white p-5 text-slate-900 shadow-sm print:border-0 print:p-0 print:shadow-none">
        <header className="border-b-2 border-slate-900 pb-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">Uganda Revenue Authority · Domestic Taxes</div>
              <h1 className="mt-2 text-xl font-bold">Return Examination Working Paper</h1>
              <p className="mt-1 text-xs text-slate-600">Analytical review and officer examination record</p>
            </div>
            <FileText className="h-8 w-8 text-slate-400 print:hidden" />
          </div>
          <div className="mt-5 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
            <div><div className="text-[10px] uppercase text-slate-500">Taxpayer name</div><div className="mt-0.5 font-semibold">{workspace.name || 'Not available'}</div></div>
            <div><div className="text-[10px] uppercase text-slate-500">TIN</div><div className="mt-0.5 font-semibold">{workspace.tin || 'Not available'}</div></div>
            <div><div className="text-[10px] uppercase text-slate-500">Trade name / entity type</div><div className="mt-0.5 font-semibold">{[workspace.tradeName, workspace.entityType].filter(Boolean).join(' · ') || 'Not available'}</div></div>
            <div><div className="text-[10px] uppercase text-slate-500">Financial years covered</div><div className="mt-0.5 font-semibold">{sortedReturns.map((ret) => ret.metadata.financialYear).join(', ') || 'Not available'}</div></div>
            <div><div className="text-[10px] uppercase text-slate-500">Returns in workspace</div><div className="mt-0.5 font-semibold">{sortedReturns.length}</div></div>
            <div><div className="text-[10px] uppercase text-slate-500">Report generated</div><div className="mt-0.5 font-semibold">{generatedAt}</div></div>
          </div>
        </header>

        <section>
          <h2 className="text-sm font-bold">1. Examination overview</h2>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {[
              ['Analytical indicators', risks.length],
              ['Officer reviewed', reviewedCount],
              ['Pending review', pendingCount],
              ['Failed checks', failedCount],
              ['Manual review checks', manualCount],
            ].map(([label, value]) => (
              <div key={label} className="border border-slate-200 p-3">
                <div className="text-[10px] text-slate-500">{label}</div>
                <div className="mt-1 text-lg font-bold tabular-nums">{value}</div>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-slate-600">Opening/closing continuity items requiring attention: {unresolvedContinuity}. Counts describe the current workspace and do not represent assessments or confirmed tax losses.</p>
        </section>

        <section>
          <h2 className="text-sm font-bold">1A. Taxpayer baseline and information readiness</h2>
          <div className="mt-2 border border-slate-300 p-3 text-[11px]">
            <div><strong>Readiness:</strong> {readiness.status}</div>
            <div className="mt-1"><strong>Return history:</strong> {readiness.classificationLabel}</div>
            <div className="mt-1"><strong>Business commencement:</strong> {examinationProfile?.businessCommencementDate || 'Not recorded'} · <strong>Tax registration effective date:</strong> {examinationProfile?.taxRegistrationDate || 'Not recorded'}</div>
            <div className="mt-1"><strong>Registered obligations:</strong> {examinationProfile?.registeredObligations || 'Not recorded'}</div>
            {readiness.firstReturnBaseline && <p className="mt-2 border-l-2 border-sky-500 bg-sky-50 p-2 text-sky-900"><strong>Baseline treatment:</strong> This is recorded as the taxpayer's first return ever. Prior-period growth comparisons and brought-forward checks are not applicable where no earlier business period existed. Current-period declarations remain subject to normal examination. Opening balances must still be supported where applicable.</p>}
            {examinationProfile?.returnHistory === 'first_return_available' && <p className="mt-2 border-l-2 border-amber-500 bg-amber-50 p-2 text-amber-900">This is the first return supplied to the workspace, not necessarily the taxpayer's first return. Earlier return history should be obtained or its unavailability documented.</p>}
            <div className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2">
              {readiness.items.map((item) => <div key={item.id}><strong>{item.label}:</strong> {item.status.replace(/_/g, ' ')}{item.note ? ` — ${item.note}` : ''}</div>)}
            </div>
            {readiness.missingProfileDetails.length > 0 && <p className="mt-2 text-rose-700"><strong>Profile information missing:</strong> {readiness.missingProfileDetails.join(', ')}</p>}
            {readiness.missingEvidenceNotes.length > 0 && <p className="mt-2 text-rose-700"><strong>Evidence basis not recorded for:</strong> {readiness.missingEvidenceNotes.join('; ')}</p>}
            {readiness.outstandingItems > 0 && <p className="mt-2 text-rose-700"><strong>Outstanding information items:</strong> {readiness.outstandingItems}. Conclusions dependent on these items should remain incomplete or subject to follow-up.</p>}
            {readiness.unavailableItems > 0 && <p className="mt-2 text-amber-800"><strong>Confirmed unavailable:</strong> {readiness.unavailableItems} item(s). These are limitations, not zero values or automatic compliance failures.</p>}
            {examinationProfile?.officerNotes && <p className="mt-2"><strong>Officer verification notes:</strong> {examinationProfile.officerNotes}</p>}
          </div>
        </section>

        <section>
          <h2 className="text-sm font-bold">1B. Extraction quality and source mapping</h2>
          <div className="mt-2 space-y-2 border border-slate-300 p-3 text-[11px]">
            {sortedReturns.map((ret) => {
              const missing = ret.orderedFields.filter((field) => field.status === 'not_extracted');
              const blank = ret.orderedFields.filter((field) => field.status === 'blank');
              const additional = ret.orderedFields.filter((field) => field.subsection.toLowerCase().includes('additional') && field.value !== null);
              return (
                <div key={ret.id} className="border-b border-slate-200 pb-2 last:border-0 last:pb-0">
                  <div><strong>FY {ret.metadata.financialYear} — {ret.fileName}</strong></div>
                  <div>Fields not matched: {missing.length} · Source fields blank: {blank.length} · Additional extracted values requiring mapping review: {additional.length}</div>
                  {ret.extractionWarnings.map((warning, index) => <p key={index} className="mt-1 text-amber-800">{warning}</p>)}
                  {additional.length > 0 && <p className="mt-1"><strong>Additional values:</strong> {additional.slice(0, 10).map((field) => `${field.label} [${field.sourceId}]`).join('; ')}</p>}
                </div>
              );
            })}
            <p className="text-slate-600">A value not matched to a standard field is not automatically included in a tax calculation. Confirm its account mapping and source before relying on it.</p>
          </div>
        </section>

        <section>
          <h2 className="text-sm font-bold">2. Findings and officer review</h2>
          {risks.length === 0 ? <p className="mt-2 text-xs text-slate-500">No analytical indicators were generated from the currently loaded returns and third-party data.</p> : (
            <div className="mt-2 space-y-3">
              {risks.map((risk, index) => {
                const review = riskReviews[risk.id];
                return (
                  <div key={risk.id} className="break-inside-avoid border border-slate-300 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div><div className="text-[10px] font-semibold uppercase text-slate-500">Finding {index + 1} · {risk.severity} · {risk.category}</div><h3 className="mt-0.5 text-xs font-bold">{risk.title}</h3></div>
                      <div className="text-[10px] font-semibold">{review?.reviewed ? 'OFFICER REVIEWED' : 'PENDING OFFICER REVIEW'}</div>
                    </div>
                    <div className="mt-2 grid grid-cols-1 gap-2 text-[11px] sm:grid-cols-2">
                      <div><span className="font-semibold">Period:</span> {risk.yearsCompared}</div>
                      <div><span className="font-semibold">Movement:</span> {money(risk.amountMovement)}{risk.percentMovement !== null ? ` · ${risk.percentMovement}%` : ''}</div>
                      <div className="sm:col-span-2"><span className="font-semibold">Analytical rationale:</span> {risk.reason}</div>
                      <div className="sm:col-span-2"><span className="font-semibold">Supporting figures:</span> {risk.supportingFigures}</div>
                      <div className="sm:col-span-2"><span className="font-semibold">Suggested verification:</span> {risk.suggestedVerification}</div>
                    </div>
                    <div className="mt-2 border-t border-dashed border-slate-300 pt-2 text-[11px]">
                      <div><span className="font-semibold">Officer verification:</span> {review?.comment || 'Not recorded'}</div>
                      <div className="mt-1"><span className="font-semibold">Documents / information requested:</span> {review?.documentsRequested || 'Not recorded'}</div>
                      <div className="mt-1"><span className="font-semibold">Taxpayer explanation:</span> {review?.taxpayerExplanation || 'Not recorded'}</div>
                      <div className="mt-1"><span className="font-semibold">Officer conclusion:</span> {review?.officerConclusion || 'Not recorded'}</div>
                      <div className="mt-1"><span className="font-semibold">Action / follow-up:</span> {review?.actionTaken || 'Not recorded'}</div>
                      {review?.manualEntryLabel && <div className="mt-1"><span className="font-semibold">Manual examination data:</span> {review.manualEntryLabel} — {review.manualEntryStatus === 'confirmed_unavailable' ? 'Reviewed and confirmed unavailable (not zero)' : (review.manualEntryValue === null || review.manualEntryValue === undefined ? 'No value entered' : money(review.manualEntryValue))}. <span className="font-semibold">Source:</span> {review.manualEntrySourceReference || 'Not specified'}. <span className="font-semibold">Officer basis:</span> {review.manualEntryNote || 'Not recorded'}</div>}
                      {review?.reviewedAt && <div className="mt-1 text-slate-500">Review timestamp: {new Date(review.reviewedAt).toLocaleString()}</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section>
          <h2 className="text-sm font-bold">2A. Central tax risk register and evidence plan</h2>
          <p className="mt-1 text-[10px] text-slate-600">Each entry consolidates the analytical indicator, available source references, suggested supporting documents and recorded officer disposition. References show which uploaded records were available to the review; they are not proof of an adjustment.</p>
          {riskRegister.length === 0 ? <p className="mt-2 text-xs text-slate-500">No risk register entries are available.</p> : (
            <div className="mt-2 space-y-3">
              {riskRegister.map((entry) => (
                <div key={entry.id} className="break-inside-avoid border border-slate-300 p-3 text-[10px]">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div><div className="font-semibold uppercase text-slate-500">Priority {entry.priorityRank} · {entry.severity} · {entry.category} · {entry.financialYear}</div><h3 className="mt-0.5 text-xs font-bold">{entry.title}</h3></div>
                    <div className="font-semibold">{entry.status}</div>
                  </div>
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div><strong>Amount in issue / movement:</strong> {money(entry.variance)}{entry.variancePercent !== null ? ` · ${entry.variancePercent}%` : ''}</div>
                    <div><strong>Evidence basis:</strong> {entry.evidenceBasis}</div>
                    <div className="sm:col-span-2"><strong>Priority basis:</strong> {entry.priorityBasis}</div>
                    <div><strong>Evidence value:</strong> Not separately quantified</div>
                    <div className="sm:col-span-2"><strong>Rationale:</strong> {entry.rationale}</div>
                    <div><strong>Suggested documents:</strong><ul className="mt-1 list-disc pl-4">{entry.suggestedDocuments.map((document) => <li key={document}>{document}</li>)}</ul></div>
                    <div><strong>Available source references:</strong>{entry.evidenceReferences.length ? <ul className="mt-1 list-disc pl-4">{entry.evidenceReferences.map((reference) => <li key={reference}>{reference}</li>)}</ul> : <div className="mt-1 text-slate-500">No matching source reference identified in the current workspace.</div>}</div>
                    <div className="sm:col-span-2 border-t border-dashed border-slate-300 pt-2"><strong>Officer conclusion:</strong> {entry.officerConclusion || 'Not recorded'} <span className="ml-3"><strong>Action:</strong> {entry.officerAction || 'Not recorded'}</span></div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section>
          <h2 className="text-sm font-bold">3. Reconciliation and validation exceptions</h2>
          {reconChecks.length === 0 ? <p className="mt-2 text-xs text-slate-500">No reconciliation checks are available.</p> : (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full border-collapse text-left text-[10px]">
                <thead><tr className="border-b border-slate-400 bg-slate-100"><th className="p-2">Period / area</th><th className="p-2">Check</th><th className="p-2">Status</th><th className="p-2">Compared figures</th><th className="p-2">Variance / details</th></tr></thead>
                <tbody>
                  {reconChecks.map((check) => (
                    <tr key={check.id} className="break-inside-avoid border-b border-slate-200 align-top">
                      <td className="p-2">{check.financialYear}<div className="text-slate-500">{check.category}</div></td>
                      <td className="p-2 font-semibold">{check.checkName}</td>
                      <td className="p-2">{check.status}</td>
                      <td className="p-2">{check.leftLabel}: {money(check.leftValue)}<br />{check.rightLabel}: {money(check.rightValue)}</td>
                      <td className="p-2">{money(check.difference)}<div className="mt-1 text-slate-600">{check.details}</div><div className="mt-1 text-slate-500">Basis: {check.expectedFormula}</div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section>
          <h2 className="text-sm font-bold">4. External declarations & third-party reconciliation</h2>
          <p className="mt-1 text-[10px] text-slate-600">Comparisons use the amounts and periods mapped during import. Variances are preliminary review leads; reconcile reporting periods, VAT treatment, credit notes, payment timing and tax bases before drawing conclusions.</p>
          {externalComparisons.length === 0 ? <p className="mt-2 text-xs text-slate-500">No return periods are available for external comparison.</p> : (
            <div className="mt-2 space-y-3">
              {externalComparisons.map((year) => (
                <div key={year.returnId} className="break-inside-avoid">
                  <h3 className="mb-1 text-[11px] font-bold">FY {year.financialYear}</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-[9px]">
                      <thead><tr className="border-b border-slate-400 bg-slate-100"><th className="p-1.5">Area</th><th className="p-1.5">External source</th><th className="p-1.5">Comparison baseline</th><th className="p-1.5">Baseline amount</th><th className="p-1.5">Source amount</th><th className="p-1.5">Variance</th><th className="p-1.5">Status / examination note</th></tr></thead>
                      <tbody>
                        {[...year.salesRows, ...year.expenseRows, ...year.balanceSheetAndTaxRows].map((row) => (
                          <tr key={row.id} className="border-b border-slate-200 align-top">
                            <td className="p-1.5">{row.domain}</td>
                            <td className="p-1.5 font-semibold">{row.sourceLabel}</td>
                            <td className="p-1.5">{row.returnBaselineLabel}</td>
                            <td className="p-1.5">{money(row.returnAmount)}</td>
                            <td className="p-1.5">{money(row.externalAmount)}</td>
                            <td className="p-1.5">{money(row.varianceAmount)}{row.variancePct !== null ? ` · ${row.variancePct}%` : ''}</td>
                            <td className="p-1.5"><strong>{row.status}</strong><div className="mt-0.5 text-slate-600">{row.finding}</div></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section>
          <h2 className="text-sm font-bold">5. Opening and closing balance continuity</h2>
          {openingClosingChecks.length === 0 ? <p className="mt-2 text-xs text-slate-500">No opening/closing continuity checks are available.</p> : (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full border-collapse text-left text-[10px]">
                <thead><tr className="border-b border-slate-400 bg-slate-100"><th className="p-2">Financial year</th><th className="p-2">Account</th><th className="p-2">Prior closing</th><th className="p-2">Current opening</th><th className="p-2">Difference / status</th><th className="p-2">Officer note</th></tr></thead>
                <tbody>
                  {openingClosingChecks.map((check) => (
                    <tr key={check.id} className="break-inside-avoid border-b border-slate-200 align-top">
                      <td className="p-2">{check.financialYear}</td><td className="p-2 font-semibold">{check.accountItem}</td>
                      <td className="p-2">{money(check.previousClosingBalance)}</td><td className="p-2">{money(check.currentOpeningBalance)}</td>
                      <td className="p-2">{money(check.difference)}<div>{check.status}</div></td>
                      <td className="p-2">{check.explanationAdjustment || ''} {check.reviewComments || ''}<div className="mt-1 text-slate-500">{check.basisNote}</div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section>
          <h2 className="text-sm font-bold">6. Returns and third-party evidence register</h2>
          <div className="mt-2 space-y-2">
            {sortedReturns.map((ret) => (
              <div key={ret.id} className="flex flex-wrap justify-between gap-2 border-b border-slate-200 py-2 text-[11px]">
                <div><div className="font-semibold">{ret.fileName}</div><div className="text-slate-600">Income tax return · FY {ret.metadata.financialYear} · {ret.metadata.periodFrom} to {ret.metadata.periodTo}</div></div>
                <div className="text-slate-500">{ret.orderedFields.length} extracted fields · {ret.extractionWarnings.length} extraction warning(s)</div>
              </div>
            ))}
            {(workspace.externalRecords || []).map((record) => (
              <div key={record.id} className="flex flex-wrap justify-between gap-2 border-b border-slate-200 py-2 text-[11px]">
                <div><div className="font-semibold">{record.fileName}</div><div className="text-slate-600">{sourceLabel(record.sourceType)} · FY {record.financialYear} · Coverage: {record.periodCoverage || 'Not specified'}</div></div>
                <div className="text-slate-500">{record.recordCount} record(s) · {record.uploadedAt ? new Date(record.uploadedAt).toLocaleString() : 'Upload date unavailable'}</div>
              </div>
            ))}
            {sortedReturns.length === 0 && (workspace.externalRecords || []).length === 0 && <p className="text-xs text-slate-500">No source documents are registered.</p>}
          </div>
        </section>

        <section>
          <h2 className="text-sm font-bold">7. Application audit trail</h2>
          <p className="mt-1 text-[10px] text-slate-600">Recorded application actions for this taxpayer workspace. The log supports traceability of uploads, officer review, corrections, exports and deletions; it does not replace official URA case-management records.</p>
          {auditLog.filter((entry) => entry.taxpayerTin === workspace.tin).length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">No application audit events are recorded for this taxpayer in the current session.</p>
          ) : (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full border-collapse text-left text-[10px]">
                <thead><tr className="border-b border-slate-400 bg-slate-100"><th className="p-2">Timestamp</th><th className="p-2">Action</th><th className="p-2">Financial year</th><th className="p-2">Recorded activity</th></tr></thead>
                <tbody>
                  {auditLog.filter((entry) => entry.taxpayerTin === workspace.tin).map((entry) => (
                    <tr key={entry.id} className="break-inside-avoid border-b border-slate-200 align-top">
                      <td className="p-2 whitespace-nowrap">{new Date(entry.timestamp).toLocaleString()}</td>
                      <td className="p-2">{entry.actionType.replace(/_/g, ' ')}</td>
                      <td className="p-2">{entry.financialYear || '—'}</td>
                      <td className="p-2">{entry.summary}{entry.details ? <div className="mt-0.5 text-slate-500">{entry.details}</div> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <footer className="border-t border-slate-400 pt-3 text-[10px] leading-relaxed text-slate-600">
          <strong>Examination basis and limitation:</strong> This working paper consolidates information currently loaded into the application. Automated indicators, differences and validation failures are examination leads only. They may arise from timing, classification, scope, data quality or other reconciling items. Verify source documents, taxpayer explanations and applicable tax treatment before reaching a conclusion. This report is not an assessment, a formal audit finding or a substitute for the applicable URA procedures and officer approval.
        </footer>
      </article>
      <style>{`
        @media print {
          @page { size: A4 landscape; margin: 12mm; }
          body { background: white !important; }
          .examination-report { font-size: 10px; }
          .examination-report section { break-inside: auto; }
          .examination-report table { page-break-inside: auto; }
          .examination-report tr, .examination-report .break-inside-avoid { break-inside: avoid; }
        }
      `}</style>
    </div>
  );
};
