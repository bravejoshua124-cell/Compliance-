export type FieldStatus =
  | 'reported'
  | 'zero'
  | 'blank'
  | 'not_extracted'
  | 'section_unavailable';

export interface ExtractedField {
  key: string;
  label: string;
  section: string;
  subsection: string;
  sourceId: string;
  sourceName: string;
  sourceFile: string;
  rawValue: string;
  value: number | null;
  status: FieldStatus;
  originalValue: number | null;
  originalRawValue: string;
  originalStatus: FieldStatus;
  manualOverride?: number | null;
  manualOverrideNote?: string;
  manualEntryStatus?: 'entered' | 'confirmed_unavailable';
  manualEntrySource?: string;
}

export interface DynamicExpenseRow {
  rowIndex: number;
  description: string;
  amount: number | null;
  rawAmount: string;
  status: FieldStatus;
  sourceId: string;
  sourceName: string;
  sourceFile: string;
  rawAttributes?: Record<string, string>;
}

export interface WearAndTearClassRow {
  classKey: '40' | '35' | '30' | '20' | 'Total';
  className: string;
  rateLabel: string;
  openingWdv: ExtractedField;
  additions: ExtractedField;
  disposals: ExtractedField;
  netAmount: ExtractedField;
  wearAndTearAllowance: ExtractedField;
  closingWdv: ExtractedField;
}

export interface TaxComputationItem {
  id: string;
  label: string;
  category:
    | 'Starting Point'
    | 'Add: Non-Allowable Expenses & Adjustments'
    | 'Less: Allowable Deductions & Exempt Income'
    | 'Adjusted Profit & Loss Relief'
    | 'Tax Liability & Credits';
  field: ExtractedField;
}

export interface DynamicTableRecord {
  tableId: string;
  section: string;
  title: string;
  headers: string[];
  rows: Array<Record<string, string>>;
  totals: Array<{
    id: string;
    name: string;
    label: string;
    rawValue: string;
    value: number | null;
    status: FieldStatus;
  }>;
  /** Decoded row payloads saved by URA in hidden id_<tableId>_<row> inputs. */
  sourceRows?: Array<{
    sourceId: string;
    sourceName: string;
    fields: Record<string, string>;
  }>;
  hasRows: boolean;
}

export interface SourceMappingRow {
  section: string;
  subsection: string;
  standardKey: string;
  description: string;
  sourceId: string;
  sourceName: string;
  rawValue: string;
  numericValue: number | null;
  status: FieldStatus;
  sourceFile: string;
}

export interface ReturnMetadata {
  taxpayerName: string;
  tin: string;
  tradeName: string;
  entityType: string;
  returnFormTitle: string;
  returnType: 'Original' | 'Amended' | 'Not specified in HTML';
  receiptDate: string;
  receiptNo: string;
  periodFrom: string;
  periodTo: string;
  financialYear: string;
  sortDateIso: string;
  refId: string;
  taxPayerId: string;
  balanceSheetAsOn: string;
  profitLossPeriodLabel: string;
  manuallyCorrected?: boolean;
  correctionTimestamp?: string;
  correctionReason?: string;
}

export interface SectionAvailability {
  sectionC: boolean;
  sectionD: boolean;
  balanceSheet: boolean;
  profitAndLoss: boolean;
  otherExpenses: boolean;
  sectionH: boolean;
  taxComputation: boolean;
  wearAndTear: boolean;
}

export interface ParsedReturn {
  id: string;
  fileName: string;
  fileSize: number;
  fileFormat: 'ura_html' | 'excel' | 'csv' | 'pdf_unsupported';
  uploadedAt: string;
  metadata: ReturnMetadata;
  fields: Record<string, ExtractedField>;
  orderedFields: ExtractedField[];
  otherExpenses: DynamicExpenseRow[];
  nonAllowableDynamic: DynamicExpenseRow[];
  allowableDynamic: DynamicExpenseRow[];
  wearAndTearClasses: WearAndTearClassRow[];
  wearAndTearSubSchedules: DynamicTableRecord[];
  taxComputationItems: TaxComputationItem[];
  sectionAvailability: SectionAvailability;
  dynamicTables: DynamicTableRecord[];
  sourceMapping: SourceMappingRow[];
  extractionWarnings: string[];
}

