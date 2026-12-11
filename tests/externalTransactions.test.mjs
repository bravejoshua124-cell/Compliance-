import { test } from 'node:test';
import * as XLSX from 'xlsx';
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


test('VAT import keeps each declared tax base separate and does not infer generic turnover', async () => {
  const csv = [
    'Financial Year,Month-Year,Standard Rated Sales,Zero Rated Sales,Exempt Local Sales,Capital Goods Sold (Business Assets),VAT Charged,Local Purchases,Imported Services,Input VAT',
    '2024/25,Jul-2024,100000000,20000000,5000000,3000000,18000000,40000000,2000000,7200000',
    '2024/25,Aug-2024,110000000,10000000,6000000,0,19800000,45000000,1000000,8100000',
  ].join('\n');
  const file = new File([csv], 'vat-monthly-summary.csv', { type: 'text/csv' });
  const inspected = await inspectExternalFile(file, []);
  assert.equal(inspected.suggestedSourceType, 'vat_return');
  const sheet = inspected.sheets[0];
  const mapping = sheet.suggestedMapping;
  assert.equal(mapping.salesCol, '');
  assert.equal(mapping.purchasesCol, '');
  assert.equal(mapping.taxCol, '');
  assert.equal(mapping.vatStandardRatedSalesCol, 'Standard Rated Sales');
  assert.equal(mapping.vatZeroRatedSalesCol, 'Zero Rated Sales');
  assert.equal(mapping.vatExemptSalesCol, 'Exempt Local Sales');
  assert.equal(mapping.vatOutputTaxCol, 'VAT Charged');
  assert.equal(mapping.vatLocalPurchasesCol, 'Local Purchases');
  assert.equal(mapping.vatImportedServicesCol, 'Imported Services');
  const records = buildExternalRecordsFromSheet({
    fileName: file.name,
    sourceType: 'vat_return',
    sheet,
    mapping,
    workspaceReturns: [],
  });
  assert.equal(records.length, 1);
  const record = records[0];
  assert.equal(record.salesAmount, null);
  assert.equal(record.purchasesAmount, null);
  assert.equal(record.taxAmount, null);
  assert.equal(record.vatBreakdown?.standardRatedSales, 210000000);
  assert.equal(record.vatBreakdown?.zeroRatedSales, 30000000);
  assert.equal(record.vatBreakdown?.exemptSales, 11000000);
  assert.equal(record.vatBreakdown?.capitalGoodsSales, 3000000);
  assert.equal(record.vatBreakdown?.outputVat, 37800000);
  assert.equal(record.vatBreakdown?.localPurchases, 85000000);
  assert.equal(record.vatBreakdown?.importedServices, 3000000);
  assert.equal(record.vatBreakdown?.inputVat, 15300000);
});

test('VAT import preserves missing category values as null rather than zero', async () => {
  const csv = [
    'Financial Year,Month-Year,Standard Rated Sales,Zero Rated Sales,Exempt Local Sales',
    '2024/25,Jul-2024,100000000,,',
  ].join('\n');
  const file = new File([csv], 'vat-incomplete.csv', { type: 'text/csv' });
  const inspected = await inspectExternalFile(file, []);
  const records = buildExternalRecordsFromSheet({
    fileName: file.name,
    sourceType: 'vat_return',
    sheet: inspected.sheets[0],
    mapping: inspected.sheets[0].suggestedMapping,
    workspaceReturns: [],
  });
  assert.equal(records[0].vatBreakdown?.standardRatedSales, 100000000);
  assert.equal(records[0].vatBreakdown?.zeroRatedSales, null);
  assert.equal(records[0].vatBreakdown?.exemptSales, null);
});


