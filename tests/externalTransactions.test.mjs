import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildExternalRecordsFromSheet, inspectExternalFile } from '../src/engine/externalDataParser.ts';
import { assessWhtTaxCalculation, buildExternalTransactionReconciliation } from '../src/engine/riskAndValidationEngine.ts';

const whtHeaders = [
  'Supplier Identification Number', 'Supplier Name', 'Taxpayer Identification Number',
  'Taxpayer Name', 'Return From Date', 'Return To Date', 'Tax Rate', 'Payment Date',
  'Amount Paid', 'Tax Deducted', 'Tax Remitted', 'Fiscal Year', 'Return Number',
  'Payment Nature Description',
];
const whtRow = {
  'Supplier Identification Number': '1000358204',
  'Supplier Name': 'BLOCK TECHNICAL SERVICES LTD',
  'Taxpayer Identification Number': '1000507394',
  'Taxpayer Name': 'ISINGIRO DISTRICT LOCAL GOVERNMENT',
  'Return From Date': '01/06/2025 00:00',
  'Return To Date': '30/06/2025 00:00',
  'Tax Rate': '6',
  'Payment Date': '30/06/2025 00:00',
  'Amount Paid': '46107016',
  'Tax Deducted': '2766420.96',
  'Tax Remitted': '2766420.96',
  'Fiscal Year': '2024-25',
  'Return Number': 'PSOL26025491880',
  'Payment Nature Description': 'Supplies and Government Payment',
};

test('WHT import retains supplier and payer TIN roles, dates, amounts and return reference', () => {
  const records = buildExternalRecordsFromSheet({
    fileName: 'wht-third-party.xlsx',
    sourceType: 'wht_sales',
    mapping: {
      fyCol: 'Fiscal Year', dateCol: 'Payment Date', salesCol: 'Amount Paid',
      purchasesCol: '', taxCol: 'Tax Deducted', counterpartyCol: 'Taxpayer Name',
      refCol: '', taxpayerTinCol: 'Supplier Identification Number', taxpayerNameCol: 'Supplier Name',
      counterpartyTinCol: 'Taxpayer Identification Number', taxRateCol: 'Tax Rate',
      taxRemittedCol: 'Tax Remitted', descriptionCol: 'Payment Nature Description',
      returnNumberCol: 'Return Number', grossUpWhtSalesAt6Pct: false,
    },
    sheet: { sheetName: 'WHT', headers: whtHeaders, rows: [whtRow], suggestedMapping: {
      fyCol: 'Fiscal Year', dateCol: 'Payment Date', salesCol: 'Amount Paid',
      purchasesCol: '', taxCol: 'Tax Deducted', counterpartyCol: 'Taxpayer Name',
      refCol: '', taxpayerTinCol: 'Supplier Identification Number', taxpayerNameCol: 'Supplier Name',
      counterpartyTinCol: 'Taxpayer Identification Number', taxRateCol: 'Tax Rate',
      taxRemittedCol: 'Tax Remitted', descriptionCol: 'Payment Nature Description',
      returnNumberCol: 'Return Number', grossUpWhtSalesAt6Pct: false,
    }, detectedFys: ['2024/25'] },
    workspaceReturns: [],
  });
  assert.equal(records.length, 1);
  const tx = records[0].transactionRows?.[0];
  assert.ok(tx);
  assert.equal(tx.taxpayerTin, '1000358204');
  assert.equal(tx.counterpartyTin, '1000507394');
  assert.equal(tx.transactionDate, '30/06/2025');
  assert.equal(tx.amount, 46107016);
  assert.equal(tx.taxDeducted, 2766420.96);
  assert.equal(tx.taxRemitted, 2766420.96);
  assert.equal(tx.taxRate, 6);
  assert.equal(tx.returnNumber, 'PSOL26025491880');
});

