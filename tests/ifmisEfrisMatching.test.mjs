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
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].buyerTin, '1000000002');
  assert.equal(result.rows[0].buyerName, 'Ibanda District');
  assert.equal(result.rows[0].ifmisPaymentTotalExclusive, 1000000);
  assert.equal(result.rows[0].efrisInvoiceTotalExclusive, 1000000);
  assert.equal(result.rows[0].varianceExclusive, 0);
  assert.equal(result.rows[0].verificationStatus, 'No positive variance');
});

test('groups by buyer TIN and FY rather than supplier TIN or exact FDN as the comparison key', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ id: 'ifmis-1', ifmisFdn: 'FDN-001', ifmisFdnAmount: 1180000 }),
    txn({ id: 'ifmis-2', ifmisFdn: 'FDN-002', ifmisFdnAmount: 2360000 }),
    invoice({ id: 'efris-1', reference: 'FDN-001', netAmount: 1000000, taxAmount: 180000 }),
    invoice({ id: 'efris-2', reference: 'FDN-002', netAmount: 2000000, taxAmount: 360000 }),
  ));
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].ifmisFdnCount, 2);
  assert.equal(result.rows[0].ifmisPaymentTotalExclusive, 3000000);
  assert.equal(result.rows[0].efrisInvoiceTotalExclusive, 3000000);
  assert.equal(result.rows[0].varianceExclusive, 0);
});

test('calculates positive VAT-exclusive variance for a buyer and retains it for later debtor/timing verification', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ ifmisFdnAmount: 1298000 }),
    invoice(),
  ));
  assert.equal(result.rows[0].varianceExclusive, 118000);
  assert.equal(result.rows[0].positiveVarianceExclusive, 118000);
  assert.equal(result.rows[0].verificationStatus, 'Requires debtor/timing verification');
  assert.equal(result.potentialUndeclaredAmountExclusive, 118000);
});

test('retains a buyer with IFMIS payment but no EFRIS invoice in metadata as VAT-basis unverified', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ ifmisBuyerTin: '1000000003', ifmisBuyerName: 'Ibanda District', ifmisFdn: 'FDN-NO-INVOICE' }),
    invoice(),
  ));
  const buyer = result.rows.find((row) => row.buyerTin === '1000000003');
  assert.ok(buyer);
  assert.equal(buyer.efrisInvoiceCount, 0);
  assert.equal(buyer.ifmisPaymentTotalExclusive, null);
  assert.equal(buyer.verificationStatus, 'Requires VAT-basis verification');
  assert.equal(result.incompleteBuyerGroups, 1);
});

test('uses the IFMIS buyer TIN, not the supplier TIN, to find the EFRIS buyer', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ ifmisBuyerTin: '1000000009' }),
    invoice({ counterpartyTin: '1000000009' }),
  ));
  assert.equal(result.rows[0].buyerTin, '1000000009');
  assert.equal(result.rows[0].complete, true);
});

test('deduplicates repeated IFMIS FDNs for the same buyer and FY', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ id: 'ifmis-1' }),
    txn({ id: 'ifmis-duplicate' }),
    invoice(),
  ));
  assert.equal(result.rows[0].ifmisFdnCount, 1);
  assert.equal(result.rows[0].duplicateFdnRows, 1);
  assert.equal(result.rows[0].ifmisPaymentTotalExclusive, 1000000);
});

test('does not assume a VAT rate when an FDN cannot be linked to EFRIS', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ ifmisFdn: 'FDN-MISSING' }),
    invoice(),
  ));
  assert.equal(result.rows[0].complete, false);
  assert.equal(result.rows[0].ifmisPaymentTotalExclusive, null);
  assert.equal(result.rows[0].verificationStatus, 'Requires VAT-basis verification');
});

test('does not mix different buyers or financial years', () => {
  const result = buildIfmisEfrisReconciliation(records(
    txn({ ifmisBuyerTin: '1000000002' }),
    invoice(),
    txn({ id: 'ifmis-2', financialYear: '2024/25', ifmisBuyerTin: '1000000003', ifmisBuyerName: 'Mulago', ifmisFdn: 'FDN-002' }),
    invoice({ id: 'efris-2', financialYear: '2024/25', counterpartyTin: '1000000003', counterpartyName: 'Mulago', reference: 'FDN-002' }),
  ));
  assert.equal(result.rows.length, 2);
  assert.deepEqual(result.rows.map((row) => row.buyerTin).sort(), ['1000000002', '1000000003']);
});

test('does not treat a missing buyer TIN as a match', () => {
  const result = buildIfmisEfrisReconciliation(records(txn({ ifmisBuyerTin: '', counterpartyTin: '' }), invoice()));
  assert.equal(result.rows.length, 0);
  assert.equal(result.potentialUndeclaredAmountExclusive, 0);
});
