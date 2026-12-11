import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTaxRiskRegister } from '../src/engine/riskRegisterEngine.ts';

const risk = {
  id: 'risk-debtors', severity: 'Medium', category: 'Working Capital & Receivables',
  title: 'Sharp Increase in Trade Receivables', item: 'Trade Receivables',
  yearsCompared: '2024/25', amountMovement: 25000000, percentMovement: 40,
  reason: 'Debtors increased faster than sales.', supportingFigures: '100 → 125',
  suggestedVerification: 'Inspect debtor ageing.',
};

test('risk register links analytical findings to period evidence and tailored documents', () => {
  const returns = [{
    id: 'r1', fileName: 'return.html', metadata: { financialYear: '2024/25' },
    orderedFields: [{ key: 'appFundAcntRcvble', label: 'Trade Receivables', value: 125, sourceId: 'field-7' }],
  }];
  const external = [{
    id: 'e1', sourceType: 'vat_return', financialYear: '2024/25',
    fileName: 'vat.xlsx', recordCount: 12,
  }];
  const register = buildTaxRiskRegister([risk], returns, external);
  assert.equal(register.length, 1);
  assert.equal(register[0].status, 'Open');
  assert.ok(register[0].evidenceReferences.some((value) => value.includes('field-7')));
  assert.ok(register[0].evidenceReferences.some((value) => value.includes('vat.xlsx')));
  assert.ok(register[0].suggestedDocuments.some((value) => value.includes('Debtors ageing')));
  assert.equal(register[0].variance, 25000000);
});

test('risk register reflects officer review and does not invent evidence values', () => {
  const reviewed = buildTaxRiskRegister([risk], [], [], {
    'risk-debtors': { riskId: 'risk-debtors', reviewed: true, comment: '', actionTaken: 'Requested records', officerConclusion: 'Pending' },
  })[0];
  assert.equal(reviewed.status, 'Officer reviewed');
  assert.equal(reviewed.evidenceValue, null);
  assert.equal(reviewed.officerConclusion, 'Pending');
  assert.deepEqual(reviewed.evidenceReferences, []);
});
