import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExternalVarianceAnalysis } from '../src/engine/riskAndValidationEngine.ts';
import { buildCashFlowStatements, buildChangesInEquity, buildOpeningClosingChecks } from '../src/engine/financialStatementsEngine.ts';
import { areConsecutiveFinancialYears } from '../src/engine/comparativeEngine.ts';

function field(key, value) {
  return {
    key,
    label: key,
    section: 'Profit and Loss',
    subsection: 'Test',
    sourceId: key,
    sourceName: key,
    sourceFile: 'synthetic.html',
    rawValue: value === null ? '' : String(value),
    value,
    status: value === null ? 'blank' : value === 0 ? 'zero' : 'reported',
    originalValue: value,
    originalRawValue: value === null ? '' : String(value),
    originalStatus: value === null ? 'blank' : value === 0 ? 'zero' : 'reported',
  };
}

function returnRecord(values = {}) {
  const fields = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, field(key, value)]));
  return {
    id: 'return-1',
    fileName: 'synthetic.html',
    fileSize: 1,
    fileFormat: 'ura_html',
    uploadedAt: '2026-12-14T00:00:00.000Z',
    metadata: { financialYear: '2024/25', sortDateIso: '2025-06-30' },
    fields,
    orderedFields: Object.values(fields),
    otherExpenses: [],
    nonAllowableDynamic: [],
    allowableDynamic: [],
    wearAndTearClasses: [],
    wearAndTearSubSchedules: [],
    taxComputationItems: [],
    sectionAvailability: { profitAndLoss: true },
    dynamicTables: [],
    sourceMapping: [],
    extractionWarnings: [],
  };
}

test('external expense totals stay unavailable when a component is missing', () => {
  const ret = returnRecord({
    prftLossCrdtTotSales: 100000,
    prftLossTotalPrchs: 20000,
    prftLossTotalOprtnlExp: 10000,
    prftLossTotalOthrExpd: null,
    prftLossTotalAdminExp: 3000,
    prftLossTotalFinclExp: 2000,
    prftLossDepreciation: 1000,
    prftLossTotalCompenstn: 4000,
  });
  const result = buildExternalVarianceAnalysis([ret], [])[0];
  assert.equal(result.plClaimedCashExpenses, null);
  assert.equal(result.plTotalClaimedOutgoings, null);
});

test('equity schedule does not treat missing dividends or opening balances as zero', () => {
  const ret = returnRecord({
    srcFundTotalShareCapital: 1000,
    srcFundTotalReserve: 500,
    scrFundProfitLoss: 200,
    srcFundTotFund: 1200,
    prftLossProfitAfterTax: 300,
    prftLossPropsdDividend: null,
    prftLossBalProfitBfwd: 200,
  });
  const result = buildChangesInEquity([ret])[0];
  assert.equal(result.closingOtherReservesReported, 300);
  assert.equal(result.dividendsDeclared, null);
  assert.equal(result.closingRetainedEarningsCalculated, null);
  assert.equal(result.closingShareCapitalCalculated, null);
  assert.equal(result.closingTotalEquityCalculated, null);
  assert.equal(result.validationStatus, 'Requires Review');
});

test('equity schedule leaves reserves unavailable when neither total nor complete components exist', () => {
  const ret = returnRecord({
    scrFundPremiumAccount: 100,
    srcFundCapitalResrve: null,
    scrFundCapitalRedemption: null,
    scrFundStatutoryReserve: null,
    srcFundRevalResrve: null,
    srcFundTransResrve: null,
    srcFundAnyOthResrve: null,
    scrGenReserve: null,
  });
  const result = buildChangesInEquity([ret])[0];
  assert.equal(result.closingOtherReservesReported, null);
  assert.equal(result.closingOtherReservesCalculated, null);
  assert.equal(result.validationStatus, 'Requires Review');
});

