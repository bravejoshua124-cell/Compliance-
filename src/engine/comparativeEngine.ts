import type {
  ComparativeRow,
  ExtractedField,
  FieldStatus,
  MovementItem,
  ParsedReturn,
} from '../types/ura';
import { STANDARD_FIELD_CATALOG } from './uraHtmlParser';

export function getEffectiveFieldValue(field: ExtractedField | undefined): number | null {
  if (!field) return null;
  if (field.manualOverride !== undefined && field.manualOverride !== null) {
    return field.manualOverride;
  }
  return field.value;
}

export function getEffectiveFieldStatus(field: ExtractedField | undefined): FieldStatus {
  if (!field) return 'not_extracted';
  if (field.manualEntryStatus === 'confirmed_unavailable') return 'section_unavailable';
  if (field.manualOverride !== undefined && field.manualOverride !== null) {
    return field.manualOverride === 0 ? 'zero' : 'reported';
  }
  return field.status;
}

/** A movement can be called year-on-year only when the uploaded periods are adjacent financial years. */
export function areConsecutiveFinancialYears(previousYear: string, currentYear: string): boolean {
  const getStartYear = (label: string): number | null => {
    const match = label.trim().match(/^(20\\d{2})(?:\\s*\\/\\s*(?:\\d{2}|20\\d{2}))?$/);
    return match ? Number(match[1]) : null;
  };
  const previousStart = getStartYear(previousYear);
  const currentStart = getStartYear(currentYear);
  return previousStart !== null && currentStart !== null && currentStart === previousStart + 1;
}

export function sortReturnsChronologically(returns: ParsedReturn[]): ParsedReturn[] {
  return [...returns].sort((a, b) => {
    const cmp = a.metadata.sortDateIso.localeCompare(b.metadata.sortDateIso);
    if (cmp !== 0) return cmp;
    return a.metadata.financialYear.localeCompare(b.metadata.financialYear);
  });
}

export function calculateMovement(
  fromRet: ParsedReturn,
  toRet: ParsedReturn,
  fromValue: number | null,
  toValue: number | null,
  fromStatus: FieldStatus,
  toStatus: FieldStatus
): MovementItem {
  if (fromValue === null || toValue === null) {
    return {
      fromReturnId: fromRet.id,
      toReturnId: toRet.id,
      fromFy: fromRet.metadata.financialYear,
      toFy: toRet.metadata.financialYear,
      fromValue,
      toValue,
      fromStatus,
      toStatus,
      absoluteChange: null,
      percentChange: null,
      direction: 'N/A',
      note: 'One or both periods missing/blank',
    };
  }

  const abs = Number((toValue - fromValue).toFixed(2));
  if (fromValue === 0 && toValue === 0) {
    return {
      fromReturnId: fromRet.id,
      toReturnId: toRet.id,
      fromFy: fromRet.metadata.financialYear,
      toFy: toRet.metadata.financialYear,
      fromValue,
      toValue,
      fromStatus,
      toStatus,
      absoluteChange: 0,
      percentChange: null,
      direction: 'No Change',
      note: 'Both periods are 0.00',
    };
  }

  if (fromValue === 0 && toValue !== 0) {
    return {
      fromReturnId: fromRet.id,
      toReturnId: toRet.id,
      fromFy: fromRet.metadata.financialYear,
      toFy: toRet.metadata.financialYear,
      fromValue,
      toValue,
      fromStatus,
      toStatus,
      absoluteChange: abs,
      percentChange: null,
      direction: 'New balance',
      note: 'Prior balance was 0.00; percentage change not applicable',
    };
  }

  const pct = Number((((toValue - fromValue) / Math.abs(fromValue)) * 100).toFixed(2));
  const direction =
    Math.abs(abs) < 0.005 ? 'No Change' : abs > 0 ? 'Increase' : 'Decrease';

  return {
    fromReturnId: fromRet.id,
    toReturnId: toRet.id,
    fromFy: fromRet.metadata.financialYear,
    toFy: toRet.metadata.financialYear,
    fromValue,
    toValue,
    fromStatus,
    toStatus,
    absoluteChange: abs,
    percentChange: pct,
    direction,
  };
}

