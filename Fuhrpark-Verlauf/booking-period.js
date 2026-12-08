function moveBookingDay(day, offset) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function bookingPeriodControls(checkbox, start, end, initial = {}, limits = {}) {
  let startTime = initial.start?.slice(11) || '08:00';
  let endTime = initial.end?.slice(11) || '18:00';
  if (initial.allDay) {startTime='08:00'; endTime='18:00'}
  function adjustEnd() {
    end.min = start.value;
    if (start.type === 'date' && (!end.value || end.value < start.value)) end.value = start.value;
  }
  function apply(enabled, first, last) {
    checkbox.checked = enabled;
    start.type = end.type = enabled ? 'date' : 'datetime-local';
    start.min = limits.first ? limits.first + (enabled ? '' : 'T00:00') : '';
    start.max = limits.last ? limits.last + (enabled ? '' : 'T23:59') : '';
    start.value = first;
    end.value = last;
    end.parentElement.firstChild.textContent = enabled ? 'Bis einschließlich ' : 'Bis ';
    adjustEnd();
  }
  const enabled = Boolean(initial.allDay);
  apply(enabled, enabled ? (initial.start || '').slice(0,10) : initial.start || '',
    enabled && initial.end ? moveBookingDay(initial.end.slice(0,10), -1) : initial.end || '');
  start.oninput = adjustEnd;
  checkbox.onchange = () => {
    const wholeDay = checkbox.checked;
    const first = start.value.slice(0,10);
    let last = end.value.slice(0,10) || first;
    if (wholeDay) {
      startTime = start.value.slice(11) || startTime;
      endTime = end.value.slice(11) || endTime;
      if (end.value.endsWith('T00:00') && last > first) last = moveBookingDay(last,-1);
    }
    const until = !wholeDay && endTime === '00:00' && last ? moveBookingDay(last,1) : last;
    apply(wholeDay, first && first + (wholeDay ? '' : 'T' + startTime),
      until && until + (wholeDay ? '' : 'T' + endTime));
    start.dispatchEvent(new Event('input',{bubbles:true}));
    start.dispatchEvent(new Event('change',{bubbles:true}));
  };
}

function requestPeriodInput(root) {
  const first = root.querySelector('[name=start]'), last = root.querySelector('[name=end]');
  const allDay = first.type === 'date';
  return {allDay, start: allDay && first.value ? first.value + 'T00:00' : first.value,
    end: allDay && last.value ? moveBookingDay(last.value,1) + 'T00:00' : last.value};
}

function bookingPeriodLabel(row, format) {
  if (!row.allDay) return format(row.start) + ' – ' + format(row.end);
  const first = row.start.slice(0,10), last = moveBookingDay(row.end.slice(0,10),-1);
  return format(first) + (first === last ? '' : ' – ' + format(last)) + ' · Ganztägig';
}
export {moveBookingDay,bookingPeriodControls,requestPeriodInput,bookingPeriodLabel};
