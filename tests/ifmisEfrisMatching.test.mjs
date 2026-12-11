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

test('checks VAT-inclusive IFMIS FDN amount against EFRIS exclusive amount and confirms same payer', () => {
  const result = buildIfmisEfrisReconciliation(records(txn(), invoice()));
  assert.equal(result.amountsAgree, 1);
  assert.equal(result.rows[0].fdnAmountInclusive, 1180000);
  assert.equal(result.rows[0].efrisAmountExclusive, 1000000);
  assert.equal(result.rows[0].exclusiveDifference, 0);
  assert.equal(result.rows[0].status, 'Invoice issued – exclusive amounts agree');
});

test('flags a different exclusive amount while retaining the VAT-inclusive IFMIS amount', () => {
  const result = buildIfmisEfrisReconciliation(records(txn({ ifmisFdnAmount: 1298000 }), invoice()));
  assert.equal(result.amountDifferences, 1);
  assert.equal(result.rows[0].fdnAmountInclusive, 1298000);
  assert.equal(result.rows[0].exclusiveDifference, 118000);
  assert.equal(result.rows[0].status, 'Possible different / omitted transaction – amounts differ');
});

test('requires the IFMIS payer to appear as the EFRIS buyer', () => {
  const result = buildIfmisEfrisReconciliation(records(txn({ ifmisBuyerTin: '1000000999' }), invoice()));
  assert.equal(result.rows[0].payerAppears, false);
  assert.equal(result.rows[0].status, 'Payer not shown on the FDN invoice');
});

test('does not infer a VAT rate when the EFRIS VAT amount is unavailable', () => {
  const result = buildIfmisEfrisReconciliation(records(txn(), invoice({ taxAmount: null })));
  assert.equal(result.rows[0].status, 'EFRIS VAT amount or net amount unavailable');
  assert.equal(result.rows[0].exclusiveDifference, null);
});

test('does not fallback-match IFMIS payments without an FDN', () => {
  const result = buildIfmisEfrisReconciliation(records(txn({ ifmisFdn: '' }), invoice()));
  assert.equal(result.rows[0].status, 'No FDN – potential un-fiscalised payment');
  assert.equal(result.rows[0].invoice, null);
  assert.equal(result.rows[0].potentialUndeclaredSales, true);
  assert.equal(result.rows[0].potentialSalesAmountInclusive, 1180000);
  assert.equal(result.potentialUndeclaredCount, 1);
});

test('flags an FDN that cannot be found in the uploaded EFRIS extract', () => {
  const result = buildIfmisEfrisReconciliation(records(txn({ ifmisFdn: 'FDN-MISSING' }), invoice()));
  assert.equal(result.rows[0].potentialUndeclaredSales, true);
  assert.equal(result.rows[0].potentialSalesAmountInclusive, 1180000);
  assert.equal(result.potentialUndeclaredAmountInclusive, 1180000);
});

test('flags a linked FDN where the IFMIS paying entity is not shown as EFRIS buyer', () => {
  const result = buildIfmisEfrisReconciliation(records(txn({ ifmisBuyerTin: '1000000999' }), invoice()));
  assert.equal(result.rows[0].potentialUndeclaredSales, true);
  assert.equal(result.rows[0].potentialSalesAmountInclusive, 1180000);
});

test('does not flag a verified FDN and payer match as potentially undeclared', () => {
  const result = buildIfmisEfrisReconciliation(records(txn(), invoice()));
  assert.equal(result.rows[0].potentialUndeclaredSales, false);
  assert.equal(result.potentialUndeclaredCount, 0);
});
