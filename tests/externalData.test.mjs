import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconcileEfrisAndWht, validateWhtRecords } from '../src/engine/externalDataEngine.ts';

const whtPayment = (overrides = {}) => ({
  id: 'wht-1', source: 'wht', sourceFile: 'wht.csv', sourceRow: 2,
  transactionDate: '2025-06-30', periodFrom: '2025-06-01', periodTo: '2025-06-30',
  taxpayerTin: '1000358204', taxpayerName: 'BLOCK TECHNICAL SERVICES LTD',
  counterpartyTin: '1000507394', counterpartyName: 'ISINGIRO DISTRICT LOCAL GOVERNMENT',
  reference: '', returnNumber: 'PSOL26025491880',
  netAmount: null, taxAmount: null, grossAmount: 46107016,
  taxRate: 6, taxDeducted: 2766420.96, taxRemitted: 2766420.96,
  description: 'Supplies and Government Payment', invoiceCategory: '', raw: {},
  ...overrides,
});
const invoice = (overrides = {}) => ({
  id: 'efris-1', source: 'efris_sales', sourceFile: 'efris.xlsx', sourceRow: 2,
  transactionDate: '2025-06-20', taxpayerTin: '1000358204',
  taxpayerName: 'BLOCK TECHNICAL SERVICES LTD', counterpartyTin: '1000507394',
  counterpartyName: 'ISINGIRO DISTRICT LOCAL GOVERNMENT', reference: 'FISCAL-1',
  netAmount: 46107016, taxAmount: 8299262.88, grossAmount: 54406278.88,
  taxRate: null, taxDeducted: null, taxRemitted: null, description: '',
  invoiceCategory: '', raw: {}, ...overrides,
});
const dataset = (source, transactions) => ({
  id: source, source, fileName: source + '.xlsx', importedAt: '2026-12-10T00:00:00.000Z',
  rowCount: transactions.length, warnings: [], transactions, rawHeaders: [], rawRows: [],
});

test('WHT arithmetic agrees for the supplied 6% sample and remittance', () => {
  const checks = validateWhtRecords([dataset('wht', [whtPayment()])]);
  assert.equal(checks[0].expectedTax, 2766420.96);
  assert.equal(checks[0].status, 'Arithmetic agrees');
});

test('WHT arithmetic flags a deduction or remittance difference', () => {
  const checks = validateWhtRecords([dataset('wht', [whtPayment({ taxDeducted: 2500000 })])]);
  assert.equal(checks[0].status, 'Difference identified');
  assert.equal(checks[0].remittanceVariance, 266420.96);
});

test('EFRIS to WHT match requires same supplier and payer TINs plus amount/date proximity', () => {
  const result = reconcileEfrisAndWht([
    dataset('efris_sales', [invoice()]),
    dataset('wht', [whtPayment({ grossAmount: 46107016 })]),
  ]);
  assert.equal(result.matched, 1);
  assert.match(result.matches[0].status, /Possible match/);
});

test('EFRIS and WHT records with different counterparties are not matched', () => {
  const result = reconcileEfrisAndWht([
    dataset('efris_sales', [invoice()]),
    dataset('wht', [whtPayment({ counterpartyTin: '1000000000' })]),
  ]);
  assert.equal(result.matched, 0);
  assert.equal(result.unmatched, 1);
});

test('one EFRIS invoice is not silently matched to multiple WHT payments', () => {
  const result = reconcileEfrisAndWht([
    dataset('efris_sales', [invoice()]),
    dataset('wht', [whtPayment(), whtPayment({ id: 'wht-2', returnNumber: 'SECOND-RETURN' })]),
  ]);
  assert.equal(result.matched, 1);
});