export interface MovementItem {
  fromReturnId: string;
  toReturnId: string;
  fromFy: string;
  toFy: string;
  fromValue: number | null;
  toValue: number | null;
  fromStatus: FieldStatus;
  toStatus: FieldStatus;
  absoluteChange: number | null;
  percentChange: number | null;
  direction: 'Increase' | 'Decrease' | 'No Change' | 'New balance' | 'N/A';
  note?: string;
}

export interface ComparativeRow {
  key: string;
  label: string;
  section: 'Balance Sheet' | 'Profit and Loss' | 'Other Expenses' | 'Tax Computation';
  subsection: string;
  isTotal?: boolean;
  isExtra?: boolean;
  sourceIds: string[];
  valuesByReturnId: Record<
    string,
    {
      value: number | null;
      status: FieldStatus;
      rawValue: string;
      sourceFile: string;
      sourceId: string;
      sourceName: string;
      manualOverride?: number | null;
    }
  >;
  consecutiveMovements: MovementItem[];
  overallMovement: MovementItem | null;
}

export interface RiskFlag {
  id: string;
  severity: 'High' | 'Medium' | 'Low' | 'Info';
  category: string;
  title: string;
  item: string;
  yearsCompared: string;
  amountMovement: number | null;
  percentMovement: number | null;
  reason: string;
  supportingFigures: string;
  suggestedVerification: string;
}

export interface RiskReviewState {
  riskId: string;
  reviewed: boolean;
  comment: string;
  actionTaken: string;
  documentsRequested?: string;
  taxpayerExplanation?: string;
  officerConclusion?: string;
  /** Officer-entered value for an examination item where source data is incomplete. */
  manualEntryLabel?: string;
  manualEntryValue?: number | null;
  manualEntryStatus?: 'entered' | 'confirmed_unavailable';
  manualEntrySourceReference?: string;
  manualEntryNote?: string;
  reviewedAt?: string;
  officerName?: string;
}

export interface ReconciliationCheck {
  id: string;
  canonicalKey?: string;
  category:
    | 'Balance Sheet'
    | 'Profit & Loss'
    | 'Cross-Statement'
    | 'Cash Flow'
    | 'Tax Computation'
    | 'Wear & Tear'
    | 'External Declarations'
    | 'Data Completeness';
  checkName: string;
  returnId?: string;
  financialYear: string;
  status: 'Passed' | 'Failed' | 'Not applicable' | 'Requires manual review';
  expectedFormula: string;
  leftLabel: string;
  leftValue: number | null;
  rightLabel: string;
  rightValue: number | null;
  difference: number | null;
  details: string;
}

export interface OpeningClosingCheck {
  id: string;
  canonicalKey?: string;
  financialYear: string;
  previousFinancialYear: string;
  accountItem: string;
  previousClosingBalance: number | null;
  currentOpeningBalance: number | null;
  difference: number | null;
  status: 'Passed' | 'Failed – reconciliation required' | 'Opening balance not available';
  basisNote: string;
  explanationAdjustment?: string;
  reviewComments?: string;
}

export interface OpeningClosingNoteState {
  checkId: string;
  explanationAdjustment: string;
  reviewComments: string;
  updatedAt: string;
}

export type CashFlowValueBasis =
  | 'Reported'
  | 'Calculated'
  | 'Estimated'
  | 'Officer-provided'
  | 'Not available'
  | 'Requires supporting information'
  | 'Not applicable';

export interface CashFlowLineItem {
  id: string;
  section:
    | 'Operating Activities'
    | 'Investing Activities'
    | 'Financing Activities'
    | 'Cash and Cash Equivalents Reconciliation';
  label: string;
  amount: number | null;
  basis: CashFlowValueBasis;
  assumptionNote: string;
  isSubtotal?: boolean;
}

