import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExaminationReadiness, EXAMINATION_READINESS_ITEMS } from '../src/engine/examinationReadiness.ts';

const completeChecklist = Object.fromEntries(EXAMINATION_READINESS_ITEMS.map((item) => [
  item.id,
  { status: 'available', note: 'Verified against source record' },
]));

const baseWorkspace = (profile) => ({
  id: 'workspace-1',
  tin: 'TEST',
  name: 'Test taxpayer',
  tradeName: '',
  entityType: '',
  returns: [{ id: 'return-1' }],
  riskReviews: {},
  examinationProfile: profile,
});

test('first return ever is a baseline and does not require prior-period history', () => {
  const result = buildExaminationReadiness(baseWorkspace({
    returnHistory: 'first_return_ever',
    businessCommencementDate: '2025-07-01',
    taxRegistrationDate: '2025-07-15',
    registeredObligations: 'Income Tax',
    officerNotes: 'Commencement verified',
    checklist: completeChecklist,
  }));
  assert.equal(result.status, 'Ready for examination');
  assert.equal(result.firstReturnBaseline, true);
  assert.equal(result.classificationLabel, 'First return ever — baseline period');
});

test('first return supplied is not treated as proof of a new business', () => {
  const result = buildExaminationReadiness(baseWorkspace({
    returnHistory: 'first_return_available',
    businessCommencementDate: '2020-01-01',
    taxRegistrationDate: '2020-01-10',
    registeredObligations: 'Income Tax, VAT',
    officerNotes: 'Verified return history with registration records and taxpayer confirmation',
    checklist: completeChecklist,
  }));
  assert.equal(result.status, 'Ready with limitations');
  assert.equal(result.firstReturnBaseline, false);
});

test('missing checklist items prevent readiness and are not converted to zero', () => {
  const checklist = { ...completeChecklist, opening_balances: { status: 'manual_entry_required', note: 'Obtain opening trial balance' } };
  const result = buildExaminationReadiness(baseWorkspace({
    returnHistory: 'first_return_ever',
    businessCommencementDate: '2025-07-01',
    taxRegistrationDate: '2025-07-15',
    registeredObligations: 'Income Tax',
    checklist,
  }));
  assert.equal(result.status, 'Insufficient information');
  assert.equal(result.outstandingItems, 1);
});

test('confirmed unavailable information is a limitation, not a failure or zero', () => {
  const checklist = { ...completeChecklist, third_party: { status: 'confirmed_unavailable', note: 'No third-party data received' } };
  const result = buildExaminationReadiness(baseWorkspace({
    returnHistory: 'continuing',
    businessCommencementDate: '2020-01-01',
    taxRegistrationDate: '2020-01-10',
    registeredObligations: 'Income Tax',
    officerNotes: 'Return history verified against taxpayer registration records',
    checklist,
  }));
  assert.equal(result.status, 'Ready with limitations');
  assert.equal(result.unavailableItems, 1);
});

test('evidence marked available without a source reference remains incomplete', () => {
  const checklist = { ...completeChecklist, vat: { status: 'available', note: '' } };
  const result = buildExaminationReadiness(baseWorkspace({
    returnHistory: 'first_return_ever',
    businessCommencementDate: '2025-07-01',
    taxRegistrationDate: '2025-07-15',
    registeredObligations: 'Income Tax, VAT',
    officerNotes: 'Verified from registration records',
    checklist,
  }));
  assert.equal(result.status, 'Insufficient information');
  assert.deepEqual(result.missingEvidenceNotes, ['VAT returns and supporting records']);
});

test('missing registered obligations and verification basis prevent readiness', () => {
  const result = buildExaminationReadiness(baseWorkspace({
    returnHistory: 'first_return_ever',
    businessCommencementDate: '2025-07-01',
    taxRegistrationDate: '2025-07-15',
    registeredObligations: '',
    officerNotes: '',
    checklist: completeChecklist,
  }));
  assert.equal(result.status, 'Insufficient information');
  assert.ok(result.missingProfileDetails.includes('Registered tax obligations'));
  assert.ok(result.missingProfileDetails.includes('Officer verification basis for return history and commencement'));
});


test('snapshot baseline is not mistaken for the taxpayer first year of operation', () => {
  const result = buildExaminationReadiness(baseWorkspace({
    returnHistory: 'snapshot_initial_year',
    businessCommencementDate: '2018-03-01',
    taxRegistrationDate: '2018-04-10',
    registeredObligations: 'Income Tax, VAT',
    officerNotes: 'Only selected years supplied; commencement verified from registration records.',
    checklist: completeChecklist,
  }));
  assert.equal(result.status, 'Ready with limitations');
  assert.equal(result.firstReturnBaseline, true);
  assert.equal(result.classificationLabel, 'Initial year in examination snapshot — earlier operations not determined');
});
