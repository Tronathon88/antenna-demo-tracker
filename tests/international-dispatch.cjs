const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'antenna-demo-tracker-v1.4-calendar.html'), 'utf8');
const context = vm.createContext({});
vm.runInContext(html.slice(html.indexOf('// Local preview scheduling guard.'), html.indexOf("const TABLE='antenna_demos';")), context);
const validate = context.validateInternationalDispatch;
const base = { kind: 'demo', id: 'illustrative-international', data: { status: 'Shipped', internationalShipment: true, destinationCountry: 'France', carnetStatus: 'Issued', carnetReference: 'TEST-REFERENCE', carnetApprovedBy: 'Test reviewer', carnetApprovedOn: '2027-01-20' } };
for (const status of ['Shipped', 'On demo', 'On bailment', 'Shipping', 'Demonstration', '  ON  DEMO  ']) {
  for (const internationalShipment of [true, 1, 'Yes', 'YES', 'true', 'On']) {
    assert.doesNotThrow(() => validate({ ...base, data: { ...base.data, status, internationalShipment } }));
    assert.throws(() => validate({ ...base, data: { ...base.data, status, internationalShipment, carnetReference: '' } }), /CARNET reference/);
  }
}
for (const internationalShipment of [false, undefined, 'No', 'false', '0']) assert.doesNotThrow(() => validate({ kind: 'demo', data: { status: 'Shipped', internationalShipment } }));
for (const status of ['Draft', 'Ready', 'Hold', 'Returned', 'Complete']) assert.doesNotThrow(() => validate({ kind: 'demo', data: { status, internationalShipment: true } }));
for (const field of ['destinationCountry', 'carnetApprovedBy', 'carnetApprovedOn']) assert.throws(() => validate({ ...base, data: { ...base.data, [field]: '  ' } }), /country|approved/);
assert.throws(() => validate({ ...base, data: { ...base.data, carnetStatus: 'Pending' } }), /Issued CARNET or an Approved exception/);
assert.doesNotThrow(() => validate({ ...base, data: { ...base.data, destinationCountry: '', country: 'Canada', carnetStatus: '  iSsUeD ' } }));
const exception = { ...base, data: { ...base.data, carnetStatus: 'Approved exception', carnetReference: '', carnetExceptionReason: 'Documented internal approval' } };
assert.doesNotThrow(() => validate(exception));
assert.throws(() => validate({ ...exception, data: { ...exception.data, carnetExceptionReason: '' } }), /documented reason/);
assert.throws(() => validate({ ...exception, data: { ...exception.data, carnetApprovedBy: '' } }), /who approved/);
assert.doesNotThrow(() => validate({ kind: 'antenna', data: { internationalShipment: true, status: 'Shipped' } }));
const fleet = [{ id: 'test-unit', kind: 'antenna', data: { model: 'Test' } }];
assert.throws(() => context.validateAntennaReservation({ ...base, data: { ...base.data, antennaId: 'test-unit', carnetReference: '' } }, fleet), /CARNET reference/, 'Dispatch checks must run even with no booking dates');
for (const requestStatus of ['Submitted', 'Declined', '  sUbMiTtEd ']) {
  for (const status of ['Ready', 'Shipped', 'On demo', 'On bailment', 'Shipping', 'Demonstration']) assert.throws(() => context.validateRequestApproval({ kind: 'demo', data: { requestStatus, status } }), /must be Approved/);
  for (const status of ['Draft', 'Hold']) assert.doesNotThrow(() => context.validateRequestApproval({ kind: 'demo', data: { requestStatus, status } }));
}
for (const requestStatus of ['Approved', undefined]) assert.doesNotThrow(() => context.validateRequestApproval({ kind: 'demo', data: { requestStatus, status: 'Shipped' } }));
console.log('International dispatch and approval checks passed: all dispatch statuses, case-safe flags, issued/exception documentation, domestic/default exemptions, Draft/Hold reviews, approved and legacy workflows.');