export interface CashFlowStatement {
  returnId: string;
  financialYear: string;
  previousFinancialYear: string | null;
  completenessStatus:
    | 'Complete'
    | 'Draft / Partial — Requires Supporting Information'
    | 'Insufficient Data';
  warnings: string[];
  /** True when the earliest uploaded period is classified as an examination snapshot baseline. */
  baselinePeriod?: boolean;
  lines: CashFlowLineItem[];
  netOperatingCashFlow: number | null;
  netInvestingCashFlow: number | null;
  netFinancingCashFlow: number | null;
  netChangeInCash: number | null;
  openingCash: number | null;
  calculatedClosingCash: number | null;
  reportedClosingCash: number | null;
  cashVariance: number | null;
}

export interface ChangesInEquityYear {
  returnId: string;
  financialYear: string;
  previousFinancialYear: string | null;
  openingShareCapital: number | null;
  shareCapitalIntroduced: number | null;
  otherCapitalMovements: number | null;
  closingShareCapitalCalculated: number | null;
  closingShareCapitalReported: number | null;
  openingOtherReserves: number | null;
  otherReservesMovements: number | null;
  closingOtherReservesCalculated: number | null;
  closingOtherReservesReported: number | null;
  openingRetainedEarnings: number | null;
  profitForYear: number | null;
  dividendsDeclared: number | null;
  priorPeriodAdjustments: number | null;
  closingRetainedEarningsCalculated: number | null;
  closingRetainedEarningsReported: number | null;
  retainedEarningsVariance: number | null;
  openingTotalEquity: number | null;
  closingTotalEquityCalculated: number | null;
  closingTotalEquityReported: number | null;
  totalEquityVariance: number | null;
  continuityVarianceFromPriorClosing: number | null;
  affectedComponent: string;
  validationStatus: 'Passed' | 'Failed' | 'Requires Review';
  notes: string[];
}

export interface ReportValidationSummaryItem {
  id: string;
  area: string;
  checkScope: string;
  status: 'Passed' | 'Failed' | 'Requires Review' | 'Not Available' | 'Not Applicable';
  summary: string;
  details: string;
}

export interface ExcelExportOptions {
  includeTechnicalAuditTrail: boolean;
  includeTinInHeaders: boolean;
}

export type DisplayMode = 'clean' | 'detailed';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actionType: 'upload' | 'extraction' | 'correction' | 'risk_review' | 'export' | 'delete';
  taxpayerTin: string;
  taxpayerName: string;
  returnId?: string;
  financialYear?: string;
  summary: string;
  details?: string;
}

export type ExternalSourceType =
  | 'vat_return'
  | 'efris_sales'
  | 'efris_purchases'
  | 'ifmis'
  | 'wht_sales'
  | 'wht_purchases'
  | 'paye';

export interface ExternalDataSampleRow {
  period?: string;
  counterparty?: string;
  reference?: string;
  salesAmount?: number | null;
  purchasesAmount?: number | null;
  taxAmount?: number | null;
}

export interface ExternalTransactionRecord {
  id: string;
  sourceType: ExternalSourceType;
  financialYear: string;
  transactionDate: string | null;
  taxpayerTin: string;
  taxpayerName: string;
  counterpartyTin: string;
  counterpartyName: string;
  reference: string;
  returnNumber?: string;
  amount: number | null;
  netAmount: number | null;
  grossAmount: number | null;
  taxAmount: number | null;
  taxRate: number | null;
  taxDeducted: number | null;
  taxRemitted: number | null;
  description: string;
  sourceFile: string;
  sourceRow: number;
  ifmisInvoiceNumber?: string;
  ifmisFdn?: string;
  ifmisFdnAmount?: number | null;
  ifmisEftAmount?: number | null;
  ifmisInvoiceAmountPaid?: number | null;
  ifmisBuyerTin?: string;
  ifmisBuyerName?: string;
  ifmisStation?: string;
  ifmisCurrency?: string;
  purchaseDocumentType?: string;
}

export interface VatReturnBreakdown {
  standardRatedSales: number | null;
  zeroRatedSales: number | null;
  exemptSales: number | null;
  capitalGoodsSales: number | null;
  outputVat: number | null;
  deemedSales: number | null;
  localPurchases: number | null;
  importPurchases: number | null;
  inputVat: number | null;
  importedServices: number | null;
}

