import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIfmisEfrisReconciliation } from '../src/engine/ifmisEfrisReconciliation.ts';

const txn = (overrides = {}) => ({
  id: 'txn-1', sourceType: 'ifmis', financialYear: '2025/26',
  transactionDate: '15/08/2025', taxpayerTin: '1000000001', taxpayerName: 'Supplier Ltd',
  counterpartyTin: '1000000002', counterpartyName: 'Ibanda District',
  reference: 'INV-1', amount: 1180000, netAmount: null, grossAmount: 1180000,
  taxAmount: null, taxRate: null, taxDeducted: null, taxRemitted: null,
  description: 'Works payment', sourceFile: 'ifmis.csv', sourceRow: 2,
  ifmisInvoiceNumber: 'INV-1', ifmisFdn: 'FDN-001', ifmisFdnAmount: 1180000,
  ifmisEftAmount: 1180000, ifmisInvoiceAmountPaid: 1180000,
  ifmisBuyerTin: '1000000002', ifmisBuyerName: 'Ibanda District', ...overrides,
});
const invoice = (overrides = {}) => ({
  id: 'efris-1', sourceType: 'efris_sales', financialYear: '2025/26',
  transactionDate: '10/08/2025', taxpayerTin: '1000000001', taxpayerName: 'Supplier Ltd',
  counterpartyTin: '1000000002', counterpartyName: 'Ibanda District',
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

test('compares IFMIS payer TIN with EFRIS buyer TIN and deducts actual matched VAT', () => {
  const result = buildIfmisEfrisReconciliation(records(txn(), invoice()));
  assert.equal(result.rows[0].ifmisPaymentTotalExclusive, 1000000);
  assert.equal(result.rows[0].efrisInvoiceTotalExclusive, 1000000);
  assert.equal(result.rows[0].varianceExclusive, 0);
  assert.equal(result.rows[0].vatBasisMethod, 'Matched EFRIS VAT');
});

test('groups FDN payments by buyer TIN and financial year', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ id: 'ifmis-1', ifmisFdn: 'FDN-001', ifmisFdnAmount: 1180000 }),
    txn({ id: 'ifmis-2', ifmisFdn: 'FDN-002', ifmisFdnAmount: 2360000 }),
    invoice({ id: 'efris-1', reference: 'FDN-001', netAmount: 1000000, taxAmount: 180000 }),
    invoice({ id: 'efris-2', reference: 'FDN-002', netAmount: 2000000, taxAmount: 360000 }),
  ));
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].ifmisFdnCount, 2);
  assert.equal(result.rows[0].ifmisPaymentTotalExclusive, 3000000);
});

test('calculates positive VAT-exclusive variance and flags debtor/timing verification', () => {
  const result = buildIfmisEfrisReconciliation(records(txn({ ifmisFdnAmount: 1298000 }), invoice()));
  assert.equal(result.rows[0].varianceExclusive, 118000);
  assert.equal(result.potentialUndeclaredAmountExclusive, 118000);
  assert.equal(result.rows[0].verificationStatus, 'Requires debtor/timing verification');
});

test('uses 18% VAT-inclusive fallback when a buyer has no EFRIS invoice', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ ifmisBuyerTin: '1000000003', ifmisBuyerName: 'Ibanda District', ifmisFdn: 'FDN-NO-INVOICE' }),
  ));
  const buyer = result.rows[0];
  assert.equal(buyer.efrisInvoiceCount, 0);
  assert.equal(buyer.ifmisPaymentTotalExclusive, 1000000);
  assert.equal(buyer.ifmisVatAmount, 180000);
  assert.equal(buyer.varianceExclusive, 1000000);
  assert.equal(buyer.vatBasisMethod, 'Standard VAT-inclusive fallback (18%)');
  assert.equal(buyer.verificationStatus, 'Requires debtor/timing verification');
});

test('uses 18% VAT-inclusive fallback when the IFMIS payment has no FDN', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ ifmisFdn: '', ifmisFdnAmount: null, ifmisInvoiceAmountPaid: 2360000 }),
  ));
  assert.equal(result.rows[0].ifmisFdnCount, 0);
  assert.equal(result.rows[0].unmatchedFdnCount, 1);
  assert.equal(result.rows[0].ifmisPaymentTotalExclusive, 2000000);
  assert.equal(result.rows[0].ifmisVatAmount, 360000);
  assert.equal(result.rows[0].vatBasisMethod, 'Standard VAT-inclusive fallback (18%)');
});

test('falls back to EFT amount when no FDN amount or invoice amount paid exists', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ ifmisFdn: '', ifmisFdnAmount: null, ifmisInvoiceAmountPaid: null, ifmisEftAmount: 1180000, amount: null }),
  ));
  assert.equal(result.rows[0].ifmisPaymentTotalExclusive, 1000000);
});

test('deduplicates repeated FDNs but counts separate no-FDN payment rows', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ id: 'ifmis-1' }),
    txn({ id: 'ifmis-duplicate' }),
    txn({ id: 'ifmis-no-fdn', ifmisFdn: '', ifmisFdnAmount: null, ifmisInvoiceAmountPaid: 590000 }),
    invoice(),
  ));
  assert.equal(result.rows[0].ifmisFdnCount, 1);
  assert.equal(result.rows[0].duplicateFdnRows, 1);
  assert.equal(result.rows[0].ifmisPaymentTotalExclusive, 1500000);
});

test('uses the IFMIS buyer TIN, not the supplier TIN, to find the EFRIS buyer', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ ifmisBuyerTin: '1000000009' }),
    invoice({ counterpartyTin: '1000000009' }),
  ));
  assert.equal(result.rows[0].buyerTin, '1000000009');
  assert.equal(result.rows[0].complete, true);
});

test('does not mix different buyers or financial years', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ ifmisBuyerTin: '1000000002' }), invoice(),
    txn({ id: 'ifmis-2', financialYear: '2024/25', ifmisBuyerTin: '1000000003', ifmisBuyerName: 'Mulago', ifmisFdn: 'FDN-002' }),
    invoice({ id: 'efris-2', financialYear: '2024/25', counterpartyTin: '1000000003', counterpartyName: 'Mulago', reference: 'FDN-002' }),
  ));
  assert.equal(result.rows.length, 2);
});

test('does not treat a missing buyer TIN as a match', () => {
  const result = buildIfmisEfrisReconciliation(records(txn({ ifmisBuyerTin: '', counterpartyTin: '' }), invoice()));
  assert.equal(result.rows.length, 0);
});
