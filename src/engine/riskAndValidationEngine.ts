import type {
  CashFlowStatement,
  ExternalSummaryRecord,
  ExternalTransactionRecord,
  ParsedReturn,
  ReconciliationCheck,
  RiskFlag,
} from '../types/ura';
import {
  areConsecutiveFinancialYears,
  calculateMovement,
  computeYearIndicators,
  formatPercent,
  formatSignedUgx,
  formatUgx,
  getEffectiveFieldStatus,
  getEffectiveFieldValue,
} from './comparativeEngine';
import type { StandardCheckStatus } from './financialStatementsEngine';

const TOLERANCE = 1.0; // UGX 1.00 rounding tolerance; <= 1.00 flagged only as minor precision variance if > 0.01

/** Only complete accounting periods with near-equal duration should drive year-on-year trend risks. */
export function areComparableFullYearPeriods(
  previous: Pick<ParsedReturn, 'metadata'>,
  current: Pick<ParsedReturn, 'metadata'>,
): boolean {
  const previousDays = getPeriodDurationDays(previous.metadata.periodFrom, previous.metadata.periodTo);
  const currentDays = getPeriodDurationDays(current.metadata.periodFrom, current.metadata.periodTo);
  return previousDays !== null
    && currentDays !== null
    && previousDays >= 330
    && currentDays >= 330
    && Math.abs(previousDays - currentDays) <= 35;
}

export function getPeriodDurationDays(fromStr: string, toStr: string): number | null {
  const parseDmy = (s: string): number | null => {
    const m = s.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return m ? Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : null;
  };
  const a = parseDmy(fromStr);
  const b = parseDmy(toStr);
  return a !== null && b !== null && b >= a ? Math.round((b - a) / 86400000) + 1 : null;
}

function makeReconCheck(params: Omit<ReconciliationCheck, 'difference'>): ReconciliationCheck {
  const diff =
    params.leftValue !== null && params.rightValue !== null
      ? Number((params.leftValue - params.rightValue).toFixed(2))
      : null;
  return { ...params, difference: diff };
}

export interface ExternalFyAggregate {
  financialYear: string;
  vatSales: number | null;
  vatPurchases: number | null;
  vatTax: number | null;
  efrisSales: number | null;
  efrisPurchases: number | null;
  efrisTax: number | null;
  ifmisSales: number | null;
  ifmisTax: number | null;
  whtSales: number | null;
  whtSalesTax: number | null;
  whtPurchases: number | null;
  whtPurchasesTax: number | null;
  payeGrossEmoluments: number | null;
  payeTaxablePay: number | null;
  payeTaxDeducted: number | null;
  payeTaxRemitted: number | null;
  payeEmployeeCount: number;
}

export function aggregateExternalByFy(
  externalRecords: ExternalSummaryRecord[] = []
): Record<string, ExternalFyAggregate> {
  const map: Record<string, ExternalFyAggregate> = {};
  const ensure = (fy: string): ExternalFyAggregate => {
    if (!map[fy]) {
      map[fy] = {
        financialYear: fy,
        vatSales: null,
        vatPurchases: null,
        vatTax: null,
        efrisSales: null,
        efrisPurchases: null,
        efrisTax: null,
        ifmisSales: null,
        ifmisTax: null,
        whtSales: null,
        whtSalesTax: null,
        whtPurchases: null,
        whtPurchasesTax: null,
        payeGrossEmoluments: null,
        payeTaxablePay: null,
        payeTaxDeducted: null,
        payeTaxRemitted: null,
        payeEmployeeCount: 0,
      };
    }
    return map[fy];
  };
  const add = (cur: number | null, val: number | null): number | null => {
    if (val === null || val === undefined || !Number.isFinite(val)) return cur;
    return Number(((cur ?? 0) + val).toFixed(2));
  };

  for (const rec of externalRecords) {
    const agg = ensure(rec.financialYear);
    if (rec.sourceType === 'vat_return') {
      agg.vatSales = add(agg.vatSales, rec.salesAmount);
      agg.vatPurchases = add(agg.vatPurchases, rec.purchasesAmount);
      agg.vatTax = add(agg.vatTax, rec.taxAmount);
    } else if (rec.sourceType === 'efris_sales') {
      agg.efrisSales = add(agg.efrisSales, rec.salesAmount);
      agg.efrisTax = add(agg.efrisTax, rec.taxAmount);
    } else if (rec.sourceType === 'efris_purchases') {
      agg.efrisPurchases = add(agg.efrisPurchases, rec.purchasesAmount);
    } else if (rec.sourceType === 'ifmis') {
      agg.ifmisSales = add(agg.ifmisSales, rec.salesAmount);
      agg.ifmisTax = add(agg.ifmisTax, rec.taxAmount);
    } else if (rec.sourceType === 'wht_sales') {
      agg.whtSales = add(agg.whtSales, rec.salesAmount);
      agg.whtSalesTax = add(agg.whtSalesTax, rec.taxAmount);
    } else if (rec.sourceType === 'wht_purchases') {
      agg.whtPurchases = add(agg.whtPurchases, rec.purchasesAmount);
      agg.whtPurchasesTax = add(agg.whtPurchasesTax, rec.taxAmount);
    } else if (rec.sourceType === 'paye') {
      agg.payeGrossEmoluments = add(agg.payeGrossEmoluments, rec.payeSummary?.grossEmoluments ?? null);
      agg.payeTaxablePay = add(agg.payeTaxablePay, rec.payeSummary?.taxablePay ?? null);
      agg.payeTaxDeducted = add(agg.payeTaxDeducted, rec.payeSummary?.taxDeducted ?? rec.taxAmount);
      agg.payeTaxRemitted = add(agg.payeTaxRemitted, rec.payeSummary?.taxRemitted ?? null);
      agg.payeEmployeeCount += rec.payeSummary?.employeeCount ?? 0;
    }
  }
  return map;
}

export interface ExternalVarianceRow {
  id: string;
  domain: 'Sales Verification' | 'Purchases & Expenses Verification' | 'Tax Credits Verification' | 'Employment Tax Verification';
  sourceLabel: string;
  returnBaselineLabel: string;
  returnAmount: number | null;
  externalAmount: number | null;
  varianceAmount: number | null; // Return - External
  variancePct: number | null;
  status: StandardCheckStatus;
  finding: string;
}

export interface ExternalYearVarianceSummary {
  returnId: string;
  financialYear: string;
  plSales: number | null;
  plPurchases: number | null;
  plClaimedCashExpenses: number | null;
  plTotalClaimedOutgoings: number | null;
  salesRows: ExternalVarianceRow[];
  expenseRows: ExternalVarianceRow[];
  /** Reserved for separately validated balance-sheet/tax evidence checks. */
  balanceSheetAndTaxRows: ExternalVarianceRow[];
  maxSalesShortfall: number | null;
  maxUnsupportedPurchases: number | null;
}