export interface VatReturnPeriodDetail {
  /** Source period label as presented in the VAT workbook. */
  periodLabel: string;
  /** Normalised calendar month (YYYY-MM) where the source label is recognisable. */
  periodKey: string | null;
  /** Sum of comparable sales categories; null when any required category is missing. */
  salesAmount: number | null;
  salesComplete: boolean;
  standardRatedSales: number | null;
  zeroRatedSales: number | null;
  exemptSales: number | null;
  deemedSales: number | null;
  outputVat: number | null;
  sourceFile: string;
  sourceRows: number[];
}

export interface PayeSummaryBreakdown {
  grossEmoluments: number | null;
  taxablePay: number | null;
  taxDeducted: number | null;
  taxRemitted: number | null;
  employeeCount: number;
}

export interface ExternalSummaryRecord {
  id: string;
  sourceType: ExternalSourceType;
  financialYear: string;
  fileName: string;
  uploadedAt: string;
  entryMode: 'file_upload' | 'manual_entry';
  manualReviewStatus?: 'entered' | 'confirmed_unavailable';
  salesAmount: number | null;
  purchasesAmount: number | null;
  /** EFRIS purchase components; credit memos are income and excluded from net purchases. */
  purchaseBreakdown?: {
    invoicePurchases: number;
    discounts: number;
    creditNotes: number;
    creditMemoIncome: number;
  };
  taxAmount: number | null;
  recordCount: number;
  periodCoverage: string;
  notes?: string;
  sampleRows?: ExternalDataSampleRow[];
  transactionRows?: ExternalTransactionRecord[];
  transactionRowsTruncated?: boolean;
  /** Separate VAT return bases retained independently; never summed into generic sales/purchases. */
  vatBreakdown?: VatReturnBreakdown;
  /** Monthly VAT sales periods retained for period-aware third-party examination. */
  vatPeriods?: VatReturnPeriodDetail[];
  /** Payroll totals retained separately; PAYE liability is not recalculated from incomplete employee data. */
  payeSummary?: PayeSummaryBreakdown;
}

export interface ManualStatementEntry {
  id: string;
  statementType: 'Cash Flow' | 'Changes in Equity';
  financialYear: string;
  itemKey: string;
  itemLabel: string;
  value: number | null;
  status: 'entered' | 'confirmed_unavailable';
  note: string;
  sourceReference?: string;
  updatedAt: string;
}

export type ReturnHistoryClassification = 'first_return_ever' | 'first_return_available' | 'continuing' | 'snapshot_initial_year';

export type ReadinessItemStatus =
  | 'not_assessed'
  | 'available'
  | 'manual_entry_required'
  | 'not_applicable'
  | 'confirmed_unavailable';

export interface ExaminationReadinessItem {
  status: ReadinessItemStatus;
  note: string;
}

export interface TaxpayerExaminationProfile {
  returnHistory: ReturnHistoryClassification | '';
  businessCommencementDate: string;
  taxRegistrationDate: string;
  registeredObligations: string;
  officerNotes: string;
  checklist: Record<string, ExaminationReadinessItem>;
}

export interface TaxpayerWorkspace {
  id: string;
  tin: string;
  name: string;
  tradeName: string;
  entityType: string;
  returns: ParsedReturn[];
  riskReviews: Record<string, RiskReviewState>;
  continuityNotes?: Record<string, OpeningClosingNoteState>;
  externalRecords?: ExternalSummaryRecord[];
  manualStatementEntries?: ManualStatementEntry[];
  examinationProfile?: TaxpayerExaminationProfile;
}

export type AppView =
  | 'dashboard'
  | 'upload'
  | 'external-data'
  | 'purchases'
  | 'profile'
  | 'balance-sheet'
  | 'profit-loss'
  | 'cash-flows'
  | 'changes-equity'
  | 'tax-computation'
  | 'wear-tear'
  | 'opening-closing'
  | 'risk-analysis'
  | 'examination-report'
  | 'reconciliation'
  | 'export';
