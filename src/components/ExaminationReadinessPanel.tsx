import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, ClipboardCheck } from 'lucide-react';
import type { TaxpayerExaminationProfile, ReadinessItemStatus, TaxpayerWorkspace } from '../types/ura';
import { buildExaminationReadiness, EXAMINATION_READINESS_ITEMS } from '../engine/examinationReadiness';

interface Props {
  workspace: TaxpayerWorkspace;
  onSave: (profile: TaxpayerExaminationProfile) => void;
}

const emptyProfile: TaxpayerExaminationProfile = {
  returnHistory: '',
  businessCommencementDate: '',
  taxRegistrationDate: '',
  registeredObligations: '',
  officerNotes: '',
  checklist: {},
};

const statusOptions: Array<{ value: ReadinessItemStatus; label: string }> = [
  { value: 'not_assessed', label: 'Not yet assessed' },
  { value: 'available', label: 'Available / verified' },
  { value: 'manual_entry_required', label: 'Manual entry / follow-up required' },
  { value: 'not_applicable', label: 'Not applicable' },
  { value: 'confirmed_unavailable', label: 'Checked — confirmed unavailable' },
];

export const ExaminationReadinessPanel: React.FC<Props> = ({ workspace, onSave }) => {
  const [profile, setProfile] = useState<TaxpayerExaminationProfile>(workspace.examinationProfile || emptyProfile);
  useEffect(() => setProfile(workspace.examinationProfile || emptyProfile), [workspace.id, workspace.examinationProfile]);
  const readiness = buildExaminationReadiness({ ...workspace, examinationProfile: profile });
  const updateItem = (id: string, patch: Partial<{ status: ReadinessItemStatus; note: string }>) => {
    setProfile((current) => ({
      ...current,
      checklist: {
        ...current.checklist,
        [id]: { status: current.checklist[id]?.status || 'not_assessed', note: current.checklist[id]?.note || '', ...patch },
      },
    }));
  };
  const statusStyle = readiness.status === 'Ready for examination' ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
    : readiness.status === 'Ready with limitations' ? 'border-amber-200 bg-amber-50 text-amber-900'
      : 'border-rose-200 bg-rose-50 text-rose-900';

  return (
    <section className="border border-slate-200 bg-white">
      <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900"><ClipboardCheck className="h-4 w-4" /> Taxpayer Profile & Examination Readiness</div>
        <p className="mt-1 text-xs text-slate-600">Complete this baseline before interpreting missing history as a compliance failure. Select Not applicable only where the taxpayer's registration, obligations and period support that conclusion.</p>
      </div>
      <div className="space-y-4 p-4">
        <div className={`flex items-start gap-2 border p-3 text-xs ${statusStyle}`}>
          {readiness.status === 'Ready for examination' ? <CheckCircle2 className="mt-0.5 h-4 w-4" /> : <AlertCircle className="mt-0.5 h-4 w-4" />}
          <div><div className="font-semibold">{readiness.status}</div><div className="mt-0.5">Checklist assessed: {readiness.assessedItems}/{EXAMINATION_READINESS_ITEMS.length} · Follow-up required: {readiness.outstandingItems} · Confirmed unavailable: {readiness.unavailableItems}</div></div>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <label className="text-xs font-medium text-slate-700">Return history classification
            <select value={profile.returnHistory} onChange={(e) => setProfile((p) => ({ ...p, returnHistory: e.target.value as TaxpayerExaminationProfile['returnHistory'] }))} className="mt-1 w-full rounded border border-slate-300 bg-white px-3 py-2">
              <option value="">Select after verification</option>
              <option value="first_return_ever">First return ever — business commenced in this period</option>
              <option value="first_return_available">First return supplied — earlier returns/history may exist</option>
              <option value="snapshot_initial_year">Initial year in this examination snapshot — no prior year supplied</option>
              <option value="continuing">Continuing taxpayer — prior returns expected</option>
            </select>
          </label>
          <label className="text-xs font-medium text-slate-700">Business commencement date
            <input type="date" value={profile.businessCommencementDate} onChange={(e) => setProfile((p) => ({ ...p, businessCommencementDate: e.target.value }))} className="mt-1 w-full rounded border border-slate-300 px-3 py-2" />
          </label>
          <label className="text-xs font-medium text-slate-700">Tax registration / effective date
            <input type="date" value={profile.taxRegistrationDate} onChange={(e) => setProfile((p) => ({ ...p, taxRegistrationDate: e.target.value }))} className="mt-1 w-full rounded border border-slate-300 px-3 py-2" />
          </label>
          <label className="text-xs font-medium text-slate-700">Registered tax obligations
            <input value={profile.registeredObligations} onChange={(e) => setProfile((p) => ({ ...p, registeredObligations: e.target.value }))} placeholder="e.g. Income Tax, VAT, PAYE" className="mt-1 w-full rounded border border-slate-300 px-3 py-2" />
          </label>
        </div>
        {profile.returnHistory === 'first_return_ever' && (
          <div className="border-l-2 border-sky-500 bg-sky-50 p-3 text-xs text-sky-900">
            This return will be treated as the baseline period. Prior-year growth comparisons and brought-forward checks must be marked not applicable only where there truly was no earlier business period. Opening balances still require commencement evidence where applicable.
          </div>
        )}
        {profile.returnHistory === 'first_return_available' && (
          <div className="border-l-2 border-amber-500 bg-amber-50 p-3 text-xs text-amber-900">
            Earlier returns may exist outside the uploaded set. Do not infer that the taxpayer commenced operations in the first supplied year; request or document the unavailable history.
          </div>
        )}
        {profile.returnHistory === 'snapshot_initial_year' && (
          <div className="border-l-2 border-sky-500 bg-sky-50 p-3 text-xs text-sky-900">
            The earliest uploaded return is the baseline for this examination only. Prior-year comparative movements and opening-to-prior-closing checks are outside the uploaded scope and will be shown as not applicable for this baseline. This selection does not establish the taxpayer’s actual commencement date or make opening balances nil.
          </div>
        )}
        <div>
          <div className="mb-2 text-xs font-semibold text-slate-800">Evidence availability checklist</div>
          <div className="space-y-3">
            {EXAMINATION_READINESS_ITEMS.map((item) => (
              <div key={item.id} className="grid grid-cols-1 gap-2 border-t border-slate-100 pt-3 md:grid-cols-[minmax(0,1fr)_250px]">
                <div><div className="text-xs font-medium text-slate-800">{item.label}</div><div className="mt-0.5 text-[11px] text-slate-500">{item.guidance}</div></div>
                <div>
                  <select aria-label={`${item.label} status`} value={profile.checklist[item.id]?.status || 'not_assessed'} onChange={(e) => updateItem(item.id, { status: e.target.value as ReadinessItemStatus })} className="w-full rounded border border-slate-300 bg-white px-2.5 py-2 text-xs">
                    {statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                  <input aria-label={`${item.label} note`} value={profile.checklist[item.id]?.note || ''} onChange={(e) => updateItem(item.id, { note: e.target.value })} placeholder="Required: source reference, N/A reason or unavailability basis" className="mt-1 w-full rounded border border-slate-200 px-2.5 py-1.5 text-[11px]" />
                </div>
              </div>
            ))}
          </div>
        </div>
        <label className="block text-xs font-medium text-slate-700">Officer's profile verification notes
          <textarea value={profile.officerNotes} onChange={(e) => setProfile((p) => ({ ...p, officerNotes: e.target.value }))} rows={2} className="mt-1 w-full rounded border border-slate-300 px-3 py-2" placeholder="Record how commencement, registration and return history were verified." />
        </label>
        {readiness.missingProfileDetails.length > 0 && <p className="text-xs text-rose-700">Required profile details outstanding: {readiness.missingProfileDetails.join(', ')}.</p>}
        {readiness.missingEvidenceNotes.length > 0 && <p className="text-xs text-rose-700">Add a source reference or reason for: {readiness.missingEvidenceNotes.join('; ')}.</p>}
        <div className="flex justify-end"><button type="button" onClick={() => onSave(profile)} className="rounded bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800">Save examination profile</button></div>
      </div>
    </section>
  );
};