export function buildExternalVarianceAnalysis(
  sortedReturns: ParsedReturn[],
  externalRecords: ExternalSummaryRecord[] = []
): ExternalYearVarianceSummary[] {
  const aggByFy = aggregateExternalByFy(externalRecords);

  return sortedReturns.map((ret) => {
    const fy = ret.metadata.financialYear;
    const agg = aggByFy[fy];
    const v = (k: string) => getEffectiveFieldValue(ret.fields[k]);

    const plSales = v('prftLossCrdtTotSales');
    const plPurchases = v('prftLossTotalPrchs');
    const opExp = v('prftLossTotalOprtnlExp');
    const othrExp = v('prftLossTotalOthrExpd');
    const adminExp = v('prftLossTotalAdminExp');
    const finExp = v('prftLossTotalFinclExp');
    const adminDepr = v('prftLossDepreciation');
    const plStaffComp = v('prftLossTotalCompenstn');
    const hasPl = ret.sectionAvailability.profitAndLoss;

    // A missing component is not evidence of a nil expense. Keep derived
    // expense totals unavailable until every required source input is present.
    const expenseInputsComplete =
      opExp !== null && othrExp !== null && adminExp !== null
      && finExp !== null && adminDepr !== null;
    const plClaimedCashExpenses = hasPl && expenseInputsComplete
      ? Number(Math.max(0, opExp + othrExp + adminExp + finExp - adminDepr).toFixed(2))
      : null;
    const plNonStaffExpenses = plClaimedCashExpenses !== null && plStaffComp !== null
      ? Number(Math.max(0, plClaimedCashExpenses - plStaffComp).toFixed(2))
      : null;
    const plTotalClaimedOutgoings =
      plPurchases !== null && plNonStaffExpenses !== null
        ? Number((plPurchases + plNonStaffExpenses).toFixed(2))
        : null;

    const pct = (diff: number | null, base: number | null): number | null => {
      if (diff === null || base === null || Math.abs(base) < 1) return null;
      return Number(((diff / base) * 100).toFixed(2));
    };

    const salesRows: ExternalVarianceRow[] = [];

    // 1. VAT Sales vs P&L Sales
    const vatSales = agg?.vatSales ?? null;
    if (vatSales === null) {
      salesRows.push({
        id: 'ext_vat',
        domain: 'Sales Verification',
        sourceLabel: 'VAT Return Sales',
        returnBaselineLabel: 'P&L Declared Sales',
        returnAmount: plSales,
        externalAmount: null,
        varianceAmount: null,
        variancePct: null,
        status: 'INSUFFICIENT DATA',
        finding: 'No VAT Return Sales uploaded',
      });
    } else if (plSales === null) {
      salesRows.push({
        id: 'ext_vat',
        domain: 'Sales Verification',
        sourceLabel: 'VAT Return Sales',
        returnBaselineLabel: 'P&L Declared Sales',
        returnAmount: null,
        externalAmount: vatSales,
        varianceAmount: null,
        variancePct: null,
        status: 'INSUFFICIENT DATA',
        finding: 'P&L Sales missing in Income Tax Return',
      });
    } else {
      const diff = Number((plSales - vatSales).toFixed(2));
      const vPct = pct(diff, plSales);
      const absDiff = Math.abs(diff);
      const materialUnder = diff < -1000 && (absDiff > 5_000_000 || (vPct !== null && Math.abs(vPct) > 5));
      salesRows.push({
        id: 'ext_vat',
        domain: 'Sales Verification',
        sourceLabel: 'VAT Return Sales',
        returnBaselineLabel: 'P&L Declared Sales',
        returnAmount: plSales,
        externalAmount: vatSales,
        varianceAmount: diff,
        variancePct: vPct,
        status: absDiff <= 1000 ? 'PASS' : materialUnder ? 'FAILED' : 'REVIEW',
        finding:
          absDiff <= 1000
            ? 'P&L Sales match VAT Return Sales'
            : diff < 0
            ? `VAT Sales exceed P&L Sales by UGX ${formatUgx(absDiff)} (potential under-declaration)`
            : `P&L Sales exceed VAT Sales by UGX ${formatUgx(absDiff)} (verify exempt / non-VAT revenue)`,
      });
    }

    // 2. EFRIS Sales vs P&L Sales
    const efrisSales = agg?.efrisSales ?? null;
    if (efrisSales === null) {
      salesRows.push({
        id: 'ext_efris',
        domain: 'Sales Verification',
        sourceLabel: 'EFRIS Issued Sales',
        returnBaselineLabel: 'P&L Declared Sales',
        returnAmount: plSales,
        externalAmount: null,
        varianceAmount: null,
        variancePct: null,
        status: 'INSUFFICIENT DATA',
        finding: 'No EFRIS Sales uploaded',
      });
    } else if (plSales === null) {
      salesRows.push({
        id: 'ext_efris',
        domain: 'Sales Verification',
        sourceLabel: 'EFRIS Issued Sales',
        returnBaselineLabel: 'P&L Declared Sales',
        returnAmount: null,
        externalAmount: efrisSales,
        varianceAmount: null,
        variancePct: null,
        status: 'INSUFFICIENT DATA',
        finding: 'P&L Sales missing in Income Tax Return',
      });
    } else {
      const diff = Number((plSales - efrisSales).toFixed(2));
      const vPct = pct(diff, plSales);
      const absDiff = Math.abs(diff);
      const materialUnder = diff < -1000 && (absDiff > 5_000_000 || (vPct !== null && Math.abs(vPct) > 5));
      salesRows.push({
        id: 'ext_efris',
        domain: 'Sales Verification',
        sourceLabel: 'EFRIS Issued Sales',
        returnBaselineLabel: 'P&L Declared Sales',
        returnAmount: plSales,
        externalAmount: efrisSales,
        varianceAmount: diff,
        variancePct: vPct,
        status: absDiff <= 1000 ? 'PASS' : materialUnder ? 'FAILED' : 'REVIEW',
        finding:
          absDiff <= 1000
            ? 'P&L Sales reconcile to EFRIS invoices'
            : diff < 0
            ? `EFRIS Sales exceed P&L Sales by UGX ${formatUgx(absDiff)} (unreported fiscalised sales)`
            : `P&L Sales exceed EFRIS by UGX ${formatUgx(absDiff)} (check non-EFRIS / timing differences)`,
      });
    }

    // 3. IFMIS Government Payments vs P&L Sales (Floor Check)
    const ifmisSales = agg?.ifmisSales ?? null;
    if (ifmisSales === null) {
      salesRows.push({
        id: 'ext_ifmis',
        domain: 'Sales Verification',
        sourceLabel: 'IFMIS Govt Payments',
        returnBaselineLabel: 'P&L Declared Sales',
        returnAmount: plSales,
        externalAmount: null,
        varianceAmount: null,
        variancePct: null,
        status: 'INSUFFICIENT DATA',
        finding: 'No IFMIS Government Payments uploaded',
      });
    } else if (plSales === null) {
      salesRows.push({
        id: 'ext_ifmis',
        domain: 'Sales Verification',
        sourceLabel: 'IFMIS Govt Payments',
        returnBaselineLabel: 'P&L Declared Sales',
        returnAmount: null,
        externalAmount: ifmisSales,
        varianceAmount: null,
        variancePct: null,
        status: 'INSUFFICIENT DATA',
        finding: 'P&L Sales missing in Income Tax Return',
      });
    } else {
      const diff = Number((plSales - ifmisSales).toFixed(2));
      const vPct = pct(diff, plSales);
      const exceeded = ifmisSales > plSales + 1000;
      const covPct = plSales > 0 ? ((ifmisSales / plSales) * 100).toFixed(1) : 'N/A';
      salesRows.push({
        id: 'ext_ifmis',
        domain: 'Sales Verification',
        sourceLabel: 'IFMIS Govt Payments',
        returnBaselineLabel: 'P&L Declared Sales',
        returnAmount: plSales,
        externalAmount: ifmisSales,
        varianceAmount: diff,
        variancePct: vPct,
        status: exceeded ? 'FAILED' : 'PASS',
        finding: exceeded
          ? `IFMIS Govt Receipts exceed total P&L Sales by UGX ${formatUgx(ifmisSales - plSales)}`
          : `P&L Sales cover IFMIS receipts (${covPct}% govt share; non-govt: UGX ${formatUgx(diff)})`,
      });
    }

    // 4. WHT Third-Party Supplies vs P&L Sales (Floor Check)
    const whtSales = agg?.whtSales ?? null;
    if (whtSales === null) {
      salesRows.push({
        id: 'ext_wht_sales',
        domain: 'Sales Verification',
        sourceLabel: 'WHT 3rd-Party Sales',
        returnBaselineLabel: 'P&L Declared Sales',
        returnAmount: plSales,
        externalAmount: null,
        varianceAmount: null,
        variancePct: null,
        status: 'INSUFFICIENT DATA',
        finding: 'No WHT Third-Party Sales data uploaded',
      });
    } else if (plSales === null) {
      salesRows.push({
        id: 'ext_wht_sales',
        domain: 'Sales Verification',
        sourceLabel: 'WHT 3rd-Party Sales',
        returnBaselineLabel: 'P&L Declared Sales',
        returnAmount: null,
        externalAmount: whtSales,
        varianceAmount: null,
        variancePct: null,
        status: 'INSUFFICIENT DATA',
        finding: 'P&L Sales missing in Income Tax Return',
      });
    } else {
      const diff = Number((plSales - whtSales).toFixed(2));
      const vPct = pct(diff, plSales);
      const exceeded = whtSales > plSales + 1000;
      const covPct = plSales > 0 ? ((whtSales / plSales) * 100).toFixed(1) : 'N/A';
      salesRows.push({
        id: 'ext_wht_sales',
        domain: 'Sales Verification',
        sourceLabel: 'WHT 3rd-Party Sales',
        returnBaselineLabel: 'P&L Declared Sales',
        returnAmount: plSales,
        externalAmount: whtSales,
        varianceAmount: diff,
        variancePct: vPct,
        status: exceeded ? 'FAILED' : 'PASS',
        finding: exceeded
          ? `WHT 3rd-Party Gross Supplies exceed P&L Sales by UGX ${formatUgx(whtSales - plSales)}`
          : `P&L Sales cover WHT supplies (${covPct}% WHT share; non-WHT: UGX ${formatUgx(diff)})`,
      });
    }

    // Direct EFRIS-to-VAT comparison. Differences are review items because tax bases,
    // exemptions, credit notes and reporting timing may differ between the two sources.
    if (vatSales === null || efrisSales === null) {
      salesRows.push({
        id: 'ext_efris_vat',
        domain: 'Sales Verification',
        sourceLabel: 'EFRIS Issued Sales',
        returnBaselineLabel: 'VAT Return Sales',
        returnAmount: vatSales,
        externalAmount: efrisSales,
        varianceAmount: null,
        variancePct: null,
        status: 'INSUFFICIENT DATA',
        finding: 'Both VAT Return Sales and EFRIS Issued Sales are required for a direct comparison',
      });
    } else {
      const diff = Number((vatSales - efrisSales).toFixed(2));
      const vPct = pct(diff, vatSales);
      const absDiff = Math.abs(diff);
      salesRows.push({
        id: 'ext_efris_vat',
        domain: 'Sales Verification',
        sourceLabel: 'EFRIS Issued Sales',
        returnBaselineLabel: 'VAT Return Sales',
        returnAmount: vatSales,
        externalAmount: efrisSales,
        varianceAmount: diff,
        variancePct: vPct,
        status: absDiff <= 1000 ? 'PASS' : 'REVIEW',
        finding: absDiff <= 1000
          ? 'EFRIS Issued Sales are consistent with VAT Return Sales on the mapped basis'
          : diff < 0
          ? `EFRIS Issued Sales exceed VAT Return Sales by UGX ${formatUgx(absDiff)}; reconcile timing, credit notes and VAT treatment`
          : `VAT Return Sales exceed EFRIS Issued Sales by UGX ${formatUgx(absDiff)}; reconcile exemptions, zero-rated supplies and non-EFRIS items`,
      });
    }

    // Purchases & Claimed Expenses Verification
    const expenseRows: ExternalVarianceRow[] = [];

    // 5. VAT Return Purchases vs P&L Purchases
    const vatPurch = agg?.vatPurchases ?? null;
    if (vatPurch === null) {
      expenseRows.push({
        id: 'ext_vat_purch',
        domain: 'Purchases & Expenses Verification',
        sourceLabel: 'VAT Return Purchases',
        returnBaselineLabel: 'P&L Total Purchases',
        returnAmount: plPurchases,
        externalAmount: null,
        varianceAmount: null,
        variancePct: null,
        status: 'INSUFFICIENT DATA',
        finding: 'No VAT Return Purchases uploaded',
      });
    } else if (plPurchases === null) {
      expenseRows.push({
        id: 'ext_vat_purch',
        domain: 'Purchases & Expenses Verification',
        sourceLabel: 'VAT Return Purchases',
        returnBaselineLabel: 'P&L Total Purchases',
        returnAmount: null,
        externalAmount: vatPurch,
        varianceAmount: null,
        variancePct: null,
        status: 'INSUFFICIENT DATA',
        finding: 'P&L Purchases missing in Income Tax Return',
      });
    } else {
      const diff = Number((plPurchases - vatPurch).toFixed(2));
      const vPct = pct(diff, plPurchases);
      const absDiff = Math.abs(diff);
      const materialOver = diff > 1000 && (diff > 5_000_000 || (vPct !== null && vPct > 10));
      expenseRows.push({
        id: 'ext_vat_purch',
        domain: 'Purchases & Expenses Verification',
        sourceLabel: 'VAT Return Purchases',
        returnBaselineLabel: 'P&L Total Purchases',
        returnAmount: plPurchases,
        externalAmount: vatPurch,
        varianceAmount: diff,
        variancePct: vPct,
        status: absDiff <= 1000 ? 'PASS' : materialOver ? 'REVIEW' : 'REVIEW',
        finding:
          absDiff <= 1000
            ? 'P&L Purchases match VAT Return Purchases'
            : diff > 0
            ? `P&L Purchases exceed VAT Purchases by UGX ${formatUgx(absDiff)} (verify exempt / non-VAT suppliers)`
            : `VAT Purchases exceed P&L Purchases by UGX ${formatUgx(absDiff)} (check opex / capital input claims)`,
      });
    }

    // 6. EFRIS Purchases vs P&L Purchases
    const efrisPurch = agg?.efrisPurchases ?? null;
    if (efrisPurch === null) {
      expenseRows.push({
        id: 'ext_efris_purch',
        domain: 'Purchases & Expenses Verification',
        sourceLabel: 'EFRIS Purchases',
        returnBaselineLabel: 'P&L Total Purchases',
        returnAmount: plPurchases,
        externalAmount: null,
        varianceAmount: null,
        variancePct: null,
        status: 'INSUFFICIENT DATA',
        finding: 'No EFRIS Purchases uploaded',
      });
    } else if (plPurchases === null) {
      expenseRows.push({
        id: 'ext_efris_purch',
        domain: 'Purchases & Expenses Verification',
        sourceLabel: 'EFRIS Purchases',
        returnBaselineLabel: 'P&L Total Purchases',
        returnAmount: null,
        externalAmount: efrisPurch,
        varianceAmount: null,
        variancePct: null,
        status: 'INSUFFICIENT DATA',
        finding: 'P&L Purchases missing in Income Tax Return',
      });
    } else {
      const diff = Number((plPurchases - efrisPurch).toFixed(2));
      const vPct = pct(diff, plPurchases);
      const absDiff = Math.abs(diff);
      const materialUnsupported = diff > 1000 && (diff > 5_000_000 || (vPct !== null && vPct > 10));
      expenseRows.push({
        id: 'ext_efris_purch',
        domain: 'Purchases & Expenses Verification',
        sourceLabel: 'EFRIS Purchases',
        returnBaselineLabel: 'P&L Total Purchases',
        returnAmount: plPurchases,
        externalAmount: efrisPurch,
        varianceAmount: diff,
        variancePct: vPct,
        status: absDiff <= 1000 ? 'PASS' : materialUnsupported ? 'FAILED' : 'REVIEW',
        finding:
          absDiff <= 1000
            ? 'P&L Purchases reconcile to EFRIS supplier invoices'
            : diff > 0
            ? `P&L Purchases exceed EFRIS Purchases by UGX ${formatUgx(absDiff)} (unsupported / non-EFRIS claim risk)`
            : `EFRIS Purchases exceed P&L Purchases by UGX ${formatUgx(absDiff)} (check opex / capex inclusion)`,
      });
    }

    // 7. WHT Purchases vs P&L Total Claimed Purchases & Non-Staff Expenses
    const whtPurch = agg?.whtPurchases ?? null;
    if (whtPurch === null) {
      expenseRows.push({
        id: 'ext_wht_purch',
        domain: 'Purchases & Expenses Verification',
        sourceLabel: 'WHT Purchases',
        returnBaselineLabel: 'P&L Purchases + Non-Staff Exp.',
        returnAmount: plTotalClaimedOutgoings,
        externalAmount: null,
        varianceAmount: null,
        variancePct: null,
        status: 'INSUFFICIENT DATA',
        finding: 'No WHT Purchases data uploaded',
      });
    } else if (plTotalClaimedOutgoings === null) {
      expenseRows.push({
        id: 'ext_wht_purch',
        domain: 'Purchases & Expenses Verification',
        sourceLabel: 'WHT Purchases',
        returnBaselineLabel: 'P&L Purchases + Non-Staff Exp.',
        returnAmount: null,
        externalAmount: whtPurch,
        varianceAmount: null,
        variancePct: null,
        status: 'INSUFFICIENT DATA',
        finding: 'P&L Purchases/Expenses missing in Income Tax Return',
      });
    } else {
      const diff = Number((plTotalClaimedOutgoings - whtPurch).toFixed(2));
      const vPct = pct(diff, plTotalClaimedOutgoings);
      const exceeded = whtPurch > plTotalClaimedOutgoings + 1000;
      const covPct =
        plTotalClaimedOutgoings > 0
          ? ((whtPurch / plTotalClaimedOutgoings) * 100).toFixed(1)
          : 'N/A';
      expenseRows.push({
        id: 'ext_wht_purch',
        domain: 'Purchases & Expenses Verification',
        sourceLabel: 'WHT Purchases',
        returnBaselineLabel: 'P&L Purchases + Non-Staff Exp.',
        returnAmount: plTotalClaimedOutgoings,
        externalAmount: whtPurch,
        varianceAmount: diff,
        variancePct: vPct,
        status: exceeded ? 'REVIEW' : 'PASS',
        finding: exceeded
          ? `WHT Purchases exceed P&L Purchases + Non-Staff Expenses by UGX ${formatUgx(whtPurch - plTotalClaimedOutgoings)}`
          : `WHT Purchases covered (${covPct}% of P&L Purchases + Non-Staff Expenses; remaining: UGX ${formatUgx(diff)})`,
      });
    }

    // 8. Income Tax WHT credits claimed vs third-party WHT deductions.
    // The third-party amount is a corroborating schedule total, not proof that
    // every deduction is claimable or that every certificate has been issued.
    const declaredWhtCredit = v('schWthdGrossTax');
    const thirdPartyWhtDeducted = agg?.whtSalesTax ?? null;
    if (declaredWhtCredit === null || thirdPartyWhtDeducted === null) {
      expenseRows.push({
        id: 'ext_wht_credit',
        domain: 'Tax Credits Verification',
        sourceLabel: 'WHT credits in Income Tax Return',
        returnBaselineLabel: 'Third-party WHT deducted',
        returnAmount: declaredWhtCredit,
        externalAmount: thirdPartyWhtDeducted,
        varianceAmount: null,
        variancePct: null,
        status: 'INSUFFICIENT DATA',
        finding: declaredWhtCredit === null
          ? 'The Income Tax Return withholding schedule total is unavailable'
          : 'No taxpayer-matched third-party WHT deduction schedule is available',
      });
    } else {
      const diff = Number((declaredWhtCredit - thirdPartyWhtDeducted).toFixed(2));
      const absDiff = Math.abs(diff);
      const variancePct = pct(diff, declaredWhtCredit);
      expenseRows.push({
        id: 'ext_wht_credit',
        domain: 'Tax Credits Verification',
        sourceLabel: 'WHT credits in Income Tax Return',
        returnBaselineLabel: 'Third-party WHT deducted',
        returnAmount: declaredWhtCredit,
        externalAmount: thirdPartyWhtDeducted,
        varianceAmount: diff,
        variancePct,
        status: absDiff <= 1000 ? 'PASS' : 'REVIEW',
        finding: absDiff <= 1000
          ? 'Declared WHT credits are consistent with the imported third-party deductions on the mapped basis'
          : diff > 0
          ? `Income Tax Return WHT credits exceed imported third-party deductions by UGX ${formatUgx(absDiff)}; verify certificates, missing agents and reporting periods`
          : `Third-party WHT deductions exceed WHT credits in the Income Tax Return by UGX ${formatUgx(absDiff)}; verify credit recognition, tax periods and omitted schedules`,
      });
    }

    // 9. PAYE payroll gross emoluments vs P&L staff costs.
    // This is a review comparison only: accounting staff costs and PAYE gross pay
    // can differ due to benefits, non-payroll costs and timing/classification.
    const payeGross = agg?.payeGrossEmoluments ?? null;
    if (payeGross === null || plStaffComp === null) {
      expenseRows.push({
        id: 'ext_paye',
        domain: 'Employment Tax Verification',
        sourceLabel: 'PAYE Gross Emoluments',
        returnBaselineLabel: 'P&L Staff Costs',
        returnAmount: plStaffComp,
        externalAmount: payeGross,
        varianceAmount: null,
        variancePct: null,
        status: 'INSUFFICIENT DATA',
        finding: payeGross === null
          ? 'No mapped PAYE gross-emoluments schedule is available'
          : 'P&L staff-cost figure is unavailable',
      });
    } else {
      const diff = Number((plStaffComp - payeGross).toFixed(2));
      const absDiff = Math.abs(diff);
      expenseRows.push({
        id: 'ext_paye',
        domain: 'Employment Tax Verification',
        sourceLabel: 'PAYE Gross Emoluments',
        returnBaselineLabel: 'P&L Staff Costs',
        returnAmount: plStaffComp,
        externalAmount: payeGross,
        varianceAmount: diff,
        variancePct: pct(diff, plStaffComp),
        status: absDiff <= 1000 ? 'PASS' : 'REVIEW',
        finding: absDiff <= 1000
          ? 'P&L staff costs are consistent with PAYE gross emoluments on the mapped basis'
          : `P&L staff costs differ from PAYE gross emoluments by UGX ${formatUgx(absDiff)}; reconcile benefits, non-payroll costs, classification and cut-off`,
      });
    }

    // PAYE tax deducted vs tax remitted is an arithmetic control, not a statutory liability calculation.
    const payeDeducted = agg?.payeTaxDeducted ?? null;
    const payeRemitted = agg?.payeTaxRemitted ?? null;
    if (payeDeducted === null || payeRemitted === null) {
      expenseRows.push({
        id: 'ext_paye_remittance',
        domain: 'Employment Tax Verification',
        sourceLabel: 'PAYE Tax Remitted',
        returnBaselineLabel: 'PAYE Tax Deducted',
        returnAmount: payeDeducted,
        externalAmount: payeRemitted,
        varianceAmount: null,
        variancePct: null,
        status: 'INSUFFICIENT DATA',
        finding: 'PAYE tax deducted and remitted totals are both required for the remittance comparison',
      });
    } else {
      const diff = Number((payeDeducted - payeRemitted).toFixed(2));
      const absDiff = Math.abs(diff);
      expenseRows.push({
        id: 'ext_paye_remittance',
        domain: 'Employment Tax Verification',
        sourceLabel: 'PAYE Tax Remitted',
        returnBaselineLabel: 'PAYE Tax Deducted',
        returnAmount: payeDeducted,
        externalAmount: payeRemitted,
        varianceAmount: diff,
        variancePct: pct(diff, payeDeducted),
        status: absDiff <= 1 ? 'PASS' : 'REVIEW',
        finding: absDiff <= 1
          ? 'PAYE tax remitted agrees with PAYE tax deducted on the imported basis'
          : `PAYE tax deducted exceeds tax remitted by UGX ${formatUgx(absDiff)}; verify payment references, periods and receipts`,
      });
    }

    // Compute headline shortfall / unsupported metrics for this FY
    const externalSalesCandidates = [vatSales, efrisSales, ifmisSales, whtSales].filter(
      (x): x is number => x !== null
    );
    const maxExternalSales =
      externalSalesCandidates.length > 0 ? Math.max(...externalSalesCandidates) : null;
    const maxSalesShortfall =
      plSales !== null && maxExternalSales !== null && maxExternalSales > plSales + 1000
        ? Number((maxExternalSales - plSales).toFixed(2))
        : null;

    const externalPurchCandidates = [vatPurch, efrisPurch].filter(
      (x): x is number => x !== null
    );
    const maxExternalPurch =
      externalPurchCandidates.length > 0 ? Math.max(...externalPurchCandidates) : null;
    const maxUnsupportedPurchases =
      plPurchases !== null && maxExternalPurch !== null && plPurchases > maxExternalPurch + 1000
        ? Number((plPurchases - maxExternalPurch).toFixed(2))
        : null;

    return {
      returnId: ret.id,
      financialYear: fy,
      plSales,
      plPurchases,
      plClaimedCashExpenses,
      plTotalClaimedOutgoings,
      salesRows,
      expenseRows,
      balanceSheetAndTaxRows: [],
      maxSalesShortfall,
      maxUnsupportedPurchases,
    };
  });
}