test('third-party WHT import excludes records belonging to other taxpayers', async () => {
  const csv = [
    'Supplier Identification Number,Supplier Name,Taxpayer Identification Number,Taxpayer Name,Tax Rate,Payment Date,Amount Paid,Tax Deducted,Tax Remitted,Fiscal Year,Return Number',
    '1000358204,BLOCK TECHNICAL SERVICES LTD,1000507394,ISINGIRO DISTRICT LOCAL GOVERNMENT,6,30/06/2025,100,6,6,2024-25,WHT-1',
    '1000111111,OTHER SUPPLIER,1000507394,ISINGIRO DISTRICT LOCAL GOVERNMENT,6,30/06/2025,900,54,54,2024-25,WHT-2',
  ].join('\n');
  const file = new File([csv], 'wht-third-party.csv', { type: 'text/csv' });
  const inspected = await inspectExternalFile(file, []);
  const records = buildExternalRecordsFromSheet({
    fileName: file.name,
    sourceType: 'wht_sales',
    sheet: inspected.sheets[0],
    mapping: inspected.sheets[0].suggestedMapping,
    workspaceReturns: [{ metadata: { financialYear: '2024/25', tin: '1000358204', periodFrom: '', periodTo: '' } }],
  });
  assert.equal(records.length, 1);
  assert.equal(records[0].salesAmount, 100);
  assert.equal(records[0].taxAmount, 6);
  assert.equal(records[0].recordCount, 1);
  assert.equal(records[0].transactionRows?.length, 1);
  assert.equal(records[0].transactionRows?.[0].taxpayerTin, '1000358204');
});

test('Income Tax WHT credit comparison uses taxpayer-matched third-party tax deducted', async () => {
  const { buildExternalVarianceAnalysis } = await import('../src/engine/riskAndValidationEngine.ts');
  const parsedReturn = {
    id: 'return-wht-credit',
    metadata: { financialYear: '2024/25' },
    fields: { schWthdGrossTax: { value: 100000, manualOverride: undefined } },
    sectionAvailability: { profitAndLoss: false },
  };
  const external = {
    id: 'wht-third-party',
    sourceType: 'wht_sales',
    financialYear: '2024/25',
    fileName: 'wht-third-party.csv',
    uploadedAt: '',
    entryMode: 'file_upload',
    salesAmount: 500000,
    purchasesAmount: null,
    taxAmount: 95000,
    recordCount: 3,
    periodCoverage: 'FY 2024/25',
  };
  const result = buildExternalVarianceAnalysis([parsedReturn], [external])[0];
  const check = result.expenseRows.find((row) => row.id === 'ext_wht_credit');
  assert.ok(check);
  assert.equal(check.returnAmount, 100000);
  assert.equal(check.externalAmount, 95000);
  assert.equal(check.varianceAmount, 5000);
  assert.equal(check.status, 'REVIEW');
  assert.match(check.finding, /certificates, missing agents and reporting periods/);
});


test('PAYE payroll import preserves employer and employee identifiers and separate payroll totals', async () => {
  const csv = [
    'Financial Year,Payment Date,Employer TIN,Employer Name,Employee TIN,Employee Name,Employee Number,Gross Emoluments (UGX),Taxable Pay (UGX),PAYE Tax Deducted (UGX),PAYE Tax Remitted (UGX)',
    '2024/25,31/07/2024,1000358204,Example Employer Ltd,CM900000000001,Sample Employee,EMP-001,4500000,4200000,850000,850000',
    '2024/25,31/07/2024,1000358204,Example Employer Ltd,CM900000000002,Sample Employee 2,EMP-002,3200000,3000000,540000,500000',
  ].join('\n');
  const file = new File([csv], 'paye-payroll.csv', { type: 'text/csv' });
  const inspected = await inspectExternalFile(file, []);
  assert.equal(inspected.suggestedSourceType, 'paye');
  const mapping = inspected.sheets[0].suggestedMapping;
  assert.equal(mapping.taxpayerTinCol, 'Employer TIN');
  assert.equal(mapping.counterpartyTinCol, 'Employee TIN');
  assert.equal(mapping.counterpartyCol, 'Employee Name');
  assert.equal(mapping.payeGrossPayCol, 'Gross Emoluments (UGX)');
  assert.equal(mapping.payeTaxablePayCol, 'Taxable Pay (UGX)');
  assert.equal(mapping.taxCol, 'PAYE Tax Deducted (UGX)');
  assert.equal(mapping.taxRemittedCol, 'PAYE Tax Remitted (UGX)');
  assert.equal(mapping.refCol, 'Employee Number');
  const records = buildExternalRecordsFromSheet({
    fileName: file.name,
    sourceType: 'paye',
    sheet: inspected.sheets[0],
    mapping,
    workspaceReturns: [{ metadata: { financialYear: '2024/25', tin: '1000358204', periodFrom: '', periodTo: '' } }],
  });
  assert.equal(records.length, 1);
  const record = records[0];
  assert.equal(record.salesAmount, null);
  assert.equal(record.purchasesAmount, null);
  assert.equal(record.taxAmount, 1390000);
  assert.equal(record.payeSummary?.grossEmoluments, 7700000);
  assert.equal(record.payeSummary?.taxablePay, 7200000);
  assert.equal(record.payeSummary?.taxDeducted, 1390000);
  assert.equal(record.payeSummary?.taxRemitted, 1350000);
  assert.equal(record.payeSummary?.employeeCount, 2);
  assert.equal(record.transactionRows?.length, 2);
  assert.equal(record.transactionRows?.[0].taxpayerTin, '1000358204');
  assert.equal(record.transactionRows?.[0].counterpartyTin, 'CM900000000001');
  assert.equal(record.transactionRows?.[0].grossAmount, 4500000);
});

