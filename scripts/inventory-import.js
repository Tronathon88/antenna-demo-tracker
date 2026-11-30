/* Browser-only workbook import. Source rows are data; no workbook content is executed. */
;(function () {
  'use strict';
  const MAX_FILE = 5 * 1024 * 1024;
  const MAX_EXPANDED = 24 * 1024 * 1024;
  const HEADERS = ['MODEL', 'SERIAL NUMBER', 'SIZE', 'COLOR', 'BAND', '# OF CASES', 'AUTO/MANUAL', 'LNB', 'LNB PART #', 'LNB FREQUENCY RANGE', 'BUC', 'BUC PART #', 'BUC FREQUENCY RANGE', 'CONTROLLER', 'NOTES'];
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const text = value => String(value ?? '').trim();
  const elements = (node, name) => Array.from(node.getElementsByTagNameNS('*', name));
  function xml(bytes) {
    const document = new DOMParser().parseFromString(decoder.decode(bytes), 'application/xml');
    if (elements(document, 'parsererror').length || document.doctype) throw Error('The workbook contains invalid or unsupported XML.');
    return document;
  }
  async function unzip(file) {
    if (!file || !Number.isFinite(file.size) || file.size > MAX_FILE) throw Error('Choose an XLSX workbook no larger than 5 MB.');
    if (!/\.xlsx$/i.test(file.name || '')) throw Error('Choose an .xlsx workbook.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = offset => view.getUint16(offset, true);
    const u32 = offset => view.getUint32(offset, true);
    let end = -1;
    for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 65557); offset--) {
      if (u32(offset) === 0x06054b50 && offset + 22 + u16(offset + 20) === bytes.length) { end = offset; break; }
    }
    if (end < 0 || u16(end + 4) || u16(end + 6)) throw Error('This file is not a supported XLSX workbook.');
    const count = u16(end + 10), directorySize = u32(end + 12), directoryOffset = u32(end + 16);
    if (count > 512 || count === 65535 || directoryOffset + directorySize > end || u16(end + 8) !== count) throw Error('The workbook ZIP directory is unsupported or too large.');
    const entries = new Map();
    let position = directoryOffset, expanded = 0;
    for (let index = 0; index < count; index++) {
      if (position + 46 > end || u32(position) !== 0x02014b50) throw Error('The workbook ZIP directory is damaged.');
      const flags = u16(position + 8), method = u16(position + 10), compressed = u32(position + 20), size = u32(position + 24);
      const nameLength = u16(position + 28), extraLength = u16(position + 30), commentLength = u16(position + 32), offset = u32(position + 42);
      const next = position + 46 + nameLength + extraLength + commentLength;
      if (next > directoryOffset + directorySize || flags & 1 || ![0, 8].includes(method) || size === 0xffffffff || compressed === 0xffffffff || offset === 0xffffffff) throw Error('Encrypted or unsupported workbook ZIP entries cannot be imported.');
      expanded += size;
      if (expanded > MAX_EXPANDED) throw Error('The expanded workbook is too large to import.');
      const name = decoder.decode(bytes.subarray(position + 46, position + 46 + nameLength));
      if (entries.has(name)) throw Error('The workbook contains duplicate ZIP entries.');
      entries.set(name, { method, compressed, size, offset });
      position = next;
    }
    return async name => {
      const entry = entries.get(name);
      if (!entry) throw Error('The workbook is missing ' + name + '.');
      const { offset, compressed, size, method } = entry;
      if (offset + 30 > bytes.length || u32(offset) !== 0x04034b50) throw Error('A workbook ZIP entry is damaged.');
      const start = offset + 30 + u16(offset + 26) + u16(offset + 28);
      if (start + compressed > directoryOffset) throw Error('A workbook ZIP entry is truncated.');
      let result = bytes.slice(start, start + compressed);
      if (method === 8) {
        if (typeof DecompressionStream !== 'function') throw Error('This browser cannot read XLSX files. Use a current version of Chrome.');
        const reader = new Blob([result]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
        const chunks = []; let total = 0;
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            total += value.length;
            if (total > size || total > MAX_EXPANDED) throw Error('A workbook entry exceeds its declared size.');
            chunks.push(value);
          }
        } catch (error) { await reader.cancel().catch(() => {}); throw error; }
        result = new Uint8Array(total); let cursor = 0;
        for (const chunk of chunks) { result.set(chunk, cursor); cursor += chunk.length; }
      }
      if (result.length !== size) throw Error('A workbook entry has an invalid size.');
      return result;
    };
  }
  const bands = value => [...new Set(text(value).split(/[,;/]|\s+and\s+/i).map(value => {
    const name = text(value).toUpperCase();
    return ({ KU: 'Ku', KA: 'Ka', X: 'X', 'KU-CP': 'Ku-CP', 'KU-LP': 'Ku-LP' })[name] || text(value);
  }).filter(Boolean))].join(', ');
  const normalModel = value => ({ '2470XY': '2470 XY', '1370XY': '1370 XY', '2020TS': '2020 TS' })[text(value).replace(/\s/g, '').toUpperCase()] || text(value);
  const absent = value => !text(value) || /^(NONE|N\/A)$/i.test(text(value));
  async function stableId(seed) {
    if (!globalThis.crypto?.subtle) throw Error('Workbook import requires a secure browser context or localhost.');
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed)));
    return 'inventory-' + Array.from(hash.slice(0, 16), byte => byte.toString(16).padStart(2, '0')).join('');
  }
  async function readInventoryWorkbook(file) {
    const read = await unzip(file), workbook = xml(await read('xl/workbook.xml'));
    const sheet = elements(workbook, 'sheet')[0];
    if (!sheet) throw Error('The workbook has no worksheets.');
    const sheetName = sheet.getAttribute('name') || 'Sheet1';
    const relationshipId = sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const relationships = elements(xml(await read('xl/_rels/workbook.xml.rels')), 'Relationship');
    const relationship = relationships.find(item => item.getAttribute('Id') === relationshipId);
    if (!relationship || relationship.getAttribute('TargetMode') === 'External') throw Error('The first worksheet has an unsupported relationship.');
    const target = relationship.getAttribute('Target') || '';
    const parts = (target.startsWith('/') ? target.slice(1) : 'xl/' + target).split('/');
    const path = [];
    for (const part of parts) { if (part === '..') { if (!path.length) throw Error('Invalid worksheet path.'); path.pop(); } else if (part && part !== '.') path.push(part); }
    const sheetDocument = xml(await read(path.join('/')));
    let shared = [];
    try { shared = elements(xml(await read('xl/sharedStrings.xml')), 'si').map(item => elements(item, 't').map(node => node.textContent).join('')); }
    catch (error) { if (!String(error.message).startsWith('The workbook is missing xl/sharedStrings.xml')) throw error; }
    const rows = elements(sheetDocument, 'row').map(row => {
      const values = {};
      for (const cell of elements(row, 'c')) {
        const reference = cell.getAttribute('r') || '', column = reference.match(/^[A-Z]+/)?.[0];
        if (!column) continue;
        const type = cell.getAttribute('t');
        let value = elements(cell, 'v')[0]?.textContent || '';
        if (type === 's') { const index = Number(value); if (!Number.isInteger(index) || !shared[index] && shared[index] !== '') throw Error('Invalid shared-string reference.'); value = shared[index]; }
        else if (type === 'inlineStr') value = elements(cell, 't').map(node => node.textContent).join('');
        values[column] = text(value);
      }
      return { number: Number(row.getAttribute('r')), values };
    });
    const header = rows.find(row => row.number === 1)?.values;
    if (!header || HEADERS.some((expected, index) => text(header[String.fromCharCode(65 + index)]).replace(/\s+/g, ' ').toUpperCase() !== expected)) throw Error('The first worksheet must use the inventory columns MODEL through NOTES in A1:O1.');
    const warnings = [], groups = [];
    let current;
    for (const row of rows.filter(row => row.number > 1)) {
      if (row.values.A) { current = { ...row, continuations: [] }; groups.push(current); }
      else if (Object.values(row.values).some(Boolean)) {
        if (current) current.continuations.push(row);
        else warnings.push('Row ' + row.number + ' has details without an antenna model and was skipped.');
      }
    }
    if (!groups.length) throw Error('The worksheet has no antenna records.');
    if (groups.length > 1000) throw Error('Import at most 1,000 antennas at a time.');
    const records = [], seenSerials = new Set();
    for (const group of groups) {
      const row = group.values, notes = [row.O].filter(Boolean);
      const serial = absent(row.B) ? '' : text(row.B);
      if (!serial) { notes.push('Source serial number: ' + (row.B || 'blank') + ' (not confirmed).'); warnings.push('Row ' + group.number + ': serial number is not confirmed.'); }
      else if (seenSerials.has(serial.toUpperCase())) warnings.push('Row ' + group.number + ': duplicate serial number ' + serial + '; retained as a separate source row.');
      if (serial) seenSerials.add(serial.toUpperCase());
      const caseCount = /^\d+$/.test(row.F || '') ? Number(row.F) : null;
      const cases = caseCount !== null && caseCount <= 10 ? Array.from({ length: caseCount }, () => ({ length: '', width: '', height: '', weight: '' })) : [];
      if (caseCount === null || caseCount > 10) { notes.push('Source case count: ' + (row.F || 'blank') + ' (requires confirmation).'); warnings.push('Row ' + group.number + ': case count requires confirmation.'); }
      notes.push('Demo/show category is unassigned. Source: ' + file.name + ' / ' + sheetName + ' / row ' + group.number + '.');
      const data = { model: normalModel(row.A), serial, inventoryCategory: 'unassigned', apertureSize: row.C && Number.isFinite(Number(row.C)) ? String(Number(Number(row.C).toPrecision(12))) : text(row.C), antennaColor: ({ GREEN: 'Green', TAN: 'Tan', WHITE: 'White', GREY: 'Grey', GRAY: 'Grey' })[text(row.D).toUpperCase()] || text(row.D), systemBands: bands(row.E), operationMode: ({ AUTO: 'Auto', MANUAL: 'Manual' })[text(row.G).toUpperCase()] || text(row.G), controller: text(row.N), sourceCaseCount: text(row.F), cases, cables: [], notes: '' };
      for (const [prefix, makerColumn, partColumn, frequencyColumn] of [['lnb', 'H', 'I', 'J'], ['buc', 'K', 'L', 'M']]) {
        const detailRows = [group, ...group.continuations].filter(item => [makerColumn, partColumn, frequencyColumn].some(column => item.values[column]));
        const specificRows = group.continuations.filter(item => [makerColumn, partColumn, frequencyColumn].some(column => item.values[column]));
        const unitRows = specificRows.length ? specificRows : detailRows;
        data[prefix + 'Units'] = unitRows.filter(item => !absent(item.values[makerColumn]) || !absent(item.values[partColumn])).map(item => ({ band: bands(item.values.E || row.E), manufacturer: absent(item.values[makerColumn]) ? '' : text(item.values[makerColumn]), serial: '' }));
        data[prefix + 'Bands'] = bands(data[prefix + 'Units'].map(item => item.band).join(', '));
        data[prefix + 'Included'] = data[prefix + 'Units'].length ? 'Yes' : detailRows.length ? 'No' : 'Not confirmed';
        data[prefix + 'Quantity'] = '';
        data[prefix + 'Details'] = detailRows.map(item => [bands(item.values.E || row.E), prefix.toUpperCase() + ': ' + (item.values[makerColumn] || 'not recorded'), item.values[partColumn] && 'Part #: ' + item.values[partColumn], item.values[frequencyColumn] && 'Frequency: ' + item.values[frequencyColumn]].filter(Boolean).join(' | ')).join('\n');
      }
      for (const detail of group.continuations) if (detail.values.O) notes.push('Row ' + detail.number + ': ' + detail.values.O);
      notes.push('RF quantities and serial numbers were not supplied; manufacturer, part numbers, and frequency ranges are preserved as provided.');
      data.notes = notes.join('\n');
      records.push({ id: await stableId(file.name + '\n' + sheetName + '\n' + group.number), kind: 'antenna', revision: 1, updated: new Date().toISOString(), editor: 'Workbook import', importSource: { name: file.name, sheet: sheetName, row: group.number }, data });
    }
    warnings.push('All ' + records.length + ' antennas have an unassigned demo/show category. Blank details remain unconfirmed.');
    return { source: file.name, records, warnings };
  }
  globalThis.readInventoryWorkbook = readInventoryWorkbook;
})();