const TOTAL_KEYS = new Set<string>([
  'appFundTotFixedAsset',
  'appFundDeprNetValFixAsset',
  'appFundTotalInvest',
  'appFundTotalInventory',
  'appFundAcntRcvble',
  'appFundTotBalAvailable',
  'appFundTotCurrAsset',
  'appFundTotLoanAdvncs',
  'appFundTotCurrAsstLoanAdvncs',
  'appFundTotCurrLiab',
  'appFundTotalProvision',
  'appFundTotCurrLiabProvision',
  'appFundNetCurrAsset',
  'appFundTotApplicationFund',
  'srcFundTotalShareCapital',
  'srcFundTotalReserve',
  'srcFundTotFund',
  'srcFundScrdTot',
  'srcFundUnScrdTot',
  'srcFundTotLoanFund',
  'srcFundSourceOfFund',
  'prftLossCrdtTotSales',
  'prftLossOpenStock',
  'prftLossTotalPrchs',
  'prftLossTotDirCosts',
  'prftLossTotFactOverHead',
  'prftLossClsStock',
  'prftLossCostofSales',
  'prftLossGrossProfit',
  'prftLossOtherTotalIncm',
  'prftLossTotalOprtnlExp',
  'prftLossTotalOthrExpd',
  'prftLossTotalCompenstn',
  'prftLossTotalAdminExp',
  'prftLossTotalFinclExp',
  'prftLossProfitBfrTax',
  'prftLossProfitAfterTax',
  'prftLossProfitAfterTaxDiv',
  'prftLossNetBalance',
  'totAmtAdded',
  'totDeduct',
  'adjDepreciateCapitl',
  'chrgIncProfitBsns',
  'incmBsnsActvty',
]);

export function buildComparativeRows(
  sortedReturns: ParsedReturn[],
  targetSection: 'Balance Sheet' | 'Profit and Loss' | 'Tax Computation',
  includeZeroRows = true
): ComparativeRow[] {
  if (sortedReturns.length === 0) return [];

  // Build ordered key list from STANDARD_FIELD_CATALOG + any extra keys found across returns
  const catalogKeys = STANDARD_FIELD_CATALOG.filter((c) => c.section === targetSection);
  const seenKeys = new Set(catalogKeys.map((c) => c.key));
  const descriptors: Array<{
    key: string;
    label: string;
    subsection: string;
    isExtra: boolean;
  }> = catalogKeys.map((c) => ({
    key: c.key,
    label: c.label,
    subsection: c.subsection,
    isExtra: false,
  }));

  for (const ret of sortedReturns) {
    for (const f of ret.orderedFields) {
      if (f.section === targetSection && !seenKeys.has(f.key)) {
        seenKeys.add(f.key);
        descriptors.push({
          key: f.key,
          label: f.label,
          subsection: f.subsection,
          isExtra: true,
        });
      }
    }
  }

  const rows: ComparativeRow[] = [];

  for (const desc of descriptors) {
    const valuesByReturnId: ComparativeRow['valuesByReturnId'] = {};
    const sourceIds = new Set<string>();
    let hasAnyNonZeroOrMissing = false;

    for (const ret of sortedReturns) {
      const f = ret.fields[desc.key];
      const effVal = getEffectiveFieldValue(f);
      const effStatus = getEffectiveFieldStatus(f);
      if (f?.sourceId) sourceIds.add(f.sourceId);

      if (effVal !== null && Math.abs(effVal) > 0) hasAnyNonZeroOrMissing = true;
      if (effStatus === 'blank' || effStatus === 'not_extracted') hasAnyNonZeroOrMissing = true;

      valuesByReturnId[ret.id] = {
        value: effVal,
        status: effStatus,
        rawValue: f?.rawValue ?? '',
        sourceFile: ret.fileName,
        sourceId: f?.sourceId ?? desc.key,
        sourceName: f?.sourceName ?? desc.key,
        manualOverride: f?.manualOverride,
      };
    }

    if (!includeZeroRows && !TOTAL_KEYS.has(desc.key) && !hasAnyNonZeroOrMissing) {
      continue;
    }

    const consecutiveMovements: MovementItem[] = [];
    for (let i = 1; i < sortedReturns.length; i++) {
      const prev = sortedReturns[i - 1];
      const curr = sortedReturns[i];
      if (!areConsecutiveFinancialYears(prev.metadata.financialYear, curr.metadata.financialYear)) continue;
      const pVal = valuesByReturnId[prev.id];
      const cVal = valuesByReturnId[curr.id];
      consecutiveMovements.push(
        calculateMovement(prev, curr, pVal.value, cVal.value, pVal.status, cVal.status)
      );
    }

    let overallMovement: MovementItem | null = null;
    if (sortedReturns.length >= 2) {
      const first = sortedReturns[0];
      const last = sortedReturns[sortedReturns.length - 1];
      const fVal = valuesByReturnId[first.id];
      const lVal = valuesByReturnId[last.id];
      overallMovement = calculateMovement(
        first,
        last,
        fVal.value,
        lVal.value,
        fVal.status,
        lVal.status
      );
    }

    rows.push({
      key: desc.key,
      label: desc.label,
      section: targetSection,
      subsection: desc.subsection,
      isTotal: TOTAL_KEYS.has(desc.key),
      isExtra: desc.isExtra,
      sourceIds: Array.from(sourceIds),
      valuesByReturnId,
      consecutiveMovements,
      overallMovement,
    });
  }

  return rows;
}

