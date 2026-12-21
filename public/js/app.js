const socket = io();
const CATEGORIES = ['All', 'Technical', 'Cultural', 'Gaming', 'Workshop', 'Literary'];
const STORAGE_KEY = 'pulse-passes';

let events = [];
let category = 'All';
let selectedEvent = null;
let currentPass = null;

/* Events */

async function loadEvents() {
  try {
    events = (await api('/api/events')).data;
    renderEvents();
  } catch (error) {
    if (!events.length) $('#event-list').innerHTML = `<p class="empty">${escapeHtml(error.message)}</p>`;
  }
}

const isClosed = (event) => event.has_started || ['CLOSED', 'COMPLETED'].includes(event.status);

function renderFacts() {
  const open = events.filter((event) => !isClosed(event));
  const prizes = events.reduce((sum, event) => {
    const amount = /₹\s*([\d,]+)/.exec(event.prize_pool || '');
    return sum + (amount ? Number(amount[1].replace(/,/g, '')) : 0);
  }, 0);
  $('#fact-events').textContent = events.length;
  $('#fact-seats').textContent = open.reduce((sum, event) => sum + event.remaining_seats, 0);
  $('#fact-prizes').textContent = `₹${prizes.toLocaleString('en-IN')}`;
}

function eventCard(event) {
  const percent = Math.min(100, Math.round((event.current_registrations / event.max_capacity) * 100));
  const isFull = event.remaining_seats === 0;
  const closed = isClosed(event);
  const unit = event.is_team_event ? 'team spots' : 'seats';
  let seats = `${event.remaining_seats} of ${event.max_capacity} ${unit} left`;
  if (closed) seats = 'Registration closed';
  else if (isFull) seats = `Full, ${event.waitlist_count} on the waitlist`;
  let team = 'Solo';
  if (event.is_team_event) {
    team = event.min_team_size === event.max_team_size
      ? `Teams of ${event.max_team_size}` : `Teams of ${event.min_team_size} to ${event.max_team_size}`;
  }

  return `
    <article class="event">
      <div class="event-image">${event.image_url ? `<img src="${escapeHtml(event.image_url)}" alt="" loading="lazy">` : ''}</div>
      <div class="event-body">
        <div class="row between">
          <span class="tag">${escapeHtml(event.category)}</span>
          <strong>${event.registration_fee ? `₹${event.registration_fee}` : 'Free'}</strong>
        </div>
        <h3>${escapeHtml(event.title)}</h3>
        <div class="event-meta">
          <strong>${escapeHtml(formatDate(event.date_time))}</strong>
          <span>${escapeHtml(event.venue)}</span>
          <span>${team}${event.prize_pool ? `, prize ${escapeHtml(event.prize_pool)}` : ''}</span>
        </div>
        <p class="muted small">${escapeHtml(event.description)}</p>
        <div class="event-foot">
          <div>
            <div class="bar ${isFull ? 'full' : percent >= 75 ? 'high' : ''}"><span style="width: ${percent}%"></span></div>
            <p class="small" style="margin-top: 0.35rem">${seats}</p>
          </div>
          <button class="btn ${isFull ? 'plain' : ''}" data-register="${escapeHtml(event.id)}" ${closed ? 'disabled' : ''}
            aria-label="${isFull ? 'Join the waitlist for' : 'Register for'} ${escapeHtml(event.title)}">
            ${closed ? 'Closed' : isFull ? 'Join waitlist' : 'Register'}
          </button>
        </div>
      </div>
    </article>`;
}

function renderEvents() {
  renderFacts();
  $('#categories').innerHTML = CATEGORIES
    .filter((name) => name === 'All' || events.some((event) => event.category === name))
    .map((name) => `<button class="chip" type="button" data-category="${name}" aria-pressed="${name === category}">${name}</button>`)
    .join('');

  const query = $('#search').value.trim().toLowerCase();
  const shown = events.filter((event) => (category === 'All' || event.category === category)
    && [event.title, event.description, event.venue].join(' ').toLowerCase().includes(query));
  $('#event-list').innerHTML = shown.map(eventCard).join('')
    || '<p class="empty">No events match. Try another search or category.</p>';
}