export function runReconciliationChecks(
  sortedReturns: ParsedReturn[],
  externalRecords: ExternalSummaryRecord[] = []
): ReconciliationCheck[] {
  const checks: ReconciliationCheck[] = [];
  const externalVariances = buildExternalVarianceAnalysis(sortedReturns, externalRecords);

  for (let i = 0; i < sortedReturns.length; i++) {
    const ret = sortedReturns[i];
    const fy = ret.metadata.financialYear;
    const v = (k: string) => getEffectiveFieldValue(ret.fields[k]);
    const st = (k: string) => getEffectiveFieldStatus(ret.fields[k]);

    // 1. Balance Sheet Equilibrium
    if (ret.sectionAvailability.balanceSheet) {
      const appFunds = v('appFundTotApplicationFund');
      const srcFunds = v('srcFundSourceOfFund');
      const diff = appFunds !== null && srcFunds !== null ? Math.abs(appFunds - srcFunds) : null;
      checks.push(
        makeReconCheck({
          id: `recon_bs_eq_${ret.id}`,
          canonicalKey: 'bs_eq',
          category: 'Balance Sheet',
          checkName: 'Balance Sheet Equilibrium (Application vs Source)',
          returnId: ret.id,
          financialYear: fy,
          status:
            diff === null
              ? 'Requires manual review'
              : diff <= 0.01
              ? 'Passed'
              : 'Failed',
          expectedFormula: 'Total Application = Total Source',
          leftLabel: 'Total Application of Funds (appFundTotApplicationFund)',
          leftValue: appFunds,
          rightLabel: 'Total Source of Funds (srcFundSourceOfFund)',
          rightValue: srcFunds,
          details:
            diff === null
              ? 'Totals missing'
              : diff <= 0.01
              ? 'BS equilibrium: PASS'
              : `Out of balance by UGX ${formatUgx(diff)}`,
        })
      );

      // 2. Fixed Assets NBV arithmetic
      const grossFa = v('appFundTotFixedAsset');
      const accDepr = v('appFundDepreciation');
      const netFa = v('appFundDeprNetValFixAsset');
      const calcNbv = grossFa !== null && accDepr !== null ? Number((grossFa - accDepr).toFixed(2)) : null;
      const nbvDiff = calcNbv !== null && netFa !== null ? Math.abs(calcNbv - netFa) : null;
      checks.push(
        makeReconCheck({
          id: `recon_fa_nbv_${ret.id}`,
          canonicalKey: 'fa_nbv',
          category: 'Balance Sheet',
          checkName: 'Fixed Assets NBV (Gross Cost - Accum. Depr.)',
          returnId: ret.id,
          financialYear: fy,
          status:
            nbvDiff === null ? 'Requires manual review' : nbvDiff <= 0.01 ? 'Passed' : 'Failed',
          expectedFormula: 'Gross PPE - Accum. Depr. = NBV',
          leftLabel: 'Calculated NBV (Gross - Accum. Depr.)',
          leftValue: calcNbv,
          rightLabel: 'Reported NBV (appFundDeprNetValFixAsset)',
          rightValue: netFa,
          details:
            nbvDiff === null
              ? 'Fixed asset fields incomplete'
              : nbvDiff <= 0.01
              ? 'Fixed asset NBV: PASS'
              : `NBV diff: UGX ${formatUgx(nbvDiff)}`,
        })
      );

      // 3. Inventory component & closing stock cross-check
      const invTotal = v('appFundTotalInventory');
      const inventoryComponents = [
        v('appFundInvntrStores'),
        v('appFundRawMtrlInvntry'),
        v('appFundStockInProgress'),
        v('appFundTradeGoods'),
      ];
      const invSum = inventoryComponents.every((value) => value !== null)
        ? Number((inventoryComponents as number[]).reduce((acc, value) => acc + value, 0).toFixed(2))
        : null;
      const invCompDiff =
        invTotal !== null && invSum !== null ? Math.abs(invSum - invTotal) : null;
      checks.push(
        makeReconCheck({
          id: `recon_inv_comp_${ret.id}`,
          canonicalKey: 'inv_comp',
          category: 'Balance Sheet',
          checkName: 'BS Inventory Sub-Lines vs Total Inventory',
          returnId: ret.id,
          financialYear: fy,
          status:
            invCompDiff === null
              ? 'Requires manual review'
              : invCompDiff === 0
              ? 'Passed'
              : invCompDiff <= TOLERANCE
              ? 'Requires manual review'
              : 'Failed',
          expectedFormula: 'Sum(Inventory Lines) = Total Inventory',
          leftLabel: 'Sum of Inventory Sub-Lines',
          leftValue: invSum,
          rightLabel: 'Reported Total Inventory (appFundTotalInventory)',
          rightValue: invTotal,
          details:
            invCompDiff === null
              ? 'Inventory total missing'
              : invCompDiff === 0
              ? 'Inventory sum: PASS'
              : `Rounding diff: UGX ${formatUgx(invCompDiff)}`,
        })
      );

      // 4. BS Inventory vs P&L Closing Stock
      if (ret.sectionAvailability.profitAndLoss) {
        const plCloseStock = v('prftLossClsStock');
        const stockDiff =
          invTotal !== null && plCloseStock !== null ? Math.abs(invTotal - plCloseStock) : null;
        checks.push(
          makeReconCheck({
            id: `recon_inv_pl_${ret.id}`,
            canonicalKey: 'inv_pl',
            category: 'Cross-Statement',
            checkName: 'BS Total Inventory vs P&L Closing Stock',
            returnId: ret.id,
            financialYear: fy,
            status:
              stockDiff === null
                ? 'Requires manual review'
                : stockDiff <= 0.01
                ? 'Passed'
                : stockDiff <= TOLERANCE
                ? 'Requires manual review'
                : 'Failed',
            expectedFormula: 'BS Total Inventory = P&L Closing Stock',
            leftLabel: 'BS Total Inventory (appFundTotalInventory)',
            leftValue: invTotal,
            rightLabel: 'P&L Closing Stock (prftLossClsStock)',
            rightValue: plCloseStock,
            details:
              stockDiff === null
                ? 'Closing stock or BS inventory blank'
                : stockDiff <= 0.01
                ? 'BS vs P&L inventory: PASS'
                : `Stock diff: UGX ${formatUgx(stockDiff)}`,
          })
        );
      }

      // 5. Net Current Assets check
      const currAssets = v('appFundTotCurrAsstLoanAdvncs') ?? v('appFundTotCurrAsset');
      const currLiab = v('appFundTotCurrLiabProvision') ?? v('appFundTotCurrLiab');
      const netCurr = v('appFundNetCurrAsset');
      const calcNetCurr =
        currAssets !== null && currLiab !== null ? Number((currAssets - currLiab).toFixed(2)) : null;
      const ncaDiff =
        calcNetCurr !== null && netCurr !== null ? Math.abs(calcNetCurr - netCurr) : null;
      checks.push(
        makeReconCheck({
          id: `recon_nca_${ret.id}`,
          canonicalKey: 'nca',
          category: 'Balance Sheet',
          checkName: 'Working Capital (Current Assets - Current Liabilities)',
          returnId: ret.id,
          financialYear: fy,
          status:
            ncaDiff === null ? 'Requires manual review' : ncaDiff <= 0.01 ? 'Passed' : 'Failed',
          expectedFormula: 'Current Assets - Current Liabilities = Net Current Assets',
          leftLabel: 'Calculated Net Current Assets',
          leftValue: calcNetCurr,
          rightLabel: 'Reported Net Current Assets (appFundNetCurrAsset)',
          rightValue: netCurr,
          details:
            ncaDiff === null
              ? 'Current assets/liabilities missing'
              : ncaDiff <= 0.01
              ? 'Working capital: PASS'
              : `Working capital diff: UGX ${formatUgx(ncaDiff)}`,
        })
      );
    }

    // 6. P&L Arithmetic & Retained Earnings link
    if (ret.sectionAvailability.profitAndLoss) {
      const sales = v('prftLossCrdtTotSales');
      const cos = v('prftLossCostofSales');
      const gp = v('prftLossGrossProfit');
      const calcGp = sales !== null && cos !== null ? Number((sales - cos).toFixed(2)) : null;
      const gpDiff = calcGp !== null && gp !== null ? Math.abs(calcGp - gp) : null;
      checks.push(
        makeReconCheck({
          id: `recon_gp_${ret.id}`,
          canonicalKey: 'gp',
          category: 'Profit & Loss',
          checkName: 'P&L Gross Profit (Sales - Cost of Sales)',
          returnId: ret.id,
          financialYear: fy,
          status:
            gpDiff === null
              ? 'Requires manual review'
              : gpDiff <= 0.01
              ? 'Passed'
              : gpDiff <= TOLERANCE
              ? 'Requires manual review'
              : 'Failed',
          expectedFormula: 'Sales - Cost of Sales = Gross Profit',
          leftLabel: 'Calculated Gross Profit',
          leftValue: calcGp,
          rightLabel: 'Reported Gross Profit (prftLossGrossProfit)',
          rightValue: gp,
          details:
            gpDiff === null
              ? 'Sales or COS missing'
              : gpDiff <= 0.01
              ? 'Gross Profit: PASS'
              : `GP diff: UGX ${formatUgx(gpDiff)}`,
        })
      );

      const pbtComponents = [
        v('prftLossOtherTotalIncm'),
        v('prftLossTotalOprtnlExp'),
        v('prftLossTotalOthrExpd'),
        v('prftLossTotalAdminExp'),
        v('prftLossTotalFinclExp'),
      ];
      const pbt = v('prftLossProfitBfrTax');
      const calcPbt =
        gp !== null && pbtComponents.every((value) => value !== null)
          ? Number(
              (
                gp +
                (pbtComponents[0] as number) -
                (pbtComponents[1] as number) -
                (pbtComponents[2] as number) -
                (pbtComponents[3] as number) -
                (pbtComponents[4] as number)
              ).toFixed(2)
            )
          : null;
      const pbtDiff = calcPbt !== null && pbt !== null ? Math.abs(calcPbt - pbt) : null;
      checks.push(
        makeReconCheck({
          id: `recon_pbt_${ret.id}`,
          canonicalKey: 'pbt',
          category: 'Profit & Loss',
          checkName: 'P&L Profit Before Tax Arithmetic',
          returnId: ret.id,
          financialYear: fy,
          status:
            pbtDiff === null
              ? 'Requires manual review'
              : pbtDiff <= 0.01
              ? 'Passed'
              : pbtDiff <= TOLERANCE
              ? 'Requires manual review'
              : 'Failed',
          expectedFormula: 'GP + Other Income - Expenses = PBT',
          leftLabel: 'Calculated PBT',
          leftValue: calcPbt,
          rightLabel: 'Reported PBT (prftLossProfitBfrTax)',
          rightValue: pbt,
          details:
            pbtDiff === null
              ? 'P&L subtotals incomplete'
              : pbtDiff <= 0.01
              ? 'P&L PBT: PASS'
              : `PBT rounding diff: UGX ${formatUgx(pbtDiff)}`,
        })
      );

      // P&L Other Expenses dynamic rows sum vs total_prftLossOtherExpns_4
      if (ret.otherExpenses.length > 0) {
        const dynamicAmounts = ret.otherExpenses.map((row) => row.amount);
        const dynSum = dynamicAmounts.every((amount) => amount !== null)
          ? Number((dynamicAmounts as number[]).reduce((acc, amount) => acc + amount, 0).toFixed(2))
          : null;
        const reportedOtherTotal = v('prftLossTotalOthrExpd');
        const otherDiff =
          reportedOtherTotal !== null && dynSum !== null
            ? Math.abs(dynSum - reportedOtherTotal)
            : null;
        checks.push(
          makeReconCheck({
            id: `recon_other_exp_${ret.id}`,
            canonicalKey: 'other_exp',
            category: 'Profit & Loss',
            checkName: 'Itemized Other Expenses Sum vs Total',
            returnId: ret.id,
            financialYear: fy,
            status:
              otherDiff === null
                ? 'Requires manual review'
                : otherDiff <= 0.01
                ? 'Passed'
                : 'Failed',
            expectedFormula: 'Sum(Other Expenses rows) = Total Other Expenses',
            leftLabel: `Sum of ${ret.otherExpenses.length} Itemized Rows`,
            leftValue: dynSum,
            rightLabel: 'Reported Total Other Expenses',
            rightValue: reportedOtherTotal,
            details:
              otherDiff === null
                ? 'Total Other Expenses missing'
                : otherDiff <= 0.01
                ? 'Other Expenses sum: PASS'
                : `Other Expenses diff: UGX ${formatUgx(otherDiff)}`,
          })
        );
      }

      // Retained Earnings link: P&L Carried Forward vs BS Retained Earnings
      if (ret.sectionAvailability.balanceSheet) {
        const plCf = v('prftLossNetBalance');
        const bsRe = v('scrFundProfitLoss');
        const reDiff = plCf !== null && bsRe !== null ? Math.abs(plCf - bsRe) : null;
        checks.push(
          makeReconCheck({
            id: `recon_re_cf_${ret.id}`,
            canonicalKey: 're_cf',
            category: 'Cross-Statement',
            checkName: 'P&L Carried Forward vs BS Retained Earnings',
            returnId: ret.id,
            financialYear: fy,
            status:
              reDiff === null
                ? 'Requires manual review'
                : reDiff <= 0.01
                ? 'Passed'
                : reDiff <= TOLERANCE
                ? 'Requires manual review'
                : 'Failed',
            expectedFormula: 'P&L Carried Forward = BS Retained Earnings',
            leftLabel: 'P&L Carried Forward (prftLossNetBalance)',
            leftValue: plCf,
            rightLabel: 'BS Retained Earnings (scrFundProfitLoss)',
            rightValue: bsRe,
            details:
              reDiff === null
                ? 'P&L C/F or BS Retained Earnings missing'
                : reDiff <= 0.01
                ? 'P&L C/F vs BS RE: PASS'
                : `Rounding diff: UGX ${formatUgx(reDiff)}`,
          })
        );
      }
    }

    // 7. Schedule 1 Tax Computation Checks
    if (ret.sectionAvailability.taxComputation) {
      const plPbt = v('prftLossProfitBfrTax');
      const s1Pbt = v('profitLossBeforeTax');
      const pbtCrossDiff =
        plPbt !== null && s1Pbt !== null ? Math.abs(plPbt - s1Pbt) : null;
      checks.push(
        makeReconCheck({
          id: `recon_s1_pbt_${ret.id}`,
          canonicalKey: 's1_pbt',
          category: 'Tax Computation',
          checkName: 'P&L PBT vs Schedule 1 Starting PBT',
          returnId: ret.id,
          financialYear: fy,
          status:
            pbtCrossDiff === null
              ? 'Requires manual review'
              : pbtCrossDiff <= 0.01
              ? 'Passed'
              : 'Failed',
          expectedFormula: 'Section F PBT = Schedule 1 PBT',
          leftLabel: 'Section F PBT (prftLossProfitBfrTax)',
          leftValue: plPbt,
          rightLabel: 'Schedule 1 PBT (profitLossBeforeTax)',
          rightValue: s1Pbt,
          details:
            pbtCrossDiff === null
              ? 'PBT missing'
              : pbtCrossDiff <= 0.01
              ? 'P&L vs Sch. 1 PBT: PASS'
              : `PBT diff: UGX ${formatUgx(pbtCrossDiff)}`,
        })
      );

      const totAdded = v('totAmtAdded');
      const totDed = v('totDeduct');
      const adjCap = v('adjDepreciateCapitl');
      const calcAdj =
        s1Pbt !== null && totAdded !== null && totDed !== null
          ? Number((s1Pbt + totAdded - totDed).toFixed(2))
          : null;
      const adjDiff = calcAdj !== null && adjCap !== null ? Math.abs(calcAdj - adjCap) : null;
      checks.push(
        makeReconCheck({
          id: `recon_s1_adj_${ret.id}`,
          canonicalKey: 's1_adj',
          category: 'Tax Computation',
          checkName: 'Schedule 1 Adjusted Income Arithmetic',
          returnId: ret.id,
          financialYear: fy,
          status:
            adjDiff === null ? 'Requires manual review' : adjDiff <= 0.01 ? 'Passed' : 'Failed',
          expectedFormula: 'PBT + Additions - Deductions = Adjusted Income',
          leftLabel: 'Calculated Adjusted Income',
          leftValue: calcAdj,
          rightLabel: 'Reported Adjusted Income (adjDepreciateCapitl)',
          rightValue: adjCap,
          details:
            adjDiff === null
              ? 'Schedule 1 totals incomplete'
              : adjDiff <= 0.01
              ? 'Sch. 1 adjusted income: PASS'
              : `Adjustment diff: UGX ${formatUgx(adjDiff)}`,
        })
      );

      // Reconcile the Schedule 1 component lines to their reported subtotals.
      const additionKeys = [
        'addDepreciation',
        'entertainExpense',
        'exmptIncmExpense',
        'lossDepreciateAsset',
        'balancingChrg',
        'donation',
        'provBadDebtCredited',
        'addStrtUpCost',
        'unRealForiegnExcLoss',
        'insuranceExpense',
        'miningExpense',
        'aprTotalExpns',
        'othrNonAllowDeduct',
      ];
      const deductionKeys = [
        'exmptIncmLess',
        'insuranceIncm',
        'miningIncm',
        'profitDepreciateAsset',
        'capitalDeduct',
        'researchExpense',
        'unRealForiegnExcGain',
        'provBadDebtsLess',
        'totalWithHeldIncm',
        'totalOthrAllowDed',
      ];
      const sumWhenComplete = (keys: string[]): number | null => {
        const values = keys.map((key) => v(key));
        return values.every((value) => value !== null)
          ? Number((values as number[]).reduce((sum, value) => sum + value, 0).toFixed(2))
          : null;
      };
      const addScheduleSubtotalCheck = (
        id: string,
        canonicalKey: string,
        checkName: string,
        formula: string,
        calculated: number | null,
        reported: number | null,
        calculatedLabel: string,
        reportedLabel: string
      ) => {
        const difference =
          calculated !== null && reported !== null ? Math.abs(calculated - reported) : null;
        checks.push(
          makeReconCheck({
            id: `recon_${id}_${ret.id}`,
            canonicalKey,
            category: 'Tax Computation',
            checkName,
            returnId: ret.id,
            financialYear: fy,
            status:
              difference === null
                ? 'Requires manual review'
                : difference <= 0.01
                ? 'Passed'
                : 'Failed',
            expectedFormula: formula,
            leftLabel: calculatedLabel,
            leftValue: calculated,
            rightLabel: reportedLabel,
            rightValue: reported,
            details:
              difference === null
                ? 'One or more component values or the reported subtotal are unavailable; no zero assumptions applied.'
                : difference <= 0.01
                ? 'Schedule 1 subtotal: PASS'
                : `Subtotal difference: UGX ${formatUgx(difference)}`,
          })
        );
      };
      addScheduleSubtotalCheck(
        's1_additions_sum',
        's1_additions_sum',
        'Schedule 1 Non-Allowable Additions: Component Sum vs Total',
        'Sum of Schedule 1 additions = Total Additions (totAmtAdded)',
        sumWhenComplete(additionKeys),
        totAdded,
        'Calculated Sum of Additions',
        'Reported Total Additions'
      );
      addScheduleSubtotalCheck(
        's1_deductions_sum',
        's1_deductions_sum',
        'Schedule 1 Allowable Deductions: Component Sum vs Total',
        'Sum of Schedule 1 deductions = Total Deductions (totDeduct)',
        sumWhenComplete(deductionKeys),
        totDed,
        'Calculated Sum of Deductions',
        'Reported Total Deductions'
      );

      // Bridge adjusted business income through capital gains/losses and prior-year losses.
      const capitalGain = v('incmCapitalGain');
      const capitalLossAmount = v('capitalLoss');
      const businessBeforePriorLosses = v('chrgIncProfitBsns');
      const calculatedBusinessBeforePriorLosses =
        adjCap !== null && capitalGain !== null && capitalLossAmount !== null
          ? Number((adjCap + capitalGain - capitalLossAmount).toFixed(2))
          : null;
      addScheduleSubtotalCheck(
        's1_before_losses',
        's1_before_losses',
        'Schedule 1 Business Income Before Prior-Year Losses',
        'Adjusted Business Income + Capital Gains - Capital Losses = Business Income Before Prior-Year Losses',
        calculatedBusinessBeforePriorLosses,
        businessBeforePriorLosses,
        'Calculated Business Income Before Prior-Year Losses',
        'Reported Business Income Before Prior-Year Losses'
      );
      const priorYearLosses = v('lossPrvsYear');
      const chargeableBusinessIncome = v('incmBsnsActvty');
      const calculatedChargeableBusinessIncome =
        businessBeforePriorLosses !== null && priorYearLosses !== null
          ? Number((businessBeforePriorLosses - priorYearLosses).toFixed(2))
          : null;
      addScheduleSubtotalCheck(
        's1_chargeable_income',
        's1_chargeable_income',
        'Schedule 1 Chargeable Business Income After Prior-Year Losses',
        'Business Income Before Prior-Year Losses - Assessed Losses Brought Forward = Chargeable Business Income',
        calculatedChargeableBusinessIncome,
        chargeableBusinessIncome,
        'Calculated Chargeable Business Income',
        'Reported Chargeable Business Income'
      );

      // Schedule 1 Chargeable Income vs Section C Chargeable Income
      const chrgS1 = v('incmBsnsActvty');
      const chrgSecC = v('chrgIncmTaxAsetBusiness');
      const chrgDiff =
        chrgS1 !== null && chrgSecC !== null ? Math.abs(chrgS1 - chrgSecC) : null;
      checks.push(
        makeReconCheck({
          id: `recon_s1_secc_${ret.id}`,
          canonicalKey: 's1_secc',
          category: 'Tax Computation',
          checkName: 'Schedule 1 Chargeable Income vs Section C',
          returnId: ret.id,
          financialYear: fy,
          status:
            chrgDiff === null ? 'Requires manual review' : chrgDiff <= 0.01 ? 'Passed' : 'Failed',
          expectedFormula: 'Schedule 1 Chargeable = Section C Chargeable',
          leftLabel: 'Schedule 1 Chargeable Income (incmBsnsActvty)',
          leftValue: chrgS1,
          rightLabel: 'Section C Business Income (chrgIncmTaxAsetBusiness)',
          rightValue: chrgSecC,
          details:
            chrgDiff === null
              ? 'Chargeable income missing'
              : chrgDiff <= 0.01
              ? 'Chargeable income: PASS'
              : `Chargeable income diff: UGX ${formatUgx(chrgDiff)}`,
        })
      );

      // Section C tax calculation using the rate actually reported in the return.
      const sectionCBusinessIncome = v('chrgIncmTaxAsetBusiness');
      const sectionCBusinessRate = v('chrgIncmTaxAsetBsnsTaxRate');
      const sectionCBusinessTax = v('chrgIncmTaxAsetBsnsTaxAmnt');
      const calculatedSectionCBusinessTax =
        sectionCBusinessIncome !== null && sectionCBusinessRate !== null
          ? Number((sectionCBusinessIncome * sectionCBusinessRate / 100).toFixed(2))
          : null;
      addScheduleSubtotalCheck(
        'section_c_business_tax',
        'section_c_business_tax',
        'Section C Business Income Tax Calculation',
        'Chargeable Business Income × Reported Tax Rate ÷ 100 = Business Income Tax',
        calculatedSectionCBusinessTax,
        sectionCBusinessTax,
        'Calculated Business Income Tax',
        'Reported Business Income Tax'
      );

      // The current saved URA return template carries withholding tax in the
      // withholding schedule total; it does not expose a separate Section H
      // withholding-credit input. Use the schedule total once in the Section H
      // aggregate-credit reconciliation rather than comparing it to a missing
      // duplicate field.
      const provisionalTaxPaid = v('compuTaxLiaTotProvTax');
      const sectionHTaxWithheld = v('schWthdGrossTax');
      const selfAssessmentTaxPaid = v('compuTaxLiaSelfAss');
      const reportedTotalTaxPaid = v('compuTaxLiaTotTaxPaid');
      const calculatedTotalTaxPaid =
        provisionalTaxPaid !== null &&
        sectionHTaxWithheld !== null &&
        selfAssessmentTaxPaid !== null
          ? Number((provisionalTaxPaid + sectionHTaxWithheld + selfAssessmentTaxPaid).toFixed(2))
          : null;
      addScheduleSubtotalCheck(
        'section_h_total_credits',
        'section_h_total_credits',
        'Section H Total Tax Credits / Paid Arithmetic',
        'Provisional Tax + Tax Withheld + Self-Assessment Tax Paid = Total Tax Credits / Paid',
        calculatedTotalTaxPaid,
        reportedTotalTaxPaid,
        'Calculated Total Tax Credits / Paid',
        'Reported Total Tax Credits / Paid'
      );

      const aggregateTaxLiability = v('compuTaxLiaAggregateTaxLia');
      const reportedTaxPayable = v('incomeTaxPayableNewlyAdded');
      const reportedTaxRefund = v('compuTaxLiaRefund');
      const expectedTaxPayable =
        aggregateTaxLiability !== null && reportedTotalTaxPaid !== null
          ? Number(Math.max(0, aggregateTaxLiability - reportedTotalTaxPaid).toFixed(2))
          : null;
      const expectedTaxRefund =
        aggregateTaxLiability !== null && reportedTotalTaxPaid !== null
          ? Number(Math.max(0, reportedTotalTaxPaid - aggregateTaxLiability).toFixed(2))
          : null;
      addScheduleSubtotalCheck(
        'section_h_net_payable',
        'section_h_net_payable',
        'Section H Net Tax Payable',
        'Maximum of (Aggregate Tax Liability - Total Tax Credits / Paid, 0) = Net Tax Payable',
        expectedTaxPayable,
        reportedTaxPayable,
        'Calculated Net Tax Payable',
        'Reported Net Tax Payable'
      );
      addScheduleSubtotalCheck(
        'section_h_refund',
        'section_h_refund',
        'Section H Tax Refundable',
        'Maximum of (Total Tax Credits / Paid - Aggregate Tax Liability, 0) = Tax Refundable',
        expectedTaxRefund,
        reportedTaxRefund,
        'Calculated Tax Refundable',
        'Reported Tax Refundable'
      );

      // P&L Tax Expense vs Section C/H Assessed Tax
      const plTax = v('prftLossProvIncmTax');
      const assessedTax = v('compuTaxLiaAggregateTaxLia') ?? v('chrgIncmTaxAsetBsnsTaxAmnt');
      const taxDiff = plTax !== null && assessedTax !== null ? Math.abs(plTax - assessedTax) : null;
      if (plTax !== null || assessedTax !== null) {
        checks.push(
          makeReconCheck({
            id: `recon_tax_prov_${ret.id}`,
            canonicalKey: 'tax_prov',
            category: 'Tax Computation',
            checkName: 'P&L Income Tax Expense vs Self-Assessed Tax',
            returnId: ret.id,
            financialYear: fy,
            status:
              taxDiff === null
                ? 'Requires manual review'
                : taxDiff <= 0.01
                ? 'Passed'
                : 'Requires manual review',
            expectedFormula: 'P&L Tax Expense = Assessed Tax (before deferred tax)',
            leftLabel: 'P&L Income Tax Expense (prftLossProvIncmTax)',
            leftValue: plTax,
            rightLabel: 'Self-Assessed Tax (compuTaxLiaAggregateTaxLia)',
            rightValue: assessedTax,
            details:
              taxDiff === null
                ? 'P&L tax or assessed tax missing'
                : taxDiff <= 0.01
                ? 'Tax provision vs assessed: PASS'
                : `Tax provision vs assessed diff: UGX ${formatUgx(taxDiff)}`,
          })
        );
      }
    } else {
      checks.push(
        makeReconCheck({
          id: `recon_s1_missing_${ret.id}`,
          canonicalKey: 's1_missing',
          category: 'Tax Computation',
          checkName: 'Schedule 1 Tax Computation Availability',
          returnId: ret.id,
          financialYear: fy,
          status: 'Requires manual review',
          expectedFormula: 'Schedule 1 present in return',
          leftLabel: 'Schedule 1 Status',
          leftValue: null,
          rightLabel: 'Required',
          rightValue: null,
          details: 'Schedule 1 unavailable in HTML return',
        })
      );
    }

    // 8. Schedule 2 Wear & Tear Checks
    if (ret.sectionAvailability.wearAndTear) {
      const capDedS1 = v('capitalDeduct');
      const totalAllowS2 = v('totalAllowance');
      const capDiff =
        capDedS1 !== null && totalAllowS2 !== null ? Math.abs(capDedS1 - totalAllowS2) : null;
      checks.push(
        makeReconCheck({
          id: `recon_wt_s1_${ret.id}`,
          canonicalKey: 'wt_s1',
          category: 'Wear & Tear',
          checkName: 'Schedule 2 Capital Allowances vs Schedule 1 Deduction',
          returnId: ret.id,
          financialYear: fy,
          status:
            capDiff === null ? 'Requires manual review' : capDiff <= 0.01 ? 'Passed' : 'Failed',
          expectedFormula: 'Schedule 2 Total Allowance = Schedule 1 Deduction',
          leftLabel: 'Schedule 2 Total Allowance (totalAllowance)',
          leftValue: totalAllowS2,
          rightLabel: 'Schedule 1 Capital Deduction (capitalDeduct)',
          rightValue: capDedS1,
          details:
            capDiff === null
              ? 'Capital allowance missing'
              : capDiff <= 0.01
              ? 'Capital allowance link: PASS'
              : `Allowance diff: UGX ${formatUgx(capDiff)}`,
        })
      );

      // Part 3: class-level allowance/closing WDV arithmetic and complete vertical totals.
      // Missing class inputs must never be silently treated as zero.
      const totalRow = ret.wearAndTearClasses.find((c) => c.classKey === 'Total');
      const classRows = ret.wearAndTearClasses.filter((c) => c.classKey !== 'Total');
      const periodStart = ret.metadata.periodFrom.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      const periodStartTimestamp =
        periodStart !== null
          ? Date.UTC(Number(periodStart[3]), Number(periodStart[2]) - 1, Number(periodStart[1]))
          : null;
      const threeClassRegimeApplies =
        periodStartTimestamp !== null && periodStartTimestamp >= Date.UTC(2021, 6, 1);
      const legacyFourClassRegimeApplies =
        periodStartTimestamp !== null && periodStartTimestamp < Date.UTC(2021, 6, 1);
      // The 1 July 2021 amendment reduced the statutory pools from four classes
      // (40/35/30/20) to three (40/30/20). The retained URA HTML form still has
      // four class columns; in the amended layout the first three columns map
      // to the three statutory pools and the fourth is legacy / review-only.
      // Never assume a regime when the return period is unavailable.
      const classRates: Partial<Record<'40' | '35' | '30' | '20', number>> =
        threeClassRegimeApplies
          ? { '40': 0.40, '35': 0.30, '30': 0.20 }
          : legacyFourClassRegimeApplies
          ? { '40': 0.40, '35': 0.35, '30': 0.30, '20': 0.20 }
          : {};
      const activeClassRows = threeClassRegimeApplies
        ? classRows.filter((row) => row.classKey !== '20')
        : classRows;
      if (!threeClassRegimeApplies && !legacyFourClassRegimeApplies) {
        checks.push(
          makeReconCheck({
            id: `recon_wt_regime_unknown_${ret.id}`,
            canonicalKey: 'wt_regime_unknown',
            category: 'Wear & Tear',
            checkName: 'Depreciation Regime Cannot Be Determined',
            returnId: ret.id,
            financialYear: fy,
            status: 'Requires manual review',
            expectedFormula: 'Return period start date determines the applicable statutory depreciation classes',
            leftLabel: 'Return Period Start',
            leftValue: null,
            rightLabel: 'Applicable regime',
            rightValue: null,
            details: 'The return period start date is missing or not in DD/MM/YYYY format; no depreciation rate regime has been assumed.',
          })
        );
      }
      const metricFields = [
        { key: 'openingWdv', label: 'Opening WDV', pick: (r: (typeof classRows)[number]) => r.openingWdv },
        { key: 'additions', label: 'Additions', pick: (r: (typeof classRows)[number]) => r.additions },
        { key: 'disposals', label: 'Disposals', pick: (r: (typeof classRows)[number]) => r.disposals },
        { key: 'netAmount', label: 'Net Amount', pick: (r: (typeof classRows)[number]) => r.netAmount },
        { key: 'wearAndTearAllowance', label: 'Wear & Tear Allowance', pick: (r: (typeof classRows)[number]) => r.wearAndTearAllowance },
        { key: 'closingWdv', label: 'Closing WDV', pick: (r: (typeof classRows)[number]) => r.closingWdv },
      ];

      for (const metric of metricFields) {
        const classValues = activeClassRows.map((row) => getEffectiveFieldValue(metric.pick(row)));
        const totalValue = totalRow ? getEffectiveFieldValue(metric.pick(totalRow)) : null;
        const expectedClassCount = threeClassRegimeApplies ? 3 : 4;
        const allClassesPresent = activeClassRows.length === expectedClassCount && classValues.every((value) => value !== null);
        const calculatedTotal = allClassesPresent
          ? Number((classValues as number[]).reduce((sum, value) => sum + value, 0).toFixed(2))
          : null;
        const difference =
          calculatedTotal !== null && totalValue !== null
            ? Math.abs(calculatedTotal - totalValue)
            : null;
        const missingCount = classValues.filter((value) => value === null).length;
        checks.push(
          makeReconCheck({
            id: `recon_wt_sum_${metric.key}_${ret.id}`,
            canonicalKey: `wt_sum_${metric.key}`,
            category: 'Wear & Tear',
            checkName: `Schedule 2 ${threeClassRegimeApplies ? 'Classes I–III' : 'Classes I–IV'} ${metric.label} Sum vs Total`,
            returnId: ret.id,
            financialYear: fy,
            status:
              difference === null
                ? 'Requires manual review'
                : difference <= 0.01
                ? 'Passed'
                : 'Failed',
            expectedFormula: `Sum of statutory class columns = reported Total ${metric.label}`,
            leftLabel: `Calculated statutory class columns ${metric.label}`,
            leftValue: calculatedTotal,
            rightLabel: `Reported Total ${metric.label}`,
            rightValue: totalValue,
            details:
              difference === null
                ? `Cannot reconcile: ${missingCount} statutory class value(s) missing or total field unavailable; ${expectedClassCount} active class rows are required.`
                : difference <= 0.01
                ? `${threeClassRegimeApplies ? 'Classes I–III' : 'Classes I–IV'} ${metric.label} total: PASS`
                : `${metric.label} total mismatch: UGX ${formatUgx(difference)}`,
          })
        );
      }

      // Independently recalculate the declining-balance allowance from the
      // reported net amount and the prescribed class rate, without replacing
      // the taxpayer's reported allowance or closing WDV.
      for (const row of classRows) {
        const openingWdv = getEffectiveFieldValue(row.openingWdv);
        const additions = getEffectiveFieldValue(row.additions);
        const disposals = getEffectiveFieldValue(row.disposals);
        const netAmount = getEffectiveFieldValue(row.netAmount);
        const reportedAllowance = getEffectiveFieldValue(row.wearAndTearAllowance);
        const reportedClosingWdv = getEffectiveFieldValue(row.closingWdv);
        const rate = classRates[row.classKey as keyof typeof classRates];

        if (threeClassRegimeApplies && row.classKey === '20') {
          const legacyValues = [
            openingWdv,
            additions,
            disposals,
            netAmount,
            reportedAllowance,
            reportedClosingWdv,
          ];
          if (legacyValues.some((value) => value !== null && value !== 0)) {
            checks.push(
              makeReconCheck({
                id: `recon_wt_legacy_class4_${ret.id}`,
                canonicalKey: 'wt_legacy_class4',
                category: 'Wear & Tear',
                checkName: 'Legacy Class IV Column Requires Classification Review',
                returnId: ret.id,
                financialYear: fy,
                status: 'Requires manual review',
                expectedFormula: 'Post-1 July 2021 depreciation regime has three statutory classes',
                leftLabel: 'Legacy Class IV values present',
                leftValue: 1,
                rightLabel: 'Current statutory class IV',
                rightValue: null,
                details: 'A non-zero amount appears in the fourth legacy column. Verify the applicable transitional treatment and classification before relying on the allowance.',
              })
            );
          }
          continue;
        }

        if (rate === undefined) continue;

        const calculatedNetAmount =
          openingWdv !== null && additions !== null && disposals !== null
            ? Number((openingWdv + additions - disposals).toFixed(2))
            : null;
        const netAmountDiff =
          calculatedNetAmount !== null && netAmount !== null
            ? Math.abs(calculatedNetAmount - netAmount)
            : null;
        checks.push(
          makeReconCheck({
            id: `recon_wt_net_${row.classKey}_${ret.id}`,
            canonicalKey: `wt_net_${row.classKey}`,
            category: 'Wear & Tear',
            checkName: `${row.className} Net Depreciation Base Arithmetic`,
            returnId: ret.id,
            financialYear: fy,
            status:
              netAmountDiff === null
                ? 'Requires manual review'
                : netAmountDiff <= 0.01
                ? 'Passed'
                : 'Failed',
            expectedFormula: 'Opening WDV + Additions - Disposals = Net Amount',
            leftLabel: 'Calculated Net Amount',
            leftValue: calculatedNetAmount,
            rightLabel: 'Reported Net Amount',
            rightValue: netAmount,
            details:
              netAmountDiff === null
                ? 'Opening WDV, additions, disposals or net amount unavailable'
                : netAmountDiff <= 0.01
                ? 'Net depreciation base: PASS'
                : `Net amount differs by UGX ${formatUgx(netAmountDiff)}`,
          })
        );

        const expectedAllowance =
          netAmount !== null ? Number((netAmount * rate).toFixed(2)) : null;
        const expectedClosing =
          netAmount !== null && reportedAllowance !== null
            ? Number((netAmount - reportedAllowance).toFixed(2))
            : null;
        const allowanceDiff =
          expectedAllowance !== null && reportedAllowance !== null
            ? Math.abs(expectedAllowance - reportedAllowance)
            : null;
        checks.push(
          makeReconCheck({
            id: `recon_wt_rate_${row.classKey}_${ret.id}`,
            canonicalKey: `wt_rate_${row.classKey}`,
            category: 'Wear & Tear',
            checkName: `${row.className} Allowance Rate Check (${row.rateLabel})`,
            returnId: ret.id,
            financialYear: fy,
            status:
              allowanceDiff === null
                ? 'Requires manual review'
                : allowanceDiff <= 0.01
                ? 'Passed'
                : 'Failed',
            expectedFormula: `Net Amount × ${(rate * 100).toFixed(0)}% = Wear & Tear Allowance`,
            leftLabel: 'Calculated Allowance',
            leftValue: expectedAllowance,
            rightLabel: 'Reported Wear & Tear Allowance',
            rightValue: reportedAllowance,
            details:
              allowanceDiff === null
                ? 'Net amount or reported allowance unavailable'
                : allowanceDiff <= 0.01
                ? 'Class allowance rate: PASS'
                : `Allowance differs from rate calculation by UGX ${formatUgx(allowanceDiff)}`,
          })
        );

        const closingDiff =
          expectedClosing !== null && reportedClosingWdv !== null
            ? Math.abs(expectedClosing - reportedClosingWdv)
            : null;
        checks.push(
          makeReconCheck({
            id: `recon_wt_close_${row.classKey}_${ret.id}`,
            canonicalKey: `wt_close_${row.classKey}`,
            category: 'Wear & Tear',
            checkName: `${row.className} Closing WDV Arithmetic`,
            returnId: ret.id,
            financialYear: fy,
            status:
              closingDiff === null
                ? 'Requires manual review'
                : closingDiff <= 0.01
                ? 'Passed'
                : 'Failed',
            expectedFormula: 'Net Amount - Wear & Tear Allowance = Closing WDV',
            leftLabel: 'Calculated Closing WDV',
            leftValue: expectedClosing,
            rightLabel: 'Reported Closing WDV',
            rightValue: reportedClosingWdv,
            details:
              closingDiff === null
                ? 'Net amount, allowance or closing WDV unavailable'
                : closingDiff <= 0.01
                ? 'Closing WDV arithmetic: PASS'
                : `Closing WDV differs by UGX ${formatUgx(closingDiff)}`,
          })
        );
      }
    }

    // 9. Blank/Missing fields summary check
    const blankFields = Object.values(ret.fields).filter((f) => st(f.key) === 'blank');
    if (blankFields.length > 0) {
      checks.push(
        makeReconCheck({
          id: `recon_blanks_${ret.id}`,
          canonicalKey: 'blanks',
          category: 'Data Completeness',
          checkName: 'Blank Numeric Inputs in Return HTML',
          returnId: ret.id,
          financialYear: fy,
          status: 'Requires manual review',
          expectedFormula: 'Active numeric cells populated',
          leftLabel: 'Blank Fields Count',
          leftValue: blankFields.length,
          rightLabel: 'Expected Blank Fields',
          rightValue: 0,
          details: `${blankFields.length} blank field(s): ${blankFields
            .slice(0, 4)
            .map((f) => f.label)
            .join(', ')}${blankFields.length > 4 ? ` (+${blankFields.length - 4})` : ''}`,
        })
      );
    }

    // 10. Multi-year cross-checks (Current vs Previous Return)
    if (i > 0) {
      const prev = sortedReturns[i - 1];
      const prevFy = prev.metadata.financialYear;

      // Duplicate FY check
      if (prevFy === fy) {
        checks.push(
          makeReconCheck({
            id: `recon_dup_fy_${prev.id}_${ret.id}`,
            canonicalKey: 'dup_fy',
            category: 'Data Completeness',
            checkName: 'Duplicate Financial Year Upload',
            returnId: ret.id,
            financialYear: fy,
            status: 'Requires manual review',
            expectedFormula: 'One primary return per FY',
            leftLabel: prev.fileName,
            leftValue: 1,
            rightLabel: ret.fileName,
            rightValue: 1,
            details: `Multiple files for ${fy} (${prev.fileName}, ${ret.fileName})`,
          })
        );
      }

      // Opening Stock vs Prior Closing Stock
      const prevCloseStock = getEffectiveFieldValue(prev.fields['appFundTotalInventory']);
      const currOpenStock = v('prftLossOpenStock');
      if (prevCloseStock !== null && currOpenStock !== null) {
        const stockCarryDiff = Math.abs(currOpenStock - prevCloseStock);
        checks.push(
          makeReconCheck({
            id: `recon_stock_roll_${prev.id}_${ret.id}`,
            canonicalKey: 'stock_roll',
            category: 'Cross-Statement',
            checkName: 'Stock Continuity (Prior Closing → Opening)',
            returnId: ret.id,
            financialYear: `${prevFy} → ${fy}`,
            status: stockCarryDiff <= 1 ? 'Passed' : 'Failed',
            expectedFormula: 'Prior Closing Inventory = Current Opening Stock',
            leftLabel: `${prevFy} Closing Inventory`,
            leftValue: prevCloseStock,
            rightLabel: `${fy} Opening Stock`,
            rightValue: currOpenStock,
            details:
              stockCarryDiff <= 1
                ? 'Stock continuity: PASS'
                : `Stock diff: UGX ${formatUgx(stockCarryDiff)}`,
          })
        );
      }

      // Retained Earnings Roll-forward: Prior RE + Current PAT - Proposed Dividends = Current RE
      const prevRe = getEffectiveFieldValue(prev.fields['scrFundProfitLoss']);
      const currPat = v('prftLossProfitAfterTax');
      const currDiv = v('prftLossPropsdDividend');
      const currRe = v('scrFundProfitLoss');
      if (prevRe !== null && currPat !== null && currRe !== null) {
        const expectedRe =
          currDiv !== null ? Number((prevRe + currPat - currDiv).toFixed(2)) : null;
        const reRollDiff =
          expectedRe !== null ? Math.abs(expectedRe - currRe) : null;
        checks.push(
          makeReconCheck({
            id: `recon_re_roll_${prev.id}_${ret.id}`,
            canonicalKey: 're_roll',
            category: 'Cross-Statement',
            checkName: 'Retained Earnings Roll-Forward',
            returnId: ret.id,
            financialYear: `${prevFy} → ${fy}`,
            status:
              reRollDiff === null
                ? 'Requires manual review'
                : reRollDiff <= 0.01
                ? 'Passed'
                : reRollDiff <= TOLERANCE
                ? 'Requires manual review'
                : 'Failed',
            expectedFormula: 'Prior RE + PAT - Reported Proposed Dividends = Closing RE (verify appropriation basis)',
            leftLabel: 'Calculated Retained Earnings',
            leftValue: expectedRe,
            rightLabel: `Reported ${fy} Retained Earnings`,
            rightValue: currRe,
            details:
              reRollDiff === null
                ? 'Proposed dividends are unavailable; retained earnings continuity cannot be concluded.'
                : reRollDiff <= 0.01
                ? 'RE roll-forward: PASS'
                : `RE roll-forward diff: UGX ${formatUgx(reRollDiff)}`,
          })
        );
      }

      // Wear & Tear Closing WDV vs Next Year Opening WDV
      const prevWdvEnd = getEffectiveFieldValue(prev.fields['wdvAtEndYearTotal']);
      const currClassRows = ret.wearAndTearClasses.filter((c) => c.classKey !== 'Total');
      const currOpeningValues = currClassRows.map((row) => getEffectiveFieldValue(row.openingWdv));
      const currOpeningComplete =
        currClassRows.length === 4 && currOpeningValues.every((value) => value !== null);
      const currOpenSum = currOpeningComplete
        ? Number((currOpeningValues as number[]).reduce((sum, value) => sum + value, 0).toFixed(2))
        : null;
      if (prevWdvEnd !== null && currClassRows.length > 0) {
        const wdvDiff =
          currOpenSum !== null ? Math.abs(prevWdvEnd - currOpenSum) : null;
        checks.push(
          makeReconCheck({
            id: `recon_wdv_roll_${prev.id}_${ret.id}`,
            canonicalKey: 'wt_wdv_roll',
            category: 'Wear & Tear',
            checkName: 'Wear & Tear WDV Continuity (Prior Closing → Opening)',
            returnId: ret.id,
            financialYear: `${prevFy} → ${fy}`,
            status:
              wdvDiff === null
                ? 'Requires manual review'
                : wdvDiff <= 1
                ? 'Passed'
                : 'Failed',
            expectedFormula: 'Prior Closing WDV = Sum of Current Class I–IV Opening WDV',
            leftLabel: `${prevFy} Closing WDV`,
            leftValue: prevWdvEnd,
            rightLabel: `${fy} Sum of Class Opening WDV`,
            rightValue: currOpenSum,
            details:
              wdvDiff === null
                ? 'Current-year class opening WDV is incomplete; continuity cannot be concluded.'
                : wdvDiff <= 1
                ? 'WDV continuity: PASS'
                : `WDV diff: UGX ${formatUgx(wdvDiff)}`,
          })
        );
      }
    }
    // 11. External Declaration & 3rd-Party Cross-Checks (VAT, EFRIS, IFMIS, WHT)
    const extYear = externalVariances.find((e) => e.returnId === ret.id);
    if (extYear) {
      const formulaByKey: Record<string, string> = {
        ext_vat: 'P&L Sales = VAT Return Sales',
        ext_efris: 'P&L Sales = EFRIS Issued Sales',
        ext_ifmis: 'P&L Sales >= IFMIS Govt Receipts',
        ext_wht_sales: 'P&L Sales >= WHT 3rd-Party Supplies',
        ext_vat_purch: 'P&L Purchases = VAT Return Purchases',
        ext_efris_purch: 'P&L Purchases = EFRIS Purchases',
        ext_wht_purch: 'P&L Outgoings >= WHT Purchases',
        ext_wht_credit: 'Income Tax Return WHT schedule total = taxpayer-matched third-party WHT deducted',
        ext_paye: 'P&L Staff Costs = PAYE Gross Emoluments (mapped basis)',
        ext_paye_remittance: 'PAYE Tax Deducted = PAYE Tax Remitted',
      };
      const checkNameByKey: Record<string, string> = {
        ext_vat: 'Sales vs VAT Declarations',
        ext_efris: 'Sales vs EFRIS Declarations',
        ext_ifmis: 'Sales vs IFMIS Government Payments',
        ext_wht_sales: 'Sales vs WHT Third-Party Supplies',
        ext_vat_purch: 'Purchases vs VAT Declarations',
        ext_efris_purch: 'Purchases vs EFRIS Purchases',
        ext_wht_purch: 'Claimed Purchases/Expenses vs WHT Purchases',
        ext_wht_credit: 'WHT Credits vs Third-Party Deductions',
        ext_paye: 'Staff Costs vs PAYE Gross Emoluments',
        ext_paye_remittance: 'PAYE Deducted vs Remitted',
      };
      for (const item of [...extYear.salesRows, ...extYear.expenseRows]) {
        if (item.externalAmount === null) continue;
        checks.push(
          makeReconCheck({
            id: `recon_${item.id}_${ret.id}`,
            canonicalKey: item.id,
            category: 'External Declarations',
            checkName: checkNameByKey[item.id] || item.sourceLabel,
            returnId: ret.id,
            financialYear: fy,
            status:
              item.status === 'PASS'
                ? 'Passed'
                : item.status === 'FAILED'
                ? 'Failed'
                : 'Requires manual review',
            expectedFormula: formulaByKey[item.id] || `${item.returnBaselineLabel} vs ${item.sourceLabel}`,
            leftLabel: item.returnBaselineLabel,
            leftValue: item.returnAmount,
            rightLabel: item.sourceLabel,
            rightValue: item.externalAmount,
            details: item.finding,
          })
        );
      }
    }
  }

  return checks;
}

