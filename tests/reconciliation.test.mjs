import test from 'node:test';
import assert from 'node:assert/strict';
import { runReconciliationChecks } from '../src/engine/riskAndValidationEngine.ts';

function makeField(key, value) {
  const status = value === null ? 'blank' : value === 0 ? 'zero' : 'reported';
  return {
    key,
    label: key,
    section: 'Synthetic',
    subsection: 'Regression fixture',
    sourceId: key,
    sourceName: key,
    sourceFile: 'synthetic-return.html',
    rawValue: value === null ? '' : String(value),
    value,
    status,
    originalValue: value,
    originalRawValue: value === null ? '' : String(value),
    originalStatus: status,
  };
}

function makeClassRow(classKey, values) {
  const names = {
    openingWdv: 'Opening WDV',
    additions: 'Additions',
    disposals: 'Disposals',
    netAmount: 'Net Amount',
    wearAndTearAllowance: 'Wear and Tear Allowance',
    closingWdv: 'Closing WDV',
  };
  const row = {
    classKey,
    className: classKey === 'Total' ? 'Total' : `Class ${classKey}`,
    rateLabel: 'Synthetic',
  };
  for (const [key, label] of Object.entries(names)) {
    row[key] = makeField(`${key}_${classKey}`, values[key] ?? null);
    row[key].label = label;
  }
  return row;
}

function makeReturn({
  id = 'synthetic-2024',
  periodFrom = '01/07/2024',
  financialYear = '2024/25',
  fields = {},
  sections = {},
  wearAndTearClasses = [],
  otherExpenses = [],
} = {}) {
  const extractedFields = {};
  for (const [key, value] of Object.entries(fields)) {
    extractedFields[key] = makeField(key, value);
  }
  return {
    id,
    fileName: `${id}.html`,
    fileSize: 100,
    fileFormat: 'ura_html',
    uploadedAt: '2026-01-01T00:00:00.000Z',
    metadata: {
      taxpayerName: 'SYNTHETIC TEST TAXPAYER',
      tin: 'SYNTHETIC-TIN',
      tradeName: '',
      entityType: 'Company',
      returnFormTitle: 'Synthetic URA Return',
      returnType: 'Original',
      receiptDate: '',
      receiptNo: '',
      periodFrom,
      periodTo: periodFrom === '01/07/2020' ? '30/06/2021' : '30/06/2025',
      financialYear,
      sortDateIso: periodFrom === '01/07/2020' ? '2020-07-01' : '2024-07-01',
      refId: '',
      taxPayerId: '',
      balanceSheetAsOn: '',
      profitLossPeriodLabel: '',
    },
    fields: extractedFields,
    orderedFields: Object.values(extractedFields),
    otherExpenses,
    nonAllowableDynamic: [],
    allowableDynamic: [],
    wearAndTearClasses,
    wearAndTearSubSchedules: [],
    taxComputationItems: [],
    sectionAvailability: {
      sectionC: false,
      sectionD: false,
      balanceSheet: false,
      profitAndLoss: false,
      otherExpenses: false,
      sectionH: false,
      taxComputation: false,
      wearAndTear: false,
      ...sections,
    },
    dynamicTables: [],
    sourceMapping: [],
    extractionWarnings: [],
  };
}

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

function makeModernScheduleRows() {
  const rows = [
    makeClassRow('40', {
      openingWdv: 100000,
      additions: 10000,
      disposals: 5000,
      netAmount: 105000,
      wearAndTearAllowance: 42000,
      closingWdv: 63000,
    }),
    makeClassRow('35', {
      openingWdv: 80000,
      additions: 0,
      disposals: 0,
      netAmount: 80000,
      wearAndTearAllowance: 24000,
      closingWdv: 56000,
    }),
    makeClassRow('30', {
      openingWdv: 60000,
      additions: 0,
      disposals: 0,
      netAmount: 60000,
      wearAndTearAllowance: 12000,
      closingWdv: 48000,
    }),
    makeClassRow('20', {
      openingWdv: 0,
      additions: 0,
      disposals: 0,
      netAmount: 0,
      wearAndTearAllowance: 0,
      closingWdv: 0,
    }),
  ];
  const keys = ['openingWdv', 'additions', 'disposals', 'netAmount', 'wearAndTearAllowance', 'closingWdv'];
  const totals = Object.fromEntries(
    keys.map((key) => [key, rows.reduce((sum, row) => sum + row[key].value, 0)])
  );
  rows.push(makeClassRow('Total', totals));
  return rows;
}