test('manual cash tax evidence recalculates operating cash flow and cash reconciliation', () => {
  const common = {
    prftLossDepreciation: 0,
    prftLossFactDepr: 0,
    prftLossAssetDisposalLoss: 0,
    prftLossDispDeprcbleProfit: 0,
    prftLossUnRealExchng: 0,
    prftLossOthrUnRealizedGain: 0,
    appFundTotalInventory: 0,
    appFundAcntRcvble: 0,
    appFundOthrCurrAsset: 0,
    appFundTotLoanAdvncs: 0,
    appFundSundryCrdtrs: 0,
    appFundTotCurrLiab: 0,
    appFundTotalProvision: 0,
    appFundProvisionForIT: 0,
    appFundProvDividend: 0,
    appFundTotFixedAsset: 0,
    addDurInitAllowTotal: 0,
    dispDurYearTotal: 0,
    appFundTotalInvest: 0,
    srcFundTotalShareCapital: 0,
    srcFundTotLoanFund: 0,
    prftLossPropsdDividend: 0,
    appFundTotBalAvailable: 0,
  };
  const previous = returnRecord(common);
  previous.id = 'previous';
  previous.metadata.financialYear = '2023/24';
  const current = returnRecord({
    ...common,
    prftLossProfitBfrTax: 100,
    compuTaxLiaTotTaxPaid: null,
    prftLossProvIncmTax: 10,
    appFundTotBalAvailable: 90,
  });
  current.id = 'current';
  current.metadata.financialYear = '2024/25';
  const manualEntries = [{
    id: 'manual-tax',
    statementType: 'Cash Flow',
    financialYear: '2024/25',
    itemKey: 'cf_tax_paid',
    itemLabel: 'Income Tax Paid',
    value: -10,
    status: 'entered',
    note: 'Verified against bank statement',
    sourceReference: 'Bank statement page 4',
    updatedAt: '2026-12-15T00:00:00.000Z',
  }];

  const statement = buildCashFlowStatements([previous, current], manualEntries)[1];
  assert.equal(statement.lines.find((line) => line.id === 'cf_tax_paid').amount, -10);
  assert.equal(statement.netOperatingCashFlow, 90);
  assert.equal(statement.netChangeInCash, 90);
  assert.equal(statement.calculatedClosingCash, 90);
  assert.equal(statement.cashVariance, 0);
  assert.equal(statement.completenessStatus, 'Complete');
});

test('manual equity source inputs recalculate closing balances without overriding calculated rows', () => {
  const previous = returnRecord({
    srcFundTotalShareCapital: 100,
    srcFundTotalReserve: 50,
    scrFundProfitLoss: 20,
    srcFundTotFund: 170,
    prftLossProfitAfterTax: 0,
    prftLossPropsdDividend: 0,
    prftLossBalProfitBfwd: 20,
  });
  previous.id = 'previous';
  previous.metadata.financialYear = '2023/24';
  const current = returnRecord({
    srcFundTotalShareCapital: 120,
    srcFundTotalReserve: 60,
    scrFundProfitLoss: 25,
    srcFundTotFund: 185,
    prftLossProfitAfterTax: null,
    prftLossPropsdDividend: 5,
    prftLossBalProfitBfwd: 20,
  });
  current.id = 'current';
  current.metadata.financialYear = '2024/25';
  const manualEntries = [{
    id: 'manual-profit',
    statementType: 'Changes in Equity',
    financialYear: '2024/25',
    itemKey: 'Retained Earnings:Profit / (Loss) After Tax for the Year',
    itemLabel: 'Profit / (Loss) After Tax for the Year',
    value: 20,
    status: 'entered',
    note: 'Verified to signed accounts',
    sourceReference: 'Signed accounts page 8',
    updatedAt: '2026-12-15T00:00:00.000Z',
  }, {
    id: 'manual-prior-period-adjustments',
    statementType: 'Changes in Equity',
    financialYear: '2024/25',
    itemKey: 'Retained Earnings:Prior-Period Adjustments',
    itemLabel: 'Prior-Period Adjustments (net)',
    value: 0,
    status: 'entered',
    note: 'Reviewed ledger; no prior-period adjustments identified.',
    sourceReference: 'General ledger review',
    updatedAt: '2026-12-15T00:00:00.000Z',
  }];

  const equity = buildChangesInEquity([previous, current], manualEntries)[1];
  assert.equal(equity.profitForYear, 20);
  assert.equal(equity.closingRetainedEarningsCalculated, 35);
  assert.equal(equity.closingTotalEquityCalculated, 190);
  assert.equal(equity.retainedEarningsVariance, -10);
});