test('PAYE comparisons flag staff-cost and remittance differences for officer review only', async () => {
  const { buildExternalVarianceAnalysis } = await import('../src/engine/riskAndValidationEngine.ts');
  const parsedReturn = {
    id: 'return-paye',
    metadata: { financialYear: '2024/25' },
    fields: { prftLossTotalCompenstn: { value: 8000000, manualOverride: undefined } },
    sectionAvailability: { profitAndLoss: true },
  };
  const external = {
    id: 'paye-payroll',
    sourceType: 'paye',
    financialYear: '2024/25',
    fileName: 'paye-payroll.csv',
    uploadedAt: '',
    entryMode: 'file_upload',
    salesAmount: null,
    purchasesAmount: null,
    taxAmount: 1390000,
    recordCount: 2,
    periodCoverage: 'FY 2024/25',
    payeSummary: {
      grossEmoluments: 7700000,
      taxablePay: 7200000,
      taxDeducted: 1390000,
      taxRemitted: 1350000,
      employeeCount: 2,
    },
  };
  const result = buildExternalVarianceAnalysis([parsedReturn], [external])[0];
  const staffCheck = result.expenseRows.find((row) => row.id === 'ext_paye');
  const remittanceCheck = result.expenseRows.find((row) => row.id === 'ext_paye_remittance');
  assert.equal(staffCheck?.varianceAmount, 300000);
  assert.equal(staffCheck?.status, 'REVIEW');
  assert.equal(remittanceCheck?.varianceAmount, 40000);
  assert.equal(remittanceCheck?.status, 'REVIEW');
  assert.match(staffCheck?.finding || '', /benefits, non-payroll costs/);
  assert.match(remittanceCheck?.finding || '', /payment references, periods and receipts/);
});

test('EFRIS sales import selects Net Amount plus LED Payable and filters strictly by the active taxpayer TIN', async () => {
  const csv = [
    'Financial Year,Date,Seller TIN,Legal Name,Taxpayer Buyer TIN,Tax Payer Buyer Name,Fisical Document Number,Net Amount Ugx,LED Payable,Net Amount Ugx + LED Payable,Tax Amount Ugx,VAT Amount,Vat Charged',
    '2024-25,05/11/2024,1000358204,BLOCK TECHNICAL SERVICES LTD,1000211109,UNHCR,FDN-001,982854540,0,982854540,176913817.20,176913817.20,176913817.20',
    '2024-25,22/12/2024,1000999999,OTHER SUPPLIER,1000028732,MINISTRY OF WORKS,FDN-002,1158443693,0,1158443693,208519864.80,208519864.80,208519864.80',
    '2024-25,28/12/2024,,UNKNOWN SELLER,1000028732,MINISTRY OF WORKS,FDN-003,5000000,0,5000000,900000,900000,900000',
  ].join('\n');
  const file = new File([csv], 'efris-sales-extract.csv', { type: 'text/csv' });
  const inspected = await inspectExternalFile(file, []);
  assert.equal(inspected.suggestedSourceType, 'efris_sales');
  const mapping = inspected.sheets[0].suggestedMapping;
  assert.equal(mapping.taxpayerTinCol, 'Seller TIN');
  assert.equal(mapping.taxpayerNameCol, 'Legal Name');
  assert.equal(mapping.salesCol, 'Net Amount Ugx + LED Payable');

  const records = buildExternalRecordsFromSheet({
    fileName: file.name,
    sourceType: 'efris_sales',
    sheet: inspected.sheets[0],
    mapping,
    workspaceReturns: [{ metadata: { tin: '1000999999', financialYear: '2024/25', periodFrom: '', periodTo: '' } }],
    activeTaxpayerTin: '1000358204',
  });
  assert.equal(records.length, 1);
  assert.equal(records[0].financialYear, '2024/25');
  assert.equal(records[0].salesAmount, 982854540);
  assert.equal(records[0].recordCount, 1);
  assert.equal(records[0].transactionRows?.[0].taxpayerTin, '1000358204');
});