// Keeps keyboard focus on the same button when the list is drawn again.
function refreshEvents() {
  const { register, category: chip } = document.activeElement?.dataset || {};
  renderEvents();
  if (register) $(`[data-register="${register}"]`)?.focus();
  if (chip) $(`[data-category="${chip}"]`)?.focus();
}

$('#categories').addEventListener('click', (event) => {
  if (!event.target.dataset.category) return;
  category = event.target.dataset.category;
  refreshEvents();
});
$('#search').addEventListener('input', renderEvents);
$('#event-list').addEventListener('click', (event) => {
  const button = event.target.closest('[data-register]');
  if (button) openRegistration(button.dataset.register);
});
$('#event-list').addEventListener('error', (event) => {
  if (event.target.tagName === 'IMG') event.target.remove();
}, true);

/* Registration */

function openRegistration(id) {
  selectedEvent = events.find((event) => event.id === id);
  const { title, venue, date_time: dateTime, registration_fee: fee, min_team_size: min, max_team_size: max } = selectedEvent;
  $('#register-title').textContent = title;
  $('#register-info').textContent = `${formatDate(dateTime)}, ${venue}.${fee ? ` Pay ₹${fee} at the venue.` : ''}`;
  $('#team-fields').innerHTML = selectedEvent.is_team_event ? `
    <label>Team name<input name="team_name" required maxlength="120"></label>
    <p class="muted small">You are the team lead. Add ${min > 1 ? `at least ${min - 1}` : 'up to'} ${min > 1 && max > min ? `and up to ${max - 1}` : min > 1 ? '' : max - 1} more.</p>
    ${Array.from({ length: max - 1 }, (_, index) => {
    const required = index + 2 <= min;
    return `<div class="fields" data-member>
        <label>Member ${index + 2} name${required ? '' : ' (optional)'}<input data-name maxlength="120" ${required ? 'required' : ''}></label>
        <label>Member ${index + 2} email (optional)<input data-email type="email" maxlength="254"></label>
      </div>`;
  }).join('')}` : '';
  $('#register-form .form-error').hidden = true;
  setWaitlist(selectedEvent.remaining_seats === 0);
  $('#register-dialog').showModal();
}

function setWaitlist(isWaitlist) {
  $('#register-submit').textContent = isWaitlist ? 'Join the waitlist' : 'Get my pass';
  $('#register-submit').dataset.waitlist = isWaitlist ? 'yes' : '';
}

onSubmit($('#register-form'), async (values, form) => {
  const members = [...form.querySelectorAll('[data-member]')].map((row) => ({
    name: $('[data-name]', row).value.trim(),
    email: $('[data-email]', row).value.trim()
  })).filter((member) => member.name || member.email);

  try {
    const { data } = await api('/api/registrations', {
      body: {
        ...values,
        event_id: selectedEvent.id,
        team_members: members,
        join_waitlist: $('#register-submit').dataset.waitlist === 'yes'
      }
    });
    savePass(data);
    form.reset();
    $('#register-dialog').close();
    showPass(data);
  } catch (error) {
    if (error.result?.event_full) setWaitlist(true);
    throw error;
  }
});

/* Passes. Their ID and email stay in this browser so people can open them again. */

function savedPasses() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
  } catch {
    return [];
  }
}

function storePasses(passes) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(passes));
  } catch { /* private browsing: the pass still shows, it is just not remembered */ }
}

function savePass(pass) {
  storePasses([
    { id: pass.id, email: pass.email, title: pass.event_title },
    ...savedPasses().filter((saved) => saved.id !== pass.id)
  ]);
}

const forgetPass = (id) => storePasses(savedPasses().filter((saved) => saved.id !== id));

function passMessage(pass) {
  if (pass.status === 'WAITLISTED') {
    return `You are number ${pass.waitlist_position} on the waitlist. If a seat opens up it becomes yours, and your QR code appears here.`;
  }
  if (pass.status === 'CANCELLED') return 'This registration was cancelled.';
  return '';
}

