import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIfmisEfrisReconciliation } from '../src/engine/ifmisEfrisReconciliation.ts';

const txn = (overrides = {}) => ({
  id: 'txn-1', sourceType: 'ifmis', financialYear: '2025/26',
  transactionDate: '15/08/2025', taxpayerTin: '1000000001', taxpayerName: 'Supplier Ltd',
  counterpartyTin: '1000000002', counterpartyName: 'Government Entity',
  reference: 'INV-1', amount: 1000000, netAmount: null, grossAmount: 1000000,
  taxAmount: null, taxRate: null, taxDeducted: null, taxRemitted: null,
  description: 'Works payment', sourceFile: 'ifmis.csv', sourceRow: 2,
  ifmisInvoiceNumber: 'INV-1', ifmisFdn: '', ifmisFdnAmount: null,
  ifmisEftAmount: 1000000, ifmisInvoiceAmountPaid: 1000000,
  ifmisBuyerTin: '1000000002', ifmisBuyerName: 'Government Entity',
  ifmisStation: 'Mbarara', ifmisCurrency: 'UGX', ...overrides,
});

const invoice = (overrides = {}) => ({
  id: 'efris-1', sourceType: 'efris_sales', financialYear: '2025/26',
  transactionDate: '10/08/2025', taxpayerTin: '1000000001', taxpayerName: 'Supplier Ltd',
  counterpartyTin: '1000000002', counterpartyName: 'Government Entity',
  reference: 'FDN-001', amount: 1000000, netAmount: 1000000, grossAmount: 1000000,
  taxAmount: 180000, taxRate: null, taxDeducted: null, taxRemitted: null,
  description: 'Works payment', sourceFile: 'efris.csv', sourceRow: 2,
  ...overrides,
});

const records = (...items) => items.map((item, index) => ({
  id: 'source-' + index, sourceType: item.sourceType, financialYear: '2025/26',
  fileName: item.sourceType + '.csv', uploadedAt: '', entryMode: 'file_upload',
  salesAmount: null, purchasesAmount: null, taxAmount: null, recordCount: 1,
  periodCoverage: 'FY 2025/26', transactionRows: [item],
}));

test('matches an IFMIS payment directly to EFRIS using the FDN', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ ifmisFdn: ' FDN-001 ' }), invoice()
  ));
  assert.equal(result.matched, 1);
  assert.equal(result.rows[0].status, 'Matched by FDN');
  assert.equal(result.rows[0].matchBasis, 'Exact FDN reference');
});

test('retains direct FDN match when amount differs and flags the difference', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ ifmisFdn: 'FDN-001', ifmisInvoiceAmountPaid: 850000, amount: 850000 }), invoice()
  ));
  assert.equal(result.matched, 1);
  assert.equal(result.amountDifferences, 1);
  assert.equal(result.rows[0].status, 'FDN matched – amount differs');
  assert.equal(result.rows[0].amountDifference, 150000);
});

test('matches a payment without FDN using buyer TIN, amount and date', () => {
  const result = buildIfmisEfrisReconciliation(records(txn(), invoice()));
  assert.equal(result.withoutFdn, 1);
  assert.equal(result.matched, 1);
  assert.equal(result.rows[0].status, 'Matched by supplier, buyer, amount and date');
});

test('does not force a match when multiple EFRIS invoices are plausible', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn(), invoice(), invoice({ id: 'efris-2', reference: 'FDN-002' })
  ));
  assert.equal(result.matched, 0);
  assert.equal(result.ambiguous, 1);
  assert.equal(result.rows[0].status, 'Multiple possible EFRIS invoices');
});

test('unmatched FDN and buyer transactions remain review leads, not conclusions', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ ifmisFdn: 'FDN-MISSING' }), invoice({ counterpartyTin: '1000000999' })
  ));
  assert.equal(result.unmatched, 1);
  assert.equal(result.rows[0].status, 'FDN not found in EFRIS – review');
});
