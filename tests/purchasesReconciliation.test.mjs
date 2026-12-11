import test from 'node:test';
import assert from 'node:assert/strict';

test('purchases reconciliation starts with EFRIS and compares VAT and IT declared purchases independently', async () => {
  const { buildPurchasesVarianceAnalysis } = await import('../src/engine/purchasesReconciliation.ts');
  const returns = [{ metadata: { financialYear: '2024/25' }, fields: { prftLossTotalPrchs: { value: 900000000 } } }];
  const records = [
    { id: 'ef', sourceType: 'efris_purchases', financialYear: '2024/25', purchasesAmount: 700000000 },
    { id: 'vat', sourceType: 'vat_return', financialYear: '2024/25', purchasesAmount: 750000000 },
  ];
  const [row] = buildPurchasesVarianceAnalysis(returns, records);
  assert.equal(row.efrisPurchases, 700000000);
  assert.equal(row.vatPurchases, 750000000);
  assert.equal(row.itPurchases, 900000000);
  assert.equal(row.vatLessEfris, 50000000);
  assert.equal(row.itLessEfris, 200000000);
  assert.equal(row.itLessVat, 150000000);
});

test('purchases reconciliation flags duplicate uploads and never treats missing evidence as zero', async () => {
  const { buildPurchasesVarianceAnalysis } = await import('../src/engine/purchasesReconciliation.ts');
  const returns = [{ metadata: { financialYear: '2024/25' }, fields: { prftLossTotalPrchs: { value: 900000000 } } }];
  const records = [
    { id: 'ef1', sourceType: 'efris_purchases', financialYear: '2024/25', purchasesAmount: 700000000 },
    { id: 'ef2', sourceType: 'efris_purchases', financialYear: '2024/25', purchasesAmount: 710000000 },
    { id: 'vat', sourceType: 'vat_return', financialYear: '2024/25', purchasesAmount: null },
  ];
  const [row] = buildPurchasesVarianceAnalysis(returns, records);
  assert.equal(row.efrisStatus, 'Multiple uploads');
  assert.equal(row.vatStatus, 'Incomplete');
  assert.equal(row.itLessEfris, null);
  assert.equal(row.vatLessEfris, null);
});
