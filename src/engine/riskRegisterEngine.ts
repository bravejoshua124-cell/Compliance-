import type {
  ExternalSummaryRecord,
  ParsedReturn,
  RiskFlag,
  RiskReviewState,
} from '../types/ura';

export type RiskRegisterStatus = 'Open' | 'Officer reviewed';

export interface TaxRiskRegisterEntry {
  id: string;
  financialYear: string;
  category: string;
  severity: RiskFlag['severity'];
  priorityRank: number;
  priorityBasis: string;
  evidenceBasis: 'Independent third-party data attached' | 'Income Tax Return evidence only' | 'No source reference identified';
  title: string;
  declaredValue: number | null;
  evidenceValue: number | null;
  variance: number | null;
  variancePercent: number | null;
  rationale: string;
  evidenceReferences: string[];
  suggestedDocuments: string[];
  status: RiskRegisterStatus;
  officerConclusion: string;
  officerAction: string;
}

const DOCUMENTS_BY_CATEGORY: Array<{ pattern: RegExp; documents: string[] }> = [
  { pattern: /sales|revenue|external variance/i, documents: ['Sales ledger and invoice listing for the period', 'EFRIS fiscalised invoice report, credit notes and cancellation report', 'Customer statements and bank receipts'] },
  { pattern: /receivable|debtor|working capital/i, documents: ['Debtors ageing analysis as at year-end', 'Customer statements and subsequent receipts', 'Credit control records and write-off approvals'] },
  { pattern: /payable|creditor/i, documents: ['Creditors ageing analysis as at year-end', 'Supplier statements and reconciliations', 'Subsequent payment evidence and purchase invoices'] },
  { pattern: /payroll|employment|paye|staff cost/i, documents: ['Employee payroll register showing employee TINs, gross emoluments and taxable pay', 'PAYE returns and employee-level tax deduction schedules for the period', 'PAYE payment references, bank/payment receipts and ledger reconciliation'] },
  { pattern: /expense|cost|deductibility/i, documents: ['Detailed general ledger and trial balance extract', 'Invoices, receipts, contracts and proof of payment', 'Schedule of expense claims reconciled to the return'] },
  { pattern: /capital allowance|wear|depreciation|fixed asset/i, documents: ['Fixed asset register showing acquisition dates, cost and disposal details', 'Purchase invoices, import entries and payment evidence for additions', 'Capital allowance computation by statutory class and prior-year WDV schedule'] },
  { pattern: /tax computation|chargeable income|tax provision/i, documents: ['Signed income tax computation and supporting schedules', 'Reconciliation of accounting profit to taxable income', 'Evidence supporting deductions, credits and losses brought forward'] },
  { pattern: /inventory|stock/i, documents: ['Year-end stock listing and valuation working papers', 'Physical stock count sheets and inventory movement records', 'Purchase and sales records around the year-end cut-off'] },
  { pattern: /equity|retained earnings|loss continuity/i, documents: ['Statement of changes in equity', 'Board resolutions for dividends and capital movements', 'Prior-period adjustment workings and supporting approvals'] },
];

function documentsFor(risk: RiskFlag): string[] {
  const match = DOCUMENTS_BY_CATEGORY.find((entry) => entry.pattern.test(`${risk.category} ${risk.title} ${risk.item}`));
  return match?.documents ?? ['Detailed ledger extract and supporting schedules for the affected item', 'Underlying invoices, contracts, receipts and proof of payment', 'A reconciliation explaining the reported movement or variance'];
}

function periodMatches(financialYear: string, risk: RiskFlag): boolean {
  return risk.yearsCompared.split(/[→,]/).map((value) => value.trim()).includes(financialYear);
}

/**
 * Converts analytical indicators into a consistent, evidence-linked officer register.
 * References identify uploaded source records/return fields; they do not prove an adjustment.
 */
export function buildTaxRiskRegister(
  risks: RiskFlag[],
  returns: ParsedReturn[],
  externalRecords: ExternalSummaryRecord[] = [],
  reviews: Record<string, RiskReviewState> = {},
): TaxRiskRegisterEntry[] {
  const entries = risks.map((risk): TaxRiskRegisterEntry => {
    const matchingReturns = returns.filter((ret) => periodMatches(ret.metadata.financialYear, risk));
    const matchingExternal = externalRecords.filter((record) =>
      risk.yearsCompared.includes(record.financialYear)
    );
    const evidenceReferences = [
      ...matchingReturns.flatMap((ret) => {
        const fields = ret.orderedFields
          .filter((field) => field.value !== null && /sales|revenue|purchase|expense|receivable|debtor|payable|creditor|inventory|depreciation|capital|profit|loss|tax/i.test(`${field.key} ${field.label}`))
          .slice(0, 8)
          .map((field) => `Return ${ret.metadata.financialYear}: ${field.label} [${field.sourceId || field.key}]`);
        return [`Income tax return: ${ret.fileName} (FY ${ret.metadata.financialYear})`, ...fields];
      }),
      ...matchingExternal.map((record) =>
        `${record.sourceType.replace(/_/g, ' ')}: ${record.fileName} (FY ${record.financialYear}; ${record.recordCount} rows)`
      ),
    ];
    const review = reviews[risk.id];
    return {
      id: risk.id,
      financialYear: risk.yearsCompared,
      category: risk.category,
      severity: risk.severity,
      priorityRank: 0,
      priorityBasis: '',
      evidenceBasis: matchingExternal.length > 0
        ? 'Independent third-party data attached'
        : matchingReturns.length > 0
        ? 'Income Tax Return evidence only'
        : 'No source reference identified',
      title: risk.title,
      declaredValue: risk.amountMovement,
      evidenceValue: null,
      variance: risk.amountMovement,
      variancePercent: risk.percentMovement,
      rationale: risk.reason,
      evidenceReferences: [...new Set(evidenceReferences)],
      suggestedDocuments: documentsFor(risk),
      status: review?.reviewed ? 'Officer reviewed' : 'Open',
      officerConclusion: review?.officerConclusion || '',
      officerAction: review?.actionTaken || '',
    };
  });

  // Transparent triage order: severity first, then independent source availability,
  // then amount in issue. Amounts are not tax exposure.
  const severityOrder: Record<RiskFlag['severity'], number> = { High: 0, Medium: 1, Low: 2, Info: 3 };
  entries.sort((a, b) =>
    severityOrder[a.severity] - severityOrder[b.severity]
    || Number(b.evidenceBasis === 'Independent third-party data attached') - Number(a.evidenceBasis === 'Independent third-party data attached')
    || Math.abs(b.variance ?? 0) - Math.abs(a.variance ?? 0)
    || a.id.localeCompare(b.id)
  );

  return entries.map((entry, index) => ({
    ...entry,
    priorityRank: index + 1,
    priorityBasis: [
      `${entry.severity} severity`,
      entry.evidenceBasis === 'Independent third-party data attached'
        ? 'third-party data attached'
        : entry.evidenceBasis === 'Income Tax Return evidence only'
        ? 'return-derived evidence only'
        : 'no source reference identified',
      entry.variance === null ? 'amount not quantified' : 'ranked by absolute amount in issue (not tax exposure)',
    ].join(' · '),
  }));
}