test('transaction reconciliation matches WHT payment to same-party EFRIS invoice', () => {
  const efris = {
    id: 'efris-1', sourceType: 'efris_sales', financialYear: '2024/25',
    transactionDate: '20/06/2025', taxpayerTin: '1000358204', counterpartyTin: '1000507394',
    counterpartyName: 'ISINGIRO DISTRICT LOCAL GOVERNMENT', reference: 'FDN-1',
    amount: 46107016, netAmount: 46107016, grossAmount: 54406278.88, taxAmount: 8299262.88,
    taxRate: null, taxDeducted: null, taxRemitted: null, description: 'Works',
    sourceFile: 'efris.xlsx', sourceRow: 2,
  };
  const payment = {
    id: 'wht-1', sourceType: 'wht_sales', financialYear: '2024/25',
    transactionDate: '30/06/2025', taxpayerTin: '1000358204', counterpartyTin: '1000507394',
    counterpartyName: 'ISINGIRO DISTRICT LOCAL GOVERNMENT', reference: '',
    returnNumber: 'PSOL26025491880', amount: 46107016, netAmount: null, grossAmount: 46107016,
    taxAmount: 2766420.96, taxRate: 6, taxDeducted: 2766420.96, taxRemitted: 2766420.96,
    description: 'Supplies and Government Payment', sourceFile: 'wht.xlsx', sourceRow: 2,
  };
  const records = [
    { id: 'efris', sourceType: 'efris_sales', financialYear: '2024/25', fileName: 'efris.xlsx', uploadedAt: '', entryMode: 'file_upload', salesAmount: 46107016, purchasesAmount: null, taxAmount: 8299262.88, recordCount: 1, periodCoverage: 'June', transactionRows: [efris] },
    { id: 'wht', sourceType: 'wht_sales', financialYear: '2024/25', fileName: 'wht.xlsx', uploadedAt: '', entryMode: 'file_upload', salesAmount: 46107016, purchasesAmount: null, taxAmount: 2766420.96, recordCount: 1, periodCoverage: 'June', transactionRows: [payment] },
  ];
  const result = buildExternalTransactionReconciliation(records);
  assert.equal(result.matchedCount, 1);
  assert.equal(result.unmatchedCount, 0);
  assert.equal(result.rows[0].status, 'Possible match – amount, party and date');
  assert.equal(result.rows[0].invoice?.reference, 'FDN-1');
});

test('same-party WHT payments without a nearby invoice remain timing differences, not automatic failures', () => {
  const payment = {
    id: 'wht-2', sourceType: 'wht_sales', financialYear: '2024/25',
    transactionDate: '30/06/2025', taxpayerTin: 'TAXPAYER', counterpartyTin: 'AGENT',
    counterpartyName: 'Agent', reference: '', amount: 100000, netAmount: null, grossAmount: 100000,
    taxAmount: 6000, taxRate: 6, taxDeducted: 6000, taxRemitted: 6000,
    description: '', sourceFile: 'wht.xlsx', sourceRow: 3,
  };
  const invoice = { ...payment, id: 'efris-2', sourceType: 'efris_sales', transactionDate: '01/01/2024', reference: 'FDN-2', amount: 100000, netAmount: 100000, grossAmount: 118000, taxAmount: 18000 };
  const records = [
    { id: 'efris', sourceType: 'efris_sales', financialYear: '2023/24', fileName: 'efris.xlsx', uploadedAt: '', entryMode: 'file_upload', salesAmount: 100000, purchasesAmount: null, taxAmount: 18000, recordCount: 1, periodCoverage: 'Jan', transactionRows: [invoice] },
    { id: 'wht', sourceType: 'wht_sales', financialYear: '2024/25', fileName: 'wht.xlsx', uploadedAt: '', entryMode: 'file_upload', salesAmount: 100000, purchasesAmount: null, taxAmount: 6000, recordCount: 1, periodCoverage: 'Jun', transactionRows: [payment] },
  ];
  const result = buildExternalTransactionReconciliation(records);
  assert.equal(result.rows[0].status, 'Timing difference – review');
  assert.equal(result.unmatchedCount, 0);
});

test('WHT supplier payments are matched against EFRIS purchases using taxpayer and supplier TIN roles', () => {
  const efrisPurchase = {
    id: 'efris-purchase-1', sourceType: 'efris_purchases', financialYear: '2024/25',
    transactionDate: '20/06/2025', taxpayerTin: '1000507394', taxpayerName: 'ISINGIRO DISTRICT LOCAL GOVERNMENT',
    counterpartyTin: '1000358204', counterpartyName: 'BLOCK TECHNICAL SERVICES LTD',
    reference: 'PUR-FDN-1', amount: 46107016, netAmount: 46107016, grossAmount: 54406278.88,
    taxAmount: 8299262.88, taxRate: null, taxDeducted: null, taxRemitted: null,
    description: 'Building works', sourceFile: 'efris-purchases.xlsx', sourceRow: 2,
  };
  const whtPurchase = {
    id: 'wht-purchase-1', sourceType: 'wht_purchases', financialYear: '2024/25',
    transactionDate: '30/06/2025', taxpayerTin: '1000507394', taxpayerName: 'ISINGIRO DISTRICT LOCAL GOVERNMENT',
    counterpartyTin: '1000358204', counterpartyName: 'BLOCK TECHNICAL SERVICES LTD',
    reference: '', returnNumber: 'PSOL26025491880', amount: 46107016, netAmount: null,
    grossAmount: 46107016, taxAmount: 2766420.96, taxRate: 6, taxDeducted: 2766420.96,
    taxRemitted: 2766420.96, description: 'Supplies and Government Payment',
    sourceFile: 'wht-purchases.xlsx', sourceRow: 2,
  };
  const records = [
    { id: 'ep', sourceType: 'efris_purchases', financialYear: '2024/25', fileName: 'efris-purchases.xlsx', uploadedAt: '', entryMode: 'file_upload', salesAmount: null, purchasesAmount: 46107016, taxAmount: 8299262.88, recordCount: 1, periodCoverage: 'June', transactionRows: [efrisPurchase] },
    { id: 'wp', sourceType: 'wht_purchases', financialYear: '2024/25', fileName: 'wht-purchases.xlsx', uploadedAt: '', entryMode: 'file_upload', salesAmount: null, purchasesAmount: 46107016, taxAmount: 2766420.96, recordCount: 1, periodCoverage: 'June', transactionRows: [whtPurchase] },
  ];
  const result = buildExternalTransactionReconciliation(records);
  assert.equal(result.purchaseMatchedCount, 1);
  assert.equal(result.purchaseUnmatchedCount, 0);
  assert.equal(result.purchaseRows[0].invoice?.reference, 'PUR-FDN-1');
});