export interface PivotedReconciliationCell {
  returnId: string;
  financialYear: string;
  status: StandardCheckStatus;
  difference: number | null;
  displayText: string;
  note: string;
}

export interface PivotedReconciliationRow {
  canonicalKey: string;
  category: ReconciliationCheck['category'];
  checkName: string;
  expectedFormula: string;
  cellsByReturnId: Record<string, PivotedReconciliationCell>;
}

const RECON_ROW_ORDER: string[] = [
  'bs_eq',
  'fa_nbv',
  'nca',
  'inv_comp',
  'inv_pl',
  'cf_recon',
  'gp',
  'pbt',
  'other_exp',
  're_cf',
  'stock_roll',
  're_roll',
  'wt_s1',
  'wt_part3_open',
  'wt_wdv_roll',
  's1_pbt',
  's1_adj',
  's1_secc',
  'tax_prov',
  's1_missing',
  'ext_vat',
  'ext_efris',
  'ext_ifmis',
  'ext_wht_sales',
  'ext_vat_purch',
  'ext_efris_purch',
  'ext_wht_purch',
  'ext_paye',
  'ext_paye_remittance',
  'blanks',
  'dup_fy',
];

export function buildPivotedReconciliationRows(
  sortedReturns: ParsedReturn[],
  reconChecks: ReconciliationCheck[],
  cashFlows: CashFlowStatement[] = []
): PivotedReconciliationRow[] {
  if (sortedReturns.length === 0) return [];

  const mapStatus = (s: ReconciliationCheck['status']): StandardCheckStatus => {
    if (s === 'Passed') return 'PASS';
    if (s === 'Failed') return 'FAILED';
    if (s === 'Not applicable') return 'NOT APPLICABLE';
    return 'REVIEW';
  };

  const rowMap = new Map<string, PivotedReconciliationRow>();

  const ensureRow = (
    canonicalKey: string,
    category: ReconciliationCheck['category'],
    checkName: string,
    expectedFormula: string
  ): PivotedReconciliationRow => {
    let row = rowMap.get(canonicalKey);
    if (!row) {
      row = {
        canonicalKey,
        category,
        checkName,
        expectedFormula,
        cellsByReturnId: {},
      };
      rowMap.set(canonicalKey, row);
    }
    return row;
  };

  // 1. Populate executed ReconciliationChecks aligned by returnId
  for (const chk of reconChecks) {
    const cKey = chk.canonicalKey || chk.checkName;
    const row = ensureRow(cKey, chk.category, chk.checkName, chk.expectedFormula);
    if (!chk.returnId) continue;

    const st = mapStatus(chk.status);
    let displayText: string = st;
    if (st === 'PASS') {
      displayText = 'PASS';
    } else if (chk.difference !== null && Math.abs(chk.difference) > 0.01) {
      displayText = `${st} (Diff: UGX ${formatSignedUgx(chk.difference)})`;
    } else if (cKey === 'wt_part3_open' && chk.rightValue === null) {
      displayText = 'INSUFFICIENT DATA (Total blank)';
    } else if (cKey === 'blanks' && chk.leftValue !== null) {
      displayText = `REVIEW (${chk.leftValue} blank)`;
    }

    row.cellsByReturnId[chk.returnId] = {
      returnId: chk.returnId,
      financialYear: chk.financialYear,
      status:
        cKey === 'wt_part3_open' && chk.rightValue === null
          ? 'INSUFFICIENT DATA'
          : st,
      difference: chk.difference,
      displayText,
      note: chk.details,
    };
  }

  // 2. Cash Flow Reconciliation row (derived from CashFlowStatement per FY)
  if (cashFlows.length > 0) {
    const cfRow = ensureRow(
      'cf_recon',
      'Cash Flow',
      'Cash Flow Reconciliation (Calculated vs BS Cash)',
      'Opening Cash + Net Cash Flow = BS Closing Cash'
    );
    for (const ret of sortedReturns) {
      const cf = cashFlows.find((c) => c.returnId === ret.id);
      if (!cf) {
        cfRow.cellsByReturnId[ret.id] = {
          returnId: ret.id,
          financialYear: ret.metadata.financialYear,
          status: 'NOT APPLICABLE',
          difference: null,
          displayText: 'NOT APPLICABLE',
          note: 'No cash flow statement',
        };
      } else if (!cf.previousFinancialYear) {
        cfRow.cellsByReturnId[ret.id] = {
          returnId: ret.id,
          financialYear: cf.financialYear,
          status: 'INSUFFICIENT DATA',
          difference: null,
          displayText: 'INSUFFICIENT DATA (Prior BS N/A)',
          note: 'Standalone period; opening cash unavailable',
        };
      } else if (cf.cashVariance === null) {
        cfRow.cellsByReturnId[ret.id] = {
          returnId: ret.id,
          financialYear: cf.financialYear,
          status: 'INSUFFICIENT DATA',
          difference: null,
          displayText: 'INSUFFICIENT DATA',
          note: 'Cash reconciliation incomplete',
        };
      } else if (Math.abs(cf.cashVariance) <= 1 && cf.completenessStatus === 'Complete') {
        cfRow.cellsByReturnId[ret.id] = {
          returnId: ret.id,
          financialYear: cf.financialYear,
          status: 'PASS',
          difference: cf.cashVariance,
          displayText: 'PASS',
          note: 'Reconciles to BS cash',
        };
      } else {
        cfRow.cellsByReturnId[ret.id] = {
          returnId: ret.id,
          financialYear: cf.financialYear,
          status: 'REVIEW',
          difference: cf.cashVariance,
          displayText:
            Math.abs(cf.cashVariance) > 0.01
              ? `REVIEW (Diff: UGX ${formatSignedUgx(cf.cashVariance)})`
              : 'REVIEW (Draft / Partial)',
          note: cf.warnings.join('; ') || 'Partial cash flow',
        };
      }
    }
  }

  // 3. External Declaration Cross-Checks (Sales & Purchases vs VAT, EFRIS, IFMIS, WHT, PAYE)
  const externalSpecs: Array<{
    key: string;
    name: string;
    formula: string;
    missingLabel: string;
    alwaysShow: boolean;
  }> = [
    {
      key: 'ext_vat',
      name: 'Sales vs VAT Declarations',
      formula: 'P&L Sales = VAT Return Sales',
      missingLabel: 'INSUFFICIENT DATA (No VAT return)',
      alwaysShow: true,
    },
    {
      key: 'ext_efris',
      name: 'Sales vs EFRIS Declarations',
      formula: 'P&L Sales = EFRIS Issued Sales',
      missingLabel: 'INSUFFICIENT DATA (No EFRIS data)',
      alwaysShow: true,
    },
    {
      key: 'ext_ifmis',
      name: 'Sales vs IFMIS Government Payments',
      formula: 'P&L Sales >= IFMIS Govt Receipts',
      missingLabel: 'INSUFFICIENT DATA (No IFMIS data)',
      alwaysShow: true,
    },
    {
      key: 'ext_wht_sales',
      name: 'Sales vs WHT Third-Party Supplies',
      formula: 'P&L Sales >= WHT 3rd-Party Supplies',
      missingLabel: 'INSUFFICIENT DATA (No WHT sales)',
      alwaysShow: true,
    },
    {
      key: 'ext_vat_purch',
      name: 'Purchases vs VAT Declarations',
      formula: 'P&L Purchases = VAT Return Purchases',
      missingLabel: 'INSUFFICIENT DATA (No VAT purchases)',
      alwaysShow: true,
    },
    {
      key: 'ext_efris_purch',
      name: 'Purchases vs EFRIS Purchases',
      formula: 'P&L Purchases = EFRIS Purchases',
      missingLabel: 'INSUFFICIENT DATA (No EFRIS purchases)',
      alwaysShow: true,
    },
    {
      key: 'ext_wht_purch',
      name: 'Claimed Purchases/Expenses vs WHT Purchases',
      formula: 'P&L Outgoings >= WHT Purchases',
      missingLabel: 'INSUFFICIENT DATA (No WHT purchases)',
      alwaysShow: true,
    },
    {
      key: 'ext_paye',
      name: 'Employment Costs vs PAYE Declarations',
      formula: 'P&L Staff Costs = PAYE Gross Emoluments',
      missingLabel: 'INSUFFICIENT DATA (No PAYE return)',
      alwaysShow: true,
    },
  ];

  for (const ext of externalSpecs) {
    const existingRow = rowMap.get(ext.key);
    if (!existingRow && !ext.alwaysShow) continue;
    const row = ensureRow(ext.key, 'External Declarations', ext.name, ext.formula);
    for (const ret of sortedReturns) {
      if (!row.cellsByReturnId[ret.id]) {
        row.cellsByReturnId[ret.id] = {
          returnId: ret.id,
          financialYear: ret.metadata.financialYear,
          status: 'INSUFFICIENT DATA',
          difference: null,
          displayText: ext.missingLabel,
          note: 'External schedule not uploaded',
        };
      }
    }
  }

  // 4. Fill missing FY cells cleanly (e.g. Base Year for multi-year continuity checks -> NOT APPLICABLE)
  const multiYearKeys = new Set(['stock_roll', 're_roll', 'wt_wdv_roll']);
  for (const row of rowMap.values()) {
    sortedReturns.forEach((ret, idx) => {
      if (!row.cellsByReturnId[ret.id]) {
        const isBaseYearMultiCheck = idx === 0 && multiYearKeys.has(row.canonicalKey);
        row.cellsByReturnId[ret.id] = {
          returnId: ret.id,
          financialYear: ret.metadata.financialYear,
          status: 'NOT APPLICABLE',
          difference: null,
          displayText: isBaseYearMultiCheck ? 'NOT APPLICABLE (Base year)' : 'NOT APPLICABLE',
          note: isBaseYearMultiCheck ? 'Requires prior period' : 'Not triggered for period',
        };
      }
    });
  }

  // Order rows cleanly
  return Array.from(rowMap.values()).sort((a, b) => {
    const ia = RECON_ROW_ORDER.indexOf(a.canonicalKey);
    const ib = RECON_ROW_ORDER.indexOf(b.canonicalKey);
    const ra = ia === -1 ? 999 : ia;
    const rb = ib === -1 ? 999 : ib;
    return ra !== rb ? ra - rb : a.checkName.localeCompare(b.checkName);
  });
}

