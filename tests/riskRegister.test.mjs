import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTaxRiskRegister } from '../src/engine/riskRegisterEngine.ts';
import { calculateExpenseToSalesRatio, hasMaterialExpenseRatioIncrease, getCapitalAllowanceRegimeGuidance } from '../src/engine/riskAndValidationEngine.ts';
import { areComparableFullYearPeriods } from '../src/engine/riskAndValidationEngine.ts';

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

test('year-on-year trend analysis requires complete, comparable accounting periods', () => {
  const period = (periodFrom, periodTo) => ({ metadata: { periodFrom, periodTo } });
  assert.equal(areComparableFullYearPeriods(
    period('01/07/2023', '30/06/2024'),
    period('01/07/2024', '30/06/2025'),
  ), true);
  assert.equal(areComparableFullYearPeriods(
    period('01/07/2023', '30/06/2024'),
    period('01/01/2025', '30/06/2025'),
  ), false);
  assert.equal(areComparableFullYearPeriods(
    period('01/07/2023', '30/06/2024'),
    period('01/07/2024', '31/03/2025'),
  ), false);
  assert.equal(areComparableFullYearPeriods(
    period('invalid', '30/06/2024'),
    period('01/07/2024', '30/06/2025'),
  ), false);
});

test('expense-to-sales risk ratio requires valid source amounts and a material within-taxpayer increase', () => {
  assert.equal(calculateExpenseToSalesRatio(250, 1000), 25);
  assert.equal(calculateExpenseToSalesRatio(null, 1000), null);
  assert.equal(calculateExpenseToSalesRatio(250, 0), null);
  assert.equal(calculateExpenseToSalesRatio(250, null), null);
  assert.equal(hasMaterialExpenseRatioIncrease(20, 25), true);
  assert.equal(hasMaterialExpenseRatioIncrease(20, 24.99), false);
  assert.equal(hasMaterialExpenseRatioIncrease(null, 30), false);
});

test('capital allowance guidance follows the return period statutory regime', () => {
  assert.match(getCapitalAllowanceRegimeGuidance('01/07/2020'), /four-pool regime \(40%, 35%, 30% and 20%\)/);
  assert.match(getCapitalAllowanceRegimeGuidance('01/07/2024'), /three-pool regime \(40%, 30% and 20%\)/);
  assert.match(getCapitalAllowanceRegimeGuidance('unknown'), /period start is unavailable/);
});


test('risk register prioritises severity, then independent evidence, then amount in issue', () => {
  const risks = [
    { ...risk, id: 'low-large', severity: 'Low', yearsCompared: '2024/25', amountMovement: 90000000 },
    { ...risk, id: 'medium-return', severity: 'Medium', yearsCompared: '2024/25', amountMovement: 10000000 },
    { ...risk, id: 'medium-external-small', severity: 'Medium', yearsCompared: '2023/24', amountMovement: 5000000 },
    { ...risk, id: 'medium-external-large', severity: 'Medium', yearsCompared: '2023/24', amountMovement: 20000000 },
    { ...risk, id: 'high-return', severity: 'High', yearsCompared: '2024/25', amountMovement: 1000 },
  ];
  const returns = [
    { id: 'r24', fileName: 'return-2024.html', metadata: { financialYear: '2024/25' }, orderedFields: [] },
    { id: 'r23', fileName: 'return-2023.html', metadata: { financialYear: '2023/24' }, orderedFields: [] },
  ];
  const external = [{
    id: 'e23', sourceType: 'wht_sales', financialYear: '2023/24',
    fileName: 'wht-2023.csv', recordCount: 2,
  }];
  const register = buildTaxRiskRegister(risks, returns, external);
  assert.deepEqual(register.map((entry) => entry.id), [
    'high-return',
    'medium-external-large',
    'medium-external-small',
    'medium-return',
    'low-large',
  ]);
  assert.deepEqual(register.map((entry) => entry.priorityRank), [1, 2, 3, 4, 5]);
  assert.equal(register[1].evidenceBasis, 'Independent third-party data attached');
  assert.equal(register[3].evidenceBasis, 'Income Tax Return evidence only');
  assert.match(register[1].priorityBasis, /not tax exposure/);
});
