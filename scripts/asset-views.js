/* Asset availability and month timeline. No inventory data is embedded here. */
;(function () {
  'use strict';
  const str = value => String(value ?? '').trim();
  const dateKey = date => date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
  const dateValid = value => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(str(value))) return false;
    const date = new Date(value + 'T12:00:00');
    return !Number.isNaN(date.getTime()) && dateKey(date) === value;
  };
  const localIds = record => [...new Set([record?.data?.antennaId, ...(Array.isArray(record?.data?.antennaIds) ? record.data.antennaIds : [])].filter(value => typeof value === 'string' && value.trim()).map(value => value.trim()))];
  const localRange = record => {
    const data = record?.data || {}, start = str(data.reservationStart || data.demoDate);
    const ends = [data.reservationEnd, data.returnDue, data.bailmentEnd].map(str).filter(dateValid).sort();
    return { start, end: ends.at(-1) || '' };
  };
  const localActive = record => {
    const data = record?.data || {};
    if (record?.kind !== 'demo' || data.reservationStatus === 'Released' || ['Returned', 'Complete', 'Cancelled'].includes(data.status)) return false;
    if (data.reservationStatus === 'Reserved') return true;
    const range = localRange(record);
    return !!data.status && data.status !== 'Draft' && dateValid(range.start) && dateValid(range.end) && range.start <= range.end;
  };
  const ids = record => typeof window.antennaBookingIds === 'function' ? window.antennaBookingIds(record) : localIds(record);
  const range = record => {
    const interval = typeof window.antennaBookingRange === 'function' ? window.antennaBookingRange(record) : localRange(record);
    return { start: str(interval?.start), end: str(interval?.end) };
  };
  const active = record => typeof window.antennaBookingActive === 'function' ? window.antennaBookingActive(record) : localActive(record);
  const overlaps = (left, right) => dateValid(left.start) && dateValid(left.end) && dateValid(right.start) && dateValid(right.end) && left.start <= left.end && right.start <= right.end && left.start <= right.end && right.start <= left.end;
  const bands = value => str(value).split(/[,;/]+/).map(value => value.trim()).filter(Boolean);
  const title = record => record.data.assetId || record.data.serial || [record.data.model, record.data.apertureSize && record.data.apertureSize + ' m', record.data.antennaColor].filter(Boolean).join(' · ') || 'Unidentified antenna';
  const formatted = value => dateValid(value) ? new Date(value + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Not scheduled';
  const operational = record => str(record.data.operationalStatus || record.data.availabilityStatus);
  const physicalStates = ['In storage', 'Shipping', 'Demonstration', 'On bailment', 'RMA', 'Not recorded'];
  function physicalStatus(record, records, today = dateKey(new Date())) {
    const assigned = records.filter(item => item.kind === 'demo' && ids(item).includes(record.id));
    const current = assigned.filter(item => active(item) && overlaps(range(item), { start: today, end: today })).sort((a, b) => str(b.updated).localeCompare(str(a.updated)))[0];
    const explicit = str(record.data.logisticsStatus);
    if (physicalStates.includes(explicit) && explicit !== 'Not recorded') return { status: explicit, booking: current || null, source: 'asset' };
    const movement = assigned.filter(item => !['Returned', 'Complete', 'Cancelled'].includes(item.data.status) && item.data.reservationStatus !== 'Released' && ['Shipped', 'Shipping', 'On demo', 'Demonstration', 'On bailment', 'Bailment', 'RMA'].includes(item.data.status)).sort((a, b) => str(b.updated).localeCompare(str(a.updated)))[0];
    if (movement) return { status: ({ Shipped: 'Shipping', Shipping: 'Shipping', 'On demo': 'Demonstration', Demonstration: 'Demonstration', 'On bailment': 'On bailment', Bailment: 'On bailment', RMA: 'RMA' })[movement.data.status], booking: movement, source: 'movement record' };
    return { status: 'Not recorded', booking: current || null, source: 'unconfirmed' };
  }
  function dashboardSummary(records, today = dateKey(new Date()), days = 30) {
    const date = new Date(today + 'T12:00:00'); date.setDate(date.getDate() + days); const through = dateKey(date);
    const fleet = records.filter(record => record.kind === 'antenna'), requests = records.filter(record => record.kind === 'demo');
    const open = requests.filter(record => record.data.reservationStatus !== 'Released' && !['Returned', 'Complete', 'Cancelled'].includes(record.data.status));
    const bookings = open.filter(active), current = bookings.filter(record => overlaps(range(record), { start: today, end: today })), future = bookings.filter(record => dateValid(range(record).start) && range(record).start > today);
    const unitCount = bookings => new Set(bookings.flatMap(ids)).size;
    const physical = Object.fromEntries(physicalStates.map(state => [state, fleet.filter(record => physicalStatus(record, records, today).status === state).length]));
    const approvals = open.filter(record => ['Submitted', 'Under review', 'Pending review'].includes(record.data.requestStatus));
    const incompleteRequests = open.filter(record => {
      const interval = range(record);
      return !ids(record).length || !dateValid(interval.start) || !dateValid(interval.end) || interval.start > interval.end;
    });
    const overdue = open.flatMap(record => {
      if (dateValid(record.data.returnDate)) return [];
      const reasons = [];
      if (dateValid(record.data.returnDue) && record.data.returnDue < today) reasons.push('Expected return ' + formatted(record.data.returnDue));
      if (dateValid(record.data.bailmentEnd) && record.data.bailmentEnd < today) reasons.push('Bailment ended ' + formatted(record.data.bailmentEnd));
      return reasons.length ? [{ record, reasons }] : [];
    });
    const within = value => dateValid(value) && value >= today && value <= through;
    const dispatch = open.flatMap(record => { const date = record.data.shipDate || record.data.pickupDate; return within(date) ? [{ record, date, label: record.data.shipDate ? 'Shipment date' : 'Pickup date' }] : []; }).sort((a, b) => a.date.localeCompare(b.date));
    const returns = open.flatMap(record => {
      if (dateValid(record.data.returnDate)) return [];
      const entries = [];
      if (within(record.data.returnDue)) entries.push({ record, date: record.data.returnDue, label: record.data.returnDue === record.data.bailmentEnd ? 'Return / bailment end' : 'Expected return' });
      if (within(record.data.bailmentEnd) && record.data.bailmentEnd !== record.data.returnDue) entries.push({ record, date: record.data.bailmentEnd, label: 'Bailment end' });
      return entries;
    }).sort((a, b) => a.date.localeCompare(b.date));
    const carnet = open.filter(record => {
      const data = record.data, international = data.internationalShipment === true || data.internationalShipment === 'Yes' || data.carnetRequired === true || data.carnetRequired === 'Yes';
      if (!international) return false;
      if (data.carnetStatus === 'Issued' && str(data.carnetReference)) return false;
      if (['Approved exception', 'Exception approved'].includes(data.carnetStatus) && str(data.carnetExceptionReason) && str(data.carnetApprovedBy) && dateValid(data.carnetApprovedOn)) return false;
      return true;
    });
    const fsr = open.flatMap(record => {
      const data = record.data, support = str(data.fsrSupportNeeded), status = str(data.fsrStatus);
      const needed = support === 'Yes' || ['Needed', 'Requested', 'Assigned', 'Confirmed'].includes(status);
      const unconfirmed = !support || support === 'TBD';
      if (!needed && !unconfirmed) return [];
      const missingAssignee = needed && !str(data.fsrAssignedTo), missingDates = needed && (!dateValid(data.fsrStart) || !dateValid(data.fsrEnd));
      return status !== 'Confirmed' || unconfirmed || missingAssignee || missingDates ? [{ record, needed, unconfirmed, missingAssignee, missingDates }] : [];
    });
    return { today, through, fleet, requests, open, bookings, current, future, currentUnits: unitCount(current), futureUnits: unitCount(future), physical, approvals, incompleteRequests, overdue, dispatch, returns, carnet, fsr, fsrUnassigned: fsr.filter(item => item.missingAssignee).length, fsrUnknown: fsr.filter(item => item.unconfirmed).length };
  }
  function availability(record, records, requested) {
    const bookings = records.filter(item => item.kind === 'demo' && active(item) && ids(item).includes(record.id));
    const conflicts = bookings.filter(item => overlaps(range(item), requested));
    const incomplete = bookings.filter(item => { const interval = range(item); return !dateValid(interval.start) || !dateValid(interval.end) || interval.start > interval.end; });
    const condition = operational(record), conditionBlocks = condition && !['available', 'ready', 'serviceable'].includes(condition.toLowerCase());
    const physical = physicalStatus(record, records).status;
    const coherentBooking = bookings.some(item => { const interval = range(item); return dateValid(interval.start) && dateValid(interval.end) && interval.start <= interval.end; });
    const movementBlocks = physical === 'RMA' || (['Shipping', 'Demonstration', 'On bailment'].includes(physical) && !coherentBooking);
    const state = conditionBlocks ? condition : movementBlocks ? physical : conflicts.length ? 'Booked' : incomplete.length ? 'Schedule unconfirmed' : 'Available';
    return { state, available: state === 'Available', conflicts, incomplete, condition, physical };
  }
  window.assetBookingIds = ids;
  window.assetBookingRange = range;
  window.assetBookingActive = active;
  window.assetDateRangesOverlap = overlaps;
  window.assetAvailability = availability;
  window.assetPhysicalStatus = physicalStatus;
  window.assetDashboardSummary = dashboardSummary;
  window.createAssetViews = function (React) {
    const el = React.createElement;
    if (!document.getElementById('asset-views-style')) {
      const style = document.createElement('style'); style.id = 'asset-views-style';
      style.textContent = '.asset-view{max-width:1480px;margin:auto;padding:32px 40px}.asset-view h1{font-size:30px;font-weight:700;color:#17333d}.asset-view h2{font-size:19px;font-weight:650}.asset-view p{color:#667c82;font-size:13px;margin:8px 0 16px}.asset-tools{display:flex;flex-wrap:wrap;align-items:end;gap:12px;background:#fff;border:1px solid #dce6e0;border-radius:9px;padding:18px;margin:22px 0}.asset-tools label{display:flex;flex-direction:column;gap:5px;font-size:11px;font-weight:600;color:#48616b}.asset-tools input,.asset-tools select{border:1px solid #cbd8d5;background:white;border-radius:6px;padding:9px 11px;font-size:13px;color:#203f46;min-height:38px}.asset-tools .asset-check{flex-direction:row;align-items:center;gap:8px;min-height:38px}.asset-tools .asset-check input{min-height:0}.asset-tools button,.asset-view .asset-button{border:1px solid #cbd8d5;background:#fff;border-radius:6px;padding:9px 13px;font-size:12px;color:#245c50;cursor:pointer}.asset-result-count{font-size:13px;color:#48616b;margin:12px 0}.asset-results{display:grid;grid-template-columns:repeat(auto-fit,minmax(310px,1fr));gap:15px}.asset-card{background:white;border:1px solid #dce6e0;border-radius:9px;padding:20px;min-width:0}.asset-card header{display:flex;justify-content:space-between;gap:14px;align-items:flex-start}.asset-card h2{font-size:18px;overflow-wrap:anywhere}.asset-card .asset-model{font-size:12px;color:#6f8389;margin:4px 0 14px}.asset-card dl{display:grid;grid-template-columns:105px 1fr;gap:9px 12px;font-size:12px;line-height:1.5}.asset-card dt{color:#6b8086}.asset-card dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;color:#2a454e}.asset-card .asset-button{margin-top:16px}.asset-chip{display:inline-block;white-space:nowrap;border-radius:20px;padding:5px 9px;font-size:10px;font-weight:650;background:#edf1f2;color:#567078}.asset-chip.available{background:#e7f3ec;color:#24624e}.asset-chip.booked,.asset-chip.blocked{background:#fff1d9;color:#8a5709}.asset-booking-link{display:block;text-align:left;border:0;background:transparent;color:#236753;font-size:12px;text-decoration:underline;cursor:pointer;margin:8px 0 0;padding:0}.asset-warning{padding:13px 16px;border-radius:7px;background:#fff1d9;color:#81520a;font-size:13px;margin:12px 0}.asset-empty{padding:32px;text-align:center;background:#fff;border:1px dashed #c4d4cf;border-radius:8px;color:#73848a}.asset-timeline-scroll{overflow:auto;border:1px solid #dce6e0;border-radius:9px;background:white}.asset-time-head,.asset-time-row{display:grid;grid-template-columns:235px minmax(0,1fr);width:max-content;min-width:100%}.asset-time-label{position:sticky;left:0;background:#fff;z-index:2;border-right:1px solid #dce6e0;padding:14px 16px;font-size:12px}.asset-time-head .asset-time-label{background:#eef4f1;font-weight:650}.asset-time-head .asset-days{background:#eef4f1;display:grid;font-size:10px;min-height:53px;align-items:center;text-align:center;color:#587267}.asset-days>span{display:flex;flex-direction:column;gap:3px}.asset-time-row{border-top:1px solid #e3eae6}.asset-time-label strong{display:block;font-size:12px;color:#2c4c52}.asset-time-label small{display:block;margin-top:4px;color:#70868b;font-size:10px}.asset-time-lanes{position:relative;min-height:58px;background-image:repeating-linear-gradient(to right,transparent,transparent 39px,#e8eee9 39px,#e8eee9 40px)}.asset-time-bar{position:absolute;height:34px;border-radius:5px;text-align:left;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;padding:5px 8px;background:#d5ebdf;color:#1e5842;border:1px solid #82b39a;font-size:10px;cursor:pointer}.asset-time-bar.requested{background:#fff3da;border:1px dashed #c5943b;color:#855d17}.asset-time-bar.past{background:#edf0f2;border-color:#b5c2c8;color:#677b83}.asset-time-bar small{font-size:9px;margin-left:7px}.asset-timeline-legend{display:flex;flex-wrap:wrap;gap:18px;font-size:12px;margin:14px 0;color:#587267}.asset-timeline-legend span:before{content:"";display:inline-block;width:12px;height:10px;background:#d5ebdf;border:1px solid #82b39a;margin-right:6px}.asset-timeline-legend .requested:before{background:#fff3da;border-style:dashed;border-color:#c5943b}.asset-timeline-legend .past:before{background:#edf0f2;border-color:#b5c2c8}.asset-unscheduled{margin-top:23px;padding:20px;background:#fff;border:1px solid #dce6e0;border-radius:9px}.asset-unscheduled .asset-booking-link{display:inline-block;margin-right:20px}@media(max-width:700px){.asset-view{padding:24px 16px}.asset-view h1{font-size:25px}.asset-results{grid-template-columns:1fr}.asset-tools{padding:13px}.asset-tools label{flex:1;min-width:130px}.asset-tools .asset-check{min-width:220px}.asset-time-head,.asset-time-row{grid-template-columns:180px minmax(0,1fr)}}';
      document.head.append(style);
    }
    function AssetAvailability({ records = [], open }) {
      const today = dateKey(new Date()), later = new Date(); later.setDate(later.getDate() + 7);
      const [start, setStart] = React.useState(today), [end, setEnd] = React.useState(dateKey(later));
      const [size, setSize] = React.useState(''), [band, setBand] = React.useState(''), [query, setQuery] = React.useState(''), [onlyAvailable, setOnlyAvailable] = React.useState(false);
      const fleet = records.filter(record => record.kind === 'antenna');
      const sizes = [...new Set(fleet.map(record => str(record.data.apertureSize)).filter(Boolean))].sort((a, b) => Number(a) - Number(b));
      const allBands = [...new Set(fleet.flatMap(record => bands(record.data.systemBands)))].sort();
      const valid = dateValid(start) && dateValid(end) && start <= end;
      const matches = fleet.filter(record => (!size || str(record.data.apertureSize) === size) && (!band || bands(record.data.systemBands).some(value => value.toLowerCase() === band.toLowerCase())) && [title(record), record.data.model, record.data.serial, record.data.softwareVersion, record.data.softwareCapabilities, record.data.limitations].join(' ').toLowerCase().includes(query.toLowerCase())).map(record => ({ record, state: valid ? availability(record, records, { start, end }) : null })).filter(item => !onlyAvailable || item.state?.available);
      const dateInput = (name, value, setter) => el('label', null, name, el('input', { type: 'date', value, 'aria-label': name, onChange: event => setter(event.target.value) }));
      const select = (name, value, setter, options, empty) => el('label', null, name, el('select', { value, 'aria-label': name, onChange: event => setter(event.target.value) }, el('option', { value: '' }, empty), ...options.map(value => el('option', { value, key: value }, value))));
      return el('section', { className: 'asset-view' },
        el('div', { className: 'eyebrow' }, 'EQUIPMENT OPERATIONS'), el('h1', null, 'Find an available terminal'),
        el('p', null, 'Compare antennas over a date range. Leave size or band open to find alternatives. Availability is based on saved bookings; verify software and equipment condition before release.'),
        el('div', { className: 'asset-tools' }, dateInput('Available from', start, setStart), dateInput('Available through', end, setEnd), select('Aperture size (m)', size, setSize, sizes, 'Any size'), select('Required band', band, setBand, allBands, 'Any band'),
          el('label', null, 'Search equipment or capabilities', el('input', { type: 'search', value: query, placeholder: 'Asset ID, model, software, capability…', 'aria-label': 'Search equipment or capabilities', onChange: event => setQuery(event.target.value) })),
          el('label', { className: 'asset-check' }, el('input', { type: 'checkbox', checked: onlyAvailable, onChange: event => setOnlyAvailable(event.target.checked) }), 'Show available terminals only')),
        !valid && el('div', { className: 'asset-warning', role: 'alert' }, 'Choose valid dates with the through date on or after the start date.'),
        el('div', { className: 'asset-result-count' }, matches.length + ' matching terminal' + (matches.length === 1 ? '' : 's') + (valid ? ' · ' + formatted(start) + ' through ' + formatted(end) : '')),
        el('div', { className: 'asset-results' }, ...matches.map(({ record, state }) => el('article', { className: 'asset-card', key: record.id },
          el('header', null, el('div', null, el('h2', null, title(record)), el('div', { className: 'asset-model' }, [record.data.model, record.data.apertureSize && record.data.apertureSize + ' m', record.data.antennaColor].filter(Boolean).join(' · '))), el('span', { className: 'asset-chip ' + (state?.available ? 'available' : state?.state === 'Booked' ? 'booked' : 'blocked') }, state?.available ? 'Available by schedule' : state?.state || 'Choose dates')),
          el('dl', null, el('dt', null, 'System bands'), el('dd', null, record.data.systemBands || 'Not recorded'), el('dt', null, 'Software'), el('dd', null, record.data.softwareVersion || 'Not recorded'), el('dt', null, 'Capabilities'), el('dd', null, record.data.softwareCapabilities || 'Not recorded'), el('dt', null, 'Limitations'), el('dd', null, record.data.limitations || 'Not recorded'), el('dt', null, 'Readiness'), el('dd', null, state?.condition || 'Not assessed')),
          ...(state?.conflicts || []).map(booking => el('button', { className: 'asset-booking-link', key: booking.id, onClick: () => open?.(booking) }, (booking.data.job || 'Booking') + ' · through ' + formatted(range(booking).end))),
          !!state?.incomplete.length && el('div', { className: 'asset-warning' }, 'A saved booking has unconfirmed dates. Review before assigning this terminal.'),
          el('button', { className: 'asset-button', onClick: () => open?.(record) }, 'Open terminal record')))),
        !matches.length && el('div', { className: 'asset-empty' }, 'No terminals match these filters. Try another size or band, widen the search, or change the requested dates.'));
    }
    function AssetTimeline({ records = [], open }) {
      const [month, setMonth] = React.useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
      const [query, setQuery] = React.useState(''), [includePast, setIncludePast] = React.useState(true);
      const monthStart = dateKey(month), totalDays = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate(), monthEnd = dateKey(new Date(month.getFullYear(), month.getMonth(), totalDays));
      const fleet = records.filter(record => record.kind === 'antenna' && [title(record), record.data.model, record.data.systemBands].join(' ').toLowerCase().includes(query.toLowerCase()));
      const bookings = records.filter(record => record.kind === 'demo' && (includePast || active(record) || record.data.reservationStatus === 'Requested')).filter(record => overlaps(range(record), { start: monthStart, end: monthEnd }));
      const unscheduled = records.filter(record => record.kind === 'demo' && !dateValid(range(record).start) && !['Complete', 'Returned', 'Cancelled'].includes(record.data.status));
      const dayWidth = 40, width = totalDays * dayWidth;
      const chooseMonth = value => { if (/^\d{4}-\d{2}$/.test(value)) { const [year, monthNumber] = value.split('-').map(Number); setMonth(new Date(year, monthNumber - 1, 1)); } };
      return el('section', { className: 'asset-view' },
        el('div', { className: 'eyebrow' }, 'EQUIPMENT OPERATIONS'), el('h1', null, 'Asset timeline'),
        el('p', null, 'See each terminal across the month. Booking bars run through the later recorded return, reservation end, or bailment end date. Select a booking to open its record.'),
        el('div', { className: 'asset-tools' }, el('button', { 'aria-label': 'Previous timeline month', onClick: () => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1)) }, '‹ Previous'), el('h2', { style: { minWidth: '170px', margin: 'auto 6px', textAlign: 'center' } }, month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })), el('button', { 'aria-label': 'Next timeline month', onClick: () => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1)) }, 'Next ›'), el('button', { onClick: () => setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1)) }, 'This month'),
          el('label', null, 'Jump to month', el('input', { type: 'month', value: monthStart.slice(0, 7), 'aria-label': 'Timeline month', onChange: event => chooseMonth(event.target.value) })),
          el('label', null, 'Find terminal', el('input', { type: 'search', value: query, placeholder: 'Asset ID, model or band…', 'aria-label': 'Search asset timeline', onChange: event => setQuery(event.target.value) })),
          el('label', { className: 'asset-check' }, el('input', { type: 'checkbox', checked: includePast, onChange: event => setIncludePast(event.target.checked) }), 'Include released and completed bookings')),
        el('div', { className: 'asset-timeline-legend' }, el('span', null, 'Reserved or scheduled'), el('span', { className: 'requested' }, 'Requested or draft'), el('span', { className: 'past' }, 'Released or completed')),
        el('div', { className: 'asset-timeline-scroll', role: 'region', 'aria-label': 'Monthly asset Gantt chart', tabIndex: 0 },
          el('div', { className: 'asset-time-head' }, el('div', { className: 'asset-time-label' }, 'Terminal / asset ID'), el('div', { className: 'asset-days', style: { width, gridTemplateColumns: 'repeat(' + totalDays + ',40px)' } }, ...Array.from({ length: totalDays }, (_, index) => { const date = new Date(month.getFullYear(), month.getMonth(), index + 1); return el('span', { key: index, title: date.toLocaleDateString() }, el('b', null, index + 1), date.toLocaleDateString(undefined, { weekday: 'narrow' })); }))),
          ...fleet.map(record => {
            const items = bookings.filter(booking => ids(booking).includes(record.id));
            return el('div', { className: 'asset-time-row', key: record.id }, el('button', { className: 'asset-time-label', style: { textAlign: 'left', cursor: 'pointer' }, onClick: () => open?.(record) }, el('strong', null, title(record)), el('small', null, [record.data.model, record.data.systemBands].filter(Boolean).join(' · '))),
              el('div', { className: 'asset-time-lanes', style: { width, height: Math.max(58, items.length * 42 + 14) } }, ...items.map((booking, lane) => {
                const interval = range(booking), first = interval.start < monthStart ? 1 : Number(interval.start.slice(-2)), last = interval.end > monthEnd ? totalDays : Number(interval.end.slice(-2));
                const css = active(booking) ? '' : booking.data.reservationStatus === 'Released' || ['Returned', 'Complete', 'Cancelled'].includes(booking.data.status) ? ' past' : ' requested';
                return el('button', { key: booking.id, className: 'asset-time-bar' + css, style: { left: (first - 1) * dayWidth + 3, width: (last - first + 1) * dayWidth - 6, top: lane * 42 + 10 }, title: [booking.data.job || 'Booking', formatted(interval.start) + ' through ' + formatted(interval.end), booking.data.reservationStatus || booking.data.status || 'Draft'].join(' · '), onClick: () => open?.(booking) }, booking.data.job || 'Booking', el('small', null, 'Through ' + formatted(interval.end)));
              })));
          })),
        !fleet.length && el('div', { className: 'asset-empty' }, 'No terminals match this search.'),
        !!unscheduled.length && el('section', { className: 'asset-unscheduled' }, el('h2', null, 'Requests awaiting dates'), ...unscheduled.map(booking => el('button', { className: 'asset-booking-link', key: booking.id, onClick: () => open?.(booking) }, booking.data.job || 'Untitled request'))));
    }
    function AssetStatus({ records = [], open }) {
      const [query, setQuery] = React.useState(''), [filter, setFilter] = React.useState('All');
      const today = dateKey(new Date());
      const fleet = records.filter(record => record.kind === 'antenna').map(record => ({ record, state: physicalStatus(record, records, today) }));
      const matches = fleet.filter(({ record, state }) => (filter === 'All' || state.status === filter) && [title(record), record.data.model, record.data.owner, record.data.storage, record.data.currentLocation, state.booking?.data.job].join(' ').toLowerCase().includes(query.toLowerCase()));
      const latestRequest = record => records.filter(item => item.kind === 'demo' && ids(item).includes(record.id) && !['Complete', 'Returned', 'Cancelled'].includes(item.data.status) && item.data.reservationStatus !== 'Released').sort((a, b) => str(a.data.reservationStart || a.data.demoDate).localeCompare(str(b.data.reservationStart || b.data.demoDate)))[0];
      return el('section', { className: 'asset-view' }, el('div', { className: 'eyebrow' }, 'EQUIPMENT OPERATIONS'), el('h1', null, 'Asset status'),
        el('p', null, 'Physical location and movement are separate from future reservations. Unconfirmed physical states stay marked Not recorded.'),
        el('div', { className: 'asset-status-counts' }, ...physicalStates.map(status => el('button', { className: 'asset-status-count' + (filter === status ? ' selected' : ''), key: status, onClick: () => setFilter(filter === status ? 'All' : status) }, el('strong', null, fleet.filter(item => item.state.status === status).length), el('span', null, status)))),
        el('div', { className: 'asset-tools' }, el('label', null, 'Physical state', el('select', { value: filter, 'aria-label': 'Filter asset physical state', onChange: event => setFilter(event.target.value) }, ...['All', ...physicalStates].map(value => el('option', { value, key: value }, value)))), el('label', null, 'Find asset', el('input', { type: 'search', value: query, 'aria-label': 'Search asset status', placeholder: 'Asset ID, model, owner, location or request…', onChange: event => setQuery(event.target.value) }))),
        el('div', { className: 'asset-result-count' }, matches.length + ' assets shown'),
        el('div', { className: 'asset-status-scroll' }, el('table', { className: 'asset-status-table' }, el('thead', null, el('tr', null, ...['Asset / model', 'Physical state', 'Owner / location', 'Current or next request', 'Review status', 'Return / bailment end'].map(value => el('th', { key: value }, value)))), el('tbody', null, ...matches.map(({ record, state }) => {
          const booking = state.booking || latestRequest(record), data = booking?.data || {}, end = booking ? range(booking).end : '';
          return el('tr', { key: record.id }, el('td', null, el('button', { className: 'asset-booking-link', onClick: () => open?.(record) }, title(record)), el('small', null, [record.data.model, record.data.serial].filter(Boolean).join(' · '))),
            el('td', null, el('span', { className: 'asset-chip ' + (state.status === 'In storage' ? 'available' : 'blocked') }, state.status), el('small', null, state.source === 'movement record' ? 'From movement record' : state.source === 'asset' ? 'Recorded on asset' : 'Physical state unconfirmed')),
            el('td', null, record.data.owner || data.lead || data.requestor || 'Owner not recorded', el('small', null, record.data.currentLocation || record.data.storage || (state.source === 'movement record' && (data.demoLocation || data.shipTo)) || 'Location not recorded')),
            el('td', null, booking ? el('button', { className: 'asset-booking-link', onClick: () => open?.(booking) }, data.job || 'Untitled request') : 'No active request', booking && el('small', null, [data.reservationStatus || data.status, formatted(range(booking).start)].filter(Boolean).join(' · '))),
            el('td', null, data.requestStatus || (booking ? 'Not recorded' : '—')),
            el('td', null, end ? formatted(end) : 'Not recorded', data.returnDue && el('small', null, 'Expected return: ' + formatted(data.returnDue)), data.bailmentEnd && el('small', null, 'Bailment ends: ' + formatted(data.bailmentEnd))));
        })))), !matches.length && el('div', { className: 'asset-empty' }, 'No assets match this physical state or search.'));
    }
    function RequestSubmission({ records = [], onSaved }) {
      const [form, setForm] = React.useState({ job: '', requestor: '', requestorEmail: '', requestType: 'Demo', demoLocation: '', reservationStart: '', reservationEnd: '', returnDue: '', bailmentEnd: '', country: '', internationalShipment: false, requiredCapabilities: '', requestNotes: '', fsrSupportNeeded: 'TBD', fsrStart: '', fsrEnd: '', fsrRequirements: '', fsrAssignedTo: '', fsrStatus: 'Not requested' });
      const [selected, setSelected] = React.useState([]), [size, setSize] = React.useState(''), [band, setBand] = React.useState('');
      const [error, setError] = React.useState(''), [saving, setSaving] = React.useState(false), [saved, setSaved] = React.useState(null);
      const fleet = records.filter(record => record.kind === 'antenna'), periodValid = dateValid(form.reservationStart) && dateValid(form.reservationEnd) && form.reservationStart <= form.reservationEnd;
      const requested = { start: form.reservationStart, end: [form.reservationEnd, form.returnDue, form.bailmentEnd].filter(dateValid).sort().at(-1) || '' };
      const sizes = [...new Set(fleet.map(record => str(record.data.apertureSize)).filter(Boolean))].sort((a, b) => Number(a) - Number(b)), allBands = [...new Set(fleet.flatMap(record => bands(record.data.systemBands)))].sort();
      const candidates = fleet.filter(record => (!size || str(record.data.apertureSize) === size) && (!band || bands(record.data.systemBands).includes(band)));
      const blocked = selected.map(id => fleet.find(record => record.id === id)).filter(Boolean).filter(record => !availability(record, records, requested).available);
      const update = (key, value) => { setForm(current => ({ ...current, [key]: value })); setError(''); setSaved(null); };
      const field = (label, key, type = 'text', required = false) => el('label', { className: type === 'textarea' ? 'asset-form-wide' : '' }, label + (required ? ' *' : ''), type === 'textarea' ? el('textarea', { value: form[key], rows: 3, 'aria-label': label, onChange: event => update(key, event.target.value) }) : el('input', { type, value: form[key], required, 'aria-label': label, onChange: event => update(key, event.target.value) }));
      const toggle = id => { setSelected(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]); setError(''); setSaved(null); };
      async function submit(event) {
        event.preventDefault(); setError(''); setSaved(null);
        if (saving) return;
        if (![form.job, form.requestor, form.requestorEmail, form.demoLocation].every(value => str(value))) { setError('Enter the request name, requestor, email, and show or demo location.'); return; }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.requestorEmail)) { setError('Enter a valid requestor email.'); return; }
        if (!periodValid || !dateValid(form.returnDue) || form.returnDue < form.reservationStart || (form.bailmentEnd && (!dateValid(form.bailmentEnd) || form.bailmentEnd < form.reservationStart))) { setError('Choose valid reservation dates and a return date on or after the reservation start.'); return; }
        if (!selected.length || selected.some(id => !fleet.some(record => record.id === id))) { setError('Select at least one registered terminal.'); return; }
        if (blocked.length) { setError('These terminals cannot be requested for this period: ' + blocked.map(title).join(', ') + '. Choose alternatives or change the dates.'); return; }
        if (form.internationalShipment && !str(form.country)) { setError('Enter the destination country for international shipping.'); return; }
        if ((form.fsrStart && !dateValid(form.fsrStart)) || (form.fsrEnd && !dateValid(form.fsrEnd)) || (form.fsrStart && form.fsrEnd && form.fsrStart > form.fsrEnd)) { setError('Use valid FSR dates, with the end on or after the start.'); return; }
        if (form.fsrStatus === 'Confirmed' && (form.fsrSupportNeeded !== 'Yes' || !str(form.fsrAssignedTo) || !dateValid(form.fsrStart) || !dateValid(form.fsrEnd))) { setError('To mark FSR support Confirmed, select Yes and record the assigned FSR and both support dates.'); return; }
        setSaving(true);
        try {
          const primary = fleet.find(record => record.id === selected[0]), snapshot = {};
          for (const key of ['model', 'serial', 'assetId', 'apertureSize', 'antennaColor', 'operationMode', 'controller', 'systemBands', 'softwareVersion', 'softwareCapabilities', 'softwareVerifiedOn', 'softwareNotes', 'softwareDownloadUrl', 'limitations', 'bucIncluded', 'bucQuantity', 'bucDetails', 'bucBands', 'bucUnits', 'lnbIncluded', 'lnbQuantity', 'lnbDetails', 'lnbBands', 'lnbUnits', 'cases', 'cables']) if (primary?.data[key] !== undefined) snapshot[key] = structuredClone(primary.data[key]);
          const record = { id: crypto.randomUUID(), kind: 'demo', revision: 0, data: { ...snapshot, ...form, job: str(form.job), requestor: str(form.requestor), requestorEmail: str(form.requestorEmail), demoLocation: str(form.demoLocation), country: str(form.country), destinationCountry: str(form.country), antennaId: selected[0], antennaIds: [...selected], demoDate: form.reservationStart, requestStatus: 'Submitted', status: 'Draft', reservationStatus: 'Reserved', internationalShipment: form.internationalShipment ? 'Yes' : 'No', carnetRequired: !!form.internationalShipment, carnetStatus: form.internationalShipment ? 'Not started' : 'Not applicable', checks: {}, returnChecks: {} } };
          const response = await window.antennaApiFetch('/api/records', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(record) });
          const result = await response.json(); if (!response.ok) throw Error(result.error || 'Could not submit this request.');
          setSaved(result); onSaved?.(result);
        } catch (failure) { setError(failure.message || 'Could not submit this request.'); } finally { setSaving(false); }
      }
      return el('section', { className: 'asset-view' }, el('div', { className: 'eyebrow' }, 'EQUIPMENT OPERATIONS'), el('h1', null, 'Submit a demo or show request'),
        el('p', null, 'Submitting immediately holds the selected terminals for these dates and marks the request for coordinator review. A hold is not approval to dispatch equipment.'),
        window.ANTENNA_MEETING_DEMO && el('div', { className: 'asset-warning' }, 'Local preview: this hold applies only to records in this browser tab. Production reservations require the released AvL-OS tool.'),
        el('form', { className: 'asset-request-form', onSubmit: submit },
          el('section', { className: 'asset-form-section' }, el('h2', null, 'Request and contact'), el('div', { className: 'asset-form-grid' }, field('Request name', 'job', 'text', true), el('label', null, 'Request type *', el('select', { value: form.requestType, 'aria-label': 'Request type', onChange: event => update('requestType', event.target.value) }, el('option', { value: 'Demo' }, 'Demo'), el('option', { value: 'Show' }, 'Show'))), field('Requestor', 'requestor', 'text', true), field('Requestor email', 'requestorEmail', 'email', true), field('Show / demo location', 'demoLocation', 'text', true), field('Destination country', 'country'))),
          el('section', { className: 'asset-form-section' }, el('h2', null, 'Reservation and return'), el('div', { className: 'asset-form-grid' }, field('Reservation starts', 'reservationStart', 'date', true), field('Reservation through', 'reservationEnd', 'date', true), field('Expected return', 'returnDue', 'date', true), field('Bailment end date', 'bailmentEnd', 'date')), el('p', null, 'The hold runs through the latest reservation end, expected return, or bailment end date. Dates are inclusive.')),
          el('section', { className: 'asset-form-section' }, el('h2', null, 'Select terminals'), el('p', null, 'Keep size and band flexible to find alternatives. Review recorded software capabilities and limitations before selecting equipment.'),
            el('div', { className: 'asset-tools' }, el('label', null, 'Optional aperture size (m)', el('select', { value: size, 'aria-label': 'Request aperture filter', onChange: event => setSize(event.target.value) }, el('option', { value: '' }, 'Any size'), ...sizes.map(value => el('option', { value, key: value }, value)))), el('label', null, 'Optional band', el('select', { value: band, 'aria-label': 'Request band filter', onChange: event => setBand(event.target.value) }, el('option', { value: '' }, 'Any band'), ...allBands.map(value => el('option', { value, key: value }, value)))), el('button', { type: 'button', disabled: !periodValid, onClick: () => setSelected(current => [...new Set([...current, ...candidates.filter(record => availability(record, records, requested).available).map(record => record.id)])]) }, 'Select available matches')),
            !periodValid && el('div', { className: 'asset-warning' }, 'Enter the reservation dates to check terminal availability.'),
            el('div', { className: 'asset-request-assets' }, ...candidates.map(record => {
              const state = periodValid ? availability(record, records, requested) : null;
              return el('label', { className: 'asset-request-terminal', key: record.id }, el('input', { type: 'checkbox', checked: selected.includes(record.id), disabled: !periodValid || (!state?.available && !selected.includes(record.id)), 'aria-label': 'Request ' + title(record), onChange: () => toggle(record.id) }), el('div', null, el('strong', null, title(record)), el('span', null, [record.data.model, record.data.apertureSize && record.data.apertureSize + ' m', record.data.systemBands].filter(Boolean).join(' · ')), el('small', null, 'Software: ' + (record.data.softwareVersion || 'Not recorded') + ' · Capabilities: ' + (record.data.softwareCapabilities || 'Not recorded')), el('small', null, 'Limitations: ' + (record.data.limitations || 'Not recorded'))), el('span', { className: 'asset-chip ' + (state?.available ? 'available' : 'blocked') }, state?.available ? 'Available by schedule' : state?.state || 'Dates needed'));
            })), el('div', { className: 'asset-result-count' }, selected.length + ' terminal' + (selected.length === 1 ? '' : 's') + ' selected'),
            el('div', { className: 'asset-form-grid' }, field('Required capabilities / software', 'requiredCapabilities', 'textarea'), field('Limitations, alternatives, or request notes', 'requestNotes', 'textarea'))),
          el('section', { className: 'asset-form-section' }, el('h2', null, 'Field service support'), el('div', { className: 'asset-form-grid' }, el('label', null, 'FSR support needed', el('select', { value: form.fsrSupportNeeded, 'aria-label': 'FSR support needed', onChange: event => update('fsrSupportNeeded', event.target.value) }, ...['TBD', 'No', 'Yes'].map(value => el('option', { value, key: value }, value))))),
            form.fsrSupportNeeded !== 'No' && el('div', { className: 'asset-form-grid', style: { marginTop: '16px' } }, field('FSR support starts', 'fsrStart', 'date'), field('FSR support ends', 'fsrEnd', 'date'), field('Assigned FSR / team', 'fsrAssignedTo'), el('label', null, 'FSR coordination status', el('select', { value: form.fsrStatus, 'aria-label': 'FSR coordination status', onChange: event => update('fsrStatus', event.target.value) }, ...['Not requested', 'Needed', 'Requested', 'Assigned', 'Confirmed'].map(value => el('option', { value, key: value }, value)))), field('FSR requirements / support notes', 'fsrRequirements', 'textarea')),
            el('p', null, 'Confirm whether field service support is needed and coordinate resources and support dates before dispatch. TBD does not assign an FSR.')),
          el('section', { className: 'asset-form-section' }, el('h2', null, 'Shipment documents'), el('label', { className: 'asset-international' }, el('input', { type: 'checkbox', checked: form.internationalShipment, 'aria-label': 'International shipment', onChange: event => update('internationalShipment', event.target.checked) }), 'International shipment'), form.internationalShipment && el('div', { className: 'asset-warning' }, 'CARNET review is required before international dispatch. Record the issued CARNET or an approved, documented exception in the request; submitting this form does not satisfy that requirement.')),
          error && el('div', { className: 'asset-warning', role: 'alert' }, error), saved && el('div', { className: 'asset-success', role: 'status' }, 'Request submitted. ' + selected.length + ' terminals held; coordinator review is pending.'),
          el('button', { className: 'asset-submit', type: 'submit', disabled: saving || !!saved }, saving ? 'Submitting…' : saved ? 'Request submitted' : 'Submit request and hold terminals')));
    }
    function OperationsDashboard({ records = [], open, navigate }) {
      const [days, setDays] = React.useState(30), summary = dashboardSummary(records, dateKey(new Date()), days);
      const jump = destination => navigate?.(destination);
      const booking = record => el('button', { className: 'asset-booking-link', onClick: () => open?.(record) }, record.data.job || 'Untitled request');
      const units = record => ids(record).length + ' terminal' + (ids(record).length === 1 ? '' : 's');
      const metric = (label, value, detail, destination, tone = '') => el('button', { className: 'asset-dashboard-metric ' + tone, onClick: () => jump(destination), key: label }, el('span', null, label), el('strong', null, value), el('small', null, detail));
      const table = (heading, columns, rows, empty) => el('section', { className: 'asset-dashboard-panel' }, el('h2', null, heading), rows.length ? el('div', { className: 'asset-dashboard-table-scroll' }, el('table', { className: 'asset-dashboard-table' }, el('thead', null, el('tr', null, ...columns.map(value => el('th', { key: value }, value)))), el('tbody', null, ...rows.map((cells, index) => el('tr', { key: index }, ...cells.map((value, column) => el('td', { key: column }, value))))))) : el('p', { className: 'asset-dashboard-empty' }, empty));
      const held = [...summary.current, ...summary.future].sort((a, b) => range(a).start.localeCompare(range(b).start));
      return el('section', { className: 'asset-view asset-dashboard' },
        el('div', { className: 'eyebrow' }, 'EQUIPMENT OPERATIONS'), el('h1', null, 'Operations dashboard'),
        el('p', null, summary.fleet.length + ' registered assets · ' + summary.requests.length + ' demo / show requests · As of ' + formatted(summary.today) + '. Physical state, reservations, and coordination are tracked separately.'),
        el('div', { className: 'asset-tools' }, el('button', { onClick: () => jump('request') }, 'Submit a request'), el('button', { onClick: () => jump('availability') }, 'Find available terminals'), el('button', { onClick: () => jump('calendar') }, 'Calendar and Gantt'), el('button', { onClick: () => jump('assetStatus') }, 'All asset states'), el('label', { style: { marginLeft: 'auto' } }, 'Upcoming date window', el('select', { value: String(days), 'aria-label': 'Dashboard upcoming window', onChange: event => setDays(Number(event.target.value)) }, el('option', { value: '30' }, 'Next 30 days'), el('option', { value: '90' }, 'Next 90 days')))),
        el('h2', { className: 'asset-dashboard-section-title' }, 'Physical fleet status'),
        el('div', { className: 'asset-status-counts' }, ...physicalStates.map(status => el('button', { className: 'asset-status-count', key: status, onClick: () => jump('assetStatus') }, el('strong', null, summary.physical[status]), el('span', null, status)))),
        el('h2', { className: 'asset-dashboard-section-title' }, 'Reservations and action items'),
        el('div', { className: 'asset-dashboard-metrics' }, metric('Current holds / bookings', summary.current.length, summary.currentUnits + ' distinct terminals', 'calendar'), metric('Future holds / bookings', summary.future.length, summary.futureUnits + ' distinct terminals', 'calendar'), metric('Coordinator review', summary.approvals.length, 'Submitted or under review', 'demos'), metric('Overdue return / bailment', summary.overdue.length, 'Open requests past a recorded due date', 'demos', summary.overdue.length ? 'attention' : ''), metric('CARNET review pending', summary.carnet.length, 'International requests missing documentation', 'demos', summary.carnet.length ? 'attention' : ''), metric('FSR coordination', summary.fsr.length, summary.fsrUnassigned + ' unassigned · ' + summary.fsrUnknown + ' requirements unconfirmed', 'demos', summary.fsr.length ? 'attention' : '')),
        el('div', { className: 'asset-dashboard-columns' },
          table('Upcoming dispatch', ['Request', 'Recorded date', 'Destination'], summary.dispatch.map(item => [booking(item.record), el('div', null, formatted(item.date), el('small', null, item.label)), item.record.data.country || item.record.data.destinationCountry || item.record.data.demoLocation || 'Not recorded']), 'No pickup or shipment dates are recorded in this window.'),
          table('Upcoming returns and bailment ends', ['Request', 'Due date', 'Equipment'], summary.returns.map(item => [booking(item.record), el('div', null, formatted(item.date), el('small', null, item.label)), units(item.record)]), 'No return or bailment end dates fall in this window.'),
          table('Open reservations', ['Request', 'Dates', 'Held equipment'], held.map(record => [booking(record), el('div', null, formatted(range(record).start), el('small', null, 'Through ' + formatted(range(record).end))), el('div', null, units(record), el('small', null, range(record).start > summary.today ? 'Future booking' : 'Current booking'))]), 'No current or future active holds are recorded.'),
          table('Coordinator review queue', ['Request', 'Requestor', 'Review status'], summary.approvals.map(record => [booking(record), record.data.requestor || 'Not recorded', record.data.requestStatus]), 'No requests are marked Submitted or under review.'),
          table('Overdue returns / bailments', ['Request', 'Outstanding due date', 'Equipment'], summary.overdue.map(item => [booking(item.record), item.reasons.join('; '), units(item.record)]), 'No open requests have overdue recorded return or bailment dates.'),
          table('International document review', ['Request', 'Destination', 'CARNET status'], summary.carnet.map(record => [booking(record), record.data.country || record.data.destinationCountry || 'Not recorded', el('div', null, record.data.carnetStatus || 'Not recorded', el('small', null, 'Review required before dispatch'))]), 'No open international requests need CARNET documentation review.'),
          table('FSR coordination and requirements', ['Request', 'Support / status', 'Assignment and dates'], summary.fsr.map(item => [booking(item.record), el('div', null, item.record.data.fsrSupportNeeded || 'Requirement not recorded', el('small', null, item.record.data.fsrStatus || 'Coordination status not recorded')), el('div', null, item.record.data.fsrAssignedTo || (item.needed ? 'Not assigned' : 'Need confirmation'), el('small', null, dateValid(item.record.data.fsrStart) && dateValid(item.record.data.fsrEnd) ? formatted(item.record.data.fsrStart) + ' through ' + formatted(item.record.data.fsrEnd) : 'Support dates not confirmed'))]), 'No FSR coordination gaps are recorded on open requests.')),
        el('div', { style: { marginTop: '18px' } }, table('Requests awaiting details', ['Request', 'Pending details', 'Request status'], summary.incompleteRequests.map(record => {
          const interval = range(record), pending = [];
          if (!ids(record).length) pending.push('Terminal assignment');
          if (!dateValid(interval.start)) pending.push('Start date');
          if (!dateValid(interval.end)) pending.push('Return / bailment end date');
          if (dateValid(interval.start) && dateValid(interval.end) && interval.start > interval.end) pending.push('Date range needs review');
          return [booking(record), pending.join(' · '), record.data.requestStatus || record.data.status || 'Draft'];
        }), 'No open requests are missing terminal assignments or scheduling dates.')),
        el('p', { className: 'asset-dashboard-footnote' }, 'Only saved tracker records are shown. Unknown physical states and unconfirmed FSR requirements need review; a future reservation does not mean equipment has moved.'));
    }
    function ProcessGuide() {
      const steps = [
        ['Find and review terminals', 'Use availability to compare asset IDs, bands, software capabilities, and limitations. Confirm physical condition and dates; find an alternative when the primary terminal is booked.'],
        ['Submit the request and hold equipment', 'Enter the demo or show, requestor, destination, required dates, and selected terminals. Submission places the schedule hold immediately and rejects overlapping requests.'],
        ['Coordinator review and approval', 'The coordinator confirms equipment allocation, software and RF fit, return or bailment terms, and the shipping plan. Confirm any FSR resources and support dates before dispatch. A reservation does not authorize dispatch.'],
        ['Prepare equipment, cases, and documents', 'Verify software, inspect the kit, record case measurements and weights, and complete outbound checks. For international shipments, complete the CARNET review and record an issued CARNET or approved exception.'],
        ['Dispatch and track movement', 'Dispatch after approval and required checks. Record carrier, tracking, and shipment dates; update the physical state through shipping, demonstration, or bailment.'],
        ['Return, inspect, and close', 'Reconcile packages, RF equipment, cables, and software. Record damage, missing parts, and corrective actions. Return serviceable terminals to storage or mark RMA; close the request after inspection and update availability.']
      ];
      return el('section', { className: 'asset-view' }, el('div', { className: 'eyebrow' }, 'EQUIPMENT OPERATIONS'), el('h1', null, 'Demo and show process'), el('p', null, 'One request connects the reservation, approval, movement, return, and final equipment disposition.'), el('ol', { className: 'asset-process-list' }, ...steps.map(([heading, description], index) => el('li', { key: heading }, el('span', { className: 'asset-process-number' }, index + 1), el('div', null, el('h2', null, heading), el('p', null, description))))), el('div', { className: 'asset-warning' }, 'International shipment control: CARNET review is an organization workflow requirement before dispatch. An issued document or a documented approved exception must be recorded.'));
    }
    if (!document.getElementById('asset-workflow-style')) {
      const style = document.createElement('style'); style.id = 'asset-workflow-style';
      style.textContent = '.asset-status-counts{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:12px;margin:24px 0}.asset-status-count{display:flex;flex-direction:column;align-items:flex-start;gap:6px;border:1px solid #dce6e0;background:white;border-radius:8px;padding:17px;color:#355b5d;cursor:pointer}.asset-status-count strong{font-size:26px;line-height:1}.asset-status-count span{font-size:12px}.asset-status-count.selected{background:#e6f1e9;border-color:#79ab94}.asset-status-scroll{overflow:auto;border:1px solid #dce6e0;border-radius:8px;background:white}.asset-status-table{width:100%;min-width:1020px;border-collapse:collapse;text-align:left;font-size:12px}.asset-status-table th{background:#f0f5f2;padding:14px 16px;color:#4c6b68;font-size:11px;font-weight:650}.asset-status-table td{padding:16px;vertical-align:top;border-top:1px solid #e3ebe6}.asset-status-table small{display:block;color:#78908e;font-size:10px;line-height:1.6;margin-top:5px}.asset-status-table .asset-booking-link{margin:0}.asset-request-form{margin:24px 0}.asset-form-section{background:white;border:1px solid #dce6e0;border-radius:9px;margin-bottom:18px;padding:22px}.asset-form-section h2{margin-bottom:17px}.asset-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px 20px}.asset-form-grid label{display:flex;flex-direction:column;gap:7px;font-size:12px;color:#54716e}.asset-form-grid input,.asset-form-grid select,.asset-form-grid textarea{border:1px solid #cbd8d5;border-radius:6px;background:white;padding:10px 12px;color:#254845;min-width:0;font-size:13px}.asset-form-grid .asset-form-wide{grid-column:1/-1}.asset-request-assets{display:grid;grid-template-columns:repeat(auto-fit,minmax(325px,1fr));gap:12px}.asset-request-terminal{display:flex;align-items:flex-start;gap:10px;border:1px solid #dce6e0;border-radius:8px;padding:14px;min-width:0;cursor:pointer}.asset-request-terminal input{margin-top:3px;accent-color:#1c6c54}.asset-request-terminal>div{flex:1;min-width:0}.asset-request-terminal strong{display:block;overflow-wrap:anywhere;font-size:13px;color:#2b4f4b}.asset-request-terminal span:not(.asset-chip){display:block;font-size:11px;color:#6f8883;margin-top:4px}.asset-request-terminal small{display:block;font-size:10px;color:#79928c;margin-top:5px;overflow-wrap:anywhere}.asset-request-terminal .asset-chip{font-size:9px;padding:4px 7px}.asset-international{display:flex;align-items:center;gap:9px;font-size:13px;color:#355b54}.asset-submit{background:#1b6852;color:white;border-radius:7px;padding:13px 22px;font-weight:650;font-size:13px;cursor:pointer}.asset-submit:disabled{opacity:.55;cursor:default}.asset-success{padding:15px 18px;background:#e4f2e9;color:#245e42;border-radius:8px;font-size:13px;margin-bottom:18px}.asset-process-list{list-style:none;padding:0;margin:26px 0;display:grid;gap:15px}.asset-process-list li{display:flex;gap:20px;background:white;border:1px solid #dce6e0;border-radius:9px;padding:24px}.asset-process-number{display:flex;align-items:center;justify-content:center;flex-shrink:0;width:38px;height:38px;border-radius:50%;background:#e7f2eb;color:#285e49;font-size:18px;font-weight:650}.asset-process-list h2{margin:2px 0 7px}.asset-process-list p{margin:0;line-height:1.7}.asset-dashboard-section-title{margin-top:28px}.asset-dashboard-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin:18px 0 26px}.asset-dashboard-metric{background:white;border:1px solid #dce6e0;border-radius:9px;padding:19px;text-align:left;color:#315851;display:flex;flex-direction:column;gap:8px;cursor:pointer}.asset-dashboard-metric>span{font-size:12px;color:#57796e}.asset-dashboard-metric strong{font-size:29px;line-height:1}.asset-dashboard-metric small{font-size:10px;color:#789188;line-height:1.6}.asset-dashboard-metric.attention{border-color:#d5ba76;background:#fffaf0}.asset-dashboard-metric.attention strong{color:#986c17}.asset-dashboard-columns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;align-items:start}.asset-dashboard-panel{background:white;border:1px solid #dce6e0;border-radius:9px;overflow:hidden}.asset-dashboard-panel>h2{font-size:15px;padding:20px 18px 15px}.asset-dashboard-table-scroll{overflow:auto}.asset-dashboard-table{width:100%;text-align:left;border-collapse:collapse;font-size:11px}.asset-dashboard-table th{font-size:10px;color:#678178;background:#f3f7f4;font-weight:650;padding:10px 18px}.asset-dashboard-table td{padding:13px 18px;border-top:1px solid #edf1ed;vertical-align:top;line-height:1.7}.asset-dashboard-table small{display:block;font-size:10px;color:#7b9189}.asset-dashboard-table .asset-booking-link{margin:0;font-size:11px}.asset-dashboard-empty{padding:4px 18px 18px!important;color:#799087!important;font-size:12px!important}.asset-dashboard-footnote{font-size:11px!important;margin-top:22px!important}@media(max-width:950px){.asset-dashboard-columns{grid-template-columns:1fr}}@media(max-width:700px){.asset-form-grid{grid-template-columns:1fr}.asset-form-section{padding:17px}.asset-request-assets{grid-template-columns:1fr}.asset-process-list li{padding:18px;gap:14px}.asset-dashboard-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}}';
      document.head.append(style);
    }
    return { AssetAvailability, AssetTimeline, AssetStatus, RequestSubmission, ProcessGuide, OperationsDashboard };
  };
})();