test('IT vs EFRIS sales compares only matching financial years and calculates IT less EFRIS', async () => {
  const { buildExternalVarianceAnalysis } = await import('../src/engine/riskAndValidationEngine.ts');
  const returns = [
    {
      id: 'return-2024', metadata: { financialYear: '2024/25' },
      fields: { prftLossCrdtTotSales: { value: 900000000, manualOverride: undefined } },
      sectionAvailability: { profitAndLoss: true },
    },
    {
      id: 'return-2025', metadata: { financialYear: '2025/26' },
      fields: { prftLossCrdtTotSales: { value: 1200000000, manualOverride: undefined } },
      sectionAvailability: { profitAndLoss: true },
    },
  ];
  const records = [
    { id: 'efris-2024', sourceType: 'efris_sales', financialYear: '2024/25', salesAmount: 982854540, purchasesAmount: null, taxAmount: null },
    { id: 'efris-2025', sourceType: 'efris_sales', financialYear: '2025/26', salesAmount: 1150000000, purchasesAmount: null, taxAmount: null },
  ];
  const result = buildExternalVarianceAnalysis(returns, records);
  const fy2024 = result[0].salesRows.find((row) => row.id === 'ext_efris');
  const fy2025 = result[1].salesRows.find((row) => row.id === 'ext_efris');
  assert.equal(fy2024?.returnAmount, 900000000);
  assert.equal(fy2024?.externalAmount, 982854540);
  assert.equal(fy2024?.varianceAmount, -82854540);
  assert.equal(fy2025?.varianceAmount, 50000000);
  assert.equal(fy2025?.status, 'REVIEW');
});

test('EFRIS sales rows with missing or non-matching Seller TIN are not imported', async () => {
  const csv = [
    'Financial Year,Seller TIN,Legal Name,Date,FDN / Invoice No,Net Amount Ugx',
    '2024/25,1000999999,OTHER LTD,05/11/2024,FDN-1,1000000',
    '2024/25,,UNKNOWN,06/11/2024,FDN-2,2000000',
  ].join('\n');
  const file = new File([csv], 'efris-sales.csv', { type: 'text/csv' });
  const inspected = await inspectExternalFile(file, []);
  const records = buildExternalRecordsFromSheet({
    fileName: file.name,
    sourceType: 'efris_sales',
    sheet: inspected.sheets[0],
    mapping: inspected.sheets[0].suggestedMapping,
    workspaceReturns: [],
    activeTaxpayerTin: '1000358204',
  });
  assert.equal(records.length, 0);
});


test('URA VAT periodwise workbook aggregates VAT sales by financial year and validates report TIN', async () => {
  const workbook = XLSX.utils.book_new();
  const grid = [
    ['Periodwise Summary of Sales and Purchase declared in VAT'],
    ['', 'Details: Sales TIN of Taxpayer: 1000358204 Return Period From Month: July Return Period From Year: 2024 Return Period To Month: June Return Period To Year: 2025'],
    [],
    [],
    ['Sr. No.', 'Month-Year', 'NIN/BRN Number', 'Zero Rated Sales', '', 'Exempt Local Sales', 'Standard Rated Sales', '', '', '', 'Capital Goods Sold (Business Assets)', '', '', '', 'Imported Services'],
    ['', '', '', 'Local', 'Exports', '', 'VAT Charged', '', 'VAT Deemed', '', 'VAT Charged', '', 'VAT Deemed', '', 'Amount'],
    ['', '', '', '', '', '', 'Amount', 'Tax', 'Amount', 'Tax', 'Amount', 'Tax', 'Amount', 'Tax', ''],
    [1, 'June 2025', '80010000463452', 0, 0, 0, 3823059955, 688150791, 0, 0, 1000000, 180000, 0, 0, 2000000],
    [2, 'March 2025', '80010000463452', 0, 0, 0, 93257927, 16786426, 0, 0, 0, 0, 0, 0, 0],
    [3, 'May 2025', '80010000463452', 0, 0, 0, 274844286, 49471971, 0, 0, 0, 0, 0, 0, 0],
  ];
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(grid), 'Sheet1');
  const buffer = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' });
  const file = new File([buffer], 'vat-periodwise-summary.xlsx');
  const inspected = await inspectExternalFile(file, [], 'vat_return');
  assert.equal(inspected.sheets.length, 1);
  const sheet = inspected.sheets[0];
  assert.equal(sheet.reportTaxpayerTin, '1000358204');
  assert.equal(sheet.suggestedMapping.vatZeroRatedLocalSalesCol, 'Zero Rated Sales Local');
  assert.equal(sheet.suggestedMapping.vatZeroRatedExportSalesCol, 'Zero Rated Sales Exports');
  assert.equal(sheet.suggestedMapping.vatStandardRatedChargedSalesCol, 'Standard Rated Sales VAT Charged Amount');
  assert.equal(sheet.suggestedMapping.vatStandardRatedDeemedSalesCol, 'Standard Rated Sales VAT Deemed Amount');
  const records = buildExternalRecordsFromSheet({
    fileName: file.name,
    sourceType: 'vat_return',
    sheet,
    mapping: sheet.suggestedMapping,
    workspaceReturns: [],
    activeTaxpayerTin: '1000358204',
  });
  assert.equal(records.length, 1);
  assert.equal(records[0].financialYear, '2024/25');
  assert.equal(records[0].salesAmount, 4191162168);
  assert.equal(records[0].vatBreakdown?.standardRatedSales, 4191162168);
  assert.equal(records[0].vatBreakdown?.outputVat, 754409188);
  assert.equal(records[0].vatBreakdown?.capitalGoodsSales, 1000000);
  assert.equal(records[0].vatBreakdown?.importedServices, 2000000);

  const mismatch = buildExternalRecordsFromSheet({
    fileName: file.name,
    sourceType: 'vat_return',
    sheet,
    mapping: sheet.suggestedMapping,
    workspaceReturns: [],
    activeTaxpayerTin: '1000000000',
  });
  assert.equal(mismatch.length, 0);
});