test('verified PPE cash payment replaces estimate and clears its warning', () => {
  const common = {
    prftLossProfitBfrTax: 0,
    prftLossDepreciation: 0,
    prftLossFactDepr: 0,
    prftLossAssetDisposalLoss: 0,
    prftLossDispDeprcbleProfit: 0,
    prftLossUnRealExchng: 0,
    prftLossOthrUnRealizedGain: 0,
    appFundTotalInventory: 0,
    appFundAcntRcvble: 0,
    appFundOthrCurrAsset: 0,
    appFundTotLoanAdvncs: 0,
    appFundSundryCrdtrs: 0,
    appFundTotCurrLiab: 0,
    appFundTotalProvision: 0,
    appFundProvisionForIT: 0,
    appFundProvDividend: 0,
    appFundTotFixedAsset: 1000,
    appFundTotalInvest: 0,
    srcFundTotalShareCapital: 0,
    srcFundTotLoanFund: 0,
    prftLossPropsdDividend: 0,
    appFundTotBalAvailable: 0,
    compuTaxLiaTotTaxPaid: 0,
    prftLossProvIncmTax: 0,
  };
  const previous = returnRecord(common);
  previous.id = 'previous';
  previous.metadata.financialYear = '2023/24';
  const current = returnRecord({
    ...common,
    appFundTotFixedAsset: 1100,
    addDurInitAllowTotal: 100,
    dispDurYearTotal: 0,
  });
  current.id = 'current';
  current.metadata.financialYear = '2024/25';
  const manualEntries = [{
    id: 'manual-ppe',
    statementType: 'Cash Flow',
    financialYear: '2024/25',
    itemKey: 'cf_inv_ppe',
    itemLabel: 'Purchase of Property, Plant & Equipment',
    value: -100,
    status: 'entered',
    note: 'Verified against supplier payment and bank statement',
    sourceReference: 'Payment voucher PV-001',
    updatedAt: '2026-12-15T00:00:00.000Z',
  }];

  const statement = buildCashFlowStatements([previous, current], manualEntries)[1];
  assert.equal(statement.lines.find((line) => line.id === 'cf_inv_ppe').amount, -100);
  assert.equal(statement.lines.find((line) => line.id === 'cf_inv_ppe').basis, 'Officer-provided');
  assert.equal(statement.netInvestingCashFlow, -100);
  assert.ok(!statement.warnings.some((warning) => warning.startsWith('PPE additions unverified')));
});

test('retained earnings reconciliation includes supported prior-period adjustments', () => {
  const ret = returnRecord({
    srcFundTotalShareCapital: 100,
    srcFundTotalReserve: 150,
    scrFundProfitLoss: 50,
    srcFundTotFund: 250,
    prftLossProfitAfterTax: 30,
    prftLossPropsdDividend: 5,
    prftLossBalProfitBfwd: 20,
  });
  const manualEntries = [{
    id: 'prior-period-adjustment',
    statementType: 'Changes in Equity',
    financialYear: '2024/25',
    itemKey: 'Retained Earnings:Prior-Period Adjustments',
    itemLabel: 'Prior-Period Adjustments (net)',
    value: 7,
    status: 'entered',
    note: 'Verified against prior-period journal',
    sourceReference: 'Journal JV-014',
    updatedAt: '2026-12-15T00:00:00.000Z',
  }];
  const equity = buildChangesInEquity([ret], manualEntries)[0];
  assert.equal(equity.priorPeriodAdjustments, 7);
  assert.equal(equity.closingRetainedEarningsCalculated, 52);
  assert.equal(equity.retainedEarningsVariance, -2);
});

