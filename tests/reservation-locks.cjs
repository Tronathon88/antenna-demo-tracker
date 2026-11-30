const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'antenna-demo-tracker-v1.4-calendar.html'), 'utf8');
const harness = html.split('<script type="module">')[1].split('const blobModule=source')[0];
const response = (value, status = 200) => new Response(JSON.stringify(value), { status });
function server() {
  const records = [1, 2, 3, 4].map(i => ({ id: 'row-' + i, data: { id: 'test-antenna-' + i, kind: 'antenna', revision: 1, data: { model: 'Test unit ' + i } } }));
  const locks = new Map(), log = [];
  let releaseFailure = false;
  const connect = actor => async (url, options = {}) => {
    const parsed = new URL(url), method = options.method || 'GET';
    const parts = parsed.pathname.split('/').filter(Boolean);
    const id = parts[2], action = parts[3];
    log.push([actor, method, id || '', action || '']);
    if (method === 'GET') return response({ data: structuredClone(records), last_page: 1 });
    if (action === 'claim') {
      if (locks.has(id) && locks.get(id) !== actor) return response({ error: 'Claim conflict' }, 409);
      locks.set(id, actor); return response({ ok: true });
    }
    if (action === 'release') {
      if (releaseFailure) return response({ error: 'Release unavailable' }, 500);
      assert.equal(locks.get(id), actor); locks.delete(id); return response({ ok: true });
    }
    if (method === 'POST' && !id) {
      const created = { id: 'demo-row-' + records.length, data: JSON.parse(options.body).data };
      records.push(created); return response(created);
    }
    if (method === 'PATCH') {
      assert.equal(locks.get(id), actor);
      records.find(record => record.id === id).data = JSON.parse(options.body).data;
      return response({ ok: true });
    }
    throw Error('Unexpected mock request ' + method + ' ' + url);
  };
  const client = actor => {
    const window = { fetch: connect(actor), AVL_DATA_BASE: 'https://example.test/data/', AVL_API_TOKEN: 'test-placeholder', AVL_USER: { name: actor } };
    vm.runInNewContext(harness, { window, location: new URL('https://tool.example.test/'), URL, URLSearchParams, Response, AbortSignal, structuredClone, TextDecoder, TextEncoder });
    return async record => { const result = await window.antennaApiFetch('/api/records', { method: 'POST', body: JSON.stringify(record) }); return { ok: result.ok, data: await result.json() }; };
  };
  return { records, locks, log, client, failRelease() { releaseFailure = true; } };
}
const booking = (id, ids = ['test-antenna-2', 'test-antenna-1']) => ({ id, kind: 'demo', revision: 0, data: { job: 'Illustrative reservation', status: 'Draft', antennaIds: ids, reservationStatus: 'Reserved', reservationStart: '2027-02-14', reservationEnd: '2027-03-25' } });
(async () => {
  const concurrent = server();
  const results = await Promise.all([concurrent.client('client-a')(booking('reservation-a')), concurrent.client('client-b')(booking('reservation-b'))]);
  assert.equal(results.filter(result => result.ok).length, 1, 'Overlapping concurrent reservations must have exactly one successful writer');
  assert.equal(concurrent.records.filter(record => record.data.kind === 'demo').length, 1);
  assert.equal(concurrent.locks.size, 0, 'Every acquired scheduling lock must be released');
  const winner = results.findIndex(result => result.ok) ? 'client-b' : 'client-a';
  assert.deepEqual(concurrent.log.filter(entry => entry[0] === winner && entry[3] === 'claim').map(entry => entry[2]), ['row-1', 'row-2']);
  assert.deepEqual(concurrent.log.filter(entry => entry[0] === winner && entry[3] === 'release').map(entry => entry[2]), ['row-2', 'row-1']);
  const overlappingDraft = booking('overlapping-draft');
  overlappingDraft.data.reservationStatus = '';
  overlappingDraft.data.demoDate = '2027-02-20'; overlappingDraft.data.returnDue = '2027-02-21';
  delete overlappingDraft.data.reservationStart; delete overlappingDraft.data.reservationEnd;
  assert.equal((await concurrent.client('client-c')(overlappingDraft)).ok, false, 'An assigned Draft request must be checked against existing holds');

  const partial = server(); partial.locks.set('row-2', 'other-client');
  const rejected = await partial.client('client-a')(booking('partial-failure'));
  assert.equal(rejected.ok, false); assert.equal(partial.locks.has('row-1'), false); assert.equal(partial.records.length, 4);

  const separate = server();
  const separateResults = await Promise.all([separate.client('client-a')(booking('separate-a', ['test-antenna-1'])), separate.client('client-b')(booking('separate-b', ['test-antenna-4']))]);
  assert.ok(separateResults.every(result => result.ok)); assert.equal(separate.locks.size, 0);

  const release = server(); release.failRelease();
  const savedButLocked = await release.client('client-a')(booking('release-failure'));
  assert.equal(savedButLocked.ok, false); assert.match(savedButLocked.data.error, /Record saved, but.*locks could not be released/);
  assert.equal(release.records.filter(record => record.data.kind === 'demo').length, 1, 'Release failures must honestly report that the write succeeded');
  const dispatch = server(), dispatchClient = dispatch.client('dispatch-client');
  const undocumented={id:'test-dispatch',kind:'demo',revision:0,data:{job:'Illustrative dispatch',status:'Shipped',antennaId:'test-antenna-1',internationalShipment:'Yes',destinationCountry:'France'}};
  const deniedDispatch=await dispatchClient(undocumented);
  assert.equal(deniedDispatch.ok,false); assert.match(deniedDispatch.data.error,/CARNET/); assert.equal(dispatch.records.length,4);
  const documented={...undocumented,data:{...undocumented.data,carnetStatus:'Issued',carnetReference:'TEST-REF',carnetApprovedBy:'Test reviewer',carnetApprovedOn:'2027-01-20'}};
  assert.equal((await dispatchClient(documented)).ok,true,'Document gate must also cover the no-booking-date live save path');
  const pendingApproval={...documented,id:'pending-review',data:{...documented.data,requestStatus:'Submitted',status:'Ready'}};
  const deniedApproval=await dispatchClient(pendingApproval);
  assert.equal(deniedApproval.ok,false); assert.match(deniedApproval.data.error,/must be Approved/);
  console.log('Live reservation mock checks passed: sorted claims, one writer for overlapping clients, reverse release, partial-claim cleanup, independent bookings, Draft conflict and saved-but-release-failed reporting.');
})().catch(error => { console.error(error); process.exitCode = 1; });
