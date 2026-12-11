import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIfmisBuyerYearComparison } from '../src/engine/ifmisBuyerComparison.ts';

const record = (sourceType, financialYear, rows, truncated = false) => ({
  id: sourceType + '-' + financialYear, sourceType, financialYear,
  fileName: sourceType + '.csv', uploadedAt: '', entryMode: 'file_upload',
  salesAmount: null, purchasesAmount: null, taxAmount: null, recordCount: rows.length,
  periodCoverage: financialYear, transactionRows: rows, transactionRowsTruncated: truncated,
});
const ifmis = (id, buyer, amount, financialYear = '2025/26', extras = {}) => ({
  id, sourceType: 'ifmis', financialYear, transactionDate: null, taxpayerTin: '1000000001',
  taxpayerName: 'Supplier Ltd', counterpartyTin: '', counterpartyName: buyer, reference: id,
  amount, netAmount: null, grossAmount: amount, taxAmount: null, taxRate: null,
  taxDeducted: null, taxRemitted: null, description: '', sourceFile: 'ifmis.csv', sourceRow: 2,
  ifmisBuyerName: buyer, ifmisInvoiceAmountPaid: amount, ifmisCurrency: 'UGX', ...extras,
});
const efris = (id, buyer, netAmount, financialYear = '2025/26', extras = {}) => ({
  id, sourceType: 'efris_sales', financialYear, transactionDate: null, taxpayerTin: '1000000001',
  taxpayerName: 'Supplier Ltd', counterpartyTin: '', counterpartyName: buyer, reference: id,
  amount: netAmount, netAmount, grossAmount: netAmount, taxAmount: null, taxRate: null,
  taxDeducted: null, taxRemitted: null, description: '', sourceFile: 'efris.csv', sourceRow: 2,
  ...extras,
});

test('aggregates by buyer/vote name and financial year and reports positive IFMIS residual', () => {
  const result = buildIfmisBuyerYearComparison([
    record('ifmis', '2025/26', [ifmis('i1', 'IBANDA DISTRICT LOCAL GOVERNMENT', 169512236)]),
    record('efris_sales', '2025/26', [efris('e1', 'Ibanda District Local Government', 147617047)]),
  ]);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].ifmisPayments, 169512236);
  assert.equal(result.rows[0].efrisSales, 147617047);
  assert.equal(result.rows[0].paymentsNotMatchedToEfris, 21895189);
  assert.equal(result.totalsByYear[0].paymentsNotMatchedToEfris, 21895189);
});

test('retains EFRIS-only buyers and separately identifies EFRIS excess', () => {
  const result = buildIfmisBuyerYearComparison([
    record('ifmis', '2025/26', [ifmis('i1', 'MINISTRY OF WORKS', 998939175)]),
    record('efris_sales', '2025/26', [efris('e1', 'MINISTRY OF WORKS', 2119762745), efris('e2', 'MAKERERE UNIVERSITY', 151839897)]),
  ]);
  const works = result.rows.find((row) => row.buyerName === 'MINISTRY OF WORKS');
  const makerere = result.rows.find((row) => row.buyerName === 'MAKERERE UNIVERSITY');
  assert.equal(works?.paymentsNotMatchedToEfris, 0);
  assert.equal(works?.efrisExcessOverIfmis, 1120823570);
  assert.equal(makerere?.ifmisPayments, 0);
  assert.equal(makerere?.efrisSales, 151839897);
});

test('does not compare across financial years', () => {
  const result = buildIfmisBuyerYearComparison([
    record('ifmis', '2024/25', [ifmis('i1', 'MULAGO HOSPITAL', 100, '2024/25')]),
    record('efris_sales', '2025/26', [efris('e1', 'MULAGO HOSPITAL', 100, '2025/26')]),
  ]);
  assert.equal(result.rows.length, 2);
  assert.equal(result.rows.find((row) => row.financialYear === '2024/25')?.paymentsNotMatchedToEfris, null);
  assert.equal(result.rows.find((row) => row.financialYear === '2025/26')?.paymentsNotMatchedToEfris, null);
});

test('normalizes punctuation and spacing in buyer names', () => {
  const result = buildIfmisBuyerYearComparison([
    record('ifmis', '2025/26', [ifmis('i1', 'MINISTRY OF WORKS  AND TRANSPORT', 100)]),
    record('efris_sales', '2025/26', [efris('e1', 'Ministry of Works & Transport', 90)]),
  ]);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].paymentsNotMatchedToEfris, 10);
});

test('keeps missing sources as unavailable rather than zero', () => {
  const result = buildIfmisBuyerYearComparison([
    record('ifmis', '2025/26', [ifmis('i1', 'MULAGO HOSPITAL', 100)]),
  ]);
  assert.equal(result.rows[0].efrisSales, null);
  assert.equal(result.rows[0].paymentsNotMatchedToEfris, null);
  assert.equal(result.rows[0].reviewStatus, 'EFRIS not uploaded');
});

test('marks a truncated source population as incomplete', () => {
  const result = buildIfmisBuyerYearComparison([
    record('ifmis', '2025/26', [ifmis('i1', 'MULAGO HOSPITAL', 100)], true),
    record('efris_sales', '2025/26', [efris('e1', 'MULAGO HOSPITAL', 80)]),
  ]);
  assert.equal(result.rows[0].ifmisPayments, null);
  assert.equal(result.rows[0].paymentsNotMatchedToEfris, null);
  assert.equal(result.totalsByYear[0].incomplete, true);
});

test('grand total sums positive buyer residuals instead of netting EFRIS excesses', () => {
  const result = buildIfmisBuyerYearComparison([
    record('ifmis', '2025/26', [
      ifmis('i1', 'BUYER A', 100),
      ifmis('i2', 'BUYER B', 50),
    ]),
    record('efris_sales', '2025/26', [
      efris('e1', 'BUYER A', 40),
      efris('e2', 'BUYER B', 120),
    ]),
  ]);
  assert.equal(result.totalsByYear[0].ifmisPayments, 150);
  assert.equal(result.totalsByYear[0].efrisSales, 160);
  assert.equal(result.totalsByYear[0].paymentsNotMatchedToEfris, 60);
  assert.equal(result.totalsByYear[0].efrisExcessOverIfmis, 70);
});

test('does not silently sum duplicate uploads for the same source and year', () => {
  const result = buildIfmisBuyerYearComparison([
    record('ifmis', '2025/26', [ifmis('i1', 'BUYER A', 100)]),
    { ...record('ifmis', '2025/26', [ifmis('i2', 'BUYER A', 100)]), id: 'ifmis-duplicate' },
    record('efris_sales', '2025/26', [efris('e1', 'BUYER A', 90)]),
  ]);
  assert.equal(result.rows[0].ifmisPayments, null);
  assert.equal(result.rows[0].paymentsNotMatchedToEfris, null);
  assert.equal(result.totalsByYear[0].incomplete, true);
});