export function buildComparativeOtherExpenses(sortedReturns: ParsedReturn[]): ComparativeRow[] {
  if (sortedReturns.length === 0) return [];

  const descMap = new Map<string, string>(); // normalized -> display description
  for (const ret of sortedReturns) {
    for (const row of ret.otherExpenses) {
      const norm = row.description.trim().toLowerCase().replace(/\s+/g, ' ');
      if (!descMap.has(norm)) {
        descMap.set(norm, row.description.trim());
      }
    }
  }

  const rows: ComparativeRow[] = [];
  for (const [norm, displayLabel] of descMap.entries()) {
    const valuesByReturnId: ComparativeRow['valuesByReturnId'] = {};
    const sourceIds = new Set<string>();

    for (const ret of sortedReturns) {
      const matches = ret.otherExpenses.filter(
        (e) => e.description.trim().toLowerCase().replace(/\s+/g, ' ') === norm
      );
      if (matches.length === 0) {
        valuesByReturnId[ret.id] = {
          value: ret.sectionAvailability.otherExpenses ? 0 : null,
          status: ret.sectionAvailability.otherExpenses ? 'zero' : 'section_unavailable',
          rawValue: '',
          sourceFile: ret.fileName,
          sourceId: 'not_listed_in_year',
          sourceName: 'not_listed_in_year',
        };
      } else {
        let sum = 0;
        let hasValid = false;
        matches.forEach((m) => {
          sourceIds.add(m.sourceId);
          if (m.amount !== null) {
            sum += m.amount;
            hasValid = true;
          }
        });
        valuesByReturnId[ret.id] = {
          value: hasValid ? Number(sum.toFixed(2)) : null,
          status: hasValid ? (sum === 0 ? 'zero' : 'reported') : 'blank',
          rawValue: matches.map((m) => m.rawAmount).join(' + '),
          sourceFile: ret.fileName,
          sourceId: matches.map((m) => m.sourceId).join(', '),
          sourceName: matches.map((m) => m.sourceName).join(', '),
        };
      }
    }

    const consecutiveMovements: MovementItem[] = [];
    for (let i = 1; i < sortedReturns.length; i++) {
      const prev = sortedReturns[i - 1];
      const curr = sortedReturns[i];
      if (!areConsecutiveFinancialYears(prev.metadata.financialYear, curr.metadata.financialYear)) continue;
      const pVal = valuesByReturnId[prev.id];
      const cVal = valuesByReturnId[curr.id];
      consecutiveMovements.push(
        calculateMovement(prev, curr, pVal.value, cVal.value, pVal.status, cVal.status)
      );
    }

    let overallMovement: MovementItem | null = null;
    if (sortedReturns.length >= 2) {
      const first = sortedReturns[0];
      const last = sortedReturns[sortedReturns.length - 1];
      overallMovement = calculateMovement(
        first,
        last,
        valuesByReturnId[first.id].value,
        valuesByReturnId[last.id].value,
        valuesByReturnId[first.id].status,
        valuesByReturnId[last.id].status
      );
    }

    rows.push({
      key: `other_exp_${norm}`,
      label: displayLabel,
      section: 'Other Expenses',
      subsection: 'Itemized Other Expenses',
      sourceIds: Array.from(sourceIds),
      valuesByReturnId,
      consecutiveMovements,
      overallMovement,
    });
  }

  return rows.sort((a, b) => {
    const lastId = sortedReturns[sortedReturns.length - 1].id;
    const aVal = a.valuesByReturnId[lastId]?.value ?? 0;
    const bVal = b.valuesByReturnId[lastId]?.value ?? 0;
    return bVal - aVal;
  });
}