function showPass(pass) {
  currentPass = pass;
  const message = passMessage(pass);
  const details = [
    ['Name', pass.participant_name], ['College', pass.college],
    ['When', formatDate(pass.date_time)], ['Where', pass.venue],
    ...(pass.team_name ? [['Team', pass.team_name], ['Members', [pass.participant_name, ...pass.team_members.map((member) => member.name)].join(', ')]] : []),
    ...(pass.registration_fee ? [['Pay at the venue', `₹${pass.registration_fee}`]] : [])
  ];
  $('#pass-title').textContent = pass.status === 'WAITLISTED' ? 'You are on the waitlist' : 'Your pass';
  $('#pass').innerHTML = `
    <div class="ticket">
      <div class="ticket-top"><h3>${escapeHtml(pass.event_title)}</h3></div>
      <div class="ticket-qr">
        ${message ? `<p>${escapeHtml(message)}</p>` : `<img src="${escapeHtml(pass.qr_code_data)}" alt="QR code for ${escapeHtml(pass.id)}">`}
        <span class="mono">${escapeHtml(pass.id)}</span>
      </div>
      <dl>${details.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>
    </div>
    ${pass.checked_in ? '<p class="small" style="margin-top: 0.75rem">This pass was used at the gate.</p>' : ''}`;
  const confirmed = pass.status === 'CONFIRMED';
  $('#pass-download').hidden = !confirmed;
  $('#pass-calendar').hidden = !confirmed;
  $('#pass-print').hidden = !confirmed;
  $('#pass-cancel').hidden = pass.status === 'CANCELLED' || Boolean(pass.checked_in);
  if (!$('#pass-dialog').open) $('#pass-dialog').showModal();
}

async function findPass(passId, email) {
  const { data } = await api('/api/registrations/lookup', { body: { pass_id: passId, email } });
  if (data.status !== 'CANCELLED') savePass(data);
  $('#find-dialog').close();
  showPass(data);
}

$('#open-find').addEventListener('click', () => {
  const passes = savedPasses();
  $('#saved-passes').innerHTML = passes.length ? `<ul class="list" style="margin-bottom: 1.5rem">${passes.map((pass, index) => `
    <li><span>${escapeHtml(pass.title)}<br><span class="mono small muted">${escapeHtml(pass.id)}</span></span>
    <button class="btn plain compact" type="button" data-saved="${index}">Open</button></li>`).join('')}</ul>` : '';
  $('#find-form .form-error').hidden = true;
  $('#find-dialog').showModal();
});
$('#saved-passes').addEventListener('click', async (event) => {
  const pass = savedPasses()[event.target.dataset.saved];
  if (!pass) return;
  try {
    await findPass(pass.id, pass.email);
  } catch (error) {
    toast(error.message, 'error');
  }
});
onSubmit($('#find-form'), async (values, form) => {
  await findPass(values.pass_id, values.email);
  form.reset();
});

$('#pass-cancel').addEventListener('click', async () => {
  if (!confirm(`Cancel your registration for "${currentPass.event_title}"? Your place goes to the next person.`)) return;
  try {
    await api('/api/registrations/cancel', { body: { pass_id: currentPass.id, email: currentPass.email } });
    forgetPass(currentPass.id);
    $('#pass-dialog').close();
    toast('Registration cancelled');
  } catch (error) {
    toast(error.message, 'error');
  }
});
$('#pass-print').addEventListener('click', () => window.print());

function download(url, name) {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
}

function drawText(context, text, x, y, maxWidth) {
  let shown = String(text);
  while (shown.length > 1 && context.measureText(shown).width > maxWidth) shown = `${shown.slice(0, -2)}…`;
  context.fillText(shown, x, y);
}

