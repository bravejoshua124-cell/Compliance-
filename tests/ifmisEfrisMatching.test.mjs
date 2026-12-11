import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIfmisEfrisReconciliation } from '../src/engine/ifmisEfrisReconciliation.ts';

const txn = (overrides = {}) => ({
  id: 'txn-1', sourceType: 'ifmis', financialYear: '2025/26',
  transactionDate: '15/08/2025', taxpayerTin: '1000000001', taxpayerName: 'Supplier Ltd',
  counterpartyTin: '1000000002', counterpartyName: 'Government Entity',
  reference: 'INV-1', amount: 1180000, netAmount: null, grossAmount: 1180000,
  taxAmount: null, taxRate: null, taxDeducted: null, taxRemitted: null,
  description: 'Works payment', sourceFile: 'ifmis.csv', sourceRow: 2,
  ifmisInvoiceNumber: 'INV-1', ifmisFdn: 'FDN-001', ifmisFdnAmount: 1180000,
  ifmisEftAmount: 1180000, ifmisInvoiceAmountPaid: 1180000,
  ifmisBuyerTin: '1000000002', ifmisBuyerName: 'Government Entity', ...overrides,
});
const invoice = (overrides = {}) => ({
  id: 'efris-1', sourceType: 'efris_sales', financialYear: '2025/26',
  transactionDate: '10/08/2025', taxpayerTin: '1000000001', taxpayerName: 'Supplier Ltd',
  counterpartyTin: '1000000002', counterpartyName: 'Government Entity',
  reference: 'FDN-001', amount: 1000000, netAmount: 1000000, grossAmount: 1180000,
  taxAmount: 180000, taxRate: 18, taxDeducted: null, taxRemitted: null,
  description: 'Works payment', sourceFile: 'efris.csv', sourceRow: 2, ...overrides,
});
const records = (...items) => items.map((item, index) => ({
  id: 'source-' + index, sourceType: item.sourceType, financialYear: '2025/26',
  fileName: item.sourceType + '.csv', uploadedAt: '', entryMode: 'file_upload',
  salesAmount: null, purchasesAmount: null, taxAmount: null, recordCount: 1,
  periodCoverage: 'FY 2025/26', transactionRows: [item],
}));

test('compares VAT-exclusive IFMIS FDN value with issued EFRIS invoices by supplier TIN', () => {
  const result = buildIfmisEfrisReconciliation(records(txn(), invoice()));
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].taxpayerTin, '1000000001');
  assert.equal(result.rows[0].ifmisFdnAmountInclusive, 1180000);
  assert.equal(result.rows[0].ifmisVatAmount, 180000);
  assert.equal(result.rows[0].ifmisAmountExclusive, 1000000);
  assert.equal(result.rows[0].efrisAmountExclusive, 1000000);
  assert.equal(result.rows[0].varianceExclusive, 0);
  assert.equal(result.potentialUndeclaredAmountExclusive, 0);
  assert.equal(result.rows[0].complete, true);
});

test('reports only the positive VAT-exclusive variance when IFMIS FDN base exceeds EFRIS invoices', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ ifmisFdnAmount: 1298000 }),
    invoice(),
  ));
  assert.equal(result.rows[0].ifmisAmountExclusive, 1118000);
  assert.equal(result.rows[0].efrisAmountExclusive, 1000000);
  assert.equal(result.rows[0].varianceExclusive, 118000);
  assert.equal(result.rows[0].positiveVarianceExclusive, 118000);
  assert.equal(result.potentialUndeclaredAmountExclusive, 118000);
});

test('uses supplier TIN rather than buyer TIN as the unique reconciliation key', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ ifmisBuyerTin: '9999999999' }),
    invoice(),
  ));
  assert.equal(result.rows[0].complete, true);
  assert.equal(result.rows[0].varianceExclusive, 0);
});

test('aggregates IFMIS FDN values and EFRIS invoices by TIN and financial year', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ id: 'ifmis-1', ifmisFdn: 'FDN-001', ifmisFdnAmount: 1180000 }),
    txn({ id: 'ifmis-2', ifmisFdn: 'FDN-002', ifmisFdnAmount: 2360000 }),
    invoice({ id: 'efris-1', reference: 'FDN-001', netAmount: 1000000, taxAmount: 180000 }),
    invoice({ id: 'efris-2', reference: 'FDN-002', netAmount: 2000000, taxAmount: 360000 }),
  ));
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].ifmisFdnCount, 2);
  assert.equal(result.rows[0].ifmisAmountExclusive, 3000000);
  assert.equal(result.rows[0].efrisAmountExclusive, 3000000);
  assert.equal(result.rows[0].varianceExclusive, 0);
});

test('counts a repeated IFMIS TIN and FDN only once', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ id: 'ifmis-1' }),
    txn({ id: 'ifmis-duplicate' }),
    invoice(),
  ));
  assert.equal(result.rows[0].ifmisFdnCount, 1);
  assert.equal(result.rows[0].duplicateFdnRows, 1);
  assert.equal(result.rows[0].ifmisAmountExclusive, 1000000);
  assert.equal(result.rows[0].complete, true);
});

test('does not assume a VAT rate when the matching EFRIS VAT amount is unavailable', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn(),
    invoice({ taxAmount: null }),
  ));
  assert.equal(result.rows[0].complete, false);
  assert.equal(result.rows[0].positiveVarianceExclusive, 0);
  assert.match(result.rows[0].reviewReasons.join(' '), /VAT-exclusive amount and VAT amount/);
});

test('marks an FDN not found in EFRIS as incomplete rather than treating its gross amount as net sales', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ ifmisFdn: 'FDN-MISSING' }),
    invoice(),
  ));
  assert.equal(result.rows[0].complete, false);
  assert.equal(result.rows[0].positiveVarianceExclusive, 0);
  assert.match(result.rows[0].reviewReasons.join(' '), /could not be matched/);
});

test('does not reconcile IFMIS rows without a supplier TIN into another taxpayer group', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ taxpayerTin: '' }),
    invoice(),
  ));
  assert.equal(result.rows.length, 0);
  assert.equal(result.potentialUndeclaredAmountExclusive, 0);
});

test('does not net a negative variance into a positive variance for another TIN', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ taxpayerTin: '1000000001', ifmisFdnAmount: 1298000 }),
    invoice({ taxpayerTin: '1000000001', netAmount: 1000000, taxAmount: 180000 }),
    txn({ id: 'txn-2', taxpayerTin: '1000000003', ifmisFdn: 'FDN-002', ifmisFdnAmount: 1180000 }),
    invoice({ id: 'efris-2', taxpayerTin: '1000000003', reference: 'FDN-002', netAmount: 2000000, taxAmount: 360000 }),
  ));
  assert.equal(result.rows.length, 2);
  assert.equal(result.rows[0].positiveVarianceExclusive, 118000);
  assert.equal(result.rows[1].positiveVarianceExclusive, 0);
  assert.equal(result.potentialUndeclaredAmountExclusive, 118000);
});