function makeCompleteTaxFields() {
  const fields = {
    profitLossBeforeTax: 100000,
    totAmtAdded: 10000,
    totDeduct: 78000,
    adjDepreciateCapitl: 32000,
    incmCapitalGain: 5000,
    capitalLoss: 1000,
    chrgIncProfitBsns: 36000,
    lossPrvsYear: 4000,
    incmBsnsActvty: 32000,
    chrgIncmTaxAsetBusiness: 32000,
    chrgIncmTaxAsetBsnsTaxRate: 30,
    chrgIncmTaxAsetBsnsTaxAmnt: 9600,
    compuTaxLiaAggregateTaxLia: 9600,
    compuTaxLiaTotProvTax: 1000,
    schWthdGrossTax: 2000,
    compuTaxLiaTaxWithHeld: 2000,
    compuTaxLiaSelfAss: 0,
    compuTaxLiaTotTaxPaid: 3000,
    incomeTaxPayableNewlyAdded: 6600,
    compuTaxLiaRefund: 0,
    totalAllowance: 78000,
    capitalDeduct: 78000,
  };
  for (const key of additionKeys) fields[key] = 0;
  fields.addDepreciation = 10000;
  for (const key of deductionKeys) fields[key] = 0;
  fields.capitalDeduct = 78000;
  return fields;
}

function getCheck(checks, canonicalKey) {
  return checks.find((item) => item.canonicalKey === canonicalKey);
}

test('synthetic Schedule 1, Section C/H and modern Schedule 2 reconcile', () => {
  const ret = makeReturn({
    fields: makeCompleteTaxFields(),
    sections: { taxComputation: true, wearAndTear: true },
    wearAndTearClasses: makeModernScheduleRows(),
  });
  const checks = runReconciliationChecks([ret]);

  for (const key of [
    's1_additions_sum',
    's1_deductions_sum',
    's1_before_losses',
    's1_chargeable_income',
    'section_c_business_tax',
    'section_h_wht_credit',
    'section_h_total_credits',
    'section_h_net_payable',
    'section_h_refund',
    'wt_sum_openingWdv',
    'wt_sum_additions',
    'wt_sum_disposals',
    'wt_sum_netAmount',
    'wt_sum_wearAndTearAllowance',
    'wt_sum_closingWdv',
    'wt_net_40',
    'wt_net_35',
    'wt_net_30',
    'wt_rate_40',
    'wt_rate_35',
    'wt_rate_30',
    'wt_close_40',
    'wt_close_35',
    'wt_close_30',
  ]) {
    assert.equal(getCheck(checks, key)?.status, 'Passed', `${key} should pass`);
  }

  assert.equal(getCheck(checks, 'wt_rate_35')?.expectedFormula, 'Net Amount × 30% = Wear & Tear Allowance');
  assert.equal(getCheck(checks, 'wt_rate_30')?.expectedFormula, 'Net Amount × 20% = Wear & Tear Allowance');
  assert.equal(getCheck(checks, 'wt_legacy_class4'), undefined, 'zero legacy Class IV row should not create a review flag');
});

test('modern Schedule 2 totals ignore the unused legacy fourth class column', () => {
  const rows = makeModernScheduleRows();
  const legacy = rows.find((row) => row.classKey === '20');
  for (const key of ['openingWdv', 'additions', 'disposals', 'netAmount', 'wearAndTearAllowance', 'closingWdv']) {
    legacy[key] = makeField(`legacy_${key}`, null);
  }
  const ret = makeReturn({
    fields: makeCompleteTaxFields(),
    sections: { taxComputation: true, wearAndTear: true },
    wearAndTearClasses: rows,
  });
  const checks = runReconciliationChecks([ret]);
  assert.equal(getCheck(checks, 'wt_sum_netAmount')?.status, 'Passed');
});

