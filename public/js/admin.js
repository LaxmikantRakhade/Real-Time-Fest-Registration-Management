let events = [];
let page = 1;
let latestRequest = 0;

const STATES = {
  CONFIRMED: ['Not arrived', ''], WAITLISTED: ['Waitlisted', 'warn'], CANCELLED: ['Cancelled', 'bad']
};

function stateTag(registration) {
  const [label, tone] = registration.checked_in
    ? [`Arrived ${formatTime(registration.checkin_time)}`, 'good'] : STATES[registration.status];
  return `<span class="tag ${tone}">${label}</span>`;
}

async function attempt(action) {
  try {
    await action();
  } catch (error) {
    if (error.status === 401) location.reload();
    else toast(error.message, 'error');
  }
}

/* Dashboard */

const loadSummary = () => attempt(async () => {
  const { data } = await api('/api/stats/summary');
  events = data.event_stats;
  const { kpis } = data;
  $('#kpis').innerHTML = [
    ['Confirmed', `${kpis.total_registrations} / ${kpis.total_capacity}`],
    ['Waitlisted', kpis.total_waitlisted],
    ['Arrived', `${kpis.total_checked_in} (${kpis.checkin_percentage}%)`],
    ['Fees to collect', `₹${kpis.expected_fees.toLocaleString('en-IN')}`]
  ].map(([label, value]) => `<div><dt class="muted small">${label}</dt><dd>${value}</dd></div>`).join('');

  $('#events-body').innerHTML = events.map((event) => {
    const percent = Math.min(100, Math.round((event.current_registrations / event.max_capacity) * 100));
    const closed = ['CLOSED', 'COMPLETED'].includes(event.status);
    return `<tr>
      <td><strong>${escapeHtml(event.title)}</strong><br><span class="muted small">${escapeHtml(formatDate(event.date_time))}</span>
        ${closed ? `<span class="tag">${event.status === 'CLOSED' ? 'Closed' : 'Completed'}</span>` : ''}</td>
      <td style="min-width: 110px">${event.current_registrations} / ${event.max_capacity}
        <div class="bar ${percent === 100 ? 'full' : percent >= 75 ? 'high' : ''}"><span style="width: ${percent}%"></span></div></td>
      <td>${event.waitlist_count}</td>
      <td>${event.checked_in_count}</td>
      <td><button class="btn plain compact" type="button" data-edit="${escapeHtml(event.id)}" aria-label="Edit ${escapeHtml(event.title)}">Edit</button></td>
    </tr>`;
  }).join('') || '<tr><td colspan="5" class="muted">No events yet. Create the first one.</td></tr>';

  const list = (rows, key) => rows.map((row) => `<li><span>${escapeHtml(row[key])}</span><strong>${row.count}</strong></li>`).join('')
    || '<li class="muted">No registrations yet</li>';
  $('#colleges').innerHTML = list(data.college_breakdown, 'college');
  $('#departments').innerHTML = list(data.department_breakdown, 'department');

  // Keeps what is selected when the options are filled in again.
  document.querySelectorAll('[data-events]').forEach((select) => {
    const chosen = select.value;
    const first = select.dataset.events ? `<option value="">${select.dataset.events}</option>` : '';
    select.innerHTML = first + events.map((event) => `<option value="${escapeHtml(event.id)}">${escapeHtml(event.title)}</option>`).join('');
    if ([...select.options].some((option) => option.value === chosen)) select.value = chosen;
  });
});

/* Registrations */