/** Describes the statutory pool regime from the declared return-period start; unknown dates never receive an assumed rate set. */
export function getCapitalAllowanceRegimeGuidance(periodFrom: string): string {
  const match = periodFrom.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const timestamp = match
    ? Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1]))
    : null;
  if (timestamp === null) {
    return 'Verify the applicable statutory depreciation regime for the return period, class mapping, asset additions/disposals and supporting invoices; period start is unavailable.';
  }
  return timestamp < Date.UTC(2021, 6, 1)
    ? 'Verify the pre-1 July 2021 four-pool regime (40%, 35%, 30% and 20%), asset class mapping, additions/disposals and supporting invoices.'
    : 'Verify the post-1 July 2021 three-pool regime (40%, 30% and 20%), legacy fourth-column treatment, asset class mapping and supporting invoices.';
}

/** Returns an expense-to-sales percentage only where both source amounts are available and sales are positive. */
export function calculateExpenseToSalesRatio(expenses: number | null, sales: number | null): number | null {
  if (expenses === null || sales === null || !Number.isFinite(expenses) || !Number.isFinite(sales) || sales <= 0) {
    return null;
  }
  return Number(((expenses / sales) * 100).toFixed(2));
}

/** A ratio movement is a review lead only; no industry benchmark or deductibility conclusion is inferred. */
export function hasMaterialExpenseRatioIncrease(previousRatio: number | null, currentRatio: number | null): boolean {
  return previousRatio !== null && currentRatio !== null && currentRatio - previousRatio >= 5;
}