test('VAT sales are incomplete when a required monthly sales category is blank', async () => {
  const workbook = XLSX.utils.book_new();
  const grid = [
    ['Periodwise Summary of Sales and Purchase declared in VAT'],
    ['', 'Details: Sales TIN of Taxpayer: 1000358204'],
    [],
    [],
    ['Sr. No.', 'Month-Year', 'NIN/BRN Number', 'Zero Rated Sales', '', 'Exempt Local Sales', 'Standard Rated Sales', '', '', '', 'Capital Goods Sold (Business Assets)', '', '', '', 'Imported Services'],
    ['', '', '', 'Local', 'Exports', '', 'VAT Charged', '', 'VAT Deemed', '', 'VAT Charged', '', 'VAT Deemed', '', 'Amount'],
    ['', '', '', '', '', '', 'Amount', 'Tax', 'Amount', 'Tax', 'Amount', 'Tax', 'Amount', 'Tax', ''],
    [1, 'June 2025', '80010000463452', 0, '', 0, 3823059955, 688150791, 0, 0, 0, 0, 0, 0, 0],
  ];
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(grid), 'Sheet1');
  const file = new File([XLSX.write(workbook, { type: 'array', bookType: 'xlsx' })], 'vat-incomplete.xlsx');
  const inspected = await inspectExternalFile(file, [], 'vat_return');
  const sheet = inspected.sheets[0];
  const records = buildExternalRecordsFromSheet({
    fileName: file.name,
    sourceType: 'vat_return',
    sheet,
    mapping: sheet.suggestedMapping,
    workspaceReturns: [],
    activeTaxpayerTin: '1000358204',
  });
  assert.equal(records.length, 1);
  assert.equal(records[0].salesAmount, null);
});