const loadRegistrations = () => attempt(async () => {
  latestRequest += 1;
  const request = latestRequest;
  const { search, event_id: eventId, state } = Object.fromEntries(new FormData($('#filters')));
  const query = new URLSearchParams(state);
  query.set('page', page);
  if (search.trim()) query.set('search', search.trim());
  if (eventId) query.set('event_id', eventId);

  const result = await api(`/api/registrations?${query}`);
  if (request !== latestRequest) return; // A newer search is already on its way.
  if (page > result.pages) {
    page = result.pages;
    loadRegistrations();
    return;
  }
  $('#registrations-body').innerHTML = result.data.map((item) => `<tr>
    <td class="mono small">${escapeHtml(item.id)}</td>
    <td><strong>${escapeHtml(item.participant_name)}</strong><br><span class="muted small">${escapeHtml(item.email)}</span></td>
    <td>${escapeHtml(item.college)}<br><span class="muted small">${escapeHtml(item.department)}, ${escapeHtml(item.year)}</span></td>
    <td>${escapeHtml(item.event_title)}</td>
    <td>${stateTag(item)}</td>
    <td><button class="btn plain compact" type="button" data-details="${escapeHtml(item.id)}" aria-label="Open ${escapeHtml(item.participant_name)}">Open</button></td>
  </tr>`).join('') || '<tr><td colspan="6" class="muted">No registrations match.</td></tr>';
  $('#page-info').textContent = `${result.count} registrations, page ${result.page} of ${result.pages}`;
  $('#previous-page').disabled = result.page <= 1;
  $('#next-page').disabled = result.page >= result.pages;
});

const searchAgain = debounce(() => {
  page = 1;
  loadRegistrations();
});

const openDetails = (id) => attempt(async () => {
  const { data } = await api(`/api/registrations/${encodeURIComponent(id)}`);
  const rows = [
    ['Pass', data.id], ['Event', data.event_title], ['Email', data.email], ['Phone', data.phone],
    ['College', `${data.college}, ${data.department}, ${data.year}`],
    ...(data.team_name ? [['Team', data.team_name],
      ['Members', data.team_members.map((member) => member.name + (member.email ? ` (${member.email})` : '')).join(', ') || 'Lead only']] : []),
    ...(data.waitlist_position ? [['Waitlist place', data.waitlist_position]] : [])
  ];
  $('#details-title').textContent = data.participant_name;
  $('#details').innerHTML = `${stateTag(data)}
    <ul class="list">${rows.map(([label, value]) => `<li><span class="muted">${label}</span><span style="text-align: right">${escapeHtml(value)}</span></li>`).join('')}</ul>
    <div class="row" style="margin-top: 1rem">
      ${data.status === 'CONFIRMED' && !data.checked_in ? `<button class="btn" type="button" data-action="confirm">Check in</button>` : ''}
      ${data.checked_in ? '<button class="btn plain" type="button" data-action="undo">Undo check-in</button>' : ''}
      ${data.status !== 'CANCELLED' && !data.checked_in ? '<button class="btn danger" type="button" data-action="cancel">Cancel registration</button>' : ''}
    </div>`;
  $('#details').dataset.id = data.id;
  if (!$('#details-dialog').open) $('#details-dialog').showModal();
});

$('#details').addEventListener('click', (event) => {
  const { action } = event.target.dataset;
  if (!action) return;
  const { id } = $('#details').dataset;
  if (action === 'cancel' && !confirm('Cancel this registration? The seat goes to the next person on the waitlist.')) return;
  attempt(async () => {
    const result = action === 'cancel'
      ? await api(`/api/registrations/${encodeURIComponent(id)}/cancel`, { method: 'POST' })
      : await api(`/api/checkin/${action}`, { body: { pass_id: id } });
    toast(result.message);
    refresh();
    await openDetails(id);
  });
});

/* Event form */

function openEventForm(event) {
  const form = $('#event-form');
  form.reset();
  $('.form-error', form).hidden = true;
  $('#event-title').textContent = event ? 'Edit event' : 'Create event';
  $('#delete-event').hidden = !event;
  $('#status-field').hidden = !event;
  form.elements.id.value = event?.id || '';
  if (event) {
    ['title', 'category', 'venue', 'date_time', 'max_capacity', 'registration_fee', 'prize_pool', 'image_url',
      'min_team_size', 'max_team_size', 'description'].forEach((name) => { form.elements[name].value = event[name]; });
    form.elements.status.value = event.status === 'FULL' ? 'OPEN' : event.status;
    form.elements.is_team_event.checked = Boolean(event.is_team_event);
  }
  $('#team-size').hidden = !form.elements.is_team_event.checked;
  $('#event-dialog').showModal();
}