test('retained earnings closing balance stays unavailable until prior-period adjustments are entered or confirmed nil', () => {
  const ret = returnRecord({
    srcFundTotalShareCapital: 100,
    srcFundTotalReserve: 150,
    scrFundProfitLoss: 50,
    srcFundTotFund: 250,
    prftLossProfitAfterTax: 30,
    prftLossPropsdDividend: 5,
    prftLossBalProfitBfwd: 20,
  });
  const equity = buildChangesInEquity([ret])[0];
  assert.equal(equity.priorPeriodAdjustments, null);
  assert.equal(equity.closingRetainedEarningsCalculated, null);
  assert.ok(equity.notes.some((note) => note.includes('Prior-period adjustments')));
});

 
test('working-capital subtotal calculates from inventory, receivables and payables when optional components are unavailable', () => {
  const previous = returnRecord({
    prftLossProfitBfrTax: 100, prftLossDepreciation: 0, prftLossFactDepr: 0,
    prftLossAssetDisposalLoss: 0, prftLossDispDeprcbleProfit: 0,
    prftLossUnRealExchng: 0, prftLossOthrUnRealizedGain: 0,
    appFundTotalInventory: 100, appFundAcntRcvble: 50, appFundSundryCrdtrs: 40,
    compuTaxLiaSelfAss: 0, compuTaxLiaTotProvTax: 0, compuTaxLiaTotTaxPaid: 0,
  });
  previous.id = 'previous'; previous.metadata.financialYear = '2023/24';
  const current = returnRecord({
    prftLossProfitBfrTax: 100, prftLossDepreciation: 0, prftLossFactDepr: 0,
    prftLossAssetDisposalLoss: 0, prftLossDispDeprcbleProfit: 0,
    prftLossUnRealExchng: 0, prftLossOthrUnRealizedGain: 0,
    appFundTotalInventory: 120, appFundAcntRcvble: 70, appFundSundryCrdtrs: 60,
    appFundOthrCurrAsset: null, appFundTotLoanAdvncs: null, appFundTotCurrLiab: null,
    appFundTotalProvision: null, appFundProvisionForIT: null, appFundProvDividend: null,
    compuTaxLiaSelfAss: 0, compuTaxLiaTotProvTax: 0, compuTaxLiaTotTaxPaid: 0,
  });
  current.id = 'current'; current.metadata.financialYear = '2024/25';
  const statement = buildCashFlowStatements([previous, current])[1];
  const wc = statement.lines.find((line) => line.id === 'cf_wc_missing');
  assert.equal(wc.amount, -20);
  assert.equal(wc.basis, 'Calculated');
  assert.match(wc.assumptionNote, /Other current assets\/advances excluded/);
  assert.equal(statement.lines.find((line) => line.id === 'cf_cash_ops').amount, 80);
});

test('snapshot initial year is marked not applicable rather than missing comparative data', () => {
  const ret = returnRecord({
    prftLossProfitBfrTax: 100, prftLossDepreciation: 0, prftLossFactDepr: 0,
    prftLossAssetDisposalLoss: 0, prftLossDispDeprcbleProfit: 0,
    prftLossUnRealExchng: 0, prftLossOthrUnRealizedGain: 0,
    compuTaxLiaSelfAss: 0, compuTaxLiaTotProvTax: 0, compuTaxLiaTotTaxPaid: 0,
    appFundTotBalAvailable: 500,
  });
  const profile = {
    returnHistory: 'snapshot_initial_year', businessCommencementDate: '',
    taxRegistrationDate: '', registeredObligations: 'Income Tax',
    officerNotes: 'Only selected returns supplied for this examination.', checklist: {},
  };
  const statement = buildCashFlowStatements([ret], [], profile)[0];
  assert.equal(statement.lines.find((line) => line.id === 'cf_wc_missing').basis, 'Not applicable');
  assert.match(statement.lines.find((line) => line.id === 'cf_wc_missing').assumptionNote, /does not establish the taxpayer/);
  assert.equal(statement.lines.find((line) => line.id === 'cf_open_cash').basis, 'Not applicable');
  assert.equal(statement.baselinePeriod, true);
});

