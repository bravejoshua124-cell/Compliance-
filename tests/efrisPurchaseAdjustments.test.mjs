import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExternalRecordsFromSheet, suggestExternalColumnMapping } from '../src/engine/externalDataParser.ts';

test('EFRIS purchases deduct discounts and credit notes but classify credit memos as income', () => {
  const headers = [
    'Financial Year',
    'Buyer TIN',
    'Supplier TIN',
    'Document Type',
    'Invoice Date',
    'EFRIS Purchases Amount (UGX)',
    'FDN / Invoice No',
  ];
  const rows = [
    { 'Financial Year': '2024/25', 'Buyer TIN': '1000358204', 'Supplier TIN': '1000000001', 'Document Type': 'Tax Invoice', 'Invoice Date': '10/08/2024', 'EFRIS Purchases Amount (UGX)': 100000000, 'FDN / Invoice No': 'FDN-001' },
    { 'Financial Year': '2024/25', 'Buyer TIN': '1000358204', 'Supplier TIN': '1000000001', 'Document Type': 'Discount', 'Invoice Date': '10/08/2024', 'EFRIS Purchases Amount (UGX)': 10000000, 'FDN / Invoice No': 'DISC-001' },
    { 'Financial Year': '2024/25', 'Buyer TIN': '1000358204', 'Supplier TIN': '1000000001', 'Document Type': 'Credit Note', 'Invoice Date': '12/08/2024', 'EFRIS Purchases Amount (UGX)': 5000000, 'FDN / Invoice No': 'CN-001' },
    { 'Financial Year': '2024/25', 'Buyer TIN': '1000358204', 'Supplier TIN': '1000000001', 'Document Type': 'Credit Memo', 'Invoice Date': '14/08/2024', 'EFRIS Purchases Amount (UGX)': 7000000, 'FDN / Invoice No': 'CM-001' },
  ];
  const sheet = { sheetName: 'Purchases', headers, rows, suggestedMapping: suggestExternalColumnMapping(headers, 'efris_purchases'), detectedFys: ['2024/25'] };
  const [record] = buildExternalRecordsFromSheet({
    fileName: 'efris-purchases.xlsx',
    sourceType: 'efris_purchases',
    sheet,
    mapping: sheet.suggestedMapping,
    workspaceReturns: [],
    activeTaxpayerTin: '1000358204',
  });

  assert.equal(record.purchasesAmount, 85000000);
  assert.deepEqual(record.purchaseBreakdown, {
    invoicePurchases: 100000000,
    discounts: 10000000,
    creditNotes: 5000000,
    creditMemoIncome: 7000000,
  });
  const memo = record.transactionRows.find((row) => row.purchaseDocumentType.includes('credit memo'));
  assert.ok(memo);
  assert.equal(memo.amount, 7000000);
});