onSubmit($('#event-form'), async ({ id, ...values }) => {
  const body = { ...values, is_team_event: values.is_team_event === 'on' };
  if (!id) delete body.status;
  const result = await api(id ? `/api/events/${encodeURIComponent(id)}` : '/api/events', { method: id ? 'PUT' : 'POST', body });
  $('#event-dialog').close();
  toast(result.promoted ? `${result.message}. ${result.promoted} moved up from the waitlist.` : result.message);
  refresh();
});

$('#event-form').elements.is_team_event.addEventListener('change', (event) => {
  $('#team-size').hidden = !event.target.checked;
});

$('#delete-event').addEventListener('click', () => attempt(async () => {
  const event = events.find((item) => item.id === $('#event-form').elements.id.value);
  const total = event.current_registrations + event.waitlist_count;
  const warning = total ? ` This also deletes ${total} registrations and cannot be undone.` : '';
  if (!confirm(`Delete "${event.title}"?${warning}`)) return;
  await api(`/api/events/${encodeURIComponent(event.id)}${total ? '?force=true' : ''}`, { method: 'DELETE' });
  $('#event-dialog').close();
  toast('Event deleted');
  refresh();
}));

/* Announcements and results */

const loadAnnouncements = () => attempt(async () => {
  const { data } = await api('/api/announcements');
  $('#announcement-list').innerHTML = data.slice(0, 5).map((item) => `<li><span>${escapeHtml(item.title)}</span>
    <button class="btn plain compact" type="button" data-remove="/api/announcements/${escapeHtml(item.id)}" aria-label="Delete ${escapeHtml(item.title)}">Delete</button></li>`).join('');
});

const loadWinners = () => attempt(async () => {
  const { data } = await api('/api/announcements/winners');
  $('#winner-list').innerHTML = data.map((winner) => `<li>
    <span>${escapeHtml(winner.event_title)}: place ${winner.position}, <strong>${escapeHtml(winner.winner_name)}</strong></span>
    <button class="btn plain compact" type="button" data-remove="/api/announcements/winners/${escapeHtml(winner.id)}" aria-label="Remove ${escapeHtml(winner.winner_name)}">Remove</button></li>`).join('');
});

onSubmit($('#announcement-form'), async (values, form) => {
  await api('/api/announcements', { body: { ...values, type: 'ALERT' } });
  form.reset();
  toast('Announcement sent');
  loadAnnouncements();
});
onSubmit($('#winner-form'), async (values, form) => {
  await api('/api/announcements/winners', { body: values });
  ['winner_name', 'college', 'prize_title'].forEach((name) => { form.elements[name].value = ''; });
  toast('Result published');
  loadWinners();
});

/* Start */

const refresh = debounce(() => {
  loadSummary();
  loadRegistrations();
}, 300);

document.addEventListener('click', (event) => {
  const { edit, details, remove } = event.target.dataset;
  if (edit) openEventForm(events.find((item) => item.id === edit));
  if (details) openDetails(details);
  if (remove) {
    attempt(async () => {
      const result = await api(remove, { method: 'DELETE' });
      toast(result.message);
      loadAnnouncements();
      loadWinners();
    });
  }
});
$('#new-event').addEventListener('click', () => openEventForm());
$('#filters').addEventListener('submit', (event) => event.preventDefault());
$('#filters').addEventListener('input', searchAgain);
$('#previous-page').addEventListener('click', () => { page -= 1; loadRegistrations(); });
$('#next-page').addEventListener('click', () => { page += 1; loadRegistrations(); });

startStaffPage(['admin'], () => {
  const socket = io();
  socket.on('connect', () => {
    refresh();
    loadAnnouncements();
    loadWinners();
  });
  ['registrations_changed', 'participant_checked_in', 'events_changed'].forEach((name) => socket.on(name, refresh));
});
