import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExternalVarianceAnalysis } from '../src/engine/riskAndValidationEngine.ts';
import { buildChangesInEquity } from '../src/engine/financialStatementsEngine.ts';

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
  assert.equal(result.plNonStaffExpenses, null);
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