$('#pass-download').addEventListener('click', async () => {
  const qr = new Image();
  qr.src = currentPass.qr_code_data;
  await qr.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 1000;
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, 720, 1000);
  context.fillStyle = '#c8321a';
  context.fillRect(0, 0, 720, 150);
  context.fillStyle = '#ffffff';
  context.font = '800 38px "Bricolage Grotesque", sans-serif';
  drawText(context, currentPass.event_title, 40, 90, 640);
  context.imageSmoothingEnabled = false;
  context.drawImage(qr, 150, 180, 420, 420);
  context.fillStyle = '#1b201c';
  context.textAlign = 'center';
  context.font = '600 28px monospace';
  context.fillText(currentPass.id, 360, 640);
  context.textAlign = 'left';
  [['Name', currentPass.participant_name], ['When', formatDate(currentPass.date_time)], ['Where', currentPass.venue],
    currentPass.team_name ? ['Team', currentPass.team_name] : ['College', currentPass.college]
  ].forEach(([label, value], index) => {
    const y = 720 + index * 68;
    context.fillStyle = '#5a635c';
    context.font = '24px "Instrument Sans", sans-serif';
    context.fillText(label, 40, y);
    context.fillStyle = '#1b201c';
    context.font = '600 28px "Instrument Sans", sans-serif';
    drawText(context, value, 180, y, 500);
  });
  download(canvas.toDataURL('image/png'), `${currentPass.id}.png`);
});

$('#pass-calendar').addEventListener('click', () => {
  const stamp = (date) => date.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const safe = (text) => String(text).replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');
  const start = toDate(currentPass.date_time);
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PULSE//Fest//EN', 'BEGIN:VEVENT',
    `UID:${currentPass.id}@pulse`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(start)}`, 'DURATION:PT2H',
    `SUMMARY:${safe(currentPass.event_title)}`, `LOCATION:${safe(currentPass.venue)}`,
    `DESCRIPTION:Pass ${currentPass.id}`, 'END:VEVENT', 'END:VCALENDAR'
  ];
  const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' }));
  download(url, `${currentPass.id}.ics`);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

/* Announcements and results */

function showNotice(announcement) {
  $('#notice').hidden = !announcement;
  if (!announcement) return;
  $('#notice-title').textContent = announcement.title;
  $('#notice-text').textContent = announcement.message;
}

async function loadNotice() {
  const { data } = await api('/api/announcements').catch(() => ({ data: [] }));
  showNotice(data[0]);
}

async function loadResults() {
  const { data } = await api('/api/announcements/winners').catch(() => ({ data: [] }));
  const byEvent = Map.groupBy ? Map.groupBy(data, (winner) => winner.event_title) : data.reduce((map, winner) => (
    map.set(winner.event_title, [...(map.get(winner.event_title) || []), winner])), new Map());
  $('#result-list').innerHTML = [...byEvent].map(([title, winners]) => `
    <article class="panel"><h3>${escapeHtml(title)}</h3><ol>${winners.map((winner) => `
      <li><span class="place">${winner.position}</span><span><strong>${escapeHtml(winner.winner_name)}</strong><br>
      <span class="muted small">${escapeHtml(winner.college)}${winner.prize_title ? `, ${escapeHtml(winner.prize_title)}` : ''}</span></span></li>`).join('')}
    </ol></article>`).join('') || '<p class="empty">Results appear here as soon as the judges publish them.</p>';
}

$('#notice-close').addEventListener('click', () => showNotice(null));

/* Live updates */

function loadAll() {
  loadEvents();
  loadNotice();
  loadResults();
}

// Also runs after a lost connection, to catch up on what was missed.
socket.on('connect', loadAll);
socket.on('active_users_count', (count) => { $('#fact-online').textContent = count; });
socket.on('events_changed', debounce(loadEvents));
socket.on('event_capacity_updated', ({ event_id: id, ...changes }) => {
  const event = events.find((item) => item.id === id);
  if (!event) return;
  Object.assign(event, changes);
  refreshEvents();
});
socket.on('new_registration', ({ event_title: title }) => toast(`Someone just registered for ${title}`));
socket.on('new_broadcast_alert', (announcement) => {
  showNotice(announcement);
  toast(announcement.title);
});
socket.on('announcements_changed', loadNotice);
socket.on('winners_changed', loadResults);
socket.on('winner_published', (winner) => {
  toast(`${winner.winner_name} took place ${winner.position} in ${winner.event_title}`);
  loadResults();
});
loadAll();