export function runRiskAnalysis(
  sortedReturns: ParsedReturn[],
  reconChecks: ReconciliationCheck[],
  externalRecords: ExternalSummaryRecord[] = []
): RiskFlag[] {
  const risks: RiskFlag[] = [];
  if (sortedReturns.length === 0) return risks;

  // Single-year structural & ratio indicators
  for (const ret of sortedReturns) {
    const ind = computeYearIndicators(ret);
    const fy = ret.metadata.financialYear;
    const capitalAllowanceRegimeNote = getCapitalAllowanceRegimeGuidance(ret.metadata.periodFrom);

    // 0. Short Accounting Period detection (< 330 days) — flag explicitly without annualizing
    const periodDays = getPeriodDurationDays(ret.metadata.periodFrom, ret.metadata.periodTo);
    if (periodDays !== null && periodDays < 330) {
      risks.push({
        id: `risk_short_period_${ret.id}`,
        severity: 'Info',
        category: 'Comparability Context',
        title: `Short Accounting Period (${periodDays} Days)`,
        item: 'Accounting Period Duration',
        yearsCompared: fy,
        amountMovement: null,
        percentMovement: null,
        reason: `${fy} covers ${periodDays}d (${ret.metadata.periodFrom}–${ret.metadata.periodTo}); figures not annualized`,
        supportingFigures: `${periodDays}d | Sales: ${formatUgx(ind.sales)}`,
        suggestedVerification: 'Compare monthly run-rate against full-year periods',
      });
    }

    // 1. Missing Tax Computation / Wear & Tear Schedules
    if (!ret.sectionAvailability.taxComputation) {
      risks.push({
        id: `risk_missing_s1_${ret.id}`,
        severity: 'High',
        category: 'Schedule Completeness',
        title: 'Tax Computation Schedule Unavailable',
        item: 'Schedule 1 (Tax Computation)',
        yearsCompared: fy,
        amountMovement: null,
        percentMovement: null,
        reason: 'Schedule 1 missing from HTML return',
        supportingFigures: `PBT: ${formatUgx(ind.profitBeforeTax)}`,
        suggestedVerification: 'Obtain signed Schedule 1 tax computation',
      });
    }

    if (!ret.sectionAvailability.wearAndTear) {
      risks.push({
        id: `risk_missing_s2_${ret.id}`,
        severity: 'Medium',
        category: 'Schedule Completeness',
        title: 'Wear & Tear Schedule Unavailable',
        item: 'Schedule 2 (Capital Allowances)',
        yearsCompared: fy,
        amountMovement: null,
        percentMovement: null,
        reason: 'Schedule 2 missing from HTML return',
        supportingFigures: `PPE NBV: ${formatUgx(ind.fixedAssetsNbv)}`,
        suggestedVerification: 'Obtain fixed asset register and Schedule 2',
      });
    }

    // 2. Retained Earnings vs PAT mismatch within first / stub year
    const pat = ind.profitAfterTax;
    const bf = getEffectiveFieldValue(ret.fields['prftLossBalProfitBfwd']);
    const div = getEffectiveFieldValue(ret.fields['prftLossPropsdDividend']);
    const re = ind.retainedEarnings;
    if (pat !== null && bf !== null && div !== null && re !== null && Math.abs(bf + pat - div - re) > 100) {
      const gap = Number((bf + pat - div - re).toFixed(2));
      risks.push({
        id: `risk_re_gap_${ret.id}`,
        severity: 'Medium',
        category: 'Equity & Reserves',
        title: 'Unexplained Retained Earnings Variance',
        item: 'Retained Earnings vs PAT',
        yearsCompared: fy,
        amountMovement: gap,
        percentMovement: null,
        reason: `BS RE differs from B/F + PAT - Div by UGX ${formatUgx(Math.abs(gap))}`,
        supportingFigures: `Calc: ${formatUgx(bf + pat - div)} | BS RE: ${formatUgx(re)}`,
        suggestedVerification: 'Verify prior-period adjustments or equity distributions',
      });
    }

    // 3. Accounting Depreciation vs Tax Capital Allowances divergence
    if (
      ind.accountingDepreciation !== null &&
      ind.taxCapitalAllowances !== null &&
      ind.taxCapitalAllowances > 0
    ) {
      const diff = ind.taxCapitalAllowances - ind.accountingDepreciation;
      const ratio = ind.accountingDepreciation > 0 ? ind.taxCapitalAllowances / ind.accountingDepreciation : null;
      if (Math.abs(diff) > 500_000 && (ratio === null || ratio >= 1.5 || ratio <= 0.6)) {
        risks.push({
          id: `risk_depr_capallow_${ret.id}`,
          severity: 'Low',
          category: 'Capital Allowances',
          title: 'Accounting Depreciation vs Tax Allowances Divergence',
          item: 'Depreciation vs Capital Allowances',
          yearsCompared: fy,
          amountMovement: Number(diff.toFixed(2)),
          percentMovement:
            ind.accountingDepreciation > 0
              ? Number(((diff / ind.accountingDepreciation) * 100).toFixed(2))
              : null,
          reason: `Tax allowances (${formatUgx(ind.taxCapitalAllowances)}) diverge from accounting depr. (${formatUgx(ind.accountingDepreciation)})`,
          supportingFigures: `Depr: ${formatUgx(ind.accountingDepreciation)} | Tax Allow: ${formatUgx(ind.taxCapitalAllowances)}`,
          suggestedVerification: capitalAllowanceRegimeNote,
        });
      }
    }

    // 4. Accounting PBT vs Chargeable Income gap
    if (ind.profitBeforeTax !== null && ind.chargeableIncome !== null && ind.profitBeforeTax > 0) {
      const gap = ind.chargeableIncome - ind.profitBeforeTax;
      const pctGap = (gap / ind.profitBeforeTax) * 100;
      if (Math.abs(pctGap) >= 15 || Math.abs(gap) > 5_000_000) {
        risks.push({
          id: `risk_pbt_ci_${ret.id}`,
          severity: pctGap < -15 ? 'Medium' : 'Info',
          category: 'Tax Computation',
          title: 'PBT vs Chargeable Income Divergence',
          item: 'PBT vs Chargeable Income',
          yearsCompared: fy,
          amountMovement: Number(gap.toFixed(2)),
          percentMovement: Number(pctGap.toFixed(2)),
          reason: 'Material gap between accounting PBT and chargeable income',
          supportingFigures: `PBT: ${formatUgx(ind.profitBeforeTax)} | Chargeable: ${formatUgx(ind.chargeableIncome)}`,
          suggestedVerification: 'Check Schedule 1 add-backs, capital allowances, and losses',
        });
      }
    }

    // 5. Notable Dynamic Other Expenses lines (e.g., Damaged Inventory, CSR, Donations, Penalties)
    const sensitiveOther = ret.otherExpenses.filter((e) =>
      /damaged|write\s*off|csr|social|donat|penalt|fine|entertain|accommod|related/i.test(e.description)
    );
    for (const item of sensitiveOther) {
      if (item.amount !== null && item.amount >= 500_000) {
        risks.push({
          id: `risk_sensitive_other_${ret.id}_${item.sourceId}`,
          severity: 'Medium',
          category: 'Expense Deductibility',
          title: `Sensitive Other Expense: ${item.description}`,
          item: `Other Expenses — ${item.description}`,
          yearsCompared: fy,
          amountMovement: item.amount,
          percentMovement: null,
          reason: 'Deductibility review under Sec. 22 & 25 ITA',
          supportingFigures: `Amount: ${formatUgx(item.amount)} (Source ID: ${item.sourceId})`,
          suggestedVerification: 'Vouch invoices and check Schedule 1 add-backs',
        });
      }
    }

    // 6. Income tax expense in P&L vs Section H / Section C Tax Assessed
    if (ind.incomeTaxExpense !== null && ind.taxAssessed !== null) {
      const taxProvisionGap = Math.abs(ind.incomeTaxExpense - ind.taxAssessed);
      if (taxProvisionGap > 10_000) {
        risks.push({
          id: `risk_tax_prov_${ret.id}`,
          severity: 'Low',
          category: 'Tax Provision & Assessment',
          title: 'P&L Tax Provision vs Assessed Tax Gap',
          item: 'Income Tax Expense vs Assessed Tax',
          yearsCompared: fy,
          amountMovement: Number((ind.taxAssessed - ind.incomeTaxExpense).toFixed(2)),
          percentMovement: null,
          reason: 'P&L tax expense differs from Section C/H assessed tax',
          supportingFigures: `P&L Tax: ${formatUgx(ind.incomeTaxExpense)} | Assessed: ${formatUgx(ind.taxAssessed)}`,
          suggestedVerification: 'Review deferred tax and prior-year tax adjustments',
        });
      }
    }
  }

  // Multi-year comparative indicators
  for (let i = 1; i < sortedReturns.length; i++) {
    const prev = sortedReturns[i - 1];
    const curr = sortedReturns[i];
    if (!areConsecutiveFinancialYears(prev.metadata.financialYear, curr.metadata.financialYear)) continue;
    const prevInd = computeYearIndicators(prev);
    const currInd = computeYearIndicators(curr);
    const pairLabel = `${prev.metadata.financialYear} → ${curr.metadata.financialYear}`;

    const salesMov = calculateMovement(
      prev,
      curr,
      prevInd.sales,
      currInd.sales,
      getEffectiveFieldStatus(prev.fields['prftLossCrdtTotSales']),
      getEffectiveFieldStatus(curr.fields['prftLossCrdtTotSales'])
    );
    const invMov = calculateMovement(
      prev,
      curr,
      prevInd.inventory,
      currInd.inventory,
      getEffectiveFieldStatus(prev.fields['appFundTotalInventory']),
      getEffectiveFieldStatus(curr.fields['appFundTotalInventory'])
    );
    const recMov = calculateMovement(
      prev,
      curr,
      prevInd.tradeReceivables,
      currInd.tradeReceivables,
      getEffectiveFieldStatus(prev.fields['appFundAcntRcvble']),
      getEffectiveFieldStatus(curr.fields['appFundAcntRcvble'])
    );
    const payMov = calculateMovement(
      prev,
      curr,
      prevInd.tradePayables,
      currInd.tradePayables,
      getEffectiveFieldStatus(prev.fields['appFundSundryCrdtrs']),
      getEffectiveFieldStatus(curr.fields['appFundSundryCrdtrs'])
    );
    const opExpMov = calculateMovement(
      prev,
      curr,
      prevInd.operatingExpenses,
      currInd.operatingExpenses,
      getEffectiveFieldStatus(prev.fields['prftLossTotalOprtnlExp']),
      getEffectiveFieldStatus(curr.fields['prftLossTotalOprtnlExp'])
    );
    const otherExpMov = calculateMovement(
      prev,
      curr,
      prevInd.otherExpenses,
      currInd.otherExpenses,
      getEffectiveFieldStatus(prev.fields['prftLossTotalOthrExpd']),
      getEffectiveFieldStatus(curr.fields['prftLossTotalOthrExpd'])
    );

    // A. Stub-period warning if period lengths differ substantially across compared years
    const dPrev = getPeriodDurationDays(prev.metadata.periodFrom, prev.metadata.periodTo);
    const dCurr = getPeriodDurationDays(curr.metadata.periodFrom, curr.metadata.periodTo);
    if (dPrev && dCurr && Math.abs(dPrev - dCurr) > 60) {
      risks.push({
        id: `risk_period_len_${prev.id}_${curr.id}`,
        severity: 'Info',
        category: 'Comparability Context',
        title: `Unequal Period Lengths (${dPrev}d vs ${dCurr}d)`,
        item: 'Return Period Duration',
        yearsCompared: pairLabel,
        amountMovement: null,
        percentMovement: null,
        reason: `${prev.metadata.financialYear} (${dPrev}d) vs ${curr.metadata.financialYear} (${dCurr}d); not annualized`,
        supportingFigures: `${dPrev}d vs ${dCurr}d (${(dCurr / dPrev).toFixed(2)}x)`,
        suggestedVerification: 'Compare monthly run-rates across periods',
      });
    }

    // Do not generate trend-based risk flags from stub, incomplete or materially unequal periods.
    if (!areComparableFullYearPeriods(prev, curr)) continue;

    // B. Inventory growth vs Sales growth
    if (
      invMov.percentChange !== null &&
      salesMov.percentChange !== null &&
      invMov.percentChange > salesMov.percentChange + 15
    ) {
      risks.push({
        id: `risk_inv_vs_sales_${prev.id}_${curr.id}`,
        severity: 'Medium',
        category: 'Working Capital & Revenue',
        title: 'Inventory Growth Exceeds Sales Growth',
        item: 'Total Inventory vs Sales',
        yearsCompared: pairLabel,
        amountMovement: invMov.absoluteChange,
        percentMovement: invMov.percentChange,
        reason: `Inventory ${formatPercent(invMov.percentChange)} vs Sales ${formatPercent(salesMov.percentChange)}`,
        supportingFigures: `Inv: ${formatUgx(prevInd.inventory)} → ${formatUgx(currInd.inventory)} | Sales: ${formatUgx(prevInd.sales)} → ${formatUgx(currInd.sales)}`,
        suggestedVerification: 'Review stock valuation, physical counts, and unrecorded sales',
      });
    }

    // C. Trade Receivables / Debtors growth vs Sales growth
    if (
      recMov.percentChange !== null &&
      salesMov.percentChange !== null &&
      (recMov.percentChange > salesMov.percentChange + 20 || recMov.percentChange >= 50)
    ) {
      risks.push({
        id: `risk_debtors_${prev.id}_${curr.id}`,
        severity: 'Medium',
        category: 'Working Capital & Receivables',
        title: 'Sharp Increase in Trade Receivables',
        item: 'Trade Receivables (appFundAcntRcvble)',
        yearsCompared: pairLabel,
        amountMovement: recMov.absoluteChange,
        percentMovement: recMov.percentChange,
        reason: `Debtors ${formatPercent(recMov.percentChange)} vs Sales ${formatPercent(salesMov.percentChange)}`,
        supportingFigures: `Debtors: ${formatUgx(prevInd.tradeReceivables)} → ${formatUgx(currInd.tradeReceivables)}`,
        suggestedVerification: 'Inspect debtors ageing, credit terms, and related-party balances',
      });
    }

    // D. Trade Payables sharp increase
    if (payMov.percentChange !== null && payMov.percentChange >= 30 && (payMov.absoluteChange ?? 0) > 10_000_000) {
      risks.push({
        id: `risk_payables_${prev.id}_${curr.id}`,
        severity: 'Medium',
        category: 'Working Capital & Payables',
        title: 'Significant Increase in Trade Payables',
        item: 'Trade Payables / Sundry Creditors',
        yearsCompared: pairLabel,
        amountMovement: payMov.absoluteChange,
        percentMovement: payMov.percentChange,
        reason: `Payables +${formatPercent(payMov.percentChange)} (${formatUgx(payMov.absoluteChange)})`,
        supportingFigures: `Payables: ${formatUgx(prevInd.tradePayables)} → ${formatUgx(currInd.tradePayables)}`,
        suggestedVerification: 'Verify creditor ageing and supplier confirmations',
      });
    }

    // E. Large spikes in Operating or Other Expenses
    if (opExpMov.percentChange !== null && opExpMov.percentChange >= 40) {
      risks.push({
        id: `risk_opexp_spike_${prev.id}_${curr.id}`,
        severity: 'Medium',
        category: 'Operating Cost Trends',
        title: 'Operating Expenses Spike',
        item: 'Total Operating Expenses',
        yearsCompared: pairLabel,
        amountMovement: opExpMov.absoluteChange,
        percentMovement: opExpMov.percentChange,
        reason: `Operating expenses ${formatPercent(opExpMov.percentChange)} (${formatUgx(opExpMov.absoluteChange)})`,
        supportingFigures: `${formatUgx(prevInd.operatingExpenses)} → ${formatUgx(currInd.operatingExpenses)}`,
        suggestedVerification: 'Vouch top operating expense invoices',
      });
    }

    if (otherExpMov.percentChange !== null && otherExpMov.percentChange >= 40) {
      risks.push({
        id: `risk_othrexp_spike_${prev.id}_${curr.id}`,
        severity: 'Medium',
        category: 'Operating Cost Trends',
        title: 'Itemized Other Expenses Spike',
        item: 'Total Other Expenses (Schedule F)',
        yearsCompared: pairLabel,
        amountMovement: otherExpMov.absoluteChange,
        percentMovement: otherExpMov.percentChange,
        reason: `Other expenses ${formatPercent(otherExpMov.percentChange)} (${formatUgx(otherExpMov.absoluteChange)})`,
        supportingFigures: `${formatUgx(prevInd.otherExpenses)} → ${formatUgx(currInd.otherExpenses)}`,
        suggestedVerification: 'Review largest Other Expenses line items against vouchers',
      });
    }

    // E2. Expense burden relative to sales. This is a within-taxpayer trend, not an industry benchmark.
    const previousExpenseRatio = calculateExpenseToSalesRatio(prevInd.operatingExpenses, prevInd.sales);
    const currentExpenseRatio = calculateExpenseToSalesRatio(currInd.operatingExpenses, currInd.sales);
    if (hasMaterialExpenseRatioIncrease(previousExpenseRatio, currentExpenseRatio)) {
      const ratioIncrease = Number((currentExpenseRatio! - previousExpenseRatio!).toFixed(2));
      risks.push({
        id: `risk_opexp_ratio_${prev.id}_${curr.id}`,
        severity: 'Medium',
        category: 'Operating Cost Trends',
        title: 'Operating Expenses Increase Relative to Sales',
        item: 'Operating Expenses as a Percentage of Sales',
        yearsCompared: pairLabel,
        amountMovement: opExpMov.absoluteChange,
        percentMovement: ratioIncrease,
        reason: `Operating expenses increased from ${previousExpenseRatio}% to ${currentExpenseRatio}% of sales (a ${ratioIncrease} percentage-point increase).`,
        supportingFigures: `Prior year: expenses ${formatUgx(prevInd.operatingExpenses)} / sales ${formatUgx(prevInd.sales)}; current year: expenses ${formatUgx(currInd.operatingExpenses)} / sales ${formatUgx(currInd.sales)}.`,
        suggestedVerification: 'Obtain expense ledger by account, compare major cost movements with sales activity, and vouch material invoices, contracts and proof of payment. No external industry benchmark has been applied.',
      });
    }

    // F. Declining profit margins despite rising sales
    if (
      salesMov.absoluteChange !== null &&
      salesMov.absoluteChange > 0 &&
      prevInd.grossProfitMarginPct !== null &&
      currInd.grossProfitMarginPct !== null &&
      currInd.grossProfitMarginPct < prevInd.grossProfitMarginPct - 1.5
    ) {
      const marginDrop = Number((currInd.grossProfitMarginPct - prevInd.grossProfitMarginPct).toFixed(2));
      risks.push({
        id: `risk_gp_margin_drop_${prev.id}_${curr.id}`,
        severity: 'Medium',
        category: 'Profitability Margins',
        title: 'Gross Profit Margin Compression',
        item: 'Gross Profit Margin (%)',
        yearsCompared: pairLabel,
        amountMovement: null,
        percentMovement: marginDrop,
        reason: `GP margin ${marginDrop.toFixed(2)}pp while sales ${formatPercent(salesMov.percentChange)}`,
        supportingFigures: `GP%: ${prevInd.grossProfitMarginPct}% → ${currInd.grossProfitMarginPct}%`,
        suggestedVerification: 'Review cost of sales pricing and stock valuation',
      });
    }

    if (
      salesMov.absoluteChange !== null &&
      salesMov.absoluteChange > 0 &&
      prevInd.netProfitMarginPct !== null &&
      currInd.netProfitMarginPct !== null &&
      currInd.netProfitMarginPct < prevInd.netProfitMarginPct - 0.5
    ) {
      const npmDrop = Number((currInd.netProfitMarginPct - prevInd.netProfitMarginPct).toFixed(2));
      risks.push({
        id: `risk_npm_drop_${prev.id}_${curr.id}`,
        severity: 'Low',
        category: 'Profitability Margins',
        title: 'Net Profit Margin Contraction',
        item: 'Net Profit Margin (%)',
        yearsCompared: pairLabel,
        amountMovement: null,
        percentMovement: npmDrop,
        reason: `Net margin ${prevInd.netProfitMarginPct}% → ${currInd.netProfitMarginPct}%`,
        supportingFigures: `PAT: ${formatUgx(prevInd.profitAfterTax)} → ${formatUgx(currInd.profitAfterTax)}`,
        suggestedVerification: 'Check expense growth and effective tax rate',
      });
    }

    // G. Persistent losses check
    if (
      prevInd.profitBeforeTax !== null &&
      currInd.profitBeforeTax !== null &&
      prevInd.profitBeforeTax < 0 &&
      currInd.profitBeforeTax < 0
    ) {
      risks.push({
        id: `risk_persistent_loss_${prev.id}_${curr.id}`,
        severity: 'High',
        category: 'Loss Continuity',
        title: 'Consecutive Accounting Losses',
        item: 'Profit / (Loss) Before Tax',
        yearsCompared: pairLabel,
        amountMovement: currInd.profitBeforeTax,
        percentMovement: null,
        reason: 'Negative PBT across consecutive years',
        supportingFigures: `${prev.metadata.financialYear}: ${formatUgx(prevInd.profitBeforeTax)} | ${curr.metadata.financialYear}: ${formatUgx(currInd.profitBeforeTax)}`,
        suggestedVerification: 'Review funding sources, transfer pricing, and loss carryforwards',
      });
    }
  }

  // Surface failed reconciliations as preliminary compliance risk indicators too
  const failedRecons = reconChecks.filter((r) => r.status === 'Failed');
  for (const fr of failedRecons) {
    risks.push({
      id: `risk_from_recon_${fr.id}`,
      severity: 'High',
      category: 'Reconciliation Discrepancy',
      title: `Failed Reconciliation: ${fr.checkName}`,
      item: fr.checkName,
      yearsCompared: fr.financialYear,
      amountMovement: fr.difference,
      percentMovement: null,
      reason: fr.details,
      supportingFigures: `${fr.leftLabel}: ${formatUgx(fr.leftValue)} vs ${fr.rightLabel}: ${formatUgx(fr.rightValue)}`,
      suggestedVerification:
        fr.category === 'External Declarations'
          ? 'Reconcile P&L declarations against VAT, EFRIS, IFMIS, and WHT schedules'
          : 'Reconcile against audited financial statements',
    });
  }

  // Surface REVIEW-level external variances (e.g., VAT Purchases gap, minor Sales differences)
  if (externalRecords.length > 0) {
    const extAnalysis = buildExternalVarianceAnalysis(sortedReturns, externalRecords);
    for (const yr of extAnalysis) {
      for (const item of [...yr.salesRows, ...yr.expenseRows]) {
        if (item.status === 'REVIEW' && item.varianceAmount !== null) {
          risks.push({
            id: `risk_ext_review_${item.id}_${yr.returnId}`,
            severity: 'Medium',
            category: 'External Variance',
            title: `${item.sourceLabel} vs ${item.returnBaselineLabel} Variance`,
            item: item.sourceLabel,
            yearsCompared: yr.financialYear,
            amountMovement: item.varianceAmount,
            percentMovement: item.variancePct,
            reason: item.finding,
            supportingFigures: `${item.returnBaselineLabel}: ${formatUgx(item.returnAmount)} | ${item.sourceLabel}: ${formatUgx(item.externalAmount)}`,
            suggestedVerification:
              item.domain === 'Sales Verification'
                ? 'Verify exempt/zero-rated supplies, credit notes, and timing cut-offs'
                : item.domain === 'Employment Tax Verification'
                ? 'Reconcile payroll register, employee TINs, gross emoluments, PAYE deductions, payment references and remittance receipts; do not infer statutory PAYE liability from aggregate totals.'
                : 'Verify supplier invoices, EFRIS receipts, and non-VATable expense claims',
          });
        }
      }
    }
  }

  // Sort High -> Medium -> Low -> Info
  const order: Record<RiskFlag['severity'], number> = { High: 0, Medium: 1, Low: 2, Info: 3 };
  return risks.sort((a, b) => order[a.severity] - order[b.severity]);
}

