const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'antenna-demo-tracker-v1.4-calendar.html'), 'utf8');
const harness = html.split('<script type="module">')[1].split('const blobModule=source')[0];
const element = () => ({ style: {}, setAttribute() {}, append() {}, prepend() {}, classList: { add() {} } });
function setup(url, { storage = new Map(), live = false, storageFails = false } = {}) {
  const location = new URL(url);
  const requests = [];
  const window = { fetch: async (url) => {
    requests.push(url);
    assert.ok(live, 'Meeting demo must not call a remote service');
    return new Response(JSON.stringify({ data: [], last_page: 1 }));
  } };
  if (live) Object.assign(window, { AVL_DATA_BASE: 'https://example.test/data/', AVL_API_TOKEN: 'test-placeholder' });
  const context = vm.createContext({ window, location, URL, URLSearchParams, Response, AbortSignal, structuredClone, TextDecoder, TextEncoder,
    document: { createElement: element, body: element(), head: element() },
    sessionStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => {
      if (storageFails) throw Error('Storage denied');
      storage.set(key, value);
    } }, confirm: () => false,
  });
  vm.runInContext(harness, context);
  const request = async (body) => {
    const response = await window.antennaApiFetch('/api/records', body ? { method: 'POST', body: JSON.stringify(body) } : {});
    return { ok: response.ok, data: await response.json() };
  };
  return { window, request, requests, storage };
}

(async () => {
  for (const url of ['http://localhost:8765/?demo=1', 'http://127.0.0.1:8765/?demo=1', 'file:///tmp/tracker.html?demo=1']) {
    const app = setup(url);
    assert.equal(app.window.ANTENNA_MEETING_DEMO, true);
    assert.equal((await app.request()).data.length, 7);
    assert.equal(app.requests.length, 0);
  }
  for (const url of ['http://localhost:8765/', 'http://localhost:8765/?demo=0', 'https://example.test/?demo=1']) {
    const app = setup(url);
    assert.equal(app.window.ANTENNA_MEETING_DEMO, false);
    assert.equal((await app.request()).ok, false);
    assert.equal(app.requests.length, 0);
  }
  const live = setup('http://localhost:8765/?demo=1', { live: true });
  assert.equal(live.window.ANTENNA_MEETING_DEMO, false);
  assert.equal((await live.request()).ok, true);
  assert.deepEqual(live.requests, ['https://example.test/data/antenna_demos?page=1']);

  const app = setup('http://localhost:8765/?demo=1');
  const initial = (await app.request()).data;
  const antenna = initial.find(record => record.kind === 'antenna');
  const edited = structuredClone(antenna);
  edited.data.storage = 'Updated sample bay';
  const saved = await app.request(edited);
  assert.equal(saved.ok, true);
  assert.equal(saved.data.revision, antenna.revision + 1);
  assert.equal((await app.request(edited)).ok, false, 'Stale revisions must fail');
  const reloaded = setup('http://localhost:8765/?demo=1', { storage: app.storage });
  assert.equal((await reloaded.request()).data.find(r => r.id === antenna.id).data.storage, 'Updated sample bay');
  const anotherTab = setup('http://localhost:8765/?demo=1');
  assert.notEqual((await anotherTab.request()).data.find(r => r.id === antenna.id).data.storage, 'Updated sample bay');

  const fresh = { id: 'test-new-antenna', kind: 'antenna', revision: 0, data: { model: 'FIT' } };
  assert.equal((await app.request(fresh)).ok, true);
  const assignedResponse = await app.window.antennaApiFetch('/api/asset-ids', { method: 'POST' });
  assert.equal(assignedResponse.ok, true);
  const assigned = await assignedResponse.json();
  const identified = assigned.find(record => record.id === fresh.id);
  assert.match(identified.data.assetId, /^ANT-\d{3}$/);
  const repeatedIds = await (await app.window.antennaApiFetch('/api/asset-ids', { method: 'POST' })).json();
  assert.equal(repeatedIds.find(record => record.id === fresh.id).revision, identified.revision, 'Already identified assets must remain unchanged');
  assert.equal((await app.request({ ...fresh, id: 'duplicate-asset', data: { model: 'FIT', assetId: identified.data.assetId.toLowerCase() } })).ok, false);
  assert.equal((await app.request({ ...fresh, id: 'missing-model', data: {} })).ok, false);
  assert.equal((await app.request({ ...fresh, id: 'bad-revision', revision: '0' })).ok, false);
  assert.equal((await app.request({ id: 'bad-demo', kind: 'demo', revision: 0, data: { job: 'Test', antennaId: 'missing' } })).ok, false);
  assert.equal((await app.request({ id: 'draft-request', kind: 'demo', revision: 0, data: { job: 'SAT show request', status: 'Draft' } })).ok, true);
  assert.equal((await app.request({ id: 'ready-request', kind: 'demo', revision: 0, data: { job: 'Test', status: 'Ready' } })).ok, false);
  assert.equal((await app.request({ id: 'new-demo', kind: 'demo', revision: 0, data: { job: 'Test', antennaId: fresh.id } })).ok, true);

  const blockedStorage = setup('http://localhost:8765/?demo=1', { storageFails: true });
  const before = (await blockedStorage.request()).data;
  const changed = structuredClone(before[0]);
  changed.data.model = 'Changed';
  assert.equal((await blockedStorage.request(changed)).ok, false);
  assert.deepEqual((await blockedStorage.request()).data, before, 'Failed persistence must roll back in-memory changes');
  console.log('Meeting preview checks passed: activation, live precedence, save validation, stale revisions, session persistence, isolation, and storage rollback.');
})().catch(error => { console.error(error); process.exitCode = 1; });