test('IFMIS supplier payment report preserves FDN and paid-amount evidence without double counting EFT', async () => {
  const csv = [
    'IFMS SUPPLIER TIN,IFMS SUPPLIER NAME,IFMS INVOICE NUMBER,IFMS INVOICE DATE,FDN,FDN AMOUNT,FDN DATE,SUPPLIER NAME ON FDN,SUPPLIER TIN ON FDN,STATION NAME,BUYER / VOTE NAME,BUYER / VOTE TIN,BUYER NAME ON FDN,BUYER TIN ON FDN,STATION NAME.1,INVOICE DESCRIPTION,EFT NUMBER,EFT AMOUNT,INVOICE AMOUNT PAID,PAYMENT DATE,INVOICE CURRENCY',
    '1000358204,Example Supplier Ltd,INV-001,2026-10-01,FDN-001,6000000,2026-10-01,Example Supplier Ltd,1000358204,MBARARA,Ministry Example,1000000001,Ministry Example,1000000001,PSO CENTRAL GOVT,Works payment,EFT-001,5694915,5694915,2026-10-02,UGX',
    '1000358204,Example Supplier Ltd,INV-002,2026-06-01,,,,,,,,,,,PSO LOCAL GOVT,Works payment,EFT-002,1000000,1000000,2026-06-25,UGX',
  ].join('\n');
  const file = new File([csv], 'ifmis-supplier-payments.csv', { type: 'text/csv' });
  const inspected = await inspectExternalFile(file, [], 'ifmis');
  const mapping = inspected.sheets[0].suggestedMapping;
  assert.equal(mapping.taxpayerTinCol, 'IFMS SUPPLIER TIN');
  assert.equal(mapping.dateCol, 'PAYMENT DATE');
  assert.equal(mapping.salesCol, 'INVOICE AMOUNT PAID');
  assert.equal(mapping.ifmisFdnCol, 'FDN');
  assert.equal(mapping.ifmisEftAmountCol, 'EFT AMOUNT');
  assert.equal(mapping.ifmisPaidAmountCol, 'INVOICE AMOUNT PAID');
  const records = buildExternalRecordsFromSheet({
    fileName: file.name,
    sourceType: 'ifmis',
    sheet: inspected.sheets[0],
    mapping,
    workspaceReturns: [],
    activeTaxpayerTin: '1000358204',
  });
  assert.equal(records.length, 2);
  const allTransactions = records.flatMap((record) => record.transactionRows ?? []);
  assert.equal(allTransactions.length, 2);
  assert.equal(allTransactions[0].amount, 5694915);
  assert.equal(allTransactions[0].ifmisFdn, 'FDN-001');
  assert.equal(allTransactions[0].ifmisFdnAmount, 6000000);
  assert.equal(allTransactions[0].ifmisEftAmount, 5694915);
  assert.equal(allTransactions[0].ifmisInvoiceAmountPaid, 5694915);
  assert.equal(allTransactions[1].ifmisFdn, '');
  assert.equal(allTransactions[1].amount, 1000000);
});


test('EFRIS purchases import is restricted to the active taxpayer as buyer and retains supplier evidence', async () => {
  const csv = [
    'Financial Year,Invoice Date,Buyer TIN,Buyer Name,FDN / Invoice No,Supplier TIN,Supplier Name,EFRIS Purchases Amount (UGX),Input VAT (UGX)',
    '2024/25,10/08/2024,1000358204,Example Taxpayer Ltd,FDN-1,1000000001,Supplier One,1000000,180000',
    '2024/25,11/08/2024,1000999999,Other Buyer Ltd,FDN-2,1000000002,Supplier Two,2000000,360000',
    '2024/25,12/08/2024,,Unknown Buyer,FDN-3,1000000003,Supplier Three,3000000,540000',
  ].join('\\n');
  const file = new File([csv], 'efris-purchases.csv', { type: 'text/csv' });
  const inspected = await inspectExternalFile(file, [], 'efris_purchases');
  const sheet = inspected.sheets[0];
  const records = buildExternalRecordsFromSheet({
    fileName: file.name,
    sourceType: 'efris_purchases',
    sheet,
    mapping: sheet.suggestedMapping,
    workspaceReturns: [],
    activeTaxpayerTin: '1000358204',
  });
  assert.equal(records.length, 1);
  assert.equal(records[0].purchasesAmount, 1000000);
  assert.equal(records[0].transactionRows?.length, 1);
  assert.equal(records[0].transactionRows?.[0].counterpartyTin, '1000000001');
  assert.equal(records[0].transactionRows?.[0].counterpartyName, 'Supplier One');
});

test('VAT purchase comparison basis is local plus import purchases and excludes input VAT', async () => {
  const csv = [
    'Financial Year,Local Purchases,Import Purchases,Input VAT',
    '2024/25,120000000,30000000,27000000',
  ].join('\\n');
  const file = new File([csv], 'vat-purchases.csv', { type: 'text/csv' });
  const inspected = await inspectExternalFile(file, [], 'vat_return');
  const sheet = inspected.sheets[0];
  const records = buildExternalRecordsFromSheet({
    fileName: file.name,
    sourceType: 'vat_return',
    sheet,
    mapping: sheet.suggestedMapping,
    workspaceReturns: [],
    activeTaxpayerTin: '1000358204',
  });
  assert.equal(records.length, 1);
  assert.equal(records[0].purchasesAmount, 150000000);
  assert.equal(records[0].vatBreakdown?.inputVat, 27000000);
});
