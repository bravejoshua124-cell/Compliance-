import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExternalRecordsFromSheet } from '../src/engine/externalDataParser.ts';

const mapping = {
  fyCol: 'Financial Year',
  dateCol: 'Month-Year',
  salesCol: '',
  purchasesCol: '',
  taxCol: '',
  counterpartyCol: '',
  refCol: '',
  taxpayerTinCol: '',
  taxpayerNameCol: '',
  counterpartyTinCol: '',
  taxRateCol: '',
  taxRemittedCol: '',
  descriptionCol: '',
  returnNumberCol: '',
  grossUpWhtSalesAt6Pct: false,
  vatStandardRatedChargedSalesCol: 'Standard Rated VAT Charged Amount',
  vatStandardRatedDeemedSalesCol: 'Standard Rated VAT Deemed Amount',
  vatZeroRatedLocalSalesCol: 'Zero Rated Sales Local',
  vatZeroRatedExportSalesCol: 'Zero Rated Sales Exports',
  vatExemptSalesCol: 'Exempt Sales',
  vatStandardRatedChargedTaxCol: 'Standard Rated VAT Charged Tax',
  vatStandardRatedDeemedTaxCol: 'Standard Rated VAT Deemed Tax',
};

const headers = Object.values(mapping).filter((value) => typeof value === 'string' && value).concat([
  'Financial Year', 'Month-Year', 'Standard Rated VAT Charged Amount',
  'Standard Rated VAT Deemed Amount', 'Zero Rated Sales Local',
  'Zero Rated Sales Exports', 'Exempt Sales', 'Standard Rated VAT Charged Tax',
  'Standard Rated VAT Deemed Tax',
]);
const base = {
  'Financial Year': '2024/25',
  'Standard Rated VAT Charged Amount': 100000,
  'Standard Rated VAT Deemed Amount': 0,
  'Zero Rated Sales Local': 20000,
  'Zero Rated Sales Exports': 30000,
  'Exempt Sales': 5000,
  'Standard Rated VAT Charged Tax': 18000,
  'Standard Rated VAT Deemed Tax': 0,
};

function build(rows) {
  return buildExternalRecordsFromSheet({
    fileName: 'vat-periodwise-summary.xlsx',
    sourceType: 'vat_return',
    sheet: { sheetName: 'VAT Summary', headers, rows, suggestedMapping: mapping, detectedFys: ['2024/25'], reportTaxpayerTin: '1000358204' },
    mapping,
    workspaceReturns: [],
    activeTaxpayerTin: '1000358204',
  })[0];
}

test('VAT importer retains distinct monthly periods, category bases and source row traceability', () => {
  const record = build([
    { ...base, 'Month-Year': 'Jul-2024' },
    { ...base, 'Month-Year': 'Aug-2024', 'Standard Rated VAT Charged Amount': 150000 },
  ]);
  assert.equal(record.salesAmount, 310000);
  assert.equal(record.vatPeriods.length, 2);
  assert.deepEqual(record.vatPeriods.map((period) => period.periodKey), ['2024-07', '2024-08']);
  assert.deepEqual(record.vatPeriods.map((period) => period.salesAmount), [155000, 205000]);
  assert.equal(record.vatPeriods[0].standardRatedSales, 100000);
  assert.equal(record.vatPeriods[0].zeroRatedSales, 50000);
  assert.equal(record.vatPeriods[0].exemptSales, 5000);
  assert.deepEqual(record.vatPeriods.map((period) => period.sourceRows), [[2], [3]]);
  assert.ok(record.vatPeriods.every((period) => period.salesComplete));
});

test('a VAT month with a missing required sales category remains incomplete, not zero', () => {
  const record = build([
    { ...base, 'Month-Year': 'Jul-2024', 'Exempt Sales': '' },
    { ...base, 'Month-Year': 'Aug-2024' },
  ]);
  const july = record.vatPeriods.find((period) => period.periodKey === '2024-07');
  const august = record.vatPeriods.find((period) => period.periodKey === '2024-08');
  assert.equal(july.salesComplete, false);
  assert.equal(july.salesAmount, null);
  assert.equal(august.salesComplete, true);
  assert.equal(record.salesAmount, null);
});