export interface DashboardYearIndicators {
  returnId: string;
  financialYear: string;
  // Balance Sheet
  netAssetsApplicationOfFunds: number | null;
  grossAssets: number | null;
  totalLiabilities: number | null;
  fixedAssetsNbv: number | null;
  inventory: number | null;
  tradeReceivables: number | null;
  cashAndBank: number | null;
  currentAssets: number | null;
  currentLiabilities: number | null;
  tradePayables: number | null;
  workingCapital: number | null;
  currentRatio: number | null;
  shareCapital: number | null;
  retainedEarnings: number | null;
  totalEquity: number | null;
  totalLoanFunds: number | null;
  // Profitability
  sales: number | null;
  costOfSales: number | null;
  grossProfit: number | null;
  grossProfitMarginPct: number | null;
  operatingExpenses: number | null;
  otherExpenses: number | null;
  adminExpenses: number | null;
  financialExpenses: number | null;
  totalExpensesExclCos: number | null;
  operatingExpenseRatioPct: number | null;
  profitBeforeTax: number | null;
  incomeTaxExpense: number | null;
  profitAfterTax: number | null;
  netProfitMarginPct: number | null;
  // Tax
  taxAdjustedProfit: number | null;
  chargeableIncome: number | null;
  taxAssessed: number | null;
  taxCredits: number | null;
  netTaxPayable: number | null;
  accountingDepreciation: number | null;
  taxCapitalAllowances: number | null;
  depreciationVsCapAllowDiff: number | null;
  effectiveTaxRatePct: number | null;
}