test('pre-July 2021 Schedule 2 retains the four historical depreciation rates', () => {
  const values = [
    ['40', 100000, 40000],
    ['35', 100000, 35000],
    ['30', 100000, 30000],
    ['20', 100000, 20000],
  ];
  const rows = values.map(([key, base, allowance]) =>
    makeClassRow(key, {
      openingWdv: base,
      additions: 0,
      disposals: 0,
      netAmount: base,
      wearAndTearAllowance: allowance,
      closingWdv: base - allowance,
    })
  );
  const keys = ['openingWdv', 'additions', 'disposals', 'netAmount', 'wearAndTearAllowance', 'closingWdv'];
  const total = Object.fromEntries(
    keys.map((key) => [key, rows.reduce((sum, row) => sum + row[key].value, 0)])
  );
  rows.push(makeClassRow('Total', total));
  const ret = makeReturn({
    id: 'synthetic-2020',
    periodFrom: '01/07/2020',
    financialYear: '2020/21',
    sections: { wearAndTear: true },
    wearAndTearClasses: rows,
  });
  const checks = runReconciliationChecks([ret]);
  for (const key of ['40', '35', '30', '20']) {
    assert.equal(getCheck(checks, `wt_rate_${key}`)?.status, 'Passed');
  }
});

test('Schedule 2 does not assume a depreciation regime when the return period is unavailable', () => {
  const ret = makeReturn({
    fields: makeCompleteTaxFields(),
    sections: { taxComputation: true, wearAndTear: true },
    wearAndTearClasses: makeModernScheduleRows(),
  });
  ret.metadata.periodFrom = '';
  const checks = runReconciliationChecks([ret]);
  assert.equal(getCheck(checks, 'wt_regime_unknown')?.status, 'Requires manual review');
});

test('Schedule 1 component subtotal becomes manual review when any component is missing', () => {
  const fields = makeCompleteTaxFields();
  delete fields.donation;
  const ret = makeReturn({
    fields,
    sections: { taxComputation: true },
  });
  const checks = runReconciliationChecks([ret]);
  assert.equal(getCheck(checks, 's1_additions_sum')?.status, 'Requires manual review');
});

test('Schedule 2 legacy fourth column with a non-zero balance is flagged for review after July 2021', () => {
  const rows = makeModernScheduleRows();
  const legacy = rows.find((row) => row.classKey === '20');
  legacy.openingWdv = makeField('legacy_opening', 1000);
  const ret = makeReturn({
    fields: makeCompleteTaxFields(),
    sections: { taxComputation: true, wearAndTear: true },
    wearAndTearClasses: rows,
  });
  const checks = runReconciliationChecks([ret]);
  assert.equal(getCheck(checks, 'wt_legacy_class4')?.status, 'Requires manual review');
});

test('P&L profit-before-tax reconciliation does not assume missing income is zero', () => {
  const ret = makeReturn({
    fields: {
      prftLossCrdtTotSales: 1000,
      prftLossCostofSales: 0,
      prftLossGrossProfit: 1000,
      prftLossTotalOprtnlExp: 0,
      prftLossTotalOthrExpd: 0,
      prftLossTotalAdminExp: 0,
      prftLossTotalFinclExp: 0,
      prftLossProfitBfrTax: 1000,
    },
    sections: { profitAndLoss: true },
  });
  const checks = runReconciliationChecks([ret]);
  assert.equal(getCheck(checks, 'pbt')?.status, 'Requires manual review');
});

test('inventory component reconciliation does not coerce missing components to zero', () => {
  const ret = makeReturn({
    fields: {
      appFundTotalInventory: 1000,
      appFundInvntrStores: 1000,
      appFundRawMtrlInvntry: 0,
    },
    sections: { balanceSheet: true },
  });
  const checks = runReconciliationChecks([ret]);
  assert.equal(getCheck(checks, 'inv_comp')?.status, 'Requires manual review');
});

test('retained earnings continuity requires a reported proposed-dividend value', () => {
  const previous = makeReturn({
    id: 'synthetic-2023',
    periodFrom: '01/07/2020',
    financialYear: '2020/21',
    fields: { scrFundProfitLoss: 10000 },
  });
  previous.metadata.sortDateIso = '2023-07-01';
  const current = makeReturn({
    id: 'synthetic-2024',
    fields: {
      prftLossProfitAfterTax: 5000,
      scrFundProfitLoss: 15000,
    },
  });
  const checks = runReconciliationChecks([previous, current]);
  assert.equal(getCheck(checks, 're_roll')?.status, 'Requires manual review');
});