export interface WhtTaxCalculationCheck {
  expectedTax: number | null;
  deductionVariance: number | null;
  remittanceVariance: number | null;
  status: 'CONSISTENT' | 'REVIEW' | 'INSUFFICIENT DATA';
  note: string;
}

/**
 * Arithmetic verification of a WHT third-party line.
 * This checks Amount Paid × reported rate against tax deducted and, where supplied,
 * tax remitted against tax deducted. It does not determine the legally applicable rate.
 */
export function assessWhtTaxCalculation(
  payment: ExternalTransactionRecord
): WhtTaxCalculationCheck {
  const amountPaid = payment.amount ?? payment.grossAmount;
  if (amountPaid === null || payment.taxRate === null || payment.taxDeducted === null) {
    return {
      expectedTax: null,
      deductionVariance: null,
      remittanceVariance: null,
      status: 'INSUFFICIENT DATA',
      note: 'Amount paid, tax rate and tax deducted are required for the arithmetic check.',
    };
  }

  const expectedTax = Number((amountPaid * payment.taxRate / 100).toFixed(2));
  const deductionVariance = Number((payment.taxDeducted - expectedTax).toFixed(2));
  const remittanceVariance = payment.taxRemitted === null
    ? null
    : Number((payment.taxRemitted - payment.taxDeducted).toFixed(2));
  const deductionDiffers = Math.abs(deductionVariance) > TOLERANCE;
  const remittanceDiffers = remittanceVariance !== null && Math.abs(remittanceVariance) > TOLERANCE;

  return {
    expectedTax,
    deductionVariance,
    remittanceVariance,
    status: deductionDiffers || remittanceDiffers ? 'REVIEW' : 'CONSISTENT',
    note: deductionDiffers || remittanceDiffers
      ? 'Verify the payment amount, applicable rate, tax base, tax deducted and tax remitted against the source return and payment evidence.'
      : 'Tax deducted agrees with Amount Paid × reported rate; tax remittance also agrees where supplied. Confirm the reported rate is applicable to the payment nature.',
  };
}