test('WHT purchase CSV is classified as purchases and Amount Paid is not mapped as sales', async () => {
  const csv = [
    'Supplier Identification Number,Supplier Name,Taxpayer Identification Number,Taxpayer Name,Tax Rate,Payment Date,Amount Paid,Tax Deducted,Tax Remitted,Fiscal Year,Return Number',
    '1000358204,BLOCK TECHNICAL SERVICES LTD,1000507394,ISINGIRO DISTRICT LOCAL GOVERNMENT,6,30/06/2025 00:00,46107016,2766420.96,2766420.96,2024-25,PSOL26025491880',
  ].join('\n');
  const file = new File([csv], 'wht-purchases.csv', { type: 'text/csv' });
  const inspected = await inspectExternalFile(file, []);
  assert.equal(inspected.suggestedSourceType, 'wht_purchases');
  assert.equal(inspected.sheets[0].suggestedMapping.salesCol, '');
  assert.equal(inspected.sheets[0].suggestedMapping.purchasesCol, 'Amount Paid');
  assert.equal(inspected.sheets[0].suggestedMapping.taxpayerTinCol, 'Taxpayer Identification Number');
  assert.equal(inspected.sheets[0].suggestedMapping.counterpartyTinCol, 'Supplier Identification Number');
});


test('direct EFRIS-to-VAT sales differences are review leads, not automatic failures', async () => {
  const { buildExternalVarianceAnalysis } = await import('../src/engine/riskAndValidationEngine.ts');
  const parsedReturn = {
    id: 'return-1', metadata: { financialYear: '2024/25' },
    fields: { prftLossCrdtTotSales: { value: 1000000, manualOverride: undefined } },
    sectionAvailability: { profitAndLoss: true },
  };
  const records = [
    { id: 'vat', sourceType: 'vat_return', financialYear: '2024/25', salesAmount: 950000, purchasesAmount: null, taxAmount: null },
    { id: 'efris', sourceType: 'efris_sales', financialYear: '2024/25', salesAmount: 1000000, purchasesAmount: null, taxAmount: null },
  ];
  const result = buildExternalVarianceAnalysis([parsedReturn], records)[0];
  const comparison = result.salesRows.find((row) => row.id === 'ext_efris_vat');
  assert.ok(comparison);
  assert.equal(comparison.varianceAmount, -50000);
  assert.equal(comparison.status, 'REVIEW');
  assert.match(comparison.finding, /reconcile timing, credit notes and VAT treatment/);
});


test('WHT arithmetic check compares amount paid, reported rate, deduction and remittance', () => {
  const payment = {
    amount: 46107016, grossAmount: 46107016, taxRate: 6,
    taxDeducted: 2766420.96, taxRemitted: 2766420.96,
  };
  const consistent = assessWhtTaxCalculation(payment);
  assert.equal(consistent.expectedTax, 2766420.96);
  assert.equal(consistent.deductionVariance, 0);
  assert.equal(consistent.remittanceVariance, 0);
  assert.equal(consistent.status, 'CONSISTENT');

  const mismatch = assessWhtTaxCalculation({ ...payment, taxDeducted: 2500000, taxRemitted: 2400000 });
  assert.equal(mismatch.status, 'REVIEW');
  assert.notEqual(mismatch.deductionVariance, 0);
  assert.notEqual(mismatch.remittanceVariance, 0);

  const incomplete = assessWhtTaxCalculation({ ...payment, taxRate: null });
  assert.equal(incomplete.status, 'INSUFFICIENT DATA');
});