test('cash tax paid uses Section H cash payment components and excludes withholding credits', () => {
  const common = {
    appFundTotalInventory: 0, appFundAcntRcvble: 0, appFundSundryCrdtrs: 0,
    appFundOthrCurrAsset: 0, appFundTotLoanAdvncs: 0, appFundTotCurrLiab: 0,
    appFundTotalProvision: 0, appFundProvisionForIT: 0, appFundProvDividend: 0,
    appFundTotFixedAsset: 0, addDurInitAllowTotal: 0, dispDurYearTotal: 0,
    appFundTotalInvest: 0, srcFundTotalShareCapital: 0, srcFundTotLoanFund: 0,
    prftLossPropsdDividend: 0, appFundTotBalAvailable: 100,
    prftLossDepreciation: 0, prftLossFactDepr: 0, prftLossAssetDisposalLoss: 0,
    prftLossDispDeprcbleProfit: 0, prftLossUnRealExchng: 0, prftLossOthrUnRealizedGain: 0,
    compuTaxLiaSelfAss: 0, compuTaxLiaTotProvTax: 0, compuTaxLiaTotTaxPaid: 0,
    compuTaxLiaTaxWithHeld: 0, schWthdGrossTax: 0,
  };
  const previous = returnRecord(common);
  previous.id = 'previous'; previous.metadata.financialYear = '2023/24';
  const current = returnRecord({
    ...common, prftLossProfitBfrTax: 100, appFundTotBalAvailable: 90,
    compuTaxLiaSelfAss: 50, compuTaxLiaTotProvTax: 20, compuTaxLiaTotTaxPaid: 170,
    compuTaxLiaTaxWithHeld: 100, schWthdGrossTax: 100,
    chrgIncmTaxAsetLossSTaxAssed: 500,
  });
  current.id = 'current'; current.metadata.financialYear = '2024/25';
  const tax = buildCashFlowStatements([previous, current])[1].lines.find((line) => line.id === 'cf_tax_paid');
  assert.equal(tax.amount, -70);
  assert.match(tax.assumptionNote, /WHT credits excluded/);
});

test('Section C tax assessed is not substituted for missing Section H cash tax paid', () => {
  const ret = returnRecord({
    prftLossProfitBfrTax: 100, prftLossDepreciation: 0, prftLossFactDepr: 0,
    prftLossAssetDisposalLoss: 0, prftLossDispDeprcbleProfit: 0,
    prftLossUnRealExchng: 0, prftLossOthrUnRealizedGain: 0,
    compuTaxLiaSelfAss: null, compuTaxLiaTotProvTax: null,
    compuTaxLiaTotTaxPaid: null, compuTaxLiaTaxWithHeld: null,
    schWthdGrossTax: null, chrgIncmTaxAsetLossSTaxAssed: 500,
  });
  const tax = buildCashFlowStatements([ret])[0].lines.find((line) => line.id === 'cf_tax_paid');
  assert.equal(tax.amount, null);
  assert.match(tax.assumptionNote, /Assessment is not proof of cash paid/);
});


test('non-consecutive uploaded years are not treated as adjacent comparative periods', () => {
  const previous = returnRecord({
    appFundTotalInventory: 100, appFundAcntRcvble: 50, appFundSundryCrdtrs: 40,
    appFundTotBalAvailable: 100, srcFundTotLoanFund: 200,
  });
  previous.id = '2022-return';
  previous.metadata.financialYear = '2022/23';
  const later = returnRecord({
    appFundTotalInventory: 150, appFundAcntRcvble: 75, appFundSundryCrdtrs: 60,
    appFundTotBalAvailable: 120, srcFundTotLoanFund: 250,
  });
  later.id = '2024-return';
  later.metadata.financialYear = '2024/25';

  const statement = buildCashFlowStatements([previous, later])[1];
  assert.equal(statement.previousFinancialYear, null);
  assert.equal(statement.lines.find((line) => line.id === 'cf_wc_missing').amount, null);
  assert.equal(statement.lines.find((line) => line.id === 'cf_wc_missing').basis, 'Requires supporting information');
  assert.ok(statement.warnings.some((warning) => warning.includes('immediately preceding financial year')));
  assert.deepEqual(buildOpeningClosingChecks([previous, later]), []);
});


test('financial-year adjacency recognises gaps in selected return snapshots', () => {
  assert.equal(areConsecutiveFinancialYears('2022/23', '2023/24'), true);
  assert.equal(areConsecutiveFinancialYears('2022/23', '2024/25'), false);
  assert.equal(areConsecutiveFinancialYears('2023', '2024'), true);
  assert.equal(areConsecutiveFinancialYears('Unknown FY', '2024/25'), false);
});