export interface ExternalTransactionMatchRow {
  id: string;
  payment: import('../types/ura').ExternalTransactionRecord;
  invoice: import('../types/ura').ExternalTransactionRecord | null;
  status: 'Possible match – amount, party and date' | 'Possible – partial payment / amount basis' | 'Possible – multiple invoices' | 'Timing difference – review' | 'Unmatched – no same-party EFRIS invoice';
  amountDifference: number | null;
}

function parseExternalDmy(value: string | null): number | null {
  if (!value) return null;
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const timestamp = Date.UTC(year, month - 1, day);
  const date = new Date(timestamp);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? timestamp : null;
}

/**
 * Reconciles WHT third-party payment lines to EFRIS sales lines.
 * A match is an investigation aid only: payment and invoice dates/bases may differ.
 */
function matchExternalTransactions(
  efris: import('../types/ura').ExternalTransactionRecord[],
  payments: import('../types/ura').ExternalTransactionRecord[],
  dateWindowDays: number,
  amountTolerancePct: number,
  absoluteTolerance: number
): ExternalTransactionMatchRow[] {
  const usedInvoices = new Set<string>();
  return payments.map((payment): ExternalTransactionMatchRow => {
    const sameParty = efris.filter((invoice) =>
      Boolean(payment.taxpayerTin && payment.counterpartyTin) &&
      invoice.taxpayerTin === payment.taxpayerTin &&
      invoice.counterpartyTin === payment.counterpartyTin
    );
    const paymentDate = parseExternalDmy(payment.transactionDate);
    const withinDate = sameParty.filter((invoice) => {
      const invoiceDate = parseExternalDmy(invoice.transactionDate);
      return paymentDate !== null && invoiceDate !== null &&
        Math.abs(paymentDate - invoiceDate) / 86400000 <= dateWindowDays;
    });
    const paymentAmount = payment.grossAmount ?? payment.amount;
    const amountCandidates = withinDate.filter((invoice) => {
      const amounts = [invoice.grossAmount, invoice.netAmount, invoice.amount]
        .filter((value): value is number => value !== null);
      return paymentAmount !== null && amounts.some((value) =>
        Math.abs(value - paymentAmount) <= Math.max(absoluteTolerance, Math.abs(value) * amountTolerancePct / 100)
      );
    }).filter((invoice) => !usedInvoices.has(invoice.id));

    const selected = amountCandidates.length === 1 ? amountCandidates[0] : null;
    if (selected) usedInvoices.add(selected.id);
    const amountDifference = selected && paymentAmount !== null
      ? Number(((selected.grossAmount ?? selected.netAmount ?? selected.amount ?? 0) - paymentAmount).toFixed(2))
      : null;
    const status: ExternalTransactionMatchRow['status'] = selected
      ? 'Possible match – amount, party and date'
      : amountCandidates.length > 1
      ? 'Possible – multiple invoices'
      : withinDate.length > 0
      ? 'Possible – partial payment / amount basis'
      : sameParty.length > 0
      ? 'Timing difference – review'
      : 'Unmatched – no same-party EFRIS invoice';
    return { id: payment.id, payment, invoice: selected, status, amountDifference };
  });
}

/**
 * Reconciles third-party WHT lines against EFRIS sales and purchase invoices.
 * A match is an investigation aid only: payment and invoice dates/bases may differ.
 */
export function buildExternalTransactionReconciliation(
  externalRecords: ExternalSummaryRecord[] = [],
  dateWindowDays = 180,
  amountTolerancePct = 2,
  absoluteTolerance = 5000
): {
  efrisCount: number;
  whtCount: number;
  matchedCount: number;
  unmatchedCount: number;
  rows: ExternalTransactionMatchRow[];
  efrisPurchaseCount: number;
  whtPurchaseCount: number;
  purchaseMatchedCount: number;
  purchaseUnmatchedCount: number;
  purchaseRows: ExternalTransactionMatchRow[];
  truncated: boolean;
} {
  const allRecords = externalRecords;
  const efrisSales = allRecords
    .filter((record) => record.sourceType === 'efris_sales')
    .flatMap((record) => record.transactionRows || []);
  const whtSales = allRecords
    .filter((record) => record.sourceType === 'wht_sales')
    .flatMap((record) => record.transactionRows || []);
  const efrisPurchases = allRecords
    .filter((record) => record.sourceType === 'efris_purchases')
    .flatMap((record) => record.transactionRows || []);
  const whtPurchases = allRecords
    .filter((record) => record.sourceType === 'wht_purchases')
    .flatMap((record) => record.transactionRows || []);

  const rows = matchExternalTransactions(efrisSales, whtSales, dateWindowDays, amountTolerancePct, absoluteTolerance);
  const purchaseRows = matchExternalTransactions(efrisPurchases, whtPurchases, dateWindowDays, amountTolerancePct, absoluteTolerance);

  return {
    efrisCount: efrisSales.length,
    whtCount: whtSales.length,
    matchedCount: rows.filter((row) => row.invoice !== null).length,
    unmatchedCount: rows.filter((row) => row.status === 'Unmatched – no same-party EFRIS invoice').length,
    rows,
    efrisPurchaseCount: efrisPurchases.length,
    whtPurchaseCount: whtPurchases.length,
    purchaseMatchedCount: purchaseRows.filter((row) => row.invoice !== null).length,
    purchaseUnmatchedCount: purchaseRows.filter((row) => row.status === 'Unmatched – no same-party EFRIS invoice').length,
    purchaseRows,
    truncated: allRecords.some((record) => record.transactionRowsTruncated === true),
  };
}
