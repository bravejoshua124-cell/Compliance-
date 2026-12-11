import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findIfmisWhtOverlaps } from '../src/engine/thirdPartyOverlap.ts';

const payment = (sourceType, id, overrides = {}) => ({
  id, sourceType, financialYear: '2024/25', transactionDate: '30/06/2025',
  taxpayerTin: '1000358204', taxpayerName: 'Supplier Ltd',
  counterpartyTin: '1000507394', counterpartyName: 'Government Entity',
  reference: '', amount: 46107016, netAmount: null, grossAmount: 46107016,
  taxAmount: null, taxRate: null, taxDeducted: null, taxRemitted: null,
  description: 'Government works payment', sourceFile: sourceType + '.xlsx', sourceRow: 2,
  ifmisInvoiceAmountPaid: sourceType === 'ifmis' ? 46107016 : undefined,
  ifmisBuyerTin: sourceType === 'ifmis' ? '1000507394' : undefined,
  ...overrides,
});

const record = (row) => ({
  id: 'source-' + row.id, sourceType: row.sourceType, financialYear: '2024/25',
  fileName: row.sourceType + '.xlsx', uploadedAt: '', entryMode: 'file_upload',
  salesAmount: row.amount, purchasesAmount: null, taxAmount: row.taxDeducted,
  recordCount: 1, periodCoverage: 'FY 2024/25', transactionRows: [row],
});

test('links the same supplier payment reported in both IFMIS and WHT without summing amounts', () => {
  const ifmis = payment('ifmis', 'ifmis-1');
  const wht = payment('wht_sales', 'wht-1', { amount: 46107016, taxDeducted: 2766420.96 });
  const result = findIfmisWhtOverlaps([record(ifmis), record(wht)]);
  assert.equal(result.pairs.length, 1);
  assert.equal(result.pairs[0].amountDifference, 0);
  assert.equal(result.pairs[0].dayDifference, 0);
  assert.equal(result.unmatchedWhtCount, 0);
});

test('does not link different supplier or payer TINs', () => {
  const ifmis = payment('ifmis', 'ifmis-1');
  const wht = payment('wht_sales', 'wht-1', { counterpartyTin: '1000999999' });
  const result = findIfmisWhtOverlaps([record(ifmis), record(wht)]);
  assert.equal(result.pairs.length, 0);
  assert.equal(result.unmatchedWhtCount, 1);
});

test('flags multiple IFMIS candidates instead of arbitrarily pairing a WHT payment', () => {
  const ifmis1 = payment('ifmis', 'ifmis-1');
  const ifmis2 = payment('ifmis', 'ifmis-2');
  const wht = payment('wht_sales', 'wht-1');
  const result = findIfmisWhtOverlaps([record(ifmis1), record(ifmis2), record(wht)]);
  assert.equal(result.pairs.length, 0);
  assert.deepEqual(result.ambiguousWhtIds, ['wht-1']);
  assert.equal(result.unmatchedWhtCount, 0);
});
