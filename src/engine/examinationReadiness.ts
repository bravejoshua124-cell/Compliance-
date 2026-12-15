import type { TaxpayerWorkspace, ReadinessItemStatus } from '../types/ura';

export const EXAMINATION_READINESS_ITEMS = [
  { id: 'financial_statements', label: 'Current-period financial statements', guidance: 'Statement of financial position, profit or loss, cash flows and supporting schedules.' },
  { id: 'opening_balances', label: 'Opening balances and commencement records', guidance: 'Opening trial balance, asset register, bank balances, debtors, creditors and capital records, where applicable.' },
  { id: 'income_tax', label: 'Income tax return and tax computation', guidance: 'Return, computation, schedules and payment/credit support for the period.' },
  { id: 'vat', label: 'VAT returns and supporting records', guidance: 'Mark not applicable where the taxpayer was not VAT-registered or had no relevant VAT obligation.' },
  { id: 'efris', label: 'EFRIS sales and purchases', guidance: 'Invoices, credit notes, discounts and purchase records; mark not applicable only where the obligation does not apply.' },
  { id: 'paye', label: 'PAYE and employment records', guidance: 'Payroll, employee schedules, PAYE returns and remittance evidence, where employees/obligations exist.' },
  { id: 'third_party', label: 'Third-party information', guidance: 'WHT, IFMIS, bank or other independent records available and relevant to the period.' },
] as const;

export type ExaminationReadinessStatus = 'Not assessed' | 'Insufficient information' | 'Ready with limitations' | 'Ready for examination';

export interface ExaminationReadinessResult {
  status: ExaminationReadinessStatus;
  firstReturnBaseline: boolean;
  classificationLabel: string;
  assessedItems: number;
  outstandingItems: number;
  unavailableItems: number;
  notApplicableItems: number;
  missingProfileDetails: string[];
  missingEvidenceNotes: string[];
  items: Array<{ id: string; label: string; status: ReadinessItemStatus; note: string }>;
}

export function buildExaminationReadiness(workspace: TaxpayerWorkspace): ExaminationReadinessResult {
  const profile = workspace.examinationProfile;
  const missingProfileDetails: string[] = [];
  if (!profile?.returnHistory) missingProfileDetails.push('Return history classification');
  if (!profile?.businessCommencementDate) missingProfileDetails.push('Business commencement date');
  if (!profile?.taxRegistrationDate) missingProfileDetails.push('Tax registration date');
  if (!profile?.registeredObligations?.trim()) missingProfileDetails.push('Registered tax obligations');
  if (profile?.returnHistory && !profile.officerNotes?.trim()) missingProfileDetails.push('Officer verification basis for return history and commencement');

  const items = EXAMINATION_READINESS_ITEMS.map((item) => ({
    id: item.id,
    label: item.label,
    status: profile?.checklist?.[item.id]?.status ?? 'not_assessed' as ReadinessItemStatus,
    note: profile?.checklist?.[item.id]?.note ?? '',
  }));
  const assessedItems = items.filter((item) => item.status !== 'not_assessed').length;
  const missingEvidenceNotes = items.filter((item) => item.status !== 'not_assessed' && !item.note.trim()).map((item) => item.label);
  const outstandingItems = items.filter((item) => item.status === 'not_assessed' || item.status === 'manual_entry_required' || !item.note.trim()).length;
  const unavailableItems = items.filter((item) => item.status === 'confirmed_unavailable').length;
  const notApplicableItems = items.filter((item) => item.status === 'not_applicable').length;
  const firstReturnBaseline = profile?.returnHistory === 'first_return_ever' || profile?.returnHistory === 'snapshot_initial_year';
  const hasReturns = workspace.returns.length > 0;
  let status: ExaminationReadinessStatus = 'Not assessed';

  if (missingProfileDetails.length > 0 || !hasReturns || outstandingItems > 0) {
    status = 'Insufficient information';
  } else if (unavailableItems > 0 || profile?.returnHistory === 'first_return_available' || profile?.returnHistory === 'snapshot_initial_year') {
    status = 'Ready with limitations';
  } else {
    status = 'Ready for examination';
  }

  return {
    status,
    firstReturnBaseline,
    classificationLabel: profile?.returnHistory === 'first_return_ever'
      ? 'First return ever — baseline period'
      : profile?.returnHistory === 'first_return_available'
        ? 'First return supplied — earlier history may exist'
        : profile?.returnHistory === 'continuing'
          ? 'Continuing taxpayer'
          : profile?.returnHistory === 'snapshot_initial_year'
            ? 'Initial year in examination snapshot — earlier operations not determined'
            : 'Return history not confirmed',
    assessedItems,
    outstandingItems,
    unavailableItems,
    notApplicableItems,
    missingProfileDetails,
    missingEvidenceNotes,
    items,
  };
}