export function computeYearIndicators(ret: ParsedReturn): DashboardYearIndicators {
  const v = (key: string) => getEffectiveFieldValue(ret.fields[key]);

  const fixedNbv = v('appFundDeprNetValFixAsset');
  const investments = v('appFundTotalInvest');
  const currentAssets = v('appFundTotCurrAsstLoanAdvncs') ?? v('appFundTotCurrAsset');
  const deferredTaxAsset = v('appFundDefrdTaxAsset');

  // Derived totals are only calculated when every required component is available.
  // A missing / unextracted component must never be silently treated as UGX 0.
  const grossAssets =
    fixedNbv !== null &&
    investments !== null &&
    currentAssets !== null &&
    deferredTaxAsset !== null
      ? Number((fixedNbv + investments + currentAssets + deferredTaxAsset).toFixed(2))
      : null;

  const currentLiabilities = v('appFundTotCurrLiabProvision') ?? v('appFundTotCurrLiab');
  const loanFunds = v('srcFundTotLoanFund');
  const deferredTaxLiab = v('srcFundDfrdTaxLiability');
  const totalLiabilities =
    currentLiabilities !== null && loanFunds !== null && deferredTaxLiab !== null
      ? Number((currentLiabilities + loanFunds + deferredTaxLiab).toFixed(2))
      : null;

  const reportedWorkingCapital = v('appFundNetCurrAsset');
  const workingCapital =
    reportedWorkingCapital ??
    (currentAssets !== null && currentLiabilities !== null
      ? Number((currentAssets - currentLiabilities).toFixed(2))
      : null);

  const currentRatio =
    currentAssets !== null && currentLiabilities !== null && currentLiabilities > 0
      ? Number((currentAssets / currentLiabilities).toFixed(2))
      : null;

  const sales = v('prftLossCrdtTotSales');
  const grossProfit = v('prftLossGrossProfit');
  const opExp = v('prftLossTotalOprtnlExp');
  const otherExp = v('prftLossTotalOthrExpd');
  const adminExp = v('prftLossTotalAdminExp');
  const finExp = v('prftLossTotalFinclExp');
  const totalExpensesExclCos =
    opExp !== null && otherExp !== null && adminExp !== null && finExp !== null
      ? Number((opExp + otherExp + adminExp + finExp).toFixed(2))
      : null;

  const pbt = v('prftLossProfitBfrTax');
  const pat = v('prftLossProfitAfterTax');

  const grossProfitMarginPct =
    sales && sales > 0 && grossProfit !== null
      ? Number(((grossProfit / sales) * 100).toFixed(2))
      : null;

  const netProfitMarginPct =
    sales && sales > 0 && pat !== null
      ? Number(((pat / sales) * 100).toFixed(2))
      : null;

  const operatingExpenseRatioPct =
    sales && sales > 0 && totalExpensesExclCos !== null
      ? Number(((totalExpensesExclCos / sales) * 100).toFixed(2))
      : null;

  const accountingDepr = v('addDepreciation') ?? v('prftLossDepreciation');
  const taxCapAllow = v('capitalDeduct') ?? v('totalAllowance');
  const depDiff =
    accountingDepr !== null && taxCapAllow !== null
      ? Number((accountingDepr - taxCapAllow).toFixed(2))
      : null;

  const taxAssessed =
    v('compuTaxLiaAggregateTaxLia') ??
    v('chrgIncmTaxAsetLossSTaxAssed') ??
    v('chrgIncmTaxAsetLossTaxAmnt');

  const effectiveTaxRatePct =
    pbt && pbt > 0 && taxAssessed !== null
      ? Number(((taxAssessed / pbt) * 100).toFixed(2))
      : null;

  return {
    returnId: ret.id,
    financialYear: ret.metadata.financialYear,
    netAssetsApplicationOfFunds: v('appFundTotApplicationFund'),
    grossAssets,
    totalLiabilities,
    fixedAssetsNbv: fixedNbv,
    inventory: v('appFundTotalInventory'),
    tradeReceivables: v('appFundAcntRcvble'),
    cashAndBank: v('appFundTotBalAvailable'),
    currentAssets,
    currentLiabilities,
    tradePayables: v('appFundSundryCrdtrs'),
    workingCapital,
    currentRatio,
    shareCapital: v('srcFundTotalShareCapital'),
    retainedEarnings: v('scrFundProfitLoss'),
    totalEquity: v('srcFundTotFund'),
    totalLoanFunds: v('srcFundTotLoanFund'),
    sales,
    costOfSales: v('prftLossCostofSales'),
    grossProfit,
    grossProfitMarginPct,
    operatingExpenses: opExp,
    otherExpenses: otherExp,
    adminExpenses: adminExp,
    financialExpenses: finExp,
    totalExpensesExclCos,
    operatingExpenseRatioPct,
    profitBeforeTax: pbt,
    incomeTaxExpense: v('prftLossProvIncmTax'),
    profitAfterTax: pat,
    netProfitMarginPct,
    taxAdjustedProfit: v('adjDepreciateCapitl'),
    chargeableIncome: v('incmBsnsActvty') ?? v('chrgIncmTaxAsetBusiness'),
    taxAssessed,
    taxCredits: v('compuTaxLiaTotTaxPaid'),
    netTaxPayable: v('incomeTaxPayableNewlyAdded'),
    accountingDepreciation: accountingDepr,
    taxCapitalAllowances: taxCapAllow,
    depreciationVsCapAllowDiff: depDiff,
    effectiveTaxRatePct,
  };
}

export function formatUgx(val: number | null | undefined, showDecimals = true): string {
  if (val === null || val === undefined) return 'Missing';
  return new Intl.NumberFormat('en-UG', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(val);
}

export function formatSignedUgx(val: number | null | undefined): string {
  if (val === null || val === undefined) return 'N/A';
  const sign = val > 0 ? '+' : '';
  return `${sign}${formatUgx(val)}`;
}

export function formatPercent(val: number | null | undefined): string {
  if (val === null || val === undefined) return 'N/A';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(2)}%`;
}
